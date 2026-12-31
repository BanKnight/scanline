import { expect, test } from "nsh/test";
import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const COMPACT = { width: 560, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);
const mark = (payload: string) => `\\033]${payload}\\007`;

function fakeBlock(command: string, output: string, code: number): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output.length > 0 ? `${output}\\r\\n` : ""}` +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

const texts = (app: Awaited<ReturnType<typeof open>>) => app.texts().join("\n");

test("activity rail switches views while keeping the terminal session alive", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  // Full-height 48px rail between caption bar and status bar, four items in
  // Tab Bar order with accessible names and selected state.
  const rail = app.layout("id:activity-rail");
  expect(rail).not.toBe(null);
  expect(rail!.x).toBe(0);
  expect(rail!.width).toBe(48);
  expect(rail!.y).toBe(36);
  expect(rail!.height).toBe(710 - 36 - 28);
  expect(app.shows("id:mobile-tab-bar")).toBe(false);
  expect(app.accessibility("id:rail-terminal")?.label).toBe("Terminal");
  expect(app.accessibility("id:rail-terminal")?.selected).toBe(true);
  expect(app.accessibility("id:rail-hosts")?.label).toBe("Hosts");
  expect(app.accessibility("id:rail-history")?.label).toBe("Block history");
  expect(app.accessibility("id:rail-settings")?.label).toBe("Settings");
  expect(app.accessibility("id:rail-history")?.selected).toBe(false);

  // Empty history is a guidance state, not an error.
  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-view"), { timeout: 5000 });
  expect(app.accessibility("id:rail-history")?.selected).toBe(true);
  expect(app.accessibility("id:rail-terminal")?.selected).toBe(false);
  expect(texts(app)).toContain("Block history");
  expect(app.texts("id:history-title").join("")).toBe("Block history");
  expect(app.texts("id:history-count").join("")).toBe(
    "0 blocks · 0 sessions",
  );
  expect(app.shows("id:history-empty")).toBe(true);
  expect(texts(app)).toContain("No commands captured yet");
  expect(app.texts("id:status-view").join("")).toBe("Block history");
  // Terminal keybindings are off outside the terminal view.
  await app.keyboard.press("mod+t");
  await app.wait(150);
  expect(app.shows("id:tab-badge-terminal")).toBe(false);

  // Capture a real OSC 133 block in the terminal, then return to history.
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
  await app.type("id:terminal", `${fakeBlock("echo RAIL_OK", "rail output", 0)}${NL}`);
  await app.waitUntil(() => app.texts().some((text) => text.includes("rail output")), {
    timeout: 5000,
  });
  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-card-terminal-1"), {
    timeout: 5000,
  });
  expect(app.texts("id:history-count").join("")).toBe(
    "1 blocks · 1 sessions",
  );
  expect(app.texts("id:history-card-title-terminal-1").join("")).toBe(
    "echo RAIL_OK",
  );
  expect(app.texts("id:history-cmd-terminal-1").join("")).toBe("echo RAIL_OK");
  expect(app.texts("id:history-out-terminal-1").join("")).toBe("rail output");
  expect(app.texts("id:history-stats-terminal-1").join("")).toContain("exit 0");

  // Search with no match shows the retrieval-empty state; clearing filters
  // brings the card back.
  await app.type("id:history-search", "nomatch");
  await app.waitUntil(() => app.shows("id:history-no-results"), {
    timeout: 5000,
  });
  await app.press("id:history-clear-filters");
  await app.waitUntil(() => app.shows("id:history-card-terminal-1"), {
    timeout: 5000,
  });
  await app.press("id:history-filter-err");
  await app.waitUntil(() => app.shows("id:history-no-results"), {
    timeout: 5000,
  });
  await app.press("id:history-filter-all");
  await app.waitUntil(() => app.shows("id:history-card-terminal-1"), {
    timeout: 5000,
  });

  // Card opens the block detail push view; the rail stays visible and the
  // active rail item pops back to the history root.
  await app.press("id:history-open-terminal-1");
  await app.waitUntil(() => app.shows("id:block-detail-view"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-detail-command").join("")).toBe("echo RAIL_OK");
  expect(app.texts("id:block-detail-output").join("")).toContain("rail output");
  expect(app.layout("id:activity-rail")?.width).toBe(48);
  await app.press("id:rail-history");
  await app.waitUntil(() => !app.shows("id:block-detail-view"), {
    timeout: 5000,
  });
  expect(app.shows("id:history-view")).toBe(true);
  // Reopen and use the back button, staying in history.
  await app.press("id:history-detail-terminal-1");
  await app.waitUntil(() => app.shows("id:block-detail-view"), {
    timeout: 5000,
  });
  await app.press("id:block-detail-back");
  await app.waitUntil(() => !app.shows("id:block-detail-view"), {
    timeout: 5000,
  });
  expect(app.shows("id:history-view")).toBe(true);

  // Typing while history is open must not leak into the hidden terminal.
  await app.type("id:history-search", "echo");
  expect(texts(app)).toContain("echo RAIL_OK");

  // Hosts: local vault library with hosts/keys segments.
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-view"), { timeout: 5000 });
  expect(app.texts("id:hosts-title").join("")).toBe("Hosts");
  await app.waitUntil(() => app.shows("id:hosts-empty"), { timeout: 5000 });
  expect(texts(app)).toContain("No hosts yet");
  expect(app.texts("id:status-view").join("")).toBe("Hosts");

  // Settings: dual-column layout (200px group nav + live group content).
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  expect(app.texts("id:settings-title").join("")).toBe("Settings");
  expect(texts(app)).toContain("scanline.toml");
  expect(app.layout("id:settings-nav-col")?.width).toBe(200);
  expect(app.layout("id:settings-nav-col")?.x).toBe(48);
  expect(app.texts("id:settings-group-title").join("")).toBe("Appearance");
  expect(app.accessibility("id:settings-nav-appearance")?.selected).toBe(true);
  expect(app.texts("id:settings-theme-value").join("")).toBe("Phosphor CRT");
  expect(app.texts("id:settings-scanlines-value").join("")).toBe("On");
  expect(app.shows("id:settings-ai-provider")).toBe(false);
  await app.press("id:settings-nav-terminal");
  await app.waitUntil(() => app.shows("id:settings-group-terminal"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-group-title").join("")).toBe("Terminal");
  expect(app.texts("id:settings-font-size-value").join("")).toBe("Default");
  expect(app.accessibility("id:settings-nav-terminal")?.selected).toBe(true);
  expect(app.accessibility("id:settings-nav-appearance")?.selected).toBe(false);
  await app.press("id:settings-nav-ai");
  await app.waitUntil(() => app.shows("id:settings-group-ai"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-group-title").join("")).toBe("AI");
  expect(app.texts("id:settings-ai-provider-value").join("")).toBe(
    "Not configured",
  );
  await app.press("id:settings-nav-config");
  await app.waitUntil(() => app.shows("id:settings-group-config"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-group-title").join("")).toBe("Configuration");
  expect(app.shows("id:settings-config-path")).toBe(true);
  expect(app.texts("id:status-view").join("")).toBe("Settings");

  // Esc returns to the terminal; the session and its output survived.
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
  expect(app.accessibility("id:rail-terminal")?.selected).toBe(true);
  expect(texts(app)).toContain("rail output");
  expect(texts(app)).toContain("Running");
  await app.type("id:terminal", `printf 'RAIL%s' 'ALIVE'${NL}`);
  await app.waitUntil(() => app.texts().some((text) => text.includes("RAILALIVE")), {
    timeout: 5000,
  });

  // The empty-state CTA pushes the new-host editor; its back returns to the
  // library, and the rail still returns to the terminal in one step.
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-empty-cta"), {
    timeout: 5000,
  });
  await app.press("id:hosts-empty-cta");
  await app.waitUntil(() => app.shows("id:host-edit-view"), {
    timeout: 5000,
  });
  await app.press("id:host-edit-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), {
    timeout: 5000,
  });
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
});

test("history session filter scopes blocks to one session", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
  await app.type("id:terminal", `${fakeBlock("echo ONE", "first out", 0)}${NL}`);
  await app.waitUntil(() => app.texts().some((text) => text.includes("first out")), {
    timeout: 5000,
  });
  await app.keyboard.press("mod+t");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  await app.type("id:terminal-2", `${fakeBlock("echo TWO", "second out", 0)}${NL}`);
  await app.waitUntil(() => app.texts().some((text) => text.includes("second out")), {
    timeout: 5000,
  });

  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-card-terminal-1"), {
    timeout: 5000,
  });
  expect(app.shows("id:history-card-terminal-2-1")).toBe(true);
  expect(app.texts("id:history-count").join("")).toBe("2 blocks · 2 sessions");

  await app.press("id:history-session-filter");
  await app.waitUntil(() => app.shows("id:history-session-option-terminal-2"), {
    timeout: 5000,
  });
  const sessionName = app
    .texts("id:history-session-option-terminal-2")
    .join("")
    .trim();
  expect(sessionName.length).toBeGreaterThan(0);
  await app.press("id:history-session-option-terminal-2");
  await app.waitUntil(() => !app.shows("id:history-card-terminal-1"), {
    timeout: 5000,
  });
  expect(app.shows("id:history-card-terminal-2-1")).toBe(true);
  expect(app.texts("id:history-session-label").join("")).toBe(sessionName);

  await app.press("id:history-session-filter");
  await app.waitUntil(() => app.shows("id:history-session-all"), {
    timeout: 5000,
  });
  await app.press("id:history-session-all");
  await app.waitUntil(() => app.shows("id:history-card-terminal-1"), {
    timeout: 5000,
  });
  expect(app.shows("id:history-card-terminal-2-1")).toBe(true);
});

test("rail views fit the compact window", async () => {
  const app = await open("./../App.tsx", COMPACT);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
  expect(app.layout("id:activity-rail")?.width).toBe(48);

  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-view"), { timeout: 5000 });
  const history = app.layout("id:history-view");
  expect(history).not.toBe(null);
  expect(history!.x).toBe(48);
  expect(history!.width).toBe(560 - 48);
  expect(app.layout("id:history-search")?.width).toBeGreaterThan(100);

  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  const settings = app.layout("id:settings-view");
  expect(settings!.x).toBe(48);
  expect(settings!.width).toBe(560 - 48);
  expect(app.texts("id:settings-note").join("")).toContain("scanline.toml");
});

test("rail and destinations are localized in zh-CN", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 15000 });
  expect(app.accessibility("id:rail-hosts")?.label).toBe("主机库");
  expect(app.accessibility("id:rail-history")?.label).toBe("块历史");
  expect(app.accessibility("id:rail-settings")?.label).toBe("设置");

  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-view"), { timeout: 5000 });
  expect(app.texts("id:history-title").join("")).toBe("块历史");
  expect(texts(app)).toContain("还没有捕获到命令块");

  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-view"), { timeout: 5000 });
  expect(app.texts("id:hosts-title").join("")).toBe("主机库");
  await app.waitUntil(() => app.shows("id:hosts-empty"), { timeout: 5000 });
  expect(texts(app)).toContain("还没有主机");

  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  expect(app.texts("id:settings-title").join("")).toBe("设置");
  expect(app.texts("id:settings-group-title").join("")).toBe("外观");
  expect(app.accessibility("id:settings-nav-ai")?.label).toBe("AI");
  expect(app.accessibility("id:settings-nav-terminal")?.label).toBe("终端");
  expect(app.texts("id:settings-theme-value").join("")).toBe("Phosphor CRT");
  expect(app.texts("id:settings-scanlines-value").join("")).toBe("开");
});
