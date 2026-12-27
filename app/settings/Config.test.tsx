import { expect, test } from "nsh/test";

import { DEFAULT_CONFIG, mergeConfig, parseConfigToml } from "./config";

test("parses flat and grouped keys with comments and quoting", () => {
  const parsed = parseConfigToml(`
# Scanline settings
theme = "amber" # trailing comment
font_family = "JetBrains Mono, 'Noto Sans Mono'" # # inside string
font_size = 14
line_height = 20
scrollback = 5_000

[terminal]
font_family = 'Fira Code'
font_size = 15.5
line_height = 22

[appearance]
theme = "ice"
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides).toEqual({
    theme: "ice",
    fontFamily: "Fira Code",
    fontSize: 15.5,
    lineHeight: 22,
    scrollback: 5000,
  });
});

test("ignores unknown keys and tables for forward compatibility", () => {
  const parsed = parseConfigToml(`
theme = "phosphor"
shell = { program = "/bin/zsh", args = ["-l"] }

[future]
widgets = [1, 2, 3]
enabled = true
unknown = { nested = "ok" }
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides).toEqual({ theme: "phosphor" });
});

test("reports every invalid line with its line number and key", () => {
  const parsed = parseConfigToml(`theme = "neon"
font_size = 200
line_height = "tall"
scrollback = 12.5
font_family = ""
bad line
[[array]]
font_size = 1_000_000_000_000_000_000_000
`);
  expect(parsed.errors.map((error) => [error.line, error.key ?? null])).toEqual([
    [1, "theme"],
    [2, "font_size"],
    [3, "line_height"],
    [4, "scrollback"],
    [5, "font_family"],
    [6, null],
    [7, null],
    [8, "font_size"],
  ]);
  expect(parsed.errors[0].message).toContain("unknown theme");
});

test("rejects unterminated or trailing-character strings and bad escapes", () => {
  const parsed = parseConfigToml(`[appearance]
theme = "amber" extra
[terminal]
font_family = "unterminated
[appearance]
theme = "\\q"
`);
  expect(parsed.errors.length).toBe(3);
  expect(parsed.errors[0].key).toBe("appearance.theme");
});

test("mergeConfig resets omitted keys to defaults", () => {
  const base = mergeConfig(DEFAULT_CONFIG, { theme: "amber", fontSize: 16 });
  expect(base).toEqual({
    theme: "amber",
    fontFamily: null,
    fontSize: 16,
    lineHeight: null,
    scrollback: null,
  });
  const next = mergeConfig(DEFAULT_CONFIG, { theme: "ice" });
  expect(next).toEqual({
    theme: "ice",
    fontFamily: null,
    fontSize: null,
    lineHeight: null,
    scrollback: null,
  });
  // DEFAULT_CONFIG is never mutated by merges.
  expect(DEFAULT_CONFIG.fontSize).toBe(null);
});

test("bounds lines, line length and error count", () => {
  const long = parseConfigToml(`theme = "${"a".repeat(5000)}"\n`);
  expect(long.errors.length).toBe(1);
  expect(long.errors[0].line).toBe(1);
  expect(long.errors[0].message).toContain("too long");

  const many = parseConfigToml("bad\n".repeat(2001));
  expect(many.errors.length).toBe(1);
  expect(many.errors[0].line).toBe(2001);
  expect(many.errors[0].message).toContain("too many lines");

  const noisy = parseConfigToml("bad\n".repeat(100));
  expect(noisy.errors.length).toBe(51);
  expect(noisy.errors[50].message).toContain("truncated");
});

test("keeps control and bidi characters out of error messages", () => {
  const parsed = parseConfigToml('theme = "\\u001b]0;spoof\\u0007"\n');
  expect(parsed.errors.length).toBe(1);
  expect(parsed.errors[0].message).toContain("unknown theme");
  expect(parsed.errors[0].message.includes("\x1b")).toBe(false);
  expect(parsed.errors[0].message.includes("\x07")).toBe(false);

  const font = parseConfigToml('font_family = "Mono\\u202eevil"\n');
  expect(font.errors.length).toBe(1);
  expect(font.errors[0].key).toBe("font_family");
});

test("sanitizes unknown escapes and does not count a trailing newline as a line", () => {
  const NL = String.fromCharCode(10);
  const BS = String.fromCharCode(92);
  for (const bad of [String.fromCharCode(0x1b), String.fromCharCode(0x202e)]) {
    const parsed = parseConfigToml(`font_family = "${BS}${bad}"${NL}`);
    expect(parsed.errors.length).toBe(1);
    expect(parsed.errors[0].key).toBe("font_family");
    expect(parsed.errors[0].message).toContain("unknown escape");
    expect(parsed.errors[0].message.includes(bad)).toBe(false);
  }

  const lines = (count: number) => Array.from({ length: count }, () => "x = 1").join(NL);
  expect(parseConfigToml(`${lines(2000)}${NL}`).errors).toEqual([]);
  expect(parseConfigToml(lines(2000)).errors).toEqual([]);
  const over = parseConfigToml(lines(2001));
  expect(over.errors.length).toBe(1);
  expect(over.errors[0].line).toBe(2001);
});
