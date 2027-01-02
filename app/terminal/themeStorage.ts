// Persistence for user-defined terminal themes (custom palettes imported or
// edited on the settings page). Stored JSON is untrusted: every id, label,
// accent, cursor slot and palette color is re-validated on read, unknown or
// malformed entries are dropped and the list is bounded.

import { platform, Storage } from "nsh";

import {
  KERNEL_LIMITS,
  THEME_ACCENTS,
  type ThemeAccent,
} from "../kernel/registry";
import {
  sanitizeThemeLabel,
  utf8ByteLength,
  type ThemePaletteDraft,
} from "./themeImport";

/** NSH Storage key; on web this is localStorage (per origin, plain text). */
export const THEMES_STORAGE_KEY = "scanline.themes.v1";
/** Bounded storage envelope; eight records serialize to a few KiB. */
export const MAX_THEMES_STORAGE_BYTES = 32 * 1024;
export const MAX_CUSTOM_THEMES = KERNEL_LIMITS.themesPerOwner;
const MAX_CUSTOM_ID_CHARS = 32;
const CUSTOM_THEME_ID = /^[a-z][a-z0-9-]{0,31}$/;
const HEX = /^#[0-9A-F]{6}$/;

/** Draft passed from the settings page to the root ThemeEditor overlay. */
export interface ThemeEditorSeed {
  mode: "create" | "edit" | "import";
  /** Existing custom theme id when editing; empty when creating/importing. */
  id: string;
  label: string;
  accent: ThemeAccent;
  cursorSlot: number;
  background: string;
  ansi: string[];
}

/** A user-defined palette stored locally and registered as a custom theme. */
export interface CustomThemeRecord {
  /** Theme id (`custom-<slug>-<suffix>`), unique across the registry. */
  id: string;
  label: string;
  accent: ThemeAccent;
  cursorSlot: number;
  background: string;
  /** ANSI 0..15, canonical uppercase `#RRGGBB`; slot 0 equals background. */
  ansi: string[];
}

/** Injectable persistence (default: NSH Storage; tests use in-memory). */
export interface ThemePersistence {
  read(): string | null | Promise<string | null>;
  write(content: string): void | Promise<void>;
}

export const STORAGE_THEME_PERSISTENCE: ThemePersistence = {
  read: async () => {
    const value = await Storage.getItem(THEMES_STORAGE_KEY);
    if (value !== null && utf8ByteLength(value) > MAX_THEMES_STORAGE_BYTES) {
      throw new Error("theme store read: content too large");
    }
    return value;
  },
  write: async (content) => {
    if (utf8ByteLength(content) > MAX_THEMES_STORAGE_BYTES) {
      throw new Error("theme store write: content too large");
    }
    await Storage.setItem(THEMES_STORAGE_KEY, content);
  },
};

/**
 * Default persistence: NSH Storage on web and whenever the runtime provides a
 * data directory. Returns null when no data directory is available, keeping
 * custom themes session-only; tests inject an in-memory ThemePersistence.
 */
export function defaultThemePersistence(): ThemePersistence | null {
  if (platform.os === "web") return STORAGE_THEME_PERSISTENCE;
  const dataDir = process.dataDir;
  if (dataDir === null || dataDir.length === 0) return null;
  return STORAGE_THEME_PERSISTENCE;
}

export function isValidCustomThemeId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.length <= MAX_CUSTOM_ID_CHARS &&
    id.startsWith("custom-") &&
    id.length > "custom-".length &&
    CUSTOM_THEME_ID.test(id)
  );
}

/** Whether a theme id belongs to the local custom theme family. */
export function isCustomThemeId(id: string): boolean {
  return id.startsWith("custom-");
}

/**
 * Normalizes an untrusted palette draft; returns null when the palette is not
 * 16 valid `#RRGGBB` colors or slot 0 does not match the background.
 */
export function normalizeCustomPalette(
  backgroundRaw: unknown,
  ansiRaw: unknown,
): ThemePaletteDraft | null {
  if (typeof backgroundRaw !== "string") return null;
  const background = backgroundRaw.toUpperCase();
  if (!HEX.test(background)) return null;
  if (!Array.isArray(ansiRaw) || ansiRaw.length !== 16) return null;
  const ansi: string[] = [];
  for (const raw of ansiRaw) {
    if (typeof raw !== "string") return null;
    const color = raw.toUpperCase();
    if (!HEX.test(color)) return null;
    ansi.push(color);
  }
  if (ansi[0] !== background) return null;
  return { background, ansi };
}

function normalizeCustomTheme(
  raw: unknown,
  seen: Set<string>,
): CustomThemeRecord | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (!isValidCustomThemeId(value.id) || seen.has(value.id)) return null;
  const label = sanitizeThemeLabel(
    typeof value.label === "string" ? value.label : "",
  );
  if (label.length === 0) return null;
  const accent = THEME_ACCENTS.includes(value.accent as ThemeAccent)
    ? (value.accent as ThemeAccent)
    : "brand";
  const cursorSlot =
    typeof value.cursorSlot === "number" &&
    Number.isInteger(value.cursorSlot) &&
    value.cursorSlot >= 0 &&
    value.cursorSlot <= 15
      ? value.cursorSlot
      : 2;
  const palette = normalizeCustomPalette(value.background, value.ansi);
  if (palette === null) return null;
  return {
    id: value.id,
    label,
    accent,
    cursorSlot,
    background: palette.background,
    ansi: palette.ansi,
  };
}

/** Parses stored JSON into bounded, validated custom theme records. */
export function parseCustomThemes(text: string | null): CustomThemeRecord[] {
  if (
    text === null ||
    text.length === 0 ||
    utf8ByteLength(text) > MAX_THEMES_STORAGE_BYTES
  ) {
    return [];
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const list =
    Array.isArray(value)
      ? value
      : typeof value === "object" &&
          value !== null &&
          Array.isArray((value as Record<string, unknown>).themes)
        ? ((value as Record<string, unknown>).themes as unknown[])
        : [];
  const seen = new Set<string>();
  const records: CustomThemeRecord[] = [];
  for (const raw of list) {
    if (records.length >= MAX_CUSTOM_THEMES) break;
    const record = normalizeCustomTheme(raw, seen);
    if (record === null) continue;
    seen.add(record.id);
    records.push(record);
  }
  return records;
}

/** Serializes custom themes in the bounded storage envelope. */
export function serializeCustomThemes(
  records: readonly CustomThemeRecord[],
): string {
  return JSON.stringify({ version: 1, themes: records.slice(0, MAX_CUSTOM_THEMES) });
}

/**
 * Derives a registry-safe theme id from a display label: lowercase ASCII
 * slug prefixed `custom-`, with a numeric suffix when the base is taken.
 */
export function customThemeIdFor(label: string, taken: ReadonlySet<string>): string {
  let slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20)
    .replace(/-+$/g, "");
  if (slug.length === 0) slug = "theme";
  const base = `custom-${slug}`;
  if (!taken.has(base) && base.length <= MAX_CUSTOM_ID_CHARS) return base;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const tail = `-${suffix}`;
    const stem = base.slice(0, MAX_CUSTOM_ID_CHARS - tail.length).replace(/-+$/, "");
    const candidate = `${stem}${tail}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `custom-${Date.now().toString(36)}`.slice(0, MAX_CUSTOM_ID_CHARS);
}
