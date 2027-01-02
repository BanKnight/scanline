import { expect, test } from "nsh/test";

import {
  AUTHORIZATION_LIMITS,
  AuthorizationKernel,
} from "./authorization";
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

test("policies validate inputs and enforce per-owner and global caps", () => {
  const kernel = new AuthorizationKernel();
  expect(codeOf(() => kernel.allow("../bad", "blocks.read"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => kernel.allow("ext-a", "blocks"))).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => kernel.allow("ext-a", "unknown.read"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => kernel.allow("ext-a", "blocks.READ"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => kernel.setPolicy("ext-a", "blocks.read", "maybe" as never))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => kernel.allow("ext-a", "blocks.read", ""))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => kernel.allow("ext-a", "blocks.read", "x".repeat(161)))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => kernel.allow("ext-a", "blocks.read", "bad\u0000res"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => kernel.clearPolicy("ext-a", "blocks.read", "bad\u0000res"))).toBe(
    "ERR_KERNEL_INVALID",
  );

  for (const namespace of [
    "sessions",
    "terminals",
    "transports",
    "blocks",
    "ai",
    "trust",
    "audit",
    "plugins",
  ]) {
    expect(codeOf(() => kernel.allow(`ns-${namespace}`, `${namespace}.read`))).toBe(
      "NO_THROW",
    );
    expect(kernel.policiesList(`ns-${namespace}`).length).toBe(1);
  }

  const scoped = new AuthorizationKernel();
  for (let i = 0; i < AUTHORIZATION_LIMITS.policiesPerOwner; i += 1) {
    scoped.allow("ext-a", `blocks.read`, `resource-${i}`);
  }
  expect(codeOf(() => scoped.allow("ext-a", "blocks.read", "overflow"))).toBe(
    "ERR_KERNEL_LIMIT",
  );
  // Updating an existing policy does not consume another slot.
  expect(codeOf(() => scoped.deny("ext-a", "blocks.read", "resource-0"))).toBe(
    "NO_THROW",
  );
  expect(
    scoped.policiesList("ext-a").find((p) => p.resource === "resource-0")?.decision,
  ).toBe("deny");

  const globalKernel = new AuthorizationKernel();
  for (let owner = 0; owner < 4; owner += 1) {
    for (let i = 0; i < AUTHORIZATION_LIMITS.policiesPerOwner; i += 1) {
      globalKernel.allow(`owner-${owner}`, "blocks.read", `r-${i}`);
    }
  }
  expect(globalKernel.policiesList().length).toBe(AUTHORIZATION_LIMITS.maxPolicies);
  expect(codeOf(() => globalKernel.allow("owner-4", "blocks.read", "r-0"))).toBe(
    "ERR_KERNEL_LIMIT",
  );
  expect(globalKernel.clearPolicy("owner-0", "blocks.read", "r-0")).toBe(true);
  expect(globalKernel.clearPolicy("owner-0", "blocks.read", "r-0")).toBe(false);
  expect(codeOf(() => globalKernel.allow("owner-4", "blocks.read", "r-0"))).toBe(
    "NO_THROW",
  );
});

test("default deny, grant, deny precedence and policy clearing audit every decision", () => {
  const kernel = new AuthorizationKernel();
  const first = kernel.check("ext-a", "blocks.read");
  expect(first).toEqual({ allowed: false, decision: "deny", reason: "default-deny" });
  expect(kernel.audit("ext-a")).toEqual([
    {
      id: 1,
      at: kernel.audit("ext-a")[0].at,
      owner: "ext-a",
      capability: "blocks.read",
      decision: "deny",
      reason: "default-deny",
    },
  ]);

  kernel.allow("ext-a", "blocks.read");
  expect(kernel.check("ext-a", "blocks.read")).toEqual({
    allowed: true,
    decision: "allow",
    reason: "policy-allow",
  });
  expect(kernel.check("ext-a", "blocks.read", "session:1")).toEqual({
    allowed: true,
    decision: "allow",
    reason: "policy-allow",
  });

  // Exact deny overrides a wildcard allow, but only for that resource.
  kernel.allow("ext-a", "blocks.read", "session:1");
  kernel.deny("ext-a", "blocks.read", "session:1");
  expect(kernel.check("ext-a", "blocks.read", "session:1")).toEqual({
    allowed: false,
    decision: "deny",
    reason: "policy-deny",
  });
  expect(kernel.check("ext-a", "blocks.read", "session:2").allowed).toBe(true);

  // Wildcard deny overrides an exact allow.
  kernel.deny("ext-a", "blocks.read");
  expect(kernel.check("ext-a", "blocks.read", "session:2")).toEqual({
    allowed: false,
    decision: "deny",
    reason: "policy-deny",
  });

  // Clearing the wildcard leaves the exact policy in place.
  expect(kernel.clearPolicy("ext-a", "blocks.read")).toBe(true);
  expect(kernel.check("ext-a", "blocks.read", "session:1")).toEqual({
    allowed: false,
    decision: "deny",
    reason: "policy-deny",
  });
  expect(kernel.check("ext-a", "blocks.read", "session:2")).toEqual({
    allowed: false,
    decision: "deny",
    reason: "default-deny",
  });
  expect(kernel.clearPolicy("ext-a", "blocks.read", "session:1")).toBe(true);
  expect(kernel.clearPolicy("ext-a", "blocks.read", "session:1")).toBe(false);

  kernel.allow("ext-a", "ai.complete");
  kernel.deny("ext-a", "trust.approve");
  expect(kernel.clearOwner("ext-a")).toBe(2);
  expect(kernel.policiesList("ext-a")).toEqual([]);
  expect(kernel.check("ext-a", "ai.complete").reason).toBe("default-deny");

  const snapshot = kernel.audit("ext-a");
  snapshot[0].decision = "allow";
  expect(kernel.audit("ext-a")[0].decision).toBe("deny");
  expect(kernel.clearAudit("ext-a")).toBeGreaterThan(0);
  expect(kernel.audit("ext-a")).toEqual([]);
});

test("resource matching, unknown owners, invalid checks and bounded sanitized audit", () => {
  const kernel = new AuthorizationKernel({
    ownerExists: (owner) => owner === "core",
  });
  expect(kernel.check("ext-a", "blocks.read")).toEqual({
    allowed: false,
    decision: "deny",
    reason: "unknown-owner",
  });
  kernel.allow("core", "blocks.read", "session:1");
  expect(kernel.check("core", "blocks.read", "session:1")).toEqual({
    allowed: true,
    decision: "allow",
    reason: "policy-allow",
  });
  expect(kernel.check("core", "blocks.read", "session:2").reason).toBe("default-deny");
  expect(kernel.check("core", "blocks.read").reason).toBe("default-deny");

  expect(kernel.check("../bad", "blocks.read").reason).toBe("invalid");
  expect(kernel.check("core", "not a capability").reason).toBe("invalid");
  expect(kernel.check("core", "blocks.read", "bad\u0000res").reason).toBe("invalid");

  const result = kernel.check("core", "blocks.read", "session:1", {
    session: "s\u00001",
    block: "b\u00072",
  });
  expect(result.allowed).toBe(true);
  const last = kernel.audit("core")[kernel.audit("core").length - 1];
  expect(last.session).toBe("s1");
  expect(last.block).toBe("b2");

  const invalidEvent = kernel.audit()[0];
  expect(invalidEvent.owner).toBe("ext-a");
  expect(invalidEvent.reason).toBe("unknown-owner");
  expect(kernel.audit("../bad")[0].reason).toBe("invalid");

  const noisy = new AuthorizationKernel();
  for (let i = 0; i < AUTHORIZATION_LIMITS.audit + 15; i += 1) {
    noisy.check("x\u0000y", "blocks.read");
  }
  const audit = noisy.audit();
  expect(audit.length).toBe(AUTHORIZATION_LIMITS.audit);
  expect(audit[audit.length - 1].id).toBe(AUTHORIZATION_LIMITS.audit + 15);
  expect(audit[0].id).toBe(16);
  expect(audit[0].owner).toBe("xy");
});

test("host exposes authorization checks, audits decisions and clears grants on lifecycle removal", async () => {
  const host = new PluginHost();
  expect(Object.isFrozen(host.api.authorization)).toBe(true);
  let deniedInside = false;
  let allowedInside = false;
  const ok = await host.activate({ id: "ext-a" }, () => {
    const denied = host.api.authorization.check("ext-a", "blocks.read", "session:1");
    deniedInside = !denied.allowed && denied.reason === "default-deny";
    host.authorization.allow("ext-a", "blocks.read", "session:1");
    const allowed = host.api.authorization.check("ext-a", "blocks.read", "session:1");
    allowedInside = allowed.allowed && allowed.reason === "policy-allow";
    return () => {};
  });
  expect(ok).toBe(true);
  expect(deniedInside).toBe(true);
  expect(allowedInside).toBe(true);
  expect(host.api.authorization.check("ext-a", "blocks.read", "session:2").allowed).toBe(
    false,
  );
  expect(host.authorization.audit("ext-a").length).toBe(3);
  expect(
    host.authorization.audit("ext-a").map((event) => event.decision),
  ).toEqual(["deny", "allow", "deny"]);
  expect(codeOf(() => host.api.authorization.check("ghost", "blocks.read"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );
  expect(host.authorization.check("ghost", "blocks.read")).toEqual({
    allowed: false,
    decision: "deny",
    reason: "unknown-owner",
  });

  expect(await host.uninstall("ext-a")).toBe(true);
  expect(host.authorization.policiesList("ext-a")).toEqual([]);
  expect(host.authorization.audit("ext-a").length).toBe(3);
  expect(host.authorization.check("ext-a", "blocks.read", "session:1").reason).toBe(
    "unknown-owner",
  );

  const host2 = new PluginHost();
  await host2.activate({ id: "ext-b" }, () => {});
  host2.authorization.allow("ext-b", "ai.complete");
  host2.syncOwners([]);
  expect(host2.authorization.policiesList("ext-b")).toEqual([]);
  expect(host2.kernel.hasOwner("ext-b")).toBe(false);

  const host3 = new PluginHost();
  await host3.activate({ id: "ext-c" }, () => {});
  host3.authorization.allow("ext-c", "trust.approve");
  host3.api.authorization.check("ext-c", "trust.approve");
  host3.dispose();
  expect(host3.authorization.policiesList()).toEqual([]);
  expect(host3.authorization.audit()).toEqual([]);
});

test("evaluate checks policy without auditing and hasOwner reports loaded owners", () => {
  let loaded = true;
  const kernel = new AuthorizationKernel({
    ownerExists: (owner) => loaded && owner === "core",
  });
  kernel.allow("core", "transports.write", "host:h1");
  expect(kernel.audit().length).toBe(0);
  expect(kernel.evaluate("core", "transports.write", "host:h1")).toEqual({
    allowed: true,
    decision: "allow",
    reason: "policy-allow",
  });
  expect(kernel.evaluate("core", "transports.write", "host:h2")).toEqual({
    allowed: false,
    decision: "deny",
    reason: "default-deny",
  });
  expect(kernel.evaluate("ext-a", "blocks.read")).toEqual({
    allowed: false,
    decision: "deny",
    reason: "unknown-owner",
  });
  expect(kernel.evaluate("../bad", "blocks.read").reason).toBe("invalid");
  expect(kernel.evaluate("core", "not a capability").reason).toBe("invalid");
  expect(kernel.evaluate("core", "blocks.read", "bad\u0000res").reason).toBe(
    "invalid",
  );
  // evaluate never adds rows to the authorization audit ring.
  expect(kernel.audit()).toEqual([]);

  kernel.deny("core", "transports.write");
  expect(kernel.evaluate("core", "transports.write", "host:h1").reason).toBe(
    "policy-deny",
  );
  expect(kernel.audit()).toEqual([]);

  expect(kernel.hasOwner("core")).toBe(true);
  expect(kernel.hasOwner("ext-a")).toBe(false);
  expect(kernel.hasOwner("../bad")).toBe(false);
  loaded = false;
  expect(kernel.hasOwner("core")).toBe(false);
  expect(kernel.evaluate("core", "transports.write", "host:h1").reason).toBe(
    "unknown-owner",
  );
});
