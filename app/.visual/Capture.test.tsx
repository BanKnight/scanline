import { expect, open, test } from "nsh/test";

import { generateSshKey } from "../vault/sshKey";

// Run only for refreshing docs/screenshots/ (see docs/screenshots/README.md):
//   . "$HOME/.cargo/env" && xvfb-run -a nsh test .visual/Capture.test.tsx --target linux --headless
// Hidden directory: plain `nsh test` does not discover it, and headless runs draw no picture.

interface Shot {
  file: string;
  width: number;
  height: number;
  colorScheme: "light" | "dark";
  locale: string;
  entry?: string;
}

// Printable characters that need Shift on a US keyboard. `keyboard.press`
// sends hardware keys to the focused terminal; `type` would press the
// terminal's middle, which on GTK lands on a prompt row.
const SHIFTED: Record<string, string> = {
  "!": "shift+1",
  "@": "shift+2",
  "#": "shift+3",
  "$": "shift+4",
  "%": "shift+5",
  "^": "shift+6",
  "&": "shift+7",
  "*": "shift+8",
  "(": "shift+9",
  ")": "shift+0",
  "_": "shift+minus",
  "+": "shift+equal",
  "{": "shift+[",
  "}": "shift+]",
  "|": "shift+\\",
  ":": "shift+;",
  "\"": "shift+'",
  "<": "shift+comma",
  ">": "shift+period",
  "?": "shift+/",
  "~": "shift+`",
};

async function typeKeys(
  app: Awaited<ReturnType<typeof open>>,
  text: string,
) {
  for (const char of text) {
    if (char === "\n") {
      await app.keyboard.press("enter");
    } else if (char === " ") {
      await app.keyboard.press("space");
    } else if (/^[A-Z]$/.test(char)) {
      await app.keyboard.press(`shift+${char.toLowerCase()}`);
    } else {
      await app.keyboard.press(SHIFTED[char] ?? char);
    }
  }
}

const CLEAN_PROMPT =
  "PS1='scanline$ ';PROMPT_COMMAND=;printf '\\033]0;Scanline\\007';clear\n";

async function cleanPrompt(
  app: Awaited<ReturnType<typeof open>>,
  keepIntegration = false,
  panel = "",
) {
  // Let the terminal mount and take keyboard focus before sending keys.
  await app.wait(300);
  // Use a clean prompt and title so the committed screenshots never carry
  // the builder's local user/host prompt; clear also drops login messages.
  // Keeping PROMPT_COMMAND preserves OSC 133 block integration for flows
  // that gate on an idle shell prompt (approval).
  const script = keepIntegration
    ? "PS1='scanline$ ';printf '\\033]0;Scanline\\007';clear\n"
    : CLEAN_PROMPT;
  await typeKeys(app, script);
  const selector = panel === "" ? null : `id:${panel}`;
  await app.waitUntil(
    () =>
      app.texts(selector).some((text) => /^scanline\$\s*$/.test(text)) &&
      !app.texts(selector).some((text) => text.includes("PROMPT_COMMAND")),
    { timeout: 5000 },
  );
  await app.wait(200);
}

async function captureShot(shot: Shot) {
  const app = await open(shot.entry ?? "../App.tsx", {
    width: shot.width,
    height: shot.height,
    colorScheme: shot.colorScheme,
    locale: shot.locale,
    localeSettings: { languages: [shot.locale] },
  });
  const isZh = shot.locale === "zh-CN";
  const running = isZh ? "运行中" : "Running";
  await app.waitUntil(() => app.texts().includes(running), { timeout: 15000 });
  await cleanPrompt(app);
  await app.screenshot(`../docs/screenshots/${shot.file}`);
}

test(
  "refreshes docs/screenshots/current-*.png",
  async () => {
    await captureShot({
      file: "current-light.png",
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
    });
    await captureShot({
      file: "current-dark.png",
      width: 1240,
      height: 710,
      colorScheme: "dark",
      locale: "en-US",
    });
    await captureShot({
      file: "current-compact.png",
      width: 560,
      height: 600,
      colorScheme: "light",
      locale: "en-US",
    });
    await captureShot({
      file: "current-zh-CN.png",
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "zh-CN",
    });
    await captureShot({
      file: "current-amber.png",
      entry: "./AmberApp.tsx",
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
    });
    await captureShot({
      file: "current-ice.png",
      entry: "./IceApp.tsx",
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
    });
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-split.png",
  async () => {
    const app = await open("../App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    // A second tab in the focused pane, with a clean prompt too.
    await app.keyboard.press("mod+t");
    await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
    await cleanPrompt(app);
    // Split the focused pane right: the left pane keeps two tabs, the right
    // pane gets the new session and the focus ring.
    await app.keyboard.press("mod+\\");
    await app.waitUntil(() => app.shows("id:terminal-3"), { timeout: 5000 });
    await cleanPrompt(app);
    await app.screenshot("../docs/screenshots/current-split.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-search.png",
  async () => {
    const app = await open("../App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    // Print three matching lines without the query itself in the command.
    await typeKeys(
      app,
      `Q=health; echo "\${Q}check ok 1"; echo "\${Q}check ok 2"; echo "\${Q}check ok 3"\n`,
    );
    await app.waitUntil(
      () => app.texts().some((text) => text.includes("healthcheck ok 3")),
      { timeout: 8000 },
    );
    await app.wait(200);
    await app.keyboard.press("mod+f");
    await app.waitUntil(() => app.shows("id:search-overlay-terminal"), {
      timeout: 5000,
    });
    await typeKeys(app, "healthcheck");
    await app.waitUntil(
      () => app.texts("id:search-count-terminal").join("") === "1/3",
      { timeout: 5000 },
    );
    await app.wait(150);
    await app.screenshot("../docs/screenshots/current-search.png");
  },
  120_000,
);

function fakeBlock(command: string, output: string, code: number): string {
  return (
    `printf "\\033]133;A\\007$ \\033]133;B\\007${command}\\r\\n` +
    `\\033]133;C\\007${output}\\r\\n\\033]133;D;${code}\\007"\n`
  );
}

test(
  "refreshes docs/screenshots/current-blocks.png",
  async () => {
    const app = await open("../App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await typeKeys(app, fakeBlock("git pull --ff-only", "Already up to date.", 0));
    await typeKeys(
      app,
      fakeBlock(
        "cargo test --release",
        "error: cannot find value x in this scope\\r\\nwarning: unused variable\\r\\nnote: see help",
        101,
      ),
    );
    await typeKeys(app, fakeBlock("git status", "On branch main\\r\\nnothing to commit", 0));
    await typeKeys(app, fakeBlock("docker logs --tail 20 api", "listening on :8080\\r\\nready", 0));
    await typeKeys(app, fakeBlock("cargo build", "Finished dev profile in 2.1s", 0));
    await typeKeys(app, "clear\n");
    await app.wait(300);
    await app.press("id:blocks-toggle-terminal");
    await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-blocks.png");
  },
  300_000,
);

test(
  "refreshes docs/screenshots/current-history.png and current-settings.png",
  async () => {
    const app = await open("../App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await typeKeys(app, fakeBlock("git pull --ff-only", "Already up to date.", 0));
    await typeKeys(
      app,
      fakeBlock("cargo test --release", "error: cannot find value x in this scope", 101),
    );
    await typeKeys(app, fakeBlock("git status", "On branch main\\r\\nnothing to commit", 0));
    await typeKeys(app, "clear\n");
    await app.wait(300);
    await app.press("id:rail-history");
    await app.waitUntil(() => app.shows("id:history-card-terminal-3"), {
      timeout: 5000,
    });
    // Drop the cleanPrompt block (id 1) so the screenshot shows only the three
    // demo commands, matching the README.
    await app.press("id:history-detail-terminal-1");
    await app.waitUntil(() => app.shows("id:block-detail-view"), {
      timeout: 5000,
    });
    await app.press("id:block-detail-menu");
    await app.waitUntil(() => app.shows("id:block-detail-delete"), {
      timeout: 5000,
    });
    await app.press("id:block-detail-delete");
    await app.waitUntil(() => !app.shows("id:history-card-terminal-1"), {
      timeout: 5000,
    });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-history.png");
    await app.press("id:rail-settings");
    await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-settings.png");
  },
  300_000,
);

test(
  "refreshes docs/screenshots/current-settings-plugin.png",
  async () => {
    const app = await open("./PluginSettingsApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.press("id:rail-settings");
    await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
    await app.press("id:settings-nav-plugin");
    await app.waitUntil(() => app.shows("id:settings-group-plugin-settings"), {
      timeout: 5000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-settings-plugin.png");
  },
  300_000,
);

test(
  "refreshes docs/screenshots/current-settings-about.png",
  async () => {
    const app = await open("./SettingsAboutApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
    await app.press("id:rail-settings");
    await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
    await app.press("id:settings-nav-about");
    await app.waitUntil(() => app.shows("id:settings-about-brand"), {
      timeout: 5000,
    });
    await app.scroll("id:settings-body", 600);
    await app.wait(150);
    await app.press("id:settings-about-export-composition");
    await app.waitUntil(() => app.shows("id:settings-about-action-status"), {
      timeout: 5000,
    });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-settings-about.png");
  },
  300_000,
);

test(
  "refreshes docs/screenshots/current-paste-confirm.png",
  async () => {
    const app = await open("../App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
      clipboard: "git pull --ff-only\ngit status\nnpm run build",
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.keyboard.press("mod+v");
    await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
      timeout: 5000,
    });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-paste-confirm.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-palette.png",
  async () => {
    const app = await open("./M3App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.keyboard.press("mod+k");
    await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-palette.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-palette-search.png",
  async () => {
    // PaletteSearchApp uses `/bin/sh` (dash) so bash's OSC 133 integration rc
    // does not record a startup block with the builder's prompt; the only
    // block in this shot is the deterministic fake below.
    const app = await open("./PaletteSearchApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    const setTitle = (title: string) =>
      `printf '\\033]0;${title}\\007'\n`;
    await typeKeys(app, setTitle("Deploy staging"));
    await app.waitUntil(
      () => app.texts().some((text) => text === "Deploy staging"),
      { timeout: 5000 },
    );
    await app.keyboard.press("mod+t");
    await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
    await cleanPrompt(app, false, "terminal-2");
    await typeKeys(app, setTitle("Tail logs"));
    await app.waitUntil(
      () => app.texts().some((text) => text === "Tail logs"),
      { timeout: 5000 },
    );
    // A deterministic captured block matching "tail" (its command is in the
    // palette search fields, its preview is the output); clear it off screen.
    await typeKeys(app, fakeBlock("tail -n 50 app.log", "GET /health 200", 0));
    await typeKeys(app, "clear\n");
    await app.wait(300);
    await app.keyboard.press("mod+k");
    await app.waitUntil(() => app.shows("id:palette"), { timeout: 5000 });
    await typeKeys(app, "tail");
    await app.waitUntil(() => app.shows("id:palette-row-tab-terminal-2"), {
      timeout: 5000,
    });
    await app.waitUntil(() => app.shows("id:palette-row-block-1"), {
      timeout: 5000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-palette-search.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-ghost.png",
  async () => {
    const app = await open("./M3App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    // Keep the shell integration's PROMPT_COMMAND so command blocks finish
    // (a running block suppresses ghost suggestions), while making the prompt
    // clean for the committed screenshot.
    await app.wait(300);
    await typeKeys(
      app,
      "PS1='scanline$ ';printf '\\033]0;Scanline\\007';clear\n",
    );
    await app.waitUntil(
      () =>
        app.texts().some((text) => /^scanline\$\s*$/.test(text)) &&
        !app.texts().some((text) => text.includes("PROMPT_COMMAND")),
      { timeout: 5000 },
    );
    await app.wait(200);
    await typeKeys(app, "echo scanline-completion\n");
    await app.waitUntil(
      () =>
        app.texts().some(
          (text) => text.includes("scanline-completion") && !text.includes("echo"),
        ),
      { timeout: 5000 },
    );
    await typeKeys(app, "echo scan");
    await app.waitUntil(() => app.shows("id:ghost-terminal"), { timeout: 5000 });
    expect(app.texts("id:ghost-suffix-terminal").join("")).toBe(
      "line-completion",
    );
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-ghost.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-ai-explain.png",
  async () => {
    const app = await open("./M3App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
      network: {
        "POST http://localhost:11434/api/chat": {
          body: {
            message: {
              content:
                "The test suite failed because the assertion expected exit status 0, but the command returned exit code 101. Check the failing test named in the output, then rerun just that test after fixing the reported error.",
            },
          },
        },
      },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await typeKeys(
      app,
      fakeBlock("git pull --ff-only", "Already up to date.", 0),
    );
    await typeKeys(
      app,
      fakeBlock("git status", "On branch main\\r\\nnothing to commit", 0),
    );
    await typeKeys(
      app,
      fakeBlock("cargo build", "Finished dev profile in 2.1s", 0),
    );
    await typeKeys(
      app,
      fakeBlock(
        "cargo test --release",
        "error: cannot find value x in this scope\\r\\nwarning: unused variable",
        101,
      ),
    );
    await typeKeys(app, "clear\n");
    await app.wait(300);
    expect(app.texts().some((text) => text.includes("133;A"))).toBe(false);
    await app.press("id:blocks-toggle-terminal");
    await app.waitUntil(() => app.shows("id:block-explain-5"), { timeout: 5000 });
    await app.press("id:block-explain-5");
    await app.waitUntil(() => app.shows("id:block-explain-text-5"), {
      timeout: 8000,
    });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-ai-explain.png");
  },
  180_000,
);

test(
  "refreshes docs/screenshots/current-trust-approval.png",
  async () => {
    const app = await open("./ApprovalApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:approval-overlay"), {
      timeout: 10000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-trust-approval.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-trust-rule-approval.png",
  async () => {
    const app = await open("./TrustRuleApprovalApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
      timeout: 10000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-trust-rule-approval.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-trust-rule-removal.png",
  async () => {
    const app = await open("./TrustRuleRemovalApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:rule-approval-overlay"), {
      timeout: 10000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-trust-rule-removal.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-terminal-write.png",
  async () => {
    const app = await open("./TerminalWriteApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:terminal-write-overlay"), {
      timeout: 10000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-terminal-write.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-session-close.png",
  async () => {
    const app = await open("./SessionCloseApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:session-close-overlay"), {
      timeout: 10000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-session-close.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-block-delete.png",
  async () => {
    const app = await open("./BlockDeleteApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:block-delete-overlay"), {
      timeout: 15000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-block-delete.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-close-confirm.png",
  async () => {
    const app = await open("./CloseConfirmApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await typeKeys(app, "sleep 30\n");
    await app.waitUntil(() => app.shows("id:close-confirm-overlay"), {
      timeout: 15000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-close-confirm.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-ai-explain-request.png",
  async () => {
    const app = await open("./AiExplainApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:ai-explain-overlay"), {
      timeout: 15000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-ai-explain-request.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-transport-rule-request.png",
  async () => {
    const app = await open("./TransportRuleApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:transport-rule-overlay"), {
      timeout: 15000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-transport-rule-request.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-trust-rules.png",
  async () => {
    const app = await open("./TrustRulesApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.waitUntil(() => app.shows("id:trust-rules-view"), {
      timeout: 10000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-trust-rules.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-block-detail.png",
  async () => {
    const app = await open("./M3App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
      network: {
        "POST http://localhost:11434/api/chat": {
          body: {
            message: {
              content:
                "The container scanline-dev is not running, so docker logs cannot read its output. Check docker ps -a for its state, then start the service or inspect the container that was recreated.",
            },
          },
        },
      },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await typeKeys(
      app,
      fakeBlock("git pull --ff-only", "Already up to date.", 0),
    );
    await typeKeys(app, fakeBlock("git status", "On branch main\\r\\nnothing to commit", 0));
    await typeKeys(
      app,
      fakeBlock(
        "docker logs scanline-dev",
        "Error response from daemon: container scanline-dev is not running\\r\\nexit status: 1",
        1,
      ),
    );
    await typeKeys(app, "clear\n");
    await app.wait(300);
    await app.press("id:blocks-toggle-terminal");
    await app.waitUntil(() => app.shows("id:block-detail-open-4"), { timeout: 5000 });
    await app.press("id:block-detail-open-4");
    await app.waitUntil(() => app.shows("id:block-detail-view"), { timeout: 5000 });
    await app.waitUntil(
      () => app.texts("id:block-detail-command").join("") === "docker logs scanline-dev",
      { timeout: 5000 },
    );
    await app.press("id:block-detail-ai-generate");
    await app.waitUntil(() => app.shows("id:block-detail-ai"), { timeout: 8000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-block-detail.png");
  },
  180_000,
);

test(
  "refreshes docs/screenshots/current-agent-pane.png",
  async () => {
    const app = await open("./AgentPaneApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:agent-approval-card"), {
      timeout: 10000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-agent-pane.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-agent-radar.png",
  async () => {
    const app = await open("./AgentRadarApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app, true);
    await app.waitUntil(() => app.shows("id:agent-radar"), {
      timeout: 10000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-agent-radar.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-hosts.png, current-host-edit.png, current-keys.png, current-key-detail.png",
  async () => {
    const app = await open("./HostsApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.press("id:rail-hosts");
    await app.waitUntil(() => app.shows("id:host-row-h-web"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-hosts.png");
    await app.press("id:host-open-h-web");
    await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-host-edit.png");
    await app.press("id:host-edit-back");
    await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
    await app.press("id:hosts-tab-keys");
    await app.waitUntil(() => app.shows("id:key-row-k-deploy"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-keys.png");
    await app.press("id:key-row-k-deploy");
    await app.waitUntil(() => app.shows("id:key-detail-view"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-key-detail.png");
  },
  300_000,
);

test(
  "refreshes docs/screenshots/current-import-key.png",
  async () => {
    const pair = await generateSshKey("ed25519");
    const app = await open("./HostsApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.press("id:rail-hosts");
    await app.waitUntil(() => app.shows("id:host-row-h-web"), { timeout: 5000 });
    await app.press("id:hosts-tab-keys");
    await app.waitUntil(() => app.shows("id:key-row-k-deploy"), { timeout: 5000 });
    app.onPick(() => [
      { name: "id_import", data: new TextEncoder().encode(pair.privateKey) },
    ]);
    await app.press("id:hosts-plus-menu");
    await app.waitUntil(() => app.shows("id:hosts-menu-import-key"), {
      timeout: 5000,
    });
    await app.press("id:hosts-menu-import-key");
    await app.waitUntil(() => app.shows("id:import-key-view"), { timeout: 5000 });
    await app.press("id:import-key-choose");
    await app.waitUntil(() => app.shows("id:import-key-file-meta"), {
      timeout: 5000,
    });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-import-key.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-agent-keys.png",
  async () => {
    const app = await open("./HostsApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.press("id:rail-hosts");
    await app.waitUntil(() => app.shows("id:host-row-h-web"), { timeout: 5000 });
    await app.press("id:hosts-tab-keys");
    await app.waitUntil(() => app.shows("id:key-row-k-deploy"), { timeout: 5000 });
    await app.press("id:hosts-plus-menu");
    await app.waitUntil(() => app.shows("id:hosts-menu-agent-key"), {
      timeout: 5000,
    });
    await app.press("id:hosts-menu-agent-key");
    await app.waitUntil(() => app.shows("id:agent-keys-view"), {
      timeout: 5000,
    });
    await app.waitUntil(() => app.shows("id:agent-key-row-1"), {
      timeout: 5000,
    });
    await app.press("id:agent-key-reference-0");
    await app.waitUntil(() => app.shows("id:agent-key-referenced-0"), {
      timeout: 5000,
    });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-agent-keys.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-host-credential.png and current-host-key.png",
  async () => {
    const app = await open("./HostOverlayApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.press("id:rail-hosts");
    await app.waitUntil(() => app.shows("id:host-row-h-shell"), { timeout: 5000 });
    await app.press("id:host-connect-h-shell");
    await app.waitUntil(() => app.shows("id:host-credential-card"), {
      timeout: 5000,
    });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-host-credential.png");
    await app.type("id:host-credential-input", "s3cret");
    await app.press("id:host-credential-submit");
    await app.waitUntil(() => app.shows("id:host-key-card"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-host-key.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-host-import.png and current-identity.png",
  async () => {
    const app = await open("./HostsApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.press("id:rail-hosts");
    await app.waitUntil(() => app.shows("id:host-row-h-web"), { timeout: 5000 });
    await app.press("id:hosts-import");
    await app.waitUntil(() => app.shows("id:host-import-view"), { timeout: 5000 });
    await app.waitUntil(() => app.shows("id:host-import-row-0"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-host-import.png");
    await app.press("id:host-import-back");
    await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
    await app.press("id:hosts-tab-keys");
    await app.waitUntil(() => app.shows("id:identity-row-i-deploy"), { timeout: 5000 });
    await app.press("id:identity-row-i-deploy");
    await app.waitUntil(() => app.shows("id:identity-view"), { timeout: 5000 });
    await app.wait(200);
    await app.screenshot("../docs/screenshots/current-identity.png");
  },
  120_000,
);

test(
  "refreshes docs/screenshots/current-tunnel.png and current-tunnel-form.png",
  async () => {
    const app = await open("./TunnelApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.press("id:rail-hosts");
    await app.waitUntil(() => app.shows("id:host-row-h-bastion"), { timeout: 5000 });
    await app.press("id:host-connect-menu-h-bastion");
    await app.waitUntil(() => app.shows("id:host-connect-tunnel-h-bastion"), {
      timeout: 5000,
    });
    await app.press("id:host-connect-tunnel-h-bastion");
    await app.waitUntil(() => app.shows("id:host-credential-card"), {
      timeout: 5000,
    });
    await app.type("id:host-credential-input", "s3cret");
    await app.press("id:host-credential-submit");
    await app.waitUntil(() => app.shows("id:tunnel-banner"), { timeout: 8000 });
    await app.waitUntil(() => app.shows("id:tunnel-rule-row-r-local"), {
      timeout: 5000,
    });
    await app.waitUntil(
      () => app.texts("id:tunnel-traffic").join("") === "↑ 120 MB · ↓ 340 MB",
      { timeout: 6000 },
    );
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-tunnel.png");
    await app.press("id:tunnel-new-rule");
    await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-tunnel-form.png");
  },
  180_000,
);

test(
  "refreshes docs/screenshots/current-sftp.png, current-sftp-dual.png and current-sftp-conflict.png",
  async () => {
    const app = await open("./SftpApp.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await cleanPrompt(app);
    await app.press("id:rail-hosts");
    await app.waitUntil(() => app.shows("id:host-row-h-deploy"), {
      timeout: 5000,
    });
    await app.press("id:host-connect-menu-h-deploy");
    await app.waitUntil(() => app.shows("id:host-connect-sftp-h-deploy"), {
      timeout: 5000,
    });
    await app.press("id:host-connect-sftp-h-deploy");
    await app.waitUntil(() => app.shows("id:host-credential-card"), {
      timeout: 5000,
    });
    await app.type("id:host-credential-input", "s3cret");
    await app.press("id:host-credential-submit");
    await app.waitUntil(() => app.shows("id:sftp-remote-row-dist.tar.gz"), {
      timeout: 8000,
    });
    expect(app.texts("id:sftp-remote-label").join("")).toBe(
      "deploy@prod:/srv/app",
    );
    // A finished download row.
    await app.press("id:sftp-remote-row-app.py");
    await app.press("id:sftp-download");
    await app.waitUntil(
      () => app.texts("id:sftp-queue").join("\n").includes("Done"),
      { timeout: 8000 },
    );
    // Select dist.tar.gz, upload the local copy, answer the conflict with
    // Replace: the upload then holds at 45% so the live queue row is visible.
    await app.press("id:sftp-remote-row-dist.tar.gz");
    app.onPick(() => [
      { name: "dist.tar.gz", data: new Uint8Array(19_293_542) },
    ]);
    await app.press("id:sftp-upload");
    await app.waitUntil(() => app.shows("id:sftp-conflict-card"), {
      timeout: 8000,
    });
    await app.press("id:sftp-conflict-replace");
    await app.waitUntil(
      () => app.texts("id:sftp-queue").join("\n").includes("45%"),
      { timeout: 20000 },
    );
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-sftp.png");
    // Dual pane: select the local dist.tar.gz, capture while the upload holds.
    await app.press("id:sftp-toggle-dual");
    await app.waitUntil(() => app.shows("id:sftp-dual-body"), { timeout: 5000 });
    await app.waitUntil(() => app.shows("id:sftp-local-row-dist.tar.gz"), {
      timeout: 5000,
    });
    await app.press("id:sftp-local-row-dist.tar.gz");
    await app.waitUntil(
      () => app.accessibility("id:sftp-transfer-upload")?.disabled === false,
      { timeout: 5000 },
    );
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-sftp-dual.png");
    // Upload the selected local file into /srv/app: the name exists, so once
    // the held upload finishes the conflict card opens.
    await app.press("id:sftp-transfer-upload");
    await app.waitUntil(() => app.shows("id:sftp-conflict-card"), {
      timeout: 30000,
    });
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-sftp-conflict.png");
    await app.press("id:sftp-conflict-skip");
  },
  240_000,
);

test(
  "refreshes docs/screenshots/current-theme-editor.png",
  async () => {
    const app = await open("../App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
    await app.press("id:rail-settings");
    await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
    await app.press("id:settings-theme-create");
    await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
    await app.clear("id:theme-editor-name");
    await app.type("id:theme-editor-name", "Harbor Dusk");
    await app.clear("id:theme-editor-color-0");
    await app.type("id:theme-editor-color-0", "#0B1B26");
    await app.clear("id:theme-editor-color-2");
    await app.type("id:theme-editor-color-2", "#3FD0A0");
    await app.wait(250);
    await app.screenshot("../docs/screenshots/current-theme-editor.png");
  },
  120_000,
);
