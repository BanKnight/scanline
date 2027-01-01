/**
 * Host-side extension catalog and lifecycle manager (M4 feature 29, ADR 0002
 * §2/§6). Complements `PluginHost`: the host knows how to activate one owner
 * and roll it back, while the manager keeps the loaded modules, their
 * user-facing state (`disabled` / `running` / `failed` / `blocked`), enable /
 * disable / reload / remove transitions, and the safe-mode switch that blocks
 * third-party (untrusted) extensions while leaving trusted built-ins running.
 *
 * Actual disk loading (`updates::extensions_to_run`) and `nshpkg` install /
 * signature handling stay outside this module; a loaded module is handed in
 * as `{ id, version, trusted, activate(api) }`. Each module receives an
 * owner-bound facade from `PluginHost.apiFor(id)` so it cannot write another
 * owner's namespace; activation may return a cleanup disposer.
 */

import { PluginHost, type ActivateResult, type ExtensionApi } from "./hostApi";
import { KERNEL_LIMITS, KernelError } from "./registry";

export type ExtensionState = "disabled" | "running" | "failed" | "blocked";

export interface ExtensionModule {
  /** Manifest id; also the owner id used for API registrations. */
  id: string;
  version?: string;
  /** Built-in / user-authorized modules may run in safe mode. */
  trusted?: boolean;
  /** Called with an owner-bound host API; may return a cleanup disposer. */
  activate: (api: ExtensionApi) => ActivateResult;
}

export interface ExtensionContributions {
  commands: number;
  ui: number;
  diagnostics: number;
}

export interface ExtensionStatus {
  id: string;
  version: string;
  trusted: boolean;
  state: ExtensionState;
  error?: string;
  contributions: ExtensionContributions;
}

interface ModuleEntry {
  module: ExtensionModule;
  version: string;
  trusted: boolean;
  /** User intent: enabled unless explicitly disabled / removed. */
  wanted: boolean;
  state: ExtensionState;
  error?: string;
}

const OWNER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_VERSION_CHARS = 32;
const CONTROL_CHARS =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;

function cleanVersion(version: string): string {
  return version.replace(CONTROL_CHARS, "").slice(0, MAX_VERSION_CHARS);
}

export class ExtensionManager {
  readonly host: PluginHost;
  private readonly modules = new Map<string, ModuleEntry>();
  private safeModeOn = false;

  constructor(host: PluginHost = new PluginHost()) {
    this.host = host;
  }

  get safeMode(): boolean {
    return this.safeModeOn;
  }

  /**
   * Adds a module to the catalog in the disabled state. The owner is not
   * registered with the plugin kernel until `enable` (or `reload`).
   */
  register(module: ExtensionModule): void {
    if (typeof module !== "object" || module === null) {
      throw new KernelError("ERR_KERNEL_INVALID", "extension module must be an object");
    }
    if (typeof module.id !== "string" || !OWNER_ID.test(module.id)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid extension id: ${String(module.id)}`,
      );
    }
    if (typeof module.activate !== "function") {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `extension ${module.id} has no activate function`,
      );
    }
    if (
      module.version !== undefined &&
      (typeof module.version !== "string" || module.version.length === 0)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `extension ${module.id} has an invalid version`,
      );
    }
    if (this.modules.has(module.id)) {
      throw new KernelError(
        "ERR_KERNEL_CONFLICT",
        `extension already registered: ${module.id}`,
      );
    }
    if (this.modules.size >= KERNEL_LIMITS.maxOwners) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `too many extensions: ${this.modules.size + 1} > ${KERNEL_LIMITS.maxOwners}`,
      );
    }
    this.modules.set(module.id, {
      module,
      version:
        module.version === undefined ? "0.0.0" : cleanVersion(module.version),
      trusted: module.trusted === true,
      wanted: false,
      state: "disabled",
    });
  }

  /** Enables and activates a module; returns whether it is running. */
  async enable(id: string): Promise<boolean> {
    const entry = this.modules.get(id);
    if (entry === undefined) return false;
    entry.wanted = true;
    if (this.safeModeOn && !entry.trusted) {
      entry.state = "blocked";
      entry.error = undefined;
      this.host.kernel.report(
        id,
        "warn",
        "extension blocked by safe mode",
        "ERR_KERNEL_SAFE_MODE",
      );
      return false;
    }
    if (entry.state === "running" && this.host.activeOwners().includes(id)) {
      return true;
    }
    return this.start(entry);
  }

  /**
   * Disables a module and rolls back its registrations/effects. The module
   * stays in the catalog so it can be enabled again.
   */
  async disable(id: string): Promise<boolean> {
    const entry = this.modules.get(id);
    if (entry === undefined) return false;
    entry.wanted = false;
    await this.stop(entry);
    entry.state = "disabled";
    entry.error = undefined;
    return true;
  }

  /**
   * Rolls back and re-activates a module. In safe mode an untrusted module
   * stays blocked and `false` is returned.
   */
  async reload(id: string): Promise<boolean> {
    const entry = this.modules.get(id);
    if (entry === undefined) return false;
    entry.wanted = true;
    if (this.safeModeOn && !entry.trusted) {
      await this.stop(entry);
      entry.state = "blocked";
      entry.error = undefined;
      this.host.kernel.report(
        id,
        "warn",
        "extension blocked by safe mode",
        "ERR_KERNEL_SAFE_MODE",
      );
      return false;
    }
    await this.stop(entry);
    return this.start(entry);
  }

  /** Disables and drops a module from the catalog. */
  async remove(id: string): Promise<boolean> {
    const entry = this.modules.get(id);
    if (entry === undefined) return false;
    entry.wanted = false;
    await this.stop(entry);
    this.modules.delete(id);
    return true;
  }

  /**
   * Turns safe mode on/off. Enabling unloads every running untrusted module
   * (remembering that the user wanted it enabled); disabling safe mode
   * re-activates those previously blocked modules. Trusted modules are never
   * affected.
   */
  async setSafeMode(on: boolean): Promise<void> {
    this.safeModeOn = on;
    if (on) {
      for (const entry of this.modules.values()) {
        if (!entry.trusted && entry.wanted) {
          await this.stop(entry);
          entry.state = "blocked";
          entry.error = undefined;
        }
      }
      return;
    }
    for (const entry of this.modules.values()) {
      if (!entry.trusted && entry.wanted && entry.state === "blocked") {
        await this.start(entry);
      }
    }
  }

  /** Snapshot for the future plugin management UI. */
  list(): ExtensionStatus[] {
    const commands = this.host.kernel.listCommands();
    const ui = this.host.kernel.snapshot().ui;
    const statuses: ExtensionStatus[] = [];
    for (const entry of this.modules.values()) {
      const id = entry.module.id;
      const status: ExtensionStatus = {
        id,
        version: entry.version,
        trusted: entry.trusted,
        state: entry.state,
        contributions: {
          commands: commands.filter((item) => item.owner === id).length,
          ui: ui.filter((item) => item.owner === id).length,
          diagnostics: this.host.kernel.diagnostics(id).length,
        },
      };
      if (entry.error !== undefined) status.error = entry.error;
      statuses.push(status);
    }
    return statuses;
  }

  status(id: string): ExtensionStatus | undefined {
    return this.list().find((entry) => entry.id === id);
  }

  /** Best-effort cleanup of active modules, then dispose the host. */
  dispose(): void {
    this.modules.clear();
    this.host.dispose();
  }

  // ---- Internals ----

  private async start(entry: ModuleEntry): Promise<boolean> {
    const id = entry.module.id;
    const ok = await this.host.activate(
      { id, trusted: entry.trusted },
      () => entry.module.activate(this.host.apiFor(id)),
    );
    if (ok) {
      entry.state = "running";
      entry.error = undefined;
      return true;
    }
    entry.state = "failed";
    const diagnostics = this.host.kernel.diagnostics(id);
    const failure = [...diagnostics]
      .reverse()
      .find((item) => item.code === "ERR_KERNEL_ACTIVATE_FAILED");
    entry.error = failure?.message ?? "activation failed";
    return false;
  }

  private async stop(entry: ModuleEntry): Promise<void> {
    const id = entry.module.id;
    if (this.host.activeOwners().includes(id)) {
      await this.host.uninstall(id);
    } else {
      // A failed activation already rolled the owner back; make sure any
      // stray owner state is gone before a retry.
      this.host.kernel.disposeOwner(id);
      this.host.kernel.syncOwners(
        this.host.kernel.owners().filter((owner) => owner.id !== id),
      );
      this.host.composition.disposeOwner(id);
    }
  }
}
