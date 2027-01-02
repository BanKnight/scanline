import { expect, test } from "nsh/test";

import { createExtensionApi, LifecycleGate, PluginHost } from "./hostApi";
import { TerminalWorkspace } from "../terminal/workspace";
import {
  KERNEL_API_VERSION,
  KERNEL_LIMITS,
  KernelError,
  PluginKernel,
  type Disposer,
  type OwnerSpec,
} from "./registry";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

async function asyncCodeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

function owners(count: number, trusted = false): OwnerSpec[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `owner-${index}`,
    trusted,
  }));
}

test("owner sync rejects invalid, duplicate and excessive owners", () => {
  const kernel = new PluginKernel();
  expect(codeOf(() => kernel.syncOwners([{ id: "../bad" }]))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => kernel.syncOwners([{ id: "a" }, { id: "a" }]))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() => kernel.syncOwners(owners(KERNEL_LIMITS.maxOwners + 1))),
  ).toBe("ERR_KERNEL_LIMIT");
  expect(kernel.syncOwners(owners(KERNEL_LIMITS.maxOwners)).length).toBe(0);
  expect(kernel.owners().length).toBe(KERNEL_LIMITS.maxOwners);
});

test("unknown owners are rejected and recorded in diagnostics", () => {
  const kernel = new PluginKernel();
  expect(
    codeOf(() => kernel.registerCommand("ghost", { id: "ghost.run", run() {} })),
  ).toBe("ERR_KERNEL_UNKNOWN_OWNER");
  expect(
    codeOf(() => kernel.on("ghost", "terminal.block", () => {})),
  ).toBe("ERR_KERNEL_UNKNOWN_OWNER");
  expect(codeOf(() => kernel.getSetting("ghost", "key"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );
  expect(codeOf(() => kernel.setSetting("ghost", "key", "v"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );
  const diagnostics = kernel.diagnostics();
  expect(diagnostics.length).toBe(4);
  expect(diagnostics[0].owner).toBe("ghost");
  expect(diagnostics[0].code).toBe("ERR_KERNEL_UNKNOWN_OWNER");
  expect(diagnostics[0].level).toBe("warn");
});

test("commands register, list, run, dispose and isolate handler failures", async () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "ext-a" }]);
  const calls: unknown[] = [];
  const dispose = kernel.registerCommand("ext-a", {
    id: "ext-a.say",
    title: "Say hello\u0007",
    run(args) {
      calls.push(args);
    },
  });
  expect(kernel.listCommands()).toEqual([
    { id: "ext-a.say", owner: "ext-a", title: "Say hello" },
  ]);
  expect(kernel.commandInfo("ext-a.say")?.owner).toBe("ext-a");
  expect(await kernel.runCommand("ext-a.say", { text: "hi" })).toBe(true);
  expect(calls).toEqual([{ text: "hi" }]);
  expect(await kernel.runCommand("missing.command")).toBe(false);

  kernel.registerCommand("ext-a", {
    id: "ext-a.fail",
    run() {
      throw new Error("boom");
    },
  });
  expect(await kernel.runCommand("ext-a.fail")).toBe(false);
  expect(kernel.diagnostics("ext-a").some((d) => d.code === "ERR_KERNEL_COMMAND_FAILED")).toBe(true);

  kernel.registerCommand("ext-a", {
    id: "ext-a.reject",
    async run() {
      throw new Error("nope");
    },
  });
  expect(await kernel.runCommand("ext-a.reject")).toBe(false);
  expect(
    kernel.diagnostics("ext-a").filter((d) => d.code === "ERR_KERNEL_COMMAND_FAILED").length,
  ).toBe(2);

  dispose();
  dispose();
  expect(kernel.commandInfo("ext-a.say")).toBe(undefined);
  expect(await kernel.runCommand("ext-a.say")).toBe(false);
  expect(kernel.listCommands().map((c) => c.id)).toEqual(["ext-a.fail", "ext-a.reject"]);
});

test("command titles may be providers resolved on every listing", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "ext-a" }]);
  const bell = String.fromCharCode(7);
  let label = "New tab";
  kernel.registerCommand("core", {
    id: "core.dynamic",
    title: () => `${label}${bell}`,
    run() {},
  });
  expect(kernel.commandInfo("core.dynamic")?.title).toBe("New tab");
  label = "新建标签";
  expect(
    kernel.listCommands().find((entry) => entry.id === "core.dynamic")?.title,
  ).toBe("新建标签");
  kernel.registerCommand("ext-a", {
    id: "ext-a.throwing-title",
    title: () => {
      throw new Error("boom");
    },
    run() {},
  });
  expect(kernel.commandInfo("ext-a.throwing-title")).toEqual({
    id: "ext-a.throwing-title",
    owner: "ext-a",
    title: "",
  });
});

test("themes validate palettes, resolve providers per read and roll back on dispose", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "ext-a" }, { id: "ext-b" }]);
  const bell = String.fromCharCode(7);
  let label = "Neon";
  const dispose = kernel.registerTheme("core", {
    id: "neon",
    label: () => `${label}${bell}`,
    hint: { en: "Neon glow", "zh-CN": "霓虹" },
    accent: "warning",
    cursorSlot: 4,
    palette: {
      background: "#102030",
      ansi: Array.from({ length: 16 }, (_, index) =>
        index === 0 ? "#102030" : `#${index.toString(16).padStart(2, "0")}A0B0`,
      ),
    },
    order: 2,
  });
  expect(kernel.themeInfo("neon")).toEqual({
    owner: "core",
    id: "neon",
    label: "Neon",
    hint: "Neon glow",
    hintLocales: { en: "Neon glow", "zh-CN": "霓虹" },
    accent: "warning",
    cursorSlot: 4,
    order: 2,
    palette: {
      background: "#102030",
      ansi: [
        "#102030",
        "#01A0B0", "#02A0B0", "#03A0B0", "#04A0B0", "#05A0B0", "#06A0B0",
        "#07A0B0", "#08A0B0", "#09A0B0", "#0AA0B0", "#0BA0B0", "#0CA0B0",
        "#0DA0B0", "#0EA0B0", "#0FA0B0",
      ],
    },
  });
  label = "霓虹灯";
  expect(kernel.themeInfo("neon")?.label).toBe("霓虹灯");
  expect(kernel.themeInfo("neon")?.labelLocales).toBe(undefined);

  // Invalid ids/palettes/slots are rejected before touching the registry.
  expect(codeOf(() => kernel.registerTheme("ext-a", {
    id: "Bad Id",
    label: "Bad",
  }))).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => kernel.registerTheme("ext-a", {
    id: "bad",
    label: "Bad",
    palette: { background: "#000000", ansi: ["#000000"] },
  }))).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => kernel.registerTheme("ext-a", {
    id: "bad",
    label: "Bad",
    palette: {
      background: "#000000",
      ansi: Array.from({ length: 16 }, (_, index) =>
        index === 0 ? "#111111" : "#000000",
      ),
    },
  }))).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => kernel.registerTheme("ext-a", {
    id: "bad",
    label: "Bad",
    cursorSlot: 16,
  }))).toBe("ERR_KERNEL_INVALID");

  // Labels are bounded and a throwing provider falls back to the id.
  kernel.registerTheme("ext-a", {
    id: "wide",
    label: "x".repeat(200),
    hint: { en: "hint" },
  });
  expect(kernel.themeInfo("wide")?.label.length).toBe(KERNEL_LIMITS.themeLabelChars);
  kernel.registerTheme("ext-a", {
    id: "broken",
    label: () => {
      throw new Error("boom");
    },
  });
  expect(kernel.themeInfo("broken")?.label).toBe("broken");

  // Conflicts require replace; untrusted owners cannot replace; a trusted
  // replacement restores the previous definition on dispose.
  expect(codeOf(() => kernel.registerTheme("ext-b", {
    id: "neon",
    label: "Hijack",
  }))).toBe("ERR_KERNEL_CONFLICT");
  expect(codeOf(() => kernel.registerTheme("ext-b", {
    id: "neon",
    label: "Hijack",
  }, { replace: true }))).toBe("ERR_KERNEL_UNTRUSTED_REPLACE");
  const replace = kernel.registerTheme("core", {
    id: "neon",
    label: "Replacement",
  }, { replace: true });
  expect(kernel.themeInfo("neon")?.label).toBe("Replacement");
  replace();
  expect(kernel.themeInfo("neon")?.label).toBe("霓虹灯");
  dispose();
  expect(kernel.themeInfo("neon")).toBe(undefined);
  expect(kernel.listThemes().map((entry) => entry.id)).toEqual(["wide", "broken"]);
  expect(kernel.snapshot().themes.map((entry) => entry.id)).toEqual(["wide", "broken"]);
});

test("command conflicts keep the old owner; only trusted owners replace and restore on dispose", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "ext-a" },
    { id: "ext-b" },
  ]);
  const disposeA = kernel.registerCommand("ext-a", {
    id: "shared.cmd",
    run() {},
  });
  expect(
    codeOf(() => kernel.registerCommand("ext-b", { id: "shared.cmd", run() {} })),
  ).toBe("ERR_KERNEL_CONFLICT");
  expect(kernel.commandInfo("shared.cmd")?.owner).toBe("ext-a");
  expect(
    codeOf(() =>
      kernel.registerCommand(
        "ext-b",
        { id: "shared.cmd", run() {} },
        { replace: true },
      ),
    ),
  ).toBe("ERR_KERNEL_UNTRUSTED_REPLACE");
  expect(kernel.commandInfo("shared.cmd")?.owner).toBe("ext-a");

  const disposeReplacement = kernel.registerCommand(
    "core",
    { id: "shared.cmd", title: "Core override", run() {} },
    { replace: true },
  );
  expect(kernel.commandInfo("shared.cmd")?.owner).toBe("core");
  expect(kernel.commandInfo("shared.cmd")?.title).toBe("Core override");

  disposeReplacement();
  expect(kernel.commandInfo("shared.cmd")?.owner).toBe("ext-a");
  expect(kernel.commandInfo("shared.cmd")?.title).toBe("");

  // Replacing, then disposing the replaced owner first, then the replacement
  // must leave the command removed rather than restored.
  const disposeReplacement2 = kernel.registerCommand(
    "core",
    { id: "shared.cmd", run() {} },
    { replace: true },
  );
  disposeA();
  expect(kernel.commandInfo("shared.cmd")?.owner).toBe("core");
  disposeReplacement2();
  expect(kernel.commandInfo("shared.cmd")).toBe(undefined);
});

test("command caps enforce per-owner and global limits", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners(owners(5));
  const dispose: Disposer[] = [];
  for (let i = 0; i < KERNEL_LIMITS.commandsPerOwner; i += 1) {
    dispose.push(kernel.registerCommand("owner-0", { id: `owner-0.c${i}`, run() {} }));
  }
  expect(
    codeOf(() => kernel.registerCommand("owner-0", { id: "owner-0.overflow", run() {} })),
  ).toBe("ERR_KERNEL_LIMIT");
  // 1 owner at cap; fill 3 more owners to reach the global cap.
  let total = KERNEL_LIMITS.commandsPerOwner;
  for (let owner = 1; total < KERNEL_LIMITS.totalCommands && owner < 5; owner += 1) {
    for (let i = 0; i < KERNEL_LIMITS.commandsPerOwner; i += 1) {
      kernel.registerCommand(`owner-${owner}`, { id: `owner-${owner}.c${i}`, run() {} });
      total += 1;
    }
  }
  expect(total).toBe(KERNEL_LIMITS.totalCommands);
  expect(
    codeOf(() => kernel.registerCommand("owner-4", { id: "owner-4.global", run() {} })),
  ).toBe("ERR_KERNEL_LIMIT");
  // Freeing one slot allows registration again.
  const first = dispose[0];
  first();
  expect(
    codeOf(() => kernel.registerCommand("owner-0", { id: "owner-0.again", run() {} })),
  ).toBe("NO_THROW");
  dispose[1]();
  dispose[1]();
});

test("ui slots order contributions and keep ids unique per slot", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "ext-a" }, { id: "ext-b" }]);
  const d1 = kernel.registerUi("ext-a", "status.left", { id: "clock", order: 10 });
  const d2 = kernel.registerUi("ext-a", "status.left", { id: "net", order: -5 });
  const d3 = kernel.registerUi("ext-b", "status.left", { id: "git", order: 0, data: { x: 1 } });
  const d4 = kernel.registerUi("ext-b", "status.right", { id: "clock", order: 1 });
  expect(kernel.listUi("status.left").map((e) => e.id)).toEqual(["net", "git", "clock"]);
  expect(kernel.listUi("status.left")[1]).toEqual({
    slot: "status.left",
    id: "git",
    owner: "ext-b",
    order: 0,
    data: { x: 1 },
  });
  expect(kernel.listUi("status.right").map((e) => e.id)).toEqual(["clock"]);
  expect(
    codeOf(() => kernel.registerUi("ext-b", "status.left", { id: "clock" })),
  ).toBe("ERR_KERNEL_CONFLICT");
  expect(
    codeOf(() =>
      kernel.registerUi("ext-b", "status.left", { id: "clock" }, { replace: true }),
    ),
  ).toBe("ERR_KERNEL_UNTRUSTED_REPLACE");
  const replace = kernel.registerUi(
    "core",
    "status.left",
    { id: "clock", order: 99 },
    { replace: true },
  );
  expect(kernel.listUi("status.left").map((e) => [e.id, e.owner])).toEqual([
    ["net", "ext-a"],
    ["git", "ext-b"],
    ["clock", "core"],
  ]);
  replace();
  expect(kernel.listUi("status.left").map((e) => [e.id, e.owner])).toEqual([
    ["net", "ext-a"],
    ["git", "ext-b"],
    ["clock", "ext-a"],
  ]);
  d1();
  d2();
  d3();
  d4();
  expect(kernel.listUi("status.left")).toEqual([]);
  expect(kernel.listUi("status.right")).toEqual([]);
  expect(kernel.listUi("status.missing")).toEqual([]);
});

test("ui and listener caps enforce limits and dispose removes listeners", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners(owners(5));
  for (let i = 0; i < KERNEL_LIMITS.uiPerOwner; i += 1) {
    kernel.registerUi("owner-0", "panel.side", { id: `u${i}` });
  }
  expect(
    codeOf(() => kernel.registerUi("owner-0", "panel.side", { id: "overflow" })),
  ).toBe("ERR_KERNEL_LIMIT");

  const dispose: Disposer[] = [];
  for (let i = 0; i < KERNEL_LIMITS.listenersPerOwner; i += 1) {
    dispose.push(kernel.on("owner-1", "terminal.block", () => {}));
  }
  expect(codeOf(() => kernel.on("owner-1", "terminal.block", () => {}))).toBe(
    "ERR_KERNEL_LIMIT",
  );
  expect(kernel.snapshot().events.length).toBe(KERNEL_LIMITS.listenersPerOwner);
  dispose[0]();
  dispose[0]();
  expect(kernel.snapshot().events.length).toBe(KERNEL_LIMITS.listenersPerOwner - 1);
  expect(kernel.emit("terminal.block", {})).toBe(KERNEL_LIMITS.listenersPerOwner - 1);
  dispose[1]();
});

test("events deliver only active listeners and isolate sync and async failures", async () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "ext-a" }, { id: "ext-b" }]);
  const seenA: unknown[] = [];
  const seenB: unknown[] = [];
  kernel.on("ext-a", "session.connect", (payload) => {
    seenA.push(payload);
  });
  kernel.on("ext-a", "session.connect", () => {
    throw new Error("sync failure");
  });
  kernel.on("ext-b", "session.connect", async () => {
    throw new Error("async failure");
  });
  kernel.on("ext-b", "session.connect", (payload) => {
    seenB.push(payload);
  });
  expect(kernel.emit("session.connect", { session: "s1" })).toBe(4);
  expect(seenA).toEqual([{ session: "s1" }]);
  expect(seenB).toEqual([{ session: "s1" }]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const errors = kernel
    .diagnostics()
    .filter((d) => d.code === "ERR_KERNEL_LISTENER_FAILED");
  expect(errors.length).toBe(2);
  expect(errors.some((d) => d.owner === "ext-a")).toBe(true);
  expect(errors.some((d) => d.owner === "ext-b")).toBe(true);
  expect(kernel.emit("session.disconnect")).toBe(0);
  expect(kernel.emit("not valid event")).toBe(0);
  expect(codeOf(() => kernel.on("ext-a", "bad event", () => {}))).toBe(
    "ERR_KERNEL_INVALID",
  );
});

test("settings are namespaced per owner, capped and cleared with the owner", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core" }, { id: "ext-a" }, { id: "ext-b" }]);
  kernel.setSetting("ext-a", "theme", "dark");
  kernel.setSetting("ext-b", "theme", "light");
  expect(kernel.getSetting("ext-a", "theme")).toBe("dark");
  expect(kernel.getSetting("ext-b", "theme")).toBe("light");
  kernel.setSetting("ext-a", "theme", "solarized");
  expect(kernel.getSetting("ext-a", "theme")).toBe("solarized");
  expect(kernel.removeSetting("ext-a", "theme")).toBe(true);
  expect(kernel.removeSetting("ext-a", "theme")).toBe(false);
  expect(kernel.getSetting("ext-a", "theme")).toBe(undefined);

  for (let i = 0; i < KERNEL_LIMITS.settingsPerOwner; i += 1) {
    kernel.setSetting("ext-a", `k${i}`, "v");
  }
  // Updating an existing key does not consume another slot.
  kernel.setSetting("ext-a", "k0", "updated");
  expect(codeOf(() => kernel.setSetting("ext-a", "overflow", "v"))).toBe(
    "ERR_KERNEL_LIMIT",
  );
  expect(
    codeOf(() =>
      kernel.setSetting("ext-a", "k0", "x".repeat(KERNEL_LIMITS.settingValueChars + 1)),
    ),
  ).toBe("ERR_KERNEL_LIMIT");
  expect(kernel.getSetting("ext-a", "k0")).toBe("updated");
  kernel.disposeOwner("ext-a", { keepSettings: true });
  expect(kernel.getSetting("ext-a", "k0")).toBe("updated");
  kernel.syncOwners([{ id: "core" }, { id: "ext-a" }, { id: "ext-b" }]);
  kernel.disposeOwner("ext-b");
  expect(kernel.getSetting("ext-b", "theme")).toBe(undefined);
  kernel.disposeOwner("ext-a");
  expect(kernel.getSetting("ext-a", "k0")).toBe(undefined);
  expect(kernel.snapshot().settings).toEqual([]);
});

test("settings total cap counts entries preserved by keepSettings", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners(owners(5));
  for (let owner = 0; owner < 4; owner += 1) {
    for (let i = 0; i < KERNEL_LIMITS.settingsPerOwner; i += 1) {
      kernel.setSetting(`owner-${owner}`, `k${i}`, "v");
    }
  }
  expect(kernel.snapshot().settings.length).toBe(KERNEL_LIMITS.totalSettings);
  expect(codeOf(() => kernel.setSetting("owner-4", "k0", "v"))).toBe(
    "ERR_KERNEL_LIMIT",
  );
  // keepSettings preserves the map entries, so the global cap still applies.
  kernel.disposeOwner("owner-0", { keepSettings: true });
  expect(codeOf(() => kernel.setSetting("owner-4", "k0", "v"))).toBe(
    "ERR_KERNEL_LIMIT",
  );
  // Namespace quota also counts preserved entries after the owner reloads.
  kernel.syncOwners(owners(5));
  for (let i = 0; i < KERNEL_LIMITS.settingsPerOwner; i += 1) {
    kernel.setSetting("owner-0", `k${i}`, "v2");
  }
  expect(codeOf(() => kernel.setSetting("owner-0", "overflow", "v"))).toBe(
    "ERR_KERNEL_LIMIT",
  );
  kernel.disposeOwner("owner-0");
  expect(codeOf(() => kernel.setSetting("owner-4", "k0", "v"))).toBe("NO_THROW");
});

test("host dispose runs cleanup and clears registrations", async () => {
  const host = new PluginHost();
  let cleaned = 0;
  await host.activate({ id: "ext-a" }, () => {
    host.api.commands.register("ext-a", { id: "ext-a.cmd", run() {} });
    return () => {
      cleaned += 1;
    };
  });
  host.dispose();
  expect(cleaned).toBe(1);
  expect(host.activeOwners()).toEqual([]);
  expect(host.kernel.owners()).toEqual([]);
  expect(host.kernel.commandInfo("ext-a.cmd")).toBe(undefined);
});

test("host activation rolls back failed extensions and uninstall runs cleanup", async () => {
  const host = new PluginHost();
  expect(host.api.version).toBe(KERNEL_API_VERSION);
  let cleaned = 0;
  let commandsRun = 0;
  const ok = await host.activate({ id: "core", trusted: true }, () => {
    host.api.commands.register("core", {
      id: "core.ping",
      run() {
        commandsRun += 1;
      },
    });
    host.api.ui.slot("core", "status.left", { id: "core.badge" });
    host.api.settings.set("core", "enabled", "yes");
    host.api.diagnostics.report("core", "started");
    return () => {
      cleaned += 1;
    };
  });
  expect(ok).toBe(true);
  expect(host.activeOwners()).toEqual(["core"]);
  expect(
    await host.activate({ id: "core", trusted: true }, () => {}),
  ).toBe(false);
  expect(
    host.kernel.diagnostics("core").some((d) => d.code === "ERR_KERNEL_CONFLICT"),
  ).toBe(true);
  expect(await host.kernel.runCommand("core.ping")).toBe(true);
  expect(commandsRun).toBe(1);
  expect(host.kernel.getSetting("core", "enabled")).toBe("yes");

  // Failing extension leaves nothing behind and reports its error.
  const failed = await host.activate({ id: "ext-fail" }, () => {
    host.api.commands.register("ext-fail", { id: "ext-fail.partial", run() {} });
    host.api.settings.set("ext-fail", "dirty", "1");
    throw new Error("broken manifest");
  });
  expect(failed).toBe(false);
  expect(host.kernel.commandInfo("ext-fail.partial")).toBe(undefined);
  expect(host.kernel.snapshot().settings.some((s) => s.owner === "ext-fail")).toBe(false);
  expect(host.kernel.owners().some((o) => o.id === "ext-fail")).toBe(false);
  expect(host.activeOwners()).toEqual(["core"]);
  expect(
    host.kernel.diagnostics("ext-fail").some((d) => d.code === "ERR_KERNEL_ACTIVATE_FAILED"),
  ).toBe(true);

  expect(await host.uninstall("core")).toBe(true);
  expect(cleaned).toBe(1);
  expect(host.kernel.commandInfo("core.ping")).toBe(undefined);
  expect(codeOf(() => host.kernel.getSetting("core", "enabled"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );
  expect(host.kernel.snapshot().settings.some((s) => s.owner === "core")).toBe(false);
  expect(host.activeOwners()).toEqual([]);
  expect(await host.uninstall("core")).toBe(false);
});

test("lifecycle gate serializes operations and rejects reentrancy", async () => {
  const gate = new LifecycleGate();
  const order: string[] = [];
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = gate.run(async () => {
    order.push("first-start");
    await hold;
    order.push("first-end");
  });
  const second = gate.run(() => {
    order.push("second");
  });
  expect(gate.busy).toBe(false); // queued, not started yet
  await Promise.resolve();
  await Promise.resolve();
  release();
  await first;
  await second;
  expect(order).toEqual(["first-start", "first-end", "second"]);
  expect(gate.busy).toBe(false);

  let reentrant = "";
  await gate.run(async () => {
    try {
      await gate.run(() => {
        order.push("nested");
      });
    } catch (error) {
      reentrant = error instanceof KernelError ? error.code : String(error);
    }
    expect(gate.busy).toBe(true);
  });
  expect(reentrant).toBe("ERR_KERNEL_REENTRANT");
  expect(order).toEqual(["first-start", "first-end", "second"]);

  expect(
    await asyncCodeOf(() =>
      gate.run(async () => {
        await gate.run(() => {});
      }),
    ),
  ).toBe("ERR_KERNEL_REENTRANT");
});

test("cleanup errors are reported but never block host rollback", async () => {
  const host = new PluginHost();
  await host.activate({ id: "ext-a" }, () => {
    host.api.commands.register("ext-a", { id: "ext-a.cmd", run() {} });
    return () => {
      throw new Error("cleanup exploded");
    };
  });
  expect(await host.uninstall("ext-a")).toBe(true);
  expect(host.kernel.commandInfo("ext-a.cmd")).toBe(undefined);
  expect(
    host.kernel.diagnostics("ext-a").some((d) => d.code === "ERR_KERNEL_CLEANUP_FAILED"),
  ).toBe(true);
});

test("extension api is frozen and shared across owners", () => {
  const host = new PluginHost();
  expect(Object.isFrozen(host.api)).toBe(true);
  expect(createExtensionApi(host.kernel)).not.toBe(host.api);
  host.syncOwners([{ id: "ext-a" }, { id: "ext-b" }]);
  host.api.commands.register("ext-a", { id: "x.cmd", run() {} });
  expect(
    codeOf(() => host.api.commands.register("ext-b", { id: "x.cmd", run() {} })),
  ).toBe("ERR_KERNEL_CONFLICT");
  host.api.diagnostics.report("ext-a", "hello", "warn");
  expect(host.kernel.diagnostics("ext-a").some((d) => d.message === "hello")).toBe(true);
});

test("diagnostics are bounded and sanitized; snapshot reflects active state", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }]);
  kernel.registerCommand("core", { id: "core.a", title: "A", run() {} });
  kernel.registerUi("core", "status.right", { id: "core.r", order: 2 });
  kernel.registerUi("core", "status.left", { id: "core.l", order: 1 });
  kernel.on("core", "terminal.block", () => {});
  kernel.setSetting("core", "theme", "dark");

  const snapshot = kernel.snapshot();
  expect(snapshot.owners).toEqual([{ id: "core", trusted: true }]);
  expect(snapshot.commands.map((c) => c.id)).toEqual(["core.a"]);
  expect(snapshot.ui.map((u) => `${u.slot}/${u.id}`)).toEqual([
    "status.left/core.l",
    "status.right/core.r",
  ]);
  expect(snapshot.events).toEqual([{ event: "terminal.block", owner: "core" }]);
  expect(snapshot.settings).toEqual([{ owner: "core", key: "theme" }]);

  for (let i = 0; i < KERNEL_LIMITS.diagnostics + 50; i += 1) {
    kernel.report("core", "info", `line ${i}\u0000\u001b`);
  }
  const diagnostics = kernel.diagnostics();
  expect(diagnostics.length).toBe(KERNEL_LIMITS.diagnostics);
  expect(diagnostics[diagnostics.length - 1].message).toBe(
    `line ${KERNEL_LIMITS.diagnostics + 49}`,
  );
  expect(diagnostics[0].message.includes("\u0000")).toBe(false);
  kernel.report("core", "info", "x".repeat(1000));
  expect(kernel.diagnostics()[KERNEL_LIMITS.diagnostics - 1].message.length).toBe(300);
  expect(kernel.diagnostics().length).toBe(KERNEL_LIMITS.diagnostics);
});

test("workspace owns a plugin host with the trusted core owner and disposes it", () => {
  const workspace = new TerminalWorkspace({
    trustPersistence: { read: () => null, write: async () => null },
    themePersistence: null,
  });
  expect(workspace.plugins.kernel.owners()).toEqual([
    { id: "core", trusted: true },
    { id: "scanline.themes", trusted: false },
  ]);
  // First-party Ctrl+K commands are contributed by core through the public API.
  const coreCommands = workspace.plugins.kernel
    .listCommands()
    .filter((entry) => entry.owner === "core");
  expect(coreCommands.map((entry) => entry.id)).toEqual([
    "agent-pane",
    "blocks",
    "new-tab",
    "search",
    "split-down",
    "split-right",
    "trust-rules",
  ]);
  expect(
    coreCommands.every((entry) => entry.title.length > 0),
  ).toBe(true);
  // First-party CRT themes are also contributed by core through the public API.
  const coreThemes = workspace.themeList().filter((entry) => entry.owner === "core");
  expect(coreThemes.map((entry) => entry.id)).toEqual([
    "phosphor",
    "amber",
    "ice",
  ]);
  expect(coreThemes.every((entry) => entry.label.length > 0)).toBe(true);
  expect(coreThemes[1].palette?.background).toBe("#0F0D08");
  expect(coreThemes[1].cursorSlot).toBe(3);
  const dispose = workspace.plugins.api.commands.register("core", {
    id: "core.workspace-probe",
    run() {},
  });
  expect(workspace.plugins.kernel.commandInfo("core.workspace-probe")?.owner).toBe(
    "core",
  );
  // A third-party-style owner is unknown until reconciled into the host.
  expect(
    codeOf(() =>
      workspace.plugins.api.commands.register("ext-x", { id: "ext-x.cmd", run() {} }),
    ),
  ).toBe("ERR_KERNEL_UNKNOWN_OWNER");
  dispose();
  expect(workspace.plugins.kernel.commandInfo("core.workspace-probe")).toBe(undefined);
  workspace.dispose();
  expect(workspace.plugins.kernel.owners()).toEqual([]);
  expect(workspace.plugins.kernel.listCommands()).toEqual([]);
  expect(workspace.plugins.kernel.listThemes()).toEqual([]);
});

test("kernel dispose clears registries and allows a fresh owner sync", async () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core" }]);
  kernel.registerCommand("core", { id: "core.cmd", run() {} });
  kernel.registerUi("core", "status.left", { id: "core.ui" });
  kernel.on("core", "terminal.block", () => {});
  kernel.setSetting("core", "k", "v");
  kernel.dispose();
  expect(kernel.owners()).toEqual([]);
  expect(kernel.listCommands()).toEqual([]);
  expect(kernel.listUi("status.left")).toEqual([]);
  expect(kernel.emit("terminal.block")).toBe(0);
  expect(kernel.snapshot().settings).toEqual([]);
  kernel.syncOwners([{ id: "core" }]);
  kernel.registerCommand("core", { id: "core.cmd", run() {} });
  expect(await kernel.runCommand("core.cmd")).toBe(true);
});
