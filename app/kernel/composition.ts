/**
 * Scanline composition kernel (M4 feature 29, ADR 0002 §5).
 *
 * Cordis-style service/inject/typed-events/effects layer underneath the public
 * extension API. Every registration is an owner-scoped, idempotent,
 * reverse-order reversible effect so the composition kernel and the host
 * registry share one lifetime: when `PluginHost` uninstalls, rolls back a
 * failed activation or disposes, it tears down both ledgers together.
 *
 * Service entries declare `inject` dependencies. A service becomes active
 * only while every dependency is active; losing a dependency deactivates the
 * dependent (calling its `dispose` callback) and cascades transitively, and a
 * restored dependency reactivates it. Duplicate service names are rejected:
 * only one provider per name exists, and third-party owners cannot override
 * core services. Owner ids remain attribution/diagnostic labels (same-VM trust
 * model, ADR 0002 §1), not a security boundary.
 */

import {
  KernelError,
  type Diagnostic,
  type DiagnosticLevel,
  type Disposer,
} from "./registry";

/** Operational caps for the composition layer (stability bounds, not isolation). */
export const COMPOSITION_LIMITS = {
  maxOwners: 32,
  effectsPerOwner: 64,
  servicesPerOwner: 16,
  listenersPerOwner: 16,
  totalServices: 64,
  totalListeners: 64,
  maxDependencies: 16,
  diagnostics: 200,
} as const;

export type ServiceState = "pending" | "active";

export interface ServiceOptions<T = unknown> {
  /** Service names that must be active before this service activates. */
  inject?: readonly string[];
  /** Called when an active service deactivates or is disposed. */
  dispose?: (value: T) => void;
}

export type ServiceFactory<T> = (
  deps: Readonly<Record<string, unknown>>,
) => T;

/**
 * Optional bridge used by `PluginHost` so composition typed events and the
 * host registry's observe-only event bus share one listener ledger instead of
 * maintaining two event systems. Standalone kernels use their own bus.
 */
export interface CompositionEventBridge {
  on(
    owner: string,
    event: string,
    listener: (payload: unknown) => void | Promise<void>,
  ): Disposer;
  emit(event: string, payload?: unknown): number;
}

export interface CompositionOptions {
  /** Forward diagnostics to the host kernel (or another sink). */
  report?: (
    owner: string,
    level: DiagnosticLevel,
    message: string,
    code?: string,
  ) => void;
  /** Share an existing event bus instead of the composition kernel's own. */
  events?: CompositionEventBridge;
}

/** The owner-scoped context an extension uses inside its activation. */
export interface CompositionContext {
  readonly owner: string;
  /**
   * Registers a reversible side effect. `fn` runs immediately and may return
   * a cleaner; the cleaner runs when the returned disposer is called or the
   * owner is disposed, in reverse registration order.
   */
  effect(fn: () => void | Disposer): Disposer;
  /** Provides a direct service value; active once `inject` dependencies exist. */
  provide<T>(
    name: string,
    value: T,
    options?: ServiceOptions<T>,
  ): Disposer;
  /** Provides a lazily created service from its injected dependencies. */
  provideFactory<T>(
    name: string,
    create: ServiceFactory<T>,
    options?: ServiceOptions<T>,
  ): Disposer;
  get<T = unknown>(name: string): T | undefined;
  on(
    event: string,
    listener: (payload: unknown) => void | Promise<void>,
  ): Disposer;
  emit(event: string, payload?: unknown): number;
  report(message: string, level?: DiagnosticLevel, code?: string): void;
}

export interface CompositionSnapshot {
  owners: string[];
  effects: { owner: string }[];
  services: {
    name: string;
    owner: string;
    state: ServiceState;
    inject: string[];
  }[];
  listeners: { event: string; owner: string }[];
}

type RegistrationKind = "effect" | "service" | "listener";

interface CompositionRegistration {
  owner: string;
  kind: RegistrationKind;
  seq: number;
  active: boolean;
  runDispose: () => void;
}

interface ListenerRecord {
  owner: string;
  event: string;
  listener: (payload: unknown) => void | Promise<void>;
  registration: CompositionRegistration;
}

interface ServiceEntry {
  name: string;
  owner: string;
  inject: string[];
  create: ServiceFactory<unknown>;
  dispose?: (value: unknown) => void;
  state: ServiceState;
  value?: unknown;
  failed: boolean;
  seq: number;
  registration: CompositionRegistration;
}

const OWNER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/;
const EVENT_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/;
const MAX_MESSAGE_CHARS = 300;
const CONTROL_CHARS =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;
const MAX_RECONCILE_STEPS = 512;

function cleanText(text: string, max: number): string {
  return text.replace(CONTROL_CHARS, "").slice(0, max);
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as PromiseLike<T>).then === "function"
  );
}

export class CompositionKernel {
  private readonly scopes = new Map<string, true>();
  private readonly ledger = new Map<string, CompositionRegistration[]>();
  private readonly services = new Map<string, ServiceEntry>();
  private readonly listeners: ListenerRecord[] = [];
  private readonly diagnosticsList: Diagnostic[] = [];
  private readonly reportSink?: CompositionOptions["report"];
  private readonly eventBridge?: CompositionEventBridge;
  private globalSeq = 0;
  private reconciling = false;
  private reconcileDirty = false;

  constructor(options: CompositionOptions = {}) {
    this.reportSink = options.report;
    this.eventBridge = options.events;
  }

  /** Creates (or returns) the owner scope. */
  scope(owner: string): CompositionScope {
    if (typeof owner !== "string" || !OWNER_ID.test(owner)) {
      this.report(owner, "warn", "invalid owner id", "ERR_KERNEL_INVALID");
      throw new KernelError("ERR_KERNEL_INVALID", `invalid owner id: ${String(owner)}`);
    }
    if (!this.scopes.has(owner)) {
      if (this.scopes.size >= COMPOSITION_LIMITS.maxOwners) {
        this.report(
          owner,
          "warn",
          `too many owners: ${this.scopes.size + 1} > ${COMPOSITION_LIMITS.maxOwners}`,
          "ERR_KERNEL_LIMIT",
        );
        throw new KernelError(
          "ERR_KERNEL_LIMIT",
          `too many owners: ${this.scopes.size + 1} > ${COMPOSITION_LIMITS.maxOwners}`,
        );
      }
      this.scopes.set(owner, true);
    }
    return new CompositionScope(this, owner);
  }

  hasScope(owner: string): boolean {
    return this.scopes.has(owner);
  }

  /** Owners with an active scope, in creation order. */
  owners(): string[] {
    return [...this.scopes.keys()];
  }

  // ---- Effects ----

  effect(owner: string, fn: () => void | Disposer): Disposer {
    this.requireScope(owner);
    if (typeof fn !== "function") {
      throw new KernelError("ERR_KERNEL_INVALID", "effect callback must be a function");
    }
    if (this.countRegistrations(owner, "effect") >= COMPOSITION_LIMITS.effectsPerOwner) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `effect limit exceeded for owner ${owner}: ${COMPOSITION_LIMITS.effectsPerOwner}`,
      );
    }
    let cleanup: void | Disposer;
    const registration = this.newRegistration(owner, "effect", () => {
      const current = cleanup;
      cleanup = undefined;
      if (typeof current === "function") current();
    });
    try {
      const result = fn();
      if (result !== undefined && typeof result !== "function") {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          "effect callback must return a disposer or nothing",
        );
      }
      cleanup = result;
    } catch (cause) {
      this.disposeRegistration(registration);
      throw cause;
    }
    return this.makeDisposer(registration);
  }

  // ---- Services ----

  provide<T>(owner: string, name: string, value: T, options: ServiceOptions<T> = {}): Disposer {
    return this.registerService(owner, name, () => value, options);
  }

  provideFactory<T>(
    owner: string,
    name: string,
    create: ServiceFactory<T>,
    options: ServiceOptions<T> = {},
  ): Disposer {
    if (typeof create !== "function") {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `service ${String(name)} has no factory`,
      );
    }
    return this.registerService(owner, name, create, options);
  }

  get<T = unknown>(name: string): T | undefined {
    const entry = this.services.get(name);
    if (entry === undefined || entry.state !== "active") return undefined;
    return entry.value as T;
  }

  has(name: string): boolean {
    const entry = this.services.get(name);
    return entry !== undefined && entry.state === "active";
  }

  // ---- Typed events ----

  on(
    owner: string,
    event: string,
    listener: (payload: unknown) => void | Promise<void>,
  ): Disposer {
    this.requireScope(owner);
    if (typeof event !== "string" || !EVENT_NAME.test(event)) {
      throw new KernelError("ERR_KERNEL_INVALID", `invalid event name: ${String(event)}`);
    }
    if (typeof listener !== "function") {
      throw new KernelError("ERR_KERNEL_INVALID", "event listener must be a function");
    }
    if (this.eventBridge !== undefined) {
      return this.eventBridge.on(owner, event, listener);
    }
    if (
      this.countRegistrations(owner, "listener") >= COMPOSITION_LIMITS.listenersPerOwner
    ) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `listener limit exceeded for owner ${owner}: ${COMPOSITION_LIMITS.listenersPerOwner}`,
      );
    }
    if (this.listeners.length >= COMPOSITION_LIMITS.totalListeners) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `total listener limit exceeded: ${COMPOSITION_LIMITS.totalListeners}`,
      );
    }
    const record: ListenerRecord = {
      owner,
      event,
      listener,
      registration: undefined as unknown as CompositionRegistration,
    };
    record.registration = this.newRegistration(owner, "listener", () => {
      const index = this.listeners.indexOf(record);
      if (index >= 0) this.listeners.splice(index, 1);
    });
    this.listeners.push(record);
    return this.makeDisposer(record.registration);
  }

  emit(event: string, payload?: unknown): number {
    if (this.eventBridge !== undefined) {
      return this.eventBridge.emit(event, payload);
    }
    if (typeof event !== "string" || !EVENT_NAME.test(event)) return 0;
    const targets = this.listeners.filter((record) => record.event === event);
    for (const record of targets) {
      if (!record.registration.active) continue;
      try {
        const result = record.listener(payload);
        if (isPromiseLike(result)) {
          void Promise.resolve(result).then(undefined, (cause: unknown) => {
            this.report(
              record.owner,
              "error",
              `event ${event} listener failed: ${errorMessage(cause)}`,
              "ERR_KERNEL_LISTENER_FAILED",
            );
          });
        }
      } catch (cause) {
        this.report(
          record.owner,
          "error",
          `event ${event} listener failed: ${errorMessage(cause)}`,
          "ERR_KERNEL_LISTENER_FAILED",
        );
      }
    }
    return targets.length;
  }

  // ---- Owner rollback ----

  /**
   * Disposes one owner: every effect, listener and service is rolled back in
   * reverse registration order and dependents on other owners are reconciled.
   * Cleanup failures are reported and never stop the rollback.
   */
  disposeOwner(owner: string): number {
    if (!this.scopes.has(owner)) return 0;
    const list = this.ledger.get(owner);
    let removed = 0;
    if (list !== undefined) {
      for (const registration of [...list].reverse()) {
        if (!registration.active) continue;
        registration.active = false;
        removed += 1;
        try {
          registration.runDispose();
        } catch (cause) {
          this.report(
            owner,
            "error",
            `cleanup failed: ${errorMessage(cause)}`,
            "ERR_KERNEL_CLEANUP_FAILED",
          );
        }
      }
    }
    this.ledger.delete(owner);
    this.scopes.delete(owner);
    this.reconcile();
    return removed;
  }

  /** Disposes every owner; used when the app shuts down. */
  dispose(): void {
    for (const owner of [...this.scopes.keys()]) this.disposeOwner(owner);
    this.ledger.clear();
    this.scopes.clear();
    this.services.clear();
    this.listeners.length = 0;
  }

  // ---- Diagnostics / snapshot ----

  report(
    owner: string,
    level: DiagnosticLevel,
    message: string,
    code?: string,
  ): void {
    const diagnostic: Diagnostic = {
      at: Date.now(),
      level,
      owner: cleanText(String(owner), 64),
      ...(code === undefined ? {} : { code: cleanText(code, 64) }),
      message: cleanText(message, MAX_MESSAGE_CHARS),
    };
    this.diagnosticsList.push(diagnostic);
    if (this.diagnosticsList.length > COMPOSITION_LIMITS.diagnostics) {
      this.diagnosticsList.splice(
        0,
        this.diagnosticsList.length - COMPOSITION_LIMITS.diagnostics,
      );
    }
    if (this.reportSink !== undefined) {
      try {
        this.reportSink(owner, level, message, code);
      } catch {
        // The host's diagnostic sink must never break composition cleanup.
      }
    }
  }

  diagnostics(owner?: string): Diagnostic[] {
    if (owner === undefined) return [...this.diagnosticsList];
    return this.diagnosticsList.filter((entry) => entry.owner === owner);
  }

  snapshot(): CompositionSnapshot {
    const effects: { owner: string }[] = [];
    for (const [owner, list] of this.ledger) {
      for (const registration of list) {
        if (registration.active && registration.kind === "effect") {
          effects.push({ owner });
        }
      }
    }
    const services: CompositionSnapshot["services"] = [...this.services.values()]
      .sort((a, b) => a.seq - b.seq)
      .map((entry) => ({
        name: entry.name,
        owner: entry.owner,
        state: entry.state,
        inject: [...entry.inject],
      }));
    const listeners: { event: string; owner: string }[] = [];
    for (const event of [...new Set(this.listeners.map((record) => record.event))].sort()) {
      for (const record of this.listeners) {
        if (record.registration.active && record.event === event) {
          listeners.push({ event, owner: record.owner });
        }
      }
    }
    return {
      owners: this.owners(),
      effects,
      services,
      listeners,
    };
  }

  // ---- Internals ----

  private registerService<T>(
    owner: string,
    name: string,
    create: ServiceFactory<T>,
    options: ServiceOptions<T>,
  ): Disposer {
    this.requireScope(owner);
    if (typeof name !== "string" || !SERVICE_NAME.test(name)) {
      throw new KernelError("ERR_KERNEL_INVALID", `invalid service name: ${String(name)}`);
    }
    const rawInject = options.inject ?? [];
    if (!Array.isArray(rawInject)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `service ${name} inject must be an array`,
      );
    }
    const inject: string[] = [];
    for (const dep of rawInject) {
      if (typeof dep !== "string" || !SERVICE_NAME.test(dep)) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `service ${name} has invalid dependency: ${String(dep)}`,
        );
      }
      if (dep === name) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `service ${name} cannot depend on itself`,
        );
      }
      if (!inject.includes(dep)) inject.push(dep);
    }
    if (inject.length > COMPOSITION_LIMITS.maxDependencies) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `service ${name} has too many dependencies: ${inject.length} > ${COMPOSITION_LIMITS.maxDependencies}`,
      );
    }
    if (options.dispose !== undefined && typeof options.dispose !== "function") {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `service ${name} dispose must be a function`,
      );
    }
    if (this.services.has(name)) {
      throw new KernelError("ERR_KERNEL_CONFLICT", `service already provided: ${name}`);
    }
    if (
      this.countRegistrations(owner, "service") >= COMPOSITION_LIMITS.servicesPerOwner
    ) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `service limit exceeded for owner ${owner}: ${COMPOSITION_LIMITS.servicesPerOwner}`,
      );
    }
    if (this.services.size >= COMPOSITION_LIMITS.totalServices) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `total service limit exceeded: ${COMPOSITION_LIMITS.totalServices}`,
      );
    }
    const entry: ServiceEntry = {
      name,
      owner,
      inject,
      create: create as ServiceFactory<unknown>,
      dispose: options.dispose as ((value: unknown) => void) | undefined,
      state: "pending",
      failed: false,
      seq: 0,
      registration: undefined as unknown as CompositionRegistration,
    };
    const registration = this.newRegistration(owner, "service", () => {
      if (this.services.get(name) === entry) this.services.delete(name);
      if (entry.state === "active") {
        const value = entry.value;
        entry.value = undefined;
        entry.state = "pending";
        if (entry.dispose !== undefined) entry.dispose(value);
      }
    });
    entry.registration = registration;
    entry.seq = registration.seq;
    this.services.set(name, entry);
    this.reconcile();
    if (entry.failed) {
      throw new KernelError(
        "ERR_KERNEL_SERVICE_FAILED",
        `service ${name} failed to activate`,
      );
    }
    return this.makeDisposer(registration);
  }

  private requireScope(owner: string): void {
    if (typeof owner !== "string" || !OWNER_ID.test(owner)) {
      this.report(owner, "warn", "invalid owner id", "ERR_KERNEL_INVALID");
      throw new KernelError("ERR_KERNEL_INVALID", `invalid owner id: ${String(owner)}`);
    }
    if (!this.scopes.has(owner)) {
      this.report(
        owner,
        "warn",
        "registration from an unknown owner",
        "ERR_KERNEL_UNKNOWN_OWNER",
      );
      throw new KernelError(
        "ERR_KERNEL_UNKNOWN_OWNER",
        `owner has no composition scope: ${owner}`,
      );
    }
  }

  private countRegistrations(owner: string, kind: RegistrationKind): number {
    const list = this.ledger.get(owner);
    if (list === undefined) return 0;
    let count = 0;
    for (const registration of list) {
      if (registration.active && registration.kind === kind) count += 1;
    }
    return count;
  }

  private newRegistration(
    owner: string,
    kind: RegistrationKind,
    runDispose: () => void,
  ): CompositionRegistration {
    const registration: CompositionRegistration = {
      owner,
      kind,
      seq: ++this.globalSeq,
      active: true,
      runDispose,
    };
    let list = this.ledger.get(owner);
    if (list === undefined) {
      list = [];
      this.ledger.set(owner, list);
    }
    list.push(registration);
    return registration;
  }

  private makeDisposer(registration: CompositionRegistration): Disposer {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.disposeRegistration(registration);
    };
  }

  private disposeRegistration(registration: CompositionRegistration): void {
    if (!registration.active) return;
    registration.active = false;
    const list = this.ledger.get(registration.owner);
    if (list !== undefined) {
      const index = list.indexOf(registration);
      if (index >= 0) list.splice(index, 1);
    }
    try {
      registration.runDispose();
    } catch (cause) {
      this.report(
        registration.owner,
        "error",
        `cleanup failed: ${errorMessage(cause)}`,
        "ERR_KERNEL_CLEANUP_FAILED",
      );
    }
    if (registration.kind === "service") this.reconcile();
  }

  private removeServiceRaw(entry: ServiceEntry): void {
    if (this.services.get(entry.name) === entry) this.services.delete(entry.name);
    const registration = entry.registration;
    if (registration !== undefined) {
      registration.active = false;
      const list = this.ledger.get(entry.owner);
      if (list !== undefined) {
        const index = list.indexOf(registration);
        if (index >= 0) list.splice(index, 1);
      }
    }
  }

  /**
   * Recomputes service activation until stable: pending services activate
   * once every dependency is active; active services whose dependency
   * disappeared deactivate (running their `dispose`) and cascade.
   */
  private reconcile(): void {
    if (this.reconciling) {
      this.reconcileDirty = true;
      return;
    }
    this.reconciling = true;
    try {
      do {
        this.reconcileDirty = false;
        let changed = true;
        let steps = 0;
        while (changed && steps < MAX_RECONCILE_STEPS) {
          changed = false;
          steps += 1;
          const entries = [...this.services.values()].sort((a, b) => a.seq - b.seq);
          for (const entry of entries) {
            if (this.services.get(entry.name) !== entry) continue;
            let depsOk = true;
            for (const dep of entry.inject) {
              const target = this.services.get(dep);
              if (target === undefined || target === entry || target.state !== "active") {
                depsOk = false;
                break;
              }
            }
            if (depsOk && entry.state === "pending") {
              const deps: Record<string, unknown> = {};
              for (const dep of entry.inject) deps[dep] = this.services.get(dep)?.value;
              try {
                entry.value = entry.create(Object.freeze(deps));
                entry.state = "active";
                changed = true;
              } catch (cause) {
                entry.failed = true;
                this.removeServiceRaw(entry);
                this.report(
                  entry.owner,
                  "error",
                  `service ${entry.name} failed to activate: ${errorMessage(cause)}`,
                  "ERR_KERNEL_SERVICE_FAILED",
                );
                changed = true;
              }
            } else if (!depsOk && entry.state === "active") {
              const value = entry.value;
              entry.value = undefined;
              entry.state = "pending";
              if (entry.dispose !== undefined) {
                try {
                  entry.dispose(value);
                } catch (cause) {
                  this.report(
                    entry.owner,
                    "error",
                    `cleanup failed: ${errorMessage(cause)}`,
                    "ERR_KERNEL_CLEANUP_FAILED",
                  );
                }
              }
              changed = true;
            }
          }
        }
      } while (this.reconcileDirty);
    } finally {
      this.reconciling = false;
    }
  }
}

/** Owner-bound view over `CompositionKernel`; all calls stamp `owner`. */
export class CompositionScope implements CompositionContext {
  constructor(
    private readonly kernel: CompositionKernel,
    readonly owner: string,
  ) {}

  effect(fn: () => void | Disposer): Disposer {
    return this.kernel.effect(this.owner, fn);
  }

  provide<T>(name: string, value: T, options?: ServiceOptions<T>): Disposer {
    return this.kernel.provide(this.owner, name, value, options);
  }

  provideFactory<T>(
    name: string,
    create: ServiceFactory<T>,
    options?: ServiceOptions<T>,
  ): Disposer {
    return this.kernel.provideFactory(this.owner, name, create, options);
  }

  get<T = unknown>(name: string): T | undefined {
    return this.kernel.get<T>(name);
  }

  on(
    event: string,
    listener: (payload: unknown) => void | Promise<void>,
  ): Disposer {
    return this.kernel.on(this.owner, event, listener);
  }

  emit(event: string, payload?: unknown): number {
    return this.kernel.emit(event, payload);
  }

  report(message: string, level: DiagnosticLevel = "info", code?: string): void {
    this.kernel.report(this.owner, level, message, code);
  }
}
