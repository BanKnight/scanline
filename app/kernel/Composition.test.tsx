import { expect, test } from "nsh/test";

import { CompositionKernel, COMPOSITION_LIMITS } from "./composition";
import { PluginHost } from "./hostApi";
import { KernelError } from "./registry";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("effects run immediately, dispose in reverse order and isolate cleanup failures", () => {
  const kernel = new CompositionKernel();
  const log: string[] = [];
  const ctx = kernel.scope("ext-a");
  ctx.effect(() => {
    log.push("setup-1");
    return () => {
      log.push("cleanup-1");
    };
  });
  const disposeSecond = ctx.effect(() => {
    log.push("setup-2");
    return () => {
      log.push("cleanup-2");
      throw new Error("cleanup boom");
    };
  });
  expect(log).toEqual(["setup-1", "setup-2"]);
  disposeSecond();
  disposeSecond();
  expect(log).toEqual(["setup-1", "setup-2", "cleanup-2"]);
  expect(
    kernel.diagnostics("ext-a").some((d) => d.code === "ERR_KERNEL_CLEANUP_FAILED"),
  ).toBe(true);

  kernel.disposeOwner("ext-a");
  expect(log).toEqual(["setup-1", "setup-2", "cleanup-2", "cleanup-1"]);
  expect(kernel.hasScope("ext-a")).toBe(false);
  expect(kernel.snapshot().effects).toEqual([]);

  const other = kernel.scope("ext-b");
  expect(codeOf(() => other.effect(() => "bad" as never))).toBe("ERR_KERNEL_INVALID");
  const noop = other.effect(() => undefined);
  expect(codeOf(() => noop)).toBe("NO_THROW");
  noop();
  expect(() =>
    other.effect(() => {
      throw new Error("setup failure");
    }),
  ).toThrow();
  expect(kernel.snapshot().effects).toEqual([]);
});

test("owners and effects are validated and capped", () => {
  const kernel = new CompositionKernel();
  expect(codeOf(() => kernel.scope("../bad"))).toBe("ERR_KERNEL_INVALID");
  for (let i = 0; i < COMPOSITION_LIMITS.maxOwners; i += 1) {
    kernel.scope(`owner-${i}`);
  }
  expect(kernel.owners().length).toBe(COMPOSITION_LIMITS.maxOwners);
  expect(codeOf(() => kernel.scope("owner-overflow"))).toBe("ERR_KERNEL_LIMIT");
  expect(kernel.owners().includes("owner-overflow")).toBe(false);

  const scoped = new CompositionKernel();
  const ctx = scoped.scope("ext-a");
  const dispose: (() => void)[] = [];
  for (let i = 0; i < COMPOSITION_LIMITS.effectsPerOwner; i += 1) {
    dispose.push(ctx.effect(() => {}));
  }
  expect(codeOf(() => ctx.effect(() => {}))).toBe("ERR_KERNEL_LIMIT");
  dispose[0]();
  dispose[0]();
  expect(codeOf(() => ctx.effect(() => {}))).toBe("NO_THROW");
});

test("services activate with injected dependencies and cascade on removal", () => {
  const kernel = new CompositionKernel();
  const log: string[] = [];
  const a = kernel.scope("ext-a");
  const b = kernel.scope("ext-b");

  const disposeConfig = a.provide(
    "config",
    { value: 1 },
    { dispose: (value) => log.push(`dispose-config:${value.value}`) },
  );
  expect(a.get<{ value: number }>("config")).toEqual({ value: 1 });

  let created = 0;
  let dependenciesFrozen = false;
  const disposeTerminal = a.provideFactory(
    "terminal",
    (deps) => {
      created += 1;
      dependenciesFrozen = Object.isFrozen(deps);
      log.push(`create-terminal:${(deps.config as { value: number }).value}`);
      return { config: deps.config };
    },
    {
      inject: ["config"],
      dispose: () => log.push("dispose-terminal"),
    },
  );
  let uiCreated = 0;
  b.provideFactory(
    "ui",
    (deps) => {
      uiCreated += 1;
      return { terminal: deps.terminal };
    },
    { inject: ["terminal"] },
  );
  expect(created).toBe(1);
  expect(uiCreated).toBe(1);
  expect(dependenciesFrozen).toBe(true);
  expect(a.get("terminal")).toBeDefined();
  expect(b.get("ui")).toBeDefined();
  expect(log).toEqual(["create-terminal:1"]);

  // Removing the dependency deactivates both dependents transitively.
  disposeConfig();
  expect(a.get("config")).toBe(undefined);
  expect(a.get("terminal")).toBe(undefined);
  expect(b.get("ui")).toBe(undefined);
  expect(log).toEqual(["create-terminal:1", "dispose-config:1", "dispose-terminal"]);
  expect(kernel.snapshot().services.map((s) => [s.name, s.state])).toEqual([
    ["terminal", "pending"],
    ["ui", "pending"],
  ]);

  // Re-providing the dependency reactivates the whole chain.
  a.provide("config", { value: 2 });
  expect(created).toBe(2);
  expect(uiCreated).toBe(2);
  expect(a.get<{ config: { value: number } }>("terminal")?.config.value).toBe(2);
  expect(b.get("ui")).toBeDefined();

  // Disposing an owner rolls its services back and reconciles other owners.
  kernel.disposeOwner("ext-a");
  expect(a.get("terminal")).toBe(undefined);
  expect(b.get("ui")).toBe(undefined);
  expect(kernel.snapshot().services).toEqual([
    { name: "ui", owner: "ext-b", state: "pending", inject: ["terminal"] },
  ]);
  disposeTerminal();
});

test("service conflicts, invalid definitions and factory failures roll back", () => {
  const kernel = new CompositionKernel();
  const ctx = kernel.scope("ext-a");
  ctx.provide("svc", 1);
  expect(codeOf(() => ctx.provide("svc", 2))).toBe("ERR_KERNEL_CONFLICT");
  expect(ctx.get("svc")).toBe(1);
  expect(codeOf(() => ctx.provide("bad name", 1))).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => ctx.provide("loop", 1, { inject: ["loop"] }))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() =>
      ctx.provide(
        "many",
        1,
        {
          inject: Array.from(
            { length: COMPOSITION_LIMITS.maxDependencies + 1 },
            (_, i) => `dep-${i}`,
          ),
        },
      ),
    ),
  ).toBe("ERR_KERNEL_LIMIT");
  expect(codeOf(() => ctx.provideFactory("bad", "not-a-function" as never))).toBe(
    "ERR_KERNEL_INVALID",
  );

  expect(
    codeOf(() =>
      ctx.provideFactory("broken", () => {
        throw new Error("factory boom");
      }),
    ),
  ).toBe("ERR_KERNEL_SERVICE_FAILED");
  expect(ctx.get("broken")).toBe(undefined);
  expect(kernel.snapshot().services.some((s) => s.name === "broken")).toBe(false);
  expect(
    kernel.diagnostics("ext-a").filter((d) => d.code === "ERR_KERNEL_SERVICE_FAILED")
      .length,
  ).toBe(1);

  // A pending service with a missing dependency stays registered until it can activate.
  const pending = ctx.provide("waiting", 3, { inject: ["missing"] });
  expect(ctx.get("waiting")).toBe(undefined);
  expect(kernel.snapshot().services.find((s) => s.name === "waiting")?.state).toBe(
    "pending",
  );
  ctx.provide("missing", 4);
  expect(ctx.get("waiting")).toBe(3);
  pending();
  expect(ctx.get("waiting")).toBe(undefined);
  // Disposing a provider frees its name for a new provider.
  expect(codeOf(() => ctx.provide("missing", 5))).toBe("ERR_KERNEL_CONFLICT");
});

test("service caps count per owner and globally, including pending entries", () => {
  const kernel = new CompositionKernel();
  const first = kernel.scope("owner-0");
  for (let i = 0; i < COMPOSITION_LIMITS.servicesPerOwner; i += 1) {
    first.provide(`owner-0.s${i}`, i);
  }
  expect(codeOf(() => first.provide("owner-0.overflow", 1))).toBe("ERR_KERNEL_LIMIT");

  const pendingKernel = new CompositionKernel();
  const pendingCtx = pendingKernel.scope("ext-a");
  for (let i = 0; i < COMPOSITION_LIMITS.servicesPerOwner; i += 1) {
    pendingCtx.provide(`pending-${i}`, i, { inject: ["absent"] });
  }
  expect(pendingKernel.snapshot().services.length).toBe(
    COMPOSITION_LIMITS.servicesPerOwner,
  );
  expect(codeOf(() => pendingCtx.provide("pending-overflow", 1))).toBe(
    "ERR_KERNEL_LIMIT",
  );

  const globalKernel = new CompositionKernel();
  let count = 0;
  for (let owner = 0; owner < 4; owner += 1) {
    const ctx = globalKernel.scope(`owner-${owner}`);
    for (let i = 0; i < COMPOSITION_LIMITS.servicesPerOwner; i += 1) {
      ctx.provide(`owner-${owner}.s${i}`, i);
      count += 1;
    }
  }
  expect(count).toBe(COMPOSITION_LIMITS.totalServices);
  const extraOwner = globalKernel.scope("owner-extra");
  expect(codeOf(() => extraOwner.provide("owner-extra.s0", 1))).toBe(
    "ERR_KERNEL_LIMIT",
  );
});

test("typed events deliver active listeners, remove on dispose and isolate failures", async () => {
  const kernel = new CompositionKernel();
  const a = kernel.scope("ext-a");
  const b = kernel.scope("ext-b");
  const seen: unknown[] = [];
  const dispose = a.on("terminal.block", (payload) => {
    seen.push(payload);
  });
  a.on("terminal.block", () => {
    throw new Error("sync listener failure");
  });
  b.on("terminal.block", async () => {
    throw new Error("async listener failure");
  });
  expect(kernel.emit("terminal.block", { id: 1 })).toBe(3);
  expect(seen).toEqual([{ id: 1 }]);
  await delay(5);
  const failures = kernel
    .diagnostics()
    .filter((d) => d.code === "ERR_KERNEL_LISTENER_FAILED");
  expect(failures.length).toBe(2);
  expect(failures.some((d) => d.owner === "ext-a")).toBe(true);
  expect(failures.some((d) => d.owner === "ext-b")).toBe(true);
  dispose();
  dispose();
  expect(kernel.emit("terminal.block")).toBe(2);
  expect(kernel.emit("not valid event")).toBe(0);
  expect(codeOf(() => a.on("not valid event", () => {}))).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => a.on("ok.event", "bad" as never))).toBe("ERR_KERNEL_INVALID");
});

test("listener caps enforce per-owner and global limits", () => {
  const kernel = new CompositionKernel();
  const ctx = kernel.scope("ext-a");
  const dispose: (() => void)[] = [];
  for (let i = 0; i < COMPOSITION_LIMITS.listenersPerOwner; i += 1) {
    dispose.push(ctx.on("terminal.block", () => {}));
  }
  expect(codeOf(() => ctx.on("terminal.block", () => {}))).toBe("ERR_KERNEL_LIMIT");
  dispose[0]();
  expect(codeOf(() => ctx.on("terminal.block", () => {}))).toBe("NO_THROW");

  const globalKernel = new CompositionKernel();
  for (let owner = 0; owner < 4; owner += 1) {
    const scope = globalKernel.scope(`owner-${owner}`);
    for (let i = 0; i < COMPOSITION_LIMITS.listenersPerOwner; i += 1) {
      scope.on("terminal.block", () => {});
    }
  }
  const extra = globalKernel.scope("owner-extra");
  expect(codeOf(() => extra.on("terminal.block", () => {}))).toBe("ERR_KERNEL_LIMIT");
});

test("snapshot and diagnostics reflect composition state", () => {
  const kernel = new CompositionKernel();
  const a = kernel.scope("ext-a");
  const b = kernel.scope("ext-b");
  a.effect(() => {});
  a.provide("alpha", 1);
  b.on("terminal.block", () => {});
  expect(kernel.snapshot()).toEqual({
    owners: ["ext-a", "ext-b"],
    effects: [{ owner: "ext-a" }],
    services: [{ name: "alpha", owner: "ext-a", state: "active", inject: [] }],
    listeners: [{ event: "terminal.block", owner: "ext-b" }],
  });

  for (let i = 0; i < COMPOSITION_LIMITS.diagnostics + 20; i += 1) {
    kernel.report("ext-a", "warn", `line ${i}\u0000\u001b`);
  }
  const diagnostics = kernel.diagnostics();
  expect(diagnostics.length).toBe(COMPOSITION_LIMITS.diagnostics);
  expect(diagnostics[diagnostics.length - 1].message).toBe(
    `line ${COMPOSITION_LIMITS.diagnostics + 19}`,
  );
  expect(diagnostics[0].message.includes("\u0000")).toBe(false);
});

test("host shares one lifecycle between composition effects/services and registry", async () => {
  const host = new PluginHost();
  const log: string[] = [];
  const ok = await host.activate({ id: "ext-a" }, (ctx) => {
    ctx.effect(() => {
      log.push("setup");
      return () => log.push("effect-cleanup");
    });
    ctx.provide("greeting", "hi");
    host.api.services.provide("ext-a", "num", 42);
    ctx.on("terminal.block", (payload) => {
      log.push(`event:${(payload as { tag: string }).tag}`);
    });
    return () => {
      log.push("cleanup");
    };
  });
  expect(ok).toBe(true);
  expect(host.composition.get("greeting")).toBe("hi");
  expect(host.api.services.get<number>("ext-a", "num")).toBe(42);
  // Composition typed events are bridged onto the kernel event bus.
  expect(host.kernel.snapshot().events).toEqual([
    { event: "terminal.block", owner: "ext-a" },
  ]);
  expect(host.kernel.emit("terminal.block", { tag: "x" })).toBe(1);
  expect(log).toEqual(["setup", "event:x"]);

  expect(await host.uninstall("ext-a")).toBe(true);
  expect(log).toEqual(["setup", "event:x", "cleanup", "effect-cleanup"]);
  expect(host.composition.get("greeting")).toBe(undefined);
  expect(host.composition.hasScope("ext-a")).toBe(false);
  expect(host.kernel.emit("terminal.block", { tag: "y" })).toBe(0);
  expect(codeOf(() => host.api.services.get("ext-a", "num"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );
});

test("failed activation and host dispose roll composition state back", async () => {
  const host = new PluginHost();
  const disposed: string[] = [];
  const failed = await host.activate({ id: "bad" }, (ctx) => {
    ctx.effect(() => () => disposed.push("effect"));
    ctx.provide("bad.service", 1);
    host.api.services.provideFactory("bad", "bad.factory", () => 2);
    throw new Error("broken activation");
  });
  expect(failed).toBe(false);
  expect(disposed).toEqual(["effect"]);
  expect(host.composition.get("bad.service")).toBe(undefined);
  expect(host.composition.get("bad.factory")).toBe(undefined);
  expect(host.composition.hasScope("bad")).toBe(false);
  expect(host.composition.snapshot().services).toEqual([]);
  expect(
    host.kernel.diagnostics("bad").some((d) => d.code === "ERR_KERNEL_ACTIVATE_FAILED"),
  ).toBe(true);

  let cleaned = 0;
  const ok = await host.activate({ id: "ext-c" }, (ctx) => {
    ctx.effect(() => () => {
      cleaned += 1;
    });
    ctx.provide("svc", 1);
    return () => {
      cleaned += 10;
    };
  });
  expect(ok).toBe(true);
  host.dispose();
  expect(cleaned).toBe(11);
  expect(host.composition.get("svc")).toBe(undefined);
  expect(host.composition.owners()).toEqual([]);
  expect(host.activeOwners()).toEqual([]);
  expect(host.kernel.owners()).toEqual([]);

  const host2 = new PluginHost();
  await host2.activate({ id: "ext-d" }, (ctx) => {
    ctx.effect(() => () => {
      throw new Error("effect cleanup boom");
    });
    ctx.provide("svc", 1);
  });
  expect(await host2.uninstall("ext-d")).toBe(true);
  expect(host2.composition.get("svc")).toBe(undefined);
  expect(
    host2.kernel
      .diagnostics("ext-d")
      .some((d) => d.code === "ERR_KERNEL_CLEANUP_FAILED"),
  ).toBe(true);
});
