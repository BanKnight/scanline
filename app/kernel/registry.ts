/**
 * Scanline plugin composition kernel (M4 feature 29, ADR 0001 / ADR 0002):
 * the host-owned registry behind the public extension API.
 *
 * The kernel owns the per-owner registration ledger, command and UI slot
 * registries, observe-only typed events, per-owner settings, diagnostics and
 * hard resource caps. Every registration returns an idempotent disposer and
 * disabling/reloading/removing an owner rolls its registrations back. Under
 * the same-VM trust model (ADR 0002) the owner id is an attribution and
 * diagnostics label, not a security boundary: every sensitive operation must
 * check authorization in the host API layer, not rely on owner identity.
 */

export type Disposer = () => void;

/** Public extension API version; additive changes only from 1.0. */
export const KERNEL_API_VERSION = 1;

/** Operational caps (ADR 0002 §6); these are stability bounds, not isolation. */
export const KERNEL_LIMITS = {
  maxOwners: 32,
  commandsPerOwner: 32,
  uiPerOwner: 32,
  listenersPerOwner: 16,
  settingsPerOwner: 32,
  settingDefsPerOwner: 32,
  totalCommands: 128,
  totalUi: 128,
  totalListeners: 64,
  totalSettings: 128,
  totalSettingDefs: 128,
  settingValueChars: 4096,
  settingLabelChars: 80,
  settingDescriptionChars: 200,
  settingPlaceholderChars: 80,
  settingOptionValueChars: 64,
  settingOptionLabelChars: 60,
  settingOptions: 8,
  settingLocales: 8,
  settingLocaleChars: 24,
  themesPerOwner: 8,
  totalThemes: 32,
  themeLabelChars: 80,
  themeHintChars: 200,
  diagnostics: 200,
} as const;

export type KernelErrorCode =
  | "ERR_KERNEL_INVALID"
  | "ERR_KERNEL_UNKNOWN_OWNER"
  | "ERR_KERNEL_CONFLICT"
  | "ERR_KERNEL_UNTRUSTED_REPLACE"
  | "ERR_KERNEL_LIMIT"
  | "ERR_KERNEL_REENTRANT"
  | "ERR_KERNEL_SERVICE_FAILED"
  | "ERR_KERNEL_DENIED";

export class KernelError extends Error {
  readonly code: KernelErrorCode;

  constructor(code: KernelErrorCode, message: string) {
    super(message);
    this.name = "KernelError";
    this.code = code;
  }
}

export type DiagnosticLevel = "info" | "warn" | "error";

export interface Diagnostic {
  at: number;
  level: DiagnosticLevel;
  /** Declared owner; attribution only (same-VM extensions can forge it). */
  owner: string;
  code?: string;
  message: string;
}

export interface OwnerSpec {
  id: string;
  /** Built-in / user-authorized owners may replace core contributions. */
  trusted?: boolean;
}

export interface CommandDef {
  id: string;
  /**
   * Display title, or a provider resolved whenever commands are listed so
   * first-party commands can follow the active locale. Control characters are
   * stripped and the result is bounded on every read; a throwing provider
   * yields the empty title instead of failing the listing.
   */
  title?: string | (() => string);
  run(args?: unknown): void | Promise<void>;
}

export interface CommandInfo {
  id: string;
  owner: string;
  title: string;
}

export interface UiContribution {
  id: string;
  /** Ascending order inside the slot; defaults to 0. */
  order?: number;
  /** Declarative payload rendered by the host; the kernel never interprets it. */
  data?: unknown;
}

export interface UiEntry {
  slot: string;
  id: string;
  owner: string;
  order: number;
  data?: unknown;
}

export type EventListener = (payload: unknown) => void | Promise<void>;

/** Setting control kinds the host settings page can render. */
/**
 * Setting control kinds: `secret` is a write-only text input kept in memory
 * for the session — its value is never written to `scanline.toml` and the
 * settings page never echoes it back.
 */
export type SettingKind = "toggle" | "text" | "select" | "secret";

/**
 * Extension-supplied settings text: a plain string, or a map of BCP 47
 * locale tags (for example `{ en: "Sync mode", "zh-CN": "同步模式" }`) whose
 * English or first value is the fallback. The host localizes it with
 * `localizedSettingText`; values are treated as data and sanitized.
 */
export type SettingText = string | Readonly<Record<string, string>>;

/** Theme labels/hints accept the same plain-string or locale-map shape. */
export type ThemeText = SettingText;

export type ThemeAccent = "brand" | "warning" | "primary";

export interface ThemePaletteInfo {
  background: string;
  /** ANSI 0..15, uppercase `#RRGGBB`; slot 0 equals `background`. */
  ansi: string[];
}

/**
 * Declarative terminal theme contribution (M4 feature 29): the host applies
 * bounded token overrides from `palette` and renders the theme picker from
 * `label`, `hint` and `accent`. Labels/hints may be provider functions so
 * first-party themes follow the active locale; providers are resolved and
 * sanitized on every read, never at registration.
 */
export interface ThemeDef {
  id: string;
  label: ThemeText | (() => string);
  hint?: ThemeText | (() => string);
  accent?: ThemeAccent;
  /** Omit for the base default palette; otherwise background + 16 ANSI colors. */
  palette?: { background: string; ansi: readonly string[] };
  /** ANSI slot for the cursor, 0..15; defaults to 2. */
  cursorSlot?: number;
  /** Ascending order inside the theme picker; defaults to 0. */
  order?: number;
}

export interface ThemeInfo {
  owner: string;
  id: string;
  label: string;
  labelLocales?: Record<string, string>;
  hint?: string;
  hintLocales?: Record<string, string>;
  accent: ThemeAccent;
  palette?: ThemePaletteInfo;
  cursorSlot: number;
  order: number;
}

export interface SettingOption {
  label: SettingText;
  value: string;
}

export interface SettingOptionInfo {
  label: string;
  labelLocales?: Record<string, string>;
  value: string;
}

/**
 * Declarative settings contribution (M4 feature 29): metadata for one entry
 * in the owner's settings namespace. The value itself is stored through
 * `setSetting`; the host settings page renders the matching control.
 */
export interface SettingDef {
  key: string;
  label: SettingText;
  description?: SettingText;
  kind: SettingKind;
  defaultValue?: string;
  options?: readonly SettingOption[];
  placeholder?: SettingText;
  /** Ascending order inside the settings page; defaults to 0. */
  order?: number;
}

export interface SettingDefInfo {
  owner: string;
  key: string;
  label: string;
  labelLocales?: Record<string, string>;
  description?: string;
  descriptionLocales?: Record<string, string>;
  kind: SettingKind;
  defaultValue: string;
  options?: SettingOptionInfo[];
  placeholder?: string;
  placeholderLocales?: Record<string, string>;
  order: number;
}

/** One committed setting change; `value: null` means the key was removed. */
export interface SettingChange {
  owner: string;
  key: string;
  value: string | null;
}

export interface KernelSnapshot {
  owners: { id: string; trusted: boolean }[];
  commands: CommandInfo[];
  ui: UiEntry[];
  events: { event: string; owner: string }[];
  settings: { owner: string; key: string }[];
  settingDefs: SettingDefInfo[];
  themes: ThemeInfo[];
}

type RegistrationKind =
  | "command"
  | "ui"
  | "listener"
  | "setting"
  | "setting-contrib"
  | "theme";

interface Registration {
  owner: string;
  kind: RegistrationKind;
  key: string;
  active: boolean;
  /** For a trusted replacement: the entry restored when this one is disposed. */
  replaced?: Registration;
  /** Entry data kept for a registration that may be restored. */
  command?: CommandEntry;
  ui?: UiStoredEntry;
  settingDef?: SettingDefStoredEntry;
  theme?: ThemeStoredEntry;
}

interface SettingDefStoredEntry {
  owner: string;
  key: string;
  label: string;
  labelLocales?: Record<string, string>;
  description?: string;
  descriptionLocales?: Record<string, string>;
  kind: SettingKind;
  defaultValue: string;
  options?: SettingOptionInfo[];
  placeholder?: string;
  placeholderLocales?: Record<string, string>;
  order: number;
  seq: number;
  registration: Registration;
}

interface ThemeStoredEntry {
  owner: string;
  id: string;
  label: string;
  labelLocales?: Record<string, string>;
  labelSource?: () => string;
  hint?: string;
  hintLocales?: Record<string, string>;
  hintSource?: () => string;
  accent: ThemeAccent;
  palette?: ThemePaletteInfo;
  cursorSlot: number;
  order: number;
  seq: number;
  registration: Registration;
}

interface CommandEntry {
  id: string;
  owner: string;
  title: string;
  titleSource?: () => string;
  run: CommandDef["run"];
  registration: Registration;
}

interface UiStoredEntry {
  slot: string;
  id: string;
  owner: string;
  order: number;
  data?: unknown;
  seq: number;
  registration: Registration;
}

interface ListenerEntry {
  owner: string;
  listener: EventListener;
  registration: Registration;
}

const OWNER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const COMMAND_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/;
const SLOT_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/;
const EVENT_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/;
const SETTING_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const THEME_ID = /^[a-z][a-z0-9-]{0,31}$/;
const THEME_HEX = /^#[0-9A-Fa-f]{6}$/;
export const THEME_ACCENTS: readonly ThemeAccent[] = ["brand", "warning", "primary"];
const MAX_TITLE_CHARS = 120;
const MAX_MESSAGE_CHARS = 300;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const CONTROL_TEXT = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;
const LOCALE_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/** Whether `value` is a valid owner id (shared with host config validation). */
export function isValidOwnerId(value: unknown): value is string {
  return typeof value === "string" && OWNER_ID.test(value);
}

/** Whether `value` is a valid per-owner setting key (shared with host config). */
export function isValidSettingKey(value: unknown): value is string {
  return typeof value === "string" && SETTING_KEY.test(value);
}

function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function resolveCommandTitle(source: () => string | undefined): string {
  try {
    const title = source();
    return typeof title === "string" ? cleanText(title, MAX_TITLE_CHARS) : "";
  } catch {
    return "";
  }
}

function commandEntryTitle(entry: CommandEntry): string {
  if (entry.titleSource === undefined) return entry.title;
  return resolveCommandTitle(entry.titleSource);
}

function resolveThemeProvider(
  source: () => string | undefined,
  max: number,
): string {
  try {
    const text = source();
    return typeof text === "string" ? cleanOneLine(text, max) : "";
  } catch {
    return "";
  }
}

function themeInfoFromEntry(entry: ThemeStoredEntry): ThemeInfo {
  let label = entry.label;
  let labelLocales = entry.labelLocales;
  if (entry.labelSource !== undefined) {
    label = resolveThemeProvider(entry.labelSource, KERNEL_LIMITS.themeLabelChars);
    labelLocales = undefined;
  }
  if (label.length === 0) label = entry.id;
  let hint = entry.hint;
  let hintLocales = entry.hintLocales;
  if (entry.hintSource !== undefined) {
    hint = resolveThemeProvider(entry.hintSource, KERNEL_LIMITS.themeHintChars);
    hintLocales = undefined;
  }
  const info: ThemeInfo = {
    owner: entry.owner,
    id: entry.id,
    label,
    ...(labelLocales === undefined ? {} : { labelLocales: { ...labelLocales } }),
    accent: entry.accent,
    cursorSlot: entry.cursorSlot,
    order: entry.order,
  };
  if (hint !== undefined && hint.length > 0) {
    info.hint = hint;
    if (hintLocales !== undefined) info.hintLocales = { ...hintLocales };
  }
  if (entry.palette !== undefined) {
    info.palette = {
      background: entry.palette.background,
      ansi: [...entry.palette.ansi],
    };
  }
  return info;
}

function cleanText(text: string, max: number): string {
  const cleaned = text.replace(CONTROL_CHARS, "");
  if (cleaned.length <= max) return cleaned;
  const sliced = cleaned.slice(0, max);
  // Do not cut a surrogate pair in half at the truncation boundary.
  const last = sliced.charCodeAt(sliced.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? sliced.slice(0, -1) : sliced;
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as PromiseLike<T>).then === "function"
  );
}

const SETTING_KINDS: readonly SettingKind[] = [
  "toggle",
  "text",
  "select",
  "secret",
];

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validSettingText(text: string): boolean {
  return !CONTROL_TEXT.test(text) && !hasLoneSurrogate(text);
}

function cleanOneLine(text: string, max: number): string {
  return cleanText(text, max).replace(/\s+/g, " ").trim();
}

interface NormalizedSettingText {
  text: string;
  locales?: Record<string, string>;
}

/**
 * Validates extension-supplied setting text: a plain string or a bounded
 * locale map. Returns `undefined` when every variant cleans to empty.
 */
function normalizeSettingText(
  raw: unknown,
  max: number,
  key: string,
  field: string,
): NormalizedSettingText | undefined {
  if (typeof raw === "string") {
    const cleaned = cleanOneLine(raw, max);
    return cleaned.length === 0 ? undefined : { text: cleaned };
  }
  if (!plainObject(raw)) {
    throw new KernelError(
      "ERR_KERNEL_INVALID",
      `setting ${key} ${field} must be text or a locale map`,
    );
  }
  const tags = Object.keys(raw);
  if (tags.length === 0 || tags.length > KERNEL_LIMITS.settingLocales) {
    throw new KernelError(
      "ERR_KERNEL_INVALID",
      `setting ${key} ${field} needs 1..${KERNEL_LIMITS.settingLocales} locales`,
    );
  }
  const locales: Record<string, string> = {};
  for (const tag of tags) {
    if (!LOCALE_TAG.test(tag) || tag.length > KERNEL_LIMITS.settingLocaleChars) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `setting ${key} ${field} has an invalid locale tag`,
      );
    }
    const value = raw[tag];
    if (typeof value !== "string") {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `setting ${key} ${field} locale ${tag} must be text`,
      );
    }
    const cleaned = cleanOneLine(value, max);
    if (cleaned.length > 0) locales[tag] = cleaned;
  }
  const keys = Object.keys(locales);
  if (keys.length === 0) return undefined;
  let fallback = locales.en;
  if (fallback === undefined) {
    keys.sort((a, b) => a.localeCompare(b));
    fallback = locales[keys[0]!]!;
  }
  return { text: fallback, locales };
}

/**
 * Picks the text for `locale` from a contributed setting's locale map:
 * exact tag, then case-insensitive exact tag, then its base language, then
 * the default fallback text.
 */
export function localizedSettingText(
  text: string,
  locales: Readonly<Record<string, string>> | undefined,
  locale: string,
): string {
  if (locales === undefined) return text;
  const wanted = typeof locale === "string" ? locale.trim() : "";
  if (wanted.length > 0) {
    if (Object.hasOwn(locales, wanted)) return locales[wanted]!;
    const lower = wanted.toLowerCase();
    for (const tag of Object.keys(locales)) {
      if (tag.toLowerCase() === lower) return locales[tag]!;
    }
    const base = lower.split("-")[0]!;
    for (const tag of Object.keys(locales)) {
      if (tag.toLowerCase() === base) return locales[tag]!;
    }
    for (const tag of Object.keys(locales)) {
      if (tag.toLowerCase().startsWith(`${base}-`)) return locales[tag]!;
    }
  }
  return text;
}

/**
 * Resolves the effective value shown for a contributed setting: a stored
 * value that does not match the definition falls back to the default.
 */
export function resolveSettingValue(
  def: SettingDefInfo,
  stored: string | undefined,
): string {
  if (stored === undefined) return def.defaultValue;
  if (def.kind === "toggle") {
    return stored === "true" || stored === "false" ? stored : def.defaultValue;
  }
  if (def.kind === "select") {
    const options = def.options ?? [];
    return options.some((option) => option.value === stored)
      ? stored
      : def.defaultValue;
  }
  return stored.length <= KERNEL_LIMITS.settingValueChars &&
    validSettingText(stored)
    ? stored
    : def.defaultValue;
}

/**
 * The host-owned plugin registry. One instance per app; `createHostApi`
 * exposes the narrow public surface extensions call.
 */
export class PluginKernel {
  private readonly knownOwners = new Map<string, boolean>();
  private readonly ledger = new Map<string, Registration[]>();
  private readonly commands = new Map<string, CommandEntry>();
  private readonly slots = new Map<string, Map<string, UiStoredEntry>>();
  private readonly listeners = new Map<string, ListenerEntry[]>();
  private readonly settings = new Map<string, string>();
  private readonly settingDefs = new Map<string, SettingDefStoredEntry>();
  private readonly themes = new Map<string, ThemeStoredEntry>();
  private readonly diagnosticsList: Diagnostic[] = [];
  private readonly changeListeners = new Set<() => void>();
  private readonly settingChangeListeners = new Set<(change: SettingChange) => void>();
  private uiSeq = 0;
  private listenerSeq = 0;
  private settingDefSeq = 0;
  private themeSeq = 0;

  /**
   * Subscribes to registry mutations (UI slots, commands, settings, owner
   * disposal) so host views can re-read declarative contributions. Internal
   * host hook; listener errors are isolated and never break the registry.
   */
  subscribe(listener: () => void): Disposer {
    if (typeof listener !== "function") {
      throw new KernelError("ERR_KERNEL_INVALID", "change listener is not callable");
    }
    this.changeListeners.add(listener);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.changeListeners.delete(listener);
    };
  }

  /**
   * Subscribes to committed per-owner setting writes and removals (the host
   * uses this to persist contributed values). Bulk owner disposal and
   * hydration through `setSetting` with an identical value do not notify.
   * Listener errors are isolated from the registry.
   */
  onSettingChange(listener: (change: SettingChange) => void): Disposer {
    if (typeof listener !== "function") {
      throw new KernelError("ERR_KERNEL_INVALID", "setting listener is not callable");
    }
    this.settingChangeListeners.add(listener);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.settingChangeListeners.delete(listener);
    };
  }

  /**
   * Reconciles the loaded owner set (ADR 0002 §1/§2). Owners no longer in
   * `owners` are disposed (registrations rolled back and settings cleared);
   * returns the removed owner ids. Throws on duplicate/invalid ids or when
   * the owner cap would be exceeded.
   */
  syncOwners(owners: readonly OwnerSpec[]): string[] {
    const next = new Map<string, boolean>();
    for (const owner of owners) {
      if (typeof owner.id !== "string" || !OWNER_ID.test(owner.id)) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `invalid owner id: ${String(owner.id)}`,
        );
      }
      if (next.has(owner.id)) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `duplicate owner id: ${owner.id}`,
        );
      }
      next.set(owner.id, owner.trusted === true);
    }
    if (next.size > KERNEL_LIMITS.maxOwners) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `too many owners: ${next.size} > ${KERNEL_LIMITS.maxOwners}`,
      );
    }
    const removed: string[] = [];
    for (const id of [...this.knownOwners.keys()]) {
      if (!next.has(id)) removed.push(id);
    }
    for (const id of removed) this.disposeOwner(id);
    this.knownOwners.clear();
    for (const [id, trusted] of next) this.knownOwners.set(id, trusted);
    this.notifyChange();
    return removed;
  }

  /** Loaded owners (in sync order). */
  owners(): { id: string; trusted: boolean }[] {
    return [...this.knownOwners.entries()].map(([id, trusted]) => ({
      id,
      trusted,
    }));
  }

  /** Whether an owner may replace another owner's contribution. */
  isTrusted(owner: string): boolean {
    return this.knownOwners.get(owner) === true;
  }

  /** Whether an owner is currently loaded. */
  hasOwner(owner: string): boolean {
    return this.knownOwners.has(owner);
  }

  /**
   * Rolls back every registration of `owner` and (by default) clears its
   * settings. Returns the number of registrations removed. Registration
   * disposers are idempotent, so calling this twice is harmless.
   */
  disposeOwner(owner: string, options: { keepSettings?: boolean } = {}): number {
    const list = this.ledger.get(owner);
    if (list === undefined) {
      if (options.keepSettings !== true) this.clearSettings(owner);
      return 0;
    }
    // Roll back in reverse registration order (ADR 0002 §2).
    const reversed = [...list].reverse();
    let removed = 0;
    for (const registration of reversed) {
      if (!registration.active) continue;
      if (options.keepSettings === true && registration.kind === "setting") {
        registration.active = false;
        continue;
      }
      this.disposeRegistration(registration);
      removed += 1;
    }
    this.ledger.delete(owner);
    if (options.keepSettings !== true) this.clearSettings(owner);
    return removed;
  }

  /** Disposes every owner; used when the app shuts down. */
  dispose(): void {
    const owners = [...this.ledger.keys()];
    for (const owner of owners) this.disposeOwner(owner);
    this.knownOwners.clear();
    this.commands.clear();
    this.slots.clear();
    this.listeners.clear();
    this.settings.clear();
    this.settingDefs.clear();
    this.themes.clear();
  }

  // ---- Commands ----

  registerCommand(
    owner: string,
    def: CommandDef,
    options: { replace?: boolean } = {},
  ): Disposer {
    this.requireOwner(owner);
    if (typeof def.id !== "string" || !COMMAND_ID.test(def.id)) {
      throw new KernelError("ERR_KERNEL_INVALID", `invalid command id: ${String(def.id)}`);
    }
    if (typeof def.run !== "function") {
      throw new KernelError("ERR_KERNEL_INVALID", `command ${def.id} has no run`);
    }
    const title =
      typeof def.title === "string" ? cleanText(def.title, MAX_TITLE_CHARS) : "";
    const titleSource = typeof def.title === "function" ? def.title : undefined;
    const existing = this.commands.get(def.id);
    let replaced: Registration | undefined;
    if (existing !== undefined) {
      if (options.replace !== true) {
        throw new KernelError("ERR_KERNEL_CONFLICT", `command already registered: ${def.id}`);
      }
      if (!this.isTrusted(owner)) {
        throw new KernelError(
          "ERR_KERNEL_UNTRUSTED_REPLACE",
          `owner ${owner} may not replace command ${def.id}`,
        );
      }
      existing.registration.command = existing;
      replaced = existing.registration;
    }
    this.checkOwnerLimit(
      owner,
      "command",
      KERNEL_LIMITS.commandsPerOwner,
      existing?.registration,
    );
    this.checkTotalLimit(
      "command",
      KERNEL_LIMITS.totalCommands,
      existing !== undefined ? 0 : 1,
    );
    const registration = this.newRegistration(owner, "command", def.id, replaced);
    const entry: CommandEntry = {
      id: def.id,
      owner,
      title,
      ...(titleSource === undefined ? {} : { titleSource }),
      run: def.run,
      registration,
    };
    this.commands.set(def.id, entry);
    this.notifyChange();
    return this.makeDisposer(registration);
  }

  commandInfo(id: string): CommandInfo | undefined {
    const entry = this.commands.get(id);
    if (entry === undefined) return undefined;
    return {
      id: entry.id,
      owner: entry.owner,
      title: commandEntryTitle(entry),
    };
  }

  listCommands(): CommandInfo[] {
    return [...this.commands.values()]
      .map((entry) => ({
        id: entry.id,
        owner: entry.owner,
        title: commandEntryTitle(entry),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * Runs a registered command. Unknown ids return `false`; a throwing or
   * rejecting handler is reported to diagnostics and also returns `false`.
   */
  async runCommand(id: string, args?: unknown): Promise<boolean> {
    const entry = this.commands.get(id);
    if (entry === undefined) return false;
    try {
      const result = entry.run(args);
      if (isPromiseLike(result)) await result;
      return true;
    } catch (cause) {
      this.report(
        entry.owner,
        "error",
        `command ${id} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        "ERR_KERNEL_COMMAND_FAILED",
      );
      return false;
    }
  }

  // ---- UI slots ----

  registerUi(
    owner: string,
    slot: string,
    contribution: UiContribution,
    options: { replace?: boolean } = {},
  ): Disposer {
    this.requireOwner(owner);
    if (typeof slot !== "string" || !SLOT_ID.test(slot)) {
      throw new KernelError("ERR_KERNEL_INVALID", `invalid slot id: ${String(slot)}`);
    }
    if (
      typeof contribution.id !== "string" ||
      !COMMAND_ID.test(contribution.id)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid ui contribution id: ${String(contribution.id)}`,
      );
    }
    const order =
      typeof contribution.order === "number" && Number.isFinite(contribution.order)
        ? contribution.order
        : 0;
    let map = this.slots.get(slot);
    const existing = map?.get(contribution.id);
    let replaced: Registration | undefined;
    if (existing !== undefined) {
      if (options.replace !== true) {
        throw new KernelError(
          "ERR_KERNEL_CONFLICT",
          `ui contribution already registered: ${slot}/${contribution.id}`,
        );
      }
      if (!this.isTrusted(owner)) {
        throw new KernelError(
          "ERR_KERNEL_UNTRUSTED_REPLACE",
          `owner ${owner} may not replace ui contribution ${slot}/${contribution.id}`,
        );
      }
      existing.registration.ui = existing;
      replaced = existing.registration;
    }
    this.checkOwnerLimit(
      owner,
      "ui",
      KERNEL_LIMITS.uiPerOwner,
      existing?.registration,
    );
    this.checkTotalLimit("ui", KERNEL_LIMITS.totalUi, existing !== undefined ? 0 : 1);
    if (map === undefined) {
      map = new Map();
      this.slots.set(slot, map);
    }
    const key = `${slot}\u0000${contribution.id}`;
    const registration = this.newRegistration(owner, "ui", key, replaced);
    map.set(contribution.id, {
      slot,
      id: contribution.id,
      owner,
      order,
      data: contribution.data,
      seq: ++this.uiSeq,
      registration,
    });
    this.notifyChange();
    return this.makeDisposer(registration);
  }

  /** Contributions in a slot, sorted by `order` then registration order. */
  listUi(slot: string): UiEntry[] {
    const map = this.slots.get(slot);
    if (map === undefined) return [];
    return [...map.values()]
      .sort((a, b) => a.order - b.order || a.seq - b.seq)
      .map((entry) => ({
        slot: entry.slot,
        id: entry.id,
        owner: entry.owner,
        order: entry.order,
        data: entry.data,
      }));
  }

  // ---- Typed events (observe only, coarse batches; never per-byte) ----

  on(owner: string, event: string, listener: EventListener): Disposer {
    this.requireOwner(owner);
    if (typeof event !== "string" || !EVENT_NAME.test(event)) {
      throw new KernelError("ERR_KERNEL_INVALID", `invalid event name: ${String(event)}`);
    }
    if (typeof listener !== "function") {
      throw new KernelError("ERR_KERNEL_INVALID", `listener for ${event} is not callable`);
    }
    this.checkOwnerLimit(owner, "listener", KERNEL_LIMITS.listenersPerOwner);
    this.checkTotalLimit("listener", KERNEL_LIMITS.totalListeners, 1);
    const key = `listener:${event}:${++this.listenerSeq}`;
    const registration = this.newRegistration(owner, "listener", key);
    let list = this.listeners.get(event);
    if (list === undefined) {
      list = [];
      this.listeners.set(event, list);
    }
    list.push({ owner, listener, registration });
    this.notifyChange();
    return this.makeDisposer(registration);
  }

  /**
   * Delivers `payload` to every listener registered for `event` and returns
   * how many were called. A listener error is isolated and reported to
   * diagnostics; it never breaks the host or the other listeners.
   */
  emit(event: string, payload?: unknown): number {
    const list = this.listeners.get(event);
    if (list === undefined) return 0;
    let delivered = 0;
    for (const entry of [...list]) {
      if (!entry.registration.active) continue;
      delivered += 1;
      try {
        const result = entry.listener(payload);
        if (isPromiseLike(result)) {
          void Promise.resolve(result).then(undefined, (cause: unknown) => {
            this.report(
              entry.owner,
              "error",
              `event ${event} listener failed: ${cause instanceof Error ? cause.message : String(cause)}`,
              "ERR_KERNEL_LISTENER_FAILED",
            );
          });
        }
      } catch (cause) {
        this.report(
          entry.owner,
          "error",
          `event ${event} listener failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          "ERR_KERNEL_LISTENER_FAILED",
        );
      }
    }
    return delivered;
  }

  // ---- Per-owner settings namespace ----

  getSetting(owner: string, key: string): string | undefined {
    this.requireOwner(owner);
    this.requireSettingKey(key);
    return this.settings.get(`${owner}\u0000${key}`);
  }

  setSetting(owner: string, key: string, value: string): void {
    this.requireOwner(owner);
    this.requireSettingKey(key);
    if (typeof value !== "string") {
      throw new KernelError("ERR_KERNEL_INVALID", "setting value must be a string");
    }
    if (value.length > KERNEL_LIMITS.settingValueChars) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `setting value exceeds ${KERNEL_LIMITS.settingValueChars} characters`,
      );
    }
    if (!validSettingText(value)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        "setting value contains unsupported characters",
      );
    }
    const mapKey = `${owner}\u0000${key}`;
    const previous = this.settings.get(mapKey);
    if (!this.settings.has(mapKey)) {
      this.checkOwnerLimit(owner, "setting", KERNEL_LIMITS.settingsPerOwner);
      if (this.settings.size >= KERNEL_LIMITS.totalSettings) {
        throw new KernelError(
          "ERR_KERNEL_LIMIT",
          `total setting limit exceeded (${KERNEL_LIMITS.totalSettings})`,
        );
      }
      this.newRegistration(owner, "setting", key);
    }
    this.settings.set(mapKey, value);
    this.notifyChange();
    if (previous !== value) {
      this.notifySettingChange({ owner, key, value });
    }
  }

  removeSetting(owner: string, key: string): boolean {
    this.requireOwner(owner);
    this.requireSettingKey(key);
    const mapKey = `${owner}\u0000${key}`;
    if (!this.settings.has(mapKey)) return false;
    const list = this.ledger.get(owner) ?? [];
    const registration = list.find(
      (entry) => entry.kind === "setting" && entry.key === key,
    );
    if (registration !== undefined) {
      this.disposeRegistration(registration);
    } else {
      this.settings.delete(mapKey);
      this.notifyChange();
    }
    this.notifySettingChange({ owner, key, value: null });
    return true;
  }

  // ---- Declarative settings contributions ----

  /**
   * Registers a settings control for the owner's namespace so the host
   * settings page can render and edit it. Keys are unique per owner; a
   * trusted owner may replace its own contribution (restored on dispose).
   */
  registerSetting(
    owner: string,
    def: SettingDef,
    options: { replace?: boolean } = {},
  ): Disposer {
    this.requireOwner(owner);
    if (!plainObject(def)) {
      throw new KernelError("ERR_KERNEL_INVALID", "setting definition is not an object");
    }
    if (typeof def.key !== "string" || !SETTING_KEY.test(def.key)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid setting key: ${String(def.key)}`,
      );
    }
    if (!SETTING_KINDS.includes(def.kind)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid setting kind: ${String(def.kind)}`,
      );
    }
    const labelNorm = normalizeSettingText(
      def.label,
      KERNEL_LIMITS.settingLabelChars,
      def.key,
      "label",
    );
    if (labelNorm === undefined) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `setting ${def.key} has an empty label`,
      );
    }
    let descriptionNorm: NormalizedSettingText | undefined;
    if (def.description !== undefined) {
      descriptionNorm = normalizeSettingText(
        def.description,
        KERNEL_LIMITS.settingDescriptionChars,
        def.key,
        "description",
      );
    }
    let settingOptions: SettingOptionInfo[] | undefined;
    if (def.options !== undefined) {
      if (def.kind !== "select") {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `setting ${def.key} options require kind select`,
        );
      }
      if (
        !Array.isArray(def.options) ||
        def.options.length < 2 ||
        def.options.length > KERNEL_LIMITS.settingOptions
      ) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `setting ${def.key} needs 2..${KERNEL_LIMITS.settingOptions} options`,
        );
      }
      const seen = new Set<string>();
      settingOptions = [];
      for (const option of def.options) {
        if (!plainObject(option) || typeof option.value !== "string") {
          throw new KernelError(
            "ERR_KERNEL_INVALID",
            `setting ${def.key} has an invalid option`,
          );
        }
        const value = option.value;
        if (
          value.length === 0 ||
          value.length > KERNEL_LIMITS.settingOptionValueChars ||
          !validSettingText(value) ||
          value !== value.trim()
        ) {
          throw new KernelError(
            "ERR_KERNEL_INVALID",
            `setting ${def.key} has an invalid option value`,
          );
        }
        if (seen.has(value)) {
          throw new KernelError(
            "ERR_KERNEL_INVALID",
            `setting ${def.key} has a duplicate option value: ${value}`,
          );
        }
        seen.add(value);
        const optionLabelNorm = normalizeSettingText(
          option.label,
          KERNEL_LIMITS.settingOptionLabelChars,
          def.key,
          "option label",
        );
        if (optionLabelNorm === undefined) {
          throw new KernelError(
            "ERR_KERNEL_INVALID",
            `setting ${def.key} has an option with an empty label`,
          );
        }
        settingOptions.push({
          label: optionLabelNorm.text,
          ...(optionLabelNorm.locales === undefined
            ? {}
            : { labelLocales: optionLabelNorm.locales }),
          value,
        });
      }
    } else if (def.kind === "select") {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `setting ${def.key} of kind select requires options`,
      );
    }
    let defaultValue: string;
    if (def.defaultValue !== undefined && typeof def.defaultValue !== "string") {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `setting ${def.key} default must be text`,
      );
    }
    if (def.kind === "toggle") {
      defaultValue = def.defaultValue === undefined ? "false" : def.defaultValue;
      if (defaultValue !== "true" && defaultValue !== "false") {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `setting ${def.key} toggle default must be "true" or "false"`,
        );
      }
    } else if (def.kind === "select") {
      const selectOptions = settingOptions ?? [];
      defaultValue =
        def.defaultValue === undefined ? selectOptions[0].value : def.defaultValue;
      if (!selectOptions.some((option) => option.value === defaultValue)) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `setting ${def.key} default is not one of its options`,
        );
      }
    } else {
      defaultValue = def.defaultValue ?? "";
      if (
        defaultValue.length > KERNEL_LIMITS.settingValueChars ||
        !validSettingText(defaultValue)
      ) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `setting ${def.key} has an invalid default text`,
        );
      }
    }
    let placeholderNorm: NormalizedSettingText | undefined;
    if (def.placeholder !== undefined) {
      if (def.kind !== "text" && def.kind !== "secret") {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `setting ${def.key} placeholder requires kind text or secret`,
        );
      }
      placeholderNorm = normalizeSettingText(
        def.placeholder,
        KERNEL_LIMITS.settingPlaceholderChars,
        def.key,
        "placeholder",
      );
    }
    const order =
      typeof def.order === "number" && Number.isFinite(def.order) ? def.order : 0;
    const mapKey = `${owner}\u0000${def.key}`;
    const existing = this.settingDefs.get(mapKey);
    let replaced: Registration | undefined;
    if (existing !== undefined) {
      if (options.replace !== true) {
        throw new KernelError(
          "ERR_KERNEL_CONFLICT",
          `setting contribution already registered: ${owner}/${def.key}`,
        );
      }
      if (!this.isTrusted(owner)) {
        throw new KernelError(
          "ERR_KERNEL_UNTRUSTED_REPLACE",
          `owner ${owner} may not replace setting ${def.key}`,
        );
      }
      existing.registration.settingDef = existing;
      replaced = existing.registration;
    }
    this.checkOwnerLimit(
      owner,
      "setting-contrib",
      KERNEL_LIMITS.settingDefsPerOwner,
      existing?.registration,
    );
    this.checkTotalLimit(
      "setting-contrib",
      KERNEL_LIMITS.totalSettingDefs,
      existing !== undefined ? 0 : 1,
    );
    const registration = this.newRegistration(owner, "setting-contrib", def.key, replaced);
    this.settingDefs.set(mapKey, {
      owner,
      key: def.key,
      label: labelNorm.text,
      ...(labelNorm.locales === undefined ? {} : { labelLocales: labelNorm.locales }),
      ...(descriptionNorm === undefined
        ? {}
        : {
            description: descriptionNorm.text,
            ...(descriptionNorm.locales === undefined
              ? {}
              : { descriptionLocales: descriptionNorm.locales }),
          }),
      kind: def.kind,
      defaultValue,
      ...(settingOptions === undefined ? {} : { options: settingOptions }),
      ...(placeholderNorm === undefined
        ? {}
        : {
            placeholder: placeholderNorm.text,
            ...(placeholderNorm.locales === undefined
              ? {}
              : { placeholderLocales: placeholderNorm.locales }),
          }),
      order,
      seq: ++this.settingDefSeq,
      registration,
    });
    this.notifyChange();
    return this.makeDisposer(registration);
  }

  /** Contributed setting definitions, optionally narrowed to one owner. */
  listSettingDefs(owner?: string): SettingDefInfo[] {
    const entries: SettingDefStoredEntry[] = [];
    for (const entry of this.settingDefs.values()) {
      if (!entry.registration.active) continue;
      if (owner !== undefined && entry.owner !== owner) continue;
      entries.push(entry);
    }
    entries.sort(
      (a, b) =>
        a.owner.localeCompare(b.owner) ||
        a.order - b.order ||
        a.seq - b.seq,
    );
    return entries.map((entry) => ({
      owner: entry.owner,
      key: entry.key,
      label: entry.label,
      ...(entry.labelLocales === undefined
        ? {}
        : { labelLocales: { ...entry.labelLocales } }),
      ...(entry.description === undefined ? {} : { description: entry.description }),
      ...(entry.descriptionLocales === undefined
        ? {}
        : { descriptionLocales: { ...entry.descriptionLocales } }),
      kind: entry.kind,
      defaultValue: entry.defaultValue,
      ...(entry.options === undefined
        ? {}
        : {
            options: entry.options.map((option) => ({
              label: option.label,
              ...(option.labelLocales === undefined
                ? {}
                : { labelLocales: { ...option.labelLocales } }),
              value: option.value,
            })),
          }),
      ...(entry.placeholder === undefined ? {} : { placeholder: entry.placeholder }),
      ...(entry.placeholderLocales === undefined
        ? {}
        : { placeholderLocales: { ...entry.placeholderLocales } }),
      order: entry.order,
    }));
  }

  /** Whether this owner's contributing definition is a memory-only secret. */
  isSecretSetting(owner: string, key: string): boolean {
    if (!isValidOwnerId(owner) || !isValidSettingKey(key)) return false;
    const entry = this.settingDefs.get(`${owner}\u0000${key}`);
    return (
      entry !== undefined &&
      entry.registration.active &&
      entry.kind === "secret"
    );
  }

  // ---- Declarative theme contributions ----

  /**
   * Registers a terminal theme contribution. Ids are unique across owners; a
   * trusted owner may replace an existing theme (`replace: true`) and the
   * previous definition is restored when the replacement is disposed.
   */
  registerTheme(
    owner: string,
    def: ThemeDef,
    options: { replace?: boolean } = {},
  ): Disposer {
    this.requireOwner(owner);
    if (!plainObject(def)) {
      throw new KernelError("ERR_KERNEL_INVALID", "theme definition is not an object");
    }
    if (typeof def.id !== "string" || !THEME_ID.test(def.id)) {
      throw new KernelError("ERR_KERNEL_INVALID", `invalid theme id: ${String(def.id)}`);
    }
    let label = "";
    let labelLocales: Record<string, string> | undefined;
    let labelSource: (() => string) | undefined;
    if (typeof def.label === "function") {
      labelSource = def.label;
    } else {
      const norm = normalizeSettingText(
        def.label,
        KERNEL_LIMITS.themeLabelChars,
        `theme ${def.id}`,
        "label",
      );
      if (norm === undefined) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `theme ${def.id} has an empty label`,
        );
      }
      label = norm.text;
      labelLocales = norm.locales;
    }
    let hint: string | undefined;
    let hintLocales: Record<string, string> | undefined;
    let hintSource: (() => string) | undefined;
    if (typeof def.hint === "function") {
      hintSource = def.hint;
    } else if (def.hint !== undefined) {
      const norm = normalizeSettingText(
        def.hint,
        KERNEL_LIMITS.themeHintChars,
        `theme ${def.id}`,
        "hint",
      );
      if (norm !== undefined) {
        hint = norm.text;
        hintLocales = norm.locales;
      }
    }
    const accent = def.accent === undefined ? "brand" : def.accent;
    if (!THEME_ACCENTS.includes(accent)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid theme accent: ${String(def.accent)}`,
      );
    }
    const cursorSlot = def.cursorSlot === undefined ? 2 : def.cursorSlot;
    if (
      typeof cursorSlot !== "number" ||
      !Number.isInteger(cursorSlot) ||
      cursorSlot < 0 ||
      cursorSlot > 15
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `theme ${def.id} cursorSlot must be an integer 0..15`,
      );
    }
    let palette: ThemePaletteInfo | undefined;
    if (def.palette !== undefined) {
      if (!plainObject(def.palette)) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `theme ${def.id} palette must be an object`,
        );
      }
      const background = def.palette.background;
      const ansi = def.palette.ansi;
      if (
        typeof background !== "string" ||
        !THEME_HEX.test(background) ||
        !Array.isArray(ansi) ||
        ansi.length !== 16 ||
        ansi.some((color) => typeof color !== "string" || !THEME_HEX.test(color))
      ) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `theme ${def.id} palette needs #RRGGBB background and 16 ANSI colors`,
        );
      }
      const backgroundHex = background.toUpperCase();
      const ansiHex = ansi.map((color) => (color as string).toUpperCase());
      if (ansiHex[0] !== backgroundHex) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `theme ${def.id} palette ansi[0] must equal background`,
        );
      }
      palette = { background: backgroundHex, ansi: ansiHex };
    }
    const order =
      typeof def.order === "number" && Number.isFinite(def.order) ? def.order : 0;
    const existing = this.themes.get(def.id);
    let replaced: Registration | undefined;
    if (existing !== undefined) {
      if (options.replace !== true) {
        throw new KernelError(
          "ERR_KERNEL_CONFLICT",
          `theme already registered: ${def.id}`,
        );
      }
      if (!this.isTrusted(owner)) {
        throw new KernelError(
          "ERR_KERNEL_UNTRUSTED_REPLACE",
          `owner ${owner} may not replace theme ${def.id}`,
        );
      }
      existing.registration.theme = existing;
      replaced = existing.registration;
    }
    this.checkOwnerLimit(
      owner,
      "theme",
      KERNEL_LIMITS.themesPerOwner,
      existing?.registration,
    );
    this.checkTotalLimit("theme", KERNEL_LIMITS.totalThemes, existing !== undefined ? 0 : 1);
    const registration = this.newRegistration(owner, "theme", def.id, replaced);
    const entry: ThemeStoredEntry = {
      owner,
      id: def.id,
      label,
      ...(labelLocales === undefined ? {} : { labelLocales }),
      ...(labelSource === undefined ? {} : { labelSource }),
      ...(hint === undefined ? {} : { hint }),
      ...(hintLocales === undefined ? {} : { hintLocales }),
      ...(hintSource === undefined ? {} : { hintSource }),
      accent,
      ...(palette === undefined ? {} : { palette }),
      cursorSlot,
      order,
      seq: ++this.themeSeq,
      registration,
    };
    this.themes.set(def.id, entry);
    this.notifyChange();
    return this.makeDisposer(registration);
  }

  themeInfo(id: string): ThemeInfo | undefined {
    const entry = this.themes.get(id);
    return entry === undefined ? undefined : themeInfoFromEntry(entry);
  }

  /** Registered themes sorted by `order` then registration order. */
  listThemes(): ThemeInfo[] {
    return [...this.themes.values()]
      .sort((a, b) => a.order - b.order || a.seq - b.seq)
      .map(themeInfoFromEntry);
  }

  // ---- Diagnostics ----

  report(
    owner: string,
    level: DiagnosticLevel,
    message: string,
    code?: string,
  ): void {
    this.pushDiagnostic({
      at: Date.now(),
      level,
      owner: cleanText(String(owner), 64),
      ...(code === undefined ? {} : { code: cleanText(code, 64) }),
      message: cleanText(message, MAX_MESSAGE_CHARS),
    });
  }

  diagnostics(owner?: string): Diagnostic[] {
    if (owner === undefined) return [...this.diagnosticsList];
    return this.diagnosticsList.filter((entry) => entry.owner === owner);
  }

  // ---- Composition snapshot (diagnostics / profile tree export) ----

  snapshot(): KernelSnapshot {
    const events: { event: string; owner: string }[] = [];
    for (const [event, list] of this.listeners) {
      for (const entry of list) {
        if (entry.registration.active) events.push({ event, owner: entry.owner });
      }
    }
    events.sort(
      (a, b) => a.event.localeCompare(b.event) || a.owner.localeCompare(b.owner),
    );
    const settings: { owner: string; key: string }[] = [];
    for (const mapKey of this.settings.keys()) {
      const index = mapKey.indexOf("\u0000");
      if (index <= 0) continue;
      settings.push({
        owner: mapKey.slice(0, index),
        key: mapKey.slice(index + 1),
      });
    }
    settings.sort(
      (a, b) => a.owner.localeCompare(b.owner) || a.key.localeCompare(b.key),
    );
    const ui: UiEntry[] = [];
    for (const slot of [...this.slots.keys()].sort()) ui.push(...this.listUi(slot));
    return {
      owners: this.owners(),
      commands: this.listCommands(),
      ui,
      events,
      settings,
      settingDefs: this.listSettingDefs(),
      themes: this.listThemes(),
    };
  }

  // ---- Internals ----

  private notifyChange(): void {
    for (const listener of [...this.changeListeners]) {
      try {
        listener();
      } catch {
        // Registry observers must never break registration or rollback.
      }
    }
  }

  private notifySettingChange(change: SettingChange): void {
    for (const listener of [...this.settingChangeListeners]) {
      try {
        listener({ ...change });
      } catch {
        // Persistence observers must never break a committed setting write.
      }
    }
  }

  private requireOwner(owner: string): void {
    if (typeof owner !== "string" || !OWNER_ID.test(owner)) {
      this.report(owner, "warn", "invalid owner id", "ERR_KERNEL_INVALID");
      throw new KernelError("ERR_KERNEL_INVALID", `invalid owner id: ${String(owner)}`);
    }
    if (!this.knownOwners.has(owner)) {
      this.report(
        owner,
        "warn",
        "registration from an unknown owner",
        "ERR_KERNEL_UNKNOWN_OWNER",
      );
      throw new KernelError(
        "ERR_KERNEL_UNKNOWN_OWNER",
        `owner is not loaded: ${owner}`,
      );
    }
  }

  private requireSettingKey(key: string): void {
    if (typeof key !== "string" || !SETTING_KEY.test(key)) {
      throw new KernelError("ERR_KERNEL_INVALID", `invalid setting key: ${String(key)}`);
    }
  }

  private newRegistration(
    owner: string,
    kind: RegistrationKind,
    key: string,
    replaced?: Registration,
  ): Registration {
    const registration: Registration = {
      owner,
      kind,
      key,
      active: true,
      ...(replaced === undefined ? {} : { replaced }),
    };
    let list = this.ledger.get(owner);
    if (list === undefined) {
      list = [];
      this.ledger.set(owner, list);
    }
    list.push(registration);
    return registration;
  }

  private makeDisposer(registration: Registration): Disposer {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.disposeRegistration(registration);
    };
  }

  private disposeRegistration(registration: Registration): void {
    if (!registration.active) return;
    registration.active = false;
    const owner = registration.owner;
    if (registration.kind === "command") {
      const current = this.commands.get(registration.key);
      if (current?.registration === registration) {
        if (registration.replaced !== undefined && registration.replaced.active) {
          const restored = registration.replaced.command;
          if (restored !== undefined) this.commands.set(registration.key, restored);
        } else {
          this.commands.delete(registration.key);
        }
      }
    } else if (registration.kind === "ui") {
      const index = registration.key.indexOf("\u0000");
      const slot = registration.key.slice(0, index);
      const id = registration.key.slice(index + 1);
      const map = this.slots.get(slot);
      const current = map?.get(id);
      if (map !== undefined && current?.registration === registration) {
        if (registration.replaced !== undefined && registration.replaced.active) {
          const restored = registration.replaced.ui;
          if (restored !== undefined) map.set(id, restored);
        } else {
          map.delete(id);
        }
        if (map.size === 0) this.slots.delete(slot);
      }
    } else if (registration.kind === "listener") {
      for (const [event, list] of [...this.listeners.entries()]) {
        const next = list.filter((entry) => entry.registration !== registration);
        if (next.length === list.length) continue;
        if (next.length === 0) this.listeners.delete(event);
        else this.listeners.set(event, next);
      }
    } else if (registration.kind === "setting") {
      this.settings.delete(`${owner}\u0000${registration.key}`);
    } else if (registration.kind === "setting-contrib") {
      const mapKey = `${owner}\u0000${registration.key}`;
      const current = this.settingDefs.get(mapKey);
      if (current?.registration === registration) {
        if (registration.replaced !== undefined && registration.replaced.active) {
          const restored = registration.replaced.settingDef;
          if (restored !== undefined) this.settingDefs.set(mapKey, restored);
        } else {
          this.settingDefs.delete(mapKey);
        }
      }
    } else if (registration.kind === "theme") {
      const current = this.themes.get(registration.key);
      if (current?.registration === registration) {
        if (registration.replaced !== undefined && registration.replaced.active) {
          const restored = registration.replaced.theme;
          if (restored !== undefined) this.themes.set(registration.key, restored);
        } else {
          this.themes.delete(registration.key);
        }
      }
    }
    const list = this.ledger.get(owner);
    if (list !== undefined) {
      const next = list.filter((entry) => entry !== registration);
      if (next.length === 0) this.ledger.delete(owner);
      else this.ledger.set(owner, next);
    }
    this.notifyChange();
  }

  private clearSettings(owner: string): void {
    const prefix = `${owner}\u0000`;
    for (const key of [...this.settings.keys()]) {
      if (key.startsWith(prefix)) this.settings.delete(key);
    }
    const list = this.ledger.get(owner);
    if (list === undefined) return;
    const remaining: Registration[] = [];
    for (const registration of list) {
      if (registration.kind === "setting") registration.active = false;
      else remaining.push(registration);
    }
    if (remaining.length === 0) this.ledger.delete(owner);
    else this.ledger.set(owner, remaining);
    this.notifyChange();
  }

  private checkOwnerLimit(
    owner: string,
    kind: RegistrationKind,
    limit: number,
    exclude?: Registration,
  ): void {
    let count = 0;
    if (kind === "setting") {
      // Count the settings map so entries preserved by keepSettings still
      // occupy the owner's namespace quota.
      const prefix = `${owner}\u0000`;
      for (const mapKey of this.settings.keys()) {
        if (mapKey.startsWith(prefix)) count += 1;
      }
    } else {
      const list = this.ledger.get(owner) ?? [];
      for (const registration of list) {
        if (
          registration !== exclude &&
          registration.active &&
          registration.kind === kind
        ) {
          count += 1;
        }
      }
    }
    if (count >= limit) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `owner ${owner} exceeded ${kind} limit (${limit})`,
      );
    }
  }

  private checkTotalLimit(
    kind: RegistrationKind,
    limit: number,
    extra: number,
  ): void {
    let count = extra;
    for (const list of this.ledger.values()) {
      for (const registration of list) {
        if (registration.active && registration.kind === kind) count += 1;
      }
    }
    if (count > limit) {
      throw new KernelError(
        "ERR_KERNEL_LIMIT",
        `total ${kind} limit exceeded (${limit})`,
      );
    }
  }

  private pushDiagnostic(entry: Diagnostic): void {
    this.diagnosticsList.push(entry);
    if (this.diagnosticsList.length > KERNEL_LIMITS.diagnostics) {
      this.diagnosticsList.splice(
        0,
        this.diagnosticsList.length - KERNEL_LIMITS.diagnostics,
      );
    }
  }
}
