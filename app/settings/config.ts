/**
 * Scanline's `scanline.toml` settings: a small TOML reader for the supported
 * keys (flat or grouped under `[appearance]` / `[terminal]`), validation and
 * defaults. Unknown keys and tables are ignored so the file can grow without
 * breaking older builds.
 */

export type CrtTheme = "phosphor" | "amber" | "ice";

export const CRT_THEMES: readonly CrtTheme[] = ["phosphor", "amber", "ice"];

/** The terminal preferences read from `scanline.toml`. `null` means unused. */
export interface AppConfig {
  theme: CrtTheme;
  fontFamily: string | null;
  fontSize: number | null;
  lineHeight: number | null;
  scrollback: number | null;
}

export const DEFAULT_CONFIG: Readonly<AppConfig> = {
  theme: "phosphor",
  fontFamily: null,
  fontSize: null,
  lineHeight: null,
  scrollback: null,
};

export interface ConfigError {
  /** 1-based line in `scanline.toml`; 0 for a file-level failure. */
  line: number;
  /** The offending key, when there is one. */
  key?: string;
  message: string;
}

export interface ConfigParseResult {
  overrides: Partial<AppConfig>;
  errors: ConfigError[];
}

type Scalar =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number; integer: boolean }
  | { kind: "bool"; value: boolean };

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

type ConfigKey = keyof AppConfig;

const SIZE_MIN = 6;
const SIZE_MAX = 72;
const LINE_HEIGHT_MIN = 8;
const LINE_HEIGHT_MAX = 96;
const SCROLLBACK_MAX = 100_000;
const FONT_FAMILY_MAX = 128;
const CONFIG_MAX_LINES = 2000;
const CONFIG_MAX_LINE_LENGTH = 4096;
const CONFIG_MAX_ERRORS = 50;
const MESSAGE_VALUE_LIMIT = 64;

// C0/C1 controls, bidi overrides/isolates, zero-width marks, separators and
// BOM: never useful in UI text or a font family, and dangerous in logs.
const UNSAFE_TEXT =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/;

const FLAT_KEYS: Record<string, ConfigKey> = {
  theme: "theme",
  font_family: "fontFamily",
  font_size: "fontSize",
  line_height: "lineHeight",
  scrollback: "scrollback",
};

function keyFor(section: string, key: string): ConfigKey | null {
  if (section === "") return FLAT_KEYS[key] ?? null;
  if (section === "appearance") return key === "theme" ? "theme" : null;
  if (section === "terminal") {
    if (key === "font_family") return "fontFamily";
    if (key === "font_size") return "fontSize";
    if (key === "line_height") return "lineHeight";
    if (key === "scrollback") return "scrollback";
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

function hasUnsafeChars(value: string): boolean {
  return UNSAFE_TEXT.test(value);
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

/**
 * Parses `scanline.toml`. Errors do not stop the scan so a file can report
 * every bad line at once; callers must discard the result when
 * `errors.length > 0` and keep the last valid configuration.
 */
export function parseConfigToml(text: string): ConfigParseResult {
  const overrides: Partial<AppConfig> = {};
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
      const match = /^\[([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\]$/.exec(line);
      if (!match) {
        pushError({ line: lineNo, message: "invalid table header" });
        return;
      }
      section = match[1];
      return;
    }

    const equals = line.indexOf("=");
    if (equals < 0) {
      pushError({ line: lineNo, message: "expected `key = value`" });
      return;
    }
    const key = line.slice(0, equals).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(key)) {
      pushError({ line: lineNo, message: "invalid key" });
      return;
    }
    const qualified = section === "" ? key : `${section}.${key}`;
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
      if (!CRT_THEMES.includes(value.value as CrtTheme)) {
        pushError({
          line: lineNo,
          key: qualified,
          message: `unknown theme ${JSON.stringify(displayValue(value.value))} (expected ${CRT_THEMES.join(", ")})`,
        });
        return;
      }
      overrides.theme = value.value as CrtTheme;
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

  return { overrides, errors };
}

export function mergeConfig(
  base: Readonly<AppConfig>,
  overrides: Partial<AppConfig>,
): AppConfig {
  return { ...base, ...overrides };
}
