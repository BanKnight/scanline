import { expect, test } from "nsh/test";

import { open } from "./testSupport";
import { MAX_RULES, serializeRules, type TrustRule } from "./trust";
import { TerminalWorkspace, type TrustPersistence } from "./workspace";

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
  workspace.plugins.authorization.allow("demo", "trust.rules");
  workspace.plugins.authorization.allow("demo", "terminals.read");
  workspace.plugins.authorization.allow("demo", "trust.write", "scope:global");
  workspace.plugins.authorization.allow("demo", "trust.write", "scope:terminal");
  return workspace;
}

async function waitFor(check: () => boolean, timeout = 2000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test("rule requests write only after consent, record audit and block concurrent prompts", () => {
  const workspace = pluginWorkspace();
  const api = workspace.plugins.api;

  expect(api.trust.requestRule("demo", "echo a")).toBe("pending");
  expect(api.terminals.status("demo").approvalPending).toBe(true);
  // Busy while the confirmation overlay is open.
  expect(api.trust.requestRule("demo", "echo b")).toBe("refused");
  expect(
    workspace.requestApproval(workspace.focusedPanel(), {
      command: "echo x",
      source: "plugin",
    }),
  ).toBe("refused");
  expect(workspace.trustRules().length).toBe(0);

  expect(workspace.resolveRuleApproval("allow")).toBe(true);
  expect(workspace.ruleApprovalRequest()).toBeNull();
  expect(api.terminals.status("demo").approvalPending).toBe(false);
  const rules = api.trust.rules("demo");
  expect(rules.length).toBe(1);
  expect(rules[0]!.pattern).toBe("echo a");
  expect(rules[0]!.scope).toBe("global");
  expect(rules[0]!.origin).toBe("approval");
  const approved = workspace.auditEvents().at(-1)!;
  expect(approved.kind).toBe("approval");
  expect(approved.blockId).toBeNull();
  expect(approved.decision).toBe("allowlist");
  expect(approved.source).toBe("plugin");
  expect(approved.actor).toBe("plugin:demo");
  expect(approved.command).toBeUndefined();
  expect(approved.ruleId).toBe(rules[0]!.id);
  expect(approved.rulePattern).toBe("echo a");

  // Duplicate, invalid regex and wide requests follow the same gate.
  expect(api.trust.requestRule("demo", "echo a")).toBe("refused");
  expect(api.trust.requestRule("demo", "(")).toBe("refused");
  expect(api.trust.requestRule("demo", "^.*$")).toBe("pending");
  expect(workspace.ruleApprovalRequest()?.wide).toBe(true);
  workspace.dismissRuleApproval();
  expect(api.trust.rules("demo").length).toBe(1);
  const denied = workspace.auditEvents().at(-1)!;
  expect(denied.kind).toBe("deny");
  expect(denied.decision).toBe("deny");
  expect(denied.source).toBe("plugin");
  expect(denied.actor).toBe("plugin:demo");
  expect(denied.rulePattern).toBe("^.*$");

  // A terminal-scoped request keeps its scope when approved.
  expect(api.trust.requestRule("demo", "echo term", "terminal")).toBe("pending");
  expect(workspace.ruleApprovalRequest()?.scope).toBe("terminal");
  expect(workspace.resolveRuleApproval("allow")).toBe(true);
  const scoped = workspace.trustRules().find((rule) => rule.pattern === "echo term");
  expect(scoped?.scope).toBe("terminal");
  expect(scoped?.origin).toBe("approval");
  expect(typeof scoped?.workspaceId).toBe("string");

  // Approving when the rule appeared meanwhile keeps the prompt open with an
  // error and records no approval; denying afterwards records the deny.
  expect(api.trust.requestRule("demo", "echo race")).toBe("pending");
  expect(workspace.addTrustRule("echo race", "global", "manual").ok).toBe(true);
  const beforeFail = workspace.auditEvents().length;
  expect(workspace.resolveRuleApproval("allow")).toBe(false);
  expect(workspace.ruleApprovalRequest()?.error).toBe("duplicate");
  expect(workspace.auditEvents().length).toBe(beforeFail);
  expect(workspace.resolveRuleApproval("deny")).toBe(true);

  // Android back denies a pending rule request.
  expect(api.trust.requestRule("demo", "echo back")).toBe("pending");
  expect(workspace.handleBack()).toBe(true);
  expect(workspace.ruleApprovalRequest()).toBeNull();
  const backDenied = workspace.auditEvents().at(-1)!;
  expect(backDenied.kind).toBe("deny");
  expect(backDenied.rulePattern).toBe("echo back");

  // Lookalike blank spaces are rejected before any overlay opens.
  expect(() => api.trust.requestRule("demo", "echo\u00a0hi")).toThrow();
  expect(() => api.trust.requestRule("demo", "echo\u3000hi")).toThrow();
  expect(workspace.addTrustRule("echo\u00a0hi", "global").ok).toBe(false);
  expect(workspace.ruleApprovalRequest()).toBeNull();

  // Dispose clears a pending request without writing or auditing.
  expect(api.trust.requestRule("demo", "echo late")).toBe("pending");
  const before = workspace.auditEvents().length;
  workspace.dispose();
  expect(workspace.ruleApprovalRequest()).toBeNull();
  expect(workspace.auditEvents().length).toBe(before);
});

test("approved rules persist globally, terminal rules stay in memory and pending does not survive reload", async () => {
  const files = new Map<string, string>();
  const persistence: TrustPersistence = {
    read: (name) => files.get(name) ?? null,
    write: (name, content) => {
      files.set(name, content);
      return name;
    },
  };
  const workspace = new TerminalWorkspace({
    trustPersistence: persistence,
    historyPersistence: null,
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.plugins.authorization.allow("demo", "trust.write", "scope:global");
  workspace.plugins.authorization.allow("demo", "trust.write", "scope:terminal");
  const api = workspace.plugins.api;

  expect(api.trust.requestRule("demo", "echo persisted")).toBe("pending");
  expect(workspace.resolveRuleApproval("allow")).toBe(true);
  expect(api.trust.requestRule("demo", "echo memory", "terminal")).toBe("pending");
  expect(workspace.resolveRuleApproval("allow")).toBe(true);
  expect(api.trust.requestRule("demo", "echo pending")).toBe("pending");
  workspace.dispose();

  const rulesFile = files.get("rules.json") ?? "";
  const parsed = JSON.parse(rulesFile) as {
    rules: { pattern: string; scope: string; origin: string }[];
  };
  expect(parsed.rules.length).toBe(1);
  expect(parsed.rules[0]!.pattern).toBe("echo persisted");
  expect(parsed.rules[0]!.origin).toBe("approval");
  expect(rulesFile).not.toContain("echo memory");
  expect(rulesFile).not.toContain("echo pending");
  const auditFile = files.get("audit.json") ?? "";
  expect(auditFile).toContain("echo persisted");
  expect(auditFile).toContain("echo memory");

  const reloaded = new TerminalWorkspace({
    trustPersistence: persistence,
    historyPersistence: null,
  });
  await waitFor(() => reloaded.trustRules().length === 1);
  expect(reloaded.ruleApprovalRequest()).toBeNull();
  expect(reloaded.trustRules()[0]!.origin).toBe("approval");
  reloaded.dispose();
});

test("rule request is refused while another host overlay is open", () => {
  const workspace = pluginWorkspace();
  const api = workspace.plugins.api;
  workspace.openKeybarEditor();
  expect(api.trust.requestRule("demo", "echo blocked")).toBe("refused");
  expect(workspace.ruleApprovalRequest()).toBeNull();
  workspace.closeKeybarEditor();
  workspace.dispose();
});

test("rule request is refused at the allowlist limit", () => {
  const workspace = pluginWorkspace();
  for (let index = 0; index < MAX_RULES; index += 1) {
    expect(workspace.addTrustRule(`^cmd${index}$`, "global").ok).toBe(true);
  }
  expect(
    workspace.plugins.api.trust.requestRule("demo", "echo over-limit"),
  ).toBe("refused");
  expect(workspace.ruleApprovalRequest()).toBeNull();
  workspace.dispose();
});

test("plugin trust rule request shows confirmation, denies on escape and writes only on approval", async () => {
  const app = await open("./PluginExecFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  // Pending overlay shows the plugin owner, pattern and scope.
  await app.press("id:fixture-plugin-request-rule");
  await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:fixture-rule-outcome").join("")).toBe("pending");
  expect(app.texts("id:rule-approval-pattern").join("")).toBe("echo PLUGIN_RUN");
  expect(app.texts("id:rule-approval-source").join("")).toContain("plugin:demo");
  expect(app.texts("id:rule-approval-scope").join("")).toContain("Global");
  expect(app.shows("id:rule-approval-wide")).toBe(false);

  // While pending, further rule and exec requests are refused.
  await app.press("id:fixture-plugin-request-wide");
  expect(app.texts("id:fixture-rule-outcome").join("")).toBe("refused");
  await app.press("id:fixture-plugin-exec");
  expect(app.texts("id:fixture-outcome").join("")).toBe("refused");
  expect(app.shows("id:rule-approval-overlay")).toBe(true);

  // Esc denies: a deny audit entry, no rule written.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-audit")
        .join("")
        .includes("deny|plugin|plugin:demo|deny|-|-|echo PLUGIN_RUN"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-rules").join("")).toBe("");

  // Explicit deny writes no rule either.
  await app.press("id:fixture-plugin-request-rule");
  await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.press("id:rule-approval-deny");
  await app.waitUntil(() => !app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  expect(app.texts("id:fixture-rules").join("")).toBe("");

  // Approval writes the rule with origin `approval` and an audit entry.
  await app.press("id:fixture-plugin-request-rule");
  await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.press("id:rule-approval-approve");
  await app.waitUntil(() => !app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:trust-toast"), { timeout: 5000 });
  expect(app.texts("id:trust-toast-text").join("")).toBe("Added to allowlist");
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-rules")
        .join("")
        .includes("echo PLUGIN_RUN|global|approval"),
    { timeout: 5000 },
  );
  const approvalLines = app
    .texts("id:fixture-audit")
    .join("")
    .split("\n")
    .filter((line) => line.startsWith("approval|plugin|plugin:demo|allowlist|-|"));
  expect(
    approvalLines.some(
      (line) => line.endsWith("|echo PLUGIN_RUN") && !line.includes("|-|echo PLUGIN_RUN"),
    ),
  ).toBe(true);

  // The same rule cannot be requested again.
  await app.press("id:fixture-plugin-request-rule");
  await app.waitUntil(
    () => app.texts("id:fixture-rule-outcome").join("") === "refused",
    { timeout: 5000 },
  );
  expect(app.shows("id:rule-approval-overlay")).toBe(false);

  // Wide patterns open with a prominent warning.
  await app.press("id:fixture-plugin-request-wide");
  await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  expect(app.shows("id:rule-approval-wide")).toBe(true);
  expect(app.texts("id:rule-approval-wide").join("")).toContain("Wide match");
  await app.press("id:rule-approval-deny");
  await app.waitUntil(() => !app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });

  // Terminal scope is shown and persisted only in memory for this workspace.
  await app.press("id:fixture-plugin-request-terminal");
  await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:rule-approval-scope").join("")).toContain(
    "Terminal session",
  );
  await app.press("id:rule-approval-approve");
  await app.waitUntil(() => !app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-rules")
        .join("")
        .includes("echo TERM|terminal|approval"),
    { timeout: 5000 },
  );
});

test("rule removal requests revoke only after consent, record audit and refuse failures", () => {
  const workspace = pluginWorkspace();
  const api = workspace.plugins.api;
  const global = workspace.addTrustRule("echo one", "global", "manual");
  const terminal = workspace.addTrustRule("echo term", "terminal", "manual");
  expect(global.ok).toBe(true);
  expect(terminal.ok).toBe(true);
  if (!global.ok || !terminal.ok) return;
  const globalRuleId = global.rule.id;
  const terminalRuleId = terminal.rule.id;

  // Authorized removal only opens the confirmation overlay.
  expect(api.trust.requestRuleRemoval("demo", terminalRuleId)).toBe("pending");
  expect(workspace.ruleApprovalRequest()?.action).toBe("remove");
  expect(workspace.ruleApprovalRequest()?.ruleId).toBe(terminalRuleId);
  expect(workspace.ruleApprovalRequest()?.pattern).toBe("echo term");
  expect(workspace.ruleApprovalRequest()?.scope).toBe("terminal");
  expect(workspace.ruleApprovalRequest()?.wide).toBe(false);
  expect(api.terminals.status("demo").approvalPending).toBe(true);
  // Busy while the confirmation overlay is open.
  expect(api.trust.requestRuleRemoval("demo", globalRuleId)).toBe("refused");
  expect(workspace.trustRules().length).toBe(2);

  // Denying keeps the rule and records a deny audit entry.
  expect(workspace.resolveRuleApproval("deny")).toBe(true);
  expect(workspace.ruleApprovalRequest()).toBeNull();
  expect(workspace.trustRules().some((rule) => rule.id === terminalRuleId)).toBe(
    true,
  );
  const denied = workspace.auditEvents().at(-1)!;
  expect(denied.kind).toBe("deny");
  expect(denied.decision).toBe("deny");
  expect(denied.source).toBe("plugin");
  expect(denied.actor).toBe("plugin:demo");
  expect(denied.ruleId).toBe(terminalRuleId);
  expect(denied.rulePattern).toBe("echo term");
  expect(denied.detail).toBe("terminal");

  // Approving removes the rule and records the removal in the audit log.
  expect(api.trust.requestRuleRemoval("demo", terminalRuleId)).toBe("pending");
  expect(workspace.resolveRuleApproval("allow")).toBe(true);
  expect(workspace.ruleApprovalRequest()).toBeNull();
  expect(workspace.trustRules().some((rule) => rule.id === terminalRuleId)).toBe(
    false,
  );
  expect(workspace.trustRules().some((rule) => rule.id === globalRuleId)).toBe(
    true,
  );
  expect(workspace.trustToast()?.kind).toBe("removed");
  const approved = workspace.auditEvents().at(-1)!;
  expect(approved.kind).toBe("approval");
  expect(approved.blockId).toBeNull();
  expect(approved.decision).toBe("remove");
  expect(approved.source).toBe("plugin");
  expect(approved.actor).toBe("plugin:demo");
  expect(approved.ruleId).toBe(terminalRuleId);
  expect(approved.rulePattern).toBe("echo term");
  expect(approved.detail).toBe("terminal");

  // Unknown rules are refused without opening the overlay.
  expect(api.trust.requestRuleRemoval("demo", "r999")).toBe("refused");
  expect(workspace.ruleApprovalRequest()).toBeNull();

  // If the rule disappears meanwhile, approval keeps the prompt open with an
  // error and records no approval; denying afterwards records the deny.
  expect(api.trust.requestRuleRemoval("demo", globalRuleId)).toBe("pending");
  expect(workspace.removeTrustRule(globalRuleId)).toBe(true);
  const beforeFail = workspace.auditEvents().length;
  expect(workspace.resolveRuleApproval("allow")).toBe(false);
  expect(workspace.ruleApprovalRequest()?.error).toBe("missing");
  expect(workspace.auditEvents().length).toBe(beforeFail);
  expect(workspace.resolveRuleApproval("deny")).toBe(true);
  expect(workspace.ruleApprovalRequest()).toBeNull();

  // Android back denies a pending removal request.
  const backRule = workspace.addTrustRule("echo back", "global", "manual");
  expect(backRule.ok).toBe(true);
  if (backRule.ok) {
    expect(api.trust.requestRuleRemoval("demo", backRule.rule.id)).toBe(
      "pending",
    );
    expect(workspace.handleBack()).toBe(true);
    expect(workspace.ruleApprovalRequest()).toBeNull();
    expect(
      workspace.trustRules().some((rule) => rule.id === backRule.rule.id),
    ).toBe(true);
    expect(workspace.auditEvents().at(-1)?.kind).toBe("deny");
  }

  // Dispose clears a pending request without removing or auditing.
  const late = workspace.addTrustRule("echo late", "global", "manual");
  expect(api.trust.requestRuleRemoval("demo", late.ok ? late.rule.id : "r1")).toBe(
    "pending",
  );
  const before = workspace.auditEvents().length;
  workspace.dispose();
  expect(workspace.ruleApprovalRequest()).toBeNull();
  expect(workspace.auditEvents().length).toBe(before);
});

test("rule removal re-confirms after a synced rules change and never removes an unreviewed rule", () => {
  const files = new Map<string, string>();
  const listeners: Array<(name: string, content: string | null) => void> = [];
  const persistence: TrustPersistence = {
    read: (name) => files.get(name) ?? null,
    write: (name, content) => {
      files.set(name, content);
      return name;
    },
    subscribe: (listener) => {
      listeners.push(listener);
      return () => {};
    },
  };
  const workspace = new TerminalWorkspace({
    trustPersistence: persistence,
    historyPersistence: null,
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.plugins.authorization.allow("demo", "trust.write", "scope:global");
  const added = workspace.addTrustRule("echo one", "global", "manual");
  expect(added.ok).toBe(true);
  if (!added.ok) return;
  const ruleId = added.rule.id;

  // Another tab replaces the same rule id with a different pattern while the
  // confirmation overlay is open.
  expect(workspace.plugins.api.trust.requestRuleRemoval("demo", ruleId)).toBe(
    "pending",
  );
  const replacement: TrustRule = {
    ...added.rule,
    pattern: "echo two",
    hits: 3,
  };
  for (const listener of listeners) {
    listener("rules.json", serializeRules([replacement]));
  }
  expect(workspace.ruleApprovalRequest()?.pattern).toBe("echo two");
  expect(workspace.ruleApprovalRequest()?.error).toBe("changed");
  expect(workspace.trustRules().some((rule) => rule.id === ruleId)).toBe(true);

  // Approving now removes and audits the rule the user is actually shown.
  expect(workspace.resolveRuleApproval("allow")).toBe(true);
  expect(workspace.ruleApprovalRequest()).toBeNull();
  expect(workspace.trustRules().length).toBe(0);
  const audit = workspace.auditEvents().at(-1)!;
  expect(audit.decision).toBe("remove");
  expect(audit.ruleId).toBe(ruleId);
  expect(audit.rulePattern).toBe("echo two");

  // If a sync drops the pending rule, approval refuses with `missing`.
  const second = workspace.addTrustRule("echo three", "global", "manual");
  expect(second.ok).toBe(true);
  if (!second.ok) return;
  expect(
    workspace.plugins.api.trust.requestRuleRemoval("demo", second.rule.id),
  ).toBe("pending");
  for (const listener of listeners) listener("rules.json", serializeRules([]));
  expect(workspace.ruleApprovalRequest()?.error).toBe("missing");
  const before = workspace.auditEvents().length;
  expect(workspace.resolveRuleApproval("allow")).toBe(false);
  expect(workspace.auditEvents().length).toBe(before);
  expect(workspace.resolveRuleApproval("deny")).toBe(true);
});

test("approved rule removal persists the removal and the audit entry", () => {
  const files = new Map<string, string>();
  const persistence: TrustPersistence = {
    read: (name) => files.get(name) ?? null,
    write: (name, content) => {
      files.set(name, content);
      return name;
    },
  };
  const workspace = new TerminalWorkspace({
    trustPersistence: persistence,
    historyPersistence: null,
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.plugins.authorization.allow("demo", "trust.write", "scope:global");
  const api = workspace.plugins.api;

  expect(api.trust.requestRule("demo", "echo persisted")).toBe("pending");
  expect(workspace.resolveRuleApproval("allow")).toBe(true);
  const rule = workspace.trustRules()[0]!;
  expect(api.trust.requestRuleRemoval("demo", rule.id)).toBe("pending");
  expect(workspace.resolveRuleApproval("allow")).toBe(true);
  workspace.dispose();

  const rulesFile = files.get("rules.json") ?? "";
  const parsed = JSON.parse(rulesFile) as { rules: unknown[] };
  expect(parsed.rules.length).toBe(0);
  expect(rulesFile).not.toContain("echo persisted");
  const auditFile = files.get("audit.json") ?? "";
  expect(auditFile).toContain('"decision":"remove"');
  expect(auditFile).toContain("echo persisted");
});

test("plugin rule removal request shows confirmation, denies on escape and revokes only on approval", async () => {
  const app = await open("./PluginExecFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  // Create a rule through the existing add approval flow.
  await app.press("id:fixture-plugin-request-rule");
  await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.press("id:rule-approval-approve");
  await app.waitUntil(() => !app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:trust-toast"), { timeout: 5000 });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-rules")
        .join("")
        .includes("echo PLUGIN_RUN|global|approval"),
    { timeout: 5000 },
  );

  // The removal overlay names the revoke action and shows the target rule.
  await app.press("id:fixture-plugin-request-remove");
  await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:fixture-rule-outcome").join("")).toBe("pending");
  expect(app.texts("id:rule-approval-title").join("")).toBe(
    "Revoke trust rule · plugin asks to remove",
  );
  expect(app.texts("id:rule-approval-pattern").join("")).toBe("echo PLUGIN_RUN");
  expect(app.texts("id:rule-approval-approve").join("")).toContain("Remove rule");
  expect(app.texts("id:rule-approval-note").join("")).toContain(
    "removed only after you approve",
  );

  // Esc denies the removal and keeps the rule.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () =>
      app
        .texts("id:fixture-rules")
        .join("")
        .includes("echo PLUGIN_RUN|global|approval"),
    { timeout: 5000 },
  );

  // Approval removes the rule, records the removal and shows the toast.
  await app.press("id:fixture-plugin-request-remove");
  await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.press("id:rule-approval-approve");
  await app.waitUntil(() => !app.shows("id:rule-approval-overlay"), {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:trust-toast"), { timeout: 5000 });
  expect(app.texts("id:trust-toast-text").join("")).toBe("Rule removed");
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(() => app.texts("id:fixture-rules").join("") === "", {
    timeout: 5000,
  });
  const removalLines = app
    .texts("id:fixture-audit")
    .join("")
    .split("\n")
    .filter((line) =>
      line.startsWith("approval|plugin|plugin:demo|remove|-|"),
    );
  expect(
    removalLines.some((line) => line.endsWith("|echo PLUGIN_RUN")),
  ).toBe(true);
});
