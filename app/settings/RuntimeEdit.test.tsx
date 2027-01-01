import { expect, test } from "nsh/test";

import { DEFAULT_CONFIG, parseConfigToml } from "./config";
import { appConfig, saveConfigPatch, type ConfigStore } from "./runtime";

test("saveConfigPatch writes, validates and applies the live config", async () => {
  let stored: string | null = `theme = "ice"\n# keep me\n`;
  let written = "";
  const store: ConfigStore = {
    read: async () => stored,
    write: async (_path, text) => {
      written = text;
      stored = text;
    },
  };
  try {
    appConfig.set({ ...DEFAULT_CONFIG });
    const result = await saveConfigPatch(
      {
        appearance: { theme: "amber", colorScheme: "dark" },
        terminal: { copyOnSelect: false, shell: "/bin/zsh" },
        ai: {
          provider: "ollama",
          endpoint: null,
          model: "llama3",
          apiKeyEnv: null,
          ghostCompletion: true,
          explain: true,
          timeoutMs: 20000,
        },
        shortcuts: { "new-tab": "ctrl+shift+n" },
      },
      { path: "/virtual/scanline.toml", store },
    );
    expect(result).toEqual({ ok: true });
    expect(written).toContain("# keep me");
    expect(parseConfigToml(written).errors).toEqual([]);
    expect(appConfig()).toEqual({
      ...DEFAULT_CONFIG,
      theme: "amber",
      colorScheme: "dark",
      copyOnSelect: false,
      shell: "/bin/zsh",
      ai: {
        provider: "ollama",
        endpoint: null,
        model: "llama3",
        apiKeyEnv: null,
        ghostCompletion: true,
        explain: true,
        timeoutMs: 20000,
      },
      shortcuts: { "new-tab": "ctrl+shift+n" },
    });
  } finally {
    appConfig.set({ ...DEFAULT_CONFIG });
  }
});

test("saveConfigPatch refuses unknown paths, invalid files, bad patches and write errors", async () => {
  expect(
    await saveConfigPatch({ appearance: { theme: "ice" } }, { path: null }),
  ).toEqual({ ok: false, error: "config path unavailable" });

  let writes = 0;
  const invalid = await saveConfigPatch(
    { appearance: { theme: "ice" } },
    {
      path: "/virtual/scanline.toml",
      store: {
        read: async () => `scrollback = "huge"\n`,
        write: async () => {
          writes += 1;
        },
      },
      apply: false,
    },
  );
  expect(invalid.ok).toBe(false);
  expect(invalid.error).toContain("errors");
  expect(writes).toBe(0);

  const badPatch = await saveConfigPatch(
    { appearance: { theme: "Neon Theme" as never } },
    {
      path: "/virtual/scanline.toml",
      store: {
        read: async () => null,
        write: async () => {
          writes += 1;
        },
      },
      apply: false,
    },
  );
  expect(badPatch.ok).toBe(false);
  expect(badPatch.error).toContain("theme must be a valid theme id");
  expect(writes).toBe(0);

  const failed = await saveConfigPatch(
    { terminal: { fontSize: 16 } },
    {
      path: "/virtual/scanline.toml",
      store: {
        read: async () => null,
        write: async () => {
          throw new Error("disk full\u0007\nline2");
        },
      },
      apply: false,
    },
  );
  expect(failed).toEqual({ ok: false, error: "disk full line2" });
});

test("saveConfigPatch serializes concurrent patches without lost updates", async () => {
  let stored = "";
  const order: string[] = [];
  const store: ConfigStore = {
    read: async () => {
      order.push("read");
      await Promise.resolve();
      return stored;
    },
    write: async (_path, text) => {
      order.push("write");
      stored = text;
    },
  };
  const first = saveConfigPatch(
    { shortcuts: { "new-tab": "ctrl+shift+n" } },
    { path: "/virtual/scanline.toml", store, apply: false },
  );
  const second = saveConfigPatch(
    { terminal: { cursorStyle: "bar" } },
    { path: "/virtual/scanline.toml", store, apply: false },
  );
  expect(await Promise.all([first, second])).toEqual([
    { ok: true },
    { ok: true },
  ]);
  expect(order).toEqual(["read", "write", "read", "write"]);
  const parsed = parseConfigToml(stored);
  expect(parsed.overrides.shortcuts).toEqual({ "new-tab": "ctrl+shift+n" });
  expect(parsed.overrides.cursorStyle).toBe("bar");
});
