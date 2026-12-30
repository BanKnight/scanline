import { expect, test } from "nsh/test";

import { TerminalWorkspace } from "./workspace";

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
