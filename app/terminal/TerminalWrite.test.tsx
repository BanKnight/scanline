import { expect, test } from "nsh/test";

import { open } from "./testSupport";
import { terminalWritePreview } from "./safeText";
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
  workspace.plugins.authorization.allow("demo", "terminals.write", "session:s1");
  workspace.plugins.authorization.allow("demo", "terminals.write", "session:s2");
  workspace.plugins.authorization.allow("demo", "terminals.exec", "session:s1");
  workspace.plugins.authorization.allow("demo", "terminals.read");
  workspace.plugins.authorization.allow("demo", "trust.write", "scope:global");
  const session = workspace.sessionFor(workspace.focusedPanel());
  if (session === undefined) throw new Error("missing session");
  session.updateTitle("Build log");
  session.status.set("running");
  return workspace;
}

test("terminal write preview escapes controls and line breaks", () => {
  expect(terminalWritePreview("echo ok")).toBe("echo ok");
  expect(terminalWritePreview("a\r\nb\tc")).toBe("a\\r\\nb\\tc");
  expect(terminalWritePreview("abcdef", 3)).toBe("abc...");
  expect(terminalWritePreview("a\u0007b")).toBe("a\\u0007b");
  // Literal backslash escapes are distinguishable from real CR/LF/TAB, so the
  // preview is injective for the bytes actually written.
  const bs = String.fromCharCode(92);
  const nl = String.fromCharCode(10);
  expect(terminalWritePreview(`${bs}n`)).toBe(`${bs}${bs}n`);
  expect(terminalWritePreview(nl)).toBe(`${bs}n`);
  // The default preview covers the full 256-char write limit without hiding a
  // tail from the user or the audit log.
  const full = "x".repeat(256);
  expect(terminalWritePreview(full)).toBe(full);
  expect(terminalWritePreview(`${full}y`)).toBe(`${full}...`);
  expect(terminalWritePreview(`${bs.repeat(256)}`)).toBe(bs.repeat(512));
  // Edge spaces are escaped so audit trimming cannot alter or drop them;
  // interior spaces stay readable; the 256-char bound still fits 512 chars.
  expect(terminalWritePreview(" echo ")).toBe(`${bs}secho${bs}s`);
  expect(terminalWritePreview("   ")).toBe(`${bs}s${bs}s${bs}s`);
  expect(terminalWritePreview("echo a b")).toBe("echo a b");
  expect(terminalWritePreview(" ".repeat(256))).toBe(`${bs}s`.repeat(256));
  // Interlinear annotation controls and other Cf marks are escaped too.
  expect(
    terminalWritePreview(`a${String.fromCharCode(0xfff9)}b`),
  ).toBe(`a${bs}ufff9b`);
  expect(
    terminalWritePreview(`a${String.fromCharCode(0x600)}b`),
  ).toBe(`a${bs}u0600b`);
});

test("terminal writes need explicit consent, audit decisions and never bypass the overlay", () => {
  const workspace = pluginWorkspace();
  const api = workspace.plugins.api;
  const bs = String.fromCharCode(92);

  // Another host overlay blocks the request without opening the prompt.
  workspace.openKeybarEditor();
  expect(api.terminals.write("demo", "s1", "echo blocked")).toBe("refused");
  expect(workspace.terminalWriteRequest()).toBeNull();
  workspace.closeKeybarEditor();

  // A missing session is refused before prompting.
  expect(api.terminals.write("demo", "s2", "echo gone")).toBe("refused");
  expect(workspace.terminalWriteRequest()).toBeNull();

  expect(
    api.terminals.write("demo", "s1", "echo write\r", "run from plugin"),
  ).toBe("pending");
  const request = workspace.terminalWriteRequest();
  expect(request?.preview).toBe("echo write\\r");
  expect(request?.data).toBe("echo write\r");
  expect(request?.multiline).toBe(true);
  expect(request?.actor).toBe("plugin:demo");
  expect(request?.task).toBe("run from plugin");
  expect(request?.sessionLabel).toBe("Build log");
  expect(request?.error).toBeUndefined();
  expect(api.terminals.status("demo").approvalPending).toBe(true);

  // Busy while the write prompt is open: writes, exec and rule requests refuse.
  expect(api.terminals.write("demo", "s1", "echo second")).toBe("refused");
  expect(api.terminals.exec("demo", "s1", "echo second")).toBe("refused");
  expect(api.trust.requestRule("demo", "echo second")).toBe("refused");
  expect(workspace.terminalWriteRequest()).not.toBeNull();

  expect(workspace.resolveTerminalWrite("deny")).toBe(true);
  expect(workspace.terminalWriteRequest()).toBeNull();
  expect(api.terminals.status("demo").approvalPending).toBe(false);
  const denied = workspace.auditEvents().at(-1)!;
  expect(denied.kind).toBe("deny");
  expect(denied.blockId).toBeNull();
  expect(denied.command).toBe("echo write\\r");
  expect(denied.decision).toBe("deny");
  expect(denied.source).toBe("plugin");
  expect(denied.actor).toBe("plugin:demo");
  expect(denied.detail).toBe("run from plugin");

  // A long payload (within the 256-char write limit) is fully visible in the
  // preview and fully recorded on deny; nothing beyond the shown bytes can be
  // approved or hidden from the audit trail.
  const longText = `echo ${"a".repeat(140)}\rTAIL`;
  expect(api.terminals.write("demo", "s1", longText, "long payload")).toBe(
    "pending",
  );
  const longPreview = workspace.terminalWriteRequest()?.preview ?? "";
  expect(longPreview.length).toBe(longText.length + 1);
  expect(longPreview.endsWith("\\rTAIL")).toBe(true);
  expect(longPreview.includes("...")).toBe(false);
  expect(workspace.resolveTerminalWrite("deny")).toBe(true);
  expect(workspace.auditEvents().at(-1)?.command).toBe(longPreview);

  // Android back denies a pending write request.
  expect(api.terminals.write("demo", "s1", "echo plain")).toBe("pending");
  expect(workspace.terminalWriteRequest()?.multiline).toBe(false);
  expect(workspace.handleBack()).toBe(true);
  expect(workspace.terminalWriteRequest()).toBeNull();
  const backDenied = workspace.auditEvents().at(-1)!;
  expect(backDenied.kind).toBe("deny");
  expect(backDenied.command).toBe("echo plain");
  expect(backDenied.detail).toBe("Build log");

  // Approval sends the raw bytes and audits an approval, never an allowlist hit.
  const rulesBefore = workspace.trustRules().length;
  const auditBefore = workspace.auditEvents().length;
  expect(api.terminals.write("demo", "s1", "echo run\r", "run it")).toBe("pending");
  expect(workspace.resolveTerminalWrite("allow")).toBe(true);
  expect(workspace.terminalWriteRequest()).toBeNull();
  expect(workspace.trustRules().length).toBe(rulesBefore);
  expect(workspace.auditEvents().length).toBe(auditBefore + 1);
  const approved = workspace.auditEvents().at(-1)!;
  expect(approved.kind).toBe("approval");
  expect(approved.blockId).toBeNull();
  expect(approved.command).toBe("echo run\\r");
  expect(approved.decision).toBe("allow");
  expect(approved.source).toBe("plugin");
  expect(approved.actor).toBe("plugin:demo");
  expect(approved.detail).toBe("run it");

  // Edge and whitespace-only payloads survive audit trimming verbatim because
  // the preview escapes edge spaces.
  expect(api.terminals.write("demo", "s1", " echo ")).toBe("pending");
  expect(workspace.terminalWriteRequest()?.preview).toBe(`${bs}secho${bs}s`);
  expect(workspace.resolveTerminalWrite("deny")).toBe(true);
  expect(workspace.auditEvents().at(-1)?.command).toBe(`${bs}secho${bs}s`);
  expect(api.terminals.write("demo", "s1", " ")).toBe("pending");
  expect(workspace.terminalWriteRequest()?.preview).toBe(`${bs}s`);
  expect(workspace.resolveTerminalWrite("deny")).toBe(true);
  expect(workspace.auditEvents().at(-1)?.command).toBe(`${bs}s`);

  // A raw write without a newline leaves shell input pending: the tracked
  // prompt is no longer known empty, so later plugin/agent/allowlisted
  // requests must refuse instead of appending to unsubmitted bytes.
  expect(api.terminals.write("demo", "s1", "sudo ")).toBe("pending");
  expect(workspace.resolveTerminalWrite("allow")).toBe(true);
  const promptSession = workspace.sessionFor(workspace.focusedPanel())!;
  expect(promptSession.inputLine.isEmptyKnown()).toBe(false);
  expect(workspace.commandGate(workspace.focusedPanel())).not.toBe("ok");
  const beforeExec = workspace.auditEvents().length;
  expect(api.terminals.exec("demo", "s1", "echo AFTER")).toBe("refused");
  expect(workspace.approvalRequest()).toBeNull();
  expect(workspace.auditEvents().length).toBe(beforeExec);
  expect(
    workspace.injectCommand(workspace.focusedPanel(), "echo AFTER"),
  ).toBe(false);

  // If the target stopped meanwhile, approval keeps the prompt with an error
  // and records no approval; denying afterwards still records the deny.
  expect(api.terminals.write("demo", "s1", "echo late")).toBe("pending");
  const session = workspace.sessionFor(workspace.focusedPanel())!;
  session.status.set("exited");
  const beforeFail = workspace.auditEvents().length;
  expect(workspace.resolveTerminalWrite("allow")).toBe(false);
  expect(workspace.terminalWriteRequest()?.error).toBe("unavailable");
  expect(workspace.auditEvents().length).toBe(beforeFail);
  expect(workspace.resolveTerminalWrite("deny")).toBe(true);
  expect(workspace.terminalWriteRequest()).toBeNull();
  const lateDenied = workspace.auditEvents().at(-1)!;
  expect(lateDenied.kind).toBe("deny");
  expect(lateDenied.command).toBe("echo late");

  // A non-running session cannot open a write prompt.
  expect(api.terminals.write("demo", "s1", "echo stopped")).toBe("refused");
  expect(workspace.terminalWriteRequest()).toBeNull();

  // Dispose clears a pending request without writing or auditing.
  session.status.set("running");
  expect(api.terminals.write("demo", "s1", "echo dispose")).toBe("pending");
  const beforeDispose = workspace.auditEvents().length;
  workspace.dispose();
  expect(workspace.terminalWriteRequest()).toBeNull();
  expect(workspace.auditEvents().length).toBe(beforeDispose);
});

test("closing a panel denies its pending terminal write request", () => {
  const workspace = pluginWorkspace();
  const panel = workspace.focusedPanel();
  expect(workspace.sessionFor(panel)).toBeDefined();
  const api = workspace.plugins.api;
  expect(api.terminals.write("demo", "s1", "echo closing")).toBe("pending");
  expect(workspace.terminalWriteRequest()).not.toBeNull();
  const before = workspace.auditEvents().length;
  workspace.handlePanelRemove(panel);
  expect(workspace.terminalWriteRequest()).toBeNull();
  expect(workspace.auditEvents().length).toBe(before + 1);
  const closed = workspace.auditEvents().at(-1)!;
  expect(closed.kind).toBe("deny");
  expect(closed.command).toBe("echo closing");
  expect(closed.source).toBe("plugin");
  expect(closed.actor).toBe("plugin:demo");
  expect(closed.decision).toBe("deny");
  // Idempotent: a second removal report changes nothing.
  workspace.handlePanelRemove(panel);
  expect(workspace.auditEvents().length).toBe(before + 1);
  workspace.dispose();
});

test("terminal write overlay shows raw preview, warns on newlines and writes only after approval", async () => {
  const app = await open("./PluginExecFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  // Single-line write: preview, source, target, warning; no newline hazard.
  await app.press("id:fixture-plugin-write-text");
  await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:fixture-write-outcome").join("")).toBe("pending");
  expect(app.texts("id:terminal-write-source").join("")).toContain("plugin:demo");
  expect(app.texts("id:terminal-write-target").join("")).toContain("Target:");
  expect(app.texts("id:terminal-write-preview").join("")).toBe("echo PLUGIN_TEXT");
  expect(app.texts("id:terminal-write-preview-label").join("")).toContain("16");
  expect(app.shows("id:terminal-write-newline")).toBe(false);
  expect(app.shows("id:terminal-write-warning")).toBe(true);
  expect(app.shows("id:terminal-write-task")).toBe(false);

  // While pending, further exec/write requests are refused.
  await app.press("id:fixture-plugin-exec");
  expect(app.texts("id:fixture-outcome").join("")).toBe("refused");
  await app.press("id:fixture-plugin-write");
  expect(app.texts("id:fixture-write-outcome").join("")).toBe("refused");
  expect(app.shows("id:terminal-write-overlay")).toBe(true);

  // Deny records a deny audit and writes nothing.
  await app.press("id:terminal-write-deny");
  await app.waitUntil(() => !app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("deny|plugin|plugin:demo|deny|echo PLUGIN_TEXT|-|-"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-rules").join("")).toBe("");

  // Esc on a multiline write with CR denies it and writes nothing.
  await app.press("id:fixture-plugin-write");
  await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  expect(app.shows("id:terminal-write-newline")).toBe(true);
  expect(app.texts("id:terminal-write-preview").join("")).toBe("echo PLUGIN_WRITE\\r");
  expect(app.texts("id:terminal-write-task").join("")).toContain("run from plugin");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("deny|plugin|plugin:demo|deny|echo PLUGIN_WRITE\\r|-|-"),
    { timeout: 5000 },
  );

  // Multiline write: lines are escaped in the preview and back denies it.
  await app.press("id:fixture-plugin-write-lines");
  await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:terminal-write-preview").join("")).toBe(
    "first line\\nsecond line",
  );
  expect(app.shows("id:terminal-write-newline")).toBe(true);
  await app.press("id:fixture-back");
  await app.waitUntil(() => !app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("deny|plugin|plugin:demo|deny|first line\\nsecond line|-|-"),
    { timeout: 5000 },
  );
  expect(
    app.texts("id:terminal").join("").includes("second line"),
  ).toBe(false);

  // Long payloads show the whole escaped input (including the tail) and the
  // full preview is recorded in the audit; nothing is silently truncated.
  await app.press("id:fixture-plugin-write-long");
  await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  const longPreview = app.texts("id:terminal-write-preview").join("");
  expect(longPreview.endsWith("\\rTAIL")).toBe(true);
  expect(longPreview.length > 120).toBe(true);
  expect(longPreview.includes("...")).toBe(false);
  expect(app.texts("id:terminal-write-preview-label").join("")).toContain(
    "150",
  );
  expect(app.shows("id:terminal-write-newline")).toBe(true);
  await app.press("id:terminal-write-deny");
  await app.waitUntil(() => !app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-audit").join("").includes("\\rTAIL|-|-"),
    { timeout: 5000 },
  );

  // Approval sends the raw input to the running session and records an
  // approval with the escaped preview; no allowlist rule or rule-hit appears.
  await app.press("id:fixture-plugin-write");
  await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.press("id:terminal-write-approve");
  await app.waitUntil(() => !app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("PLUGIN_WRITE")),
    { timeout: 5000 },
  );
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("approval|plugin|plugin:demo|allow|echo PLUGIN_WRITE\\r|-|-"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-audit").join("")).not.toContain("rule-hit|");
  expect(app.texts("id:fixture-rules").join("")).toBe("");

  // Approving a write without a newline leaves shell input pending; a later
  // plugin exec must be refused instead of appending to unsubmitted bytes.
  await app.press("id:fixture-plugin-write-text");
  await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.press("id:terminal-write-approve");
  await app.waitUntil(() => !app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-plugin-exec");
  expect(app.texts("id:fixture-outcome").join("")).toBe("refused");
  expect(app.shows("id:approval-overlay")).toBe(false);

  // If the session stops while the prompt is open, approval keeps the prompt
  // with an error and writes/audits nothing.
  await app.press("id:fixture-plugin-write-text");
  await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-stop-session");
  await app.press("id:terminal-write-approve");
  await app.waitUntil(() => app.shows("id:terminal-write-error"), {
    timeout: 5000,
  });
  expect(app.shows("id:terminal-write-overlay")).toBe(true);
  expect(app.texts("id:terminal-write-error").join("")).toContain(
    "no longer running",
  );
  await app.press("id:terminal-write-deny");
  await app.waitUntil(() => !app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
});

test("terminal write overlay is localized in Chinese and fits a compact window", async () => {
  const app = await open("./PluginExecFixture.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });
  await app.wait(300);

  await app.press("id:fixture-plugin-write-long");
  await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:terminal-write-title").join("")).toContain("插件请求写入");
  expect(app.texts("id:terminal-write-source").join("")).toContain("请求来源");
  expect(app.texts("id:terminal-write-target").join("")).toContain("目标会话");
  expect(app.texts("id:terminal-write-task").join("")).toContain("任务说明");
  expect(app.texts("id:terminal-write-preview-label").join("")).toContain("150");
  expect(app.texts("id:terminal-write-newline").join("")).toContain("含换行符");
  expect(app.texts("id:terminal-write-warning").join("")).toContain("白名单");

  // Stop the session and try to approve: the error strip shows, the approve
  // button disables, and pressing it again changes nothing.
  await app.press("id:fixture-stop-session");
  await app.press("id:terminal-write-approve");
  await app.waitUntil(() => app.shows("id:terminal-write-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:terminal-write-error").join("")).toContain("未写入");
  expect(app.accessibility("id:terminal-write-approve")?.disabled).toBe(true);
  expect(app.accessibility("id:terminal-write-deny")?.disabled).toBe(false);

  await app.setViewport(560, 600);
  await app.waitUntil(
    () => (app.layout("id:terminal-write-card")?.width ?? 0) <= 560,
    { timeout: 5000 },
  );
  const card = app.layout("id:terminal-write-card")!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(560);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(600);
  await app.press("id:terminal-write-deny");
  await app.waitUntil(() => !app.shows("id:terminal-write-overlay"), {
    timeout: 5000,
  });
});
