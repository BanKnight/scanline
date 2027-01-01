import { expect, test } from "nsh/test";

import { KernelError } from "../kernel/registry";
import { DEFAULT_CONFIG } from "../settings/config";
import { TerminalWorkspace } from "./workspace";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

test("workspace exposes reactive plugin status slots and runs their commands", async () => {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
  try {
    workspace.plugins.kernel.syncOwners([
      { id: "core", trusted: true },
      { id: "demo" },
    ]);
    let runs = 0;
    const disposeCommand = workspace.plugins.kernel.registerCommand("demo", {
      id: "demo-run",
      run() {
        runs += 1;
      },
    });
    const disposeSlot = workspace.plugins.kernel.registerUi("demo", "status.left", {
      id: "demo-badge",
      data: { label: "Plugin ready", commandId: "demo-run", tone: "accent" },
    });
    expect(workspace.pluginStatusLeft()).toEqual([
      {
        slot: "status.left",
        id: "demo-badge",
        owner: "demo",
        order: 0,
        label: "Plugin ready",
        tone: "accent",
        commandId: "demo-run",
      },
    ]);
    expect(workspace.pluginStatusRight()).toEqual([]);
    const item = workspace.pluginStatusLeft()[0];
    expect(await workspace.runPluginStatusItem(item)).toBe(true);
    expect(runs).toBe(1);

    workspace.plugins.kernel.registerUi("demo", "status.right", {
      id: "demo-version",
      data: { label: "v2" },
    });
    expect(workspace.pluginStatusRight().map((entry) => entry.label)).toEqual(["v2"]);

    disposeSlot();
    expect(workspace.pluginStatusLeft()).toEqual([]);
    expect(workspace.pluginStatusRight().map((entry) => entry.label)).toEqual(["v2"]);
    expect(await workspace.runPluginStatusItem(item)).toBe(true);
    expect(runs).toBe(2);
    disposeCommand();
    expect(await workspace.runPluginStatusItem(item)).toBe(false);
  } finally {
    workspace.dispose();
  }
});

test("workspace emits observe-only session and block events with bounded payloads", () => {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
  const events: { event: string; payload: unknown }[] = [];
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  for (const event of ["session.connect", "session.disconnect", "terminal.block"]) {
    workspace.plugins.kernel.on("demo", event, (payload) => {
      events.push({ event, payload });
    });
  }
  try {
    workspace.plugins.kernel.registerUi("demo", "status.left", {
      id: "demo-badge",
      data: { label: "Demo" },
    });
    workspace.newTab();
    expect(events).toContainEqual({
      event: "session.connect",
      payload: { session: "s2" },
    });
    workspace.closePanel(workspace.focusedPanel());
    expect(events).toContainEqual({
      event: "session.disconnect",
      payload: { session: "s2" },
    });
  } finally {
    workspace.dispose();
  }
  expect(events).toContainEqual({
    event: "session.disconnect",
    payload: { session: "s1" },
  });
});

test("workspace wires authorized session and block namespaces to live sessions", () => {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
  try {
    workspace.plugins.kernel.syncOwners([
      { id: "core", trusted: true },
      { id: "demo" },
    ]);
    expect(codeOf(() => workspace.plugins.api.sessions.list("demo"))).toBe(
      "ERR_KERNEL_DENIED",
    );
    workspace.plugins.authorization.allow("demo", "sessions.read");
    const sessions = workspace.plugins.api.sessions.list("demo");
    expect(sessions.map((entry) => entry.id)).toEqual(["s1"]);
    expect(sessions[0]).toMatchObject({ cols: 80, rows: 24 });
    expect(typeof sessions[0].title).toBe("string");

    const tab = workspace.newTab();
    void tab;
    expect(
      workspace.plugins.api.sessions.list("demo").map((entry) => entry.id),
    ).toEqual(["s1", "s2"]);

    expect(codeOf(() => workspace.plugins.api.blocks.recent("demo", "s1"))).toBe(
      "ERR_KERNEL_DENIED",
    );
    workspace.plugins.authorization.allow("demo", "blocks.read", "session:s1");
    expect(workspace.plugins.api.blocks.recent("demo", "s1", 5)).toEqual([]);
    expect(codeOf(() => workspace.plugins.api.blocks.recent("demo", "s2"))).toBe(
      "ERR_KERNEL_DENIED",
    );
    const audit = workspace.plugins.authorization.audit("demo");
    expect(
      audit.some(
        (event) =>
          event.capability === "blocks.read" &&
          event.resource === "session:s1" &&
          event.decision === "allow",
      ),
    ).toBe(true);
    expect(
      audit.some(
        (event) =>
          event.capability === "blocks.read" &&
          event.resource === "session:s2" &&
          event.decision === "deny",
      ),
    ).toBe(true);
  } finally {
    workspace.dispose();
  }
});

test("workspace wires trust rules and audit namespaces to live trust state", () => {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
  try {
    workspace.plugins.kernel.syncOwners([
      { id: "core", trusted: true },
      { id: "demo" },
    ]);
    expect(codeOf(() => workspace.plugins.api.trust.rules("demo"))).toBe(
      "ERR_KERNEL_DENIED",
    );
    expect(codeOf(() => workspace.plugins.api.audit.recent("demo"))).toBe(
      "ERR_KERNEL_DENIED",
    );
    workspace.plugins.authorization.allow("demo", "trust.rules");
    workspace.plugins.authorization.allow("demo", "audit.read");
    expect(workspace.plugins.api.trust.rules("demo")).toEqual([]);
    expect(workspace.plugins.api.audit.recent("demo")).toEqual([]);

    const globalRule = workspace.addTrustRule("echo hi", "global", "approval");
    expect(globalRule.ok).toBe(true);
    expect(workspace.addTrustRule("ls", "terminal").ok).toBe(true);
    const rules = workspace.plugins.api.trust.rules("demo");
    expect(rules.map((rule) => rule.pattern)).toEqual(["echo hi", "ls"]);
    expect(rules[0]).toMatchObject({
      pattern: "echo hi",
      scope: "global",
      origin: "approval",
    });
    expect(typeof rules[1]?.workspaceId).toBe("string");
    expect(workspace.plugins.api.audit.recent("demo")).toEqual([]);

    const audit = workspace.plugins.authorization.audit("demo");
    expect(
      audit.some(
        (event) =>
          event.capability === "trust.rules" &&
          event.decision === "deny",
      ),
    ).toBe(true);
    expect(
      audit.some(
        (event) =>
          event.capability === "audit.read" &&
          event.decision === "allow",
      ),
    ).toBe(true);
  } finally {
    workspace.dispose();
  }
});
test("workspace wires terminal, transport, ai and plugin status namespaces", () => {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
  try {
    workspace.plugins.kernel.syncOwners([
      { id: "core", trusted: true },
      { id: "demo" },
    ]);
    for (const call of [
      () => workspace.plugins.api.terminals.status("demo"),
      () => workspace.plugins.api.transports.status("demo"),
      () => workspace.plugins.api.ai.status("demo"),
      () => workspace.plugins.api.plugins.list("demo"),
    ]) {
      expect(codeOf(call)).toBe("ERR_KERNEL_DENIED");
    }
    workspace.plugins.authorization.allow("demo", "terminals.read");
    workspace.plugins.authorization.allow("demo", "transports.read");
    workspace.plugins.authorization.allow("demo", "ai.read");
    workspace.plugins.authorization.allow("demo", "plugins.read");

    expect(workspace.plugins.api.terminals.status("demo")).toEqual({
      focusedSession: "s1",
      approvalPending: false,
    });
    const transport = workspace.plugins.api.transports.status("demo");
    expect(transport.kind).toBe(transport.platform === "web" ? "web" : "pty");
    expect(transport.remote).toBe(false);

    workspace.configure({
      ...DEFAULT_CONFIG,
      ai: {
        provider: "openai",
        endpoint: "https://api.openai.com/v1",
        model: "gpt-test",
        apiKeyEnv: "OPENAI_API_KEY",
        ghostCompletion: false,
        explain: true,
        timeoutMs: 15_000,
      },
    });
    const ai = workspace.plugins.api.ai.status("demo");
    expect(ai).toEqual({
      provider: "openai",
      model: "gpt-test",
      ghostCompletion: false,
      explain: true,
      timeoutMs: 15_000,
    });
    expect("endpoint" in ai).toBe(false);
    expect("apiKeyEnv" in ai).toBe(false);

    workspace.plugins.kernel.registerCommand("demo", {
      id: "demo-cmd",
      run() {},
    });
    workspace.plugins.kernel.registerUi("demo", "status.left", {
      id: "demo-ui",
      data: { label: "Demo" },
    });
    workspace.plugins.kernel.report("demo", "warn", "demo note");
    const plugins = workspace.plugins.api.plugins.list("demo");
    expect(plugins).toContainEqual({
      id: "core",
      trusted: true,
      commands: 7,
      ui: 0,
      diagnostics: 0,
    });
    expect(plugins).toContainEqual({
      id: "demo",
      trusted: false,
      commands: 1,
      ui: 1,
      diagnostics: 1,
    });

    const audit = workspace.plugins.authorization.audit("demo");
    for (const capability of [
      "terminals.read",
      "transports.read",
      "ai.read",
      "plugins.read",
    ]) {
      expect(
        audit.some(
          (event) =>
            event.capability === capability &&
            event.decision === "allow",
        ),
      ).toBe(true);
    }
  } finally {
    workspace.dispose();
  }
});

