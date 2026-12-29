import { expect, test } from "nsh/test";

import { DEFAULT_CONFIG } from "./config";
import {
  appConfig,
  appConfigErrors,
  CONFIG_MAX_BYTES,
  startSettingsWith,
  validateConfigFile,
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
