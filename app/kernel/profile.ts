/**
 * Profile / Bundle / Layer composition model (M4 feature 29, ADR 0001
 * §4/§7): the runtime composition is decided by ordered layers stacked
 * `base` bundle → `user` bundle → `workspace` override. Every layer declares
 * extensions with an optional enable flag and optional setting overrides;
 * later layers override earlier ones per field, and conflicts (duplicate
 * declarations in one layer, higher layers naming extensions no base bundle
 * declares) are reported instead of silently dropped.
 *
 * `buildCompositionReport` / `serializeCompositionReport` export the current
 * profile tree plus service providers, event subscribers, contributions,
 * extension states and plugin errors as bounded, control-character-free JSON.
 * Setting values, secrets, commands, output and audit payloads never enter
 * the report.
 */

import type { CompositionSnapshot } from "./composition";
import {
  KernelError,
  type Diagnostic,
  type KernelSnapshot,
} from "./registry";

/** Operational caps for profile layers and the exported report. */
export const PROFILE_LIMITS = {
  layers: 8,
  extensionsPerLayer: 64,
  settingOverridesPerExtension: 16,
  idChars: 64,
  labelChars: 64,
  settingValueChars: 256,
  conflicts: 64,
} as const;

export const COMPOSITION_REPORT_LIMITS = {
  services: 64,
  events: 128,
  commands: 128,
  ui: 128,
  settings: 128,
  extensions: 64,
  diagnostics: 64,
  idChars: 64,
  messageChars: 300,
  stateChars: 32,
  versionChars: 32,
} as const;

export const COMPOSITION_REPORT_VERSION = 1;

export type ProfileLayerKind = "base" | "user" | "workspace";

const LAYER_RANK: Readonly<Record<ProfileLayerKind, number>> = {
  base: 0,
  user: 1,
  workspace: 2,
};

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CONTROL_CHARS =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\s+/g, " ")
    .replace(CONTROL_CHARS, "")
    .trim()
    .slice(0, max);
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(message: string): never {
  throw new KernelError("ERR_KERNEL_INVALID", message);
}

export interface ProfileExtensionEntry {
  id: string;
  /** Enables or disables the extension from this layer on; omitted keeps the previous value. */
  enabled?: boolean;
  /** Setting overrides (key -> value); later layers win per key. Never exported. */
  settings?: Readonly<Record<string, string>>;
}

export interface ProfileLayer {
  id: string;
  kind: ProfileLayerKind;
  label?: string;
  extensions: readonly ProfileExtensionEntry[];
}

export type ProfileConflictKind =
  | "duplicate-extension"
  | "undeclared-extension";

export interface ProfileConflict {
  layerId: string;
  extensionId: string;
  kind: ProfileConflictKind;
  message: string;
}

/** Sanitized layer view without setting values (safe to export). */
export interface ResolvedProfileLayer {
  id: string;
  kind: ProfileLayerKind;
  label: string;
  extensions: { id: string; enabled?: boolean; settingKeys: string[] }[];
}

export interface ResolvedProfileExtension {
  id: string;
  enabled: boolean;
  /** Layer id whose entry last set `enabled`; "" when no layer set it. */
  enabledBy: string;
  /** Layer id that mentioned the extension last. */
  lastLayer: string;
  /** Layer ids that mentioned the extension, in application order. */
  layers: string[];
  /** Effective setting override values (host-internal; never exported). */
  settings: Record<string, string>;
  /** Setting keys in stable order (safe to export). */
  settingKeys: string[];
}

export interface ProfileResolution {
  /** Layers in application order (base → user → workspace). */
  layers: ResolvedProfileLayer[];
  /** Effective extension states, sorted by id. */
  extensions: ResolvedProfileExtension[];
  conflicts: ProfileConflict[];
}

interface NormalizedEntry {
  id: string;
  enabled?: boolean;
  settings: Record<string, string>;
}

interface NormalizedLayer {
  id: string;
  kind: ProfileLayerKind;
  label: string;
  extensions: NormalizedEntry[];
}

function normalizeLayers(raw: unknown): NormalizedLayer[] {
  if (!Array.isArray(raw)) invalid("profile layers must be an array");
  if (raw.length > PROFILE_LIMITS.layers) {
    throw new KernelError(
      "ERR_KERNEL_LIMIT",
      `too many profile layers: ${raw.length} > ${PROFILE_LIMITS.layers}`,
    );
  }
  const seenIds = new Set<string>();
  const normalized: NormalizedLayer[] = [];
  for (const value of raw) {
    if (!plainObject(value)) invalid("profile layer must be an object");
    const id = value.id;
    if (typeof id !== "string" || !ID_PATTERN.test(id)) {
      invalid(`invalid profile layer id: ${String(id)}`);
    }
    if (seenIds.has(id)) {
      throw new KernelError(
        "ERR_KERNEL_CONFLICT",
        `profile layer already defined: ${id}`,
      );
    }
    seenIds.add(id);
    const kind = value.kind;
    if (kind !== "base" && kind !== "user" && kind !== "workspace") {
      invalid(`invalid profile layer kind: ${String(kind)}`);
    }
    if (value.label !== undefined && typeof value.label !== "string") {
      invalid(`profile layer ${id} label must be a string`);
    }
    const label = cleanText(value.label, PROFILE_LIMITS.labelChars) || id;
    const rawExtensions = value.extensions;
    if (!Array.isArray(rawExtensions)) {
      invalid(`profile layer ${id} extensions must be an array`);
    }
    if (rawExtensions.length > PROFILE_LIMITS.extensionsPerLayer) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `too many extensions in layer ${id}: ${rawExtensions.length} > ${PROFILE_LIMITS.extensionsPerLayer}`,
      );
    }
    const extensions: NormalizedEntry[] = [];
    for (const rawEntry of rawExtensions) {
      if (!plainObject(rawEntry)) {
        invalid(`extension entry in layer ${id} must be an object`);
      }
      const extId = rawEntry.id;
      if (typeof extId !== "string" || !ID_PATTERN.test(extId)) {
        invalid(`invalid extension id in layer ${id}: ${String(extId)}`);
      }
      if (
        rawEntry.enabled !== undefined &&
        typeof rawEntry.enabled !== "boolean"
      ) {
        invalid(`extension ${extId} in layer ${id} enabled must be a boolean`);
      }
      const settings: Record<string, string> = {};
      if (rawEntry.settings !== undefined) {
        if (!plainObject(rawEntry.settings)) {
          invalid(`extension ${extId} in layer ${id} settings must be an object`);
        }
        const keys = Object.keys(rawEntry.settings);
        if (keys.length > PROFILE_LIMITS.settingOverridesPerExtension) {
          throw new KernelError(
            "ERR_KERNEL_LIMIT",
            `too many setting overrides for ${extId} in layer ${id}: ${keys.length} > ${PROFILE_LIMITS.settingOverridesPerExtension}`,
          );
        }
        for (const key of keys.slice().sort(compareText)) {
          if (!ID_PATTERN.test(key)) {
            invalid(
              `invalid setting key for ${extId} in layer ${id}: ${key}`,
            );
          }
          const settingValue = rawEntry.settings[key];
          if (typeof settingValue !== "string") {
            invalid(
              `setting ${extId}.${key} in layer ${id} must be a string`,
            );
          }
          if (settingValue.length > PROFILE_LIMITS.settingValueChars) {
            throw new KernelError(
              "ERR_KERNEL_LIMIT",
              `setting ${extId}.${key} in layer ${id} is too long: ${settingValue.length} > ${PROFILE_LIMITS.settingValueChars}`,
            );
          }
          settings[key] = settingValue;
        }
      }
      const entry: NormalizedEntry = { id: extId, settings };
      if (rawEntry.enabled !== undefined) entry.enabled = rawEntry.enabled;
      extensions.push(entry);
    }
    normalized.push({ id, kind, label, extensions });
  }
  return normalized;
}

/**
 * Resolves ordered profile layers into effective extension states and
 * conflict diagnostics. Layers are applied base → user → workspace (stable
 * within the same kind regardless of input order); duplicate declarations
 * inside one layer keep the first entry and record a conflict; higher layers
 * naming an extension no base bundle declares are applied but recorded as
 * `undeclared-extension`. Invalid shapes/ids throw `ERR_KERNEL_INVALID`, too
 * many entries throw `ERR_KERNEL_LIMIT`, duplicate layer ids throw
 * `ERR_KERNEL_CONFLICT`.
 */
export function resolveProfile(rawLayers: readonly ProfileLayer[]): ProfileResolution {
  const normalized = normalizeLayers(rawLayers);
  const ordered = normalized
    .map((layer, index) => ({ layer, index }))
    .sort(
      (a, b) => LAYER_RANK[a.layer.kind] - LAYER_RANK[b.layer.kind] || a.index - b.index,
    )
    .map((item) => item.layer);

  const baseIds = new Set<string>();
  for (const layer of ordered) {
    if (layer.kind !== "base") continue;
    for (const entry of layer.extensions) baseIds.add(entry.id);
  }

  const conflicts: ProfileConflict[] = [];
  const addConflict = (
    layerId: string,
    extensionId: string,
    kind: ProfileConflictKind,
    message: string,
  ) => {
    if (conflicts.length >= PROFILE_LIMITS.conflicts) return;
    conflicts.push({
      layerId,
      extensionId,
      kind,
      message: cleanText(message, COMPOSITION_REPORT_LIMITS.messageChars),
    });
  };

  const accumulated = new Map<string, ResolvedProfileExtension>();
  const layers: ResolvedProfileLayer[] = [];

  for (const layer of ordered) {
    const seenInLayer = new Set<string>();
    const resolvedEntries: ResolvedProfileLayer["extensions"] = [];
    for (const entry of layer.extensions) {
      if (seenInLayer.has(entry.id)) {
        addConflict(
          layer.id,
          entry.id,
          "duplicate-extension",
          `extension ${entry.id} is declared more than once in layer ${layer.id}; the first entry is kept`,
        );
        continue;
      }
      seenInLayer.add(entry.id);
      if (layer.kind !== "base" && !baseIds.has(entry.id)) {
        addConflict(
          layer.id,
          entry.id,
          "undeclared-extension",
          `extension ${entry.id} is not declared by any base bundle (layer ${layer.id})`,
        );
      }
      let current = accumulated.get(entry.id);
      if (current === undefined) {
        current = {
          id: entry.id,
          enabled: true,
          enabledBy: "",
          lastLayer: layer.id,
          layers: [],
          settings: {},
          settingKeys: [],
        };
        accumulated.set(entry.id, current);
      }
      if (!current.layers.includes(layer.id)) current.layers.push(layer.id);
      current.lastLayer = layer.id;
      if (entry.enabled !== undefined) {
        current.enabled = entry.enabled;
        current.enabledBy = layer.id;
      }
      for (const key of Object.keys(entry.settings).sort(compareText)) {
        current.settings[key] = entry.settings[key]!;
        if (!current.settingKeys.includes(key)) current.settingKeys.push(key);
      }
      resolvedEntries.push({
        id: entry.id,
        ...(entry.enabled === undefined ? {} : { enabled: entry.enabled }),
        settingKeys: Object.keys(entry.settings).sort(compareText),
      });
    }
    layers.push({
      id: layer.id,
      kind: layer.kind,
      label: layer.label,
      extensions: resolvedEntries,
    });
  }

  const extensions = [...accumulated.values()]
    .sort((a, b) => compareText(a.id, b.id))
    .map((extension) => ({
      ...extension,
      layers: [...extension.layers],
      settings: { ...extension.settings },
      settingKeys: [...extension.settingKeys].sort(compareText),
    }));

  return { layers, extensions, conflicts };
}

/** One extension's runtime state as shown by the host control surface. */
export interface CompositionReportExtension {
  id: string;
  source: string;
  version: string;
  trusted: boolean;
  state: string;
  error?: string;
}

export interface CompositionReportInput {
  generatedAt: number;
  layers: readonly ProfileLayer[];
  kernel: KernelSnapshot;
  composition: CompositionSnapshot;
  /** Plugin errors and warnings from the plugin kernel (bounded, newest kept). */
  diagnostics: readonly Diagnostic[];
  extensions: readonly CompositionReportExtension[];
}

export interface CompositionReport {
  kind: "scanline-composition-report";
  version: number;
  generatedAt: number;
  profile: {
    layers: {
      id: string;
      kind: ProfileLayerKind;
      label: string;
      extensions: { id: string; enabled?: boolean; settingKeys: string[] }[];
    }[];
    extensions: {
      id: string;
      enabled: boolean;
      enabledBy: string;
      lastLayer: string;
      layers: string[];
      settingKeys: string[];
    }[];
    conflicts: ProfileConflict[];
  };
  services: { name: string; owner: string; state: string; inject: string[] }[];
  events: { event: string; owner: string }[];
  commands: { id: string; owner: string }[];
  ui: { slot: string; id: string; owner: string }[];
  settings: { owner: string; key: string }[];
  extensions: {
    id: string;
    source: string;
    version: string;
    trusted: boolean;
    state: string;
    error?: string;
  }[];
  diagnostics: {
    at: number;
    level: string;
    owner: string;
    code?: string;
    message: string;
  }[];
}

/**
 * Builds the bounded composition diagnostics report (ADR 0001 §4/§7):
 * profile layers and their resolution, service providers, event subscribers,
 * command/UI/settings-key contributions, extension states and recent plugin
 * diagnostics. Every string is stripped of control/invisible characters and
 * truncated; every list is capped and sorted deterministically. Setting
 * values, secrets, commands, output and endpoints are never included.
 */
export function buildCompositionReport(
  input: CompositionReportInput,
): CompositionReport {
  const profile = resolveProfile(input.layers);
  const id = (value: unknown) => cleanText(value, COMPOSITION_REPORT_LIMITS.idChars);

  const services = input.composition.services
    .map((service) => ({
      name: id(service.name),
      owner: id(service.owner),
      state: cleanText(service.state, COMPOSITION_REPORT_LIMITS.stateChars),
      inject: service.inject
        .slice(0, PROFILE_LIMITS.settingOverridesPerExtension)
        .map(id),
    }))
    .sort(
      (a, b) =>
        compareText(a.name, b.name) ||
        compareText(a.owner, b.owner) ||
        compareText(a.state, b.state),
    )
    .slice(0, COMPOSITION_REPORT_LIMITS.services);

  const eventKeys = new Set<string>();
  const events: CompositionReport["events"] = [];
  const addEvent = (event: string, owner: string) => {
    const cleanEvent = cleanText(event, COMPOSITION_REPORT_LIMITS.idChars + 32);
    const cleanOwner = id(owner);
    const key = `${cleanEvent}\u0000${cleanOwner}`;
    if (eventKeys.has(key)) return;
    eventKeys.add(key);
    events.push({ event: cleanEvent, owner: cleanOwner });
  };
  for (const entry of input.kernel.events) addEvent(entry.event, entry.owner);
  for (const entry of input.composition.listeners) addEvent(entry.event, entry.owner);
  events.sort(
    (a, b) => compareText(a.event, b.event) || compareText(a.owner, b.owner),
  );
  events.splice(COMPOSITION_REPORT_LIMITS.events);

  const commands = input.kernel.commands
    .map((command) => ({ id: id(command.id), owner: id(command.owner) }))
    .sort((a, b) => compareText(a.id, b.id) || compareText(a.owner, b.owner))
    .slice(0, COMPOSITION_REPORT_LIMITS.commands);

  const ui = input.kernel.ui
    .map((entry) => ({
      slot: id(entry.slot),
      id: id(entry.id),
      owner: id(entry.owner),
    }))
    .sort(
      (a, b) =>
        compareText(a.slot, b.slot) ||
        compareText(a.id, b.id) ||
        compareText(a.owner, b.owner),
    )
    .slice(0, COMPOSITION_REPORT_LIMITS.ui);

  const settings = input.kernel.settings
    .map((entry) => ({ owner: id(entry.owner), key: id(entry.key) }))
    .sort((a, b) => compareText(a.owner, b.owner) || compareText(a.key, b.key))
    .slice(0, COMPOSITION_REPORT_LIMITS.settings);

  const extensions = input.extensions
    .map((extension) => ({
      id: id(extension.id),
      source: cleanText(extension.source, COMPOSITION_REPORT_LIMITS.idChars),
      version: cleanText(extension.version, COMPOSITION_REPORT_LIMITS.versionChars),
      trusted: extension.trusted === true,
      state: cleanText(extension.state, COMPOSITION_REPORT_LIMITS.stateChars),
      ...(extension.error === undefined
        ? {}
        : { error: cleanText(extension.error, COMPOSITION_REPORT_LIMITS.messageChars) }),
    }))
    .sort(
      (a, b) =>
        compareText(a.id, b.id) || compareText(a.source, b.source),
    )
    .slice(0, COMPOSITION_REPORT_LIMITS.extensions);

  const diagnostics = input.diagnostics
    .map((entry) => ({
      at: Number.isFinite(entry.at) ? Math.trunc(entry.at) : 0,
      level: cleanText(entry.level, COMPOSITION_REPORT_LIMITS.stateChars),
      owner: id(entry.owner),
      ...(entry.code === undefined
        ? {}
        : { code: cleanText(entry.code, COMPOSITION_REPORT_LIMITS.idChars) }),
      message: cleanText(entry.message, COMPOSITION_REPORT_LIMITS.messageChars),
    }))
    .slice(-COMPOSITION_REPORT_LIMITS.diagnostics);

  return {
    kind: "scanline-composition-report",
    version: COMPOSITION_REPORT_VERSION,
    generatedAt: Number.isFinite(input.generatedAt) ? Math.trunc(input.generatedAt) : 0,
    profile: {
      layers: profile.layers.map((layer) => ({
        id: layer.id,
        kind: layer.kind,
        label: layer.label,
        extensions: layer.extensions.map((entry) => ({
          id: entry.id,
          ...(entry.enabled === undefined ? {} : { enabled: entry.enabled }),
          settingKeys: [...entry.settingKeys],
        })),
      })),
      extensions: profile.extensions.map((extension) => ({
        id: extension.id,
        enabled: extension.enabled,
        enabledBy: extension.enabledBy,
        lastLayer: extension.lastLayer,
        layers: [...extension.layers],
        settingKeys: [...extension.settingKeys],
      })),
      conflicts: profile.conflicts.map((conflict) => ({ ...conflict })),
    },
    services,
    events,
    commands,
    ui,
    settings,
    extensions,
    diagnostics,
  };
}

/** Deterministic pretty-printed JSON for clipboard export / bug reports. */
export function serializeCompositionReport(report: CompositionReport): string {
  return JSON.stringify(report, null, 2);
}
