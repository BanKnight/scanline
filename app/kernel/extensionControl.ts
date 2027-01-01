/**
 * Unified extension control (M4 feature 29, ADR 0002 §2/§6).
 *
 * `ExtensionManager` owns host-registered TSX modules and `NshExtensionLoader`
 * owns installed NSH extension packages; both share one `PluginHost`. This
 * facade presents one status list and one safe-mode switch over both sources
 * so host views never need to know which loader owns a given id.
 *
 * Enable/disable/reload/remove route to the owning source; signed packages
 * install/upgrade through the NSH loader (`install`). NSH packages are
 * imported and activated once at startup, so re-enabling or reloading an
 * NSH package after activation returns `false` and leaves it blocked until a
 * restart; the loader reports the restart diagnostic itself.
 */

import type { PluginHost } from "./hostApi";
import type { ExtensionManager, ExtensionState } from "./manager";
import type {
  NshExtensionInstallResult,
  NshExtensionLoader,
  NshExtensionRecordState,
} from "./nshExtensions";

export type ManagedExtensionSource = "host" | "nsh";
export type ManagedExtensionState = ExtensionState | NshExtensionRecordState;

export interface ManagedExtensionContributions {
  commands: number;
  ui: number;
  settings: number;
  diagnostics: number;
}

export interface ManagedExtensionStatus {
  id: string;
  source: ManagedExtensionSource;
  version: string;
  build: number;
  trusted: boolean;
  state: ManagedExtensionState;
  error?: string;
  contributions: ManagedExtensionContributions;
}

export interface ExtensionControlOptions {
  /** Host whose kernel supplies contribution and diagnostic counts. */
  host: PluginHost;
  manager?: ExtensionManager;
  loader?: NshExtensionLoader | null;
  /** Called after any control action so host views can refresh. */
  onChange?: () => void;
}

export class ExtensionControl {
  readonly host: PluginHost;
  private readonly manager: ExtensionManager | undefined;
  private readonly loader: NshExtensionLoader | null;
  private readonly onChange: (() => void) | undefined;

  constructor(options: ExtensionControlOptions) {
    this.host = options.host;
    this.manager = options.manager;
    this.loader = options.loader ?? null;
    this.onChange = options.onChange;
  }

  /** True when either source has safe mode enabled. */
  get safeMode(): boolean {
    return (
      (this.manager?.safeMode ?? false) || (this.loader?.safeMode ?? false)
    );
  }

  /** Unified, id-sorted status list across host modules and NSH packages. */
  list(): ManagedExtensionStatus[] {
    const snapshot = this.host.kernel.snapshot();
    const diagnostics = this.host.kernel.diagnostics();
    const contributionsFor = (id: string): ManagedExtensionContributions => ({
      commands: snapshot.commands.filter((item) => item.owner === id).length,
      ui: snapshot.ui.filter((item) => item.owner === id).length,
      settings: this.host.kernel.listSettingDefs(id).length,
      diagnostics: diagnostics.filter((item) => item.owner === id).length,
    });
    const statuses: ManagedExtensionStatus[] = [];
    const seen = new Set<string>();
    if (this.manager !== undefined) {
      for (const entry of this.manager.list()) {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        statuses.push({
          id: entry.id,
          source: "host",
          version: entry.version,
          build: 0,
          trusted: entry.trusted,
          state: entry.state,
          ...(entry.error === undefined ? {} : { error: entry.error }),
          contributions: contributionsFor(entry.id),
        });
      }
    }
    if (this.loader !== null) {
      for (const entry of this.loader.statuses()) {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        statuses.push({
          id: entry.id,
          source: "nsh",
          version: entry.version,
          build: entry.build,
          trusted: false,
          state: entry.state,
          ...(entry.error === undefined ? {} : { error: entry.error }),
          contributions: contributionsFor(entry.id),
        });
      }
    }
    return statuses.sort((a, b) => a.id.localeCompare(b.id));
  }

  status(id: string): ManagedExtensionStatus | undefined {
    return this.list().find((entry) => entry.id === id);
  }

  /**
   * Applies the switch to both sources even if one source throws; the first
   * failure is rethrown after both have been attempted.
   */
  async setSafeMode(on: boolean): Promise<void> {
    const next = on === true;
    let failure: unknown;
    try {
      try {
        await this.manager?.setSafeMode(next);
      } catch (cause) {
        failure = cause;
      }
      try {
        await this.loader?.setSafeMode(next);
      } catch (cause) {
        failure ??= cause;
      }
    } finally {
      this.notify();
    }
    if (failure !== undefined) throw failure;
  }

  async enable(id: string): Promise<boolean> {
    try {
      const source = this.sourceOf(id);
      if (source === "host" && this.manager !== undefined) {
        return await this.manager.enable(id);
      }
      if (source === "nsh" && this.loader !== null) {
        return await this.loader.enable(id);
      }
      return false;
    } finally {
      this.notify();
    }
  }

  async disable(id: string): Promise<boolean> {
    try {
      const source = this.sourceOf(id);
      if (source === "host" && this.manager !== undefined) {
        return await this.manager.disable(id);
      }
      if (source === "nsh" && this.loader !== null) {
        return await this.loader.disable(id);
      }
      return false;
    } finally {
      this.notify();
    }
  }

  async reload(id: string): Promise<boolean> {
    try {
      const source = this.sourceOf(id);
      if (source === "host" && this.manager !== undefined) {
        return await this.manager.reload(id);
      }
      if (source === "nsh" && this.loader !== null) {
        return await this.loader.reload(id);
      }
      return false;
    } finally {
      this.notify();
    }
  }

  /**
   * Installs or upgrades a signed NSH package from bytes or a staged id.
   * Resolves with the loader's `{id, ok, error}` result; without an NSH
   * loader it reports a refusal instead of throwing.
   */
  async install(
    source: Uint8Array | ArrayBuffer | string,
  ): Promise<NshExtensionInstallResult> {
    try {
      if (this.loader === null) {
        return {
          id: "",
          ok: false,
          error: "NSH extension loading is not available",
        };
      }
      return await this.loader.install(source);
    } finally {
      this.notify();
    }
  }

  async remove(id: string): Promise<boolean> {
    try {
      const source = this.sourceOf(id);
      if (source === "host" && this.manager !== undefined) {
        return await this.manager.remove(id);
      }
      if (source === "nsh" && this.loader !== null) {
        try {
          await this.loader.uninstall(id);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    } finally {
      this.notify();
    }
  }

  /** Disposes the NSH loader, then the host (through the manager if present). */
  dispose(): void {
    this.loader?.dispose();
    if (this.manager !== undefined) {
      this.manager.dispose();
    } else {
      this.host.dispose();
    }
  }

  private sourceOf(id: string): ManagedExtensionSource | null {
    if (typeof id !== "string") return null;
    if (this.manager?.status(id) !== undefined) return "host";
    if (
      this.loader !== null &&
      this.loader.statuses().some((entry) => entry.id === id)
    ) {
      return "nsh";
    }
    return null;
  }

  private notify(): void {
    try {
      this.onChange?.();
    } catch {
      // A host view refresh must never fail a control action.
    }
  }
}
