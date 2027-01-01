import { expect, test } from "nsh/test";

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_CONFIG,
  DEFAULT_KEYBAR_CONFIG,
  DEFAULT_KEYBAR_KEYS,
  KEYBAR_KEY_IDS,
  KEYBAR_MAX_KEYS,
  VI_KEYBAR_KEYS,
  keybarPresetFor,
  mergeConfig,
  parseConfigToml,
  parseSnippetParams,
  renderSnippet,
  updateConfigToml,
  updateKeybarToml,
} from "./config";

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

test("parses scanlines in flat or appearance form and defaults to on", () => {
  expect(DEFAULT_CONFIG.scanlines).toBe(true);
  const grouped = parseConfigToml(`[appearance]
scanlines = false
`);
  expect(grouped.errors).toEqual([]);
  expect(grouped.overrides).toEqual({ scanlines: false });
  const flat = parseConfigToml(`scanlines = true\n`);
  expect(flat.errors).toEqual([]);
  expect(flat.overrides).toEqual({ scanlines: true });
  const invalid = parseConfigToml(`[appearance]\nscanlines = "yes"\n`);
  expect(invalid.errors.length).toBe(1);
  expect(invalid.errors[0].key).toBe("appearance.scanlines");
  expect(invalid.errors[0].message).toContain("expected true or false");
  expect(mergeConfig(DEFAULT_CONFIG, { scanlines: false }).scanlines).toBe(false);
  expect(mergeConfig(DEFAULT_CONFIG, {}).scanlines).toBe(true);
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
  const parsed = parseConfigToml(`theme = "Neon Theme"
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
  expect(parsed.errors[0].message).toContain("invalid theme name");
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
    ...DEFAULT_CONFIG,
    theme: "amber",
    fontSize: 16,
  });
  const next = mergeConfig(DEFAULT_CONFIG, { theme: "ice" });
  expect(next).toEqual({
    ...DEFAULT_CONFIG,
    theme: "ice",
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
  expect(parsed.errors[0].message).toContain("invalid theme name");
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

test("parses [ai] provider settings and toggles", () => {
  const parsed = parseConfigToml(`
[ai]
provider = "ollama"
model = "llama3.2"
ghost_completion = false
timeout_ms = 5000
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.ai).toEqual({
    provider: "ollama",
    model: "llama3.2",
    ghostCompletion: false,
    timeoutMs: 5000,
  });
  const merged = mergeConfig(DEFAULT_CONFIG, parsed.overrides);
  expect(merged.ai).toEqual({
    ...DEFAULT_AI_CONFIG,
    provider: "ollama",
    model: "llama3.2",
    ghostCompletion: false,
    timeoutMs: 5000,
  });

  const keyed = parseConfigToml(`
[ai]
provider = "openai"
model = "gpt-4o-mini"
endpoint = "https://api.openai.com/v1"
api_key_env = "SCANLINE_OPENAI_API_KEY"
explain = false
`);
  expect(keyed.errors).toEqual([]);
  expect(keyed.overrides.ai?.apiKeyEnv).toBe("SCANLINE_OPENAI_API_KEY");
  expect(keyed.overrides.ai?.endpoint).toBe("https://api.openai.com/v1");

  // Custom remote hosts are not in the built-in network capability allowlist;
  // provider/host and provider/key-env mismatches are rejected too.
  const proxy = parseConfigToml(`
[ai]
provider = "openai"
model = "gpt-4o-mini"
endpoint = "https://proxy.example/v1"
api_key_env = "ANTHROPIC_API_KEY"
`);
  expect(proxy.errors.map((error) => error.key).sort()).toEqual([
    "ai.api_key_env",
    "ai.endpoint",
  ]);
  expect(proxy.errors.map((error) => error.message).join("\n")).toContain(
    "not allowed",
  );
  const crossHost = parseConfigToml(`
[ai]
provider = "openai"
model = "gpt-4o-mini"
endpoint = "https://api.anthropic.com"
`);
  expect(crossHost.errors.length).toBe(1);
  expect(crossHost.errors[0].key).toBe("ai.endpoint");

  const local = parseConfigToml(`
[ai]
provider = "openai"
model = "local"
endpoint = "http://localhost:11434/v1"
`);
  expect(local.errors).toEqual([]);
});

test("[ai] rejects unknown providers, bad keys, unsafe endpoints and inconsistent fields", () => {
  const bad = parseConfigToml(`
[ai]
provider = "gemini"
model = "x"
endpoint = "http://remote.example/v1"
api_key_env = "MY_SECRET_KEY"
timeout_ms = 200
api_key_env = "OPENAI_API_KEY"
`);
  expect(bad.errors.map((error) => error.line).sort((a, b) => a - b)).toEqual([
    3, 4, 5, 6, 7,
  ]);
  const byLine = new Map(bad.errors.map((error) => [error.line, error]));
  expect(byLine.get(3)?.message).toContain("unknown provider");
  expect(byLine.get(4)?.key).toBe("ai.provider");
  expect(byLine.get(5)?.message).toContain("plain http");
  expect(byLine.get(6)?.message).toContain("api_key_env must be one of");
  expect(byLine.get(7)?.message).toContain("timeout_ms");

  const noModel = parseConfigToml(`[ai]\nprovider = "ollama"\n`);
  expect(noModel.errors.length).toBe(1);
  expect(noModel.errors[0].key).toBe("ai.model");

  const anthropic = parseConfigToml(`[ai]\nprovider = "anthropic"\nmodel = "claude"\n`);
  expect(anthropic.errors.length).toBe(1);
  expect(anthropic.errors[0].key).toBe("ai.api_key_env");

  const orphan = parseConfigToml(`[ai]\nmodel = "m"\n`);
  expect(orphan.errors.length).toBe(1);
  expect(orphan.errors[0].key).toBe("ai.provider");

  const query = parseConfigToml(
    `[ai]\nprovider = "ollama"\nmodel = "m"\nendpoint = "https://x.test/api?token=1"\n`,
  );
  expect(query.errors.length).toBe(1);
  expect(query.errors[0].key).toBe("ai.endpoint");
});

test("parses parameterized snippets, defaults and merges repeated sections", () => {
  const parsed = parseConfigToml(`
[snippets.greet]
name = "Greet user"
command = "echo hi {{target}}"

[snippets.greet]
command = "echo hello {{name}}"
name = "Greet user"

[snippets.logs]
name = "Tail logs"
command = "tail -n {{lines}} {{file}}"
lines = "100"
file = "app.log"
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.snippets).toEqual([
    {
      id: "greet",
      name: "Greet user",
      command: "echo hello {{name}}",
      defaults: {},
    },
    {
      id: "logs",
      name: "Tail logs",
      command: "tail -n {{lines}} {{file}}",
      defaults: { lines: "100", file: "app.log" },
    },
  ]);
});

test("snippet validation rejects missing command, unknown defaults and bad templates", () => {
  const parsed = parseConfigToml(`
[snippets.missing]
name = "No command"

[snippets.unknown]
name = "Unknown default"
command = "echo {{a}}"
b = "x"

[snippets.broken]
command = "echo {{a}"

[snippets.huge]
command = "echo {{a}}"
a = "${"x".repeat(201)}"
`);
  const byKey = new Map(parsed.errors.map((error) => [error.key, error]));
  expect(byKey.get("snippets.missing.command")?.message).toContain("required");
  expect(byKey.get("snippets.unknown.b")?.message).toContain("unknown parameter");
  expect(byKey.get("snippets.broken.command")?.message).toContain("invalid snippet");
  expect(byKey.get("snippets.huge.a")?.message).toContain("at most 200");
});

test("snippet helpers reject reserved prototype names and inherited defaults", () => {
  expect(parseSnippetParams("echo {{__proto__}}").ok).toBe(false);
  expect(parseSnippetParams("echo {{constructor}}").ok).toBe(false);
  expect(parseSnippetParams("echo {{prototype}}").ok).toBe(false);
  const reservedKey = parseConfigToml(`
[snippets.bad]
name = "Bad"
command = "echo hi"
__proto__ = "x"
`);
  expect(reservedKey.errors.length).toBeGreaterThan(0);
  const reservedId = parseConfigToml(`
[snippets.__proto__]
command = "echo hi"
`);
  expect(reservedId.errors.length).toBeGreaterThan(0);
  const inherited = Object.create({ a: "INHERITED" }) as Record<string, string>;
  expect(
    renderSnippet(
      {
        id: "s",
        name: "S",
        command: "echo {{a}}",
        defaults: inherited,
      },
      {},
    ),
  ).toBe("echo {{a}}");
});

test("snippet helpers extract unique params and render defaults", () => {
  expect(parseSnippetParams("echo {{a}} {{ b }} {{a}}")).toEqual({
    ok: true,
    value: ["a", "b"],
  });
  expect(parseSnippetParams("echo {{a").ok).toBe(false);
  expect(
    renderSnippet(
      {
        id: "s",
        name: "S",
        command: "echo {{a}} {{b}} {{c}}",
        defaults: { b: "B" },
      },
      { a: "A" },
    ),
  ).toBe("echo A B {{c}}");
});

test("mergeConfig merges AI fields and replaces snippets", () => {
  const base = mergeConfig(DEFAULT_CONFIG, {
    theme: "amber",
    ai: { provider: "ollama", model: "m", timeoutMs: 5000 },
    snippets: [{ id: "a", name: "A", command: "ls", defaults: {} }],
  });
  // A later partial merge keeps earlier AI fields not mentioned.
  const next = mergeConfig(base, { ai: { ghostCompletion: false } });
  expect(next.ai).toEqual({
    ...DEFAULT_AI_CONFIG,
    provider: "ollama",
    model: "m",
    timeoutMs: 5000,
    ghostCompletion: false,
  });
  expect(next.snippets).toEqual(base.snippets);
  const replaced = mergeConfig(next, { snippets: [] });
  expect(replaced.snippets).toEqual([]);
  expect(DEFAULT_CONFIG.ai).toEqual(DEFAULT_AI_CONFIG);
});

test("snippet defaults table can seed name and command parameters", () => {
  const parsed = parseConfigToml(`
[snippets.run]
name = "Run helper"
command = "echo {{command}} {{name}}"

[snippets.run.defaults]
name = "alice"
command = "ls -la"
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.snippets).toEqual([
    {
      id: "run",
      name: "Run helper",
      command: "echo {{command}} {{name}}",
      defaults: { name: "alice", command: "ls -la" },
    },
  ]);
});

test("keybar table configures visibility and key order with defaults", () => {
  expect(DEFAULT_CONFIG.keybar).toEqual(DEFAULT_KEYBAR_CONFIG);
  expect(DEFAULT_CONFIG.keybar.visible).toBe(true);
  expect(DEFAULT_CONFIG.keybar.keys).toEqual(DEFAULT_KEYBAR_KEYS);
  expect(DEFAULT_CONFIG.keybar.keys.length).toBe(9);
  expect(keybarPresetFor(DEFAULT_KEYBAR_KEYS)).toBe("default");
  expect(keybarPresetFor(VI_KEYBAR_KEYS)).toBe("vi");
  expect(keybarPresetFor(["esc", "h", "j", "k", "l"])).toBe("custom");
  expect(KEYBAR_KEY_IDS).toContain("h");
  expect(KEYBAR_KEY_IDS).toContain("pgdn");

  const parsed = parseConfigToml(`
[keybar]
visible = false
keys = ["ctrl", "esc", "pipe", "up"]
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides).toEqual({
    keybar: { visible: false, keys: ["ctrl", "esc", "pipe", "up"] },
  });
  const merged = mergeConfig(DEFAULT_CONFIG, parsed.overrides);
  expect(merged.keybar.visible).toBe(false);
  expect(merged.keybar.keys).toEqual(["ctrl", "esc", "pipe", "up"]);
  // A partial merge keeps the other keybar field and does not alias defaults.
  const visibleOnly = mergeConfig(DEFAULT_CONFIG, { keybar: { visible: false } });
  expect(visibleOnly.keybar.keys).toEqual(DEFAULT_KEYBAR_KEYS);
  expect(visibleOnly.keybar.keys).not.toBe(DEFAULT_CONFIG.keybar.keys);
  const keysOnly = mergeConfig(DEFAULT_CONFIG, { keybar: { keys: ["esc"] } });
  expect(keysOnly.keybar.visible).toBe(true);
  expect(keysOnly.keybar.keys).toEqual(["esc"]);
  expect(mergeConfig(DEFAULT_CONFIG, {}).keybar).toEqual(DEFAULT_CONFIG.keybar);
});

test("keybar table rejects invalid values with qualified errors", () => {
  const cases: Array<[string, string, string]> = [
    [`[keybar]\nvisible = "yes"\n`, "keybar.visible", "expected true or false"],
    [`[keybar]\nkeys = "esc"\n`, "keybar.keys", "expected an array of key names"],
    [`[keybar]\nkeys = []\n`, "keybar.keys", "at least one key is required"],
    [`[keybar]\nkeys = ["esc", "esc"]\n`, "keybar.keys", "duplicate key esc"],
    [`[keybar]\nkeys = ["esc", "bogus"]\n`, "keybar.keys", "unknown key"],
    [`[keybar]\nkeys = [esc]\n`, "keybar.keys", "expected a key name string"],
    [`[keybar]\nkeys = [1]\n`, "keybar.keys", "expected a key name string"],
    [`[keybar]\nkeys = ["esc",]\n`, "keybar.keys", "trailing comma"],
    [`[keybar]\nkeys = ["esc"] # note\n`, "keybar.keys", ""],
  ];
  for (const [text, key, message] of cases) {
    const parsed = parseConfigToml(text);
    if (key === "keybar.keys" && message === "") {
      // Trailing comments after a key array are stripped before parsing.
      expect(parsed.errors).toEqual([]);
      expect(parsed.overrides.keybar?.keys).toEqual(["esc"]);
      continue;
    }
    expect(parsed.errors.length).toBe(1);
    expect(parsed.errors[0].key).toBe(key);
    expect(parsed.errors[0].message).toContain(message);
  }
  // The count limit is checked before duplicate-id validation.
  const many = parseConfigToml(
    `[keybar]\nkeys = [${Array.from({ length: 13 }, () => '"esc"').join(", ")}]\n`,
  );
  expect(many.errors[0].key).toBe("keybar.keys");
  expect(many.errors[0].message).toContain("too many keys");
});


test("updateKeybarToml rewrites only the keybar table and round-trips", () => {
  const source = `# top
theme = "amber"

[appearance]
scanlines = false

[snippets.demo]
name = "Demo"
command = "echo hi"
`;
  const next = updateKeybarToml(source, {
    visible: false,
    keys: ["ctrl", "esc"],
  });
  expect(next).toContain("# top\ntheme = \"amber\"");
  expect(next).toContain("[appearance]\nscanlines = false");
  expect(next).toContain("[snippets.demo]");
  expect(next).toContain(`[keybar]\nvisible = false\nkeys = ["ctrl", "esc"]`);
  const parsed = parseConfigToml(next);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.keybar).toEqual({
    visible: false,
    keys: ["ctrl", "esc"],
  });

  const replaced = updateKeybarToml(next, {
    visible: true,
    keys: ["esc", "pipe"],
  });
  expect(replaced.match(/\[keybar\]/g)?.length).toBe(1);
  expect(parseConfigToml(replaced).overrides.keybar).toEqual({
    visible: true,
    keys: ["esc", "pipe"],
  });

  // Replacing a table in the middle preserves the following table and the
  // comment before it.
  const middle = `# before
theme = "ice"

[keybar]
visible = true
keys = ["esc"]

[ai]
provider = "ollama"
`;
  const midNext = updateKeybarToml(middle, {
    visible: false,
    keys: ["tab"],
  });
  expect(midNext).toContain("# before");
  expect(midNext).toContain("[ai]\nprovider = \"ollama\"");
  expect(parseConfigToml(midNext).overrides.ai).toEqual({
    provider: "ollama",
  });

  // CRLF and a BOM survive a rewrite.
  const crlf = "\uFEFFtheme = \"amber\"\r\n[keybar]\r\nvisible = true\r\nkeys = [\"esc\"]\r\n";
  const crlfNext = updateKeybarToml(crlf, {
    visible: false,
    keys: ["ctrl"],
  });
  expect(crlfNext.startsWith("\uFEFF")).toBe(true);
  expect(crlfNext.includes("\r\n")).toBe(true);
  expect(crlfNext.replace(/\r\n/g, "")).not.toContain("\n");
  expect(parseConfigToml(crlfNext).overrides.keybar).toEqual({
    visible: false,
    keys: ["ctrl"],
  });

  expect(updateKeybarToml("", { visible: true, keys: ["esc"] })).toBe(
    `[keybar]\nvisible = true\nkeys = ["esc"]\n`,
  );

  expect(() => updateKeybarToml("", { visible: true, keys: [] })).toThrow(
    `1..${KEYBAR_MAX_KEYS}`,
  );
  expect(() =>
    updateKeybarToml("", { visible: true, keys: ["esc", "esc"] }),
  ).toThrow("duplicate");
  expect(() =>
    updateKeybarToml("", { visible: true, keys: ["bogus" as never] }),
  ).toThrow("unknown");
  expect(() =>
    updateKeybarToml("", { visible: "yes" as never, keys: ["esc"] }),
  ).toThrow("true or false");
  expect(() =>
    updateKeybarToml("", {
      visible: true,
      keys: Array.from({ length: KEYBAR_MAX_KEYS + 1 }, () => "esc"),
    }),
  ).toThrow(`1..${KEYBAR_MAX_KEYS}`);
});

test("parses and updates the SFTP dual-pane terminal setting", () => {
  expect(DEFAULT_CONFIG.dualPane).toBe(false);
  const parsed = parseConfigToml(`[terminal]\ndual_pane = true\n`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.dualPane).toBe(true);
  expect(mergeConfig(DEFAULT_CONFIG, parsed.overrides).dualPane).toBe(true);
  const bad = parseConfigToml(`[terminal]\ndual_pane = "yes"\n`);
  expect(bad.errors.length).toBeGreaterThan(0);

  const updated = updateConfigToml("", { terminal: { dualPane: true } });
  expect(updated).toContain("[terminal]");
  expect(updated).toContain("dual_pane = true");
  const roundTrip = parseConfigToml(updated);
  expect(roundTrip.errors).toEqual([]);
  expect(mergeConfig(DEFAULT_CONFIG, roundTrip.overrides).dualPane).toBe(true);
  const cleared = updateConfigToml(updated, { terminal: { dualPane: false } });
  expect(mergeConfig(DEFAULT_CONFIG, parseConfigToml(cleared).overrides).dualPane).toBe(
    false,
  );
});
