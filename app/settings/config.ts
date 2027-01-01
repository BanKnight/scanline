/**
 * Scanline's `scanline.toml` settings: a small TOML reader for the supported
 * keys (flat or grouped under `[appearance]` / `[terminal]` / `[ai]` /
 * `[keybar]` / `[keys]` / `[profile.user]` / `[plugin_settings."<owner>"]`),
 * validation and defaults. Unknown keys and tables are ignored so the file can
 * grow without breaking older builds.
 */

import {
  KERNEL_LIMITS,
  isValidOwnerId,
  isValidSettingKey,
} from "../kernel/registry";
import {
  SHORTCUT_ACTION_IDS,
  findResolvedConflict,
  isReservedKeystroke,
  isShortcutActionId,
  validateKeystroke,
  type ShortcutActionId,
} from "./shortcuts";

/** Theme ids are lowercase slugs so extension themes can be persisted. */
export type CrtTheme = string;

/** Core CRT theme ids registered by the first-party `core` owner. */
export const CRT_THEMES: readonly CrtTheme[] = ["phosphor", "amber", "ice"];

/** Persisted theme id shape: 1..32 lowercase letters, digits or hyphens. */
export const THEME_ID = /^[a-z][a-z0-9-]{0,31}$/;

export function isThemeId(value: unknown): value is CrtTheme {
  return typeof value === "string" && THEME_ID.test(value);
}

export type AiProviderKind = "ollama" | "openai" | "anthropic";

export const AI_PROVIDER_KINDS: readonly AiProviderKind[] = [
  "ollama",
  "openai",
  "anthropic",
];

/**
 * Environment variables the app may read for BYOK keys. Must stay in sync
 * with `nsh.json` `capabilities.process.env`; the key itself is never stored
 * in `scanline.toml`.
 */
export const AI_KEY_ENV_NAMES: readonly string[] = [
  "SCANLINE_OLLAMA_API_KEY",
  "SCANLINE_OPENAI_API_KEY",
  "SCANLINE_ANTHROPIC_API_KEY",
  "OLLAMA_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
];

/** Key variables each provider may read; keeps a stale key env from leaking across providers. */
export const AI_KEY_ENV_BY_PROVIDER: Readonly<Record<AiProviderKind, readonly string[]>> = {
  ollama: ["OLLAMA_API_KEY", "SCANLINE_OLLAMA_API_KEY"],
  openai: ["OPENAI_API_KEY", "SCANLINE_OPENAI_API_KEY"],
  anthropic: ["ANTHROPIC_API_KEY", "SCANLINE_ANTHROPIC_API_KEY"],
};

export function apiKeyEnvAllowedForProvider(
  name: string,
  provider: AiProviderKind,
): boolean {
  return AI_KEY_ENV_BY_PROVIDER[provider].includes(name);
}

/**
 * Remote endpoint hosts allowed by `nsh.json` `capabilities.network.hosts`.
 * Loopback hosts are always allowed (local inference); remote hosts are tied
 * to their provider so an OpenAI key cannot be sent to Anthropic's host or
 * vice versa. Custom remote proxies require adding the host to the app
 * manifest capability list as an explicit, auditable boundary change.
 */
export const AI_REMOTE_ENDPOINT_HOST: Readonly<Record<AiProviderKind, string>> = {
  ollama: "",
  openai: "api.openai.com",
  anthropic: "api.anthropic.com",
};

export function isAllowedAiEndpointHost(hostname: string, provider: AiProviderKind): boolean {
  if (isLoopbackHost(hostname)) return true;
  const expected = AI_REMOTE_ENDPOINT_HOST[provider];
  return expected.length > 0 && hostname.toLowerCase() === expected;
}

/**
 * BYOK settings under `[ai]`. `apiKeyEnv` names an environment variable (the
 * key itself is never stored in `scanline.toml`). `provider: null` is the
 * guidance state: AI surfaces explain how to configure a provider instead of
 * reporting an error.
 */
export interface AiConfig {
  provider: AiProviderKind | null;
  endpoint: string | null;
  model: string | null;
  apiKeyEnv: string | null;
  ghostCompletion: boolean;
  explain: boolean;
  timeoutMs: number;
}

/** A palette snippet: a named single-line command template with `{{param}}`. */
export interface SnippetConfig {
  id: string;
  name: string;
  command: string;
  /** Default values by parameter name (`[snippets.<id>] param = "value"`). */
  defaults: Record<string, string>;
}

export const DEFAULT_AI_CONFIG: Readonly<AiConfig> = {
  provider: null,
  endpoint: null,
  model: null,
  apiKeyEnv: null,
  ghostCompletion: true,
  explain: true,
  timeoutMs: 20_000,
};

/** Touch key bar key ids (design spec §7.6; shared with `MobileKeyBar`). */
export type KeybarKeyId =
  | "esc"
  | "ctrl"
  | "tab"
  | "left"
  | "up"
  | "down"
  | "right"
  | "minus"
  | "pipe"
  | "h"
  | "j"
  | "k"
  | "l"
  | "colon"
  | "slash"
  | "home"
  | "end"
  | "pgup"
  | "pgdn";

/** Every key id `[keybar].keys` accepts (the editor's symbol panel too). */
export const KEYBAR_KEY_IDS: readonly KeybarKeyId[] = [
  "esc",
  "ctrl",
  "tab",
  "left",
  "up",
  "down",
  "right",
  "minus",
  "pipe",
  "h",
  "j",
  "k",
  "l",
  "colon",
  "slash",
  "home",
  "end",
  "pgup",
  "pgdn",
];

/** Default key set: modifiers, arrows and the symbols a soft keyboard lacks. */
export const DEFAULT_KEYBAR_KEYS: readonly KeybarKeyId[] = [
  "esc",
  "ctrl",
  "tab",
  "left",
  "up",
  "down",
  "right",
  "minus",
  "pipe",
];

/** vi-mode preset: HJKL navigation letters plus `:` and common symbols. */
export const VI_KEYBAR_KEYS: readonly KeybarKeyId[] = [
  "esc",
  "ctrl",
  "tab",
  "h",
  "j",
  "k",
  "l",
  "colon",
  "minus",
  "pipe",
];

/** Touch key bar presets offered by the key set editor (design spec §7.6). */
export type KeybarPreset = "default" | "vi" | "custom";

export function keybarPresetFor(keys: readonly KeybarKeyId[]): KeybarPreset {
  if (sameKeyOrder(keys, DEFAULT_KEYBAR_KEYS)) return "default";
  if (sameKeyOrder(keys, VI_KEYBAR_KEYS)) return "vi";
  return "custom";
}

function sameKeyOrder(
  left: readonly KeybarKeyId[],
  right: readonly KeybarKeyId[],
): boolean {
  return (
    left.length === right.length && left.every((id, index) => id === right[index])
  );
}

/** Touch key bar preferences (`[keybar]` in `scanline.toml`). */
export interface KeybarConfig {
  visible: boolean;
  keys: KeybarKeyId[];
}

export const DEFAULT_KEYBAR_CONFIG: Readonly<KeybarConfig> = {
  visible: true,
  keys: [...DEFAULT_KEYBAR_KEYS],
};

/** Most extension ids the user profile layer may disable at once. */
export const PROFILE_USER_MAX_DISABLED = KERNEL_LIMITS.maxOwners;

/** User profile layer (`[profile.user]` in `scanline.toml`). */
export interface ProfileUserConfig {
  /** Extension owners the user disabled; startup skips activating them. */
  disabled: string[];
}

export const DEFAULT_PROFILE_USER_CONFIG: Readonly<ProfileUserConfig> = {
  disabled: [],
};

/** Interface color scheme (`[appearance] color_scheme`). */
export type ColorSchemeSetting = "system" | "light" | "dark";

export const COLOR_SCHEME_SETTINGS: readonly ColorSchemeSetting[] = [
  "system",
  "light",
  "dark",
];

/** Terminal cursor shape (`[terminal] cursor_style`). */
export type CursorStyleSetting = "block" | "bar" | "underline";

export const CURSOR_STYLE_SETTINGS: readonly CursorStyleSetting[] = [
  "block",
  "bar",
  "underline",
];

/** The terminal preferences read from `scanline.toml`. `null` means unused. */
export interface AppConfig {
  theme: CrtTheme;
  /** CRT scanline overlay on terminal surfaces (default on per prototype). */
  scanlines: boolean;
  /** Interface light/dark preference; the terminal surface stays dark. */
  colorScheme: ColorSchemeSetting;
  fontFamily: string | null;
  fontSize: number | null;
  lineHeight: number | null;
  scrollback: number | null;
  cursorStyle: CursorStyleSetting;
  /** Copy the selection to the clipboard on mouse release. */
  copyOnSelect: boolean;
  /** Right click pastes the clipboard; long selections still use the left button. */
  rightClickPaste: boolean;
  /** Two-pane SFTP layout (local ⇄ remote); desktop only (design spec §6.1). */
  dualPane: boolean;
  /** Program to launch for new sessions (`null` = platform default shell). */
  shell: string | null;
  keybar: KeybarConfig;
  /** `[profile.user]` layer: extensions the user disabled (persisted). */
  profileUser: ProfileUserConfig;
  ai: AiConfig;
  snippets: SnippetConfig[];
  /** `[keys]` overrides keyed by action id; absent actions use defaults. */
  shortcuts: Record<string, string>;
  /** Persisted contributed setting values: owner → key → string value. */
  pluginSettings: Record<string, Record<string, string>>;
}

export const DEFAULT_CONFIG: Readonly<AppConfig> = {
  theme: "phosphor",
  scanlines: true,
  colorScheme: "system",
  fontFamily: null,
  fontSize: null,
  lineHeight: null,
  scrollback: null,
  cursorStyle: "block",
  copyOnSelect: true,
  rightClickPaste: true,
  dualPane: false,
  shell: null,
  keybar: { visible: DEFAULT_KEYBAR_CONFIG.visible, keys: [...DEFAULT_KEYBAR_KEYS] },
  profileUser: { disabled: [...DEFAULT_PROFILE_USER_CONFIG.disabled] },
  ai: { ...DEFAULT_AI_CONFIG },
  snippets: [],
  shortcuts: {},
  pluginSettings: {},
};

export interface ConfigOverrides {
  theme?: CrtTheme;
  scanlines?: boolean;
  colorScheme?: ColorSchemeSetting;
  fontFamily?: string | null;
  fontSize?: number | null;
  lineHeight?: number | null;
  scrollback?: number | null;
  cursorStyle?: CursorStyleSetting;
  copyOnSelect?: boolean;
  rightClickPaste?: boolean;
  dualPane?: boolean;
  shell?: string | null;
  keybar?: Partial<KeybarConfig>;
  profileUser?: ProfileUserConfig;
  ai?: Partial<AiConfig>;
  snippets?: SnippetConfig[];
  shortcuts?: Record<string, string>;
  pluginSettings?: Record<string, Record<string, string>>;
}

/**
 * Copies persisted plugin setting values, dropping entries whose owner or
 * key fails the kernel's identifier rules (never used as trusted input).
 */
export function clonePluginSettings(
  source:
    | Readonly<Record<string, Readonly<Record<string, string>>>>
    | undefined,
): Record<string, Record<string, string>> {
  const result: Record<string, Record<string, string>> = {};
  if (source === undefined || source === null || typeof source !== "object") {
    return result;
  }
  for (const owner of Object.keys(source)) {
    if (!isValidOwnerId(owner)) continue;
    const settings = source[owner];
    if (
      settings === null ||
      typeof settings !== "object" ||
      Array.isArray(settings)
    ) {
      continue;
    }
    const copy: Record<string, string> = {};
    for (const key of Object.keys(settings)) {
      if (!isValidSettingKey(key)) continue;
      const value = settings[key];
      if (typeof value === "string") copy[key] = value;
    }
    if (Object.keys(copy).length > 0) result[owner] = copy;
  }
  return result;
}

export interface ConfigError {
  /** 1-based line in `scanline.toml`; 0 for a file-level failure. */
  line: number;
  /** The offending key, when there is one. */
  key?: string;
  message: string;
}

export interface ConfigParseResult {
  overrides: ConfigOverrides;
  errors: ConfigError[];
}

type Scalar =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number; integer: boolean }
  | { kind: "bool"; value: boolean };

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const SIZE_MIN = 6;
const SIZE_MAX = 72;
const LINE_HEIGHT_MIN = 8;
const LINE_HEIGHT_MAX = 96;
const SCROLLBACK_MAX = 100_000;
const FONT_FAMILY_MAX = 128;
const SHELL_MAX = 256;
const ENDPOINT_MAX = 512;
const MODEL_MAX = 128;
const AI_KEY_ENV_MAX = 64;
const AI_TIMEOUT_MIN = 1_000;
const AI_TIMEOUT_MAX = 120_000;
const SNIPPET_MAX_COUNT = 50;
const SNIPPET_ID_MAX = 64;
const SNIPPET_NAME_MAX = 128;
const SNIPPET_COMMAND_MAX = 512;
const SNIPPET_DEFAULT_MAX = 200;
export const KEYBAR_MAX_KEYS = 12;
const SNIPPET_PARAMS_MAX = 20;
const SNIPPET_PARAM_NAME_MAX = 32;
const CONFIG_MAX_LINES = 2000;
const PLUGIN_SETTINGS_HEADER_QUOTED = /^\[plugin_settings\."([A-Za-z0-9][A-Za-z0-9._-]{0,63})"\]$/;
const PLUGIN_SETTINGS_HEADER_BARE = /^\[plugin_settings\.([A-Za-z0-9][A-Za-z0-9_-]{0,63})\]$/;
const PLUGIN_SETTING_BARE_KEY = /^[A-Za-z0-9_-]+$/;
const CONFIG_MAX_LINE_LENGTH = 4096;
const CONFIG_MAX_ERRORS = 50;
const MESSAGE_VALUE_LIMIT = 64;

// C0/C1 controls, bidi overrides/isolates, zero-width marks, separators and
// BOM: never useful in UI text or a font family, and dangerous in logs.
const UNSAFE_TEXT =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;

const FLAT_KEYS: Record<string, ConfigKey> = {
  theme: "theme",
  scanlines: "scanlines",
  font_family: "fontFamily",
  font_size: "fontSize",
  line_height: "lineHeight",
  scrollback: "scrollback",
};

const AI_SECTION_KEYS: Record<string, keyof AiConfig> = {
  provider: "provider",
  endpoint: "endpoint",
  model: "model",
  api_key_env: "apiKeyEnv",
  ghost_completion: "ghostCompletion",
  explain: "explain",
  timeout_ms: "timeoutMs",
};

type ConfigKey = keyof Pick<
  AppConfig,
  | "theme"
  | "scanlines"
  | "colorScheme"
  | "fontFamily"
  | "fontSize"
  | "lineHeight"
  | "scrollback"
  | "cursorStyle"
  | "copyOnSelect"
  | "rightClickPaste"
  | "dualPane"
  | "shell"
>;

function keyFor(section: string, key: string): ConfigKey | null {
  if (section === "") return FLAT_KEYS[key] ?? null;
  if (section === "appearance") {
    if (key === "theme") return "theme";
    if (key === "scanlines") return "scanlines";
    if (key === "color_scheme") return "colorScheme";
    return null;
  }
  if (section === "terminal") {
    if (key === "font_family") return "fontFamily";
    if (key === "font_size") return "fontSize";
    if (key === "line_height") return "lineHeight";
    if (key === "scrollback") return "scrollback";
    if (key === "cursor_style") return "cursorStyle";
    if (key === "copy_on_select") return "copyOnSelect";
    if (key === "right_click_paste") return "rightClickPaste";
    if (key === "dual_pane") return "dualPane";
    if (key === "shell") return "shell";
  }
  return null;
}

/** Validates an AI endpoint URL: http(s), no embedded credentials/query/hash. */
function validateEndpoint(raw: string): Parsed<string> {
  const value = raw.trim();
  if (value.length === 0 || value.length > ENDPOINT_MAX || hasUnsafeChars(value)) {
    return { ok: false, error: `endpoint must be 1..${ENDPOINT_MAX} printable characters` };
  }
  // Whitespace inside a URL can smuggle a different request target past logs.
  if (/\s/.test(value)) return { ok: false, error: "endpoint must not contain spaces" };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "endpoint must be a valid URL" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "endpoint must use http or https" };
  }
  if (url.username !== "" || url.password !== "") {
    return { ok: false, error: "endpoint must not include credentials" };
  }
  if (url.search !== "" || url.hash !== "") {
    return { ok: false, error: "endpoint must not include a query or fragment" };
  }
  if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    return {
      ok: false,
      error: "plain http endpoints are only allowed for localhost; use https",
    };
  }
  const allowedHosts = Object.values(AI_REMOTE_ENDPOINT_HOST).filter(
    (host) => host.length > 0,
  );
  if (
    !isLoopbackHost(url.hostname) &&
    !allowedHosts.includes(url.hostname.toLowerCase())
  ) {
    return {
      ok: false,
      error: `endpoint host is not allowed (use ${allowedHosts.join(", ")}, or a loopback host)`,
    };
  }
  return { ok: true, value };
}

/** Loopback hosts allowed to use plain http (local Ollama and alternates). */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

export type ShellValidation =
  | { ok: true; value: string }
  | { ok: false; error: string };

/**
 * Validates `[terminal] shell`: a bare program name (`bash`, `pwsh.exe`) or
 * an absolute path (POSIX `/bin/zsh`, Windows `C:\...\pwsh.exe`). No
 * whitespace, control characters, quotes or `..` segments; the value is
 * passed as argv[0] to the PTY spawn, never through a shell.
 */
export function validateShellSetting(raw: string): ShellValidation {
  if (typeof raw !== "string") return { ok: false, error: "expected a shell program string" };
  const value = raw.trim();
  if (value.length === 0 || value.length > SHELL_MAX || hasUnsafeChars(value)) {
    return {
      ok: false,
      error: `shell must be 1..${SHELL_MAX} printable characters`,
    };
  }
  if (/\s/.test(value) || /["'`$]/.test(value)) {
    return { ok: false, error: "shell must not contain whitespace or quotes" };
  }
  const posixAbsolute = value.startsWith("/");
  const windowsAbsolute = /^[A-Za-z]:[\\/]/.test(value);
  if (posixAbsolute || windowsAbsolute) {
    const segments = value.split(/[\\/]+/);
    if (segments.includes("..")) {
      return { ok: false, error: "shell path must not contain .." };
    }
    if (value.endsWith("/") || value.endsWith("\\")) {
      return { ok: false, error: "shell path must name a program" };
    }
    return { ok: true, value };
  }
  if (value.includes("/") || value.includes("\\")) {
    return { ok: false, error: "shell path must be absolute" };
  }
  if (!/^[A-Za-z0-9._-]+$/.test(value)) {
    return { ok: false, error: "shell name may contain letters, digits, dot, dash and underscore" };
  }
  return { ok: true, value };
}

/**
 * Checks the `[ai]` table's cross-field rules before it is written, with the
 * same messages the parser reports. Returns the first error or `null`.
 */
export function validateAiConfig(ai: AiConfig): string | null {
  if (ai.provider === null) {
    if (ai.endpoint !== null || ai.model !== null || ai.apiKeyEnv !== null) {
      return "provider is required when endpoint, model, or api_key_env is set";
    }
    if (
      !Number.isInteger(ai.timeoutMs) ||
      ai.timeoutMs < AI_TIMEOUT_MIN ||
      ai.timeoutMs > AI_TIMEOUT_MAX
    ) {
      return `timeout_ms must be ${AI_TIMEOUT_MIN}..${AI_TIMEOUT_MAX}`;
    }
    return null;
  }
  if (!AI_PROVIDER_KINDS.includes(ai.provider)) {
    return `unknown provider (expected ${AI_PROVIDER_KINDS.join(", ")})`;
  }
  if (ai.model === null) return "model is required when provider is set";
  const model = ai.model.trim();
  if (model.length === 0 || model.length > MODEL_MAX || hasUnsafeChars(model)) {
    return `model must be 1..${MODEL_MAX} printable characters`;
  }
  if (ai.provider === "anthropic" && ai.apiKeyEnv === null) {
    return "api_key_env is required for the anthropic provider";
  }
  if (ai.endpoint !== null) {
    const endpoint = validateEndpoint(ai.endpoint);
    if (!endpoint.ok) return endpoint.error;
    const host = new URL(endpoint.value).hostname;
    if (!isAllowedAiEndpointHost(host, ai.provider)) {
      return `endpoint host is not allowed for provider ${ai.provider}`;
    }
  }
  if (ai.apiKeyEnv !== null) {
    if (!AI_KEY_ENV_NAMES.includes(ai.apiKeyEnv)) {
      return `api_key_env must be one of ${AI_KEY_ENV_NAMES.join(", ")}`;
    }
    if (!apiKeyEnvAllowedForProvider(ai.apiKeyEnv, ai.provider)) {
      return `api_key_env ${ai.apiKeyEnv} is not valid for provider ${ai.provider}`;
    }
  }
  if (
    !Number.isInteger(ai.timeoutMs) ||
    ai.timeoutMs < AI_TIMEOUT_MIN ||
    ai.timeoutMs > AI_TIMEOUT_MAX
  ) {
    return `timeout_ms must be ${AI_TIMEOUT_MIN}..${AI_TIMEOUT_MAX}`;
  }
  return null;
}

/** Removes a `#` comment outside quoted strings. */
function stripComment(line: string): string {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote === '"') {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
      }
    } else if (quote === "'") {
      if (ch === "'") quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseBasicString(raw: string): Parsed<string> {
  let out = "";
  let i = 1;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '"') {
      if (i !== raw.length - 1) {
        return { ok: false, error: "unexpected characters after string" };
      }
      return { ok: true, value: out };
    }
    if (ch !== "\\") {
      out += ch;
      i += 1;
      continue;
    }
    i += 1;
    if (i >= raw.length) return { ok: false, error: "unterminated escape" };
    const esc = raw[i];
    if (esc === '"') out += '"';
    else if (esc === "\\") out += "\\";
    else if (esc === "n") out += "\n";
    else if (esc === "t") out += "\t";
    else if (esc === "r") out += "\r";
    else if (esc === "b") out += "\b";
    else if (esc === "f") out += "\f";
    else if (esc === "u" || esc === "U") {
      const digits = esc === "u" ? 4 : 8;
      const hex = raw.slice(i + 1, i + 1 + digits);
      if (hex.length !== digits || !/^[0-9a-fA-F]+$/.test(hex)) {
        return { ok: false, error: "invalid Unicode escape" };
      }
      const code = Number.parseInt(hex, 16);
      if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        return { ok: false, error: "invalid Unicode code point" };
      }
      out += String.fromCodePoint(code);
      i += digits;
    } else {
      return { ok: false, error: `unknown escape \\${displayValue(esc)}` };
    }
    i += 1;
  }
  return { ok: false, error: "unterminated string" };
}

function parseLiteralString(raw: string): Parsed<string> {
  const end = raw.indexOf("'", 1);
  if (end < 0) return { ok: false, error: "unterminated string" };
  if (end !== raw.length - 1) {
    return { ok: false, error: "unexpected characters after string" };
  }
  return { ok: true, value: raw.slice(1, end) };
}

function parseScalar(raw: string): Parsed<Scalar> {
  const text = raw.trim();
  if (text.length === 0) return { ok: false, error: "missing value" };
  if (text.startsWith('"')) {
    const parsed = parseBasicString(text);
    return parsed.ok ? { ok: true, value: { kind: "string", value: parsed.value } } : parsed;
  }
  if (text.startsWith("'")) {
    const parsed = parseLiteralString(text);
    return parsed.ok ? { ok: true, value: { kind: "string", value: parsed.value } } : parsed;
  }
  if (text === "true" || text === "false") {
    return { ok: true, value: { kind: "bool", value: text === "true" } };
  }
  if (/^[+-]?\d(?:_?\d)*$/.test(text)) {
    const value = Number(text.replaceAll("_", ""));
    if (!Number.isSafeInteger(value)) return { ok: false, error: "integer out of range" };
    return { ok: true, value: { kind: "number", value, integer: true } };
  }
  if (/^[+-]?\d(?:_?\d)*\.\d(?:_?\d)*(?:[eE][+-]?\d(?:_?\d)*)?$/.test(text)) {
    const value = Number(text.replaceAll("_", ""));
    if (!Number.isFinite(value)) return { ok: false, error: "number out of range" };
    return { ok: true, value: { kind: "number", value, integer: false } };
  }
  return { ok: false, error: "unsupported value (expected a string or number)" };
}

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function hasUnsafeChars(value: string): boolean {
  return UNSAFE_TEXT.test(value) || hasLoneSurrogate(value);
}

/** Replaces unsafe characters in a trusted-shape message with `?`. */
function sanitizeText(value: string): string {
  let out = "";
  for (const ch of value) out += UNSAFE_TEXT.test(ch) ? "?" : ch;
  return out;
}

/** A bounded, printable rendering of an untrusted value for an error message. */
function displayValue(value: string): string {
  let out = "";
  let count = 0;
  for (const ch of Array.from(value)) {
    if (count >= MESSAGE_VALUE_LIMIT) return `${out}…`;
    out += UNSAFE_TEXT.test(ch) ? "?" : ch;
    count += 1;
  }
  return out;
}

const SNIPPET_PARAM_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const RESERVED_PARAM_NAMES = new Set(["__proto__", "prototype", "constructor"]);

function ownValue(
  record: Readonly<Record<string, string>>,
  key: string,
): string | undefined {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}

/** Validates snippet template syntax and returns unique parameter names. */
export function parseSnippetParams(command: string): Parsed<string[]> {
  const names: string[] = [];
  const seen = new Set<string>();
  let error: string | null = null;
  const remainder = command.replace(SNIPPET_PARAM_RE, (_match, name: string) => {
    if (name.length > SNIPPET_PARAM_NAME_MAX) {
      error = `parameter name must be at most ${SNIPPET_PARAM_NAME_MAX} characters`;
      return "";
    }
    if (RESERVED_PARAM_NAMES.has(name)) {
      error = `reserved parameter name ${name}`;
      return "";
    }
    if (!seen.has(name)) {
      if (names.length >= SNIPPET_PARAMS_MAX) {
        error = `too many parameters (max ${SNIPPET_PARAMS_MAX})`;
        return "";
      }
      seen.add(name);
      names.push(name);
    }
    return "";
  });
  if (error !== null) return { ok: false, error };
  if (remainder.includes("{{") || remainder.includes("}}")) {
    return { ok: false, error: "malformed {{parameter}} placeholder" };
  }
  return { ok: true, value: names };
}

/** Expands `{{param}}` using defaults; unresolved params stay visible. */
export function renderSnippet(
  snippet: SnippetConfig,
  values: Readonly<Record<string, string>> = {},
): string {
  return snippet.command.replace(SNIPPET_PARAM_RE, (_match, name: string) =>
    ownValue(values, name) ?? ownValue(snippet.defaults, name) ?? `{{${name}}}`,
  );
}

interface SnippetDraft {
  id: string;
  line: number;
  name?: string;
  nameLine: number;
  command?: string;
  commandLine: number;
  invalidCommand?: boolean;
  defaults: Record<string, string>;
  defaultLines: Record<string, number>;
}

function isSnippetId(value: string): boolean {
  return (
    /^[A-Za-z0-9_-]{1,64}$/.test(value) &&
    value.length <= SNIPPET_ID_MAX &&
    !RESERVED_PARAM_NAMES.has(value)
  );
}

/**
 * Parses `scanline.toml`. Errors do not stop the scan so a file can report
 * every bad line at once; callers must discard the result when
 * `errors.length > 0` and keep the last valid configuration.
 */
export function parseConfigToml(
  text: string,
  options: { appleKeys?: boolean } = {},
): ConfigParseResult {
  const appleKeys = options.appleKeys === true;
  const overrides: ConfigOverrides = {};
  const errors: ConfigError[] = [];
  let truncated = false;
  const pushError = (error: ConfigError): void => {
    const safe = { ...error, message: sanitizeText(error.message) };
    if (errors.length < CONFIG_MAX_ERRORS) {
      errors.push(safe);
    } else if (!truncated) {
      truncated = true;
      errors.push({
        line: error.line,
        message: `more errors truncated (first ${CONFIG_MAX_ERRORS} shown)`,
      });
    }
  };
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  // A trailing newline terminates the last line; it does not add one.
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  if (lines.length > CONFIG_MAX_LINES) {
    return {
      overrides: {},
      errors: [
        {
          line: CONFIG_MAX_LINES + 1,
          message: `too many lines (max ${CONFIG_MAX_LINES})`,
        },
      ],
    };
  }
  let section = "";
  let activeSnippet: SnippetDraft | null = null;
  let snippetSectionRejected = false;
  let activeDefaultsOnly = false;
  const snippetMap = new Map<string, SnippetDraft>();
  const keybar: Partial<KeybarConfig> = {};
  let keybarTouched = false;
  const profileUser: Partial<ProfileUserConfig> = {};
  let profileUserTouched = false;
  const ai: Partial<AiConfig> = {};
  const aiLines: Partial<Record<keyof AiConfig, number>> = {};
  let aiTouched = false;
  const shortcuts: Record<string, string> = {};
  const shortcutLines: Partial<Record<ShortcutActionId, number>> = {};
  let shortcutsTouched = false;
  const pluginSettings: Record<string, Record<string, string>> = {};
  let pluginOwner: string | null = null;
  let pluginOwnerRejected = false;
  let pluginSettingsTouched = false;
  let pluginSettingsTotal = 0;

  const errorAt = (lineNo: number, key: string, message: string): void => {
    pushError({ line: lineNo, key, message });
  };

  const parseSnippetKey = (
    draft: SnippetDraft,
    key: string,
    rawValue: string,
    lineNo: number,
    section: string,
    defaultsOnly: boolean,
  ): void => {
    const qualified = `${section}.${key}`;
    if (!defaultsOnly && key === "name") {
      const scalar = parseScalar(rawValue);
      if (!scalar.ok) {
        errorAt(lineNo, qualified, scalar.error);
        return;
      }
      if (scalar.value.kind !== "string") {
        errorAt(lineNo, qualified, "expected a snippet name string");
        return;
      }
      const name = scalar.value.value.trim();
      if (name.length === 0 || name.length > SNIPPET_NAME_MAX || hasUnsafeChars(name)) {
        errorAt(
          lineNo,
          qualified,
          `snippet name must be 1..${SNIPPET_NAME_MAX} printable characters`,
        );
        return;
      }
      draft.name = name;
      draft.nameLine = lineNo;
      return;
    }
    if (!defaultsOnly && key === "command") {
      const scalar = parseScalar(rawValue);
      if (!scalar.ok) {
        errorAt(lineNo, qualified, scalar.error);
        return;
      }
      if (scalar.value.kind !== "string") {
        errorAt(lineNo, qualified, "expected a snippet command string");
        return;
      }
      const command = scalar.value.value.trim();
      if (
        command.length === 0 ||
        command.length > SNIPPET_COMMAND_MAX ||
        hasUnsafeChars(command)
      ) {
        errorAt(
          lineNo,
          qualified,
          `snippet command must be 1..${SNIPPET_COMMAND_MAX} printable single-line characters`,
        );
        return;
      }
      const params = parseSnippetParams(command);
      if (!params.ok) {
        draft.invalidCommand = true;
        errorAt(lineNo, qualified, `invalid snippet command: ${params.error}`);
        return;
      }
      draft.command = command;
      draft.commandLine = lineNo;
      return;
    }
    // Any other identifier key is a parameter default for the template.
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      return;
    }
    if (RESERVED_PARAM_NAMES.has(key)) {
      errorAt(lineNo, qualified, `reserved parameter name ${key}`);
      return;
    }
    if (key.length > SNIPPET_PARAM_NAME_MAX) {
      return;
    }
    if (draft.defaults[key] === undefined && Object.keys(draft.defaults).length >= SNIPPET_PARAMS_MAX) {
      errorAt(lineNo, qualified, `too many parameter defaults (max ${SNIPPET_PARAMS_MAX})`);
      return;
    }
    const scalar = parseScalar(rawValue);
    if (!scalar.ok) {
      errorAt(lineNo, qualified, scalar.error);
      return;
    }
    if (scalar.value.kind !== "string") {
      errorAt(lineNo, qualified, "expected a parameter default string");
      return;
    }
    const value = scalar.value.value;
    if (value.length > SNIPPET_DEFAULT_MAX || hasUnsafeChars(value)) {
      errorAt(
        lineNo,
        qualified,
        `parameter default must be at most ${SNIPPET_DEFAULT_MAX} printable characters`,
      );
      return;
    }
    draft.defaults[key] = value;
    draft.defaultLines[key] = lineNo;
  };

  const parseQuotedArrayParts = (
    rawValue: string,
    expectedLabel: string,
    invalidLabel: string,
  ): { ok: true; parts: string[] } | { ok: false; message: string } => {
    const raw = rawValue.trim();
    if (!raw.startsWith("[") || !raw.endsWith("]")) {
      return { ok: false, message: `expected an array of ${expectedLabel}` };
    }
    const inner = raw.slice(1, -1).trim();
    const parts: string[] = [];
    if (inner.length > 0) {
      let current = "";
      let quote: '"' | "'" | null = null;
      let escaped = false;
      let closed = false;
      for (const ch of inner) {
        if (quote === '"') {
          current += ch;
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') quote = null;
          continue;
        }
        if (quote === "'") {
          current += ch;
          if (ch === "'") quote = null;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          current += ch;
          continue;
        }
        if (ch === ",") {
          parts.push(current.trim());
          current = "";
          continue;
        }
        if (ch === "]") {
          closed = true;
          break;
        }
        if (ch === "[") {
          return { ok: false, message: "nested arrays are not supported" };
        }
        current += ch;
      }
      if (closed || quote !== null) {
        return { ok: false, message: `invalid ${invalidLabel}` };
      }
      if (current.trim().length > 0) parts.push(current.trim());
      else if (parts.length > 0) {
        return { ok: false, message: "trailing comma is not supported" };
      }
    }
    return { ok: true, parts };
  };

  const parseKeybarKey = (key: string, rawValue: string, lineNo: number): void => {
    const qualified = `keybar.${key}`;
    if (key === "visible") {
      const scalar = parseScalar(rawValue);
      if (!scalar.ok) {
        errorAt(lineNo, qualified, scalar.error);
        return;
      }
      if (scalar.value.kind !== "bool") {
        errorAt(lineNo, qualified, "expected true or false");
        return;
      }
      keybar.visible = scalar.value.value;
      keybarTouched = true;
      return;
    }
    if (key === "keys") {
      const parsed = parseQuotedArrayParts(rawValue, "key names", "key array");
      if (!parsed.ok) {
        errorAt(lineNo, qualified, parsed.message);
        return;
      }
      const parts = parsed.parts;
      if (parts.length === 0) {
        errorAt(lineNo, qualified, "at least one key is required");
        return;
      }
      if (parts.length > KEYBAR_MAX_KEYS) {
        errorAt(lineNo, qualified, `too many keys (max ${KEYBAR_MAX_KEYS})`);
        return;
      }
      const keys: KeybarKeyId[] = [];
      for (const part of parts) {
        const scalar = parseScalar(part);
        if (!scalar.ok || scalar.value.kind !== "string") {
          errorAt(lineNo, qualified, "expected a key name string");
          return;
        }
        const id = scalar.value.value;
        if (!KEYBAR_KEY_IDS.includes(id as KeybarKeyId)) {
          errorAt(
            lineNo,
            qualified,
            `unknown key ${JSON.stringify(displayValue(id))} (expected ${KEYBAR_KEY_IDS.join(", ")})`,
          );
          return;
        }
        if (keys.includes(id as KeybarKeyId)) {
          errorAt(lineNo, qualified, `duplicate key ${id}`);
          return;
        }
        keys.push(id as KeybarKeyId);
      }
      keybar.keys = keys;
      keybarTouched = true;
      return;
    }
    // Unknown [keybar] keys are reserved for later settings.
  };

  const parseProfileUserKey = (
    key: string,
    rawValue: string,
    lineNo: number,
  ): void => {
    if (key !== "disabled") return; // Unknown keys are reserved.
    const qualified = "profile.user.disabled";
    const parsed = parseQuotedArrayParts(
      rawValue,
      "extension ids",
      "id array",
    );
    if (!parsed.ok) {
      errorAt(lineNo, qualified, parsed.message);
      return;
    }
    const parts = parsed.parts;
    if (parts.length > PROFILE_USER_MAX_DISABLED) {
      errorAt(
        lineNo,
        qualified,
        `too many disabled extensions (max ${PROFILE_USER_MAX_DISABLED})`,
      );
      return;
    }
    const ids: string[] = [];
    for (const part of parts) {
      const scalar = parseScalar(part);
      if (!scalar.ok || scalar.value.kind !== "string") {
        errorAt(lineNo, qualified, "expected an extension id string");
        return;
      }
      const id = scalar.value.value;
      if (!isValidOwnerId(id)) {
        errorAt(
          lineNo,
          qualified,
          `invalid extension id ${JSON.stringify(displayValue(id))}`,
        );
        return;
      }
      if (ids.includes(id)) {
        errorAt(lineNo, qualified, `duplicate extension id ${id}`);
        return;
      }
      ids.push(id);
    }
    profileUser.disabled = ids;
    profileUserTouched = true;
  };

  const parseAiKey = (key: string, rawValue: string, lineNo: number): void => {
    const field = AI_SECTION_KEYS[key];
    if (field === undefined) return;
    const qualified = `ai.${key}`;
    const scalar = parseScalar(rawValue);
    if (!scalar.ok) {
      errorAt(lineNo, qualified, scalar.error);
      return;
    }
    const value = scalar.value;
    if (field === "provider") {
      if (value.kind !== "string") {
        errorAt(lineNo, qualified, "expected a provider name");
        return;
      }
      if (!AI_PROVIDER_KINDS.includes(value.value as AiProviderKind)) {
        errorAt(
          lineNo,
          qualified,
          `unknown provider ${JSON.stringify(displayValue(value.value))} (expected ${AI_PROVIDER_KINDS.join(", ")})`,
        );
        return;
      }
      ai.provider = value.value as AiProviderKind;
      aiLines.provider = lineNo;
      aiTouched = true;
      return;
    }
    if (field === "endpoint") {
      if (value.kind !== "string") {
        errorAt(lineNo, qualified, "expected an endpoint URL string");
        return;
      }
      const endpoint = validateEndpoint(value.value);
      if (!endpoint.ok) {
        errorAt(lineNo, qualified, endpoint.error);
        return;
      }
      ai.endpoint = endpoint.value;
      aiLines.endpoint = lineNo;
      aiTouched = true;
      return;
    }
    if (field === "model") {
      if (value.kind !== "string") {
        errorAt(lineNo, qualified, "expected a model name string");
        return;
      }
      const model = value.value.trim();
      if (model.length === 0 || model.length > MODEL_MAX || hasUnsafeChars(model)) {
        errorAt(lineNo, qualified, `model must be 1..${MODEL_MAX} printable characters`);
        return;
      }
      ai.model = model;
      aiLines.model = lineNo;
      aiTouched = true;
      return;
    }
    if (field === "apiKeyEnv") {
      if (value.kind !== "string") {
        errorAt(lineNo, qualified, "expected an environment variable name");
        return;
      }
      const name = value.value.trim();
      if (!/^[A-Z][A-Z0-9_]*$/.test(name) || name.length > AI_KEY_ENV_MAX) {
        errorAt(
          lineNo,
          qualified,
          "api_key_env must be an upper-case environment variable name (max 64 characters)",
        );
        return;
      }
      if (!AI_KEY_ENV_NAMES.includes(name)) {
        errorAt(
          lineNo,
          qualified,
          `api_key_env must be one of ${AI_KEY_ENV_NAMES.join(", ")}`,
        );
        return;
      }
      ai.apiKeyEnv = name;
      aiLines.apiKeyEnv = lineNo;
      aiTouched = true;
      return;
    }
    if (field === "ghostCompletion" || field === "explain") {
      if (value.kind !== "bool") {
        errorAt(lineNo, qualified, "expected true or false");
        return;
      }
      ai[field] = value.value;
      aiLines[field] = lineNo;
      aiTouched = true;
      return;
    }
    // timeoutMs
    if (value.kind !== "number" || !value.integer) {
      errorAt(lineNo, qualified, "expected an integer timeout in milliseconds");
      return;
    }
    if (value.value < AI_TIMEOUT_MIN || value.value > AI_TIMEOUT_MAX) {
      errorAt(
        lineNo,
        qualified,
        `timeout_ms must be ${AI_TIMEOUT_MIN}..${AI_TIMEOUT_MAX}`,
      );
      return;
    }
    ai.timeoutMs = value.value;
    aiLines.timeoutMs = lineNo;
    aiTouched = true;
  };

  const parseShortcutKey = (key: string, rawValue: string, lineNo: number): void => {
    if (!isShortcutActionId(key)) return; // Unknown action ids are reserved.
    const qualified = `keys.${key}`;
    const scalar = parseScalar(rawValue);
    if (!scalar.ok) {
      errorAt(lineNo, qualified, scalar.error);
      return;
    }
    if (scalar.value.kind !== "string") {
      errorAt(lineNo, qualified, "expected a shortcut string");
      return;
    }
    const result = validateKeystroke(scalar.value.value);
    if (!result.ok) {
      errorAt(lineNo, qualified, result.error);
      return;
    }
    const reserved = isReservedKeystroke(result.value, appleKeys);
    if (reserved !== null) {
      errorAt(lineNo, qualified, `shortcut is reserved by the system (${reserved})`);
      return;
    }
    shortcuts[key] = result.value;
    shortcutLines[key] = lineNo;
    shortcutsTouched = true;
  };

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    if (rawLine.length > CONFIG_MAX_LINE_LENGTH) {
      pushError({
        line: lineNo,
        message: `line is too long (max ${CONFIG_MAX_LINE_LENGTH} characters)`,
      });
      return;
    }
    const line = stripComment(rawLine).trim();
    if (line.length === 0) return;

    if (line.startsWith("[")) {
      if (line.startsWith("[[")) {
        pushError({ line: lineNo, message: "array tables are not supported" });
        return;
      }
      if (/^\[plugin_settings(?:\.|\])/.test(line)) {
        section = "";
        activeSnippet = null;
        snippetSectionRejected = false;
        activeDefaultsOnly = false;
        pluginOwner = null;
        pluginOwnerRejected = false;
        const quoted = PLUGIN_SETTINGS_HEADER_QUOTED.exec(line);
        const bare = quoted === null ? PLUGIN_SETTINGS_HEADER_BARE.exec(line) : null;
        const owner = quoted !== null ? quoted[1]! : bare !== null ? bare[1]! : null;
        if (owner === null) {
          pushError({
            line: lineNo,
            message: 'invalid plugin settings table (expected [plugin_settings."owner"])',
          });
          pluginOwnerRejected = true;
          return;
        }
        pluginOwner = owner;
        return;
      }
      pluginOwner = null;
      pluginOwnerRejected = false;
      const match = /^\[([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\]$/.exec(line);
      if (!match) {
        pushError({ line: lineNo, message: "invalid table header" });
        return;
      }
      section = match[1];
      activeSnippet = null;
      snippetSectionRejected = false;
      activeDefaultsOnly = false;
      if (section.startsWith("snippets.")) {
        const rest = section.slice("snippets.".length);
        const dot = rest.indexOf(".");
        const id = dot >= 0 ? rest.slice(0, dot) : rest;
        if (dot >= 0 && rest.slice(dot + 1) !== "defaults") {
          pushError({
            line: lineNo,
            message: "unknown snippet section (expected snippets.<id> or snippets.<id>.defaults)",
          });
          snippetSectionRejected = true;
          return;
        }
        if (!isSnippetId(id)) {
          pushError({ line: lineNo, message: "invalid snippet id" });
          snippetSectionRejected = true;
          return;
        }
        let draft = snippetMap.get(id);
        if (draft === undefined) {
          if (snippetMap.size >= SNIPPET_MAX_COUNT) {
            pushError({
              line: lineNo,
              message: `too many snippets (max ${SNIPPET_MAX_COUNT})`,
            });
            snippetSectionRejected = true;
            return;
          }
          draft = {
            id,
            line: lineNo,
            nameLine: lineNo,
            commandLine: lineNo,
            defaults: Object.create(null) as Record<string, string>,
            defaultLines: Object.create(null) as Record<string, number>,
          };
          snippetMap.set(id, draft);
        }
        activeSnippet = draft;
        activeDefaultsOnly = dot >= 0;
      }
      return;
    }

    const equals = line.indexOf("=");
    if (equals < 0) {
      pushError({ line: lineNo, message: "expected `key = value`" });
      return;
    }
    const rawKey = line.slice(0, equals).trim();
    if (pluginOwnerRejected) return;
    if (pluginOwner !== null) {
      const keyMatch = /^(?:"([A-Za-z0-9][A-Za-z0-9._-]{0,63})"|([A-Za-z0-9_-]+))$/.exec(
        rawKey,
      );
      if (keyMatch === null) {
        pushError({ line: lineNo, message: "invalid plugin setting key" });
        return;
      }
      const settingKey = keyMatch[1] ?? keyMatch[2]!;
      if (!isValidSettingKey(settingKey)) {
        pushError({ line: lineNo, message: "invalid plugin setting key" });
        return;
      }
      const owner = pluginOwner;
      const qualified = `plugin_settings.${owner}.${settingKey}`;
      const scalar = parseScalar(line.slice(equals + 1));
      if (!scalar.ok) {
        errorAt(lineNo, qualified, scalar.error);
        return;
      }
      let value: string;
      if (scalar.value.kind === "string") value = scalar.value.value;
      else if (scalar.value.kind === "bool") {
        value = scalar.value.value ? "true" : "false";
      } else {
        errorAt(lineNo, qualified, "expected a string or boolean");
        return;
      }
      if (value.length > KERNEL_LIMITS.settingValueChars) {
        errorAt(
          lineNo,
          qualified,
          `plugin setting value exceeds ${KERNEL_LIMITS.settingValueChars} characters`,
        );
        return;
      }
      if (hasUnsafeChars(value)) {
        errorAt(lineNo, qualified, "plugin setting value contains unsupported characters");
        return;
      }
      let ownerSettings = Object.hasOwn(pluginSettings, owner)
        ? pluginSettings[owner]!
        : undefined;
      const existing =
        ownerSettings !== undefined && Object.hasOwn(ownerSettings, settingKey);
      if (!existing) {
        if (ownerSettings === undefined) {
          if (Object.keys(pluginSettings).length >= KERNEL_LIMITS.maxOwners) {
            errorAt(
              lineNo,
              qualified,
              `too many plugin settings owners (max ${KERNEL_LIMITS.maxOwners})`,
            );
            return;
          }
        } else if (Object.keys(ownerSettings).length >= KERNEL_LIMITS.settingsPerOwner) {
          errorAt(
            lineNo,
            qualified,
            `too many plugin settings for ${owner} (max ${KERNEL_LIMITS.settingsPerOwner})`,
          );
          return;
        }
        if (pluginSettingsTotal >= KERNEL_LIMITS.totalSettings) {
          errorAt(
            lineNo,
            qualified,
            `too many plugin settings (max ${KERNEL_LIMITS.totalSettings})`,
          );
          return;
        }
        if (ownerSettings === undefined) {
          ownerSettings = {};
          pluginSettings[owner] = ownerSettings;
        }
        pluginSettingsTotal += 1;
      }
      ownerSettings![settingKey] = value;
      pluginSettingsTouched = true;
      return;
    }
    const key = rawKey;
    if (!/^[A-Za-z0-9_-]+$/.test(key)) {
      pushError({ line: lineNo, message: "invalid key" });
      return;
    }
    const qualified = section === "" ? key : `${section}.${key}`;

    if (section === "ai") {
      parseAiKey(key, line.slice(equals + 1), lineNo);
      return;
    }
    if (section === "keybar") {
      parseKeybarKey(key, line.slice(equals + 1), lineNo);
      return;
    }
    if (section === "profile.user") {
      parseProfileUserKey(key, line.slice(equals + 1), lineNo);
      return;
    }
    if (section === "keys") {
      parseShortcutKey(key, line.slice(equals + 1), lineNo);
      return;
    }
    if (section === "snippets" || section.startsWith("snippets.")) {
      if (snippetSectionRejected || activeSnippet === null) return;
      parseSnippetKey(
        activeSnippet,
        key,
        line.slice(equals + 1),
        lineNo,
        section,
        activeDefaultsOnly,
      );
      return;
    }

    const canonical = keyFor(section, key);
    if (canonical === null) return; // Unknown keys are reserved for later settings.

    const scalar = parseScalar(line.slice(equals + 1));
    if (!scalar.ok) {
      pushError({ line: lineNo, key: qualified, message: scalar.error });
      return;
    }
    const value = scalar.value;

    if (canonical === "theme") {
      if (value.kind !== "string") {
        pushError({ line: lineNo, key: qualified, message: "expected a theme name" });
        return;
      }
      if (!isThemeId(value.value)) {
        pushError({
          line: lineNo,
          key: qualified,
          message: `invalid theme name ${JSON.stringify(displayValue(value.value))} (expected lowercase letters, digits or hyphens, max 32)`,
        });
        return;
      }
      overrides.theme = value.value;
      return;
    }

    if (canonical === "scanlines") {
      if (value.kind !== "bool") {
        pushError({ line: lineNo, key: qualified, message: "expected true or false" });
        return;
      }
      overrides.scanlines = value.value;
      return;
    }

    if (canonical === "colorScheme") {
      if (value.kind !== "string") {
        pushError({ line: lineNo, key: qualified, message: "expected a color scheme name" });
        return;
      }
      if (!COLOR_SCHEME_SETTINGS.includes(value.value as ColorSchemeSetting)) {
        pushError({
          line: lineNo,
          key: qualified,
          message: `unknown color scheme ${JSON.stringify(displayValue(value.value))} (expected ${COLOR_SCHEME_SETTINGS.join(", ")})`,
        });
        return;
      }
      overrides.colorScheme = value.value as ColorSchemeSetting;
      return;
    }

    if (canonical === "fontFamily") {
      if (value.kind !== "string") {
        pushError({ line: lineNo, key: qualified, message: "expected a font family string" });
        return;
      }
      const family = value.value.trim();
      if (family.length === 0 || family.length > FONT_FAMILY_MAX || hasUnsafeChars(family)) {
        pushError({
          line: lineNo,
          key: qualified,
          message: `font family must be 1..${FONT_FAMILY_MAX} printable characters`,
        });
        return;
      }
      overrides.fontFamily = family;
      return;
    }

    if (canonical === "cursorStyle") {
      if (value.kind !== "string") {
        pushError({ line: lineNo, key: qualified, message: "expected a cursor style" });
        return;
      }
      if (!CURSOR_STYLE_SETTINGS.includes(value.value as CursorStyleSetting)) {
        pushError({
          line: lineNo,
          key: qualified,
          message: `unknown cursor style ${JSON.stringify(displayValue(value.value))} (expected ${CURSOR_STYLE_SETTINGS.join(", ")})`,
        });
        return;
      }
      overrides.cursorStyle = value.value as CursorStyleSetting;
      return;
    }

    if (
      canonical === "copyOnSelect" ||
      canonical === "rightClickPaste" ||
      canonical === "dualPane"
    ) {
      if (value.kind !== "bool") {
        pushError({ line: lineNo, key: qualified, message: "expected true or false" });
        return;
      }
      overrides[canonical] = value.value;
      return;
    }

    if (canonical === "shell") {
      if (value.kind !== "string") {
        pushError({ line: lineNo, key: qualified, message: "expected a shell program string" });
        return;
      }
      const shell = validateShellSetting(value.value);
      if (!shell.ok) {
        pushError({ line: lineNo, key: qualified, message: shell.error });
        return;
      }
      overrides.shell = shell.value;
      return;
    }

    if (value.kind !== "number") {
      pushError({ line: lineNo, key: qualified, message: "expected a number" });
      return;
    }
    if (canonical === "fontSize") {
      if (value.value < SIZE_MIN || value.value > SIZE_MAX) {
        pushError({
          line: lineNo,
          key: qualified,
          message: `font size must be ${SIZE_MIN}..${SIZE_MAX}`,
        });
        return;
      }
      overrides.fontSize = value.value;
      return;
    }
    if (canonical === "lineHeight") {
      if (value.value < LINE_HEIGHT_MIN || value.value > LINE_HEIGHT_MAX) {
        pushError({
          line: lineNo,
          key: qualified,
          message: `line height must be ${LINE_HEIGHT_MIN}..${LINE_HEIGHT_MAX}`,
        });
        return;
      }
      overrides.lineHeight = value.value;
      return;
    }
    if (canonical === "scrollback") {
      if (!value.integer || value.value < 0 || value.value > SCROLLBACK_MAX) {
        pushError({
          line: lineNo,
          key: qualified,
          message: `scrollback must be an integer 0..${SCROLLBACK_MAX}`,
        });
        return;
      }
      overrides.scrollback = value.value;
    }
  });

  if (keybarTouched) overrides.keybar = keybar;
  if (profileUserTouched) {
    overrides.profileUser = { disabled: [...(profileUser.disabled ?? [])] };
  }
  if (pluginSettingsTouched) overrides.pluginSettings = pluginSettings;

  if (shortcutsTouched) {
    const conflict = findResolvedConflict(shortcuts, appleKeys);
    if (conflict !== null) {
      const lineNo =
        shortcutLines[conflict.second] ?? shortcutLines[conflict.first] ?? 0;
      errorAt(
        lineNo,
        `keys.${conflict.second}`,
        `shortcut conflicts with ${conflict.first}`,
      );
    }
    overrides.shortcuts = shortcuts;
  }

  if (aiTouched) {
    if (ai.provider !== undefined) {
      if (ai.model === undefined) {
        errorAt(aiLines.provider ?? 0, "ai.model", "model is required when provider is set");
      }
      if (ai.provider === "anthropic" && ai.apiKeyEnv === undefined) {
        errorAt(
          aiLines.provider ?? 0,
          "ai.api_key_env",
          "api_key_env is required for the anthropic provider",
        );
      }
    } else if (ai.model !== undefined || ai.endpoint !== undefined || ai.apiKeyEnv !== undefined) {
      errorAt(
        aiLines.model ?? aiLines.endpoint ?? aiLines.apiKeyEnv ?? 0,
        "ai.provider",
        "provider is required when endpoint, model, or api_key_env is set",
      );
    }
    const parsedProvider = ai.provider;
    if (
      typeof parsedProvider === "string" &&
      typeof ai.endpoint === "string"
    ) {
      const host = new URL(ai.endpoint).hostname;
      if (!isAllowedAiEndpointHost(host, parsedProvider)) {
        errorAt(
          aiLines.endpoint ?? 0,
          "ai.endpoint",
          `endpoint host is not allowed for provider ${parsedProvider}`,
        );
      }
    }
    if (
      typeof parsedProvider === "string" &&
      typeof ai.apiKeyEnv === "string" &&
      !apiKeyEnvAllowedForProvider(ai.apiKeyEnv, parsedProvider)
    ) {
      errorAt(
        aiLines.apiKeyEnv ?? 0,
        "ai.api_key_env",
        `api_key_env ${ai.apiKeyEnv} is not valid for provider ${parsedProvider}`,
      );
    }
    overrides.ai = ai;
  }

  if (snippetMap.size > 0) {
    const snippets: SnippetConfig[] = [];
    for (const draft of snippetMap.values()) {
      if (draft.invalidCommand) continue;
      if (draft.command === undefined) {
        pushError({
          line: draft.line,
          key: `snippets.${draft.id}.command`,
          message: "snippet command is required",
        });
        continue;
      }
      const params = parseSnippetParams(draft.command);
      const names = params.ok ? params.value : [];
      for (const [param, lineNo] of Object.entries(draft.defaultLines)) {
        if (!names.includes(param)) {
          errorAt(
            lineNo,
            `snippets.${draft.id}.${param}`,
            `default for unknown parameter ${JSON.stringify(displayValue(param))}`,
          );
        }
      }
      snippets.push({
        id: draft.id,
        name: draft.name ?? draft.id,
        command: draft.command,
        defaults: Object.assign(Object.create(null) as Record<string, string>, draft.defaults),
      });
    }
    overrides.snippets = snippets;
  }

  return { overrides, errors };
}

export function mergeConfig(
  base: Readonly<AppConfig>,
  overrides: ConfigOverrides,
): AppConfig {
  return {
    theme: overrides.theme ?? base.theme,
    scanlines:
      overrides.scanlines !== undefined ? overrides.scanlines : base.scanlines,
    colorScheme: overrides.colorScheme ?? base.colorScheme,
    fontFamily: overrides.fontFamily !== undefined ? overrides.fontFamily : base.fontFamily,
    fontSize: overrides.fontSize !== undefined ? overrides.fontSize : base.fontSize,
    lineHeight: overrides.lineHeight !== undefined ? overrides.lineHeight : base.lineHeight,
    scrollback: overrides.scrollback !== undefined ? overrides.scrollback : base.scrollback,
    cursorStyle: overrides.cursorStyle ?? base.cursorStyle,
    copyOnSelect:
      overrides.copyOnSelect !== undefined ? overrides.copyOnSelect : base.copyOnSelect,
    rightClickPaste:
      overrides.rightClickPaste !== undefined
        ? overrides.rightClickPaste
        : base.rightClickPaste,
    dualPane: overrides.dualPane !== undefined ? overrides.dualPane : base.dualPane,
    shell: overrides.shell !== undefined ? overrides.shell : base.shell,
    keybar: {
      visible: overrides.keybar?.visible ?? base.keybar.visible,
      keys: [...(overrides.keybar?.keys ?? base.keybar.keys)],
    },
    profileUser: {
      disabled: [
        ...(overrides.profileUser?.disabled ?? base.profileUser.disabled),
      ],
    },
    ai: { ...base.ai, ...(overrides.ai ?? {}) },
    snippets: overrides.snippets !== undefined ? overrides.snippets : base.snippets,
    shortcuts: { ...(overrides.shortcuts ?? base.shortcuts) },
    pluginSettings: clonePluginSettings(
      overrides.pluginSettings !== undefined
        ? overrides.pluginSettings
        : base.pluginSettings,
    ),
  };
}

/**
 * Replaces (or removes, for `null`) one plugin setting in the
 * `[plugin_settings."<owner>"]` table, preserving every other line. Values
 * are always written as TOML strings so numeric-looking or boolean-looking
 * text round-trips unchanged.
 */
export function updatePluginSettingToml(
  source: string,
  owner: string,
  key: string,
  value: string | null,
): string {
  if (typeof owner !== "string" || !isValidOwnerId(owner)) {
    throw new Error("invalid plugin settings owner");
  }
  if (typeof key !== "string" || !isValidSettingKey(key)) {
    throw new Error("invalid plugin setting key");
  }
  if (value !== null) {
    if (typeof value !== "string") {
      throw new Error("plugin setting value must be a string or null");
    }
    if (value.length > KERNEL_LIMITS.settingValueChars) {
      throw new Error(
        `plugin setting value exceeds ${KERNEL_LIMITS.settingValueChars} characters`,
      );
    }
    if (hasUnsafeChars(value)) {
      throw new Error("plugin setting value contains unsupported characters");
    }
  }
  const bom = source.startsWith("﻿") ? "﻿" : "";
  const sourceText = bom.length > 0 ? source.slice(1) : source;
  const eol = sourceText.includes("\r\n") ? "\r\n" : "\n";
  const trailing = sourceText.length === 0 || /(?:\r?\n)$/.test(sourceText);
  const lines = sourceText.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();

  const headerQuoted = `[plugin_settings.${JSON.stringify(owner)}]`;
  const keyText = PLUGIN_SETTING_BARE_KEY.test(key)
    ? key
    : JSON.stringify(key);
  const rendered = `${keyText} = ${formatTomlValue(value ?? "")}`;
  if (value !== null && rendered.length > CONFIG_MAX_LINE_LENGTH) {
    throw new Error(
      `plugin setting value is too long to save in scanline.toml (max ${CONFIG_MAX_LINE_LENGTH} characters per line after escaping)`,
    );
  }
  const tables: { header: number; end: number }[] = [];
  const keyLines: number[] = [];
  let currentTable: { header: number; end: number } | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const content = stripComment(lines[i]!).trim();
    if (content.length === 0) continue;
    if (content.startsWith("[")) {
      if (currentTable !== null) currentTable.end = i;
      currentTable = null;
      const quoted = PLUGIN_SETTINGS_HEADER_QUOTED.exec(content);
      const bare =
        quoted === null ? PLUGIN_SETTINGS_HEADER_BARE.exec(content) : null;
      const tableOwner =
        quoted !== null ? quoted[1]! : bare !== null ? bare[1]! : null;
      if (tableOwner === owner) {
        currentTable = { header: i, end: lines.length };
        tables.push(currentTable);
      }
      continue;
    }
    if (currentTable === null) continue;
    const equals = content.indexOf("=");
    if (equals < 0) continue;
    const match =
      /^(?:"([A-Za-z0-9][A-Za-z0-9._-]{0,63})"|([A-Za-z0-9_-]+))$/.exec(
        content.slice(0, equals).trim(),
      );
    if (match === null) continue;
    if ((match[1] ?? match[2]) === key) keyLines.push(i);
  }

  if (value === null) {
    if (keyLines.length === 0) return source;
    const remove = new Set(keyLines);
    for (const table of tables) {
      let hasContent = false;
      for (let i = table.header + 1; i < table.end; i += 1) {
        if (remove.has(i)) continue;
        if (lines[i]!.trim() !== "") {
          hasContent = true;
          break;
        }
      }
      if (!hasContent) remove.add(table.header);
    }
    const kept = lines.filter((_, i) => !remove.has(i));
    let output = kept.join(eol);
    if (output.length > 0 && trailing) output += eol;
    return bom + output;
  }

  if (keyLines.length === 0) {
    if (tables.length > 0) {
      const table = tables[tables.length - 1]!;
      let insertAt = table.end;
      while (insertAt > table.header + 1 && lines[insertAt - 1]!.trim() === "") {
        insertAt -= 1;
      }
      const atEnd = insertAt === lines.length;
      lines.splice(insertAt, 0, rendered);
      let output = lines.join(eol);
      if (output.length > 0 && (trailing || atEnd)) output += eol;
      return bom + output;
    }
    if (lines.length > 0 && lines[lines.length - 1]!.trim() !== "") lines.push("");
    lines.push(headerQuoted, rendered);
    let output = lines.join(eol);
    if (output.length > 0) output += eol;
    return bom + output;
  }

  const last = keyLines[keyLines.length - 1]!;
  lines[last] = rendered;
  const remove = new Set(keyLines.slice(0, -1));
  const kept = lines.filter((_, i) => !remove.has(i));
  let output = kept.join(eol);
  if (output.length > 0 && trailing) output += eol;
  return bom + output;
}


/**
 * Replaces only one table in `scanline.toml`, preserving lines outside that
 * table (other keys, comments and tables). A missing table is appended; line
 * endings and a trailing newline (or its absence for an edit without one) are
 * kept.
 */
function rewriteTableToml(
  source: string,
  headerName: string,
  block: string[],
): string {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const sourceText = bom.length > 0 ? source.slice(1) : source;
  const eol = sourceText.includes("\r\n") ? "\r\n" : "\n";
  const trailing = sourceText.length === 0 || /(?:\r?\n)$/.test(sourceText);
  const lines = sourceText.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const header = stripComment(lines[i]!).trim();
    if (start === -1) {
      if (header === headerName) start = i;
    } else if (/^\[[^\]]+\]$/.test(header)) {
      end = i;
      break;
    }
  }
  if (start === -1) {
    if (lines.length > 0 && lines[lines.length - 1]!.trim() !== "") lines.push("");
    lines.push(...block);
  } else {
    lines.splice(start, end - start, ...block);
  }
  let output = lines.join(eol);
  if (output.length > 0 && (trailing || start === -1)) output += eol;
  return bom + output;
}

/**
 * Replaces only the `[keybar]` table in `scanline.toml`, preserving lines
 * outside that table (other keys, comments and tables). A missing table is appended; line
 * endings and a trailing newline (or its absence for an edit without one) are
 * kept. Input is validated against the same bounds as the parser so the
 * written file always parses back cleanly.
 */
export function updateKeybarToml(source: string, keybar: KeybarConfig): string {
  if (typeof keybar !== "object" || keybar === null) {
    throw new Error("invalid keybar config");
  }
  if (typeof keybar.visible !== "boolean") {
    throw new Error("keybar.visible must be true or false");
  }
  if (
    !Array.isArray(keybar.keys) ||
    keybar.keys.length === 0 ||
    keybar.keys.length > KEYBAR_MAX_KEYS
  ) {
    throw new Error(`keybar.keys must contain 1..${KEYBAR_MAX_KEYS} keys`);
  }
  const seen = new Set<string>();
  for (const id of keybar.keys) {
    if (typeof id !== "string" || !KEYBAR_KEY_IDS.includes(id as KeybarKeyId)) {
      throw new Error(`unknown keybar key: ${String(id)}`);
    }
    if (seen.has(id)) throw new Error(`duplicate keybar key: ${id}`);
    seen.add(id);
  }
  const block = [
    "[keybar]",
    `visible = ${keybar.visible ? "true" : "false"}`,
    `keys = [${keybar.keys.map((id) => JSON.stringify(id)).join(", ")}]`,
  ];
  return rewriteTableToml(source, "[keybar]", block);
}

/**
 * Replaces only the `[profile.user]` table in `scanline.toml`, preserving
 * every other line. The disabled list is validated against the same bounds
 * as the parser so the written file always parses back cleanly.
 */
export function updateProfileToml(
  source: string,
  profileUser: ProfileUserConfig,
): string {
  if (typeof profileUser !== "object" || profileUser === null) {
    throw new Error("invalid user profile config");
  }
  if (!Array.isArray(profileUser.disabled)) {
    throw new Error("profile.user.disabled must be an array of extension ids");
  }
  if (profileUser.disabled.length > PROFILE_USER_MAX_DISABLED) {
    throw new Error(
      `profile.user.disabled allows at most ${PROFILE_USER_MAX_DISABLED} ids`,
    );
  }
  const seen = new Set<string>();
  for (const id of profileUser.disabled) {
    if (typeof id !== "string" || !isValidOwnerId(id)) {
      throw new Error(`invalid extension id: ${String(id)}`);
    }
    if (seen.has(id)) throw new Error(`duplicate extension id: ${id}`);
    seen.add(id);
  }
  const block = [
    "[profile.user]",
    `disabled = [${profileUser.disabled.map((id) => JSON.stringify(id)).join(", ")}]`,
  ];
  return rewriteTableToml(source, "[profile.user]", block);
}

/** Field-level edits the settings page writes back into `scanline.toml`. */
export interface AppearancePatch {
  theme?: CrtTheme;
  scanlines?: boolean;
  colorScheme?: ColorSchemeSetting;
}

export interface TerminalPatch {
  /** `null` removes the key and restores the default. */
  fontFamily?: string | null;
  fontSize?: number | null;
  lineHeight?: number | null;
  scrollback?: number | null;
  cursorStyle?: CursorStyleSetting | null;
  copyOnSelect?: boolean;
  rightClickPaste?: boolean;
  dualPane?: boolean;
  /** `null` removes the key and restores the platform default shell. */
  shell?: string | null;
}

export interface ConfigPatch {
  appearance?: AppearancePatch;
  terminal?: TerminalPatch;
  ai?: AiConfig;
  /** Full override map keyed by action id; `{}` removes the `[keys]` table. */
  shortcuts?: Record<string, string>;
}

interface KeySpec {
  toml: string;
  section: string;
  flat: boolean;
}

function formatTomlValue(value: string | number | boolean): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (!Number.isFinite(value)) throw new Error("value must be a finite number");
  return String(value);
}

/** Replaces (or removes, for `null`) an existing `key = value` line. */
function updateKeyLine(lines: string[], spec: KeySpec, value: string | null): boolean {
  let replaced = false;
  let currentSection = "";
  const remove: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!;
    const content = stripComment(raw).trim();
    if (content.length === 0) continue;
    if (content.startsWith("[")) {
      const match = /^\[([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\]$/.exec(content);
      currentSection = match ? match[1]! : "";
      continue;
    }
    const equals = content.indexOf("=");
    if (equals < 0) continue;
    const key = content.slice(0, equals).trim();
    if (key !== spec.toml) continue;
    const inSection = currentSection === spec.section;
    const inFlat = spec.flat && currentSection === "";
    if (!inSection && !inFlat) continue;
    if (value === null) {
      remove.push(i);
      continue;
    }
    replaced = true;
    const indent = /^(\s*)/.exec(raw)?.[1] ?? "";
    const comment = raw.slice(stripComment(raw).length).trim();
    lines[i] = `${indent}${spec.toml} = ${value}${comment.length > 0 ? ` ${comment}` : ""}`;
  }
  for (let i = remove.length - 1; i >= 0; i -= 1) lines.splice(remove[i]!, 1);
  if (!replaced && value !== null) {
    return insertKeyLine(lines, spec.section, `${spec.toml} = ${value}`);
  }
  return false;
}

/**
 * Inserts a line at the end of `[section]`, creating the table if absent.
 * Returns whether a new table had to be appended.
 */
function insertKeyLine(lines: string[], section: string, line: string): boolean {
  const header = `[${section}]`;
  let start = -1;
  let currentSection = "";
  let insertAt = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const content = stripComment(lines[i]!).trim();
    if (content.startsWith("[")) {
      const match = /^\[([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\]$/.exec(content);
      currentSection = match ? match[1]! : "";
      if (currentSection === section && start === -1) {
        start = i;
        insertAt = i + 1;
      }
      continue;
    }
    if (start !== -1 && currentSection === section && content.length > 0) {
      insertAt = i + 1;
    }
  }
  if (start === -1) {
    if (lines.length > 0 && lines[lines.length - 1]!.trim() !== "") lines.push("");
    lines.push(header, line);
    return true;
  }
  lines.splice(insertAt === -1 ? start + 1 : insertAt, 0, line);
  return false;
}

/**
 * Replaces a whole table, or removes it when `block` is `null`. Returns
 * whether a new table had to be appended.
 */
function replaceTable(lines: string[], section: string, block: string[] | null): boolean {
  const header = `[${section}]`;
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const content = stripComment(lines[i]!).trim();
    if (start === -1) {
      if (content === header) start = i;
    } else if (/^\[[^\]]+\]$/.test(content)) {
      end = i;
      break;
    }
  }
  if (block === null) {
    if (start !== -1) lines.splice(start, end - start);
    return false;
  }
  if (start === -1) {
    if (lines.length > 0 && lines[lines.length - 1]!.trim() !== "") lines.push("");
    lines.push(...block);
    return true;
  }
  lines.splice(start, end - start, ...block);
  return false;
}

const APPEARANCE_SPECS: Record<keyof AppearancePatch, KeySpec> = {
  theme: { toml: "theme", section: "appearance", flat: true },
  scanlines: { toml: "scanlines", section: "appearance", flat: true },
  colorScheme: { toml: "color_scheme", section: "appearance", flat: false },
};

const TERMINAL_SPECS: Record<keyof TerminalPatch, KeySpec> = {
  fontFamily: { toml: "font_family", section: "terminal", flat: true },
  fontSize: { toml: "font_size", section: "terminal", flat: true },
  lineHeight: { toml: "line_height", section: "terminal", flat: true },
  scrollback: { toml: "scrollback", section: "terminal", flat: true },
  cursorStyle: { toml: "cursor_style", section: "terminal", flat: false },
  copyOnSelect: { toml: "copy_on_select", section: "terminal", flat: false },
  rightClickPaste: { toml: "right_click_paste", section: "terminal", flat: false },
  dualPane: { toml: "dual_pane", section: "terminal", flat: false },
  shell: { toml: "shell", section: "terminal", flat: false },
};

function appearanceValue(key: keyof AppearancePatch, value: unknown): string {
  if (key === "theme") {
    if (!isThemeId(value)) {
      throw new Error(
        "theme must be a valid theme id (lowercase letters, digits or hyphens, max 32)",
      );
    }
    return formatTomlValue(value as string);
  }
  if (key === "colorScheme") {
    if (!COLOR_SCHEME_SETTINGS.includes(value as ColorSchemeSetting)) {
      throw new Error(`color_scheme must be one of ${COLOR_SCHEME_SETTINGS.join(", ")}`);
    }
    return formatTomlValue(value as string);
  }
  if (typeof value !== "boolean") throw new Error("scanlines must be true or false");
  return formatTomlValue(value);
}

function terminalValue(key: keyof TerminalPatch, value: unknown): string | null {
  if (key === "fontFamily") {
    if (value === null) return null;
    if (typeof value !== "string") throw new Error("font_family must be a string");
    const family = value.trim();
    if (family.length === 0 || family.length > FONT_FAMILY_MAX || hasUnsafeChars(family)) {
      throw new Error(`font family must be 1..${FONT_FAMILY_MAX} printable characters`);
    }
    return formatTomlValue(family);
  }
  if (key === "fontSize") {
    if (value === null) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || value < SIZE_MIN || value > SIZE_MAX) {
      throw new Error(`font size must be ${SIZE_MIN}..${SIZE_MAX}`);
    }
    return formatTomlValue(value);
  }
  if (key === "lineHeight") {
    if (value === null) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || value < LINE_HEIGHT_MIN || value > LINE_HEIGHT_MAX) {
      throw new Error(`line height must be ${LINE_HEIGHT_MIN}..${LINE_HEIGHT_MAX}`);
    }
    return formatTomlValue(value);
  }
  if (key === "scrollback") {
    if (value === null) return null;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > SCROLLBACK_MAX) {
      throw new Error(`scrollback must be an integer 0..${SCROLLBACK_MAX}`);
    }
    return formatTomlValue(value);
  }
  if (key === "cursorStyle") {
    if (value === null) return null;
    if (!CURSOR_STYLE_SETTINGS.includes(value as CursorStyleSetting)) {
      throw new Error(`cursor_style must be one of ${CURSOR_STYLE_SETTINGS.join(", ")}`);
    }
    return formatTomlValue(value as string);
  }
  if (key === "shell") {
    if (value === null) return null;
    if (typeof value !== "string") throw new Error("shell must be a string");
    const shell = validateShellSetting(value);
    if (!shell.ok) throw new Error(shell.error);
    return formatTomlValue(shell.value);
  }
  if (typeof value !== "boolean") throw new Error(`${key} must be true or false`);
  return formatTomlValue(value);
}

function aiTableBlock(ai: AiConfig): string[] {
  const error = validateAiConfig(ai);
  if (error !== null) throw new Error(error);
  const block = ["[ai]"];
  if (ai.provider !== null) block.push(`provider = ${formatTomlValue(ai.provider)}`);
  if (ai.endpoint !== null) block.push(`endpoint = ${formatTomlValue(ai.endpoint)}`);
  if (ai.model !== null) block.push(`model = ${formatTomlValue(ai.model)}`);
  if (ai.apiKeyEnv !== null) block.push(`api_key_env = ${formatTomlValue(ai.apiKeyEnv)}`);
  block.push(`ghost_completion = ${formatTomlValue(ai.ghostCompletion)}`);
  block.push(`explain = ${formatTomlValue(ai.explain)}`);
  block.push(`timeout_ms = ${formatTomlValue(ai.timeoutMs)}`);
  return block;
}

function shortcutsTableBlock(
  shortcuts: Record<string, string>,
  appleKeys: boolean,
): string[] | null {
  if (typeof shortcuts !== "object" || shortcuts === null || Array.isArray(shortcuts)) {
    throw new Error("invalid shortcuts map");
  }
  const canonical: Record<string, string> = {};
  for (const key of Object.keys(shortcuts)) {
    if (!isShortcutActionId(key)) throw new Error(`unknown shortcut action: ${key}`);
    const value = shortcuts[key];
    if (typeof value !== "string") throw new Error(`shortcut ${key} must be a string`);
    const result = validateKeystroke(value);
    if (!result.ok) throw new Error(`shortcut ${key}: ${result.error}`);
    const reserved = isReservedKeystroke(result.value, appleKeys);
    if (reserved !== null) {
      throw new Error(`shortcut ${key} is reserved by the system (${reserved})`);
    }
    canonical[key] = result.value;
  }
  const conflict = findResolvedConflict(canonical, appleKeys);
  if (conflict !== null) {
    throw new Error(`shortcut ${conflict.second} conflicts with ${conflict.first}`);
  }
  const entries = SHORTCUT_ACTION_IDS.filter((id) => canonical[id] !== undefined);
  if (entries.length === 0) return null;
  return [
    "[keys]",
    ...entries.map((id) => `${id} = ${formatTomlValue(canonical[id]!)}`),
  ];
}

/**
 * Applies a settings-page patch to `scanline.toml`, preserving unrelated
 * keys, comments, tables, line endings, BOM and the trailing newline. Scalar
 * fields update their existing line in place (section or flat) and move into
 * their table when absent; `[ai]` and `[keys]` are replaced as whole tables.
 * Invalid values throw so the file always parses back cleanly.
 */
export function updateConfigToml(
  source: string,
  patch: ConfigPatch,
  options: { appleKeys?: boolean } = {},
): string {
  if (typeof patch !== "object" || patch === null) throw new Error("invalid config patch");
  const appleKeys = options.appleKeys === true;
  const bom = source.startsWith("﻿") ? "﻿" : "";
  const sourceText = bom.length > 0 ? source.slice(1) : source;
  const eol = sourceText.includes("\r\n") ? "\r\n" : "\n";
  const trailing = sourceText.length === 0 || /(?:\r?\n)$/.test(sourceText);
  const lines = sourceText.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  let appended = false;

  if (patch.appearance !== undefined) {
    if (typeof patch.appearance !== "object" || patch.appearance === null) {
      throw new Error("invalid appearance patch");
    }
    for (const key of Object.keys(APPEARANCE_SPECS) as (keyof AppearancePatch)[]) {
      if (patch.appearance[key] === undefined) continue;
      const formatted = appearanceValue(key, patch.appearance[key]);
      if (updateKeyLine(lines, APPEARANCE_SPECS[key], formatted)) appended = true;
    }
  }
  if (patch.terminal !== undefined) {
    if (typeof patch.terminal !== "object" || patch.terminal === null) {
      throw new Error("invalid terminal patch");
    }
    for (const key of Object.keys(TERMINAL_SPECS) as (keyof TerminalPatch)[]) {
      if (patch.terminal[key] === undefined) continue;
      const formatted = terminalValue(key, patch.terminal[key]);
      if (updateKeyLine(lines, TERMINAL_SPECS[key], formatted)) appended = true;
    }
  }
  if (patch.ai !== undefined) {
    if (replaceTable(lines, "ai", aiTableBlock(patch.ai))) appended = true;
  }
  if (patch.shortcuts !== undefined) {
    if (replaceTable(lines, "keys", shortcutsTableBlock(patch.shortcuts, appleKeys))) {
      appended = true;
    }
  }

  let output = lines.join(eol);
  if (output.length > 0 && (trailing || appended)) output += eol;
  return bom + output;
}
