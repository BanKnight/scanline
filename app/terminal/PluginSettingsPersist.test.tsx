import { expect, test } from "nsh/test";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { ConfigSaveResult } from "../settings/runtime";
import { TerminalWorkspace } from "./workspace";

function configWith(
  pluginSettings: Record<string, Record<string, string>>,
): AppConfig {
  return { ...DEFAULT_CONFIG, pluginSettings };
}

function openWorkspace(
  save?:
    | ((owner: string, key: string, value: string | null) => Promise<ConfigSaveResult>)
    | null,
) {
  return new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    pluginSettingSave: save ?? null,
  });
}

test("configure hydrates persisted plugin settings and late owners load them silently", () => {
  const calls: unknown[] = [];
  const workspace = openWorkspace(async (owner, key, value) => {
    calls.push({ owner, key, value });
    return { ok: true };
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.configure(configWith({ demo: { mode: "strict", enabled: "true" } }));
  expect(workspace.plugins.kernel.getSetting("demo", "mode")).toBe("strict");
  expect(workspace.plugins.kernel.getSetting("demo", "enabled")).toBe("true");
  expect(calls).toEqual([]);

  // An owner registered after configure still receives its persisted values.
  workspace.configure(configWith({
    demo: { mode: "strict" },
    late: { mirror: "/srv/mirror" },
  }));
  expect(workspace.plugins.kernel.hasOwner("late")).toBe(false);
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
    { id: "late" },
  ]);
  expect(workspace.plugins.kernel.getSetting("late", "mirror")).toBe(
    "/srv/mirror",
  );
  expect(workspace.plugins.kernel.getSetting("demo", "mode")).toBe("strict");
  expect(calls).toEqual([]);
  workspace.dispose();
});

test("explicit setting writes and removals persist through pluginSettingSave", async () => {
  const calls: { owner: string; key: string; value: string | null }[] = [];
  const workspace = openWorkspace(async (owner, key, value) => {
    calls.push({ owner, key, value });
    return { ok: true };
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.plugins.kernel.registerSetting("demo", {
    key: "mode",
    label: "Mode",
    kind: "select",
    options: [
      { label: "Fast", value: "fast" },
      { label: "Strict", value: "strict" },
    ],
    defaultValue: "fast",
  });
  workspace.configure(configWith({}));
  expect(workspace.pluginSettingsStorageFailed()).toBe(false);

  workspace.plugins.kernel.setSetting("demo", "mode", "strict");
  await workspace.flushPluginSettings();
  expect(calls).toEqual([{ owner: "demo", key: "mode", value: "strict" }]);

  // Writing the same value again does not issue a duplicate save.
  workspace.plugins.kernel.setSetting("demo", "mode", "strict");
  await workspace.flushPluginSettings();
  expect(calls.length).toBe(1);

  expect(workspace.plugins.kernel.removeSetting("demo", "mode")).toBe(true);
  await workspace.flushPluginSettings();
  expect(calls[1]).toEqual({ owner: "demo", key: "mode", value: null });

  // Unloading clears session settings without erasing persisted values.
  workspace.plugins.kernel.setSetting("demo", "mode", "fast");
  await workspace.flushPluginSettings();
  const count = calls.length;
  workspace.plugins.kernel.disposeOwner("demo");
  await workspace.flushPluginSettings();
  expect(calls.length).toBe(count);
  expect(workspace.pluginSettingsStorageFailed()).toBe(false);
  workspace.dispose();
});

test("failed plugin setting saves surface a warning that a later success clears", async () => {
  let fail = true;
  const workspace = openWorkspace(async () => {
    return fail ? { ok: false, error: "disk full" } : { ok: true };
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.configure(configWith({}));
  workspace.plugins.kernel.setSetting("demo", "mode", "strict");
  await workspace.flushPluginSettings();
  expect(workspace.pluginSettingsStorageFailed()).toBe(true);
  expect(workspace.plugins.kernel.getSetting("demo", "mode")).toBe("strict");

  fail = false;
  workspace.plugins.kernel.setSetting("demo", "mode", "fast");
  await workspace.flushPluginSettings();
  expect(workspace.pluginSettingsStorageFailed()).toBe(false);
  workspace.dispose();

  const disabled = openWorkspace(null);
  disabled.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  disabled.configure(configWith({}));
  disabled.plugins.kernel.setSetting("demo", "mode", "strict");
  await disabled.flushPluginSettings();
  expect(disabled.pluginSettingsStorageFailed()).toBe(false);
  disabled.dispose();
});

test("config refreshes follow the file, keep local divergence and mirror deletions", async () => {
  const calls: { owner: string; key: string; value: string | null }[] = [];
  let fail = false;
  const workspace = openWorkspace(async (owner, key, value) => {
    calls.push({ owner, key, value });
    return fail ? { ok: false, error: "disk full" } : { ok: true };
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.configure(configWith({ demo: { mirror: "/old" } }));
  expect(workspace.plugins.kernel.getSetting("demo", "mirror")).toBe("/old");

  // External file edits win while the session still holds the old value.
  workspace.configure(configWith({ demo: { mirror: "/new" } }));
  expect(workspace.plugins.kernel.getSetting("demo", "mirror")).toBe("/new");
  expect(calls).toEqual([]);

  // A local edit whose save failed is kept over a later external change and
  // written back instead of being overwritten.
  fail = true;
  workspace.plugins.kernel.setSetting("demo", "mirror", "/local");
  await workspace.flushPluginSettings();
  expect(workspace.pluginSettingsStorageFailed()).toBe(true);
  workspace.configure(configWith({ demo: { mirror: "/other" } }));
  expect(workspace.plugins.kernel.getSetting("demo", "mirror")).toBe("/local");
  await workspace.flushPluginSettings();
  expect(calls.map((call) => call.value)).toEqual(["/local", "/local"]);
  expect(workspace.plugins.kernel.getSetting("demo", "mirror")).toBe("/local");

  // A successful save clears the warning and records the new persisted value.
  fail = false;
  workspace.plugins.kernel.setSetting("demo", "mirror", "/final");
  await workspace.flushPluginSettings();
  expect(workspace.pluginSettingsStorageFailed()).toBe(false);
  expect(calls[calls.length - 1]!.value).toBe("/final");

  // Removing the key from the file clears an unchanged session value silently.
  const beforeDelete = calls.length;
  workspace.configure(configWith({}));
  expect(workspace.plugins.kernel.getSetting("demo", "mirror")).toBe(
    undefined,
  );
  await workspace.flushPluginSettings();
  expect(calls.length).toBe(beforeDelete);
  workspace.dispose();
});
