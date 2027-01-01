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
 * are not registered in `PluginHost.loaded` (NSH owns their lifecycle), so
 * uninstall / safe mode / per-package cleanup await a later batch.
 */

import { Extensions } from "nsh/extensions";

import type { PluginHost } from "./hostApi";
import { KERNEL_LIMITS, isValidOwnerId } from "./registry";

export type NshExtensionState =
  | "running"
  | "trial"
  | "incompatible"
  | "failed";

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

export interface NshExtensionsBackend {
  list(): readonly NshExtensionInfo[];
  activate(api: unknown): Promise<readonly NshExtensionActivation[]>;
}

/** Status of one installed NSH extension after the loader's activation pass. */
export interface NshExtensionRecord {
  id: string;
  version: string;
  build: number;
  api: string;
  state: NshExtensionState | "activated" | "activation-failed";
  error?: string;
}

export const DEFAULT_NSH_EXTENSIONS_BACKEND: NshExtensionsBackend = {
  list: () => Extensions.list(),
  activate: (api) => Extensions.activate(api),
};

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
  private records: NshExtensionRecord[] = [];
  /** Installed extension owners activated by this loader (successful or pending). */
  private nshOwners = new Set<string>();
  /** Owners this loader added to the host kernel and must roll back on dispose. */
  private addedOwners = new Set<string>();
  /** Live allow-set backing the shared API facade; clearing it revokes access. */
  private readonly allowedOwners = new Set<string>();

  constructor(
    private readonly host: PluginHost,
    private readonly backend: NshExtensionsBackend = DEFAULT_NSH_EXTENSIONS_BACKEND,
  ) {}

  get started(): boolean {
    return this._started;
  }

  /** Activates installed extensions once; later calls are no-ops. */
  async start(): Promise<void> {
    if (this._started || this._disposed) return;
    this._started = true;
    try {
      await this.run();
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
    const capacity = Math.max(0, KERNEL_LIMITS.maxOwners - existing.size);
    const candidates: NshExtensionInfo[] = [];
    const errors = new Map<string, string>();
    for (const info of [...listed].sort((a, b) => a.id.localeCompare(b.id))) {
      if (info.state !== "running" && info.state !== "trial") continue;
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
      if (candidates.length >= capacity) {
        const message = "extension owner limit reached; extension not loaded";
        errors.set(info.id, message);
        this.host.kernel.report(info.id, "error", message, "ERR_KERNEL_LIMIT");
        continue;
      }
      candidates.push(info);
    }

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
        this.records = this.buildRecords(listed, errors, okIds);
        return;
      }
      for (const id of this.nshOwners) this.addedOwners.add(id);

      let rawActivations: unknown = [];
      try {
        rawActivations = await this.backend.activate(
          this.host.apiForOwners(this.allowedOwners),
        );
      } catch (cause) {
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
    this.records = this.buildRecords(listed, errors, okIds);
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
