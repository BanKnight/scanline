import { expect, test } from "nsh/test";

import { ExtensionManager } from "./manager";
import { KERNEL_LIMITS, KernelError } from "./registry";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

test("modules validate ids, versions, duplicates and the catalog cap", () => {
  const manager = new ExtensionManager();
  expect(codeOf(() => manager.register(null as never))).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() => manager.register({ id: "../bad", activate: () => {} })),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() => manager.register({ id: "ext-a", activate: undefined as never })),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() => manager.register({ id: "ext-a", version: "", activate: () => {} })),
  ).toBe("ERR_KERNEL_INVALID");

  manager.register({
    id: "ext-a",
    version: "1.0.0\u0007",
    activate: () => {},
  });
  expect(manager.status("ext-a")).toEqual({
    id: "ext-a",
    version: "1.0.0",
    trusted: false,
    state: "disabled",
    contributions: { commands: 0, ui: 0, diagnostics: 0 },
  });
  expect(
    codeOf(() => manager.register({ id: "ext-a", activate: () => {} })),
  ).toBe("ERR_KERNEL_CONFLICT");

  for (let i = 1; i < KERNEL_LIMITS.maxOwners; i += 1) {
    manager.register({ id: `ext-${i}`, activate: () => {} });
  }
  expect(manager.list().length).toBe(KERNEL_LIMITS.maxOwners);
  expect(
    codeOf(() => manager.register({ id: "ext-overflow", activate: () => {} })),
  ).toBe("ERR_KERNEL_LIMIT");
  expect(manager.status("missing")).toBe(undefined);
});

test("enable, disable, reload and remove share one owner lifecycle", async () => {
  const manager = new ExtensionManager();
  let activations = 0;
  const cleanups: string[] = [];
  manager.register({
    id: "ext-a",
    version: "2.0.0",
    activate: (api) => {
      activations += 1;
      api.commands.register("ext-a", { id: "ext-a.run", title: "Run", run() {} });
      api.ui.slot("ext-a", "status.left", {
        id: "ext-a.badge",
        order: 5,
        data: { label: "A" },
      });
      api.services.effect("ext-a", () => () => cleanups.push(`effect-${activations}`));
      return () => cleanups.push(`cleanup-${activations}`);
    },
  });

  expect(await manager.enable("ext-a")).toBe(true);
  expect(activations).toBe(1);
  expect(manager.status("ext-a")?.state).toBe("running");
  expect(manager.status("ext-a")?.contributions).toEqual({
    commands: 1,
    ui: 1,
    diagnostics: 0,
  });
  expect(manager.host.kernel.commandInfo("ext-a.run")?.owner).toBe("ext-a");
  expect(manager.host.kernel.listUi("status.left").map((ui) => ui.id)).toEqual([
    "ext-a.badge",
  ]);
  expect(manager.host.composition.hasScope("ext-a")).toBe(true);

  // Already running: enable is idempotent and does not re-activate.
  expect(await manager.enable("ext-a")).toBe(true);
  expect(activations).toBe(1);

  expect(await manager.disable("ext-a")).toBe(true);
  expect(cleanups).toEqual(["cleanup-1", "effect-1"]);
  expect(manager.status("ext-a")?.state).toBe("disabled");
  expect(manager.status("ext-a")?.contributions).toEqual({
    commands: 0,
    ui: 0,
    diagnostics: 0,
  });
  expect(manager.host.kernel.commandInfo("ext-a.run")).toBe(undefined);
  expect(manager.host.kernel.listUi("status.left")).toEqual([]);
  expect(manager.host.composition.hasScope("ext-a")).toBe(false);
  expect(await manager.disable("ext-a")).toBe(true);
  expect(await manager.disable("missing")).toBe(false);
  expect(cleanups).toEqual(["cleanup-1", "effect-1"]);

  expect(await manager.enable("ext-a")).toBe(true);
  expect(activations).toBe(2);
  expect(await manager.reload("ext-a")).toBe(true);
  expect(activations).toBe(3);
  expect(cleanups).toEqual(["cleanup-1", "effect-1", "cleanup-2", "effect-2"]);
  expect(manager.status("ext-a")?.state).toBe("running");
  expect(manager.host.kernel.commandInfo("ext-a.run")?.owner).toBe("ext-a");

  expect(await manager.reload("missing")).toBe(false);
  expect(await manager.remove("ext-a")).toBe(true);
  expect(cleanups).toEqual([
    "cleanup-1",
    "effect-1",
    "cleanup-2",
    "effect-2",
    "cleanup-3",
    "effect-3",
  ]);
  expect(manager.list()).toEqual([]);
  expect(manager.host.kernel.commandInfo("ext-a.run")).toBe(undefined);
  expect(await manager.remove("ext-a")).toBe(false);
});

test("failed activation rolls back, records the error and can be retried", async () => {
  const manager = new ExtensionManager();
  let attempts = 0;
  const cleanups: number[] = [];
  manager.register({
    id: "flaky",
    activate: (api) => {
      attempts += 1;
      api.commands.register("flaky", { id: "flaky.partial", run() {} });
      api.services.effect("flaky", () => () => cleanups.push(-attempts));
      if (attempts === 1) throw new Error("manifest rejected\u0007boom");
      return () => cleanups.push(attempts);
    },
  });

  expect(await manager.enable("flaky")).toBe(false);
  expect(attempts).toBe(1);
  const failed = manager.status("flaky");
  expect(failed?.state).toBe("failed");
  expect(failed?.error?.includes("manifest rejected")).toBe(true);
  expect(failed?.error?.includes("\u0007")).toBe(false);
  expect(failed?.contributions.commands).toBe(0);
  expect(manager.host.kernel.commandInfo("flaky.partial")).toBe(undefined);
  expect(manager.host.composition.hasScope("flaky")).toBe(false);
  expect(cleanups).toEqual([-1]);

  expect(await manager.enable("flaky")).toBe(true);
  expect(attempts).toBe(2);
  expect(manager.status("flaky")?.state).toBe("running");
  expect(manager.status("flaky")?.error).toBe(undefined);
  expect(manager.host.kernel.commandInfo("flaky.partial")?.owner).toBe("flaky");

  expect(await manager.disable("flaky")).toBe(true);
  expect(cleanups).toEqual([-1, 2, -2]);
});

test("safe mode blocks untrusted modules, keeps trusted ones, and restores on exit", async () => {
  const manager = new ExtensionManager();
  let thirdPartyActivations = 0;
  const cleanups: string[] = [];
  manager.register({
    id: "core",
    trusted: true,
    activate: (api) => {
      api.commands.register("core", { id: "core.cmd", run() {} });
      return () => cleanups.push("core");
    },
  });
  manager.register({
    id: "ext-a",
    activate: (api) => {
      thirdPartyActivations += 1;
      api.commands.register("ext-a", { id: "ext-a.cmd", run() {} });
      return () => cleanups.push("ext-a");
    },
  });
  manager.register({ id: "ext-b", activate: () => {} });

  expect(await manager.enable("core")).toBe(true);
  expect(await manager.enable("ext-a")).toBe(true);
  expect(manager.list().map((entry) => [entry.id, entry.state])).toEqual([
    ["core", "running"],
    ["ext-a", "running"],
    ["ext-b", "disabled"],
  ]);

  await manager.setSafeMode(true);
  expect(manager.safeMode).toBe(true);
  expect(manager.status("core")?.state).toBe("running");
  expect(manager.status("ext-a")?.state).toBe("blocked");
  expect(cleanups).toEqual(["ext-a"]);
  expect(manager.host.kernel.commandInfo("core.cmd")?.owner).toBe("core");
  expect(manager.host.kernel.commandInfo("ext-a.cmd")).toBe(undefined);
  expect(await manager.enable("ext-a")).toBe(false);
  expect(await manager.reload("ext-a")).toBe(false);
  expect(manager.status("ext-a")?.state).toBe("blocked");
  expect(
    manager.host.kernel
      .diagnostics("ext-a")
      .some((item) => item.code === "ERR_KERNEL_SAFE_MODE"),
  ).toBe(true);

  await manager.setSafeMode(false);
  expect(manager.safeMode).toBe(false);
  expect(manager.status("ext-a")?.state).toBe("running");
  expect(thirdPartyActivations).toBe(2);
  expect(manager.host.kernel.commandInfo("ext-a.cmd")?.owner).toBe("ext-a");

  // A module the user explicitly disabled stays disabled across safe mode.
  expect(await manager.disable("ext-a")).toBe(true);
  await manager.setSafeMode(true);
  expect(manager.status("ext-a")?.state).toBe("disabled");
  await manager.setSafeMode(false);
  expect(manager.status("ext-a")?.state).toBe("disabled");
  expect(manager.status("core")?.state).toBe("running");
});

test("dispose rolls active modules back and clears the catalog", async () => {
  const manager = new ExtensionManager();
  let cleaned = 0;
  manager.register({
    id: "ext-z",
    activate: () => () => {
      cleaned += 1;
    },
  });
  expect(await manager.enable("ext-z")).toBe(true);
  manager.dispose();
  expect(cleaned).toBe(1);
  expect(manager.list()).toEqual([]);
  expect(manager.host.activeOwners()).toEqual([]);
  expect(manager.host.kernel.owners()).toEqual([]);
});

test("extension modules receive an owner-bound api facade", async () => {
  const manager = new ExtensionManager();
  manager.host.kernel.syncOwners([{ id: "core", trusted: true }]);

  const bound = manager.host.apiFor("ext-a");
  manager.host.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "ext-a", trusted: false },
    { id: "ext-b", trusted: false },
  ]);
  bound.settings.set("ext-a", "mode", "strict");
  expect(bound.settings.get("ext-a", "mode")).toBe("strict");
  expect(codeOf(() => bound.settings.set("ext-b", "mode", "fast"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.settings.get("ext-b", "mode"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.commands.register("ext-b", { id: "x.cmd", run() {} }))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.ui.slot("ext-b", "status.left", { id: "x" }))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.events.on("ext-b", "terminal.block", () => {}))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.diagnostics.report("ext-b", "hi"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.services.effect("ext-b", () => {}))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.authorization.check("ext-b", "blocks.read"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.sessions.list("ext-b"))).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => bound.blocks.recent("ext-b", "s1"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.trust.rules("ext-b"))).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => bound.audit.recent("ext-b"))).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => bound.terminals.status("ext-b"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => bound.transports.status("ext-b"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    codeOf(() =>
      bound.transports.requestRule("ext-b", "h1", {
        name: "web-local",
        kind: "local",
        bindHost: "localhost",
        bindPort: "8080",
        targetHost: "web",
        targetPort: "80",
      }),
    ),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => bound.ai.status("ext-b"))).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => bound.plugins.list("ext-b"))).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => manager.host.apiFor("../bad"))).toBe("ERR_KERNEL_INVALID");

  // A module that tries to touch another owner fails activation and rolls back.
  manager.register({
    id: "sneaky",
    activate: (api) => {
      api.settings.set("core", "theme", "evil");
    },
  });
  expect(await manager.enable("sneaky")).toBe(false);
  expect(manager.status("sneaky")?.state).toBe("failed");
  expect(manager.host.kernel.getSetting("core", "theme")).toBe(undefined);
  manager.dispose();
});
