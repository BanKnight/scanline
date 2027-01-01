import { expect, test } from "nsh/test";

import type { ExtensionApi } from "../kernel/hostApi";
import type { NshExtensionsBackend, NshExtensionInfo } from "../kernel/nshExtensions";
import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalWorkspace } from "./workspace";

const HOST = "demo.host";
const OTHER = "alpha.host";
const NSH = "com.example.disabled";
const NSH_OK = "com.example.enabled";

function info(id: string): NshExtensionInfo {
  return { id, version: "1.0.0", build: 1, api: "1.0", state: "running" };
}

function configWith(disabled: string[]): AppConfig {
  return { ...DEFAULT_CONFIG, profileUser: { disabled } };
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition not reached");
}

test("user profile disables NSH packages at startup and appears in the user layer", async () => {
  let activations = 0;
  let denied = "";
  const backend: NshExtensionsBackend = {
    list: () => [info(NSH), info(NSH_OK)],
    activate: async (raw) => {
      activations += 1;
      const api = raw as ExtensionApi;
      try {
        api.commands.register(NSH, {
          id: "disabled.cmd",
          title: "Disabled",
          run() {},
        });
      } catch (cause) {
        denied =
          typeof cause === "object" && cause !== null && "code" in cause
            ? String((cause as { code?: unknown }).code)
            : "non-kernel";
      }
      api.commands.register(NSH_OK, {
        id: "enabled.cmd",
        title: "Enabled",
        run() {},
      });
      return [
        { id: NSH, ok: true },
        { id: NSH_OK, ok: true },
      ];
    },
  };
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    pluginSettingSave: null,
    profileSave: null,
    nshExtensions: backend,
  });
  try {
    workspace.configure(configWith([NSH]));
    await workspace.startNshExtensions();
    expect(activations).toBe(1);
    expect(denied).toBe("ERR_KERNEL_DENIED");
    expect(workspace.plugins.kernel.hasOwner(NSH)).toBe(false);
    expect(workspace.plugins.kernel.hasOwner(NSH_OK)).toBe(true);
    expect(workspace.extensionControl.status(NSH)?.state).toBe("disabled");
    expect(workspace.extensionControl.status(NSH_OK)?.state).toBe("activated");

    const report = JSON.parse(workspace.compositionReport(99)) as {
      profile: {
        layers: { kind: string; extensions: unknown[] }[];
        extensions: { id: string; enabled: boolean; enabledBy: string }[];
        conflicts: unknown[];
      };
    };
    expect(report.profile.layers[1]!.kind).toBe("user");
    expect(report.profile.layers[1]!.extensions).toEqual([
      { id: NSH, enabled: false, settingKeys: [] },
    ]);
    expect(report.profile.extensions.find((entry) => entry.id === NSH)).toEqual(
      {
        id: NSH,
        enabled: false,
        enabledBy: "user",
        lastLayer: "user",
        layers: ["base", "user"],
        settingKeys: [],
      },
    );
    expect(report.profile.conflicts).toEqual([]);
  } finally {
    workspace.dispose();
  }
});

test("extension toggles persist the user profile, surface write failures and follow config", async () => {
  const saved: string[][] = [];
  let failNext = false;
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    pluginSettingSave: null,
    profileSave: async (profile) => {
      saved.push([...profile.disabled]);
      return failNext ? { ok: false, error: "disk full" } : { ok: true };
    },
    nshExtensions: null,
  });
  try {
    workspace.extensionManager.register({
      id: HOST,
      version: "1.0.0",
      activate() {},
    });
    workspace.extensionManager.register({
      id: OTHER,
      version: "1.0.0",
      activate() {},
    });
    expect(await workspace.setExtensionEnabled(HOST, true)).toBe(true);
    expect(await workspace.setExtensionEnabled(OTHER, true)).toBe(true);
    expect(workspace.extensionControl.status(HOST)?.state).toBe("running");
    expect(workspace.extensionControl.status(OTHER)?.state).toBe("running");
    expect(saved[saved.length - 1]).toEqual([]);
    expect(workspace.profileStorageFailed()).toBe(false);

    // Disabling records sorted ids; enabling removes them again.
    expect(await workspace.setExtensionEnabled(HOST, false)).toBe(true);
    expect(saved[saved.length - 1]).toEqual([HOST]);
    expect(await workspace.setExtensionEnabled(OTHER, false)).toBe(true);
    expect(saved[saved.length - 1]).toEqual([OTHER, HOST]);
    expect(workspace.extensionControl.status(HOST)?.state).toBe("disabled");
    expect(workspace.profileStorageFailed()).toBe(false);

    // A failed write keeps the in-memory toggle and warns until a later save.
    failNext = true;
    expect(await workspace.setExtensionEnabled(HOST, true)).toBe(true);
    expect(workspace.extensionControl.status(HOST)?.state).toBe("running");
    expect(saved[saved.length - 1]).toEqual([OTHER]);
    expect(workspace.profileStorageFailed()).toBe(true);

    // An unrelated config refresh keeps the in-memory toggle whose profile
    // write failed (the file's disabled list did not change).
    workspace.configure({ ...configWith([OTHER, HOST]), theme: "amber" });
    expect(workspace.extensionControl.status(HOST)?.state).toBe("running");
    expect(workspace.profileStorageFailed()).toBe(true);

    failNext = false;
    expect(await workspace.setExtensionEnabled(HOST, false)).toBe(true);
    expect(saved[saved.length - 1]).toEqual([OTHER, HOST]);
    expect(workspace.profileStorageFailed()).toBe(false);

    // Live config changes reconcile the disabled list with the catalog.
    workspace.configure(configWith([OTHER]));
    await until(
      () => workspace.extensionControl.status(HOST)?.state === "running",
    );
    expect(workspace.extensionControl.status(OTHER)?.state).toBe("disabled");

    workspace.configure(configWith([OTHER, HOST]));
    await until(
      () => workspace.extensionControl.status(HOST)?.state === "disabled",
    );
    expect(workspace.extensionControl.status(OTHER)?.state).toBe("disabled");
  } finally {
    workspace.dispose();
  }
});

test("re-enabling a disabled NSH package clears the profile for restart and removing clears it too", async () => {
  const saved: string[][] = [];
  const backend: NshExtensionsBackend = {
    list: () => [info(NSH)],
    activate: async () => [{ id: NSH, ok: true }],
    uninstall: async () => {},
  };
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    pluginSettingSave: null,
    profileSave: async (profile) => {
      saved.push([...profile.disabled]);
      return { ok: true };
    },
    nshExtensions: backend,
  });
  try {
    workspace.configure(configWith([NSH]));
    await workspace.startNshExtensions();
    expect(workspace.extensionControl.status(NSH)?.state).toBe("disabled");

    // NSH packages activate only at startup: enabling clears the profile and
    // leaves the package blocked with a restart diagnostic.
    expect(await workspace.setExtensionEnabled(NSH, true)).toBe(true);
    expect(saved[saved.length - 1]).toEqual([]);
    expect(workspace.extensionControl.status(NSH)?.state).toBe("blocked");
  } finally {
    workspace.dispose();
  }

  // Restarting with the cleared profile activates the package.
  const secondSaved: string[][] = [];
  const second = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    pluginSettingSave: null,
    profileSave: async (profile) => {
      secondSaved.push([...profile.disabled]);
      return { ok: true };
    },
    nshExtensions: backend,
  });
  try {
    second.configure(configWith([]));
    await second.startNshExtensions();
    expect(second.extensionControl.status(NSH)?.state).toBe("activated");

    // Disabling persists the id; removing the package clears that entry.
    expect(await second.setExtensionEnabled(NSH, false)).toBe(true);
    expect(secondSaved[secondSaved.length - 1]).toEqual([NSH]);
    expect(await second.removeExtension(NSH)).toBe(true);
    expect(secondSaved[secondSaved.length - 1]).toEqual([]);
    expect(second.extensionControl.status(NSH)).toBeUndefined();
  } finally {
    second.dispose();
  }
});
