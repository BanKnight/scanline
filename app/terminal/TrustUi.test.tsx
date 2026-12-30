import { expect, test } from "nsh/test";
import { open } from "./testSupport";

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

const OLLAMA_CHAT = "POST http://localhost:11434/api/chat";
const texts = (app: Awaited<ReturnType<typeof open>>) => app.texts().join("\n");

test("approval overlay shows source, command and impact; deny records audit without running", async () => {
  const app = await open("./TrustFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  await app.press("id:fixture-approve-push");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  expect(app.texts("id:approval-title").join("")).toContain(
    "Execution approval",
  );
  expect(app.texts("id:approval-source").join("")).toContain("agent plugin");
  expect(app.texts("id:approval-source").join("")).toContain("push local 3 commits");
  expect(app.texts("id:approval-command").join("")).toBe(
    "git push --force origin main",
  );
  expect(app.texts("id:approval-impact").join("")).toContain("Force push");
  expect(app.texts("id:approval-impact").join("")).toContain("cannot be undone");
  expect(app.texts("id:approval-note").join("")).toContain("audit trail");
  expect(app.texts("id:status-approval").join("")).toContain("Approval pending");
  expect(app.texts("id:fixture-audit-count").join("")).toBe("audit:0");

  // Tab navigation cannot switch tabs while the approval is pending.
  await app.keyboard.press("mod+t");
  await app.wait(150);
  expect(app.count("role:tab")).toBe(1);

  // Deny: overlay closes, nothing runs, deny audit event recorded.
  await app.press("id:approval-deny");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts("id:fixture-audit-count").join("") === "audit:1",
    { timeout: 5000 },
  );
  await app.wait(200);
  expect(texts(app)).not.toContain("git push");
  expect(app.shows("id:status-approval")).toBe(false);
});

test("Esc denies approval; allow once runs the command and records origin/approval", async () => {
  const app = await open("./TrustFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  await app.press("id:fixture-approve-echo");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  expect(app.texts("id:approval-title").join("")).toContain("AI requests");
  expect(app.texts("id:approval-impact").join("")).toContain("Impact preview");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.wait(200);
  expect(texts(app)).not.toContain("APPROVED_42");

  await app.press("id:fixture-approve-echo");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.press("id:approval-allow");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("APPROVED_42")),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-audit-count").join("")).toBe("audit:2");
  expect(app.texts("id:fixture-rules-count").join("")).toBe("rules:0");

  // Headless shells have no OSC 133 integration rc; emit the same block marks
  // the approved command would produce so the staged origin/approval attaches.
  await app.type(
    "id:terminal",
    `${fakeBlock("echo APPROVED_$((40+2))", "APPROVED_42", 0)}${NL}`,
  );
  await app.wait(300);
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  await app.press("id:block-detail-open-1");
  await app.waitUntil(() => app.shows("id:block-detail-view"), { timeout: 5000 });
  expect(app.texts("id:block-detail-title").join("")).toContain("Block details");
  expect(app.texts("id:block-detail-origin").join("")).toContain(
    "Natural language confirmed",
  );
  expect(app.texts("id:block-detail-approval").join("")).toContain(
    "Approved once",
  );
  expect(app.texts("id:block-detail-audit").join("\n")).toContain("Approval recorded");
  expect(app.texts("id:block-detail-audit").join("\n")).toContain("Exit code 0");
  expect(app.texts("id:status-view").join("")).toContain("Block history");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:block-detail-view"), { timeout: 5000 });
  expect(app.shows("id:blocks-panel-terminal")).toBe(true);
  // A second Esc closes the drawer underneath, never both layers at once.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
});

test("allowlist runs immediately on repeat, shows toast, links to rules and hit records", async () => {
  const app = await open("./TrustFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  // Add the command to the allowlist from the approval overlay.
  await app.press("id:fixture-approve-echo");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.press("id:approval-allowlist");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("APPROVED_42")),
    { timeout: 5000 },
  );
  await app.waitUntil(() => app.shows("id:trust-toast"), { timeout: 5000 });
  expect(app.texts("id:trust-toast-text").join("")).toBe("Added to allowlist");
  expect(app.texts("id:fixture-rules-count").join("")).toBe("rules:1");
  expect(app.texts("id:fixture-audit-count").join("")).toBe("audit:1");

  // The toast's Manage rules action opens the trust rules push view.
  await app.press("id:trust-toast-manage");
  await app.waitUntil(() => app.shows("id:trust-rules-view"), { timeout: 5000 });
  expect(app.texts("id:trust-rules-title").join("")).toBe("Trust rules");
  expect(app.texts("id:status-view").join("")).toBe("Trust rules");
  expect(app.texts("id:trust-rules-count").join("")).toBe("1 rules");
  expect(app.texts("id:trust-rule-pattern-r1").join("")).toBe(
    "^echo APPROVED_\\$\\(\\(40\\+2\\)\\)$",
  );
  expect(app.texts("id:trust-rule-meta-r1").join("")).toContain(
    "Source Added at approval",
  );
  expect(app.texts("id:trust-rule-hit-r1").join("")).toBe("Never hit");

  // Back to the terminal; the repeated command runs without approval and
  // increments the rule's hit count.
  await app.press("id:trust-rules-back");
  await app.waitUntil(() => !app.shows("id:trust-rules-view"), { timeout: 5000 });
  await app.wait(200);
  await app.press("id:fixture-approve-echo");
  await app.wait(300);
  expect(app.shows("id:approval-overlay")).toBe(false);
  await app.waitUntil(
    () => app.texts("id:fixture-audit-count").join("") === "audit:2",
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-rules-count").join("")).toBe("rules:1");

  // The rule row now shows a recent hit and its hit records are linked.
  await app.press("id:fixture-rules");
  await app.waitUntil(() => app.shows("id:trust-rules-view"), { timeout: 5000 });
  expect(app.texts("id:trust-rule-hit-r1").join("")).toContain("Last hit today");
  await app.press("id:trust-rule-row-r1");
  await app.waitUntil(() => app.shows("id:trust-rule-editor"), { timeout: 5000 });
  await app.press("id:trust-rule-hits-toggle");
  await app.waitUntil(() => app.shows("id:trust-rule-hit-e2"), { timeout: 5000 });
  expect(app.texts("id:trust-rule-hits").join("\n")).toContain("Allowed by allowlist");
  await app.press("id:trust-rule-hits-toggle");
  expect(app.shows("id:trust-rule-hit-e2")).toBe(false);

  // Delete the rule: the same command asks for approval again.
  await app.press("id:trust-rule-delete");
  await app.waitUntil(() => app.shows("id:trust-rules-empty"), { timeout: 5000 });
  expect(app.texts("id:trust-rules-count").join("")).toBe("0 rules");
  await app.press("id:trust-rules-back");
  await app.waitUntil(() => !app.shows("id:trust-rules-view"), { timeout: 5000 });
  await app.wait(200);
  await app.press("id:fixture-approve-echo");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
});

test("trust rules add, validate, flag wide patterns, export and restore defaults", async () => {
  const app = await open("./TrustFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  // Palette entry opens the trust rules push view.
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
  await app.type("id:palette-input", "trust");
  await app.waitUntil(() => app.shows("id:palette-row-cmd-trust-rules"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.shows("id:trust-rules-view"), { timeout: 5000 });
  expect(app.shows("id:trust-rules-empty")).toBe(true);

  // Add a manual rule with live validation errors.
  await app.press("id:trust-rule-add");
  await app.waitUntil(() => app.shows("id:trust-rule-editor"), { timeout: 5000 });
  await app.press("id:trust-rule-save");
  await app.waitUntil(
    () => app.texts("id:trust-rule-error").join("").includes("Enter a pattern"),
    { timeout: 5000 },
  );
  await app.type("id:trust-rule-input", "echo(");
  await app.press("id:trust-rule-save");
  await app.waitUntil(
    () => app.texts("id:trust-rule-error").join("").includes("Invalid regular"),
    { timeout: 5000 },
  );
  await app.clear("id:trust-rule-input");
  await app.type("id:trust-rule-input", ".*");
  await app.waitUntil(() => app.shows("id:trust-rule-wide-warning"), {
    timeout: 5000,
  });
  await app.press("id:trust-rule-scope-terminal");
  await app.press("id:trust-rule-save");
  await app.waitUntil(() => !app.shows("id:trust-rule-editor"), { timeout: 5000 });
  expect(app.shows("id:trust-rule-warn-r1")).toBe(true);
  expect(app.texts("id:trust-rule-warn-r1").join("")).toBe("Warning");
  expect(app.texts("id:trust-rule-meta-r1").join("")).toContain("Wide match");

  // Duplicate pattern+scope is rejected.
  await app.press("id:trust-rule-add");
  await app.type("id:trust-rule-input", ".*");
  await app.press("id:trust-rule-scope-terminal");
  await app.press("id:trust-rule-save");
  await app.waitUntil(
    () => app.texts("id:trust-rule-error").join("").includes("already exists"),
    { timeout: 5000 },
  );
  await app.press("id:trust-rule-cancel");
  await app.waitUntil(() => !app.shows("id:trust-rule-editor"), { timeout: 5000 });

  // Export copies JSON (global rules only; the terminal rule is not exported).
  await app.press("id:fixture-manual-rule");
  await app.waitUntil(
    () => app.texts("id:trust-rules-count").join("") === "2 rules",
    { timeout: 5000 },
  );
  await app.press("id:trust-rules-menu");
  await app.waitUntil(() => app.shows("id:trust-rules-export"), { timeout: 5000 });
  await app.press("id:trust-rules-export");
  await app.waitUntil(
    () => (app.clipboard() ?? "").includes("^echo RULE_$") && (app.clipboard() ?? "").includes('"version": 1'),
    { timeout: 5000 },
  );
  expect(app.clipboard()).not.toContain(".*");
  await app.waitUntil(() => app.shows("id:trust-toast"), { timeout: 5000 });
  expect(app.texts("id:trust-toast-text").join("")).toBe(
    "Rules exported to clipboard",
  );

  // Restore defaults clears every rule and confirms with a toast.
  await app.press("id:trust-rules-menu");
  await app.waitUntil(() => app.shows("id:trust-rules-restore"), { timeout: 5000 });
  await app.press("id:trust-rules-restore");
  await app.waitUntil(() => app.shows("id:trust-rules-empty"), { timeout: 5000 });
  expect(app.texts("id:trust-toast-text").join("")).toBe(
    "Default rules restored",
  );
});

test("block detail shows AI explanation, audit timeline, menu actions and compact layout", async () => {
  const app = await open("./TrustFixture.tsx", {
    ...DESKTOP,
    network: {
      [OLLAMA_CHAT]: () => ({
        body: { message: { content: "The container is not running." } },
      }),
    },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  await app.type(
    "id:terminal",
    `${fakeBlock("docker logs scanline-dev", "Error: container not running\\nexit status: 1", 1)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("exit status: 1")),
    { timeout: 5000 },
  );
  await app.wait(300);
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  await app.press("id:block-detail-open-1");
  await app.waitUntil(() => app.shows("id:block-detail-view"), { timeout: 5000 });
  expect(app.texts("id:block-detail-status").join("")).toContain("Failed");
  expect(app.texts("id:block-detail-origin").join("")).toContain("User input");
  expect(app.texts("id:block-detail-command").join("")).toBe(
    "docker logs scanline-dev",
  );
  expect(app.texts("id:block-detail-output").join("\n")).toContain(
    "Error: container not running",
  );
  expect(app.texts("id:block-detail-audit").join("\n")).toContain("Block created");
  expect(app.texts("id:block-detail-audit").join("\n")).toContain(
    "Local execution",
  );
  expect(app.texts("id:block-detail-audit").join("\n")).toContain("Exit code 1");

  // Unconfigured AI shows guidance, then Ollama explains this block only.
  expect(app.shows("id:block-detail-ai-hint")).toBe(true);
  await app.press("id:fixture-ollama");
  await app.press("id:block-detail-ai-generate");
  await app.waitUntil(() => app.shows("id:block-detail-ai"), { timeout: 5000 });
  expect(app.texts("id:block-detail-ai-text").join("")).toBe(
    "The container is not running.",
  );
  expect(app.texts("id:block-detail-ai-source").join("")).toContain(
    "this block only",
  );
  expect(app.texts("id:block-detail-ai-source").join("")).toContain(
    "Ollama local",
  );
  expect(app.texts("id:block-detail-audit").join("\n")).toContain(
    "AI explanation generated",
  );

  // Object menu: star, copy command, export, delete.
  await app.press("id:block-detail-menu");
  await app.waitUntil(() => app.shows("id:block-detail-star"), { timeout: 5000 });
  await app.press("id:block-detail-star");
  await app.waitUntil(() => app.shows("id:block-detail-starred"), { timeout: 5000 });
  await app.press("id:block-detail-menu");
  await app.waitUntil(() => app.shows("id:block-detail-copy"), { timeout: 5000 });
  await app.press("id:block-detail-copy");
  await app.waitUntil(
    () => app.clipboard() === "docker logs scanline-dev",
    { timeout: 5000 },
  );
  await app.press("id:block-detail-menu");
  await app.waitUntil(() => app.shows("id:block-detail-export"), { timeout: 5000 });
  await app.press("id:block-detail-export");
  await app.waitUntil(
    () => (app.clipboard() ?? "").includes("Error: container not running"),
    { timeout: 5000 },
  );

  // Compact window: the detail fills the window without overflow.
  await app.setViewport(560, 600);
  await app.waitUntil(
    () => (app.layout("id:block-detail-view")?.width ?? 0) <= 560,
    { timeout: 5000 },
  );
  const view = app.layout("id:block-detail-view")!;
  expect(view.x).toBeGreaterThanOrEqual(0);
  expect(view.x + view.width).toBeLessThanOrEqual(560);
  expect(view.y + view.height).toBeLessThanOrEqual(600);

  await app.press("id:block-detail-menu");
  await app.waitUntil(() => app.shows("id:block-detail-delete"), { timeout: 5000 });
  await app.press("id:block-detail-delete");
  await app.waitUntil(() => !app.shows("id:block-detail-view"), { timeout: 5000 });
  await app.waitUntil(() => !app.shows("id:block-card-1"), { timeout: 5000 });
});

test("trust views are localized in Chinese and approval fits a compact window", async () => {
  const app = await open("./TrustFixture.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });
  await app.wait(300);

  await app.press("id:fixture-approve-push");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  expect(app.texts("id:approval-title").join("")).toContain("执行审批");
  expect(app.texts("id:approval-source").join("")).toContain("依据任务");
  expect(app.texts("id:approval-command").join("")).toBe(
    "git push --force origin main",
  );
  expect(app.texts("id:approval-impact").join("")).toContain("不可撤回");
  expect(app.texts("id:approval-note").join("")).toContain("审计轨迹");
  expect(app.texts("id:status-approval").join("")).toContain("执行审批中");

  await app.setViewport(560, 600);
  await app.waitUntil(
    () => (app.layout("id:approval-card")?.width ?? 0) <= 560,
    { timeout: 5000 },
  );
  const card = app.layout("id:approval-card")!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(560);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(600);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });

  await app.press("id:fixture-rules");
  await app.waitUntil(() => app.shows("id:trust-rules-view"), { timeout: 5000 });
  expect(app.texts("id:trust-rules-title").join("")).toBe("信任规则");
  expect(app.texts("id:trust-rules-count").join("")).toBe("0 条");
  expect(texts(app)).toContain("白名单");
  await app.press("id:trust-rules-back");
  await app.waitUntil(() => !app.shows("id:trust-rules-view"), { timeout: 5000 });
});
