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
  // Let the terminal mount and take keyboard focus before sending keys.
  await app.wait(300);
  // Use a clean prompt and title so the committed screenshots never carry
  // the builder's local user/host prompt; clear also drops login messages.
  await typeKeys(
    app,
    "PS1='scanline$ ';PROMPT_COMMAND=;printf '\\033]0;Scanline\\007';clear\n",
  );
  await app.waitUntil(
    () =>
      app.texts().some((text) => /^scanline\$\s*$/.test(text)) &&
      !app.texts().some((text) => text.includes("PROMPT_COMMAND")),
    { timeout: 5000 },
  );
  await app.wait(200);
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
