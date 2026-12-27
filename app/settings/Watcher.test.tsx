import { expect, test } from "nsh/test";

import { DEFAULT_CONFIG, type AppConfig, type ConfigError } from "./config";
import { ConfigWatcher } from "./watcher";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup(initialText: string | null) {
  let text: string | null = initialText;
  let fail: Error | null = null;
  const configs: AppConfig[] = [];
  const errors: ConfigError[][] = [];
  const watcher = new ConfigWatcher({
    path: "/data/scanline.toml",
    read: async () => {
      if (fail !== null) throw fail;
      return text;
    },
    onChange: (config) => configs.push(config),
    onErrors: (next) => errors.push(next),
  });
  return {
    watcher,
    configs,
    errors,
    setText: (next: string | null) => { text = next; },
    setFailure: (next: Error | null) => { fail = next; },
  };
}

test("applies valid file edits and keeps the last valid config on errors", async () => {
  const h = setup('theme = "amber"\nfont_size = 14\n');
  await h.watcher.refresh();
  expect(h.configs).toEqual([
    { theme: "amber", fontFamily: null, fontSize: 14, lineHeight: null, scrollback: null },
  ]);
  expect(h.errors).toEqual([]);

  // Unchanged content does not re-emit.
  await h.watcher.refresh();
  expect(h.configs.length).toBe(1);

  // A bad edit reports the error and keeps the previous config.
  h.setText('theme = "amber"\nfont_size = "huge"\n');
  await h.watcher.refresh();
  expect(h.configs.length).toBe(1);
  expect(h.errors.length).toBe(1);
  expect(h.errors[0][0]).toMatchObject({ line: 2, key: "font_size" });
  expect(h.watcher.config().fontSize).toBe(14);

  // Removing keys restores defaults once the file is valid again.
  h.setText('theme = "ice"\n');
  await h.watcher.refresh();
  expect(h.configs[1]).toEqual({ ...DEFAULT_CONFIG, theme: "ice" });

  // Deleting the file restores defaults.
  h.setText(null);
  await h.watcher.refresh();
  expect(h.configs[2]).toEqual(DEFAULT_CONFIG);
});

test("reports read failures once and recovers", async () => {
  const h = setup('theme = "amber"\n');
  await h.watcher.refresh();
  h.setFailure(new Error("permission denied"));
  await h.watcher.refresh();
  await h.watcher.refresh();
  expect(h.errors.length).toBe(1);
  expect(h.errors[0][0].line).toBe(0);
  expect(h.watcher.config().theme).toBe("amber");

  h.setFailure(null);
  h.setText('theme = "ice"\n');
  await h.watcher.refresh();
  expect(h.watcher.config().theme).toBe("ice");
  expect(h.configs.length).toBe(2);
});

test("recovers from a read error even when the file content is unchanged", async () => {
  const h = setup('theme = "amber"\n');
  await h.watcher.refresh();
  expect(h.configs.length).toBe(1);

  h.setFailure(new Error("permission denied"));
  await h.watcher.refresh();
  expect(h.errors.length).toBe(1);
  expect(h.configs.length).toBe(1);

  h.setFailure(null);
  await h.watcher.refresh();
  // Re-emits the unchanged valid config so runtime clears appConfigErrors.
  expect(h.configs.length).toBe(2);
  expect(h.configs[1]).toEqual(h.configs[0]);
  expect(h.watcher.config().theme).toBe("amber");
});

test("polls on the configured interval and stops cleanly", async () => {
  let text = 'theme = "amber"\n';
  let scheduleCalls = 0;
  let seenMs = 0;
  let poll: (() => void) | null = null;
  let cancelled = false;
  const configs: AppConfig[] = [];
  const watcher = new ConfigWatcher({
    path: "/data/scanline.toml",
    read: async () => text,
    onChange: (config) => configs.push(config),
    onErrors: () => {},
    pollMs: 25,
    schedule: (fn, ms) => {
      scheduleCalls += 1;
      seenMs = ms;
      poll = fn;
      return () => { cancelled = true; };
    },
  });
  watcher.start();
  await tick();
  expect(scheduleCalls).toBe(1);
  expect(seenMs).toBe(25);
  expect(poll).not.toBe(null);
  expect(configs[0].theme).toBe("amber");

  text = 'theme = "ice"\n';
  poll!();
  await tick();
  expect(configs[1].theme).toBe("ice");

  watcher.stop();
  expect(cancelled).toBe(true);
  text = 'theme = "phosphor"\n';
  poll!();
  await tick();
  expect(configs.length).toBe(2);
});

test("a host without a data directory gets defaults without polling", () => {
  const configs: AppConfig[] = [];
  let scheduled = false;
  const watcher = new ConfigWatcher({
    path: null,
    read: async () => null,
    onChange: (config) => configs.push(config),
    onErrors: () => {},
    schedule: () => {
      scheduled = true;
      return () => {};
    },
  });
  watcher.start();
  expect(configs).toEqual([DEFAULT_CONFIG]);
  expect(scheduled).toBe(false);
});
