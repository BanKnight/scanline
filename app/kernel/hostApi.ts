/**
 * Public extension API and host lifecycle orchestration (ADR 0002 §1/§2/§5).
 *
 * The host shares one `ExtensionApi` adapter over `PluginKernel`; each
 * loaded extension receives an owner-bound facade from `PluginHost.apiFor`,
 * so calls naming another owner are refused before reaching the kernel. This
 * is a guard against accidental cross-owner writes, not a sandbox boundary
 * (same-VM trust model, ADR 0002 §1).
 */

import {
  KERNEL_API_VERSION,
  KernelError,
  PluginKernel,
  isValidOwnerId,
  type CommandDef,
  type DiagnosticLevel,
  type Disposer,
  type EventListener,
  type OwnerSpec,
  type SettingDef,
  type ThemeDef,
  type UiContribution,
} from "./registry";
import {
  CompositionKernel,
  type CompositionContext,
  type ServiceFactory,
  type ServiceOptions,
} from "./composition";
import {
  AuthorizationKernel,
  type AuthorizationContext,
  type AuthorizationResult,
} from "./authorization";
import {
  NamespaceHost,
  type HostAiExplainOutcome,
  type HostAiStatus,
  type HostAuditEvent,
  type HostBlockDeleteOutcome,
  type HostBlockSnapshot,
  type HostExecOutcome,
  type HostNamespaceProvider,
  type HostPluginInfo,
  type HostSessionCloseOutcome,
  type HostSessionSummary,
  type HostTerminalStatus,
  type HostTerminalWriteOutcome,
  type HostTransportRuleDraft,
  type HostTransportRuleOutcome,
  type HostTransportStatus,
  type HostTrustRule,
  type HostTrustRuleOutcome,
} from "./namespaces";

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
    /** Declares a host-rendered control for one of the owner's settings. */
    register(owner: string, def: SettingDef, options?: RegisterOptions): Disposer;
  };
  /**
   * Terminal theme contributions (ADR 0001 §6): palette token overrides and
   * picker metadata. First-party themes register through this same surface
   * as `core`; a theme only supplies bounded validated tokens, never raw CSS.
   */
  readonly themes: {
    register(
      owner: string,
      def: ThemeDef,
      options?: RegisterOptions,
    ): Disposer;
  };
  readonly diagnostics: {
    report(owner: string, message: string, level?: DiagnosticLevel): void;
  };
  /**
   * Composition layer (ADR 0002 §5): owner-scoped reversible effects and
   * injectable services. Sharing the host lifecycle means uninstall / failed
   * activation / dispose rolls these back together with the registry.
   */
  readonly services: {
    effect(owner: string, fn: () => void | Disposer): Disposer;
    provide<T>(
      owner: string,
      name: string,
      value: T,
      options?: ServiceOptions<T>,
    ): Disposer;
    provideFactory<T>(
      owner: string,
      name: string,
      create: ServiceFactory<T>,
      options?: ServiceOptions<T>,
    ): Disposer;
    get<T = unknown>(owner: string, name: string): T | undefined;
  };
  /**
   * Business authorization check (ADR 0002 §3). Default deny; every decision
   * is recorded in the host authorization audit ring. Host operations must
   * call this before touching sensitive resources — the check itself does not
   * grant anything.
   */
  readonly authorization: {
    check(
      owner: string,
      capability: string,
      resource?: string,
      context?: AuthorizationContext,
    ): AuthorizationResult;
  };
  /**
   * Business namespaces (ADR 0002 §1/§3). Every call checks authorization
   * (default deny, audited) and returns bounded sanitized copies; denial
   * throws `ERR_KERNEL_DENIED`.
   */
  readonly sessions: {
    list(owner: string): HostSessionSummary[];
    /**
     * Open a new terminal session/tab in the host (authorization
     * `sessions.write` on `workspace` + audit). Returns the new session id,
     * or null when the host refused (busy overlay or unavailable).
     */
    create(owner: string): string | null;
    /**
     * Requests closing one session through the host confirmation overlay
     * (authorization `sessions.write` on `session:<id>` + trust audit).
     * Returns `pending` when the overlay opened and `refused` otherwise; only
     * the user's approval closes the session.
     */
    close(
      owner: string,
      sessionId: string,
      task?: string,
    ): HostSessionCloseOutcome;
  };
  readonly blocks: {
    recent(owner: string, sessionId: string, limit?: number): HostBlockSnapshot[];
    /**
     * Re-run a captured block's command through the host trust gate
     * (authorization `blocks.exec` + approval/allowlist + audit). Returns
     * `allowed` when an allowlist rule ran it, `pending` when the approval
     * overlay opened, `refused` otherwise.
     */
    rerun(owner: string, sessionId: string, blockId: number): HostExecOutcome;
    /**
     * Request deleting a finished captured block through the host
     * confirmation overlay (authorization `blocks.delete` on `session:<id>` +
     * trust audit). Returns `pending` when the overlay opened and `refused`
     * otherwise; only the user's approval deletes the block and deletion is
     * never allowlisted.
     */
    delete(
      owner: string,
      sessionId: string,
      blockId: number,
      task?: string,
    ): HostBlockDeleteOutcome;
  };
  readonly trust: {
    rules(owner: string): HostTrustRule[];
    /**
     * Requests adding an allowlist rule through the host trust gate
     * (authorization `trust.write` on `scope:global` / `scope:terminal` +
     * user confirmation overlay + trust audit). Returns `pending` when the
     * overlay opened and `refused` otherwise; the extension never writes the
     * allowlist directly.
     */
    requestRule(
      owner: string,
      pattern: string,
      scope?: "global" | "terminal",
    ): HostTrustRuleOutcome;
    /**
     * Requests removing one allowlist rule through the host trust gate
     * (authorization `trust.write` on the rule's scope resource + user
     * confirmation overlay + trust audit). Returns `pending` when the
     * overlay opened and `refused` otherwise; only the user's approval
     * removes the rule, never the extension directly.
     */
    requestRuleRemoval(owner: string, ruleId: string): HostTrustRuleOutcome;
  };
  readonly audit: {
    recent(owner: string, limit?: number): HostAuditEvent[];
  };
  readonly terminals: {
    status(owner: string): HostTerminalStatus;
    /**
     * Request a single-line command in a live session through the host trust
     * gate (authorization `terminals.exec` + approval/allowlist + audit).
     * Never writes raw PTY bytes; see `blocks.rerun` for outcome semantics.
     */
    exec(
      owner: string,
      sessionId: string,
      command: string,
      task?: string,
    ): HostExecOutcome;
    /**
     * Request writing raw text (newline / carriage return / tab allowed) into
     * a live session through the host confirmation overlay (authorization
     * `terminals.write` on `session:<id>` + trust audit). Never writes the
     * PTY directly and is never allowlisted; returns `pending` when the
     * overlay opened and `refused` otherwise.
     */
    write(
      owner: string,
      sessionId: string,
      text: string,
      task?: string,
    ): HostTerminalWriteOutcome;
  };
  readonly transports: {
    status(owner: string): HostTransportStatus;
    /**
     * Request saving one tunnel rule into the vault through the host
     * confirmation overlay (authorization `transports.write` on
     * `scope:global` for the global library or `host:<id>` for a host rule
     * + trust audit). The extension never writes the vault directly; the
     * host saves the rule only after the user approves, and tunnel rules are
     * never allowlisted. Returns `pending` when the overlay opened and
     * `refused` otherwise.
     */
    requestRule(
      owner: string,
      hostId: string,
      draft: HostTransportRuleDraft,
      task?: string,
    ): HostTransportRuleOutcome;
  };
  readonly ai: {
    status(owner: string): HostAiStatus;
    /**
     * Request an AI explanation of one finished captured block through the
     * host confirmation overlay (authorization `ai.explain` on
     * `session:<id>` + trust audit). The host calls the configured provider
     * only after the user approves and writes the result onto the block; the
     * extension never receives the endpoint, API key or response body.
     * Returns `pending` when the overlay opened and `refused` otherwise.
     */
    explain(
      owner: string,
      sessionId: string,
      blockId: number,
      task?: string,
    ): HostAiExplainOutcome;
  };
  readonly plugins: {
    list(owner: string): HostPluginInfo[];
  };
}

function requireLoadedOwner(kernel: PluginKernel, owner: string): void {
  if (!kernel.hasOwner(owner)) {
    kernel.report(
      owner,
      "warn",
      "service access from an unknown owner",
      "ERR_KERNEL_UNKNOWN_OWNER",
    );
    throw new KernelError(
      "ERR_KERNEL_UNKNOWN_OWNER",
      `owner is not loaded: ${String(owner)}`,
    );
  }
}

function ensureScope(composition: CompositionKernel, owner: string): void {
  if (!composition.hasScope(owner)) composition.scope(owner);
}

export function createExtensionApi(
  kernel: PluginKernel,
  composition: CompositionKernel = new CompositionKernel(),
  authorization: AuthorizationKernel = new AuthorizationKernel(),
  namespaces: NamespaceHost = new NamespaceHost(authorization),
  boundOwner?: string,
  allowedOwners?: ReadonlySet<string>,
  admitOwner?: (owner: string) => boolean,
): ExtensionApi {
  const requireOwnerMatch = (owner: string): void => {
    if (boundOwner !== undefined && owner !== boundOwner) {
      throw new KernelError(
        "ERR_KERNEL_DENIED",
        "extension api is bound to another owner",
      );
    }
    if (
      allowedOwners !== undefined &&
      !allowedOwners.has(owner) &&
      (admitOwner === undefined || !admitOwner(owner))
    ) {
      throw new KernelError(
        "ERR_KERNEL_DENIED",
        "extension api is restricted to installed extension owners",
      );
    }
  };
  const requireReplaceAllowed = (options?: RegisterOptions): void => {
    if (allowedOwners !== undefined && options?.replace === true) {
      throw new KernelError(
        "ERR_KERNEL_DENIED",
        "shared extension api cannot replace existing contributions",
      );
    }
  };
  return Object.freeze({
    version: KERNEL_API_VERSION,
    commands: Object.freeze({
      register: (
        owner: string,
        def: CommandDef,
        options?: RegisterOptions,
      ): Disposer => {
        requireOwnerMatch(owner);
        requireReplaceAllowed(options);
        return kernel.registerCommand(owner, def, options);
      },
    }),
    ui: Object.freeze({
      slot: (
        owner: string,
        slot: string,
        contribution: UiContribution,
        options?: RegisterOptions,
      ): Disposer => {
        requireOwnerMatch(owner);
        requireReplaceAllowed(options);
        return kernel.registerUi(owner, slot, contribution, options);
      },
    }),
    events: Object.freeze({
      on: (owner: string, event: string, listener: EventListener): Disposer => {
        requireOwnerMatch(owner);
        return kernel.on(owner, event, listener);
      },
    }),
    settings: Object.freeze({
      get: (owner: string, key: string): string | undefined => {
        requireOwnerMatch(owner);
        if (allowedOwners !== undefined && kernel.isSecretSetting(owner, key)) {
          throw new KernelError(
            "ERR_KERNEL_DENIED",
            "secret settings are not readable through the shared extension api",
          );
        }
        return kernel.getSetting(owner, key);
      },
      set: (owner: string, key: string, value: string): void => {
        requireOwnerMatch(owner);
        kernel.setSetting(owner, key, value);
      },
      remove: (owner: string, key: string): boolean => {
        requireOwnerMatch(owner);
        return kernel.removeSetting(owner, key);
      },
      register: (
        owner: string,
        def: SettingDef,
        options?: RegisterOptions,
      ): Disposer => {
        requireOwnerMatch(owner);
        requireReplaceAllowed(options);
        return kernel.registerSetting(owner, def, options);
      },
    }),
    themes: Object.freeze({
      register: (
        owner: string,
        def: ThemeDef,
        options?: RegisterOptions,
      ): Disposer => {
        requireOwnerMatch(owner);
        requireReplaceAllowed(options);
        return kernel.registerTheme(owner, def, options);
      },
    }),
    diagnostics: Object.freeze({
      report: (
        owner: string,
        message: string,
        level: DiagnosticLevel = "info",
      ): void => {
        requireOwnerMatch(owner);
        kernel.report(owner, level, message);
      },
    }),
    services: Object.freeze({
      effect(owner: string, fn: () => void | Disposer): Disposer {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        ensureScope(composition, owner);
        return composition.effect(owner, fn);
      },
      provide<T>(
        owner: string,
        name: string,
        value: T,
        options?: ServiceOptions<T>,
      ): Disposer {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        ensureScope(composition, owner);
        return composition.provide(owner, name, value, options);
      },
      provideFactory<T>(
        owner: string,
        name: string,
        create: ServiceFactory<T>,
        options?: ServiceOptions<T>,
      ): Disposer {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        ensureScope(composition, owner);
        return composition.provideFactory(owner, name, create, options);
      },
      get<T = unknown>(owner: string, name: string): T | undefined {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return composition.get<T>(name);
      },
    }),
    authorization: Object.freeze({
      check(
        owner: string,
        capability: string,
        resource?: string,
        context?: AuthorizationContext,
      ): AuthorizationResult {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return authorization.check(owner, capability, resource, context);
      },
    }),
    sessions: Object.freeze({
      list(owner: string): HostSessionSummary[] {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.sessionsList(owner);
      },
      create(owner: string): string | null {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.sessionsCreate(owner);
      },
      close(
        owner: string,
        sessionId: string,
        task?: string,
      ): HostSessionCloseOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.sessionsClose(owner, sessionId, task);
      },
    }),
    blocks: Object.freeze({
      recent(
        owner: string,
        sessionId: string,
        limit?: number,
      ): HostBlockSnapshot[] {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.blocksRecent(owner, sessionId, limit);
      },
      rerun(owner: string, sessionId: string, blockId: number): HostExecOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.blocksRerun(owner, sessionId, blockId);
      },
      delete(
        owner: string,
        sessionId: string,
        blockId: number,
        task?: string,
      ): HostBlockDeleteOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.blocksDelete(owner, sessionId, blockId, task);
      },
    }),
    trust: Object.freeze({
      rules(owner: string): HostTrustRule[] {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.trustRules(owner);
      },
      requestRule(
        owner: string,
        pattern: string,
        scope?: "global" | "terminal",
      ): HostTrustRuleOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.trustRequestRule(owner, pattern, scope);
      },
      requestRuleRemoval(owner: string, ruleId: string): HostTrustRuleOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.trustRequestRuleRemoval(owner, ruleId);
      },
    }),
    audit: Object.freeze({
      recent(owner: string, limit?: number): HostAuditEvent[] {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.auditRecent(owner, limit);
      },
    }),
    terminals: Object.freeze({
      status(owner: string): HostTerminalStatus {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.terminalStatus(owner);
      },
      exec(
        owner: string,
        sessionId: string,
        command: string,
        task?: string,
      ): HostExecOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.terminalsExec(owner, sessionId, command, task);
      },
      write(
        owner: string,
        sessionId: string,
        text: string,
        task?: string,
      ): HostTerminalWriteOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.terminalsWrite(owner, sessionId, text, task);
      },
    }),
    transports: Object.freeze({
      status(owner: string): HostTransportStatus {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.transportStatus(owner);
      },
      requestRule(
        owner: string,
        hostId: string,
        draft: HostTransportRuleDraft,
        task?: string,
      ): HostTransportRuleOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.transportsRequestRule(owner, hostId, draft, task);
      },
    }),
    ai: Object.freeze({
      status(owner: string): HostAiStatus {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.aiStatus(owner);
      },
      explain(
        owner: string,
        sessionId: string,
        blockId: number,
        task?: string,
      ): HostAiExplainOutcome {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.aiExplain(owner, sessionId, blockId, task);
      },
    }),
    plugins: Object.freeze({
      list(owner: string): HostPluginInfo[] {
        requireOwnerMatch(owner);
        requireLoadedOwner(kernel, owner);
        return namespaces.pluginsList(owner);
      },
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
  readonly composition: CompositionKernel;
  readonly authorization: AuthorizationKernel;
  readonly namespaces: NamespaceHost;
  readonly api: ExtensionApi;
  readonly lifecycle: LifecycleGate;
  private readonly loaded = new Map<string, LoadedExtension>();

  constructor(
    kernel: PluginKernel = new PluginKernel(),
    composition?: CompositionKernel,
    authorization?: AuthorizationKernel,
    hostData?: HostNamespaceProvider,
  ) {
    this.kernel = kernel;
    this.composition =
      composition ??
      new CompositionKernel({
        report: (owner, level, message, code) =>
          this.kernel.report(owner, level, message, code),
        events: {
          on: (owner, event, listener) => this.kernel.on(owner, event, listener),
          emit: (event, payload) => this.kernel.emit(event, payload),
        },
      });
    this.authorization =
      authorization ??
      new AuthorizationKernel({
        ownerExists: (owner) => this.kernel.hasOwner(owner),
      });
    this.namespaces = new NamespaceHost(this.authorization, hostData);
    this.api = createExtensionApi(
      kernel,
      this.composition,
      this.authorization,
      this.namespaces,
    );
    this.lifecycle = new LifecycleGate();
  }

  /**
   * Returns an `ExtensionApi` facade bound to one extension owner. Loaded
   * extensions receive this facade; calls naming any other owner throw
   * `ERR_KERNEL_DENIED` before touching the kernel.
   */
  apiFor(owner: string): ExtensionApi {
    if (!isValidOwnerId(owner)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid extension owner: ${String(owner)}`,
      );
    }
    return createExtensionApi(
      this.kernel,
      this.composition,
      this.authorization,
      this.namespaces,
      owner,
    );
  }

  /**
   * Returns the shared API surface handed to NSH extension packages, limited
   * to the installed extension owner set. NSH passes one API object to every
   * package without an owner id (ADR 0002 §1); this facade denies host/trusted
   * owners, secret reads and contribution replacement. The set is read live,
   * so removing an owner revokes access for pending callbacks.
   */
  apiForOwners(
    owners: ReadonlySet<string>,
    admitOwner?: (owner: string) => boolean,
  ): ExtensionApi {
    for (const owner of owners) {
      if (!isValidOwnerId(owner)) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `invalid extension owner: ${String(owner)}`,
        );
      }
    }
    return createExtensionApi(
      this.kernel,
      this.composition,
      this.authorization,
      this.namespaces,
      undefined,
      owners,
      admitOwner,
    );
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
    const removed = this.kernel.syncOwners(owners);
    for (const owner of removed) {
      this.composition.disposeOwner(owner);
      this.authorization.clearOwner(owner);
    }
    return removed;
  }

  /**
   * Activates one extension inside the serialized lifecycle gate. The
   * callback receives the owner's composition scope; on failure both the
   * composition effects/services and the registry's residual registrations
   * are rolled back, the failure is reported, and `false` is returned.
   */
  async activate(
    owner: OwnerSpec,
    activate: (ctx: CompositionContext) => ActivateResult,
  ): Promise<boolean> {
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
      if (this.kernel.hasOwner(owner.id)) {
        // Owners registered outside this host lifecycle (for example an NSH
        // package synced by `NshExtensionLoader`) keep their namespace; a
        // host module must not silently take over the id and its trust flag.
        this.kernel.report(
          owner.id,
          "error",
          "owner conflicts with an existing host owner",
          "ERR_KERNEL_CONFLICT",
        );
        return false;
      }
      const owners = this.kernel.owners().filter((entry) => entry.id !== owner.id);
      this.kernel.syncOwners([...owners, owner]);
      let ctx: CompositionContext;
      try {
        ctx = this.composition.scope(owner.id);
      } catch (cause) {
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
      try {
        const result = await activate(ctx);
        const cleanup = typeof result === "function" ? result : undefined;
        this.loaded.set(owner.id, { id: owner.id, cleanup });
        return true;
      } catch (cause) {
        // Activation failure: clear residual composition/service state and
        // registry registrations, then forget the owner.
        this.loaded.delete(owner.id);
        this.composition.disposeOwner(owner.id);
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
   * composition effect/service and registry registration and clears its
   * settings. Cleanup errors are reported and never prevent host rollback.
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
      this.composition.disposeOwner(owner);
      this.kernel.disposeOwner(owner);
      this.authorization.clearOwner(owner);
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

  /** Best-effort cleanup of active extensions, then roll back both ledgers. */
  dispose(): void {
    for (const entry of this.loaded.values()) {
      if (entry.cleanup === undefined) continue;
      try {
        const result = entry.cleanup();
        if (result !== undefined && typeof (result as PromiseLike<unknown>).then === "function") {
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
    this.composition.dispose();
    this.authorization.dispose();
    this.kernel.dispose();
  }
}
