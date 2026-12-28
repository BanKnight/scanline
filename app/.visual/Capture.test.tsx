import { open, test } from "nsh/test";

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

async function cleanPrompt(app: Awaited<ReturnType<typeof open>>) {
  // Let the terminal mount and take keyboard focus before sending keys.
  await app.wait(300);
  // Use a clean prompt and title so the committed screenshots never carry
  // the builder's local user/host prompt; clear also drops login messages.
  await typeKeys(app, CLEAN_PROMPT);
  await app.waitUntil(
    () =>
      app.texts().some((text) => /^scanline\$\s*$/.test(text)) &&
      !app.texts().some((text) => text.includes("PROMPT_COMMAND")),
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
