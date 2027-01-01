import { expect, test } from "nsh/test";

import { open } from "./testSupport";
import { TerminalWorkspace } from "./workspace";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };

function pluginWorkspace(): TerminalWorkspace {
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.plugins.authorization.allow("demo", "sessions.read");
  workspace.plugins.authorization.allow("demo", "sessions.write", "workspace");
  workspace.plugins.authorization.allow("demo", "sessions.write", "session:s1");
  workspace.plugins.authorization.allow("demo", "sessions.write", "session:s2");
  workspace.plugins.authorization.allow("demo", "terminals.exec", "session:s1");
  workspace.plugins.authorization.allow("demo", "trust.write", "scope:global");
  const session = workspace.sessionFor(workspace.focusedPanel());
  if (session === undefined) throw new Error("missing session");
  session.updateTitle("Build log");
  session.status.set("running");
  return workspace;
}

test("sessions.create opens a session and sessions.close needs explicit consent", () => {
  const workspace = pluginWorkspace();
  const api = workspace.plugins.api;

  expect(api.sessions.list("demo").map((entry) => entry.id)).toEqual(["s1"]);
  // A missing session is refused before any prompt opens.
  expect(api.sessions.close("demo", "s2")).toBe("refused");
  expect(workspace.sessionCloseRequest()).toBeNull();

  // Another host overlay blocks session creation.
  workspace.openKeybarEditor();
  expect(api.sessions.create("demo")).toBeNull();
  workspace.closeKeybarEditor();

  const created = api.sessions.create("demo");
  expect(created).toBe("s2");
  expect(api.sessions.list("demo").length).toBe(2);

  expect(api.sessions.close("demo", "s1", "from plugin")).toBe("pending");
  const request = workspace.sessionCloseRequest();
  expect(request?.sessionId).toBe("s1");
  expect(request?.sessionLabel).toBe("Build log");
  expect(request?.actor).toBe("plugin:demo");
  expect(request?.task).toBe("from plugin");
  expect(request?.error).toBeUndefined();
  expect(workspace.hasGlobalApproval()).toBe(true);

  // Busy while the close prompt is open: writes refuse, nothing closes.
  expect(api.sessions.create("demo")).toBeNull();
  expect(api.sessions.close("demo", "s2")).toBe("refused");
  expect(api.terminals.exec("demo", "s1", "echo second")).toBe("refused");
  expect(workspace.sessionCloseRequest()).not.toBeNull();
  expect(api.sessions.list("demo").length).toBe(2);

  expect(workspace.resolveSessionClose("deny")).toBe(true);
  expect(workspace.sessionCloseRequest()).toBeNull();
  expect(workspace.hasGlobalApproval()).toBe(false);
  const denied = workspace.auditEvents().at(-1)!;
  expect(denied.kind).toBe("deny");
  expect(denied.blockId).toBeNull();
  expect(denied.command).toBeUndefined();
  expect(denied.decision).toBe("deny");
  expect(denied.source).toBe("plugin");
  expect(denied.actor).toBe("plugin:demo");
  expect(denied.detail).toBe("from plugin");
  expect(api.sessions.list("demo").length).toBe(2);

  // Android back denies a pending close request and falls back to the label.
  expect(api.sessions.close("demo", "s1")).toBe("pending");
  expect(workspace.handleBack()).toBe(true);
  expect(workspace.sessionCloseRequest()).toBeNull();
  const backDenied = workspace.auditEvents().at(-1)!;
  expect(backDenied.kind).toBe("deny");
  expect(backDenied.decision).toBe("deny");
  expect(backDenied.source).toBe("plugin");
  expect(backDenied.actor).toBe("plugin:demo");
  expect(backDenied.detail).toBe("Build log");
  expect(api.sessions.list("demo").length).toBe(2);

  // Approval closes the session and audits an approval, never a rule-hit.
  const rulesBefore = workspace.trustRules().length;
  const auditBefore = workspace.auditEvents().length;
  expect(api.sessions.close("demo", "s1", "close it")).toBe("pending");
  expect(workspace.resolveSessionClose("allow")).toBe(true);
  expect(workspace.sessionCloseRequest()).toBeNull();
  expect(api.sessions.list("demo").map((entry) => entry.id)).toEqual(["s2"]);
  expect(workspace.trustRules().length).toBe(rulesBefore);
  expect(workspace.auditEvents().length).toBe(auditBefore + 1);
  const approved = workspace.auditEvents().at(-1)!;
  expect(approved.kind).toBe("approval");
  expect(approved.blockId).toBeNull();
  expect(approved.command).toBeUndefined();
  expect(approved.decision).toBe("allow");
  expect(approved.source).toBe("plugin");
  expect(approved.actor).toBe("plugin:demo");
  expect(approved.detail).toBe("close it");
  expect(workspace.auditEvents().some((event) => event.kind === "rule-hit")).toBe(
    false,
  );

  // A closed session cannot be closed again.
  expect(api.sessions.close("demo", "s1")).toBe("refused");
  expect(workspace.sessionCloseRequest()).toBeNull();

  // Dispose clears a pending request without closing or auditing.
  expect(api.sessions.close("demo", "s2")).toBe("pending");
  const beforeDispose = workspace.auditEvents().length;
  workspace.dispose();
  expect(workspace.sessionCloseRequest()).toBeNull();
  expect(workspace.auditEvents().length).toBe(beforeDispose);
});

test("closing a panel denies its pending session close request", () => {
  const workspace = pluginWorkspace();
  const api = workspace.plugins.api;
  const panel = workspace.focusedPanel();
  expect(api.sessions.close("demo", "s1", "closing")).toBe("pending");
  expect(workspace.sessionCloseRequest()).not.toBeNull();
  const before = workspace.auditEvents().length;
  workspace.handlePanelRemove(panel);
  expect(workspace.sessionCloseRequest()).toBeNull();
  expect(workspace.auditEvents().length).toBe(before + 1);
  const closed = workspace.auditEvents().at(-1)!;
  expect(closed.kind).toBe("deny");
  expect(closed.decision).toBe("deny");
  expect(closed.source).toBe("plugin");
  expect(closed.actor).toBe("plugin:demo");
  expect(closed.detail).toBe("closing");
  // Idempotent: a second removal report changes nothing.
  workspace.handlePanelRemove(panel);
  expect(workspace.auditEvents().length).toBe(before + 1);
  workspace.dispose();
});

test("session close overlay confirms, denies and closes only after approval", async () => {
  const app = await open("./PluginExecFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  await app.press("id:fixture-audit-refresh");
  expect(app.texts("id:fixture-session-count").join("")).toBe("sessions:1");

  await app.press("id:fixture-session-create");
  await app.waitUntil(
    () => app.texts("id:fixture-session-outcome").join("").startsWith("created:"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-session-count").join("")).toBe("sessions:2");

  await app.press("id:fixture-session-close");
  await app.waitUntil(() => app.shows("id:session-close-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:fixture-session-outcome").join("")).toBe("pending");
  expect(app.texts("id:session-close-source").join("")).toContain("plugin:demo");
  expect(app.texts("id:session-close-target").join("")).toContain(
    "Target session:",
  );
  expect(app.texts("id:session-close-task").join("")).toContain("from plugin");
  expect(app.shows("id:session-close-warning")).toBe(true);

  // While pending, further session writes are refused and nothing closes.
  await app.press("id:fixture-session-create");
  expect(app.texts("id:fixture-session-outcome").join("")).toBe("null");
  await app.press("id:fixture-session-close");
  expect(app.texts("id:fixture-session-outcome").join("")).toBe("refused");
  expect(app.shows("id:session-close-overlay")).toBe(true);
  expect(app.texts("id:fixture-session-count").join("")).toBe("sessions:2");

  // Deny records a deny audit and closes nothing.
  await app.press("id:session-close-deny");
  await app.waitUntil(() => !app.shows("id:session-close-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:fixture-session-count").join("")).toBe("sessions:2");
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("deny|plugin|plugin:demo|deny|-|-|-"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-rules").join("")).toBe("");
  expect(app.texts("id:fixture-audit").join("")).not.toContain("rule-hit|");

  // Esc denies too.
  await app.press("id:fixture-session-close");
  await app.waitUntil(() => app.shows("id:session-close-overlay"), {
    timeout: 5000,
  });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:session-close-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .split("deny|plugin|plugin:demo|deny|-|-|-").length >= 3,
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-session-count").join("")).toBe("sessions:2");

  // Approval closes the session and records an approval; no allowlist rule.
  await app.press("id:fixture-session-close");
  await app.waitUntil(() => app.shows("id:session-close-overlay"), {
    timeout: 5000,
  });
  await app.press("id:session-close-approve");
  await app.waitUntil(() => !app.shows("id:session-close-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("approval|plugin|plugin:demo|allow|-|-|-"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-session-count").join("")).toBe("sessions:1");
  expect(app.texts("id:fixture-rules").join("")).toBe("");
  expect(app.texts("id:fixture-audit").join("")).not.toContain("rule-hit|");

  // A closed session cannot be closed again.
  await app.press("id:fixture-session-close");
  expect(app.texts("id:fixture-session-outcome").join("")).toBe("refused");
  expect(app.shows("id:session-close-overlay")).toBe(false);
});

test("session close overlay is localized in Chinese and fits a compact window", async () => {
  const app = await open("./PluginExecFixture.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });
  await app.wait(300);

  await app.press("id:fixture-session-close");
  await app.waitUntil(() => app.shows("id:session-close-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:session-close-title").join("")).toContain("插件请求关闭");
  expect(app.texts("id:session-close-source").join("")).toContain("请求来源");
  expect(app.texts("id:session-close-target").join("")).toContain("目标会话");
  expect(app.texts("id:session-close-task").join("")).toContain("任务说明");
  expect(app.texts("id:session-close-warning").join("")).toContain("shell");

  await app.setViewport(560, 600);
  await app.waitUntil(
    () => (app.layout("id:session-close-card")?.width ?? 0) <= 560,
    { timeout: 5000 },
  );
  const card = app.layout("id:session-close-card")!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(560);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(600);
  await app.press("id:session-close-deny");
  await app.waitUntil(() => !app.shows("id:session-close-overlay"), {
    timeout: 5000,
  });
});
