import { expect, test } from "nsh/test";

import {
  DEFAULT_CONFIG,
  mergeConfig,
  parseConfigToml,
  updateConfigToml,
  validateShellSetting,
} from "./config";
import {
  findResolvedConflict,
  isReservedKeystroke,
  normalizeKeystroke,
  shortcutConflict,
  validateKeystroke,
} from "./shortcuts";

test("parses appearance, terminal behavior and [keys] settings", () => {
  const parsed = parseConfigToml(`theme = "ice"
[terminal]
font_size = 15
cursor_style = "bar"
copy_on_select = false
right_click_paste = false
shell = "/bin/zsh"

[appearance]
color_scheme = "light"

[keys]
new-tab = "ctrl+shift+n"
palette = "mod+k"
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides).toEqual({
    theme: "ice",
    fontSize: 15,
    cursorStyle: "bar",
    copyOnSelect: false,
    rightClickPaste: false,
    shell: "/bin/zsh",
    colorScheme: "light",
    shortcuts: { "new-tab": "ctrl+shift+n", palette: "mod+k" },
  });
  expect(
    mergeConfig(DEFAULT_CONFIG, parsed.overrides).shortcuts,
  ).toEqual({ "new-tab": "ctrl+shift+n", palette: "mod+k" });
});

test("rejects invalid new settings, reserved keys and shortcut conflicts", () => {
  const bad = parseConfigToml(`[appearance]
color_scheme = "auto"
[terminal]
cursor_style = "beam"
copy_on_select = "no"
shell = "../evil"
[keys]
new-tab = "ctrl+q"
split-right = "mod+t"
`);
  const keys = bad.errors.map((error) => error.key);
  expect(keys).toContain("appearance.color_scheme");
  expect(keys).toContain("terminal.cursor_style");
  expect(keys).toContain("terminal.copy_on_select");
  expect(keys).toContain("terminal.shell");
  expect(keys).toContain("keys.new-tab");
  expect(keys).toContain("keys.split-right");
  const conflict = bad.errors.find((error) => error.key === "keys.split-right");
  expect(conflict?.message).toContain("conflicts with new-tab");

  // Unknown action ids under [keys] stay reserved for forward compatibility.
  const unknown = parseConfigToml(`[keys]
future-action = "mod+u"
`);
  expect(unknown.errors).toEqual([]);
  expect(unknown.overrides.shortcuts).toEqual(undefined);
});

test("shortcut validation normalizes modifiers and enforces cross-platform rules", () => {
  expect(validateKeystroke("Ctrl+Shift+T")).toEqual({
    ok: true,
    value: "ctrl+shift+t",
  });
  expect(validateKeystroke("mod+k")).toEqual({ ok: true, value: "mod+k" });
  expect(validateKeystroke("mod+ctrl+k").ok).toBe(false);
  expect(validateKeystroke("shift+a").ok).toBe(false);
  expect(validateKeystroke("").ok).toBe(false);
  expect(normalizeKeystroke("shift+ctrl+alt+cmd+space")).toBe(
    "ctrl+alt+shift+cmd+space",
  );
  expect(isReservedKeystroke("ctrl+q", false)).not.toBe(null);
  expect(isReservedKeystroke("cmd+q", true)).not.toBe(null);
  expect(isReservedKeystroke("mod+t", false)).toBe(null);
  expect(isReservedKeystroke("mod+t", true)).toBe(null);
  expect(
    shortcutConflict({ "new-tab": "ctrl+shift+n" }, "new-tab", "ctrl+t", false),
  ).toBe(null);
  expect(
    shortcutConflict({}, "new-tab", "ctrl+shift+a", false),
  ).toBe("agent-pane");
  // `mod` expands per platform: on Apple, mod+t and cmd+t collide.
  expect(findResolvedConflict({ palette: "cmd+t" }, true)).toEqual({
    first: "new-tab",
    second: "palette",
  });
  expect(findResolvedConflict({ palette: "cmd+t" }, false)).toBe(null);
});

test("validateShellSetting accepts bare names and absolute paths", () => {
  expect(validateShellSetting("pwsh.exe")).toEqual({
    ok: true,
    value: "pwsh.exe",
  });
  expect(validateShellSetting("/bin/zsh")).toEqual({
    ok: true,
    value: "/bin/zsh",
  });
  expect(validateShellSetting("C:\\Windows\\System32\\cmd.exe")).toEqual({
    ok: true,
    value: "C:\\Windows\\System32\\cmd.exe",
  });
  expect(validateShellSetting("").ok).toBe(false);
  expect(validateShellSetting("../sh").ok).toBe(false);
  expect(validateShellSetting("bin/sh").ok).toBe(false);
  expect(validateShellSetting("/bin/../sh").ok).toBe(false);
  expect(validateShellSetting("/bin/sh; rm -rf /").ok).toBe(false);
  expect(validateShellSetting("bash -l").ok).toBe(false);
});

test("updateConfigToml updates scalars in place and preserves comments, CRLF and BOM", () => {
  const source =
    "\uFEFF# top\ntheme = \"amber\" # keep\nfont_size = 14\r\n[appearance]\r\nscanlines = true\r\n";
  const next = updateConfigToml(source, {
    appearance: { theme: "ice", scanlines: false, colorScheme: "dark" },
    terminal: { fontSize: 16, cursorStyle: "underline", copyOnSelect: false },
  });
  expect(next.startsWith("\uFEFF")).toBe(true);
  expect(next.includes("\r\n")).toBe(true);
  expect(next.replace(/\r\n/g, "")).not.toContain("\n");
  expect(next).toContain("# top\r\ntheme = \"ice\" # keep");
  expect(next).toContain("font_size = 16");
  expect(next).toContain("scanlines = false");
  expect(next).toContain("color_scheme = \"dark\"");
  expect(next).toContain("[terminal]\r\ncursor_style = \"underline\"\r\ncopy_on_select = false");
  const parsed = parseConfigToml(next);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides).toEqual({
    theme: "ice",
    scanlines: false,
    colorScheme: "dark",
    fontSize: 16,
    cursorStyle: "underline",
    copyOnSelect: false,
  });

  // null removes the key and falls back to the default.
  const removed = updateConfigToml(next, {
    terminal: { fontSize: null, cursorStyle: null },
  });
  expect(removed).not.toContain("font_size");
  expect(removed).not.toContain("cursor_style");
  expect(parseConfigToml(removed).overrides.fontSize).toBe(undefined);
});

test("updateConfigToml replaces [ai] and [keys] tables and round-trips", () => {
  const source = `# ai section
theme = "amber"

[ai]
provider = "openai"
model = "old"

[keybar]
visible = true
keys = ["esc"]

# tail comment
[terminal]
shell = "/bin/bash"
`;
  const next = updateConfigToml(
    source,
    {
      ai: {
        provider: "ollama",
        endpoint: "http://localhost:11434",
        model: "llama3",
        apiKeyEnv: null,
        ghostCompletion: true,
        explain: false,
        timeoutMs: 20000,
      },
      shortcuts: { "new-tab": "ctrl+shift+n", palette: "ctrl+alt+space" },
    },
    { appleKeys: false },
  );
  expect(next.match(/\[ai\]/g)?.length).toBe(1);
  expect(next.match(/\[keys\]/g)?.length).toBe(1);
  expect(next).toContain("# ai section");
  expect(next).toContain("# tail comment");
  expect(next).toContain("[keybar]\nvisible = true\nkeys = [\"esc\"]");
  const parsed = parseConfigToml(next, { appleKeys: false });
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.ai).toEqual({
    provider: "ollama",
    endpoint: "http://localhost:11434",
    model: "llama3",
    ghostCompletion: true,
    explain: false,
    timeoutMs: 20000,
  });
  expect(parsed.overrides.shortcuts).toEqual({
    "new-tab": "ctrl+shift+n",
    palette: "ctrl+alt+space",
  });
  expect(parsed.overrides.theme).toBe("amber");

  // Empty shortcuts remove the [keys] table; invalid patches throw.
  const cleared = updateConfigToml(next, { shortcuts: {} });
  expect(cleared).not.toContain("[keys]");
  expect(() => updateConfigToml("", { appearance: { theme: "Neon Theme" as never } })).toThrow(
    "theme must be a valid theme id",
  );
  expect(() =>
    updateConfigToml("", { shortcuts: { "new-tab": "ctrl+q" } }),
  ).toThrow("reserved");
  expect(() =>
    updateConfigToml("", {
      shortcuts: { "new-tab": "ctrl+t", "split-right": "mod+t" },
    }),
  ).toThrow("conflicts");
  expect(updateConfigToml("", { appearance: { colorScheme: "system" } })).toBe(
    `[appearance]\ncolor_scheme = "system"\n`,
  );
});
