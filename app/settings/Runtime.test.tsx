import { expect, test } from "nsh/test";

import { DEFAULT_CONFIG, parseConfigToml } from "./config";
import {
  appConfig,
  appConfigErrors,
  CONFIG_MAX_BYTES,
  configReady,
  saveKeybarConfig,
  startSettingsWith,
  validateConfigFile,
  type ConfigStore,
} from "./runtime";

const NL = String.fromCharCode(10);
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test("applies scanline.toml edits live and keeps the last valid config", async () => {
  let text: string | null = null;
  let poll: (() => void) | null = null;
  let cancelled = false;
  const originalWarn = console.warn;
  console.warn = () => {};
  const stop = startSettingsWith({
    path: "/virtual/scanline.toml",
    read: async () => text,
    schedule: (fn) => {
      poll = fn;
      return () => {
        cancelled = true;
        poll = null;
      };
    },
  });
  try {
    await flush();
    expect(appConfig()).toEqual(DEFAULT_CONFIG);
    expect(appConfigErrors()).toEqual([]);
    expect(poll).not.toBe(null);

    text = `theme = "amber"${NL}font_size = 18${NL}scrollback = 500${NL}[appearance]${NL}scanlines = false${NL}`;
    const trigger = poll!;
    trigger();
    await flush();
    expect(appConfig()).toEqual({
      ...DEFAULT_CONFIG,
      theme: "amber",
      scanlines: false,
      fontSize: 18,
      scrollback: 500,
    });
    expect(appConfigErrors()).toEqual([]);

    text = `theme = "amber"${NL}font_size = "huge"${NL}`;
    trigger();
    await flush();
    expect(appConfig().theme).toBe("amber");
    expect(appConfig().scanlines).toBe(false);
    expect(appConfig().fontSize).toBe(18);
    expect(appConfigErrors().length).toBe(1);
    expect(appConfigErrors()[0].line).toBe(2);
    expect(appConfigErrors()[0].key).toBe("font_size");

    text = null;
    trigger();
    await flush();
    expect(appConfig()).toEqual(DEFAULT_CONFIG);
    expect(appConfigErrors()).toEqual([]);

    stop();
    expect(cancelled).toBe(true);
    text = `theme = "ice"${NL}`;
    trigger();
    await flush();
    expect(appConfig()).toEqual(DEFAULT_CONFIG);
  } finally {
    stop();
    console.warn = originalWarn;
  }
});

test("configReady waits for the first applied read before resolving", async () => {
  let finishRead: ((text: string | null) => void) | null = null;
  const stop = startSettingsWith({
    path: "/virtual/scanline.toml",
    read: () =>
      new Promise<string | null>((resolve) => {
        finishRead = resolve;
      }),
    schedule: () => () => {},
  });
  let ready = false;
  const pending = configReady().then(() => {
    ready = true;
  });
  try {
    await flush();
    expect(ready).toBe(false);
    expect(finishRead).not.toBe(null);
    finishRead!(`theme = "amber"${NL}`);
    await pending;
    expect(ready).toBe(true);
    expect(appConfig().theme).toBe("amber");
  } finally {
    stop();
  }
});

test("clears stale config errors when a read error recovers with unchanged content", async () => {
  let fail = false;
  let poll: (() => void) | null = null;
  const originalWarn = console.warn;
  console.warn = () => {};
  const stop = startSettingsWith({
    path: "/virtual/scanline.toml",
    read: async () => {
      if (fail) throw new Error("permission denied");
      return `theme = "amber"${NL}`;
    },
    schedule: (fn) => {
      poll = fn;
      return () => {
        poll = null;
      };
    },
  });
  try {
    await flush();
    expect(appConfig().theme).toBe("amber");
    expect(appConfigErrors()).toEqual([]);

    fail = true;
    poll!();
    await flush();
    expect(appConfigErrors().length).toBe(1);
    expect(appConfigErrors()[0].line).toBe(0);

    fail = false;
    poll!();
    await flush();
    expect(appConfig().theme).toBe("amber");
    expect(appConfigErrors()).toEqual([]);
  } finally {
    stop();
    console.warn = originalWarn;
  }
});

test("rejects non-regular and oversized config files", () => {
  const info = (opts: { file?: boolean; link?: boolean; size?: number }) => ({
    isFile: () => opts.file ?? true,
    isSymbolicLink: () => opts.link ?? false,
    size: opts.size ?? 10,
  });
  expect(() => validateConfigFile(info({}))).not.toThrow();
  expect(() => validateConfigFile(info({ size: CONFIG_MAX_BYTES }))).not.toThrow();
  expect(() => validateConfigFile(info({ link: true }))).toThrow("symlink");
  expect(() => validateConfigFile(info({ file: false }))).toThrow("regular file");
  expect(() =>
    validateConfigFile(info({ size: CONFIG_MAX_BYTES + 1 })),
  ).toThrow("larger than");
});


test("saveKeybarConfig reads, rewrites and applies the live keybar", async () => {
  let stored: string | null = `theme = "ice"\n`;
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
    const result = await saveKeybarConfig(
      { visible: false, keys: ["ctrl", "esc"] },
      { path: "/virtual/scanline.toml", store },
    );
    expect(result).toEqual({ ok: true });
    expect(parseConfigToml(written).overrides).toEqual({
      theme: "ice",
      keybar: { visible: false, keys: ["ctrl", "esc"] },
    });
    expect(appConfig().keybar).toEqual({
      visible: false,
      keys: ["ctrl", "esc"],
    });
  } finally {
    appConfig.set({ ...DEFAULT_CONFIG });
  }
});

test("saveKeybarConfig refuses unknown paths, invalid files and write errors", async () => {
  expect(
    await saveKeybarConfig(
      { visible: true, keys: ["esc"] },
      { path: null, apply: false },
    ),
  ).toEqual({ ok: false, error: "config path unavailable" });

  let writes = 0;
  const invalid = await saveKeybarConfig(
    { visible: true, keys: ["esc"] },
    {
      path: "/virtual/scanline.toml",
      store: {
        read: async () => `theme = 123\n`,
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

  const failed = await saveKeybarConfig(
    { visible: true, keys: ["esc"] },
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

test("saveKeybarConfig serializes concurrent saves without lost updates", async () => {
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
  const first = saveKeybarConfig(
    { visible: true, keys: ["esc"] },
    { path: "/virtual/scanline.toml", store, apply: false },
  );
  const second = saveKeybarConfig(
    { visible: false, keys: ["tab"] },
    { path: "/virtual/scanline.toml", store, apply: false },
  );
  expect(await Promise.all([first, second])).toEqual([
    { ok: true },
    { ok: true },
  ]);
  expect(order).toEqual(["read", "write", "read", "write"]);
  expect(parseConfigToml(stored).overrides.keybar).toEqual({
    visible: false,
    keys: ["tab"],
  });
});
