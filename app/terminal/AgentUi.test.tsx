import { expect, open, test } from "nsh/test";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };

const texts = (app: Awaited<ReturnType<typeof open>>) => app.texts().join("\n");

async function sessionId(app: Awaited<ReturnType<typeof open>>): Promise<string> {
  return app
    .texts("id:fixture-session-id")
    .join("")
    .replace(/^session:/, "");
}

test("agent pane opens beside the terminal, switches CLI presets and streams steps", async () => {
  const app = await open("./AgentFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(400);

  expect(app.shows("id:agent-pane")).toBe(false);
  await app.keyboard.press("mod+shift+a");
  await app.waitUntil(() => app.shows("id:agent-pane"), { timeout: 5000 });
  const pane = app.layout("id:agent-pane")!;
  expect(pane.width).toBe(380);
  expect(app.texts("id:agent-title").join("")).toBe("agent · Claude Code");
  expect(app.shows("id:agent-empty")).toBe(true);
  expect(app.shows("id:status-agent")).toBe(true);

  // Switch the hosted CLI preset from the pane menu.
  await app.press("id:agent-menu");
  await app.waitUntil(() => app.shows("id:agent-switch-codex-cli"), { timeout: 5000 });
  await app.press("id:agent-switch-codex-cli");
  await app.waitUntil(
    () => app.texts("id:agent-title").join("") === "agent · Codex CLI",
    { timeout: 5000 },
  );
  await app.press("id:agent-menu");
  await app.waitUntil(() => app.shows("id:agent-switch-claude-code"), { timeout: 5000 });
  await app.press("id:agent-switch-claude-code");
  await app.waitUntil(
    () => app.texts("id:agent-title").join("") === "agent · Claude Code",
    { timeout: 5000 },
  );

  // Protocol steps, working status and token usage flow into the pane.
  await app.press("id:fixture-agent-task");
  await app.waitUntil(
    () => app.texts("id:fixture-agent-status").join("") === "status:working",
    { timeout: 5000 },
  );
  await app.waitUntil(() => app.shows("id:agent-step-1"), { timeout: 5000 });
  expect(app.texts("id:agent-step-1").join("")).toContain("读取 grid.rs");
  expect(app.texts("id:agent-step-2").join("")).toContain("生成性能基准方案");
  await app.waitUntil(
    () => app.texts("id:fixture-tokens").join("") === "tokens:41200",
    { timeout: 5000 },
  );
  expect(app.texts("id:status-agent").join("")).toContain("agent:Claude Code");
  await app.wait(700);

  // A pane instruction goes through the trust gate: inline card, then deny.
  await app.press("id:fixture-agent-say");
  await app.waitUntil(() => app.shows("id:agent-approval-card"), { timeout: 5000 });
  expect(app.texts("id:agent-approval-title").join("")).toBe("Approval request");
  expect(app.texts("id:agent-approval-command").join("")).toBe(
    "cargo test --release",
  );
  expect(app.shows("id:agent-step-pending")).toBe(true);
  expect(app.texts("id:agent-step-pending").join("")).toContain(
    "cargo test --release",
  );
  expect(app.texts("id:status-agent").join("")).toContain(
    "Agent 1 waiting for approval",
  );
  expect(app.shows("id:tab-badge-terminal")).toBe(true);
  // An inline approval is local: it does not mount the global overlay.
  expect(app.shows("id:approval-overlay")).toBe(false);
  await app.press("id:agent-deny");
  await app.waitUntil(() => !app.shows("id:agent-approval-card"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts("id:fixture-audit-count").join("") === "audit:1",
    { timeout: 5000 },
  );
  await app.wait(300);

  // Ask (inline card) allowed once: the command runs and is audited.
  await app.press("id:fixture-agent-ask");
  await app.waitUntil(() => app.shows("id:agent-approval-card"), { timeout: 5000 });
  expect(app.texts("id:agent-approval-command").join("")).toBe(
    "cargo bench --bench latency",
  );
  await app.press("id:agent-allow");
  await app.waitUntil(() => !app.shows("id:agent-approval-card"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts("id:fixture-audit-count").join("") === "audit:2",
    { timeout: 5000 },
  );
  await app.wait(400);

  // Dangerous requests escalate to the global approval overlay (no inline card).
  await app.press("id:fixture-agent-danger");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  expect(app.shows("id:agent-approval-card")).toBe(false);
  expect(app.texts("id:status-approval").join("")).toContain("Approval pending");
  expect(app.texts("id:approval-command").join("")).toBe(
    "rm -rf /tmp/scanline-agent",
  );
  await app.press("id:approval-deny");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts("id:fixture-audit-count").join("") === "audit:3",
    { timeout: 5000 },
  );
  await app.wait(400);

  // Closing the pane with a pending inline request escalates it to the overlay.
  await app.press("id:fixture-agent-ask");
  await app.waitUntil(() => app.shows("id:agent-approval-card"), { timeout: 5000 });
  await app.press("id:agent-close");
  await app.waitUntil(() => !app.shows("id:agent-pane"), { timeout: 5000 });
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts("id:fixture-audit-count").join("") === "audit:4",
    { timeout: 5000 },
  );

  // The daily token sum is capped even if untrusted output repeats the max.
  await app.press("id:fixture-agent-huge-tokens");
  await app.waitUntil(
    () => app.texts("id:fixture-tokens").join("") === "tokens:1000000000",
    { timeout: 5000 },
  );

  // Switching the hosted CLI clears a failed program status back to idle.
  await app.press("id:fixture-agent-failed");
  await app.waitUntil(
    () => app.texts("id:fixture-program-status").join("") === "program:failed",
    { timeout: 5000 },
  );
  await app.press("id:fixture-agent-codex");
  await app.waitUntil(
    () => app.texts("id:fixture-program-status").join("") === "program:idle",
    { timeout: 5000 },
  );
});

test("status bar opens the agent radar; rows jump to the session and manage rules", async () => {
  const app = await open("./AgentFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(400);
  const sid = await sessionId(app);

  await app.press("id:fixture-agent-open");
  await app.waitUntil(() => app.shows("id:agent-pane"), { timeout: 5000 });
  await app.press("id:fixture-agent-task");
  await app.waitUntil(() => app.shows("id:agent-step-1"), { timeout: 5000 });
  await app.wait(700);

  // The status bar segment opens the cross-session radar without stealing focus.
  await app.press("id:status-agent");
  await app.waitUntil(() => app.shows("id:agent-radar"), { timeout: 5000 });
  expect(app.texts("id:agent-radar-title").join("")).toBe("Agent activity");
  expect(app.texts("id:agent-radar-meta").join("")).toBe("1 sessions · 1 agents");
  expect(app.texts(`id:agent-radar-name-${sid}`).join("")).toBe("Claude Code");
  expect(app.texts(`id:agent-radar-action-${sid}`).join("")).toContain(
    "重构 grid.rs 测试桩",
  );
  expect(app.texts(`id:agent-radar-status-${sid}`).join("")).toBe("Working");
  expect(app.texts("id:agent-radar-tokens").join("")).toBe(
    "Today 41.2k tokens",
  );

  // Escape closes the radar.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:agent-radar"), { timeout: 5000 });

  // While waiting on approval, the radar row shows the waiting state and joins it.
  await app.press("id:fixture-agent-ask");
  await app.waitUntil(() => app.shows("id:agent-approval-card"), { timeout: 5000 });
  await app.press("id:status-agent");
  await app.waitUntil(() => app.shows("id:agent-radar"), { timeout: 5000 });
  expect(app.texts(`id:agent-radar-status-${sid}`).join("")).toBe(
    "Waiting on you",
  );
  expect(app.texts(`id:agent-radar-action-${sid}`).join("")).toContain(
    "Waiting for approval: cargo bench --bench latency",
  );
  await app.press(`id:agent-radar-row-${sid}`);
  await app.waitUntil(() => !app.shows("id:agent-radar"), { timeout: 5000 });
  expect(app.shows("id:agent-approval-card")).toBe(true);
  await app.press("id:agent-deny");
  await app.waitUntil(() => !app.shows("id:agent-approval-card"), { timeout: 5000 });

  // Footer entry opens the trust rules view.
  await app.press("id:status-agent");
  await app.waitUntil(() => app.shows("id:agent-radar"), { timeout: 5000 });
  await app.press("id:agent-radar-rules");
  await app.waitUntil(() => app.shows("id:trust-rules-view"), { timeout: 5000 });
  expect(app.shows("id:agent-radar")).toBe(false);
  await app.press("id:trust-rules-back");
  await app.waitUntil(() => !app.shows("id:trust-rules-view"), { timeout: 5000 });
});

test("in-band agent asks never auto-run an allowlisted command and are audited", async () => {
  const app = await open("./AgentFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(400);
  await app.press("id:fixture-agent-rule");
  await app.press("id:fixture-agent-open");
  await app.waitUntil(() => app.shows("id:agent-pane"), { timeout: 5000 });
  await app.press("id:fixture-agent-inband");
  await app.waitUntil(() => app.shows("id:agent-approval-card"), { timeout: 5000 });
  expect(app.texts("id:agent-approval-command").join("")).toBe(
    "cargo bench --bench latency",
  );
  expect(app.shows("id:agent-approval-self-reported")).toBe(true);
  expect(app.texts("id:agent-approval-self-reported").join("")).toContain(
    "Self-reported by terminal output (untrusted)",
  );
  expect(app.texts("id:fixture-audit-count").join("")).toBe("audit:0");
  await app.press("id:agent-allow");
  await app.waitUntil(() => !app.shows("id:agent-approval-card"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts("id:fixture-audit-count").join("") === "audit:1",
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-audit-channel").join("")).toBe(
    "channel:in-band",
  );

  // In-band dangerous requests still escalate globally, carrying the warning.
  await app.wait(400);
  await app.press("id:fixture-agent-inband-danger");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  expect(app.shows("id:approval-self-reported")).toBe(true);
  expect(app.texts("id:approval-self-reported").join("")).toContain(
    "Self-reported by terminal output (untrusted)",
  );
  await app.press("id:approval-deny");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts("id:fixture-audit-count").join("") === "audit:2",
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-audit-channel").join("")).toBe(
    "channel:in-band",
  );
});

test("compact agent pane covers the terminal and closes back in one step; zh-CN is localized", async () => {
  const app = await open("./AgentFixture.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });
  await app.wait(400);
  await app.setViewport(560, 600);

  await app.press("id:fixture-agent-open");
  await app.waitUntil(() => app.shows("id:agent-pane"), { timeout: 5000 });
  expect(app.texts("id:agent-title").join("")).toBe("agent · Claude Code");
  expect(app.shows("id:agent-empty")).toBe(true);
  const pane = app.layout("id:agent-pane")!;
  expect(pane.x).toBeGreaterThanOrEqual(0);
  expect(pane.x + pane.width).toBeLessThanOrEqual(560);
  expect(pane.y + pane.height).toBeLessThanOrEqual(600);

  // Escape closes the compact cover back to the terminal in one step.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:agent-pane"), { timeout: 5000 });
  await app.press("id:fixture-agent-open");
  await app.waitUntil(() => app.shows("id:agent-pane"), { timeout: 5000 });

  await app.press("id:fixture-agent-task");
  await app.waitUntil(() => app.shows("id:agent-step-1"), { timeout: 5000 });
  expect(app.texts("id:agent-step-1").join("")).toContain("读取 grid.rs");
  await app.wait(700);
  await app.press("id:fixture-agent-ask");
  await app.waitUntil(() => app.shows("id:agent-approval-card"), { timeout: 5000 });
  expect(app.texts("id:status-agent").join("")).toContain("Agent 1 等待审批");
  expect(texts(app)).toContain("审批请求");

  await app.press("id:status-agent");
  await app.waitUntil(() => app.shows("id:agent-radar"), { timeout: 5000 });
  expect(app.texts("id:agent-radar-title").join("")).toBe("Agent 活动");
  const radar = app.layout("id:agent-radar")!;
  expect(radar.x).toBeGreaterThanOrEqual(0);
  expect(radar.x + radar.width).toBeLessThanOrEqual(560);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:agent-radar"), { timeout: 5000 });

  // Back closes the cover and returns to the terminal (approval escalates global).
  await app.press("id:agent-back");
  await app.waitUntil(() => !app.shows("id:agent-pane"), { timeout: 5000 });
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  expect(app.shows("id:terminal")).toBe(true);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
});

test("OSC 7501 program rows join the radar, status bar and clear on seen", async () => {
  const app = await open("./AgentFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(400);
  const sid = await sessionId(app);

  // Working program: status bar counts it, radar shows app, message and percent.
  await app.press("id:fixture-program-working");
  await app.waitUntil(
    () => app.texts("id:status-agent").join("").includes("Agent 1"),
    { timeout: 5000 },
  );
  await app.press("id:status-agent");
  await app.waitUntil(() => app.shows("id:agent-radar"), { timeout: 5000 });
  expect(app.texts("id:agent-radar-meta").join("")).toBe("1 sessions · 1 agents");
  expect(app.texts(`id:agent-radar-name-${sid}`).join("")).toBe("terraform");
  expect(app.texts(`id:agent-radar-action-${sid}`).join("")).toBe(
    "Deploying · 40%",
  );
  expect(app.texts(`id:agent-radar-status-${sid}`).join("")).toBe("Working");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:agent-radar"), { timeout: 5000 });

  // Blocked child record inherits the app and asks for permission; the status
  // bar uses the program-specific waiting copy.
  await app.press("id:fixture-program-blocked");
  await app.waitUntil(
    () =>
      app.texts("id:status-agent").join("").includes("1 program waiting on you"),
    { timeout: 5000 },
  );
  // Opening the pane for an idle agent does not hide the waiting program.
  await app.press("id:fixture-agent-open");
  await app.waitUntil(() => app.shows("id:agent-pane"), { timeout: 5000 });
  expect(app.texts("id:status-agent").join("")).toContain(
    "1 program waiting on you",
  );
  await app.press("id:fixture-agent-close");
  await app.waitUntil(() => !app.shows("id:agent-pane"), { timeout: 5000 });
  await app.press("id:status-agent");
  await app.waitUntil(() => app.shows("id:agent-radar"), { timeout: 5000 });
  expect(app.texts(`id:agent-radar-name-${sid}`).join("")).toBe("terraform");
  expect(app.texts(`id:agent-radar-action-${sid}`).join("")).toBe(
    "Permission: Approve?",
  );
  expect(app.texts(`id:agent-radar-status-${sid}`).join("")).toBe(
    "Waiting on you",
  );
  // Pressing a program row jumps to the session without opening the agent pane.
  await app.press(`id:agent-radar-row-${sid}`);
  await app.waitUntil(() => !app.shows("id:agent-radar"), { timeout: 5000 });
  expect(app.shows("id:agent-pane")).toBe(false);

  // Clear removes every record; the status bar segment disappears.
  await app.press("id:fixture-program-clear");
  await app.waitUntil(() => !app.shows("id:status-agent"), { timeout: 5000 });

  // Done records stay in the radar until the session is focused or seen.
  await app.press("id:fixture-program-working");
  await app.waitUntil(() => app.shows("id:status-agent"), { timeout: 5000 });
  await app.press("id:fixture-program-done");
  await app.press("id:status-agent");
  await app.waitUntil(() => app.shows("id:agent-radar"), { timeout: 5000 });
  expect(app.texts(`id:agent-radar-action-${sid}`).join("")).toBe("Applied");
  expect(app.texts(`id:agent-radar-status-${sid}`).join("")).toBe("Finished");
  await app.press(`id:agent-radar-row-${sid}`);
  await app.waitUntil(() => !app.shows("id:agent-radar"), { timeout: 5000 });
  // markProgramSeen dropped the finished record: no rows remain.
  await app.waitUntil(() => !app.shows("id:status-agent"), { timeout: 5000 });
});

test("status bar reports waiting agents and programs together", async () => {
  const app = await open("./AgentFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(400);

  // A second session's program waits with a question (no approval is pending
  // yet, so newTab is allowed)…
  await app.press("id:fixture-second-program");
  await app.waitUntil(
    () => app.texts("id:status-agent").join("").includes("1 program waiting on you"),
    { timeout: 5000 },
  );

  // …and the first session's agent requests approval: both counts appear in
  // the status bar instead of the agent count hiding the program.
  await app.press("id:fixture-agent-ask");
  await app.waitUntil(
    () =>
      app.texts("id:status-agent").join("") ===
      "1 agent · 1 program waiting on you",
    { timeout: 5000 },
  );
});
