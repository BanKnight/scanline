import { expect, test } from "nsh/test";

import {
  MAX_THEME_FILE_BYTES,
  MAX_THEME_LABEL_CHARS,
  normalizeThemeHex,
  parseThemeFile,
  sanitizeThemeLabel,
} from "./themeImport";

const BG = "#101820";
const ANSI = [
  "#000000",
  "#AA0000",
  "#00AA00",
  "#AA5500",
  "#0000AA",
  "#AA00AA",
  "#00AAAA",
  "#AAAAAA",
  "#555555",
  "#FF5555",
  "#55FF55",
  "#FFFF55",
  "#5555FF",
  "#FF55FF",
  "#55FFFF",
  "#FFFFFF",
];

function jsonTheme(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    name: "Ocean Night",
    background: BG,
    ansi: ANSI,
    ...overrides,
  });
}

test("normalizes hex and X11 rgb colors", () => {
  expect(normalizeThemeHex("#abc")).toBe("#AABBCC");
  expect(normalizeThemeHex(" #a1b2c3 ")).toBe("#A1B2C3");
  expect(normalizeThemeHex("rgb:f/80/0")).toBe("#FF8000");
  expect(normalizeThemeHex("rgb:ffff/0000/8080")).toBe("#FF0080");
  expect(normalizeThemeHex("rgb:12/34")).toBe(null);
  expect(normalizeThemeHex("#ggg")).toBe(null);
  expect(normalizeThemeHex("red")).toBe(null);
});

test("sanitizes and clips theme labels", () => {
  expect(sanitizeThemeLabel("  Ocean\t\u0007 Night  ")).toBe("Ocean Night");
  const long = sanitizeThemeLabel("X".repeat(200));
  expect(Array.from(long).length).toBe(MAX_THEME_LABEL_CHARS);
});

test("imports Scanline and nested JSON palettes and pins ANSI 0 to background", () => {
  const direct = parseThemeFile("ocean.json", jsonTheme());
  expect(direct.ok).toBe(true);
  if (direct.ok) {
    expect(direct.theme.label).toBe("Ocean Night");
    expect(direct.theme.palette.background).toBe(BG);
    // The source black differs; the terminal surface is always ansi-0.
    expect(direct.theme.palette.ansi[0]).toBe(BG);
    expect(direct.theme.palette.ansi[1]).toBe("#AA0000");
  }

  const nested = parseThemeFile(
    "nested.json",
    JSON.stringify({
      label: "Nested",
      palette: { background: "#000000", ansi: ANSI.map((c) => c.toLowerCase()) },
    }),
  );
  expect(nested.ok).toBe(true);
  if (nested.ok) {
    expect(nested.theme.label).toBe("Nested");
    expect(nested.theme.palette.ansi[1]).toBe("#AA0000");
    expect(nested.theme.palette.ansi[0]).toBe("#000000");
  }
});

test("imports Windows Terminal color scheme JSON and falls back to the file name", () => {
  const result = parseThemeFile(
    "Solar_Fire.json",
    JSON.stringify({
      name: "",
      background: "#002B36",
      black: "#073642",
      red: "#DC322F",
      green: "#859900",
      yellow: "#B58900",
      blue: "#268BD2",
      purple: "#D33682",
      cyan: "#2AA198",
      white: "#EEE8D5",
      brightBlack: "#002B36",
      brightRed: "#CB4B16",
      brightGreen: "#586E75",
      brightYellow: "#657B83",
      brightBlue: "#839496",
      brightPurple: "#6C71C4",
      brightCyan: "#93A1A1",
      brightWhite: "#FDF6E3",
    }),
  );
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.theme.label).toBe("Solar Fire");
    expect(result.theme.palette.background).toBe("#002B36");
    expect(result.theme.palette.ansi[5]).toBe("#D33682");
    expect(result.theme.palette.ansi[0]).toBe("#002B36");
  }
});

test("imports iTerm2 .itermcolors plists", () => {
  const dict = (key: string, r: number, g: number, b: number) =>
    `<key>${key}</key><dict><key>Red Component</key><real>${r}</real><key>Green Component</key><real>${g}</real><key>Blue Component</key><real>${b}</real></dict>`;
  let content =
    '<?xml version="1.0"?><plist version="1.0"><dict>' +
    dict("Background Color", 0.0625, 0.125, 0.25);
  for (let index = 0; index < 16; index += 1) {
    content += dict(`Ansi ${index} Color`, index / 16, 0.5, 1);
  }
  content += "</dict></plist>";
  const result = parseThemeFile("Forest.itermcolors", content);
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.theme.label).toBe("Forest");
    expect(result.theme.palette.background).toBe("#102040");
    expect(result.theme.palette.ansi[0]).toBe("#102040");
    expect(result.theme.palette.ansi[1]).toBe("#1080FF");
    expect(result.theme.palette.ansi[15]).toBe("#EF80FF");
  }
});

test("imports Xresources color0..15 and background entries", () => {
  const lines = [
    "! comment",
    "# another comment",
    "*.foreground: #FFFFFF",
    "URxvt*background: rgb:10/18/20",
  ];
  for (let index = 0; index < 16; index += 1) {
    lines.push(`*color${index}: ${index === 0 ? "#000000" : ANSI[index]}`);
  }
  const result = parseThemeFile(".Xresources", lines.join("\r\n"));
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.theme.label).toBe("Xresources");
    expect(result.theme.palette.background).toBe("#101820");
    expect(result.theme.palette.ansi[0]).toBe("#101820");
    expect(result.theme.palette.ansi[3]).toBe("#AA5500");
  }
});

test("rejects empty, oversized, unsupported, incomplete and invalid files", () => {
  const empty = parseThemeFile("x.json", "   \n");
  expect(empty).toEqual({ ok: false, error: "empty" });

  const large = parseThemeFile(
    "x.json",
    `{"name":"${"a".repeat(MAX_THEME_FILE_BYTES)}"}`,
  );
  expect(large).toEqual({ ok: false, error: "tooLarge" });

  expect(parseThemeFile("x.json", "{not json")).toEqual({
    ok: false,
    error: "unsupported",
  });
  expect(parseThemeFile("notes.txt", "just prose")).toEqual({
    ok: false,
    error: "unsupported",
  });
  expect(parseThemeFile("x.json", '{"name":"x"}')).toEqual({
    ok: false,
    error: "incomplete",
  });
  expect(
    parseThemeFile("x.json", jsonTheme({ ansi: ANSI.slice(0, 15) })),
  ).toEqual({ ok: false, error: "incomplete" });
  expect(
    parseThemeFile("x.json", jsonTheme({ ansi: ["bad", ...ANSI.slice(1)] })),
  ).toEqual({ ok: false, error: "invalidColor" });

  const badPlist =
    "<plist><dict><key>Background Color</key><dict>" +
    "<key>Red Component</key><real>2</real>" +
    "<key>Green Component</key><real>0</real>" +
    "<key>Blue Component</key><real>0</real>" +
    "</dict></dict></plist>";
  expect(parseThemeFile("bad.itermcolors", badPlist)).toEqual({
    ok: false,
    error: "invalidColor",
  });

  const incompleteX = "*background: #000000\n*color1: #FFFFFF\n";
  expect(parseThemeFile("bad.xrdb", incompleteX)).toEqual({
    ok: false,
    error: "incomplete",
  });
});
