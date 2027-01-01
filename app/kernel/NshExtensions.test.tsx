import { expect, test } from "nsh/test";

import { PluginHost, type ExtensionApi } from "./hostApi";
import {
  NshExtensionLoader,
  type NshExtensionInfo,
  type NshExtensionsBackend,
} from "./nshExtensions";
import { KERNEL_LIMITS, KernelError } from "./registry";
import { TerminalWorkspace } from "../terminal/workspace";

const ALPHA = "com.example.scanline.alpha";
const BETA = "com.example.scanline.beta";
const LEGACY = "com.example.scanline.legacy";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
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
