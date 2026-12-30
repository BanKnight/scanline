/**
 * Public extension API and host lifecycle orchestration (ADR 0002 §1/§2/§5).
 *
 * One frozen `ExtensionApi` object is passed to every loaded extension; it is
 * a thin adapter over `PluginKernel`. Owner ids are self-reported and only
 * used for attribution/diagnostics (same-VM trust model, ADR 0002 §1).
 */

import {
  KERNEL_API_VERSION,
  KernelError,
  PluginKernel,
  type CommandDef,
  type DiagnosticLevel,
  type Disposer,
  type EventListener,
  type OwnerSpec,
  type UiContribution,
} from "./registry";

export interface RegisterOptions {
  /** Trusted owners only; replaces the existing contribution (restored on dispose). */
  replace?: boolean;
}

/** The narrow API surface visible to extensions. */
export interface ExtensionApi {
  readonly version: number;
  readonly commands: {
    register(owner: string, def: CommandDef, options?: RegisterOptions): Disposer;
  };
  readonly ui: {
    slot(
      owner: string,
      slot: string,
      contribution: UiContribution,
      options?: RegisterOptions,
    ): Disposer;
  };
  readonly events: {
    /** Observe-only subscription; extensions never enter per-byte hot paths. */
    on(owner: string, event: string, listener: EventListener): Disposer;
  };
  readonly settings: {
    get(owner: string, key: string): string | undefined;
    set(owner: string, key: string, value: string): void;
    remove(owner: string, key: string): boolean;
  };
  readonly diagnostics: {
    report(owner: string, message: string, level?: DiagnosticLevel): void;
  };
}

export function createExtensionApi(kernel: PluginKernel): ExtensionApi {
  return Object.freeze({
    version: KERNEL_API_VERSION,
    commands: Object.freeze({
      register: (
        owner: string,
        def: CommandDef,
        options?: RegisterOptions,
      ): Disposer => kernel.registerCommand(owner, def, options),
    }),
    ui: Object.freeze({
      slot: (
        owner: string,
        slot: string,
        contribution: UiContribution,
        options?: RegisterOptions,
      ): Disposer => kernel.registerUi(owner, slot, contribution, options),
    }),
    events: Object.freeze({
      on: (owner: string, event: string, listener: EventListener): Disposer =>
        kernel.on(owner, event, listener),
    }),
    settings: Object.freeze({
      get: (owner: string, key: string): string | undefined =>
        kernel.getSetting(owner, key),
      set: (owner: string, key: string, value: string): void =>
        kernel.setSetting(owner, key, value),
      remove: (owner: string, key: string): boolean =>
        kernel.removeSetting(owner, key),
    }),
    diagnostics: Object.freeze({
      report: (
        owner: string,
        message: string,
        level: DiagnosticLevel = "info",
      ): void => kernel.report(owner, level, message),
    }),
  });
}

export type ActivateResult = void | Disposer | Promise<void | Disposer>;

/**
 * Serializes install / uninstall / enable / disable / reload operations and
 * rejects reentrant calls made from inside an activation or cleanup callback
 * (ADR 0002 §2).
 */
export class LifecycleGate {
  private tail: Promise<void> = Promise.resolve();
  private running = false;

  get busy(): boolean {
    return this.running;
  }

  run<T>(task: () => T | Promise<T>): Promise<T> {
    if (this.running) {
      return Promise.reject(
        new KernelError(
          "ERR_KERNEL_REENTRANT",
          "lifecycle operation re-entered from an activation or cleanup callback",
        ),
      );
    }
    const next = this.tail.then(async () => {
      this.running = true;
      try {
        return await task();
      } finally {
        this.running = false;
      }
    });
    this.tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

interface LoadedExtension {
  id: string;
  cleanup?: Disposer;
}

/**
 * Host-side controller: owns the kernel + extension API, tracks loaded
 * extensions and isolates activation/cleanup failures so one extension never
 * blocks terminal startup or another owner's rollback (ADR 0002 §2/§6).
 */
export class PluginHost {
  readonly kernel: PluginKernel;
  readonly api: ExtensionApi;
  readonly lifecycle: LifecycleGate;
  private readonly loaded = new Map<string, LoadedExtension>();

  constructor(kernel: PluginKernel = new PluginKernel()) {
    this.kernel = kernel;
    this.api = createExtensionApi(kernel);
    this.lifecycle = new LifecycleGate();
  }

  /**
   * Reconciles the manifest's owner set. Owners that disappeared are
   * unloaded with full rollback; returns the removed owner ids.
   */
  syncOwners(owners: readonly OwnerSpec[]): string[] {
    const next = new Set(owners.map((owner) => owner.id));
    for (const owner of [...this.loaded.keys()]) {
      if (!next.has(owner)) this.loaded.delete(owner);
    }
    return this.kernel.syncOwners(owners);
  }

  /**
   * Activates one extension inside the serialized lifecycle gate. On failure
   * the owner's residual registrations are rolled back, the failure is
   * reported to diagnostics, and `false` is returned (never throws).
   */
  async activate(owner: OwnerSpec, activate: () => ActivateResult): Promise<boolean> {
    return this.lifecycle.run(async () => {
      if (this.loaded.has(owner.id)) {
        this.kernel.report(
          owner.id,
          "error",
          "owner is already active; uninstall before activating again",
          "ERR_KERNEL_CONFLICT",
        );
        return false;
      }
      const owners = this.kernel.owners().filter((entry) => entry.id !== owner.id);
      this.kernel.syncOwners([...owners, owner]);
      try {
        const result = await activate();
        const cleanup = typeof result === "function" ? result : undefined;
        this.loaded.set(owner.id, { id: owner.id, cleanup });
        return true;
      } catch (cause) {
        // Activation failure: clear residual registrations and forget owner.
        this.loaded.delete(owner.id);
        this.kernel.disposeOwner(owner.id);
        this.kernel.syncOwners(
          this.kernel.owners().filter((entry) => entry.id !== owner.id),
        );
        this.kernel.report(
          owner.id,
          "error",
          `activation failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          "ERR_KERNEL_ACTIVATE_FAILED",
        );
        return false;
      }
    });
  }

  /**
   * Runs the extension's cleanup disposer (if any), then rolls back every
   * registration and clears its settings. Cleanup errors are reported and
   * never prevent the host rollback.
   */
  async uninstall(owner: string): Promise<boolean> {
    return this.lifecycle.run(async () => {
      const entry = this.loaded.get(owner);
      if (entry === undefined) return false;
      this.loaded.delete(owner);
      if (entry.cleanup !== undefined) {
        try {
          await entry.cleanup();
        } catch (cause) {
          this.kernel.report(
            owner,
            "error",
            `cleanup failed: ${cause instanceof Error ? cause.message : String(cause)}`,
            "ERR_KERNEL_CLEANUP_FAILED",
          );
        }
      }
      this.kernel.disposeOwner(owner);
      this.kernel.syncOwners(
        this.kernel.owners().filter((item) => item.id !== owner),
      );
      return true;
    });
  }

  /** Ids currently activated in this host session. */
  activeOwners(): string[] {
    return [...this.loaded.keys()];
  }

  /** Best-effort cleanup of active extensions, then roll back the kernel. */
  dispose(): void {
    for (const entry of this.loaded.values()) {
      if (entry.cleanup === undefined) continue;
      try {
        const result = entry.cleanup();
        if (result !== undefined && typeof (result as PromiseLike<void>).then === "function") {
          void Promise.resolve(result).then(undefined, (cause: unknown) => {
            this.kernel.report(
              entry.id,
              "error",
              `cleanup failed: ${cause instanceof Error ? cause.message : String(cause)}`,
              "ERR_KERNEL_CLEANUP_FAILED",
            );
          });
        }
      } catch (cause) {
        this.kernel.report(
          entry.id,
          "error",
          `cleanup failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          "ERR_KERNEL_CLEANUP_FAILED",
        );
      }
    }
    this.loaded.clear();
    this.kernel.dispose();
  }
}
