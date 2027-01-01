import { expect, test } from "nsh/test";
import type { TerminalRef } from "nsh/base";

import { open } from "./testSupport";
import type { CommandBlock } from "./blocks";
import { TerminalWorkspace } from "./workspace";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);
const mark = (payload: string) => `\\033]${payload}\\007`;

function fakeBlock(command: string, output: string, code: number): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output.length > 0 ? `${output}\\r\\n` : ""}` +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

function runningBlock(command: string): string {
  return `printf '${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n${mark("133;C")}'`;
}

function fakeRef(): TerminalRef {
  return {
    node: {
      focus() {},
      blur() {},
      clearSelection() {},
      selectAll() {},
      measure: () => Promise.resolve(null),
      reveal() {},
      animateLayout() {},
    },
    write() {},
    reset() {},
    text: () => Promise.resolve(""),
    focus() {},
    clearInput() {},
  };
}

function pluginWorkspace(): TerminalWorkspace {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.plugins.authorization.allow("demo", "blocks.read", "session:s1");
  workspace.plugins.authorization.allow("demo", "blocks.delete", "session:s1");
  workspace.plugins.authorization.allow("demo", "blocks.delete", "session:s2");
  workspace.plugins.authorization.allow("demo", "terminals.read");
  workspace.plugins.authorization.allow("demo", "terminals.exec", "session:s1");
  const session = workspace.sessionFor(workspace.focusedPanel());
  if (session === undefined) throw new Error("missing session");
  session.updateTitle("Build log");
  session.attach("terminal", fakeRef());
  return workspace;
}

async function waitBlocks(
  session: { recentBlocks(limit?: number): CommandBlock[] },
  predicate: (blocks: CommandBlock[]) => boolean,
  timeout = 8000,
): Promise<CommandBlock[]> {
  const started = Date.now();
  for (;;) {
    const blocks = session.recentBlocks(10);
    if (predicate(blocks)) return blocks;
    if (Date.now() - started > timeout) {
      throw new Error(`blocks condition not reached: ${JSON.stringify(blocks)}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
}

async function seedDoneBlock(
  workspace: TerminalWorkspace,
  command: string,
): Promise<CommandBlock> {
  const session = workspace.sessionFor(workspace.focusedPanel())!;
  // Let bash finish starting (prepareShell + spawn) before typing.
  const started = Date.now();
  while (session.status() !== "running") {
    if (Date.now() - started > 5000) {
      throw new Error(`shell did not start: ${session.status()}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 150));
  const before = session.recentBlocks(10).length;
  session.send(`${fakeBlock(command, "OUT", 0)}${NL}`);
  const blocks = await waitBlocks(
    session,
    (list) =>
      list.length > before &&
      list[list.length - 1]!.state === "done" &&
      list[list.length - 1]!.command === command,
  );
  return blocks[blocks.length - 1]!;
}

test("block delete requests need explicit consent, audit decisions and never bypass the overlay", async () => {
  const workspace = pluginWorkspace();
  try {
    const api = workspace.plugins.api;
    const session = workspace.sessionFor(workspace.focusedPanel())!;
    const block = await seedDoneBlock(workspace, "echo FIRST");

    // Busy host overlay refuses before prompting.
    workspace.openKeybarEditor();
    expect(api.blocks.delete("demo", "s1", block.id, "cleanup")).toBe(
      "refused",
    );
    expect(workspace.blockDeleteRequest()).toBeNull();
    workspace.closeKeybarEditor();

    // A missing session is refused before prompting.
    expect(api.blocks.delete("demo", "s2", block.id)).toBe("refused");
    expect(workspace.blockDeleteRequest()).toBeNull();

    // A missing block id is refused before prompting.
    expect(api.blocks.delete("demo", "s1", block.id + 99)).toBe("refused");
    expect(workspace.blockDeleteRequest()).toBeNull();

    expect(
      api.blocks.delete(
        "demo",
        "s1",
        block.id,
        "remove test block\u0007",
      ),
    ).toBe("pending");
    const request = workspace.blockDeleteRequest();
    expect(request?.sessionId).toBe("s1");
    expect(request?.panelId).toBe("terminal");
    expect(request?.blockId).toBe(block.id);
    expect(request?.sessionLabel).toBe("Build log");
    expect(request?.command).toBe("echo FIRST");
    expect(request?.actor).toBe("plugin:demo");
    expect(request?.task).toBe("remove test block");
    expect(request?.error).toBeUndefined();
    expect(workspace.hasGlobalApproval()).toBe(true);
    expect(api.terminals.status("demo").approvalPending).toBe(true);

    // Busy while the delete prompt is open: further writes/exec refuse.
    expect(api.blocks.delete("demo", "s1", block.id)).toBe("refused");
    expect(api.terminals.exec("demo", "s1", "echo second")).toBe("refused");
    expect(workspace.blockDeleteRequest()).not.toBeNull();
    expect(session.blockById(block.id)).not.toBeNull();

    expect(workspace.resolveBlockDelete("deny")).toBe(true);
    expect(workspace.blockDeleteRequest()).toBeNull();
    expect(workspace.hasGlobalApproval()).toBe(false);
    expect(api.terminals.status("demo").approvalPending).toBe(false);
    const denied = workspace.auditEvents().at(-1)!;
    expect(denied.kind).toBe("deny");
    expect(denied.blockId).toBe(block.id);
    expect(denied.command).toBe("echo FIRST");
    expect(denied.decision).toBe("deny");
    expect(denied.source).toBe("plugin");
    expect(denied.actor).toBe("plugin:demo");
    expect(denied.detail).toBe("remove test block");
    expect(session.blockById(block.id)).not.toBeNull();

    // Android back denies a pending delete using the session label fallback.
    expect(api.blocks.delete("demo", "s1", block.id)).toBe("pending");
    expect(workspace.handleBack()).toBe(true);
    expect(workspace.blockDeleteRequest()).toBeNull();
    const backDenied = workspace.auditEvents().at(-1)!;
    expect(backDenied.kind).toBe("deny");
    expect(backDenied.command).toBe("echo FIRST");
    expect(backDenied.detail).toBe("Build log");
    expect(session.blockById(block.id)).not.toBeNull();

    // If the block leaves while the overlay is open, approval keeps the
    // prompt with an error and records no approval; deny still records.
    expect(api.blocks.delete("demo", "s1", block.id)).toBe("pending");
    expect(workspace.deleteBlock("terminal", block.id)).toBe(true);
    const beforeFail = workspace.auditEvents().length;
    expect(workspace.resolveBlockDelete("allow")).toBe(false);
    expect(workspace.blockDeleteRequest()?.error).toBe("unavailable");
    expect(workspace.auditEvents().length).toBe(beforeFail);
    expect(workspace.resolveBlockDelete("deny")).toBe(true);
    expect(workspace.blockDeleteRequest()).toBeNull();
    const lateDenied = workspace.auditEvents().at(-1)!;
    expect(lateDenied.kind).toBe("deny");
    expect(lateDenied.blockId).toBe(block.id);
    expect(lateDenied.command).toBe("echo FIRST");

    // An active (non-finished) block is refused.
    const next = await seedDoneBlock(workspace, "echo SECOND");
    session.send(`${runningBlock("sleep 30")}${NL}`);
    const active = await waitBlocks(
      session,
      (list) =>
        list[list.length - 1]!.command === "sleep 30" &&
        list[list.length - 1]!.state === "running",
    );
    expect(
      api.blocks.delete("demo", "s1", active[active.length - 1]!.id),
    ).toBe("refused");
    expect(workspace.blockDeleteRequest()).toBeNull();
    expect(session.blockById(next.id)).not.toBeNull();

    // Approval deletes the block and audits an approval, never a rule-hit.
    const rulesBefore = workspace.trustRules().length;
    const auditBefore = workspace.auditEvents().length;
    expect(api.blocks.delete("demo", "s1", next.id, "cleanup")).toBe(
      "pending",
    );
    expect(workspace.resolveBlockDelete("allow")).toBe(true);
    expect(workspace.blockDeleteRequest()).toBeNull();
    expect(session.blockById(next.id)).toBeNull();
    expect(api.blocks.recent("demo", "s1", 5).some((b) => b.id === next.id)).toBe(
      false,
    );
    expect(workspace.trustRules().length).toBe(rulesBefore);
    expect(workspace.auditEvents().length).toBe(auditBefore + 1);
    const approved = workspace.auditEvents().at(-1)!;
    expect(approved.kind).toBe("approval");
    expect(approved.blockId).toBe(next.id);
    expect(approved.command).toBe("echo SECOND");
    expect(approved.decision).toBe("allow");
    expect(approved.source).toBe("plugin");
    expect(approved.actor).toBe("plugin:demo");
    expect(approved.detail).toBe("cleanup");
    expect(
      workspace.auditEvents().some((event) => event.kind === "rule-hit"),
    ).toBe(false);

    // Dispose clears a pending request without deleting or auditing.
    const third = await seedDoneBlock(workspace, "echo THIRD");
    expect(api.blocks.delete("demo", "s1", third.id)).toBe("pending");
    const beforeDispose = workspace.auditEvents().length;
    workspace.dispose();
    expect(workspace.blockDeleteRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(beforeDispose);
  } finally {
    workspace.dispose();
  }
});

test("block delete request clips long commands and falls back to the block id", async () => {
  const workspace = pluginWorkspace();
  try {
    const api = workspace.plugins.api;
    const longCommand = `echo ${"a".repeat(600)}`;
    const longBlock = await seedDoneBlock(workspace, longCommand);
    expect(longBlock.command.length).toBeGreaterThan(512);
    expect(api.blocks.delete("demo", "s1", longBlock.id, "long")).toBe(
      "pending",
    );
    const longRequest = workspace.blockDeleteRequest();
    expect(longRequest?.command.length).toBe(512);
    expect(longRequest?.command.startsWith("echo aaaa")).toBe(true);
    expect(longRequest?.command.endsWith("…")).toBe(true);
    expect(workspace.resolveBlockDelete("deny")).toBe(true);
    const longDenied = workspace.auditEvents().at(-1)!;
    expect(longDenied.command).toBe(longRequest?.command);

    const empty = await seedDoneBlock(workspace, "");
    expect(empty.command).toBe("");
    expect(api.blocks.delete("demo", "s1", empty.id)).toBe("pending");
    expect(workspace.blockDeleteRequest()?.command).toBe(`#${empty.id}`);
    expect(workspace.resolveBlockDelete("deny")).toBe(true);
  } finally {
    workspace.dispose();
  }
});

test("closing a panel denies its pending block delete request", async () => {
  const workspace = pluginWorkspace();
  try {
    const api = workspace.plugins.api;
    const block = await seedDoneBlock(workspace, "echo CLOSING");
    expect(api.blocks.delete("demo", "s1", block.id, "closing")).toBe(
      "pending",
    );
    expect(workspace.blockDeleteRequest()).not.toBeNull();
    const before = workspace.auditEvents().length;
    workspace.handlePanelRemove("terminal");
    expect(workspace.blockDeleteRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(before + 1);
    const closed = workspace.auditEvents().at(-1)!;
    expect(closed.kind).toBe("deny");
    expect(closed.blockId).toBe(block.id);
    expect(closed.command).toBe("echo CLOSING");
    expect(closed.source).toBe("plugin");
    expect(closed.actor).toBe("plugin:demo");
    expect(closed.detail).toBe("closing");
    // Idempotent: a second removal report changes nothing.
    workspace.handlePanelRemove("terminal");
    expect(workspace.auditEvents().length).toBe(before + 1);
  } finally {
    workspace.dispose();
  }
});

test("block delete overlay confirms, denies and deletes only after approval", async () => {
  const app = await open("./PluginExecFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  // Produce one finished captured block through real shell output.
  await app.type("id:terminal", `${fakeBlock("echo PLUGIN_RUN", "PLUGIN_RUN", 0)}${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("PLUGIN_RUN")),
    { timeout: 5000 },
  );
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-block-count").join("") === "blocks:1",
    { timeout: 5000 },
  );

  await app.press("id:fixture-block-delete");
  await app.waitUntil(() => app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:fixture-block-delete-outcome").join("")).toBe("pending");
  expect(app.texts("id:block-delete-title").join("")).toContain("Delete block");
  expect(app.texts("id:block-delete-source").join("")).toContain("plugin:demo");
  expect(app.texts("id:block-delete-target").join("")).toContain("Target:");
  expect(app.texts("id:block-delete-target").join("")).toContain("block #1");
  expect(app.texts("id:block-delete-task").join("")).toContain("from plugin");
  expect(app.texts("id:block-delete-command-label").join("")).toBe("Command");
  expect(app.texts("id:block-delete-command").join("")).toBe("echo PLUGIN_RUN");
  expect(app.shows("id:block-delete-warning")).toBe(true);
  expect(app.texts("id:block-delete-warning").join("")).toContain("session history");
  expect(app.texts("id:block-delete-note").join("")).toContain("allowlist");
  expect(app.shows("id:block-delete-error")).toBe(false);

  // While pending, further requests are refused and the block stays.
  await app.press("id:fixture-plugin-exec");
  expect(app.texts("id:fixture-outcome").join("")).toBe("refused");
  await app.press("id:fixture-block-delete");
  expect(app.texts("id:fixture-block-delete-outcome").join("")).toBe(
    "refused",
  );
  expect(app.shows("id:block-delete-overlay")).toBe(true);

  // Deny records a deny audit and keeps the block.
  await app.press("id:block-delete-deny");
  await app.waitUntil(() => !app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("deny|plugin|plugin:demo|deny|echo PLUGIN_RUN|-|-"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:1");
  expect(app.texts("id:fixture-rules").join("")).toBe("");

  // Esc denies too.
  await app.press("id:fixture-block-delete");
  await app.waitUntil(() => app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .split("deny|plugin|plugin:demo|deny|echo PLUGIN_RUN|-|-").length >= 3,
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:1");

  // Android back denies too.
  await app.press("id:fixture-block-delete");
  await app.waitUntil(() => app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-back");
  await app.waitUntil(() => !app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .split("deny|plugin|plugin:demo|deny|echo PLUGIN_RUN|-|-").length >= 4,
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:1");

  // If the block disappears while the overlay is open, approval shows an
  // error and deletes/audits nothing; deny still records the deny.
  await app.press("id:fixture-block-delete");
  await app.waitUntil(() => app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-block-remove");
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-block-count").join("") === "blocks:0",
    { timeout: 5000 },
  );
  await app.press("id:block-delete-approve");
  await app.waitUntil(() => app.shows("id:block-delete-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-delete-error").join("")).toContain(
    "no longer available",
  );
  expect(app.accessibility("id:block-delete-approve")?.disabled).toBe(true);
  expect(app.shows("id:block-delete-overlay")).toBe(true);
  await app.press("id:block-delete-deny");
  await app.waitUntil(() => !app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .split("deny|plugin|plugin:demo|deny|echo PLUGIN_RUN|-|-").length >= 5,
    { timeout: 5000 },
  );

  // Approval deletes the block and records an approval; no allowlist rule.
  await app.type("id:terminal", `${fakeBlock("echo PLUGIN_OK", "PLUGIN_OK", 0)}${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("PLUGIN_OK")),
    { timeout: 5000 },
  );
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-block-count").join("") === "blocks:1",
    { timeout: 5000 },
  );
  await app.press("id:fixture-block-delete");
  await app.waitUntil(() => app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.press("id:block-delete-approve");
  await app.waitUntil(() => !app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("approval|plugin|plugin:demo|allow|echo PLUGIN_OK|-|-"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:0");
  expect(app.texts("id:fixture-rules").join("")).toBe("");
  expect(app.texts("id:fixture-audit").join("")).not.toContain("rule-hit|");
});

test("block delete overlay is localized in Chinese and fits a compact window", async () => {
  const app = await open("./PluginExecFixture.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });
  await app.wait(300);

  await app.type("id:terminal", `${fakeBlock("echo 中文块", "中文块", 0)}${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("中文块")),
    { timeout: 5000 },
  );
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-block-count").join("") === "blocks:1",
    { timeout: 5000 },
  );

  await app.press("id:fixture-block-delete");
  await app.waitUntil(() => app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-delete-title").join("")).toContain(
    "删除块 · 插件请求删除",
  );
  expect(app.texts("id:block-delete-source").join("")).toContain("请求来源");
  expect(app.texts("id:block-delete-target").join("")).toContain("目标：");
  expect(app.texts("id:block-delete-target").join("")).toContain("块 #1");
  expect(app.texts("id:block-delete-task").join("")).toContain("任务说明");
  expect(app.texts("id:block-delete-command-label").join("")).toBe("命令");
  expect(app.texts("id:block-delete-warning").join("")).toContain("无法查看");
  expect(app.texts("id:block-delete-note").join("")).toContain("白名单");
  expect(app.texts("id:block-delete-approve").join("")).toContain("删除块");

  // Remove the block while pending: approve shows the localized error and
  // disables itself.
  await app.press("id:fixture-block-remove");
  await app.press("id:block-delete-approve");
  await app.waitUntil(() => app.shows("id:block-delete-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-delete-error").join("")).toContain(
    "未删除任何内容",
  );
  expect(app.accessibility("id:block-delete-approve")?.disabled).toBe(true);

  await app.setViewport(560, 600);
  await app.waitUntil(
    () => (app.layout("id:block-delete-card")?.width ?? 0) <= 560,
    { timeout: 5000 },
  );
  const card = app.layout("id:block-delete-card")!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(560);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(600);
  await app.press("id:block-delete-deny");
  await app.waitUntil(() => !app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });

  // A near-limit command scrolls inside the command box instead of pushing
  // the action buttons out of a compact viewport.
  const longCommand = `echo ${"b".repeat(500)}`;
  await app.type("id:terminal", `${fakeBlock(longCommand, "LONG_OUT", 0)}${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("LONG_OUT")),
    { timeout: 5000 },
  );
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await app.press("id:fixture-audit-refresh");
    if (app.texts("id:fixture-block-count").join("") === "blocks:1") break;
    await app.wait(100);
  }
  expect(app.texts("id:fixture-block-count").join("")).toBe("blocks:1");
  await app.press("id:fixture-block-delete");
  await app.waitUntil(() => app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-delete-command").join("").length).toBe(505);
  const approve = app.layout("id:block-delete-approve")!;
  expect(approve.y).toBeGreaterThanOrEqual(0);
  expect(approve.y + approve.height).toBeLessThanOrEqual(600);
  const deny = app.layout("id:block-delete-deny")!;
  expect(deny.y + deny.height).toBeLessThanOrEqual(600);
  const scroll = app.layout("id:block-delete-command-scroll")!;
  expect(scroll.height).toBeLessThanOrEqual(140);
  await app.press("id:block-delete-deny");
  await app.waitUntil(() => !app.shows("id:block-delete-overlay"), {
    timeout: 5000,
  });
});
