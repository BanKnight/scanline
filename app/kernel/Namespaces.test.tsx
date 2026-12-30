import { expect, test } from "nsh/test";

import { PluginHost } from "./hostApi";
import {
  NAMESPACE_LIMITS,
  type HostNamespaceProvider,
} from "./namespaces";
import { KernelError } from "./registry";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

test("session and block namespaces default deny, check policies and audit decisions", () => {
  const provider: HostNamespaceProvider = {
    listSessions: () => [
      { id: "s1", title: " Build\u0007  log ", status: "running", cols: 120, rows: 40 },
      { id: "s2", title: "Shell", status: "bogus", cols: 0, rows: 99999 },
      { id: "bad id", title: "skip", status: "running", cols: 80, rows: 24 },
      { id: "s1", title: "duplicate", status: "running", cols: 80, rows: 24 },
    ],
    readBlocks: (sessionId, limit) => {
      if (sessionId !== "s1") return undefined;
      return [
        {
          id: 4,
          state: "done",
          exitCode: 0,
          command: "echo\u0007 hi",
          output: "line1\u0007​\nline2\tend‮",
          startedAt: 100,
          endedAt: 250,
        },
        {
          id: 5,
          state: "bogus",
          exitCode: 1,
          command: "skip",
          output: "",
          startedAt: 0,
          endedAt: null,
        },
        {
          id: 6,
          state: "running",
          exitCode: null,
          command: "x".repeat(2000),
          output: "y".repeat(5000),
          startedAt: 300,
          endedAt: null,
        },
      ];
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);

  expect(codeOf(() => host.api.sessions.list("demo"))).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo")[0]).toMatchObject({
    capability: "sessions.read",
    decision: "deny",
    reason: "default-deny",
  });
  expect(codeOf(() => host.api.sessions.list("ghost"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  host.authorization.allow("demo", "sessions.read");
  expect(host.api.sessions.list("demo")).toEqual([
    { id: "s1", title: "Build log", status: "running", cols: 120, rows: 40 },
    { id: "s2", title: "Shell", status: "starting", cols: 1, rows: 10000 },
  ]);

  expect(codeOf(() => host.api.blocks.recent("demo", "s1"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(host.authorization.audit("demo").at(-1)).toMatchObject({
    capability: "blocks.read",
    resource: "session:s1",
    session: "s1",
    decision: "deny",
  });

  host.authorization.allow("demo", "blocks.read", "session:s1");
  const blocks = host.api.blocks.recent("demo", "s1", 10);
  expect(blocks.map((block) => block.id)).toEqual([4, 6]);
  expect(blocks[0]).toEqual({
    id: 4,
    state: "done",
    exitCode: 0,
    command: "echo hi",
    output: "line1\nline2\tend",
    startedAt: 100,
    endedAt: 250,
  });
  expect(blocks[1].command.length).toBe(NAMESPACE_LIMITS.commandChars);
  expect(blocks[1].output.length).toBe(NAMESPACE_LIMITS.outputChars);
  expect(blocks[1].exitCode).toBe(null);
  expect(host.api.blocks.recent("demo", "s1", 1).map((block) => block.id)).toEqual([
    4,
  ]);

  expect(codeOf(() => host.api.blocks.recent("demo", "s2"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => host.api.blocks.recent("demo", "bad id"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.blocks.recent("ghost", "s1"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  const audit = host.authorization.audit("demo");
  expect(audit.some((event) => event.capability === "blocks.read" && event.decision === "allow")).toBe(true);
  expect(audit.filter((event) => event.capability === "blocks.read").length).toBe(4);
  expect(audit.every((event) => !JSON.stringify(event).includes("\u0007"))).toBe(true);
  host.dispose();
});

test("namespace bounds, provider failures and empty provider stay safe", () => {
  const many = Array.from({ length: NAMESPACE_LIMITS.sessions + 10 }, (_, index) => ({
    id: `s${index + 1}`,
    title: `Session ${index + 1}`,
    status: "running",
    cols: 80,
    rows: 24,
  }));
  const host = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => many,
    readBlocks: () => {
      throw new Error("provider unavailable");
    },
  });
  host.kernel.syncOwners([{ id: "demo" }]);
  host.authorization.allow("demo", "sessions.read");
  host.authorization.allow("demo", "blocks.read");
  expect(host.api.sessions.list("demo").length).toBe(NAMESPACE_LIMITS.sessions);
  expect(host.api.blocks.recent("demo", "s1")).toEqual([]);

  // Invalid provider output is dropped, not passed through.
  const hostile = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [
      null as never,
      { id: "../bad", title: "x", status: "running", cols: 80, rows: 24 },
    ],
    readBlocks: () => [
      null as never,
      { id: 1, state: "done", exitCode: -9, command: 5 as never, output: null as never, startedAt: NaN, endedAt: NaN },
    ],
  });
  hostile.kernel.syncOwners([{ id: "demo" }]);
  hostile.authorization.allow("demo", "sessions.read");
  hostile.authorization.allow("demo", "blocks.read");
  expect(hostile.api.sessions.list("demo")).toEqual([]);
  expect(hostile.api.blocks.recent("demo", "s1")).toEqual([
    {
      id: 1,
      state: "done",
      exitCode: 0,
      command: "",
      output: "",
      startedAt: 0,
      endedAt: 0,
    },
  ]);

  const empty = new PluginHost();
  empty.kernel.syncOwners([{ id: "demo" }]);
  empty.authorization.allow("demo", "sessions.read");
  empty.authorization.allow("demo", "blocks.read");
  expect(empty.api.sessions.list("demo")).toEqual([]);
  expect(empty.api.blocks.recent("demo", "s1")).toEqual([]);
});

test("trust rules and audit namespaces authorize, sanitize and bound host data", () => {
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    listTrustRules: () => [
      {
        id: "rule-1",
        pattern: "echo\u0007  hi\nworld",
        scope: "global",
        origin: "approval",
        createdAt: 100,
        lastHitAt: 250,
        hits: 3,
        workspaceId: "ws​1",
      },
      {
        id: "rule-2",
        pattern: "ls",
        scope: "terminal",
        origin: "manual",
        createdAt: 50,
        lastHitAt: null,
        hits: -5,
        workspaceId: "",
      },
      {
        id: "rule-3",
        pattern: "skip",
        scope: "bogus",
        origin: "manual",
        createdAt: 0,
        lastHitAt: null,
        hits: 0,
      },
      {
        id: "rule-1",
        pattern: "duplicate",
        scope: "global",
        origin: "manual",
        createdAt: 0,
        lastHitAt: null,
        hits: 0,
      },
    ],
    readTrustAudit: (limit) => {
      const events = [
        {
          id: "a3",
          at: 300,
          kind: "rule-hit",
          blockId: 7,
          command: "echo\u0007 hi",
          decision: "allowlist",
          source: "plugin",
          actor: "demo",
          ruleId: "rule-1",
          rulePattern: "echo\u0007  hi\nworld",
          detail: "task\u200b detail",
          channel: "in-band",
        },
        {
          id: "a2",
          at: 200,
          kind: "bogus",
          blockId: 6,
          command: "skip",
        },
        {
          id: "a1",
          at: 100,
          kind: "deny",
          blockId: null,
          command: "x".repeat(700),
          decision: "deny",
          source: "agent",
          actor: "a".repeat(300),
          detail: "d".repeat(300),
        },
      ];
      return events.slice(0, limit);
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([{ id: "demo" }]);

  expect(codeOf(() => host.api.trust.rules("demo"))).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)).toMatchObject({
    capability: "trust.rules",
    decision: "deny",
  });
  expect(codeOf(() => host.api.audit.recent("demo"))).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)).toMatchObject({
    capability: "audit.read",
    decision: "deny",
  });
  expect(codeOf(() => host.api.trust.rules("ghost"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  host.authorization.allow("demo", "trust.rules");
  host.authorization.allow("demo", "audit.read");
  expect(host.api.trust.rules("demo")).toEqual([
    {
      id: "rule-1",
      pattern: "echo  hi world",
      scope: "global",
      origin: "approval",
      createdAt: 100,
      lastHitAt: 250,
      hits: 3,
      workspaceId: "ws1",
    },
    {
      id: "rule-2",
      pattern: "ls",
      scope: "terminal",
      origin: "manual",
      createdAt: 50,
      lastHitAt: null,
      hits: 0,
    },
  ]);

  const audit = host.api.audit.recent("demo", 10);
  expect(audit.map((event) => event.id)).toEqual(["a3", "a1"]);
  expect(audit[0]).toEqual({
    id: "a3",
    at: 300,
    kind: "rule-hit",
    blockId: 7,
    command: "echo hi",
    decision: "allowlist",
    source: "plugin",
    actor: "demo",
    ruleId: "rule-1",
    rulePattern: "echo  hi world",
    detail: "task detail",
    channel: "in-band",
  });
  expect(audit[1].command?.length).toBe(NAMESPACE_LIMITS.auditCommandChars);
  expect(audit[1].actor?.length).toBe(NAMESPACE_LIMITS.detailChars);
  expect(audit[1].detail?.length).toBe(NAMESPACE_LIMITS.detailChars);
  expect(audit[1].blockId).toBe(null);
  expect(host.api.audit.recent("demo", 1).map((event) => event.id)).toEqual(["a3"]);
  expect(
    host.authorization
      .audit("demo")
      .some(
        (event) =>
          event.capability === "audit.read" &&
          event.decision === "allow",
      ),
  ).toBe(true);
  host.dispose();

  const hostile = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    listTrustRules: () => [
      null as never,
      { id: "", pattern: "x", scope: "global", origin: "manual" } as never,
      {
        id: "r",
        pattern: 5 as never,
        scope: "global",
        origin: "manual",
        createdAt: NaN,
        lastHitAt: NaN,
        hits: NaN,
      } as never,
    ],
    readTrustAudit: () => [
      null as never,
      { id: "x", kind: "approval", blockId: NaN, at: NaN },
    ],
  });
  hostile.kernel.syncOwners([{ id: "demo" }]);
  hostile.authorization.allow("demo", "trust.rules");
  hostile.authorization.allow("demo", "audit.read");
  expect(hostile.api.trust.rules("demo")).toEqual([]);
  expect(hostile.api.audit.recent("demo")).toEqual([
    { id: "x", at: 0, kind: "approval", blockId: null },
  ]);

  const empty = new PluginHost();
  empty.kernel.syncOwners([{ id: "demo" }]);
  empty.authorization.allow("demo", "trust.rules");
  empty.authorization.allow("demo", "audit.read");
  expect(empty.api.trust.rules("demo")).toEqual([]);
  expect(empty.api.audit.recent("demo")).toEqual([]);
});
