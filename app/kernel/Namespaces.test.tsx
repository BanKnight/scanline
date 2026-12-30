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
