import { expect, open, test } from "nsh/test";

import baseTheme from "../theme.json";
import { crtPalette } from "./crt";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const hex = (color: string) => `${color.toLowerCase()}ff`;
const baseLight = (baseTheme as { cssVars: { light: Record<string, string> } })
  .cssVars.light;

function ptySize(texts: string[]): { cols: number; rows: number } | null {
  const size = texts.find((text) => /^\d+ × \d+$/.test(text));
  if (size === undefined) return null;
  const [cols, rows] = size.split(" × ").map((value) => Number(value));
  return { cols, rows };
}

test("switches CRT themes and applies terminal font settings live", async () => {
  const app = await open("./SettingsFixture.tsx", {
    ...DESKTOP,
    colorScheme: "light",
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  expect(app.texts()).toContain("Phosphor CRT");
  // The overlay reads the theme's runtime shadow token (with alpha).
  expect(app.texts("id:shadow-token").join("")).toBe("shadow:#000000ff");
  expect(app.shows("id:scanlines-terminal")).toBe(true);

  // Print ANSI red/green segments; the format splits the words so only the
  // terminal output (not the echoed command) contains REDTEST/GREENTEST.
  const BS = String.fromCharCode(92);
  const NL = String.fromCharCode(10);
  await app.type(
    "label:Terminal",
    `printf '${BS}033[31mRED%s${BS}033[0m ${BS}033[32mGREE%s${BS}033[0m${BS}n' TEST NTEST${NL}`,
  );
  await app.waitUntil(
    () =>
      app.texts().some((text) => text.includes("REDTEST")) &&
      app.texts().some((text) => text.includes("GREENTEST")),
    { timeout: 5000 },
  );

  // Toggling scanlines live keeps the session and its output intact.
  await app.press("id:scanlines-toggle");
  await app.waitUntil(() => !app.shows("id:scanlines-terminal"), {
    timeout: 5000,
  });
  expect(app.texts().some((text) => text.includes("REDTEST"))).toBe(true);
  await app.type("label:Terminal", `printf 'ALIVE%s' 'LINE'${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("ALIVELINE")),
    { timeout: 5000 },
  );
  await app.press("id:scanlines-toggle");
  await app.waitUntil(() => app.shows("id:scanlines-terminal"), {
    timeout: 5000,
  });

  const expectPalette = async (
    background: string,
    red: string,
    green: string,
  ) => {
    await app.waitUntil(
      () => app.viewStyle("id:terminal-surface")?.backgroundColor === hex(background),
      { timeout: 5000 },
    );
    expect(app.spanStyle("text:REDTEST").color).toBe(hex(red));
    expect(app.spanStyle("text:GREENTEST").color).toBe(hex(green));
  };

  await expectPalette(baseLight.term, baseLight["ansi-1"], baseLight["ansi-2"]);

  await app.press("id:theme-amber");
  await app.waitUntil(() => app.texts().includes("Amber CRT"), { timeout: 5000 });
  expect(app.texts()).not.toContain("Phosphor CRT");
  const amber = crtPalette("amber");
  await expectPalette(amber.background, amber.ansi[1], amber.ansi[2]);

  await app.press("id:theme-ice");
  await app.waitUntil(() => app.texts().includes("Ice CRT"), { timeout: 5000 });
  const ice = crtPalette("ice");
  await expectPalette(ice.background, ice.ansi[1], ice.ansi[2]);

  await app.press("id:theme-phosphor");
  await app.waitUntil(() => app.texts().includes("Phosphor CRT"), { timeout: 5000 });
  await expectPalette(baseLight.term, baseLight["ansi-1"], baseLight["ansi-2"]);

  const before = ptySize(app.texts());
  expect(before).not.toBe(null);
  await app.press("id:font-large");
  await app.waitUntil(
    () => {
      const next = ptySize(app.texts());
      return next !== null && (next.cols !== before!.cols || next.rows !== before!.rows);
    },
    { timeout: 5000 },
  );
  const after = ptySize(app.texts())!;
  expect(after.rows).toBeLessThan(before!.rows);

  await app.type("label:Terminal", `stty size${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes(`${after.rows} ${after.cols}`)),
    { timeout: 5000 },
  );
});
