import { setTheme, type Theme } from "nsh";

import baseTheme from "../theme.json";
import type { CrtTheme } from "../settings/config";

interface CrtPalette {
  background: string;
  /** ANSI 0..15, verbatim from `scanline-uiux/src/tokens.json` ($amber/$ice). */
  ansi: string[];
}

// CRT themes only remap the terminal surface and its 16 ANSI slots; chrome,
// ink tokens and direct 256/24-bit colors are deliberately untouched.
const CRT_PALETTES: Record<Exclude<CrtTheme, "phosphor">, CrtPalette> = {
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

function buildTheme(palette: CrtPalette): Theme {
  const base = baseTheme as Theme;
  const overrides: Record<string, string> = { term: palette.background };
  palette.ansi.forEach((color, index) => {
    overrides[`ansi-${index}`] = color;
  });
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
  setTheme(buildTheme(CRT_PALETTES[theme]));
}

/** For tests and screenshots: the exact token overrides of a CRT theme. */
export function crtPalette(theme: Exclude<CrtTheme, "phosphor">): Readonly<CrtPalette> {
  return CRT_PALETTES[theme];
}
