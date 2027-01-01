import { expect, test } from "nsh/test";

import { ExtensionControl } from "./extensionControl";
import { PluginHost, type ExtensionApi } from "./hostApi";
import { ExtensionManager } from "./manager";
import {
  NshExtensionLoader,
  type NshExtensionInfo,
  type NshExtensionsBackend,
} from "./nshExtensions";
import { TerminalWorkspace } from "../terminal/workspace";

const HOST = "com.example.hostmod";
const TRUSTED = "com.example.trustedmod";
const NSH = "com.example.nshmod";

function info(
  id: string,
  state: NshExtensionInfo["state"] = "running",
): NshExtensionInfo {
  return { id, version: "1.0.0", build: 1, api: "1.0", state };
}

test("unified control lists both sources and routes lifecycle actions", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const manager = new ExtensionManager(host);
  manager.register({
    id: HOST,
    version: "2.0.0",
    activate(api) {
      api.commands.register(HOST, {
        id: "host.hello",
        title: "Host hello",
        run() {},
      });
    },
  });
  let uninstalls = 0;
  const loader = new NshExtensionLoader(host, {
    list: () => [info(NSH)],
    activate: async (raw) => {
      const api = raw as ExtensionApi;
      api.commands.register(NSH, {
        id: "nsh.hello",
        title: "Nsh hello",
        run() {},
      });
      return [{ id: NSH, ok: true }];
    },
    uninstall: async () => {
      uninstalls += 1;
    },
  });
  const control = new ExtensionControl({ host, manager, loader });
  await loader.start();
  expect(await control.enable(HOST)).toBe(true);

  const list = control.list();
  expect(list.map((entry) => [entry.id, entry.source, entry.state])).toEqual([
    [HOST, "host", "running"],
    [NSH, "nsh", "activated"],
  ]);
  expect(control.status(HOST)?.version).toBe("2.0.0");
  expect(control.status(HOST)?.trusted).toBe(false);
  expect(control.status(HOST)?.contributions.commands).toBe(1);
  expect(control.status(NSH)?.build).toBe(1);
  expect(control.status(NSH)?.trusted).toBe(false);
  expect(control.status(NSH)?.contributions.commands).toBe(1);

  expect(await control.disable(HOST)).toBe(true);
  expect(control.status(HOST)?.state).toBe("disabled");
  expect(control.status(HOST)?.contributions.commands).toBe(0);
  expect(await control.enable(HOST)).toBe(true);
  expect(await control.reload(HOST)).toBe(true);
  expect(control.status(HOST)?.state).toBe("running");

  expect(await control.disable(NSH)).toBe(true);
  expect(control.status(NSH)?.state).toBe("disabled");
  expect(await control.enable(NSH)).toBe(false);
  expect(control.status(NSH)?.state).toBe("blocked");
  expect(await control.remove(NSH)).toBe(true);
  expect(uninstalls).toBe(1);
  expect(control.status(NSH)).toBeUndefined();
  expect(await control.remove(HOST)).toBe(true);
  expect(control.status(HOST)).toBeUndefined();

  expect(await control.enable("missing")).toBe(false);
  expect(await control.disable("missing")).toBe(false);
  expect(await control.reload("missing")).toBe(false);
  expect(await control.remove("missing")).toBe(false);
  control.dispose();
});

test("unified safe mode applies to host modules and NSH packages together", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const manager = new ExtensionManager(host);
  manager.register({ id: HOST, activate() {} });
  manager.register({ id: TRUSTED, trusted: true, activate() {} });
  const loader = new NshExtensionLoader(host, {
    list: () => [info(NSH)],
    activate: async () => [{ id: NSH, ok: true }],
  });
  const control = new ExtensionControl({ host, manager, loader });
  await loader.start();
  expect(await control.enable(HOST)).toBe(true);
  expect(await control.enable(TRUSTED)).toBe(true);
  expect(control.safeMode).toBe(false);

  await control.setSafeMode(true);
  expect(control.safeMode).toBe(true);
  expect(control.status(HOST)?.state).toBe("blocked");
  expect(control.status(TRUSTED)?.state).toBe("running");
  expect(control.status(NSH)?.state).toBe("blocked");
  expect(host.kernel.hasOwner(NSH)).toBe(false);

  await control.setSafeMode(false);
  expect(control.safeMode).toBe(false);
  expect(control.status(HOST)?.state).toBe("running");
  expect(control.status(TRUSTED)?.state).toBe("running");
  // NSH packages cannot re-activate after safe-mode rollback; a restart is needed.
  expect(control.status(NSH)?.state).toBe("blocked");
  expect(host.kernel.hasOwner(NSH)).toBe(false);
  control.dispose();
});

test("unified safe mode before start defers NSH activation until turned off", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let activations = 0;
  const loader = new NshExtensionLoader(host, {
    list: () => [info(NSH)],
    activate: async () => {
      activations += 1;
      return [{ id: NSH, ok: true }];
    },
  });
  const control = new ExtensionControl({
    host,
    manager: new ExtensionManager(host),
    loader,
  });
  await control.setSafeMode(true);
  await loader.start();
  expect(activations).toBe(0);
  expect(control.status(NSH)?.state).toBe("blocked");
  await control.setSafeMode(false);
  expect(activations).toBe(1);
  expect(control.status(NSH)?.state).toBe("activated");
  control.dispose();
});

test("a host module cannot take over an owner id already owned by NSH", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const manager = new ExtensionManager(host);
  manager.register({ id: NSH, activate() {} });
  const loader = new NshExtensionLoader(host, {
    list: () => [info(NSH)],
    activate: async (raw) => {
      (raw as ExtensionApi).commands.register(NSH, {
        id: "nsh.hello",
        title: "Nsh hello",
        run() {},
      });
      return [{ id: NSH, ok: true }];
    },
  });
  const control = new ExtensionControl({ host, manager, loader });
  await loader.start();
  expect(loader.statuses().map((entry) => [entry.id, entry.state])).toEqual([
    [NSH, "activated"],
  ]);
  expect(host.kernel.commandInfo("nsh.hello")?.owner).toBe(NSH);
  expect(await control.enable(NSH)).toBe(false);
  expect(manager.status(NSH)?.state).toBe("failed");
  expect(host.kernel.hasOwner(NSH)).toBe(true);
  expect(host.kernel.commandInfo("nsh.hello")?.owner).toBe(NSH);
  expect(host.kernel.owners().find((entry) => entry.id === NSH)?.trusted).toBe(
    false,
  );
  expect(
    host.kernel.diagnostics(NSH).some((item) => item.code === "ERR_KERNEL_CONFLICT"),
  ).toBe(true);
  control.dispose();
});

test("unified control installs packages through the NSH loader and notifies", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const INSTALLED = "com.example.installed";
  let listed: NshExtensionInfo[] = [];
  let changes = 0;
  const loader = new NshExtensionLoader(host, {
    list: () => listed,
    activate: async () => [],
    install: async () => {
      listed = [info(INSTALLED)];
      return { id: INSTALLED, ok: true };
    },
  });
  const control = new ExtensionControl({
    host,
    loader,
    onChange: () => {
      changes += 1;
    },
  });
  await loader.start();
  expect(changes).toBe(0);
  const installed = await control.install(new Uint8Array([1, 2, 3]));
  expect(installed).toEqual({ id: INSTALLED, ok: true });
  expect(changes).toBe(1);
  expect(control.status(INSTALLED)?.source).toBe("nsh");
  expect(control.status(INSTALLED)?.state).toBe("activated");
  expect(host.kernel.hasOwner(INSTALLED)).toBe(true);

  await control.setSafeMode(true);
  const refused = await control.install(new Uint8Array([4]));
  expect(refused.ok).toBe(false);
  expect(refused.id).toBe("");
  expect(refused.error).toContain("safe mode");
  expect(changes).toBe(3);
  control.dispose();

  const noLoader = new ExtensionControl({ host: new PluginHost() });
  const unavailable = await noLoader.install(new Uint8Array([1]));
  expect(unavailable).toEqual({
    id: "",
    ok: false,
    error: "NSH extension loading is not available",
  });
  noLoader.dispose();
});

test("workspace exposes the unified control over its shared plugin host", async () => {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    nshExtensions: null,
  });
  expect(workspace.extensionControl.host).toBe(workspace.plugins);
  workspace.extensionManager.register({
    id: HOST,
    activate(api) {
      api.commands.register(HOST, {
        id: "host.hello",
        title: "Host hello",
        run() {},
      });
    },
  });
  expect(await workspace.extensionControl.enable(HOST)).toBe(true);
  expect(workspace.extensionControl.status(HOST)?.state).toBe("running");
  expect(workspace.extensionControl.status(HOST)?.contributions.commands).toBe(
    1,
  );
  expect(await workspace.extensionControl.disable(HOST)).toBe(true);
  expect(workspace.extensionControl.status(HOST)?.state).toBe("disabled");
  workspace.dispose();
});
