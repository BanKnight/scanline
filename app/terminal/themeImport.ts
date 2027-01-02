// Third-party terminal palette import (M4 feature 29 follow-up).
//
// Files are untrusted input: the byte budget is enforced before any parsing,
// every color is normalized to uppercase `#RRGGBB`, ANSI slot 0 is pinned to
// the background (term == ansi-0, §7.3), and labels are sanitized and clipped.
// Supported formats: Scanline/Windows Terminal JSON, iTerm2 `.itermcolors`
// XML plists and Xresources/xrdb `color0..15` + `background` entries.

import { sanitizeInlineText } from "./safeText";

export const MAX_THEME_FILE_BYTES = 64 * 1024;
export const MAX_THEME_LABEL_CHARS = 48;

export interface ThemePaletteDraft {
  background: string;
  /** ANSI 0..15, canonical uppercase `#RRGGBB`; slot 0 equals background. */
  ansi: string[];
}

export interface ImportedTheme {
  /** Sanitized, clipped label; empty when the file supplied none. */
  label: string;
  palette: ThemePaletteDraft;
}

export type ThemeImportError =
  | "empty"
  | "tooLarge"
  | "unsupported"
  | "incomplete"
  | "invalidColor";

export type ThemeImportResult =
  | { ok: true; theme: ImportedTheme }
  | { ok: false; error: ThemeImportError };

function failure(error: ThemeImportError): ThemeImportResult {
  return { ok: false, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** UTF-8 byte length without allocating (shared with the theme store). */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** Sanitizes and clips one theme label to the display budget. */
export function sanitizeThemeLabel(raw: string): string {
  const cleaned = sanitizeInlineText(raw).replace(/\s+/g, " ").trim();
  return Array.from(cleaned).slice(0, MAX_THEME_LABEL_CHARS).join("");
}

/** Parses `#RGB`, `#RRGGBB` or X11 `rgb:r/g/b` (1-4 hex digits each). */
export function normalizeThemeHex(input: string): string | null {
  const value = input.trim();
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (/^[0-9A-Fa-f]{6}$/.test(hex)) return `#${hex.toUpperCase()}`;
    if (/^[0-9A-Fa-f]{3}$/.test(hex)) {
      const expanded = hex
        .split("")
        .map((digit) => digit + digit)
        .join("");
      return `#${expanded.toUpperCase()}`;
    }
    return null;
  }
  if (/^rgb:/i.test(value)) {
    const parts = value.slice(4).split("/");
    if (parts.length !== 3) return null;
    const bytes: number[] = [];
    for (const part of parts) {
      if (!/^[0-9A-Fa-f]{1,4}$/.test(part)) return null;
      const parsed = parseInt(part, 16);
      const max = 16 ** part.length - 1;
      bytes.push(Math.round((parsed * 255) / max));
    }
    return `#${bytes
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()}`;
  }
  return null;
}

function cleanLabel(raw: unknown): string {
  return typeof raw === "string" ? sanitizeThemeLabel(raw) : "";
}

function labelFromFileName(fileName: string): string {
  let base = fileName.trim().slice(0, 256);
  const slash = Math.max(base.lastIndexOf("/"), base.lastIndexOf("\\"));
  if (slash >= 0) base = base.slice(slash + 1);
  base = base.replace(/^\.+/, "");
  base = base.replace(
    /\.(itermcolors|xresources|xrdb|json|txt|theme)$/i,
    "",
  );
  base = base.replace(/[_-]+/g, " ");
  return sanitizeThemeLabel(base);
}

function finish(
  labelRaw: unknown,
  fileName: string,
  backgroundRaw: string,
  ansiRaw: readonly unknown[],
): ThemeImportResult {
  if (ansiRaw.length !== 16) return failure("incomplete");
  if (ansiRaw.some((color) => typeof color !== "string")) {
    return failure("incomplete");
  }
  const background = normalizeThemeHex(backgroundRaw);
  if (background === null) return failure("invalidColor");
  const ansi: string[] = [];
  for (const raw of ansiRaw) {
    const color = normalizeThemeHex(raw as string);
    if (color === null) return failure("invalidColor");
    ansi.push(color);
  }
  // The terminal surface is ANSI 0 (term == ansi-0), so the background is
  // authoritative for slot 0 regardless of the source file's black.
  ansi[0] = background;
  const label = cleanLabel(labelRaw) || labelFromFileName(fileName);
  return {
    ok: true,
    theme: { label, palette: { background, ansi } },
  };
}

function parseJsonTheme(content: string, fileName: string): ThemeImportResult {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return failure("unsupported");
  }
  if (!isRecord(value)) return failure("unsupported");
  const label =
    value.name !== undefined
      ? value.name
      : value.label !== undefined
        ? value.label
        : "";
  let backgroundRaw: unknown;
  let ansiRaw: unknown;
  if (isRecord(value.palette)) {
    backgroundRaw = value.palette.background;
    ansiRaw = value.palette.ansi;
  } else if (value.ansi !== undefined) {
    backgroundRaw = value.background;
    ansiRaw = value.ansi;
  } else if (typeof value.black === "string") {
    // Windows Terminal color scheme JSON.
    backgroundRaw = value.background;
    ansiRaw = [
      value.black,
      value.red,
      value.green,
      value.yellow,
      value.blue,
      value.purple !== undefined ? value.purple : value.magenta,
      value.cyan,
      value.white,
      value.brightBlack,
      value.brightRed,
      value.brightGreen,
      value.brightYellow,
      value.brightBlue,
      value.brightPurple !== undefined ? value.brightPurple : value.brightMagenta,
      value.brightCyan,
      value.brightWhite,
    ];
  } else {
    return failure("incomplete");
  }
  if (typeof backgroundRaw !== "string" || !Array.isArray(ansiRaw)) {
    return failure("incomplete");
  }
  return finish(label, fileName, backgroundRaw, ansiRaw);
}

function parseUnitComponent(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const text = raw.trim();
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || value > 1) return null;
  return Math.round(value * 255);
}

function plistComponent(dict: string, name: string): number | null {
  const pattern = new RegExp(
    `<key>\\s*${name}\\s*</key>\\s*<(?:real|integer)>([^<]*)</(?:real|integer)>`,
    "i",
  );
  const match = pattern.exec(dict);
  return match === null ? null : parseUnitComponent(match[1]);
}

function plistColor(dict: string): string | null {
  const red = plistComponent(dict, "Red Component");
  const green = plistComponent(dict, "Green Component");
  const blue = plistComponent(dict, "Blue Component");
  if (red === null || green === null || blue === null) return null;
  const hex = (channel: number) =>
    channel.toString(16).padStart(2, "0").toUpperCase();
  return `#${hex(red)}${hex(green)}${hex(blue)}`;
}

function parsePlistTheme(
  content: string,
  fileName: string,
): ThemeImportResult | null {
  if (!content.includes("<plist") && !content.includes("<key>")) return null;
  const dictPattern =
    /<key>\s*([^<]{1,64}?)\s*<\/key>\s*<dict>([\s\S]*?)<\/dict>/g;
  let background: string | null = null;
  const colors: (string | null)[] = new Array<string | null>(16).fill(null);
  let recognized = false;
  let invalid = false;
  let match: RegExpExecArray | null;
  while ((match = dictPattern.exec(content)) !== null) {
    const key = match[1]!.trim();
    const body = match[2]!;
    if (key === "Background Color") {
      recognized = true;
      background = plistColor(body);
      if (background === null) invalid = true;
      continue;
    }
    const ansi = /^Ansi (\d{1,2}) Color$/i.exec(key);
    if (ansi === null) continue;
    const index = Number(ansi[1]);
    if (index < 0 || index > 15) continue;
    recognized = true;
    const color = plistColor(body);
    if (color === null) invalid = true;
    else colors[index] = color;
  }
  if (!recognized) return null;
  if (invalid) return failure("invalidColor");
  if (background === null || colors.some((color) => color === null)) {
    return failure("incomplete");
  }
  return finish("", fileName, background, colors);
}

function parseXresources(
  content: string,
  fileName: string,
): ThemeImportResult | null {
  let background: string | undefined;
  const colors: (string | undefined)[] = new Array<string | undefined>(16);
  let recognized = false;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("!") || line.startsWith("#")) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const keyPart = line.slice(0, colon).trim();
    const valuePart = line.slice(colon + 1).trim();
    if (keyPart === "" || valuePart === "") continue;
    const valueToken =
      (valuePart.split(/\s+/)[0] ?? "").replace(/^["']|["']$/g, "");
    let key = keyPart;
    const separator = Math.max(key.lastIndexOf("."), key.lastIndexOf("*"));
    if (separator >= 0) key = key.slice(separator + 1);
    key = key.trim().toLowerCase();
    if (key === "background") {
      recognized = true;
      background = valueToken;
      continue;
    }
    const color = /^color(\d{1,2})$/.exec(key);
    if (color === null) continue;
    const index = Number(color[1]);
    if (index < 0 || index > 15) continue;
    recognized = true;
    colors[index] = valueToken;
  }
  if (!recognized) return null;
  if (
    background === undefined ||
    Array.from(colors).some((color) => color === undefined)
  ) {
    return failure("incomplete");
  }
  return finish("", fileName, background, colors as string[]);
}

/**
 * Parses one palette file by content (JSON, iTerm2 plist, Xresources).
 * Extension only affects the fallback label.
 */
export function parseThemeFile(
  fileName: string,
  content: string,
): ThemeImportResult {
  // Budget first: no parsing or normalization runs on oversized input.
  if (utf8ByteLength(content) > MAX_THEME_FILE_BYTES) {
    return failure("tooLarge");
  }
  if (content.trim().length === 0) return failure("empty");
  const trimmed = content.trimStart();
  if (trimmed.startsWith("{")) return parseJsonTheme(trimmed, fileName);
  const plist = parsePlistTheme(trimmed, fileName);
  if (plist !== null) return plist;
  return parseXresources(trimmed, fileName) ?? failure("unsupported");
}
