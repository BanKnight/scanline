import { expect, test } from "nsh/test";

import { PluginHost, type ExtensionApi } from "./hostApi";
import {
  NshExtensionLoader,
  NSH_EXTENSION_MAX_PACKAGE_BYTES,
  type NshExtensionInfo,
  type NshExtensionsBackend,
} from "./nshExtensions";
import { KERNEL_LIMITS, KernelError } from "./registry";
import { TerminalWorkspace } from "../terminal/workspace";

const ALPHA = "com.example.scanline.alpha";
const BETA = "com.example.scanline.beta";
const GAMMA = "com.example.scanline.gamma";
const GAMMA2 = "com.example.scanline.gamma2";
const LEGACY = "com.example.scanline.legacy";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

async function rejectionOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "NO_REJECTION";
}

function info(
  id: string,
  state: NshExtensionInfo["state"] = "trial",
): NshExtensionInfo {
  return { id, version: "1.0.0", build: 1, api: "1.0", state };
}

test("installed running/trial extensions activate; failed owners roll back", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let activations = 0;
  const backend: NshExtensionsBackend = {
    list: () => [
      info(ALPHA),
      info(BETA),
      info(LEGACY, "incompatible"),
      { ...info("bad id!"), state: "running" },
    ],
    activate: async (raw) => {
      activations += 1;
      const api = raw as ExtensionApi;
      api.settings.set(ALPHA, "mode", "fast");
      api.commands.register(ALPHA, {
        id: "alpha.hello",
        title: "Alpha hello",
        run() {},
      });
      api.settings.set(BETA, "token", "stale");
      api.commands.register(BETA, {
        id: "beta.hello",
        title: "Beta hello",
        run() {},
      });
      return [
        { id: ALPHA, ok: true },
        { id: BETA, ok: false, error: new Error("boom") },
      ];
    },
  };
  const loader = new NshExtensionLoader(host, backend);
  await loader.start();
  await loader.start();
  expect(activations).toBe(1);

  expect(host.kernel.hasOwner(ALPHA)).toBe(true);
  expect(host.kernel.getSetting(ALPHA, "mode")).toBe("fast");
  expect(host.kernel.listCommands().map((entry) => entry.id)).toEqual([
    "alpha.hello",
  ]);

  expect(host.kernel.hasOwner(BETA)).toBe(false);
  expect(host.kernel.hasOwner(LEGACY)).toBe(false);
  expect(host.kernel.listCommands().map((entry) => entry.id)).not.toContain(
    "beta.hello",
  );
  expect(host.kernel.diagnostics(BETA).map((entry) => entry.message)).toContain(
    "extension activation failed: boom",
  );

  const statuses = loader.statuses();
  expect(statuses.find((entry) => entry.id === ALPHA)?.state).toBe("activated");
  const beta = statuses.find((entry) => entry.id === BETA);
  expect(beta?.state).toBe("activation-failed");
  expect(beta?.error).toContain("boom");
  expect(statuses.find((entry) => entry.id === LEGACY)?.state).toBe(
    "incompatible",
  );
  host.dispose();
});

test("list or activate failures are isolated and reported", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const failingList = new NshExtensionLoader(host, {
    list: () => {
      throw new Error("list broke");
    },
    activate: async () => [],
  });
  await failingList.start();
  expect(
    host.kernel.diagnostics("core").map((entry) => entry.message),
  ).toContain("extension list failed: list broke");

  const failingActivate = new NshExtensionLoader(host, {
    list: () => [info(ALPHA, "running")],
    activate: async () => {
      throw new Error("activate broke");
    },
  });
  await failingActivate.start();
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(
    host.kernel.diagnostics(ALPHA).map((entry) => entry.message),
  ).toContain("extension did not activate");
  host.dispose();
});

test("loader caps extension owners and keeps existing host owners", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const ids = Array.from(
    { length: KERNEL_LIMITS.maxOwners + 2 },
    (_, index) => `com.example.scanline.ext${index}`,
  );
  let activated: string[] = [];
  const loader = new NshExtensionLoader(host, {
    list: () => ids.map((id) => info(id, "running")),
    activate: async () => {
      activated = host.kernel
        .owners()
        .map((owner) => owner.id)
        .filter((id) => id !== "core");
      return activated.map((id) => ({ id, ok: true }));
    },
  });
  await loader.start();
  expect(activated.length).toBe(KERNEL_LIMITS.maxOwners - 1);
  expect(host.kernel.hasOwner("core")).toBe(true);
  expect(
    host.kernel
      .diagnostics()
      .some((entry) => entry.code === "ERR_KERNEL_LIMIT"),
  ).toBe(true);
  host.dispose();
});

test("shared api denies host owners, secret reads and replacement", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  host.kernel.registerCommand("core", { id: "core.run", run() {} });
  host.kernel.registerSetting("core", {
    key: "token",
    label: "Token",
    kind: "secret",
  });
  host.kernel.setSetting("core", "token", "core-secret");
  const denied: string[] = [];
  let token: string | undefined;
  const loader = new NshExtensionLoader(host, {
    list: () => [info(ALPHA, "running")],
    activate: async (raw) => {
      const api = raw as ExtensionApi;
      denied.push(codeOf(() => api.settings.set("core", "theme", "dark")));
      denied.push(
        codeOf(() =>
          api.commands.register(
            "core",
            { id: "core.run", run() {} },
            { replace: true },
          ),
        ),
      );
      api.settings.register(ALPHA, {
        key: "secret",
        label: "Secret",
        kind: "secret",
      });
      api.settings.set(ALPHA, "secret", "value");
      denied.push(codeOf(() => api.settings.get(ALPHA, "secret")));
      api.settings.set(ALPHA, "mode", "fast");
      token = api.settings.get(ALPHA, "mode");
      return [{ id: ALPHA, ok: true }];
    },
  });
  await loader.start();
  expect(denied).toEqual([
    "ERR_KERNEL_DENIED",
    "ERR_KERNEL_DENIED",
    "ERR_KERNEL_DENIED",
  ]);
  expect(token).toBe("fast");
  expect(host.kernel.getSetting("core", "theme")).toBe(undefined);
  expect(host.kernel.getSetting("core", "token")).toBe("core-secret");
  expect(host.kernel.getSetting(ALPHA, "secret")).toBe("value");

  const sharedCore = host.apiForOwners(new Set(["core"]));
  expect(
    codeOf(() =>
      sharedCore.commands.register(
        "core",
        { id: "core.run", run() {} },
        { replace: true },
      ),
    ),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => sharedCore.settings.get("core", "token"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    codeOf(() => sharedCore.settings.set("other", "theme", "dark")),
  ).toBe("ERR_KERNEL_DENIED");
  host.dispose();
});

test("extension ids conflicting with host owners are skipped safely", async () => {
  const host = new PluginHost();
  host.syncOwners([
    { id: "core", trusted: true },
    { id: ALPHA, trusted: true },
  ]);
  host.kernel.registerCommand(ALPHA, { id: "host.alpha", run() {} });
  host.kernel.setSetting(ALPHA, "mode", "host");
  let activations = 0;
  let hijack: string[] = [];
  const loader = new NshExtensionLoader(host, {
    list: () => [info(ALPHA, "running"), info(BETA, "running")],
    activate: async (raw) => {
      activations += 1;
      const api = raw as ExtensionApi;
      hijack.push(codeOf(() => api.settings.set(ALPHA, "mode", "hijack")));
      api.settings.set(BETA, "mode", "ok");
      return [{ id: BETA, ok: true }];
    },
  });
  await loader.start();
  expect(activations).toBe(1);
  expect(hijack).toEqual(["ERR_KERNEL_DENIED"]);
  expect(host.kernel.hasOwner(ALPHA)).toBe(true);
  expect(host.kernel.hasOwner(BETA)).toBe(true);
  expect(host.kernel.getSetting(ALPHA, "mode")).toBe("host");
  expect(host.kernel.listCommands().map((entry) => entry.id)).toEqual([
    "host.alpha",
  ]);
  expect(
    host.kernel.diagnostics(ALPHA).some(
      (entry) => entry.code === "ERR_KERNEL_CONFLICT",
    ),
  ).toBe(true);
  const conflict = loader.statuses().find((entry) => entry.id === ALPHA);
  expect(conflict?.state).toBe("activation-failed");
  expect(conflict?.error).toContain("conflicts with an existing host owner");
  host.dispose();
});

test("dispose during pending activation rolls back added owners", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let captured: ExtensionApi | undefined;
  let resolvePending: (
    value: readonly { id: string; ok: boolean }[],
  ) => void = () => {};
  const pending = new Promise<readonly { id: string; ok: boolean }[]>(
    (resolve) => {
      resolvePending = resolve;
    },
  );
  const loader = new NshExtensionLoader(host, {
    list: () => [info(ALPHA, "running")],
    activate: async (raw) => {
      captured = raw as ExtensionApi;
      captured.settings.set(ALPHA, "mode", "pending");
      return pending;
    },
  });
  const run = loader.start();
  expect(host.kernel.hasOwner(ALPHA)).toBe(true);
  loader.dispose();
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(host.kernel.hasOwner("core")).toBe(true);
  const sharedApi = captured;
  if (sharedApi === undefined) throw new Error("activation was not called");
  expect(codeOf(() => sharedApi.settings.set(ALPHA, "mode", "late"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  resolvePending([{ id: ALPHA, ok: true }]);
  await run;
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(host.kernel.hasOwner("core")).toBe(true);
  host.dispose();
});

test("malformed metadata and activation errors are sanitized", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const esc = String.fromCharCode(27);
  const loader = new NshExtensionLoader(host, {
    list: () => [
      {
        id: ALPHA,
        version: `v${esc}[31m1.0`,
        build: -5,
        api: `1.0${String.fromCharCode(7)}`,
        state: "running",
      },
    ],
    activate: async () => [
      {
        id: ALPHA,
        ok: false,
        error: new Error(`bad ${esc}[31m${String.fromCharCode(0x202e)}`),
      },
    ],
  });
  await loader.start();
  const record = loader.statuses()[0];
  expect(record?.state).toBe("activation-failed");
  expect(record?.version.includes(esc)).toBe(false);
  expect(record?.build).toBe(0);
  expect(record?.api).toBe("1.0");
  expect(record?.error?.includes(esc)).toBe(false);
  expect(record?.error?.includes(String.fromCharCode(0x202e))).toBe(false);
  host.dispose();
});

test("workspace starts installed extension loading once", async () => {
  let activations = 0;
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    pluginSettingSave: null,
    nshExtensions: {
      list: () => [info(ALPHA, "running")],
      activate: async (raw) => {
        activations += 1;
        const api = raw as ExtensionApi;
        api.settings.set(ALPHA, "mode", "fast");
        return [{ id: ALPHA, ok: true }];
      },
    },
  });
  await workspace.startNshExtensions();
  await workspace.startNshExtensions();
  expect(activations).toBe(1);
  expect(workspace.plugins.kernel.hasOwner(ALPHA)).toBe(true);
  expect(workspace.plugins.kernel.getSetting(ALPHA, "mode")).toBe("fast");
  workspace.dispose();
});

test("runtime install saves shared api, admits one owner and uninstall revokes it", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let listed: NshExtensionInfo[] = [];
  let saved: ExtensionApi | undefined;
  let activations = 0;
  let cleanups = 0;
  const loader = new NshExtensionLoader(host, {
    list: () => listed,
    activate: async (raw) => {
      activations += 1;
      saved = raw as ExtensionApi;
      return [];
    },
    install: async (source) => {
      expect(source instanceof Uint8Array).toBe(true);
      const api = saved;
      if (api === undefined) throw new Error("activate must run first");
      api.settings.set(GAMMA, "mode", "installed");
      api.commands.register(GAMMA, {
        id: "gamma.hello",
        title: "Gamma hello",
        run() {},
      });
      listed = [info(GAMMA, "running")];
      return { id: GAMMA, ok: true };
    },
    uninstall: async (id) => {
      expect(id).toBe(GAMMA);
      cleanups += 1;
      listed = [];
    },
  });
  await loader.start();
  expect(activations).toBe(1);

  const result = await loader.install(new Uint8Array([1, 2, 3]));
  expect(result.id).toBe(GAMMA);
  expect(result.ok).toBe(true);
  expect(host.kernel.hasOwner(GAMMA)).toBe(true);
  expect(host.kernel.getSetting(GAMMA, "mode")).toBe("installed");
  expect(host.kernel.listCommands().map((entry) => entry.id)).toContain(
    "gamma.hello",
  );
  const installed = loader.statuses().find((entry) => entry.id === GAMMA);
  expect(installed?.state).toBe("activated");

  const sharedApi = saved;
  if (sharedApi === undefined) throw new Error("activation was not called");
  await loader.uninstall(GAMMA);
  expect(cleanups).toBe(1);
  expect(host.kernel.hasOwner(GAMMA)).toBe(false);
  expect(loader.statuses().some((entry) => entry.id === GAMMA)).toBe(false);
  expect(codeOf(() => sharedApi.settings.set(GAMMA, "mode", "late"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  host.dispose();
});

test("new install admits only one unknown owner and rolls back on failure", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  host.kernel.registerSetting("core", {
    key: "token",
    label: "Token",
    kind: "secret",
  });
  host.kernel.setSetting("core", "token", "core-secret");
  let listed: NshExtensionInfo[] = [];
  let saved: ExtensionApi | undefined;
  const denied: string[] = [];
  const loader = new NshExtensionLoader(host, {
    list: () => listed,
    activate: async (raw) => {
      saved = raw as ExtensionApi;
      return [];
    },
    install: async () => {
      const api = saved;
      if (api === undefined) throw new Error("activate must run first");
      denied.push(codeOf(() => api.settings.set("core", "theme", "dark")));
      denied.push(codeOf(() => api.settings.get("core", "token")));
      api.settings.set(GAMMA, "mode", "temp");
      denied.push(codeOf(() => api.settings.set(GAMMA2, "mode", "other")));
      return { id: GAMMA, ok: false, error: new Error("exploded") };
    },
  });
  await loader.start();
  const result = await loader.install(GAMMA);
  expect(result.id).toBe(GAMMA);
  expect(result.ok).toBe(false);
  expect(result.error).toContain("exploded");
  expect(denied).toEqual([
    "ERR_KERNEL_DENIED",
    "ERR_KERNEL_DENIED",
    "ERR_KERNEL_DENIED",
  ]);
  expect(host.kernel.hasOwner(GAMMA)).toBe(false);
  expect(host.kernel.hasOwner(GAMMA2)).toBe(false);
  expect(host.kernel.hasOwner("core")).toBe(true);
  expect(host.kernel.getSetting("core", "token")).toBe("core-secret");
  expect(host.kernel.getSetting("core", "theme")).toBe(undefined);
  const failed = loader.statuses().find((entry) => entry.id === GAMMA);
  expect(failed?.state).toBe("activation-failed");
  expect(failed?.error).toContain("exploded");
  expect(
    host.kernel.diagnostics(GAMMA).some(
      (entry) => entry.code === "ERR_KERNEL_ACTIVATE_FAILED",
    ),
  ).toBe(true);
  host.dispose();
});

test("failed upgrade keeps existing owner; successful upgrade stays activated", async () => {
  const host = new PluginHost();
  host.syncOwners([
    { id: "core", trusted: true },
    ...Array.from({ length: KERNEL_LIMITS.maxOwners - 2 }, (_, index) => ({
      id: `com.example.scanline.fill${index}`,
    })),
  ]);
  let listed: NshExtensionInfo[] = [info(ALPHA, "running")];
  let saved: ExtensionApi | undefined;
  let failNext = true;
  let cleanups = 0;
  let restores = 0;
  const loader = new NshExtensionLoader(host, {
    list: () => listed,
    activate: async (raw) => {
      saved = raw as ExtensionApi;
      saved.settings.set(ALPHA, "mode", "v1");
      return [{ id: ALPHA, ok: true }];
    },
    install: async (source) => {
      expect(source).toBe(ALPHA);
      const api = saved;
      if (api === undefined) throw new Error("activate must run first");
      cleanups += 1;
      if (failNext) {
        api.settings.set(ALPHA, "mode", "broken");
        restores += 1;
        api.settings.set(ALPHA, "mode", "v1-restored");
        return { id: ALPHA, ok: false, error: new Error("upgrade broke") };
      }
      api.settings.set(ALPHA, "mode", "v2");
      listed = [{ ...info(ALPHA, "running"), version: "2.0.0", build: 2 }];
      return { id: ALPHA, ok: true };
    },
  });
  await loader.start();
  expect(host.kernel.getSetting(ALPHA, "mode")).toBe("v1");
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "activated",
  );

  const failed = await loader.install(ALPHA);
  expect(failed.id).toBe(ALPHA);
  expect(failed.ok).toBe(false);
  expect(failed.error).toContain("upgrade broke");
  expect(cleanups).toBe(1);
  expect(restores).toBe(1);
  expect(host.kernel.hasOwner(ALPHA)).toBe(true);
  expect(host.kernel.getSetting(ALPHA, "mode")).toBe("v1-restored");
  const sharedApi = saved;
  if (sharedApi === undefined) throw new Error("activation was not called");
  expect(codeOf(() => sharedApi.settings.set(ALPHA, "after", "kept"))).toBe(
    "NO_THROW",
  );
  expect(host.kernel.getSetting(ALPHA, "after")).toBe("kept");

  failNext = false;
  const upgraded = await loader.install(ALPHA);
  expect(upgraded.id).toBe(ALPHA);
  expect(upgraded.ok).toBe(true);
  expect(host.kernel.hasOwner(ALPHA)).toBe(true);
  expect(host.kernel.getSetting(ALPHA, "mode")).toBe("v2");
  expect(
    host.kernel.owners().filter((owner) => owner.id === ALPHA).length,
  ).toBe(1);
  const status = loader.statuses().find((entry) => entry.id === ALPHA);
  expect(status?.state).toBe("activated");
  expect(status?.error).toBe(undefined);
  expect(status?.version).toBe("2.0.0");
  host.dispose();
});

test("uninstall refuses host/unmanaged ids and preserves state on backend failure", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let listed: NshExtensionInfo[] = [info(ALPHA, "running")];
  let saved: ExtensionApi | undefined;
  let failUninstall = true;
  const loader = new NshExtensionLoader(host, {
    list: () => listed,
    activate: async (raw) => {
      saved = raw as ExtensionApi;
      saved.settings.set(ALPHA, "mode", "fast");
      return [{ id: ALPHA, ok: true }];
    },
    uninstall: async (id) => {
      expect(id).toBe(ALPHA);
      if (failUninstall) throw new Error("disk busy");
      listed = [];
    },
  });
  await loader.start();
  const coreMessage = await rejectionOf(() => loader.uninstall("core"));
  expect(coreMessage).toContain("not managed");
  expect(
    host.kernel.diagnostics("core").some(
      (entry) => entry.code === "ERR_KERNEL_DENIED",
    ),
  ).toBe(true);
  expect(host.kernel.hasOwner("core")).toBe(true);
  const unknown = await rejectionOf(() =>
    loader.uninstall("com.example.scanline.unknown"),
  );
  expect(unknown).toContain("not managed");
  const invalid = await rejectionOf(() => loader.uninstall("bad id!"));
  expect(invalid).toContain("invalid extension id");

  const failed = await rejectionOf(() => loader.uninstall(ALPHA));
  expect(failed).toContain("disk busy");
  expect(host.kernel.hasOwner(ALPHA)).toBe(true);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "activated",
  );
  const sharedApi = saved;
  if (sharedApi === undefined) throw new Error("activation was not called");
  expect(codeOf(() => sharedApi.settings.set(ALPHA, "kept", "yes"))).toBe(
    "NO_THROW",
  );

  failUninstall = false;
  await loader.uninstall(ALPHA);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(loader.statuses().some((entry) => entry.id === ALPHA)).toBe(false);
  expect(codeOf(() => sharedApi.settings.set(ALPHA, "late", "no"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  host.dispose();
});

test("install validates source, backend support and owner capacity", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let backendInstalls = 0;
  const idle = new NshExtensionLoader(host, {
    list: () => [],
    activate: async () => [],
    install: async () => {
      backendInstalls += 1;
      return { id: GAMMA, ok: true };
    },
  });
  const notStarted = await rejectionOf(() =>
    idle.install(new Uint8Array([1])),
  );
  expect(notStarted).toContain("not running");

  const unsupported = new NshExtensionLoader(host, {
    list: () => [],
    activate: async () => [],
  });
  await unsupported.start();
  expect(
    await rejectionOf(() => unsupported.install(new Uint8Array([1]))),
  ).toContain("not supported");
  expect(
    await rejectionOf(() => unsupported.uninstall(ALPHA)),
  ).toContain("not supported");

  await idle.start();
  expect(await rejectionOf(() => idle.install("bad id!"))).toContain(
    "invalid extension id",
  );
  expect(
    await rejectionOf(() => idle.install(new Uint8Array(0))),
  ).toContain("empty");
  expect(
    await rejectionOf(() => idle.install(new ArrayBuffer(0))),
  ).toContain("empty");
  const huge = new Uint8Array(1);
  Object.defineProperty(huge, "byteLength", {
    value: NSH_EXTENSION_MAX_PACKAGE_BYTES + 1,
  });
  expect(await rejectionOf(() => idle.install(huge))).toContain(
    "exceeds limit",
  );
  expect(backendInstalls).toBe(0);

  const fullHost = new PluginHost();
  const specs = Array.from({ length: KERNEL_LIMITS.maxOwners }, (_, index) => ({
    id: index === 0 ? "core" : `com.example.scanline.host${index}`,
    ...(index === 0 ? { trusted: true } : {}),
  }));
  fullHost.syncOwners(specs);
  let fullInstalls = 0;
  const full = new NshExtensionLoader(fullHost, {
    list: () => [],
    activate: async () => [],
    install: async () => {
      fullInstalls += 1;
      return { id: GAMMA, ok: true };
    },
  });
  await full.start();
  const fullResult = await full.install(GAMMA);
  expect(fullResult.ok).toBe(false);
  expect(fullResult.error).toContain("owner limit");
  expect(fullInstalls).toBe(0);
  expect(
    fullHost.kernel.diagnostics(GAMMA).some(
      (entry) => entry.code === "ERR_KERNEL_LIMIT",
    ),
  ).toBe(true);
  host.dispose();
  fullHost.dispose();
});

test("dispose during pending install revokes the admitted owner", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let saved: ExtensionApi | undefined;
  let entered: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release: (value: unknown) => void = () => {};
  const pending = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  const loader = new NshExtensionLoader(host, {
    list: () => [],
    activate: async (raw) => {
      saved = raw as ExtensionApi;
      return [];
    },
    install: async () => {
      const api = saved;
      if (api === undefined) throw new Error("activate must run first");
      api.settings.set(GAMMA, "mode", "pending");
      entered();
      return pending;
    },
  });
  await loader.start();
  const installing = loader.install(GAMMA);
  await started;
  expect(host.kernel.hasOwner(GAMMA)).toBe(true);
  const sharedApi = saved;
  if (sharedApi === undefined) throw new Error("activation was not called");
  loader.dispose();
  expect(host.kernel.hasOwner(GAMMA)).toBe(false);
  expect(codeOf(() => sharedApi.settings.set(GAMMA, "late", "no"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  release({ id: GAMMA, ok: true });
  const result = await installing;
  expect(result.ok).toBe(false);
  expect(host.kernel.hasOwner(GAMMA)).toBe(false);
  expect(host.kernel.hasOwner("core")).toBe(true);
  host.dispose();
});

test("malformed install results and backend rejections are sanitized", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const esc = String.fromCharCode(27);
  let mode: "malformed" | "reject" = "malformed";
  const loader = new NshExtensionLoader(host, {
    list: () => [],
    activate: async () => [],
    install: async () => {
      if (mode === "reject") {
        throw new Error(`backend ${esc}[31m${String.fromCharCode(0x202e)}`);
      }
      return { id: "bad id!", ok: true };
    },
  });
  await loader.start();
  const malformed = await loader.install(GAMMA);
  expect(malformed.id).toBe(GAMMA);
  expect(malformed.ok).toBe(false);
  expect(malformed.error).toContain("invalid result");
  const first = loader.statuses().find((entry) => entry.id === GAMMA);
  expect(first?.state).toBe("activation-failed");

  mode = "reject";
  const rejected = await loader.install(GAMMA);
  expect(rejected.ok).toBe(false);
  const second = loader.statuses().find((entry) => entry.id === GAMMA);
  expect(second?.state).toBe("activation-failed");
  expect(second?.error?.includes(esc)).toBe(false);
  expect(second?.error?.includes(String.fromCharCode(0x202e))).toBe(false);
  expect(rejected.error?.includes(esc)).toBe(false);
  host.dispose();
});

test("safe mode before start defers activation, blocks runtime installs and activates when turned off", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let activations = 0;
  let installs = 0;
  const backend: NshExtensionsBackend = {
    list: () => [info(ALPHA), info(BETA)],
    activate: async (raw) => {
      activations += 1;
      const api = raw as ExtensionApi;
      api.commands.register(ALPHA, {
        id: "alpha.hello",
        title: "Alpha hello",
        run() {},
      });
      api.commands.register(BETA, {
        id: "beta.hello",
        title: "Beta hello",
        run() {},
      });
      return [
        { id: ALPHA, ok: true },
        { id: BETA, ok: true },
      ];
    },
    install: async () => {
      installs += 1;
      return { id: GAMMA, ok: true };
    },
  };
  const loader = new NshExtensionLoader(host, backend);
  await loader.setSafeMode(true);
  expect(loader.safeMode).toBe(true);
  await loader.start();
  expect(activations).toBe(0);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(loader.statuses().map((entry) => entry.state)).toEqual([
    "blocked",
    "blocked",
  ]);

  const blocked = await loader.install(ALPHA);
  expect(blocked.ok).toBe(false);
  expect(blocked.error).toContain("safe mode");
  expect(installs).toBe(0);
  expect(
    host.kernel
      .diagnostics(ALPHA)
      .some((entry) => entry.code === "ERR_KERNEL_SAFE_MODE"),
  ).toBe(true);

  await loader.setSafeMode(false);
  expect(loader.safeMode).toBe(false);
  expect(activations).toBe(1);
  expect(host.kernel.hasOwner(ALPHA)).toBe(true);
  expect(host.kernel.listCommands().map((entry) => entry.id)).toEqual([
    "alpha.hello",
    "beta.hello",
  ]);
  expect(loader.statuses().map((entry) => entry.state)).toEqual([
    "activated",
    "activated",
  ]);
});

test("safe mode after activation revokes the shared API and owner state; exiting needs a restart", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let activations = 0;
  let installs = 0;
  let uninstalls = 0;
  let captured: ExtensionApi | null = null;
  const backend: NshExtensionsBackend = {
    list: () => [info(ALPHA)],
    activate: async (raw) => {
      activations += 1;
      captured = raw as ExtensionApi;
      captured.commands.register(ALPHA, {
        id: "alpha.hello",
        title: "Alpha hello",
        run() {},
      });
      return [{ id: ALPHA, ok: true }];
    },
    install: async () => {
      installs += 1;
      return { id: ALPHA, ok: true };
    },
    uninstall: async () => {
      uninstalls += 1;
    },
  };
  const loader = new NshExtensionLoader(host, backend);
  await loader.start();
  expect(host.kernel.hasOwner(ALPHA)).toBe(true);
  expect(captured).not.toBeNull();

  await loader.setSafeMode(true);
  expect(loader.safeMode).toBe(true);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(host.kernel.listCommands()).toEqual([]);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "blocked",
  );
  // The still-running package keeps its API reference, but the shared facade
  // now denies calls from an owner outside the live allow-set.
  let denied = "";
  try {
    captured!.settings.set(ALPHA, "mode", "fast");
  } catch (cause) {
    denied = cause instanceof KernelError ? cause.code : "non-kernel";
  }
  expect(denied).toBe("ERR_KERNEL_DENIED");

  await loader.setSafeMode(false);
  expect(loader.safeMode).toBe(false);
  // NSH activates a package only once; the host asks for a restart instead of
  // pretending the package is running again.
  expect(activations).toBe(1);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "blocked",
  );
  expect(
    host.kernel
      .diagnostics(ALPHA)
      .some(
        (entry) =>
          entry.code === "ERR_KERNEL_SAFE_MODE" &&
          entry.message.includes("restart"),
      ),
  ).toBe(true);

  // A blocked owner cannot be re-admitted through a runtime install before
  // the restart, whether the source names it or the backend resolves to it.
  const reinstalled = await loader.install(ALPHA);
  expect(reinstalled.ok).toBe(false);
  expect(reinstalled.error).toContain("safe mode");
  expect(installs).toBe(0);
  const resolved = await loader.install("com.example.scanline.other");
  expect(resolved.ok).toBe(false);
  expect(resolved.error).toContain("safe mode");
  expect(installs).toBe(1);
  expect(uninstalls).toBe(1);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "blocked",
  );
});

test("disable revokes an active package, blocks runtime reinstall and needs a restart to enable", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let installs = 0;
  let uninstalls = 0;
  let captured: ExtensionApi | null = null;
  const backend: NshExtensionsBackend = {
    list: () => [info(ALPHA), info(BETA)],
    activate: async (raw) => {
      captured = raw as ExtensionApi;
      captured.commands.register(ALPHA, {
        id: "alpha.hello",
        title: "Alpha hello",
        run() {},
      });
      captured.commands.register(BETA, {
        id: "beta.hello",
        title: "Beta hello",
        run() {},
      });
      return [
        { id: ALPHA, ok: true },
        { id: BETA, ok: true },
      ];
    },
    install: async () => {
      installs += 1;
      return { id: ALPHA, ok: true };
    },
    uninstall: async () => {
      uninstalls += 1;
    },
  };
  const loader = new NshExtensionLoader(host, backend);
  expect(await loader.disable(ALPHA)).toBe(false);
  await loader.start();
  expect(await loader.disable(ALPHA)).toBe(true);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(host.kernel.listCommands().map((entry) => entry.id)).toEqual([
    "beta.hello",
  ]);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "disabled",
  );
  let denied = "";
  try {
    captured!.settings.set(ALPHA, "mode", "fast");
  } catch (cause) {
    denied = cause instanceof KernelError ? cause.code : "non-kernel";
  }
  expect(denied).toBe("ERR_KERNEL_DENIED");

  const direct = await loader.install(ALPHA);
  expect(direct.ok).toBe(false);
  expect(direct.error).toContain("disabled");
  expect(installs).toBe(0);
  const resolved = await loader.install("com.example.scanline.other");
  expect(resolved.ok).toBe(false);
  expect(resolved.error).toContain("disabled");
  expect(installs).toBe(1);
  expect(uninstalls).toBe(1);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "disabled",
  );
  expect(
    host.kernel
      .diagnostics(ALPHA)
      .some((entry) => entry.code === "ERR_KERNEL_DENIED"),
  ).toBe(true);

  expect(await loader.enable(ALPHA)).toBe(false);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "blocked",
  );
  expect(
    host.kernel
      .diagnostics(ALPHA)
      .some((entry) => entry.code === "ERR_KERNEL_RESTART_REQUIRED"),
  ).toBe(true);

  expect(await loader.disable("core")).toBe(false);
  expect(await loader.disable("bad id!")).toBe(false);
  await loader.uninstall(ALPHA);
  expect(loader.statuses().some((entry) => entry.id === ALPHA)).toBe(false);
  expect(host.kernel.hasOwner(BETA)).toBe(true);
  host.dispose();
});

test("reload needs a restart and incompatible packages keep their state", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let uninstalls = 0;
  const backend: NshExtensionsBackend = {
    list: () => [info(ALPHA), info(LEGACY, "incompatible")],
    activate: async (raw) => {
      const api = raw as ExtensionApi;
      api.commands.register(ALPHA, {
        id: "alpha.hello",
        title: "Alpha hello",
        run() {},
      });
      return [{ id: ALPHA, ok: true }];
    },
    uninstall: async () => {
      uninstalls += 1;
    },
  };
  const loader = new NshExtensionLoader(host, backend);
  await loader.start();

  expect(await loader.disable(LEGACY)).toBe(true);
  expect(loader.statuses().find((entry) => entry.id === LEGACY)?.state).toBe(
    "disabled",
  );
  expect(await loader.enable(LEGACY)).toBe(false);
  expect(loader.statuses().find((entry) => entry.id === LEGACY)?.state).toBe(
    "incompatible",
  );

  expect(await loader.reload(ALPHA)).toBe(false);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "blocked",
  );
  expect(
    host.kernel
      .diagnostics(ALPHA)
      .some((entry) => entry.code === "ERR_KERNEL_RESTART_REQUIRED"),
  ).toBe(true);
  expect(uninstalls).toBe(0);

  const idle = new NshExtensionLoader(new PluginHost(), backend);
  expect(await idle.enable(ALPHA)).toBe(false);
  expect(await idle.disable(ALPHA)).toBe(false);
  expect(await idle.reload(ALPHA)).toBe(false);
  host.dispose();
});

test("a package disabled before activation stays excluded when safe mode ends", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  let activations = 0;
  const backend: NshExtensionsBackend = {
    list: () => [info(ALPHA), info(BETA)],
    activate: async (raw) => {
      activations += 1;
      const api = raw as ExtensionApi;
      api.commands.register(BETA, {
        id: "beta.hello",
        title: "Beta hello",
        run() {},
      });
      return [
        { id: ALPHA, ok: true },
        { id: BETA, ok: true },
      ];
    },
  };
  const loader = new NshExtensionLoader(host, backend);
  await loader.setSafeMode(true);
  await loader.start();
  expect(await loader.disable(ALPHA)).toBe(true);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "disabled",
  );
  // Enabling while safe mode is still on parks it as blocked again.
  expect(await loader.enable(ALPHA)).toBe(false);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "blocked",
  );
  expect(await loader.disable(ALPHA)).toBe(true);

  await loader.setSafeMode(false);
  expect(activations).toBe(1);
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(host.kernel.hasOwner(BETA)).toBe(true);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "disabled",
  );
  expect(loader.statuses().find((entry) => entry.id === BETA)?.state).toBe(
    "activated",
  );
  host.dispose();
});

test("presetDisabled skips packages during startup and is ignored once started", async () => {
  const host = new PluginHost();
  host.syncOwners([{ id: "core", trusted: true }]);
  const activated: string[] = [];
  let denied = "";
  const backend: NshExtensionsBackend = {
    list: () => [info(ALPHA, "running"), info(BETA, "running")],
    activate: async (raw) => {
      const api = raw as ExtensionApi;
      try {
        api.commands.register(ALPHA, {
          id: "alpha.hello",
          title: "Alpha hello",
          run() {},
        });
        activated.push(ALPHA);
      } catch (cause) {
        denied = cause instanceof KernelError ? cause.code : "non-kernel";
      }
      api.commands.register(BETA, {
        id: "beta.hello",
        title: "Beta hello",
        run() {},
      });
      activated.push(BETA);
      return [
        { id: ALPHA, ok: true },
        { id: BETA, ok: true },
      ];
    },
  };
  const loader = new NshExtensionLoader(host, backend);
  loader.presetDisabled([ALPHA, "bad id!", "core"]);
  await loader.start();
  expect(activated).toEqual([BETA]);
  expect(denied).toBe("ERR_KERNEL_DENIED");
  expect(host.kernel.hasOwner(ALPHA)).toBe(false);
  expect(host.kernel.hasOwner(BETA)).toBe(true);
  expect(loader.statuses().find((entry) => entry.id === ALPHA)?.state).toBe(
    "disabled",
  );
  expect(loader.statuses().find((entry) => entry.id === BETA)?.state).toBe(
    "activated",
  );
  // After startup the seed is ignored; only disable() changes live state.
  loader.presetDisabled([BETA]);
  expect(host.kernel.hasOwner(BETA)).toBe(true);
  expect(loader.statuses().find((entry) => entry.id === BETA)?.state).toBe(
    "activated",
  );
  expect(await loader.disable(BETA)).toBe(true);
  expect(loader.statuses().find((entry) => entry.id === BETA)?.state).toBe(
    "disabled",
  );
  host.dispose();
});
