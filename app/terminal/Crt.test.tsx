import { expect, test } from "nsh/test";

import baseTheme from "../theme.json";
import { CRT_THEMES, type CrtTheme } from "../settings/config";
import {
  crtCursorSpec,
  crtPalette,
  crtThemeOverrides,
  scanlineOverlayGradient,
} from "./crt";

test("each CRT theme supplies its identity-slot cursor and native blink", () => {
  const expected: Record<CrtTheme, number> = {
    phosphor: 2,
    amber: 3,
    ice: 6,
  };
  for (const theme of CRT_THEMES) {
    const spec = crtCursorSpec(theme);
    expect(spec.slot).toBe(expected[theme]);
    expect(spec.className).toBe(`bg-ansi-${expected[theme]}`);
    expect(spec.blink).toBe(true);
  }
});

test("CRT palette remaps term and ANSI 0-15 with term equal to ansi-0", () => {
  for (const theme of ["amber", "ice"] as const) {
    const palette = crtPalette(theme);
    expect(palette.ansi.length).toBe(16);
    expect(palette.ansi[0]).toBe(palette.background);
    expect(new Set(palette.ansi).size).toBe(16);
    for (const color of [palette.background, ...palette.ansi]) {
      expect(/^#[0-9A-F]{6}$/.test(color)).toBe(true);
    }
    const overrides = crtThemeOverrides(theme);
    expect(Object.keys(overrides).length).toBe(17);
    expect(overrides.term).toBe(palette.background);
    palette.ansi.forEach((color, index) => {
      expect(overrides[`ansi-${index}`]).toBe(color);
    });
  }
  expect(crtPalette("amber").background).toBe("#0F0D08");
  expect(crtPalette("amber").ansi[3]).toBe("#FFB000");
  expect(crtPalette("ice").background).toBe("#080D11");
  expect(crtPalette("ice").ansi[6]).toBe("#6FE3F5");
  expect(crtThemeOverrides("phosphor")).toEqual({});
});

test("scanline overlay matches the prototype gradient using the shadow token", () => {
  const theme = (baseTheme as { cssVars: { theme: Record<string, string> } })
    .cssVars.theme["shadow-color"];
  expect(theme).toBe("#000000");
  expect(scanlineOverlayGradient(theme)).toBe(
    "repeating-linear-gradient(0deg, transparent 0 2px, color-mix(in srgb, #000000 16%, transparent) 2px 3px)",
  );
});
