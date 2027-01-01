import { expect, test } from "nsh/test";

import {
  DEFAULT_CONFIG,
  clonePluginSettings,
  mergeConfig,
  parseConfigToml,
  updatePluginSettingToml,
} from "./config";
import { appConfig, savePluginSetting, type ConfigStore } from "./runtime";

test("parses plugin settings tables with quoted owners, keys and scalar values", () => {
  const parsed = parseConfigToml(`
theme = "ice"

[plugin_settings."demo"]
autoSync = true
syncMode = "strict"
"nested.key" = "fast"
count = "42"

[plugin_settings.core]
enabled = false
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.pluginSettings).toEqual({
    demo: {
      autoSync: "true",
      syncMode: "strict",
      "nested.key": "fast",
      count: "42",
    },
    core: { enabled: "false" },
  });
  expect(mergeConfig(DEFAULT_CONFIG, parsed.overrides).pluginSettings).toEqual({
    demo: {
      autoSync: "true",
      syncMode: "strict",
      "nested.key": "fast",
      count: "42",
    },
    core: { enabled: "false" },
  });
});

test("plugin settings parser rejects malformed tables, keys and values", () => {
  const invalidHeader = parseConfigToml(`[plugin_settings."bad owner"]
x = "1"
`);
  expect(invalidHeader.errors.length).toBe(1);
  expect(invalidHeader.errors[0].message).toContain("invalid plugin settings table");

  const bareHeader = parseConfigToml(`[plugin_settings]
x = "1"
`);
  expect(bareHeader.errors.length).toBe(1);
  expect(bareHeader.errors[0].message).toContain("invalid plugin settings table");

  const badKey = parseConfigToml(`[plugin_settings."demo"]
bad key = "x"
`);
  expect(badKey.errors.length).toBe(1);
  expect(badKey.errors[0].message).toContain("invalid plugin setting key");

  const badValue = parseConfigToml(`[plugin_settings."demo"]
n = 42
`);
  expect(badValue.errors.length).toBe(1);
  expect(badValue.errors[0].message).toContain("expected a string or boolean");

  const unsafe = parseConfigToml(`[plugin_settings."demo"]
x = "a\\u0007b"
`);
  expect(unsafe.errors.length).toBe(1);
  expect(unsafe.errors[0].message).toContain("unsupported characters");

  const injected = parseConfigToml(`[plugin_settings."demo"]
x = "line1\\n[plugin_settings.\\"evil\\"]\\ny = \\"1\\""
`);
  expect(injected.errors.length).toBe(1);
  expect(injected.errors[0].message).toContain("unsupported characters");

  const huge = parseConfigToml(`[plugin_settings."demo"]
x = "${"a".repeat(4097)}"
`);
  expect(huge.errors.length).toBe(1);
  expect(huge.errors[0].message).toContain("4096");

  const lines: string[] = ['[plugin_settings."demo"]'];
  for (let i = 0; i < 33; i += 1) lines.push(`k${i} = "v"`);
  const tooMany = parseConfigToml(lines.join("\n"));
  expect(tooMany.errors.length).toBe(1);
  expect(tooMany.errors[0].message).toContain("too many plugin settings for demo");
});

test("mergeConfig clones and sanitizes persisted plugin settings", () => {
  const base = mergeConfig(DEFAULT_CONFIG, {
    pluginSettings: {
      demo: { mode: "strict" },
      "bad owner": { mode: "x" },
      core: { "bad key": "x", ok: "1" },
    },
  });
  expect(base.pluginSettings).toEqual({
    demo: { mode: "strict" },
    core: { ok: "1" },
  });
  const copy = clonePluginSettings(base.pluginSettings);
  copy.demo!.mode = "changed";
  expect(base.pluginSettings.demo!.mode).toBe("strict");
  expect(clonePluginSettings(undefined)).toEqual({});
  expect(
    clonePluginSettings({
      demo: { ok: 1 as unknown as string, fine: "yes", "bad key": "no" },
    }),
  ).toEqual({ demo: { fine: "yes" } });
});

test("updatePluginSettingToml appends, updates and deletes one setting", () => {
  const original = `# keep comment\r\ntheme = "ice"\r\n\r\n[keybar]\r\nvisible = true\r\n`;
  const appended = updatePluginSettingToml(original, "demo", "mode", "strict");
  expect(appended.startsWith("# keep comment\r\n")).toBe(true);
  expect(appended).toContain(
    `theme = "ice"\r\n\r\n[keybar]\r\nvisible = true\r\n\r\n[plugin_settings."demo"]\r\nmode = "strict"\r\n`,
  );
  const parsed = parseConfigToml(appended);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.pluginSettings).toEqual({ demo: { mode: "strict" } });

  const updated = updatePluginSettingToml(
    appended,
    "demo",
    "mode",
    "fast # not a comment",
  );
  expect(updated).toContain('mode = "fast # not a comment"');
  expect(updated.match(/\[plugin_settings\."demo"\]/g)?.length).toBe(1);
  expect(parseConfigToml(updated).overrides.pluginSettings).toEqual({
    demo: { mode: "fast # not a comment" },
  });

  const added = updatePluginSettingToml(updated, "demo", "nested.key", "42");
  expect(added).toContain('"nested.key" = "42"');
  expect(parseConfigToml(added).overrides.pluginSettings).toEqual({
    demo: { mode: "fast # not a comment", "nested.key": "42" },
  });

  const replaced = updatePluginSettingToml(
    added,
    "demo",
    "nested.key",
    "true",
  );
  expect(parseConfigToml(replaced).overrides.pluginSettings).toEqual({
    demo: { mode: "fast # not a comment", "nested.key": "true" },
  });

  const removed = updatePluginSettingToml(replaced, "demo", "nested.key", null);
  expect(removed).not.toContain("nested.key");
  expect(parseConfigToml(removed).overrides.pluginSettings).toEqual({
    demo: { mode: "fast # not a comment" },
  });

  const cleared = updatePluginSettingToml(removed, "demo", "mode", null);
  expect(cleared).not.toContain("[plugin_settings");
  expect(cleared).toContain('[keybar]\r\nvisible = true\r\n');
  expect(parseConfigToml(cleared).errors).toEqual([]);
});

test("updatePluginSettingToml preserves BOM and line endings and rejects bad input", () => {
  const fixed = updatePluginSettingToml(
    "﻿[plugin_settings.demo]\nold = \"1\"",
    "demo",
    "old",
    "2",
  );
  expect(fixed.startsWith("﻿")).toBe(true);
  expect(fixed).toBe("﻿[plugin_settings.demo]\nold = \"2\"");

  expect(() => updatePluginSettingToml("", "bad owner", "k", "v")).toThrow(
    "invalid plugin settings owner",
  );
  expect(() => updatePluginSettingToml("", "demo", "bad key", "v")).toThrow(
    "invalid plugin setting key",
  );
  expect(() => updatePluginSettingToml("", "demo", "k", "a\u0000b")).toThrow(
    "unsupported characters",
  );
  expect(() => updatePluginSettingToml("", "demo", "k", "a\u061cb")).toThrow(
    "unsupported characters",
  );
  expect(() => updatePluginSettingToml("", "demo", "k", "\ud83d")).toThrow(
    "unsupported characters",
  );
  expect(() =>
    updatePluginSettingToml("", "demo", "k", '"'.repeat(2500)),
  ).toThrow("too long to save");
  const emoji = updatePluginSettingToml("", "demo", "k", "hi 😀");
  expect(parseConfigToml(emoji).overrides.pluginSettings).toEqual({
    demo: { k: "hi 😀" },
  });
  expect(() =>
    updatePluginSettingToml(
      "",
      "demo",
      "k",
      'line1\n[plugin_settings."evil"]\ny = "1"',
    ),
  ).toThrow("unsupported characters");
  expect(() =>
    updatePluginSettingToml("", "demo", 'x" = "1"\nevil"', "v"),
  ).toThrow("invalid plugin setting key");
  expect(() =>
    updatePluginSettingToml("", 'demo"]\n[evil', "k", "v"),
  ).toThrow("invalid plugin settings owner");
  expect(() =>
    updatePluginSettingToml("", "demo", "k", "x".repeat(4097)),
  ).toThrow("exceeds 4096");
  // Deleting a missing key leaves the source untouched.
  const untouched = "# nothing here\n";
  expect(updatePluginSettingToml(untouched, "demo", "missing", null)).toBe(
    untouched,
  );
});

test("savePluginSetting writes, applies and removes values via scanline.toml", async () => {
  let stored: string | null = `theme = "ice"\n# keep me\n`;
  const store: ConfigStore = {
    read: async () => stored,
    write: async (_path, text) => {
      stored = text;
    },
  };
  try {
    appConfig.set({ ...DEFAULT_CONFIG, pluginSettings: {} });
    const saved = await savePluginSetting("demo", "syncMode", "strict", {
      path: "/virtual/scanline.toml",
      store,
    });
    expect(saved).toEqual({ ok: true });
    expect(stored).toContain("# keep me");
    expect(stored).toContain('[plugin_settings."demo"]');
    expect(parseConfigToml(stored).overrides.pluginSettings).toEqual({
      demo: { syncMode: "strict" },
    });
    expect(appConfig().pluginSettings).toEqual({
      demo: { syncMode: "strict" },
    });

    const added = await savePluginSetting("demo", "autoSync", "true", {
      path: "/virtual/scanline.toml",
      store,
    });
    expect(added).toEqual({ ok: true });
    expect(appConfig().pluginSettings).toEqual({
      demo: { syncMode: "strict", autoSync: "true" },
    });

    const removed = await savePluginSetting("demo", "syncMode", null, {
      path: "/virtual/scanline.toml",
      store,
    });
    expect(removed).toEqual({ ok: true });
    expect(appConfig().pluginSettings).toEqual({
      demo: { autoSync: "true" },
    });

    const cleared = await savePluginSetting("demo", "autoSync", null, {
      path: "/virtual/scanline.toml",
      store,
    });
    expect(cleared).toEqual({ ok: true });
    expect(appConfig().pluginSettings).toEqual({});
  } finally {
    appConfig.set({ ...DEFAULT_CONFIG });
  }
});

test("savePluginSetting refuses unavailable paths, invalid files and write errors", async () => {
  expect(await savePluginSetting("demo", "k", "v", { path: null })).toEqual({
    ok: false,
    error: "config path unavailable",
  });
  let writes = 0;
  const invalid = await savePluginSetting("demo", "k", "v", {
    path: "/virtual/scanline.toml",
    store: {
      read: async () => `scrollback = "huge"\n`,
      write: async () => {
        writes += 1;
      },
    },
    apply: false,
  });
  expect(invalid.ok).toBe(false);
  expect(invalid.error).toContain("errors");
  expect(writes).toBe(0);
  const failed = await savePluginSetting("demo", "k", "v", {
    path: "/virtual/scanline.toml",
    store: {
      read: async () => null,
      write: async () => {
        throw new Error("disk full\u0007\nline2");
      },
    },
    apply: false,
  });
  expect(failed).toEqual({ ok: false, error: "disk full line2" });
});
