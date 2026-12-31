import { setTheme, type StyleProp, type Theme, type ViewStyle } from "nsh";

import baseTheme from "../theme.json";
import type { CrtTheme, CursorStyleSetting } from "../settings/config";

/** A CRT theme that overrides the default `theme.json` palette. */
export type CrtColorTheme = Exclude<CrtTheme, "phosphor">;

export interface CrtPalette {
  background: string;
  /** ANSI 0..15, verbatim from `scanline-uiux/src/tokens.json` ($amber/$ice). */
  ansi: string[];
}

export interface CrtCursorSpec {
  /** ANSI palette slot of the cursor (themes-tryon: phosphor 2, amber 3, ice 6). */
  slot: number;
  /** Tailwind class that colors the cursor from that slot. */
  className: string;
  /** Blink the focused cursor (NSH disables blink under reduced motion). */
  blink: boolean;
}

// CRT themes only remap the terminal surface and its 16 ANSI slots; chrome,
// ink tokens and direct 256/24-bit colors are deliberately untouched (the
// design tokens carry no amber/ice chrome values yet).
const CRT_PALETTES: Record<CrtColorTheme, CrtPalette> = {
  amber: {
    background: "#0F0D08",
    ansi: [
      "#0F0D08", // 0 black == background
      "#C9503C",
      "#C9A227",
      "#FFB000",
      "#8A7BB8",
      "#B77BA0",
      "#7FB3A8",
      "#D6C7A8",
      "#6A6252",
      "#E8765C",
      "#E0C04A",
      "#FFD24A",
      "#A79BD0",
      "#D49FC0",
      "#A3D2C6",
      "#FFF3DC",
    ],
  },
  ice: {
    background: "#080D11",
    ansi: [
      "#080D11", // 0 black == background
      "#E06C75",
      "#5FD3A8",
      "#D9E8A0",
      "#5B8DEF",
      "#A78BFA",
      "#6FE3F5",
      "#C4D4DE",
      "#5C6E7A",
      "#F08A92",
      "#7FE8BF",
      "#EAF2B8",
      "#84B4FF",
      "#C4A8FF",
      "#9AF0FA",
      "#EAF6FA",
    ],
  },
};

// Cursor style follows the theme family (`Theme.cursor_anim` in the design
// data model); NSH's cursor animates only as its native blink, so each theme
// supplies the identity slot and the blink default here.
const CRT_CURSOR_SLOTS: Record<CrtTheme, number> = {
  phosphor: 2,
  amber: 3,
  ice: 6,
};

/**
 * Theme token overrides for a CRT theme (`{}` for phosphor, which uses
 * `theme.json` as-is): `term` plus the 16 ANSI palette slots, with `term`
 * equal to `ansi-0` so program-drawn black stays seamless (§7.3).
 */
export function crtThemeOverrides(theme: CrtTheme): Record<string, string> {
  if (theme === "phosphor") return {};
  const palette = CRT_PALETTES[theme];
  const overrides: Record<string, string> = { term: palette.background };
  palette.ansi.forEach((color, index) => {
    overrides[`ansi-${index}`] = color;
  });
  return overrides;
}

/** The theme family's default cursor: palette slot, class and blink. */
export function crtCursorSpec(theme: CrtTheme): CrtCursorSpec {
  const slot = CRT_CURSOR_SLOTS[theme];
  return { slot, className: `bg-ansi-${slot}`, blink: true };
}

/**
 * Overrides NSH's one-cell cursor box for `[terminal] cursor_style`:
 * `bar` narrows the block to a 2px vertical line at the cell start;
 * `underline` moves it to the bottom 2px of the cell; `block` keeps the
 * native full-cell cursor.
 */
export function cursorStyleOverrides(
  style: CursorStyleSetting,
): StyleProp<ViewStyle> {
  if (style === "bar") return { width: 2 };
  if (style === "underline") return { top: "auto", height: 2 };
  return undefined;
}

function buildTheme(theme: CrtColorTheme): Theme {
  const base = baseTheme as Theme;
  const overrides = crtThemeOverrides(theme);
  return {
    cssVars: {
      theme: { ...(base.cssVars.theme ?? {}) },
      light: { ...(base.cssVars.light ?? {}), ...overrides },
      dark: { ...(base.cssVars.dark ?? {}), ...overrides },
    },
  };
}

/** Applies a CRT theme for the whole app (`phosphor` restores `theme.json`). */
export function applyCrtTheme(theme: CrtTheme): void {
  if (theme === "phosphor") {
    setTheme(null);
    return;
  }
  setTheme(buildTheme(theme));
}

/**
 * The scanline overlay from `themes-tryon.html` `.scan`: 1px dark line every
 * 3px (`repeating-linear-gradient(0deg, transparent 0 2px, color-mix(...) 2px 3px)`).
 * The shadow color comes from the theme's `shadow-color` token, never a raw
 * literal.
 */
export function scanlineOverlayGradient(shadowColor: string): string {
  return `repeating-linear-gradient(0deg, transparent 0 2px, color-mix(in srgb, ${shadowColor} 16%, transparent) 2px 3px)`;
}

/** For tests and screenshots: the exact token overrides of a CRT theme. */
export function crtPalette(theme: CrtColorTheme): Readonly<CrtPalette> {
  return CRT_PALETTES[theme];
}
