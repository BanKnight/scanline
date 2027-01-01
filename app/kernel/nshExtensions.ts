/**
 * NSH Extension package loading bridge (M4 feature 29, ADR 0002 §1/§4).
 *
 * NSH's `Extensions.activate(api)` hands the same API object to every loaded
 * package and does not pass an owner id (ADR 0002 background §1); the host
 * reconciles owner ids from `Extensions.list()` before activation so the
 * packages' self-reported owners exist in the kernel. Under the same-VM trust
 * model those ids are attribution labels, not a security boundary: packages
 * with the same API can still name another installed package's owner. The
 * shared facade is restricted to the installed extension owners, denies
 * host/trusted owners, contribution replacement and secret reads. Packages
 * are not registered in `PluginHost.loaded` (NSH owns their lifecycle).
 *
 * Runtime install/uninstall forward to NSH's own FIFO queue. During a single
 * install the facade may admit one unknown valid owner (never an existing host
 * owner) so the newly activated package can register; after NSH reports the
 * installed id the admission is kept only when it matches a successful
 * install and is dropped otherwise. Upgrades keep the existing owner state
 * because NSH restores the previous generation when the replacement throws.
 *
 * Safe mode mirrors `ExtensionManager`: while on, no NSH package is activated
 * and runtime installs are refused. NSH activates a package at most once, so
 * turning safe mode on after activation revokes the shared API and rolls back
 * the host-side owner state; turning it off afterwards cannot re-run the
 * package code (a diagnostic asks for a restart). Safe mode set before
 * `start()` defers activation and `setSafeMode(false)` activates normally.
 * Single-package `disable`/`enable`/`reload` follows the same lifecycle:
 * disabling revokes the shared API and owner state while keeping the package
 * installed, and re-enabling after the activation pass asks for a restart.
 */

import { Extensions } from "nsh/extensions";

import type { PluginHost } from "./hostApi";
import { KERNEL_LIMITS, isValidOwnerId } from "./registry";

export type NshExtensionState =
  | "running"
  | "trial"
  | "incompatible"
  | "failed";

export type NshExtensionRecordState =
  | NshExtensionState
  | "activated"
  | "activation-failed"
  | "blocked"
  | "disabled";

/** Minimal `nsh/extensions` shape the loader consumes (injectable for tests). */
export interface NshExtensionInfo {
  id: string;
  version: string;
  build: number;
  api: string;
  state: NshExtensionState;
}

export interface NshExtensionActivation {
  id: string;
  ok: boolean;
  error?: unknown;
}

export interface NshExtensionInstallResult {
  id: string;
  ok: boolean;
  error?: string;
}

export interface NshExtensionsBackend {
  list(): readonly NshExtensionInfo[];
  activate(api: unknown): Promise<readonly NshExtensionActivation[]>;
  install?(
    source: Uint8Array | ArrayBuffer | string,
  ): Promise<unknown>;
  uninstall?(id: string): Promise<void>;
}

/** Status of one installed NSH extension after the loader's activation pass. */
export interface NshExtensionRecord {
  id: string;
  version: string;
  build: number;
  api: string;
  state: NshExtensionRecordState;
  error?: string;
}

export const DEFAULT_NSH_EXTENSIONS_BACKEND: NshExtensionsBackend = {
  list: () => Extensions.list(),
  activate: (api) => Extensions.activate(api),
  install: (source) => Extensions.install(source),
  uninstall: (id) => Extensions.uninstall(id),
};

/** Mirrors NSH's `MAX_PACKAGE_BYTES` guard before bytes reach the host. */
export const NSH_EXTENSION_MAX_PACKAGE_BYTES = 64 * 1024 * 1024;

const UNSAFE_RANGES: readonly (readonly [number, number])[] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x061c, 0x061c],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];
const MAX_STATUS_TEXT = 64;
const MAX_ERROR_TEXT = 300;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (!UNSAFE_RANGES.some(([lo, hi]) => code >= lo && code <= hi)) {
      out += ch;
    }
  }
  return out.trim().slice(0, max);
}

function safeBuild(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function stateOf(value: unknown): NshExtensionState | null {
  return value === "running" ||
    value === "trial" ||
    value === "incompatible" ||
    value === "failed"
    ? value
    : null;
}

function errorText(cause: unknown): string {
  try {
    const text = cause instanceof Error ? cause.message : String(cause);
    return cleanText(text, MAX_ERROR_TEXT) || "unknown error";
  } catch {
    return "unknown error";
  }
}

function normalizeList(raw: unknown): NshExtensionInfo[] {
  if (!Array.isArray(raw)) return [];
  const out: NshExtensionInfo[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const state = stateOf(item.state);
    if (typeof item.id !== "string" || state === null) continue;
    const id = cleanText(item.id, MAX_STATUS_TEXT);
    if (!isValidOwnerId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      version: cleanText(item.version, MAX_STATUS_TEXT),
      build: safeBuild(item.build),
      api: cleanText(item.api, MAX_STATUS_TEXT),
      state,
    });
  }
  return out;
}

function validateInstallSource(
  source: unknown,
): Uint8Array | ArrayBuffer | string {
  if (typeof source === "string") {
    if (!isValidOwnerId(source)) {
      throw new TypeError("invalid extension id");
    }
    return source;
  }
  let size: number;
  if (source instanceof Uint8Array) {
    size = source.byteLength;
  } else if (source instanceof ArrayBuffer) {
    size = source.byteLength;
  } else {
    throw new TypeError(
      "extension install expects a Uint8Array, ArrayBuffer, or extension id",
    );
  }
  if (size === 0) {
    throw new TypeError("extension package bytes are empty");
  }
  if (size > NSH_EXTENSION_MAX_PACKAGE_BYTES) {
    throw new RangeError(
      `extension package size ${size} exceeds limit of ${NSH_EXTENSION_MAX_PACKAGE_BYTES} bytes`,
    );
  }
  return source;
}

function normalizeInstallResult(
  raw: unknown,
): { id: string; ok: boolean; error?: unknown } | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || !isValidOwnerId(raw.id)) return null;
  if (typeof raw.ok !== "boolean") return null;
  return {
    id: raw.id,
    ok: raw.ok,
    ...(raw.error === undefined ? {} : { error: raw.error }),
  };
}

function normalizeActivations(
  raw: unknown,
): Map<string, { ok: boolean; error?: unknown }> {
  const results = new Map<string, { ok: boolean; error?: unknown }>();
  if (!Array.isArray(raw)) return results;
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    if (results.has(item.id)) continue;
    results.set(item.id, {
      ok: item.ok === true,
      ...(item.error === undefined ? {} : { error: item.error }),
    });
  }
  return results;
}

/**
 * Loads installed NSH extension packages into an existing `PluginHost`.
 * Loading is best-effort: a bad package, list failure or activation failure is
 * isolated and reported as a kernel diagnostic without blocking terminal
 * startup. Owners that fail activation are rolled back out of the kernel.
 */
export class NshExtensionLoader {
  private _started = false;
  private _disposed = false;
  private _safeMode = false;
  private activateAttempted = false;
  private apiReady = false;
  private _installing = false;
  private allowAdmitNew = false;
  private pendingAdmitted: string | null = null;
  private queue: Promise<void> = Promise.resolve();
  private records: NshExtensionRecord[] = [];
  private recordErrors = new Map<string, string>();
  /** Installed extension owners activated by this loader (successful or pending). */
  private nshOwners = new Set<string>();
  /** Owners this loader added to the host kernel and must roll back on dispose. */
  private addedOwners = new Set<string>();
  /** Host owners present before the loader started; never admitted or removed. */
  private readonly hostOwners = new Set<string>();
  /** Listed NSH package ids that are not host owners (uninstallable). */
  private readonly packageIds = new Set<string>();
  /** Live allow-set backing the shared API facade; clearing it revokes access. */
  private readonly allowedOwners = new Set<string>();
  /** Listed packages whose activation is withheld by safe mode (or stopped by it). */
  private readonly blockedOwners = new Set<string>();
  /** Active owners stopped by turning safe mode on; reported on exit as restart-needed. */
  private readonly stoppedBySafeMode = new Set<string>();
  /** Packages the user disabled; excluded from activation and runtime installs. */
  private readonly disabledOwners = new Set<string>();
  /** Last NSH-reported package state, used to preserve `incompatible`. */
  private readonly listedStates = new Map<string, NshExtensionState>();

  constructor(
    private readonly host: PluginHost,
    private readonly backend: NshExtensionsBackend = DEFAULT_NSH_EXTENSIONS_BACKEND,
  ) {}

  get started(): boolean {
    return this._started;
  }

  get safeMode(): boolean {
    return this._safeMode;
  }

  /**
   * Seeds the user profile's disabled list before startup so listed packages
   * are skipped during the activation pass (never admitted or activated).
   * Ignored once the loader has started or been disposed; later changes go
   * through `disable()` / `enable()`.
   */
  presetDisabled(ids: readonly string[]): void {
    if (this._started || this._disposed) return;
    if (!Array.isArray(ids)) return;
    this.disabledOwners.clear();
    for (const id of ids) {
      // The profile parser enforces the same limit; keep the cap as defense.
      if (this.disabledOwners.size >= KERNEL_LIMITS.maxOwners) break;
      if (typeof id === "string" && isValidOwnerId(id)) {
        this.disabledOwners.add(id);
      }
    }
  }

  /** Activates installed extensions once; later calls are no-ops. */
  async start(): Promise<void> {
    if (this._started || this._disposed) return;
    this._started = true;
    try {
      // Invoke run() synchronously so activation begins in the caller's turn;
      // runtime install/uninstall queue behind this same promise.
      const runPromise = this.run();
      this.queue = runPromise.then(
        () => undefined,
        () => undefined,
      );
      await runPromise;
    } catch (cause) {
      if (this._disposed) return;
      try {
        this.host.kernel.report(
          "core",
          "error",
          `extension loading failed: ${errorText(cause)}`,
          "ERR_KERNEL_ACTIVATE_FAILED",
        );
      } catch {
        // Host may already be disposed.
      }
      this.rollbackAdded();
    }
  }

  /**
   * Turns safe mode on/off. Enabling blocks activation/installation of every
   * NSH package and, when packages already ran, revokes their shared API and
   * rolls back their host owner state. Disabling before any activation pass
   * activates the listed packages normally; disabling after a stop cannot
   * re-run NSH package code, so those packages stay blocked with a diagnostic
   * telling the user to restart.
   */
  async setSafeMode(on: boolean): Promise<void> {
    if (this._disposed) return;
    await this.enqueue(async () => {
      if (this._disposed) return;
      const next = on === true;
      if (next === this._safeMode) return;
      this._safeMode = next;
      if (!this._started) return;
      if (next) {
        for (const id of [...this.nshOwners]) {
          this.stoppedBySafeMode.add(id);
          this.blockedOwners.add(id);
          this.dropOwner(id);
        }
        if (!this.activateAttempted) {
          // A blocked start recorded the listed packages; keep them blocked
          // until safe mode is turned off.
        }
        this.refreshRecords();
        return;
      }
      if (!this.activateAttempted) {
        this.blockedOwners.clear();
        await this.run();
        return;
      }
      for (const id of [...this.stoppedBySafeMode]) {
        if (this.disabledOwners.has(id)) continue;
        this.host.kernel.report(
          id,
          "warn",
          "extension remains blocked until restart; safe mode rollback cannot re-activate NSH packages",
          "ERR_KERNEL_SAFE_MODE",
        );
      }
      this.stoppedBySafeMode.clear();
      this.refreshRecords();
    });
  }

  /**
   * Disables one installed NSH package: revokes its shared API, rolls back its
   * owner state and keeps the package installed as `disabled`. Disabled owners
   * cannot be re-admitted by runtime installs.
   */
  async disable(id: string): Promise<boolean> {
    if (typeof id !== "string" || !isValidOwnerId(id)) return false;
    if (!this._started || this._disposed) return false;
    return this.enqueue(async () => {
      if (this._disposed) return false;
      return this.disableLocked(id);
    });
  }

  /**
   * Clears a previous disable. NSH imports and activates packages once during
   * `start()`, so re-enabling after the activation pass needs a restart: the
   * package stays blocked with a diagnostic and `false` is returned.
   */
  async enable(id: string): Promise<boolean> {
    if (typeof id !== "string" || !isValidOwnerId(id)) return false;
    if (!this._started || this._disposed) return false;
    return this.enqueue(async () => {
      if (this._disposed) return false;
      return this.enableLocked(id);
    });
  }

  /** Disables then enables a package; NSH packages need a restart to reload. */
  async reload(id: string): Promise<boolean> {
    if (typeof id !== "string" || !isValidOwnerId(id)) return false;
    if (!this._started || this._disposed) return false;
    return this.enqueue(async () => {
      if (this._disposed) return false;
      if (!this.disableLocked(id)) return false;
      return this.enableLocked(id);
    });
  }

  /**
   * Installs/upgrades a signed NSH extension at runtime. Invalid source shape
   * rejects; installation or activation outcomes resolve with `{id, ok}`.
   */
  async install(
    source: Uint8Array | ArrayBuffer | string,
  ): Promise<NshExtensionInstallResult> {
    const validated = validateInstallSource(source);
    if (!this._started || this._disposed) {
      throw new Error("extension loader is not running");
    }
    if (this.backend.install === undefined) {
      throw new Error("runtime extension installation is not supported");
    }
    const stagedId = typeof validated === "string" ? validated : null;
    if (
      stagedId !== null &&
      !this.allowedOwners.has(stagedId) &&
      this.host.kernel.owners().length >= KERNEL_LIMITS.maxOwners
    ) {
      const message = "extension owner limit reached; extension not loaded";
      this.reportError(stagedId, message, "ERR_KERNEL_LIMIT");
      return { id: stagedId, ok: false, error: message };
    }
    return this.enqueue(async () => {
      if (this._disposed) throw new Error("extension loader is disposed");
      if (this._safeMode || (stagedId !== null && this.blockedOwners.has(stagedId))) {
        const message = "extension blocked by safe mode";
        const id = stagedId ?? "";
        this.reportError(id || "core", message, "ERR_KERNEL_SAFE_MODE");
        return { id, ok: false, error: message };
      }
      if (stagedId !== null && this.disabledOwners.has(stagedId)) {
        const message = "extension is disabled";
        this.reportError(stagedId, message, "ERR_KERNEL_DENIED");
        return { id: stagedId, ok: false, error: message };
      }
      if (!this.apiReady) {
        throw new Error("Extensions.install: call Extensions.activate(api) first");
      }
      const backendInstall = this.backend.install;
      if (backendInstall === undefined) {
        throw new Error("runtime extension installation is not supported");
      }
      this._installing = true;
      this.allowAdmitNew =
        stagedId === null ? true : !this.allowedOwners.has(stagedId);
      this.pendingAdmitted = null;
      let raw: unknown = null;
      let rejected = false;
      let rejection: unknown;
      try {
        raw = await backendInstall(validated);
      } catch (cause) {
        rejected = true;
        rejection = cause;
      } finally {
        this._installing = false;
        this.allowAdmitNew = false;
      }
      const admitted = this.pendingAdmitted;
      this.pendingAdmitted = null;
      if (this._disposed) {
        if (admitted !== null) this.dropOwner(admitted);
        return {
          id: admitted ?? stagedId ?? "",
          ok: false,
          error: "extension loader disposed",
        };
      }
      if (rejected) {
        if (admitted !== null) this.dropOwner(admitted);
        const id = admitted ?? stagedId ?? "";
        const message = cleanText(
          `extension install failed: ${errorText(rejection)}`,
          MAX_ERROR_TEXT,
        );
        if (isValidOwnerId(id)) this.recordFailure(id, message);
        this.reportError(
          admitted ?? stagedId ?? "core",
          message,
          "ERR_KERNEL_ACTIVATE_FAILED",
        );
        return { id, ok: false, error: message };
      }
      const parsed = normalizeInstallResult(raw);
      if (parsed === null) {
        if (admitted !== null) this.dropOwner(admitted);
        const id = admitted ?? stagedId ?? "";
        const message = "extension install failed: invalid result";
        if (isValidOwnerId(id)) this.recordFailure(id, message);
        this.reportError(
          admitted ?? stagedId ?? "core",
          message,
          "ERR_KERNEL_ACTIVATE_FAILED",
        );
        return { id, ok: false, error: message };
      }
      const id = parsed.id;
      if (admitted !== null && admitted !== id) this.dropOwner(admitted);
      if (this.blockedOwners.has(id) || this.disabledOwners.has(id)) {
        // A package stopped by safe mode or disabled by the user stays out
        // until restart even if a runtime install reports the same id; drop
        // anything admitted for it and undo the new package before it can
        // keep running.
        if (admitted === id) this.dropOwner(id);
        await this.undoInstalled(id);
        this.refreshRecords();
        const blocked = this.blockedOwners.has(id);
        const message = blocked ? "extension blocked by safe mode" : "extension is disabled";
        this.reportError(
          id,
          message,
          blocked ? "ERR_KERNEL_SAFE_MODE" : "ERR_KERNEL_DENIED",
        );
        return { id, ok: false, error: message };
      }
      if (!parsed.ok) {
        if (admitted === id) this.dropOwner(id);
        const detail =
          parsed.error === undefined ? "" : `: ${errorText(parsed.error)}`;
        const message = cleanText(
          `extension install failed${detail}`,
          MAX_ERROR_TEXT,
        );
        this.recordFailure(id, message);
        this.reportError(id, message, "ERR_KERNEL_ACTIVATE_FAILED");
        return { id, ok: false, error: message };
      }
      if (admitted !== id && !this.allowedOwners.has(id)) {
        const existing = new Set(
          this.host.kernel.owners().map((owner) => owner.id),
        );
        if (this.hostOwners.has(id) || existing.has(id)) {
          await this.undoInstalled(id);
          const message = "extension owner conflicts with an existing host owner";
          this.recordErrors.set(id, message);
          this.refreshRecords();
          this.reportError(id, message, "ERR_KERNEL_CONFLICT");
          return { id, ok: false, error: message };
        }
        if (existing.size >= KERNEL_LIMITS.maxOwners) {
          await this.undoInstalled(id);
          const message = "extension owner limit reached; extension not loaded";
          this.recordErrors.set(id, message);
          this.refreshRecords();
          this.reportError(id, message, "ERR_KERNEL_LIMIT");
          return { id, ok: false, error: message };
        }
        if (!this.addOwners([id])) {
          await this.undoInstalled(id);
          const message = "extension owner sync failed";
          this.recordErrors.set(id, message);
          this.refreshRecords();
          return { id, ok: false, error: message };
        }
        this.allowedOwners.add(id);
        this.nshOwners.add(id);
        this.addedOwners.add(id);
      }
      this.packageIds.add(id);
      this.recordErrors.delete(id);
      this.refreshRecords();
      if (!this.records.some((entry) => entry.id === id)) {
        this.records.push({
          id,
          version: "",
          build: 0,
          api: "",
          state: "activated",
        });
        this.records.sort((a, b) => a.id.localeCompare(b.id));
      }
      return { id, ok: true };
    });
  }

  /**
   * Uninstalls an NSH package listed for this loader. Host owners and ids the
   * loader never listed are refused. Backend failures leave owner state intact.
   */
  async uninstall(id: string): Promise<void> {
    if (typeof id !== "string" || !isValidOwnerId(id)) {
      throw new TypeError("invalid extension id");
    }
    if (!this._started || this._disposed) {
      throw new Error("extension loader is not running");
    }
    if (this.backend.uninstall === undefined) {
      throw new Error("runtime extension removal is not supported");
    }
    this.requireManagedPackage(id);
    await this.enqueue(async () => {
      if (this._disposed) throw new Error("extension loader is disposed");
      const backendUninstall = this.backend.uninstall;
      if (backendUninstall === undefined) {
        throw new Error("runtime extension removal is not supported");
      }
      this.requireManagedPackage(id);
      try {
        await backendUninstall(id);
      } catch (cause) {
        const message = cleanText(
          `extension uninstall failed: ${errorText(cause)}`,
          MAX_ERROR_TEXT,
        );
        this.reportError(id, message, "ERR_KERNEL_ACTIVATE_FAILED");
        this.refreshRecords();
        throw new Error(message);
      }
      this.dropOwner(id);
      this.packageIds.delete(id);
      this.blockedOwners.delete(id);
      this.stoppedBySafeMode.delete(id);
      this.disabledOwners.delete(id);
      this.listedStates.delete(id);
      this.recordErrors.delete(id);
      this.refreshRecords(id);
    });
  }

  private requireManagedPackage(id: string): void {
    if (this.hostOwners.has(id) || !this.packageIds.has(id)) {
      const message = `extension uninstall denied: ${cleanText(id, MAX_STATUS_TEXT)} is not managed by this loader`;
      this.reportError("core", message, "ERR_KERNEL_DENIED");
      throw new Error(message);
    }
  }

  private disableLocked(id: string): boolean {
    if (!this.packageIds.has(id)) return false;
    const wasActive = this.nshOwners.has(id);
    this.disabledOwners.add(id);
    this.blockedOwners.delete(id);
    this.recordErrors.delete(id);
    if (wasActive) this.dropOwner(id);
    this.refreshRecords();
    return true;
  }

  private enableLocked(id: string): boolean {
    if (!this.packageIds.has(id)) return false;
    this.disabledOwners.delete(id);
    if (this.listedStates.get(id) === "incompatible") {
      this.refreshRecords();
      return false;
    }
    if (this._safeMode) {
      this.blockedOwners.add(id);
      this.host.kernel.report(
        id,
        "warn",
        "extension blocked by safe mode",
        "ERR_KERNEL_SAFE_MODE",
      );
      this.refreshRecords();
      return false;
    }
    if (this.nshOwners.has(id)) {
      this.refreshRecords();
      return true;
    }
    if (this.activateAttempted) {
      this.blockedOwners.add(id);
      this.host.kernel.report(
        id,
        "warn",
        "extension remains blocked until restart; NSH packages activate only at startup",
        "ERR_KERNEL_RESTART_REQUIRED",
      );
      this.refreshRecords();
      return false;
    }
    this.refreshRecords();
    return true;
  }

  private async undoInstalled(id: string): Promise<void> {
    if (this.backend.uninstall === undefined) return;
    try {
      await this.backend.uninstall(id);
    } catch {
      // Best-effort rollback of a package the loader refused to adopt.
    }
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private reportError(owner: string, message: string, code: string): void {
    if (this._disposed) return;
    try {
      this.host.kernel.report(owner, "error", message, code);
    } catch {
      // Host may already be disposed.
    }
  }

  /** Last activation pass result, including failed/incompatible packages. */
  statuses(): NshExtensionRecord[] {
    return this.records.map((entry) => ({
      id: cleanText(entry.id, MAX_STATUS_TEXT),
      version: cleanText(entry.version, MAX_STATUS_TEXT),
      build: safeBuild(entry.build),
      api: cleanText(entry.api, MAX_STATUS_TEXT),
      state: entry.state,
      ...(entry.error === undefined
        ? {}
        : { error: cleanText(entry.error, MAX_ERROR_TEXT) }),
    }));
  }

  /** Marks the loader disposed and rolls back owners it added. */
  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.rollbackAdded();
  }

  private async run(): Promise<void> {
    let listed: NshExtensionInfo[] = [];
    try {
      listed = normalizeList(this.backend.list());
      this.listedStates.clear();
      for (const info of listed) this.listedStates.set(info.id, info.state);
    } catch (cause) {
      this.host.kernel.report(
        "core",
        "error",
        `extension list failed: ${errorText(cause)}`,
        "ERR_KERNEL_ACTIVATE_FAILED",
      );
      return;
    }

    const existing = new Set(
      this.host.kernel.owners().map((owner) => owner.id),
    );
    this.hostOwners.clear();
    for (const id of existing) this.hostOwners.add(id);
    this.packageIds.clear();
    const capacity = Math.max(0, KERNEL_LIMITS.maxOwners - existing.size);
    const candidates: NshExtensionInfo[] = [];
    const errors = new Map<string, string>();
    for (const info of [...listed].sort((a, b) => a.id.localeCompare(b.id))) {
      if (existing.has(info.id)) {
        const message = "extension owner conflicts with an existing host owner";
        errors.set(info.id, message);
        this.host.kernel.report(
          info.id,
          "error",
          message,
          "ERR_KERNEL_CONFLICT",
        );
        continue;
      }
      this.packageIds.add(info.id);
      if (this.disabledOwners.has(info.id)) continue;
      if (info.state !== "running" && info.state !== "trial") continue;
      if (candidates.length >= capacity) {
        const message = "extension owner limit reached; extension not loaded";
        errors.set(info.id, message);
        this.host.kernel.report(info.id, "error", message, "ERR_KERNEL_LIMIT");
        continue;
      }
      candidates.push(info);
    }

    if (this._safeMode) {
      this.blockedOwners.clear();
      for (const info of candidates) this.blockedOwners.add(info.id);
      this.recordErrors = errors;
      this.records = this.buildRecords(listed, errors, new Set());
      return;
    }
    this.blockedOwners.clear();

    const okIds = new Set<string>();
    if (candidates.length > 0) {
      this.nshOwners = new Set(candidates.map((info) => info.id));
      this.allowedOwners.clear();
      for (const id of this.nshOwners) this.allowedOwners.add(id);
      if (!this.addOwners([...this.nshOwners])) {
        for (const info of candidates) {
          errors.set(info.id, "extension owner sync failed");
        }
        this.allowedOwners.clear();
        this.nshOwners.clear();
        this.recordErrors = errors;
        this.records = this.buildRecords(listed, errors, okIds);
        return;
      }
      for (const id of this.nshOwners) this.addedOwners.add(id);
    }

    let rawActivations: unknown = [];
    // Always call activate, even with zero candidates: NSH saves the API on
    // the first call and requires it before any runtime Extensions.install.
    this.activateAttempted = true;
    try {
      const pending = this.backend.activate(
        this.host.apiForOwners(this.allowedOwners, (owner) =>
          this.admitOwner(owner),
        ),
      );
      rawActivations = await pending;
      if (this._disposed) return;
      this.apiReady = true;
    } catch (cause) {
      this.apiReady = false;
      if (!this._disposed) {
        this.host.kernel.report(
          "core",
          "error",
          `extension activation failed: ${errorText(cause)}`,
          "ERR_KERNEL_ACTIVATE_FAILED",
        );
      }
    }
    if (this._disposed) return;

    if (candidates.length > 0) {
      const results = normalizeActivations(rawActivations);
      for (const info of candidates) {
        const result = results.get(info.id);
        if (result?.ok === true) {
          okIds.add(info.id);
          continue;
        }
        const message =
          result === undefined
            ? "extension did not activate"
            : `extension activation failed: ${errorText(result.error)}`;
        errors.set(info.id, message);
        this.host.kernel.report(
          info.id,
          "error",
          message,
          "ERR_KERNEL_ACTIVATE_FAILED",
        );
      }
      for (const info of candidates) {
        if (okIds.has(info.id)) continue;
        this.allowedOwners.delete(info.id);
        this.rollbackOwnerState(info.id);
      }
      this.reconcileOwners(okIds);
      this.nshOwners = new Set(okIds);
      this.addedOwners = new Set(okIds);
    }
    this.recordErrors = errors;
    this.records = this.buildRecords(listed, errors, okIds);
  }

  private admitOwner(owner: string): boolean {
    if (this._disposed || !this._installing || !isValidOwnerId(owner)) {
      return false;
    }
    if (this.blockedOwners.has(owner) || this.disabledOwners.has(owner)) {
      return false;
    }
    if (this.allowedOwners.has(owner)) return true;
    if (!this.allowAdmitNew || this.pendingAdmitted !== null) return false;
    if (this.hostOwners.has(owner)) return false;
    const current = this.host.kernel.owners();
    if (
      current.some((entry) => entry.id === owner && !this.nshOwners.has(owner))
    ) {
      return false;
    }
    if (current.length >= KERNEL_LIMITS.maxOwners) {
      this.reportError(
        owner,
        "extension owner limit reached; extension not loaded",
        "ERR_KERNEL_LIMIT",
      );
      return false;
    }
    if (!this.addOwners([owner])) return false;
    this.allowedOwners.add(owner);
    this.nshOwners.add(owner);
    this.addedOwners.add(owner);
    this.pendingAdmitted = owner;
    return true;
  }

  private dropOwner(id: string): void {
    this.allowedOwners.delete(id);
    this.nshOwners.delete(id);
    this.addedOwners.delete(id);
    this.rollbackOwnerState(id);
    const specs = this.currentOwnerSpecs();
    if (specs.some((spec) => spec.id === id)) {
      try {
        this.host.syncOwners(specs.filter((spec) => spec.id !== id));
      } catch (cause) {
        this.reportError(
          "core",
          `extension owner sync failed: ${errorText(cause)}`,
          "ERR_KERNEL_LIMIT",
        );
      }
    }
  }

  private recordFailure(id: string, message: string): void {
    this.recordErrors.set(id, message);
    this.refreshRecords();
    if (!this.records.some((entry) => entry.id === id)) {
      this.records.push({
        id: cleanText(id, MAX_STATUS_TEXT),
        version: "",
        build: 0,
        api: "",
        state: "activation-failed",
        error: cleanText(message, MAX_ERROR_TEXT),
      });
      this.records.sort((a, b) => a.id.localeCompare(b.id));
    }
  }

  private refreshRecords(removedId?: string): void {
    const merged = new Map<string, NshExtensionInfo>();
    for (const record of this.records) {
      if (removedId !== undefined && record.id === removedId) continue;
      merged.set(record.id, {
        id: record.id,
        version: record.version,
        build: record.build,
        api: record.api,
        state:
          record.state === "running" ||
          record.state === "trial" ||
          record.state === "incompatible" ||
          record.state === "failed"
            ? record.state
            : "failed",
      });
    }
    try {
      for (const info of normalizeList(this.backend.list())) {
        if (removedId !== undefined && info.id === removedId) continue;
        if (!this.hostOwners.has(info.id)) this.packageIds.add(info.id);
        this.listedStates.set(info.id, info.state);
        merged.set(info.id, info);
      }
    } catch (cause) {
      this.reportError(
        "core",
        `extension list failed: ${errorText(cause)}`,
        "ERR_KERNEL_ACTIVATE_FAILED",
      );
    }
    const listed = [...merged.values()].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    this.records = this.buildRecords(listed, this.recordErrors, this.nshOwners);
  }

  private buildRecords(
    listed: readonly NshExtensionInfo[],
    errors: ReadonlyMap<string, string>,
    okIds: ReadonlySet<string>,
  ): NshExtensionRecord[] {
    return listed.map((info) => {
      const error = errors.get(info.id);
      if (error !== undefined) {
        return {
          id: info.id,
          version: info.version,
          build: info.build,
          api: info.api,
          state: "activation-failed" as const,
          error,
        };
      }
      if (this.blockedOwners.has(info.id)) {
        return {
          id: info.id,
          version: info.version,
          build: info.build,
          api: info.api,
          state: "blocked" as const,
        };
      }
      if (this.disabledOwners.has(info.id)) {
        return {
          id: info.id,
          version: info.version,
          build: info.build,
          api: info.api,
          state: "disabled" as const,
        };
      }
      if (okIds.has(info.id)) {
        return {
          id: info.id,
          version: info.version,
          build: info.build,
          api: info.api,
          state: "activated" as const,
        };
      }
      return {
        id: info.id,
        version: info.version,
        build: info.build,
        api: info.api,
        state: info.state,
      };
    });
  }

  private addOwners(ids: readonly string[]): boolean {
    const specs = this.currentOwnerSpecs();
    const existing = new Set(specs.map((spec) => spec.id));
    for (const id of ids) {
      if (!existing.has(id)) specs.push({ id });
    }
    try {
      this.host.syncOwners(specs);
      return true;
    } catch (cause) {
      this.host.kernel.report(
        "core",
        "error",
        `extension owner sync failed: ${errorText(cause)}`,
        "ERR_KERNEL_LIMIT",
      );
      return false;
    }
  }

  private reconcileOwners(keep: ReadonlySet<string>): void {
    const specs = this.currentOwnerSpecs().filter(
      (spec) => !this.nshOwners.has(spec.id) || keep.has(spec.id),
    );
    const present = new Set(specs.map((spec) => spec.id));
    for (const id of keep) {
      if (!present.has(id)) specs.push({ id });
    }
    try {
      this.host.syncOwners(specs);
    } catch (cause) {
      this.host.kernel.report(
        "core",
        "error",
        `extension owner sync failed: ${errorText(cause)}`,
        "ERR_KERNEL_LIMIT",
      );
    }
    this.nshOwners = new Set(keep);
  }

  private currentOwnerSpecs() {
    return this.host.kernel
      .owners()
      .map((owner) => ({
        id: owner.id,
        ...(owner.trusted ? { trusted: true } : {}),
      }));
  }

  private rollbackOwnerState(id: string): void {
    try {
      this.host.kernel.disposeOwner(id);
    } catch {
      // Owner may already be gone.
    }
    try {
      this.host.composition.disposeOwner(id);
    } catch {
      // Scope may already be gone.
    }
    try {
      this.host.authorization.clearOwner(id);
    } catch {
      // Authorization state may already be gone.
    }
  }

  private rollbackAdded(): void {
    this.allowedOwners.clear();
    this._installing = false;
    this.allowAdmitNew = false;
    this.pendingAdmitted = null;
    this.apiReady = false;
    this.activateAttempted = false;
    this.packageIds.clear();
    this.blockedOwners.clear();
    this.stoppedBySafeMode.clear();
    this.disabledOwners.clear();
    this.listedStates.clear();
    const ids = [...this.addedOwners];
    if (ids.length === 0) {
      this.nshOwners.clear();
      return;
    }
    const removeSet = new Set(ids);
    for (const id of ids) this.rollbackOwnerState(id);
    try {
      this.host.syncOwners(
        this.currentOwnerSpecs().filter((spec) => !removeSet.has(spec.id)),
      );
    } catch (cause) {
      try {
        this.host.kernel.report(
          "core",
          "error",
          `extension owner sync failed: ${errorText(cause)}`,
          "ERR_KERNEL_LIMIT",
        );
      } catch {
        // Host may already be disposed.
      }
    }
    this.nshOwners.clear();
    this.addedOwners.clear();
  }
}
