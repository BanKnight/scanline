import { expect, test } from "nsh/test";

import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };

type App = Awaited<ReturnType<typeof open>>;

interface RequestState {
  hostId: string;
  scope: "host" | "global";
  owner: string;
  resource: string;
  hostLabel: string;
  affectedHosts: Array<{ hostId: string; label: string; connected: boolean }>;
  name: string;
  kind: string;
  bindHost: string;
  bindPort: string;
  targetHost: string;
  targetPort: string;
  wildcard: boolean;
  dynamic: boolean;
  actor: string;
  task: string;
  taskTruncated: boolean;
  saving: boolean;
  error: string;
  retryable: boolean;
  approvalPending: boolean;
}

interface TunnelState {
  status: string;
  events: string[];
  rules: Array<{
    id: string;
    name: string;
    hostId: string;
    state: string;
    bind: string;
    actualPort: number;
  }>;
}

function state(app: App) {
  return {
    outcome: app.texts("id:fixture-outcome").join(""),
    audit: app.texts("id:fixture-audit").join(""),
    rules: app.texts("id:fixture-rules").join(""),
    request: JSON.parse(
      app.texts("id:fixture-request-state").join(""),
    ) as RequestState | null,
    panels: JSON.parse(app.texts("id:fixture-panels").join("")) as Array<{
      id: string;
      type: string;
    }>,
  };
}

async function refresh(app: App) {
  await app.press("id:fixture-refresh");
}

async function refreshUntil(
  app: App,
  expected: (audit: string) => boolean,
  timeout = 8000,
) {
  const started = Date.now();
  for (;;) {
    await refresh(app);
    await app.wait(50);
    if (expected(app.texts("id:fixture-audit").join(""))) return;
    if (Date.now() - started > timeout) {
      throw new Error(
        `audit did not reach expected text: ${app.texts("id:fixture-audit").join("")}`,
      );
    }
    await app.wait(100);
  }
}

async function openFixture(options: Record<string, unknown> = DESKTOP) {
  const app = await open("./TransportRuleFixture.tsx", options);
  await app.waitUntil(() => app.shows("id:fixture-refresh"), {
    timeout: 15000,
  });
  await app.press("id:fixture-refresh");
  await app.waitUntil(
    () => {
      try {
        const rules = app.texts("id:fixture-rules").join("");
        return rules.includes("r-local") && rules.includes("r-global");
      } catch {
        return false;
      }
    },
    { timeout: 10000 },
  );
  await app.wait(200);
  return app;
}

async function openHostRule(app: App) {
  await app.press("id:fixture-request-host");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => app.texts("id:transport-rule-source").join("").length > 0,
    { timeout: 5000 },
  );
}

test("transport rule overlay asks first, approves into the vault, denies via Esc and back", async () => {
  const app = await openFixture();

  await openHostRule(app);
  expect(state(app).outcome).toBe("pending");
  expect(app.texts("id:transport-rule-title").join("")).toBe(
    "Tunnel rule · plugin asks to save",
  );
  expect(app.texts("id:transport-rule-source").join("")).toBe(
    "Request source: plugin:demo",
  );
  expect(app.texts("id:transport-rule-target").join("")).toBe(
    "Saved to: bastion",
  );
  expect(app.texts("id:transport-rule-task").join("")).toBe(
    "Task: from plugin",
  );
  expect(app.shows("id:transport-rule-task-truncated")).toBe(false);
  expect(app.texts("id:transport-rule-name-label").join("")).toBe("Rule name");
  expect(app.texts("id:transport-rule-name").join("")).toBe("api-local");
  expect(app.texts("id:transport-rule-kind-label").join("")).toBe("Type");
  expect(app.texts("id:transport-rule-kind").join("")).toBe("Local L");
  expect(app.texts("id:transport-rule-path-label").join("")).toBe(
    "Listen → Target",
  );
  expect(app.texts("id:transport-rule-path").join("")).toBe(
    "localhost:9001 → web:80",
  );
  expect(app.shows("id:transport-rule-wildcard")).toBe(false);
  expect(app.shows("id:transport-rule-dynamic")).toBe(false);
  expect(app.shows("id:transport-rule-error")).toBe(false);
  expect(app.texts("id:transport-rule-warning").join("")).toContain(
    "only after you approve",
  );
  expect(app.texts("id:transport-rule-note").join("")).toContain("allowlist");
  expect(app.texts("id:transport-rule-approve").join("")).toContain(
    "Save rule",
  );
  expect(app.texts("id:transport-rule-deny").join("")).toContain("Deny");
  expect(app.accessibility("id:transport-rule-approve")?.disabled).toBe(false);
  expect(app.accessibility("id:transport-rule-deny")?.disabled).toBe(false);
  expect(state(app).request?.owner).toBe("demo");
  expect(state(app).request?.resource).toBe("host:h-tunnel");
  expect(state(app).request?.affectedHosts).toEqual([]);
  expect(app.shows("id:transport-rule-affected")).toBe(false);
  expect(state(app).request?.approvalPending).toBe(true);
  // The plugin only got `pending`: nothing saved or audited yet.
  expect(state(app).rules).toContain("r-local|h-tunnel|web-local|local");
  expect(state(app).rules).not.toContain("api-local");
  expect(state(app).audit).toBe("");

  // While pending, further requests are refused and the vault stays put.
  await app.press("id:fixture-request-global");
  expect(state(app).outcome).toBe("refused");
  await app.press("id:fixture-request-host");
  expect(state(app).outcome).toBe("refused");
  expect(app.shows("id:transport-rule-overlay")).toBe(true);

  // Deny records a deny audit and keeps the vault and allowlist unchanged.
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refreshUntil(app, (audit) =>
    audit.includes(
      "deny|plugin|plugin:demo|deny|local localhost:9001 → web:80|-|from plugin",
    ),
  );
  expect(state(app).rules).not.toContain("api-local");
  expect(state(app).request).toBeNull();

  // Esc denies too.
  await openHostRule(app);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refreshUntil(
    app,
    (audit) =>
      audit.split(
        "deny|plugin|plugin:demo|deny|local localhost:9001 → web:80|-|from plugin",
      ).length >= 3,
  );
  expect(state(app).rules).not.toContain("api-local");

  // Android back denies too.
  await openHostRule(app);
  await app.press("id:fixture-back");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refreshUntil(
    app,
    (audit) =>
      audit.split(
        "deny|plugin|plugin:demo|deny|local localhost:9001 → web:80|-|from plugin",
      ).length >= 4,
  );
  expect(state(app).rules).not.toContain("api-local");

  // Approval saves the rule into the vault and records an approval with the
  // new rule id; no allowlist rule and no rule-hit.
  await openHostRule(app);
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refreshUntil(app, (audit) =>
    audit.includes(
      "approval|plugin|plugin:demo|allow|local localhost:9001 → web:80|",
    ),
  );
  const approvedLine = state(app)
    .audit.split("\n")
    .find((line) => line.startsWith("approval|plugin|plugin:demo|allow|"))!;
  expect(approvedLine).toContain("|from plugin");
  expect(approvedLine.split("|")[5]).not.toBe("-");
  expect(state(app).rules).toMatch(
    /h-tunnel\|api-local\|local\|localhost:9001\|web:80\|active/,
  );
  expect(state(app).request).toBeNull();
  expect(state(app).audit).not.toContain("rule-hit|");

  // Wildcard and dynamic requests show their warning cards.
  await app.press("id:fixture-request-wildcard");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  expect(app.shows("id:transport-rule-wildcard")).toBe(true);
  expect(app.texts("id:transport-rule-wildcard").join("")).toContain(
    "wildcard address",
  );
  expect(app.shows("id:transport-rule-dynamic")).toBe(false);
  expect(app.texts("id:transport-rule-path").join("")).toBe(
    "0.0.0.0:9002 → web:80",
  );
  // Wildcard needs a second confirming press: the first only arms the danger
  // action, nothing is saved or audited until the second press.
  expect(app.texts("id:transport-rule-approve").join("")).toContain(
    "Save rule",
  );
  await refresh(app);
  const auditBeforeWildcard = state(app).audit;
  await app.press("id:transport-rule-approve");
  expect(app.texts("id:transport-rule-approve").join("")).toContain(
    "Save on all interfaces",
  );
  expect(app.shows("id:transport-rule-overlay")).toBe(true);
  await refresh(app);
  expect(state(app).audit).toBe(auditBeforeWildcard);
  expect(state(app).rules).not.toContain("wide-local");
  // Denying the armed request closes it; a fresh wildcard request starts
  // unarmed again.
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-request-wildcard");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:transport-rule-approve").join("")).toContain(
    "Save rule",
  );
  // Second confirming press saves the wildcard rule and audits it.
  await app.press("id:transport-rule-approve");
  expect(app.shows("id:transport-rule-overlay")).toBe(true);
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refreshUntil(app, (audit) =>
    audit.includes(
      "approval|plugin|plugin:demo|allow|local 0.0.0.0:9002 → web:80|",
    ),
  );
  expect(state(app).rules).toContain(
    "h-tunnel|wide-local|local|0.0.0.0:9002|web:80|active",
  );

  await app.press("id:fixture-request-dynamic");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  expect(app.shows("id:transport-rule-dynamic")).toBe(true);
  expect(app.texts("id:transport-rule-dynamic").join("")).toContain("SOCKS5");
  expect(app.shows("id:transport-rule-wildcard")).toBe(false);
  expect(app.texts("id:transport-rule-kind").join("")).toBe("Dynamic SOCKS5");
  expect(app.texts("id:transport-rule-path").join("")).toBe(
    "127.0.0.1:1081 → Dynamic",
  );
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });

  // Global library requests show the global destination and the automatic
  // remote port as `auto`.
  await app.press("id:fixture-request-global");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:transport-rule-target").join("")).toBe(
    "Saved to: Global library",
  );
  expect(app.texts("id:transport-rule-kind").join("")).toBe("Remote R");
  expect(app.texts("id:transport-rule-path").join("")).toBe(
    "127.0.0.1:auto → cache:6379",
  );
  expect(app.texts("id:transport-rule-warning").join("")).toContain(
    "adopt the global rule",
  );
  expect(app.shows("id:transport-rule-affected")).toBe(true);
  expect(app.texts("id:transport-rule-affected").join("")).toBe(
    "No tunnel tab is open right now; the rule stays in the global library until a tunnel opens.",
  );
  expect(state(app).request?.resource).toBe("scope:global");
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });

  // Refused requests never open the overlay.
  await app.press("id:fixture-request-bad-host");
  expect(state(app).outcome).toBe("refused");
  expect(app.shows("id:transport-rule-overlay")).toBe(false);
  await app.press("id:fixture-request-conflict");
  expect(state(app).outcome).toBe("refused");
  expect(app.shows("id:transport-rule-overlay")).toBe(false);

  // A long task label is clipped and flagged.
  await app.press("id:fixture-request-long");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:transport-rule-task").join("")).toBe(
    `Task: ${"t".repeat(160)}`,
  );
  expect(app.shows("id:transport-rule-task-truncated")).toBe(true);
  expect(state(app).request?.taskTruncated).toBe(true);
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
});

test("transport rule errors keep the overlay open, disable approval and stay localized", async () => {
  const app = await openFixture();

  // Host removed while pending: approval shows the unavailable error and
  // disables itself; deny still works.
  await openHostRule(app);
  await app.press("id:fixture-remove-host");
  await app.waitUntil(
    () => {
      try {
        return !state(app).rules.includes("api-local") && state(app).rules.includes("r-global");
      } catch {
        return false;
      }
    },
    { timeout: 5000 },
  );
  await refresh(app);
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => app.shows("id:transport-rule-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:transport-rule-error").join("")).toContain(
    "no longer available",
  );
  expect(app.accessibility("id:transport-rule-approve")?.disabled).toBe(true);
  expect(app.shows("id:transport-rule-overlay")).toBe(true);
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refreshUntil(app, (audit) =>
    audit.includes(
      "deny|plugin|plugin:demo|deny|local localhost:9001 → web:80|-|from plugin",
    ),
  );

  // Vault write failure: approval shows the storage error, keeps the
  // overlay, records no approval, and stays enabled as Retry so the user
  // can approve again once storage recovers.
  await app.press("id:fixture-fail-vault");
  await app.press("id:fixture-request-global");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  expect(app.texts("id:transport-rule-affected").join("")).toContain(
    "No tunnel tab is open right now",
  );
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => app.shows("id:transport-rule-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:transport-rule-error").join("")).toContain(
    "Could not save the rule",
  );
  expect(state(app).request?.error).toBe("storage");
  expect(state(app).request?.retryable).toBe(true);
  expect(app.accessibility("id:transport-rule-approve")?.disabled).toBe(false);
  expect(app.texts("id:transport-rule-approve").join("")).toContain("Retry");
  expect(app.accessibility("id:transport-rule-deny")?.disabled).toBe(false);
  expect(app.shows("id:transport-rule-overlay")).toBe(true);
  await refresh(app);
  expect(state(app).audit).not.toContain("approval|");
  expect(state(app).rules).not.toContain("cache-remote");
  await app.press("id:fixture-fail-vault");
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refreshUntil(app, (audit) =>
    audit.includes(
      "approval|plugin|plugin:demo|allow|remote 127.0.0.1:auto → cache:6379|",
    ),
  );
  expect(state(app).rules).toMatch(
    /global\|cache-remote\|remote\|:0\|cache:6379\|active/,
  );


  // Chinese localization mirrors the overlay copy.
  const zh = await openFixture({
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await openHostRule(zh);
  expect(zh.texts("id:transport-rule-title").join("")).toContain(
    "隧道规则 · 插件请求保存",
  );
  expect(zh.texts("id:transport-rule-source").join("")).toContain("请求来源");
  expect(zh.texts("id:transport-rule-target").join("")).toContain("保存到：");
  expect(zh.texts("id:transport-rule-target").join("")).toContain("bastion");
  expect(zh.texts("id:transport-rule-task").join("")).toContain("任务说明");
  expect(zh.texts("id:transport-rule-kind-label").join("")).toBe("类型");
  expect(zh.texts("id:transport-rule-kind").join("")).toBe("本地 L");
  expect(zh.texts("id:transport-rule-path-label").join("")).toBe(
    "监听 → 目标",
  );
  expect(zh.texts("id:transport-rule-warning").join("")).toContain(
    "仅在批准后",
  );
  expect(zh.texts("id:transport-rule-note").join("")).toContain("白名单");
  expect(zh.texts("id:transport-rule-approve").join("")).toContain("保存规则");
  expect(zh.texts("id:transport-rule-deny").join("")).toContain("拒绝");
  await zh.press("id:fixture-remove-host");
  await zh.waitUntil(
    () => {
      try {
        return state(zh).rules.includes("r-global");
      } catch {
        return false;
      }
    },
    { timeout: 5000 },
  );
  await zh.press("id:transport-rule-approve");
  await zh.waitUntil(() => zh.shows("id:transport-rule-error"), {
    timeout: 5000,
  });
  expect(zh.texts("id:transport-rule-error").join("")).toContain(
    "该主机已不可用于隧道规则",
  );
  expect(zh.accessibility("id:transport-rule-approve")?.disabled).toBe(true);
});

test("transport rule retryable host changes and revoked policy stay localized", async () => {
  const app = await openFixture();

  // A renamed host (retryable `hostChanged`) updates the target label and
  // stays enabled so the user can review and approve again.
  await openHostRule(app);
  await app.press("id:fixture-rename-host");
  await app.waitUntil(
    () => {
      try {
        return state(app).outcome === "renamed";
      } catch {
        return false;
      }
    },
    { timeout: 5000 },
  );
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => app.shows("id:transport-rule-error"), {
    timeout: 5000,
  });
  expect(state(app).request?.error).toBe("hostChanged");
  expect(state(app).request?.retryable).toBe(true);
  expect(app.texts("id:transport-rule-target").join("")).toBe(
    "Saved to: bastion-renamed",
  );
  expect(app.texts("id:transport-rule-error").join("")).toContain(
    "renamed while this request was open",
  );
  expect(app.accessibility("id:transport-rule-approve")?.disabled).toBe(false);
  expect(app.texts("id:transport-rule-approve").join("")).toContain("Retry");
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refreshUntil(app, (audit) =>
    audit.includes(
      "approval|plugin|plugin:demo|allow|local localhost:9001 → web:80|",
    ),
  );
  expect(state(app).rules).toMatch(
    /h-tunnel\|api-local\|local\|localhost:9001\|web:80\|active/,
  );

  // Policy revoked while open: permanent `revoked` disables approval.
  await app.press("id:fixture-request-revokable");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-revoke-policy");
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => app.shows("id:transport-rule-error"), {
    timeout: 5000,
  });
  expect(state(app).request?.error).toBe("revoked");
  expect(state(app).request?.retryable).toBe(false);
  expect(app.texts("id:transport-rule-error").join("")).toContain(
    "transports.write",
  );
  expect(app.accessibility("id:transport-rule-approve")?.disabled).toBe(true);
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });

  // Removing the owner closes the overlay silently without a deny audit.
  await refresh(app);
  const auditBefore = state(app).audit;
  await app.press("id:fixture-request-global");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-remove-owner");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await refresh(app);
  expect(state(app).request).toBeNull();
  expect(state(app).audit).toBe(auditBefore);
});

test("transport rule overlay disables actions while saving and fits a compact window", async () => {
  const app = await openFixture();
  await app.press("id:fixture-slow-vault");
  await openHostRule(app);
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => state(app).request?.saving === true, {
    timeout: 5000,
  });
  expect(app.accessibility("id:transport-rule-approve")?.disabled).toBe(true);
  expect(app.accessibility("id:transport-rule-deny")?.disabled).toBe(true);
  // Extra decisions while saving are ignored (the buttons are disabled).
  await app.press("id:transport-rule-deny").catch(() => {});
  expect(app.shows("id:transport-rule-overlay")).toBe(true);
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-slow-vault");

  // Compact viewport: the card and both actions stay inside the viewport
  // even with the longest body (wildcard + task + warning).
  await app.setViewport(560, 600);
  await app.press("id:fixture-request-wildcard");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => (app.layout("id:transport-rule-card")?.width ?? 0) <= 560,
    { timeout: 5000 },
  );
  const card = app.layout("id:transport-rule-card")!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(560);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(600);
  const approve = app.layout("id:transport-rule-approve")!;
  expect(approve.y).toBeGreaterThanOrEqual(0);
  expect(approve.y + approve.height).toBeLessThanOrEqual(600);
  const deny = app.layout("id:transport-rule-deny")!;
  expect(deny.y + deny.height).toBeLessThanOrEqual(600);
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });

  // With an error and a long task the body scrolls instead of pushing the
  // actions out of the compact viewport.
  await app.press("id:fixture-request-long");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-fail-vault");
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => app.shows("id:transport-rule-error"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:transport-rule-approve")?.disabled).toBe(false);
  expect(app.texts("id:transport-rule-approve").join("")).toContain("Retry");
  const longApprove = app.layout("id:transport-rule-approve")!;
  expect(longApprove.y + longApprove.height).toBeLessThanOrEqual(600);
  const longDeny = app.layout("id:transport-rule-deny")!;
  expect(longDeny.y + longDeny.height).toBeLessThanOrEqual(600);
  const scroll = app.layout("id:transport-rule-body-scroll")!;
  expect(scroll.height).toBeLessThan(500);
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
});

test("transport rule overlay keeps consent visible and fits a long desktop body and Android", async () => {
  const app = await openFixture();
  // Longest body in the desktop window: long task + wildcard + error.
  await app.press("id:fixture-request-long");
  await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-fail-vault");
  await app.press("id:transport-rule-approve");
  await app.waitUntil(() => app.shows("id:transport-rule-error"), {
    timeout: 5000,
  });
  const card = app.layout("id:transport-rule-card")!;
  expect(card.y + card.height).toBeLessThanOrEqual(710);
  const warning = app.layout("id:transport-rule-warning")!;
  expect(warning.y).toBeGreaterThanOrEqual(0);
  expect(warning.y + warning.height).toBeLessThanOrEqual(710);
  const approve = app.layout("id:transport-rule-approve")!;
  expect(approve.y + approve.height).toBeLessThanOrEqual(710);
  const note = app.layout("id:transport-rule-note")!;
  expect(note.y + note.height).toBeLessThanOrEqual(710);
  expect(app.texts("id:transport-rule-error").join("")).toContain(
    "Could not save the rule",
  );
  await app.press("id:transport-rule-deny");
  await app.waitUntil(() => !app.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
  await app.press("id:fixture-fail-vault");

  // Dark theme keeps the same copy and layout.
  const dark = await openFixture({
    ...DESKTOP,
    colorScheme: "dark",
  });
  await openHostRule(dark);
  expect(dark.texts("id:transport-rule-title").join("")).toBe(
    "Tunnel rule · plugin asks to save",
  );
  expect(dark.layout("id:transport-rule-card")!.width).toBeLessThanOrEqual(560);
  await dark.press("id:transport-rule-deny");
  await dark.waitUntil(() => !dark.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });

  // Android compact viewport (390x844) keeps both actions reachable.
  const android = await openFixture({
    width: 390,
    height: 844,
    platform: "android" as const,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await openHostRule(android);
  const androidCard = android.layout("id:transport-rule-card")!;
  expect(androidCard.x).toBeGreaterThanOrEqual(0);
  expect(androidCard.x + androidCard.width).toBeLessThanOrEqual(390);
  expect(androidCard.y + androidCard.height).toBeLessThanOrEqual(844);
  const androidApprove = android.layout("id:transport-rule-approve")!;
  expect(androidApprove.y + androidApprove.height).toBeLessThanOrEqual(844);
  await android.press("id:transport-rule-deny");
  await android.waitUntil(() => !android.shows("id:transport-rule-overlay"), {
    timeout: 5000,
  });
});
