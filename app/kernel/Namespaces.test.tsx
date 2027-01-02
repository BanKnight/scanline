import { expect, test } from "nsh/test";

import { PluginHost } from "./hostApi";
import {
  NAMESPACE_LIMITS,
  type HostNamespaceProvider,
  type HostTransportRuleDraft,
  type HostTransportRuleRequest,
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
          output: "line1\u0007\u200b\nline2\u00a0\u3000\u202e\tend\r\nnext",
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
    output: "line1\nline2  \tend\nnext",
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
  expect(audit[1].command?.endsWith("…")).toBe(true);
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
      {
        id: "y",
        kind: "approval",
        blockId: null,
        at: 5,
        decision: "remove",
        source: "plugin",
        actor: "plugin:demo",
        ruleId: "r1",
        rulePattern: "echo one",
        detail: "global",
      },
    ],
  });
  hostile.kernel.syncOwners([{ id: "demo" }]);
  hostile.authorization.allow("demo", "trust.rules");
  hostile.authorization.allow("demo", "audit.read");
  expect(hostile.api.trust.rules("demo")).toEqual([]);
  expect(hostile.api.audit.recent("demo")).toEqual([
    { id: "x", at: 0, kind: "approval", blockId: null },
    {
      id: "y",
      at: 5,
      kind: "approval",
      blockId: null,
      decision: "remove",
      source: "plugin",
      actor: "plugin:demo",
      ruleId: "r1",
      rulePattern: "echo one",
      detail: "global",
    },
  ]);

  const empty = new PluginHost();
  empty.kernel.syncOwners([{ id: "demo" }]);
  empty.authorization.allow("demo", "trust.rules");
  empty.authorization.allow("demo", "audit.read");
  expect(empty.api.trust.rules("demo")).toEqual([]);
  expect(empty.api.audit.recent("demo")).toEqual([]);
});

test("terminal, transport, ai and plugin namespaces authorize and sanitize status", () => {
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    readTerminalStatus: () => ({ focusedSession: "s1", approvalPending: true }),
    readTransportStatus: () => ({ kind: "pty", platform: "linux", remote: false }),
    readAiStatus: () => ({
      provider: "openai",
      model: " gpt\u0007 4o ",
      ghostCompletion: true,
      explain: false,
      timeoutMs: 30_000,
    }),
    listPlugins: () => [
      { id: "core", trusted: true, commands: 2, ui: 1, diagnostics: 3 },
      { id: "demo", trusted: false, commands: -4, ui: 9_999_999_999_999, diagnostics: NaN },
      { id: "bad id", trusted: true, commands: 0, ui: 0, diagnostics: 0 },
      { id: "core", trusted: false, commands: 9, ui: 9, diagnostics: 9 },
      null as never,
    ],
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);

  expect(codeOf(() => host.api.terminals.status("demo"))).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)).toMatchObject({
    capability: "terminals.read",
    decision: "deny",
  });
  expect(codeOf(() => host.api.transports.status("demo"))).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)).toMatchObject({
    capability: "transports.read",
    decision: "deny",
  });
  expect(codeOf(() => host.api.ai.status("demo"))).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)).toMatchObject({
    capability: "ai.read",
    decision: "deny",
  });
  expect(codeOf(() => host.api.plugins.list("demo"))).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)).toMatchObject({
    capability: "plugins.read",
    decision: "deny",
  });
  expect(codeOf(() => host.api.ai.status("ghost"))).toBe("ERR_KERNEL_UNKNOWN_OWNER");

  host.authorization.allow("demo", "terminals.read");
  host.authorization.allow("demo", "transports.read");
  host.authorization.allow("demo", "ai.read");
  host.authorization.allow("demo", "plugins.read");
  expect(host.api.terminals.status("demo")).toEqual({
    focusedSession: "s1",
    approvalPending: true,
  });
  expect(host.api.transports.status("demo")).toEqual({
    kind: "pty",
    platform: "linux",
    remote: false,
  });
  expect(host.api.ai.status("demo")).toEqual({
    provider: "openai",
    model: "gpt 4o",
    ghostCompletion: true,
    explain: false,
    timeoutMs: 30_000,
  });
  expect(host.api.plugins.list("demo")).toEqual([
    { id: "core", trusted: true, commands: 2, ui: 1, diagnostics: 3 },
    { id: "demo", trusted: false, commands: 0, ui: 1_000_000_000, diagnostics: 0 },
  ]);
  const audit = host.authorization.audit("demo");
  for (const capability of [
    "terminals.read",
    "transports.read",
    "ai.read",
    "plugins.read",
  ]) {
    expect(
      audit.some(
        (event) =>
          event.capability === capability && event.decision === "allow",
      ),
    ).toBe(true);
  }
  host.dispose();

  const hostile = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    readTerminalStatus: () => ({
      focusedSession: "../bad",
      approvalPending: "yes" as never,
    }),
    readTransportStatus: () => ({
      kind: "ssh" as never,
      platform: "Linux\u0007" as never,
      remote: "yes" as never,
    }),
    readAiStatus: () => ({
      provider: "bogus",
      model: 7 as never,
      ghostCompletion: "yes" as never,
      explain: 1 as never,
      timeoutMs: 999_999,
    }),
    listPlugins: () => [
      { id: "../x", trusted: true, commands: 1, ui: 1, diagnostics: 1 },
    ],
  });
  hostile.kernel.syncOwners([{ id: "demo" }]);
  hostile.authorization.allow("demo", "terminals.read");
  hostile.authorization.allow("demo", "transports.read");
  hostile.authorization.allow("demo", "ai.read");
  hostile.authorization.allow("demo", "plugins.read");
  expect(hostile.api.terminals.status("demo")).toEqual({
    focusedSession: null,
    approvalPending: false,
  });
  expect(hostile.api.transports.status("demo")).toEqual({
    kind: "web",
    platform: "unknown",
    remote: false,
  });
  expect(hostile.api.ai.status("demo")).toEqual({
    provider: null,
    model: null,
    ghostCompletion: false,
    explain: false,
    timeoutMs: NAMESPACE_LIMITS.aiTimeoutMax,
  });
  expect(hostile.api.plugins.list("demo")).toEqual([]);

  const failing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    readTerminalStatus: () => {
      throw new Error("no terminal");
    },
    readTransportStatus: () => {
      throw new Error("no transport");
    },
    readAiStatus: () => {
      throw new Error("no ai");
    },
    listPlugins: () => {
      throw new Error("no plugins");
    },
  });
  failing.kernel.syncOwners([{ id: "demo" }]);
  failing.authorization.allow("demo", "terminals.read");
  failing.authorization.allow("demo", "transports.read");
  failing.authorization.allow("demo", "ai.read");
  failing.authorization.allow("demo", "plugins.read");
  expect(failing.api.terminals.status("demo")).toEqual({
    focusedSession: null,
    approvalPending: false,
  });
  expect(failing.api.transports.status("demo")).toEqual({
    kind: "web",
    platform: "unknown",
    remote: false,
  });
  expect(failing.api.ai.status("demo")).toEqual({
    provider: null,
    model: null,
    ghostCompletion: false,
    explain: false,
    timeoutMs: NAMESPACE_LIMITS.aiTimeoutDefault,
  });
  expect(failing.api.plugins.list("demo")).toEqual([]);
});

test("execution namespaces require policy, validate input and route through the provider", () => {
  const calls: {
    owner: string;
    sessionId: string;
    command: string;
    task: string;
  }[] = [];
  const reruns: { owner: string; sessionId: string; blockId: number }[] = [];
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestExec: (request) => {
      calls.push(request);
      if (request.command === "echo ok") return "allowed";
      if (request.command === "echo ask") return "pending";
      return "refused";
    },
    requestBlockRerun: (request) => {
      reruns.push(request);
      return request.blockId === 7 ? "pending" : "refused";
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);

  expect(codeOf(() => host.api.terminals.exec("demo", "s1", "echo ok"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => host.api.blocks.rerun("demo", "s1", 7))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    host.authorization.audit("demo").some(
      (event) =>
        event.capability === "terminals.exec" &&
        event.resource === "session:s1" &&
        event.decision === "deny",
    ),
  ).toBe(true);

  host.authorization.allow("demo", "terminals.exec", "session:s1");
  host.authorization.allow("demo", "blocks.exec", "session:s1");
  expect(codeOf(() => host.api.terminals.exec("demo", "s2", "echo ok"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => host.api.terminals.exec("demo", "bad id", "echo ok"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.terminals.exec("demo", "s1", "   "))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.terminals.exec("demo", "s1", "echo\nrm"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() =>
      host.api.terminals.exec("demo", "s1", "x".repeat(NAMESPACE_LIMITS.commandChars + 1)),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => host.api.blocks.rerun("demo", "s1", 1.5))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.blocks.rerun("demo", "s1", -1))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(calls).toEqual([]);
  expect(reruns).toEqual([]);

  expect(host.api.terminals.exec("demo", "s1", "  echo ok  ", " task\u0007 label ")).toBe(
    "allowed",
  );
  expect(calls).toEqual([
    { owner: "demo", sessionId: "s1", command: "echo ok", task: "task label" },
  ]);
  expect(host.api.terminals.exec("demo", "s1", "echo ask")).toBe("pending");
  expect(host.api.terminals.exec("demo", "s1", "echo no")).toBe("refused");
  expect(host.api.blocks.rerun("demo", "s1", 7)).toBe("pending");
  expect(host.api.blocks.rerun("demo", "s1", 8)).toBe("refused");
  expect(reruns).toEqual([
    { owner: "demo", sessionId: "s1", blockId: 7 },
    { owner: "demo", sessionId: "s1", blockId: 8 },
  ]);

  const throwing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestExec: () => {
      throw new Error("boom");
    },
    requestBlockRerun: () => {
      throw new Error("boom");
    },
  });
  throwing.kernel.syncOwners([{ id: "demo" }]);
  throwing.authorization.allow("demo", "terminals.exec");
  throwing.authorization.allow("demo", "blocks.exec");
  expect(throwing.api.terminals.exec("demo", "s1", "echo ok")).toBe("refused");
  expect(throwing.api.blocks.rerun("demo", "s1", 1)).toBe("refused");
});

test("terminal write namespace requires policy, validates raw input and only returns pending or refused", () => {
  const calls: {
    owner: string;
    sessionId: string;
    text: string;
    task: string;
  }[] = [];
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestTerminalWrite: (request) => {
      calls.push(request);
      return request.text === "echo ask" || request.text === "  echo\task\r\n"
        ? "pending"
        : "refused";
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);

  expect(codeOf(() => host.api.terminals.write("demo", "s1", "echo ask"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    host.authorization.audit("demo").some(
      (event) =>
        event.capability === "terminals.write" &&
        event.resource === "session:s1" &&
        event.decision === "deny",
    ),
  ).toBe(true);
  // Authorization is checked before text validation: denied calls stay denied
  // and audited even with invalid input.
  expect(codeOf(() => host.api.terminals.write("demo", "s1", ""))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    codeOf(() =>
      host.api.terminals.write(
        "demo",
        "s1",
        "x".repeat(NAMESPACE_LIMITS.writeChars + 1),
      ),
    ),
  ).toBe("ERR_KERNEL_DENIED");
  expect(
    host.authorization.audit("demo").filter(
      (event) =>
        event.capability === "terminals.write" &&
        event.resource === "session:s1" &&
        event.decision === "deny",
    ).length,
  ).toBe(3);

  host.authorization.allow("demo", "terminals.write", "session:s1");
  expect(codeOf(() => host.api.terminals.write("demo", "s2", "echo ask"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => host.api.terminals.write("demo", "bad id", "echo ask"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.terminals.write("demo", "s1", ""))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() =>
      host.api.terminals.write(
        "demo",
        "s1",
        "x".repeat(NAMESPACE_LIMITS.writeChars + 1),
      ),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  for (const bad of [
    "a\u0007b",
    "a\u0000b",
    "a\u001fb",
    "a\u007fb",
    "a\u009fb",
    "a\u061cb",
    "a\u200bb",
    "a\u2028b",
    "a\u202eb",
    "a\u2066b",
    "a\ufeffb",
  ]) {
    expect(codeOf(() => host.api.terminals.write("demo", "s1", bad))).toBe(
      "ERR_KERNEL_INVALID",
    );
  }
  // Extended invisible/format ranges (soft hyphen, grapheme joiner, Arabic
  // signs, fillers, lookalike spaces, interlinear annotations, variation
  // selectors, shorthand/musical/Egyptian/tag format controls) are rejected.
  for (const codePoint of [
    0x00a0, 0x00ad, 0x034f, 0x0600, 0x06dd, 0x070f, 0x0890, 0x08e2, 0x115f,
    0x1160, 0x1680, 0x17b4, 0x180e, 0x2000, 0x202f, 0x205f, 0x3000, 0x3164,
    0xfe00, 0xfe0f, 0xffa0, 0xfff9, 0xfffa, 0xfffb, 0x110bd, 0x110cd, 0x13430,
    0x1bca0, 0x1d173, 0xe0001, 0xe0020, 0xe0100,
  ]) {
    const bad = `a${String.fromCodePoint(codePoint)}b`;
    expect(codeOf(() => host.api.terminals.write("demo", "s1", bad))).toBe(
      "ERR_KERNEL_INVALID",
    );
  }
  expect(calls).toEqual([]);

  // Whitespace is preserved verbatim; tab, LF and CR are allowed and task is
  // cleaned like other inline metadata.
  expect(host.api.terminals.write("demo", "s1", "  echo\task\r\n", " run\u0007 it ")).toBe(
    "pending",
  );
  expect(host.api.terminals.write("demo", "s1", "echo no")).toBe("refused");
  expect(calls).toEqual([
    { owner: "demo", sessionId: "s1", text: "  echo\task\r\n", task: "run it" },
    { owner: "demo", sessionId: "s1", text: "echo no", task: "" },
  ]);
  expect(host.api.terminals.write("demo", "s1", "\t")).toBe("refused");

  host.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
    { id: "other" },
  ]);
  host.authorization.allow("other", "terminals.write", "session:s1");
  expect(
    codeOf(() => host.apiFor("demo").terminals.write("other", "s1", "echo ask")),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => host.api.terminals.write("ghost", "s1", "echo ask"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  const throwing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestTerminalWrite: () => {
      throw new Error("boom");
    },
  });
  throwing.kernel.syncOwners([{ id: "demo" }]);
  throwing.authorization.allow("demo", "terminals.write");
  expect(throwing.api.terminals.write("demo", "s1", "echo ok")).toBe("refused");

  const missing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
  });
  missing.kernel.syncOwners([{ id: "demo" }]);
  missing.authorization.allow("demo", "terminals.write");
  expect(missing.api.terminals.write("demo", "s1", "echo ok")).toBe("refused");
});

test("session create/close writes require policy, validate ids and only return pending or refused", () => {
  const closeCalls: { owner: string; sessionId: string; task: string }[] = [];
  let openResult: string | null = "s9";
  let openThrows = false;
  let closeResult: "pending" | "refused" = "pending";
  let closeThrows = false;
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    openSession: () => {
      if (openThrows) throw new Error("boom");
      return openResult;
    },
    requestSessionClose: (request) => {
      closeCalls.push(request);
      if (closeThrows) throw new Error("boom");
      return closeResult;
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);

  // Default deny for both writes; authorization records the denied resources.
  expect(codeOf(() => host.api.sessions.create("demo"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    host.authorization.audit("demo").some(
      (event) =>
        event.capability === "sessions.write" &&
        event.resource === "workspace" &&
        event.decision === "deny",
    ),
  ).toBe(true);
  expect(codeOf(() => host.api.sessions.close("demo", "s1"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    host.authorization.audit("demo").some(
      (event) =>
        event.capability === "sessions.write" &&
        event.resource === "session:s1" &&
        event.decision === "deny",
    ),
  ).toBe(true);
  expect(closeCalls).toEqual([]);

  // Create: validated id passes, hostile/unvalidated provider output is null.
  host.authorization.allow("demo", "sessions.write", "workspace");
  expect(host.api.sessions.create("demo")).toBe("s9");
  openResult = "bad id";
  expect(host.api.sessions.create("demo")).toBeNull();
  openResult = "";
  expect(host.api.sessions.create("demo")).toBeNull();
  openResult = "x".repeat(NAMESPACE_LIMITS.sessionIdChars + 1);
  expect(host.api.sessions.create("demo")).toBeNull();
  openResult = null;
  expect(host.api.sessions.create("demo")).toBeNull();
  openThrows = true;
  expect(host.api.sessions.create("demo")).toBeNull();
  openThrows = false;

  // Close: ids are validated, policy is per session, task is cleaned.
  expect(codeOf(() => host.api.sessions.close("demo", "bad id"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.sessions.close("demo", ""))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.sessions.close("demo", "s2"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  host.authorization.allow("demo", "sessions.write", "session:s1");
  expect(host.api.sessions.close("demo", "s1", " run\u0007 it ")).toBe(
    "pending",
  );
  closeResult = "refused";
  expect(host.api.sessions.close("demo", "s1")).toBe("refused");
  closeThrows = true;
  expect(host.api.sessions.close("demo", "s1")).toBe("refused");
  closeThrows = false;
  expect(closeCalls).toEqual([
    { owner: "demo", sessionId: "s1", task: "run it" },
    { owner: "demo", sessionId: "s1", task: "" },
    { owner: "demo", sessionId: "s1", task: "" },
  ]);

  // The owner argument must match the calling extension; unknown owners fail.
  host.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
    { id: "other" },
  ]);
  host.authorization.allow("other", "sessions.write");
  expect(codeOf(() => host.apiFor("demo").sessions.create("other"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    codeOf(() => host.apiFor("demo").sessions.close("other", "s1")),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => host.api.sessions.create("ghost"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );
  expect(codeOf(() => host.api.sessions.close("ghost", "s1"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  const missing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
  });
  missing.kernel.syncOwners([{ id: "demo" }]);
  missing.authorization.allow("demo", "sessions.write");
  expect(missing.api.sessions.create("demo")).toBeNull();
  expect(missing.api.sessions.close("demo", "s1")).toBe("refused");
});

test("trust rule requests require scoped policy, validate patterns and only return pending or refused", () => {
  const calls: {
    owner: string;
    pattern: string;
    scope: "global" | "terminal";
  }[] = [];
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestTrustRule: (request) => {
      calls.push(request);
      return request.pattern === "echo ask" ? "pending" : "refused";
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);

  expect(codeOf(() => host.api.trust.requestRule("demo", "^git status$"))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    host.authorization.audit("demo").some(
      (event) =>
        event.capability === "trust.write" &&
        event.resource === "scope:global" &&
        event.decision === "deny",
    ),
  ).toBe(true);
  // Authorization is checked before pattern validation: denied calls stay denied
  // and audited even with invalid input.
  expect(codeOf(() => host.api.trust.requestRule("demo", ""))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(
    host.authorization.audit("demo").filter(
      (event) =>
        event.capability === "trust.write" &&
        event.resource === "scope:global" &&
        event.decision === "deny",
    ).length,
  ).toBe(2);

  host.authorization.allow("demo", "trust.write", "scope:global");
  expect(
    codeOf(() => host.api.trust.requestRule("demo", "^git status$", "terminal")),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => host.api.trust.requestRule("demo", ""))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.trust.requestRule("demo", "   "))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() =>
      host.api.trust.requestRule("demo", "x".repeat(NAMESPACE_LIMITS.patternChars + 1)),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => host.api.trust.requestRule("demo", "a\u0007b"))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() => host.api.trust.requestRule("demo", "echo\u00a0hi")),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() => host.api.trust.requestRule("demo", "echo\u3000hi")),
  ).toBe("ERR_KERNEL_INVALID");
  expect(calls).toEqual([]);

  expect(host.api.trust.requestRule("demo", "  echo ask  ")).toBe("pending");
  expect(host.api.trust.requestRule("demo", "echo no")).toBe("refused");
  expect(calls).toEqual([
    { owner: "demo", pattern: "echo ask", scope: "global" },
    { owner: "demo", pattern: "echo no", scope: "global" },
  ]);

  host.authorization.allow("demo", "trust.write", "scope:terminal");
  expect(
    host.api.trust.requestRule("demo", "echo terminal", "terminal"),
  ).toBe("refused");
  expect(calls[2]).toEqual({
    owner: "demo",
    pattern: "echo terminal",
    scope: "terminal",
  });

  host.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
    { id: "other" },
  ]);
  host.authorization.allow("other", "trust.write", "scope:global");
  expect(
    codeOf(() => host.apiFor("demo").trust.requestRule("other", "echo x")),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => host.api.trust.requestRule("ghost", "echo x"))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  const throwing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestTrustRule: () => {
      throw new Error("boom");
    },
  });
  throwing.kernel.syncOwners([{ id: "demo" }]);
  throwing.authorization.allow("demo", "trust.write");
  expect(throwing.api.trust.requestRule("demo", "echo ok")).toBe("refused");

  const missing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
  });
  missing.kernel.syncOwners([{ id: "demo" }]);
  missing.authorization.allow("demo", "trust.write");
  expect(missing.api.trust.requestRule("demo", "echo ok")).toBe("refused");
});

test("trust rule removal requests check scope authorization and never write directly", () => {
  const calls: { owner: string; ruleId: string }[] = [];
  const rules = [
    {
      id: "r1",
      pattern: "echo one",
      scope: "global" as const,
      origin: "manual" as const,
      createdAt: 1,
      lastHitAt: null,
      hits: 0,
    },
    {
      id: "r2",
      pattern: "echo two",
      scope: "terminal" as const,
      origin: "manual" as const,
      createdAt: 2,
      lastHitAt: null,
      hits: 0,
      workspaceId: "ws1",
    },
  ];
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    listTrustRules: () => rules,
    requestTrustRuleRemoval: (request) => {
      calls.push(request);
      return request.ruleId === "r1" ? "pending" : "refused";
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
    { id: "other" },
  ]);

  expect(
    codeOf(() => host.api.trust.requestRuleRemoval("demo", "r1")),
  ).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)?.resource).toBe("scope:global");
  expect(
    codeOf(() => host.api.trust.requestRuleRemoval("demo", "r2")),
  ).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)?.resource).toBe(
    "scope:terminal",
  );
  expect(calls).toEqual([]);

  host.authorization.allow("demo", "trust.write", "scope:global");
  expect(host.api.trust.requestRuleRemoval("demo", "r1")).toBe("pending");
  expect(
    codeOf(() => host.api.trust.requestRuleRemoval("demo", "r2")),
  ).toBe("ERR_KERNEL_DENIED");
  host.authorization.allow("demo", "trust.write", "scope:terminal");
  expect(host.api.trust.requestRuleRemoval("demo", "r2")).toBe("refused");

  expect(codeOf(() => host.api.trust.requestRuleRemoval("demo", ""))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() => host.api.trust.requestRuleRemoval("demo", "has space")),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      host.api.trust.requestRuleRemoval(
        "demo",
        "x".repeat(NAMESPACE_LIMITS.idChars + 1),
      ),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() => host.api.trust.requestRuleRemoval("demo", "r\u0007x")),
  ).toBe("ERR_KERNEL_INVALID");
  expect(host.api.trust.requestRuleRemoval("demo", "r9")).toBe("refused");
  expect(calls).toEqual([
    { owner: "demo", ruleId: "r1" },
    { owner: "demo", ruleId: "r2" },
  ]);

  host.authorization.allow("other", "trust.write", "scope:global");
  expect(
    codeOf(() => host.apiFor("demo").trust.requestRuleRemoval("other", "r1")),
  ).toBe("ERR_KERNEL_DENIED");
  expect(
    codeOf(() => host.api.trust.requestRuleRemoval("ghost", "r1")),
  ).toBe("ERR_KERNEL_UNKNOWN_OWNER");

  const throwing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    listTrustRules: () => rules,
    requestTrustRuleRemoval: () => {
      throw new Error("boom");
    },
  });
  throwing.kernel.syncOwners([{ id: "demo" }]);
  throwing.authorization.allow("demo", "trust.write");
  expect(throwing.api.trust.requestRuleRemoval("demo", "r1")).toBe("refused");

  const missing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    listTrustRules: () => rules,
  });
  missing.kernel.syncOwners([{ id: "demo" }]);
  missing.authorization.allow("demo", "trust.write");
  expect(missing.api.trust.requestRuleRemoval("demo", "r1")).toBe("refused");
});

test("block delete requests require policy, validate input and confirm through the provider", () => {
  const calls: {
    owner: string;
    sessionId: string;
    blockId: number;
    task: string;
  }[] = [];
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestBlockDelete: (request) => {
      calls.push(request);
      return request.blockId === 7 ? "pending" : "refused";
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
    { id: "other" },
  ]);

  expect(codeOf(() => host.api.blocks.delete("demo", "s1", 7))).toBe(
    "ERR_KERNEL_DENIED",
  );
  const denied = host.authorization.audit("demo").at(-1)!;
  expect(denied.capability).toBe("blocks.delete");
  expect(denied.resource).toBe("session:s1");
  expect(denied.decision).toBe("deny");
  expect(denied.session).toBe("s1");
  expect(denied.block).toBe("7");
  expect(calls).toEqual([]);

  // An ungranted owner probing with a malformed block id is still audited.
  expect(codeOf(() => host.api.blocks.delete("demo", "s1", -1))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(host.authorization.audit("demo").at(-1)?.block).toBe("-1");

  host.authorization.allow("demo", "blocks.delete", "session:s1");
  expect(codeOf(() => host.api.blocks.delete("demo", "s2", 7))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => host.api.blocks.delete("demo", "bad id", 7))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.blocks.delete("demo", "s1", 1.5))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.blocks.delete("demo", "s1", -1))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() => host.api.blocks.delete("demo", "s1", Number.MAX_SAFE_INTEGER + 1)),
  ).toBe("ERR_KERNEL_INVALID");
  expect(calls).toEqual([]);

  const isolate = String.fromCharCode(0x2066);
  expect(
    host.api.blocks.delete("demo", "s1", 7, ` task\u0007${isolate} label `),
  ).toBe("pending");
  expect(host.api.blocks.delete("demo", "s1", 8)).toBe("refused");
  expect(calls).toEqual([
    { owner: "demo", sessionId: "s1", blockId: 7, task: "task label" },
    { owner: "demo", sessionId: "s1", blockId: 8, task: "" },
  ]);

  host.authorization.allow("other", "blocks.delete", "session:s1");
  expect(
    codeOf(() => host.apiFor("demo").blocks.delete("other", "s1", 7)),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => host.api.blocks.delete("ghost", "s1", 7))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  const throwing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestBlockDelete: () => {
      throw new Error("boom");
    },
  });
  throwing.kernel.syncOwners([{ id: "demo" }]);
  throwing.authorization.allow("demo", "blocks.delete");
  expect(throwing.api.blocks.delete("demo", "s1", 7)).toBe("refused");

  const missing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
  });
  missing.kernel.syncOwners([{ id: "demo" }]);
  missing.authorization.allow("demo", "blocks.delete");
  expect(missing.api.blocks.delete("demo", "s1", 7)).toBe("refused");
});

test("AI explain requests require policy, validate input and only return pending or refused", () => {
  const calls: {
    owner: string;
    sessionId: string;
    blockId: number;
    task: string;
    taskTruncated: boolean;
  }[] = [];
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestAiExplain: (request) => {
      calls.push(request);
      return request.blockId === 7 ? "pending" : "refused";
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
    { id: "other" },
  ]);

  expect(codeOf(() => host.api.ai.explain("demo", "s1", 7))).toBe(
    "ERR_KERNEL_DENIED",
  );
  const denied = host.authorization.audit("demo").at(-1)!;
  expect(denied.capability).toBe("ai.explain");
  expect(denied.resource).toBe("session:s1");
  expect(denied.decision).toBe("deny");
  expect(denied.session).toBe("s1");
  expect(denied.block).toBe("7");
  expect(calls).toEqual([]);

  // An ungranted owner probing with a malformed block id is still audited.
  expect(codeOf(() => host.api.ai.explain("demo", "s1", -1))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(host.authorization.audit("demo").at(-1)?.block).toBe("-1");

  host.authorization.allow("demo", "ai.explain", "session:s1");
  expect(codeOf(() => host.api.ai.explain("demo", "s2", 7))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => host.api.ai.explain("demo", "bad id", 7))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.ai.explain("demo", "s1", 1.5))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.ai.explain("demo", "s1", -1))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() => host.api.ai.explain("demo", "s1", Number.MAX_SAFE_INTEGER + 1)),
  ).toBe("ERR_KERNEL_INVALID");
  expect(calls).toEqual([]);

  const isolate = String.fromCharCode(0x2066);
  expect(
    host.api.ai.explain("demo", "s1", 7, ` task\u0007${isolate} label `),
  ).toBe("pending");
  expect(host.api.ai.explain("demo", "s1", 8)).toBe("refused");
  expect(calls).toEqual([
    {
      owner: "demo",
      sessionId: "s1",
      blockId: 7,
      task: "task label",
      taskTruncated: false,
    },
    {
      owner: "demo",
      sessionId: "s1",
      blockId: 8,
      task: "",
      taskTruncated: false,
    },
  ]);
  // A task longer than the 160-char bound is clipped and flagged for the host.
  expect(
    host.api.ai.explain("demo", "s1", 7, ` ${"t".repeat(180)} `),
  ).toBe("pending");
  expect(calls[2]!.task.length).toBe(NAMESPACE_LIMITS.detailChars);
  expect(calls[2]!.taskTruncated).toBe(true);

  host.authorization.allow("other", "ai.explain", "session:s1");
  expect(
    codeOf(() => host.apiFor("demo").ai.explain("other", "s1", 7)),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => host.api.ai.explain("ghost", "s1", 7))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  const throwing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestAiExplain: () => {
      throw new Error("boom");
    },
  });
  throwing.kernel.syncOwners([{ id: "demo" }]);
  throwing.authorization.allow("demo", "ai.explain");
  expect(throwing.api.ai.explain("demo", "s1", 7)).toBe("refused");

  const missing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
  });
  missing.kernel.syncOwners([{ id: "demo" }]);
  missing.authorization.allow("demo", "ai.explain");
  expect(missing.api.ai.explain("demo", "s1", 7)).toBe("refused");
});

test("transport rule requests require policy, validate input and only return pending or refused", () => {
  const calls: HostTransportRuleRequest[] = [];
  const provider: HostNamespaceProvider = {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestTransportRule: (request) => {
      calls.push(request);
      return request.draft.name === "web-local" ? "pending" : "refused";
    },
  };
  const host = new PluginHost(undefined, undefined, undefined, provider);
  host.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
    { id: "other" },
  ]);
  const draft: HostTransportRuleDraft = {
    name: "web-local",
    kind: "local",
    bindHost: "localhost",
    bindPort: "8080",
    targetHost: "web",
    targetPort: "80",
  };

  expect(codeOf(() => host.api.transports.requestRule("demo", "h1", draft))).toBe(
    "ERR_KERNEL_DENIED",
  );
  const denied = host.authorization.audit("demo").at(-1)!;
  expect(denied.capability).toBe("transports.write");
  expect(denied.resource).toBe("host:h1");
  expect(denied.decision).toBe("deny");
  expect(calls).toEqual([]);

  // Global library requests use the `scope:global` resource.
  expect(codeOf(() => host.api.transports.requestRule("demo", "", draft))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(host.authorization.audit("demo").at(-1)?.resource).toBe("scope:global");

  // An ungranted owner probing with a malformed draft is still audited.
  expect(
    codeOf(() =>
      host.api.transports.requestRule("demo", "h1", { ...draft, kind: "bogus" } as never),
    ),
  ).toBe("ERR_KERNEL_DENIED");
  expect(host.authorization.audit("demo").at(-1)?.resource).toBe("host:h1");

  host.authorization.allow("demo", "transports.write", "host:h1");
  host.authorization.allow("demo", "transports.write", "scope:global");
  expect(codeOf(() => host.api.transports.requestRule("demo", "h2", draft))).toBe(
    "ERR_KERNEL_DENIED",
  );
  expect(codeOf(() => host.api.transports.requestRule("demo", "bad id", draft))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(codeOf(() => host.api.transports.requestRule("demo", "../x", draft))).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    codeOf(() => host.api.transports.requestRule("demo", "h".repeat(65), draft)),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() => host.api.transports.requestRule("demo", 42 as never, draft)),
  ).toBe("ERR_KERNEL_INVALID");
  const badDrafts: unknown[] = [
    null,
    "draft",
    [],
    { ...draft, name: "" },
    { ...draft, name: "   " },
    { ...draft, name: "n".repeat(65) },
    { ...draft, name: "web\nlocal" },
    { ...draft, name: "web\u0007" },
    { ...draft, name: "web local" },
    { ...draft, name: 7 },
    { ...draft, kind: "socks" },
    { ...draft, bindHost: 7 },
    { ...draft, bindHost: "local host" },
    { ...draft, bindHost: "localhost‮" },
    { ...draft, bindHost: "h".repeat(254) },
    { ...draft, targetHost: "web\nlocal" },
    { ...draft, bindPort: "80a" },
    { ...draft, bindPort: "-1" },
    { ...draft, bindPort: "65536" },
    { ...draft, bindPort: 1.5 },
    { ...draft, bindPort: 70000 },
    { ...draft, bindPort: true },
    { ...draft, targetPort: "1.5" },
    { ...draft, targetPort: "99999" },
    { ...draft, targetPort: null },
  ];
  for (const bad of badDrafts) {
    expect(
      codeOf(() => host.api.transports.requestRule("demo", "h1", bad as never)),
    ).toBe("ERR_KERNEL_INVALID");
  }
  expect(calls).toEqual([]);

  const isolate = String.fromCharCode(0x2066);
  expect(
    host.api.transports.requestRule(
      "demo",
      "h1",
      { ...draft, name: " web-local ", bindPort: 8080, targetPort: "80" },
      ` task\u0007${isolate} label `,
    ),
  ).toBe("pending");
  expect(host.api.transports.requestRule("demo", "h1", { ...draft, name: "other" })).toBe(
    "refused",
  );
  // Global library requests use hostId "" and the scope:global policy.
  expect(host.api.transports.requestRule("demo", "", draft)).toBe("pending");
  expect(calls).toEqual([
    {
      owner: "demo",
      hostId: "h1",
      draft: {
        name: "web-local",
        kind: "local",
        bindHost: "localhost",
        bindPort: "8080",
        targetHost: "web",
        targetPort: "80",
      },
      task: "task label",
      taskTruncated: false,
    },
    {
      owner: "demo",
      hostId: "h1",
      draft: {
        name: "other",
        kind: "local",
        bindHost: "localhost",
        bindPort: "8080",
        targetHost: "web",
        targetPort: "80",
      },
      task: "",
      taskTruncated: false,
    },
    {
      owner: "demo",
      hostId: "",
      draft: {
        name: "web-local",
        kind: "local",
        bindHost: "localhost",
        bindPort: "8080",
        targetHost: "web",
        targetPort: "80",
      },
      task: "",
      taskTruncated: false,
    },
  ]);
  // A task longer than the 160-char bound is clipped and flagged for the host.
  expect(
    host.api.transports.requestRule("demo", "h1", draft, ` ${"t".repeat(180)} `),
  ).toBe("pending");
  expect(calls[3]!.task.length).toBe(NAMESPACE_LIMITS.detailChars);
  expect(calls[3]!.taskTruncated).toBe(true);

  host.authorization.allow("other", "transports.write", "host:h1");
  expect(
    codeOf(() => host.apiFor("demo").transports.requestRule("other", "h1", draft)),
  ).toBe("ERR_KERNEL_DENIED");
  expect(codeOf(() => host.api.transports.requestRule("ghost", "h1", draft))).toBe(
    "ERR_KERNEL_UNKNOWN_OWNER",
  );

  const throwing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestTransportRule: () => {
      throw new Error("boom");
    },
  });
  throwing.kernel.syncOwners([{ id: "demo" }]);
  throwing.authorization.allow("demo", "transports.write");
  expect(throwing.api.transports.requestRule("demo", "h1", draft)).toBe("refused");

  const missing = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
  });
  missing.kernel.syncOwners([{ id: "demo" }]);
  missing.authorization.allow("demo", "transports.write");
  expect(missing.api.transports.requestRule("demo", "h1", draft)).toBe("refused");
});

test("transport rule hosts reject non-canonical wildcard literals and audit fields stay bounded", () => {
  const calls: HostTransportRuleRequest[] = [];
  const host = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    requestTransportRule: (request) => {
      calls.push(request);
      return "pending";
    },
  });
  host.kernel.syncOwners([{ id: "demo" }]);
  host.authorization.allow("demo", "transports.write");
  const draft: HostTransportRuleDraft = {
    name: "web-local",
    kind: "local",
    bindHost: "localhost",
    bindPort: "8080",
    targetHost: "web",
    targetPort: "80",
  };
  // Non-canonical all-interface spellings that glibc would still bind every
  // interface are rejected at the kernel gate (canonical forms pass).
  for (const bindHost of [
    "*",
    "0",
    "0.0",
    "0x0",
    "00.0.0.0",
    "0:0:0:0:0:0:0:0",
    "0::0",
    "::0",
    "::ffff:0.0.0.0",
    "0.0.0.0%eth0",
  ]) {
    expect(
      codeOf(() =>
        host.api.transports.requestRule("demo", "h1", { ...draft, bindHost }),
      ),
    ).toBe("ERR_KERNEL_INVALID");
  }
  for (const targetHost of ["0", "0:0:0:0:0:0:0:0", "0x0"]) {
    expect(
      codeOf(() =>
        host.api.transports.requestRule("demo", "h1", { ...draft, targetHost }),
      ),
    ).toBe("ERR_KERNEL_INVALID");
  }
  for (const bindHost of ["0.0.0.0", "::", "[::]"]) {
    expect(
      host.api.transports.requestRule("demo", "h1", { ...draft, bindHost }),
    ).toBe("pending");
  }
  expect(calls.map((call) => call.draft.bindHost)).toEqual([
    "0.0.0.0",
    "::",
    "[::]",
  ]);
  calls.length = 0;

  // Kernel errors never echo untrusted raw input (kind/port values).
  let message = "";
  try {
    host.api.transports.requestRule("demo", "h1", {
      ...draft,
      kind: "evil\u0007kind".repeat(20),
    } as never);
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).toBe("invalid tunnel rule kind");
  try {
    host.api.transports.requestRule("demo", "h1", {
      ...draft,
      bindPort: "evil\u0007port".repeat(20),
    });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).toBe("invalid rule port");

  // Structured tunnel rule audit fields are whitelisted and cleaned on their
  // way back to extensions.
  const noisy = new PluginHost(undefined, undefined, undefined, {
    listSessions: () => [],
    readBlocks: () => undefined,
    readTrustAudit: () => [
      {
        id: "a1",
        at: 10,
        kind: "approval",
        blockId: null,
        decision: "allow",
        source: "plugin",
        command: "local 0.0.0.0:9002 → web:80",
        scope: "host",
        hostId: " h1\u0007 ",
        ruleName: " rule\u200b name ",
        ruleId: "r1",
      },
      {
        id: "a2",
        at: 11,
        kind: "deny",
        blockId: null,
        scope: "bogus" as never,
        hostId: 7 as never,
        ruleName: "n".repeat(100),
      },
    ],
  });
  noisy.kernel.syncOwners([{ id: "demo" }]);
  noisy.authorization.allow("demo", "audit.read");
  const events = noisy.api.audit.recent("demo");
  expect(events[0]).toEqual({
    id: "a1",
    at: 10,
    kind: "approval",
    blockId: null,
    decision: "allow",
    source: "plugin",
    command: "local 0.0.0.0:9002 → web:80",
    ruleId: "r1",
    scope: "host",
    hostId: "h1",
    ruleName: "rule name",
  });
  expect(events[1]).toEqual({
    id: "a2",
    at: 11,
    kind: "deny",
    blockId: null,
    ruleName: "n".repeat(64),
  });
});
