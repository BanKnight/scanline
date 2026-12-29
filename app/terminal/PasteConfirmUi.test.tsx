import { expect, open, test } from "nsh/test";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);

test("multi-line paste asks first: Esc cancels, Enter confirms into the prompt", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    clipboard: `echo PASTE_ONE${NL}echo PASTE_TWO${NL}`,
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:terminal");

  await app.keyboard.press("mod+v");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(app.texts("id:paste-confirm-lines-terminal").join("")).toBe(
    "The clipboard has 3 lines. Paste them into the terminal?",
  );
  expect(app.texts("id:paste-confirm-first-terminal").join("")).toBe(
    "echo PASTE_ONE",
  );
  expect(app.texts().join("\n")).toContain("Paste multiple lines?");
  expect(app.texts().join("\n")).toContain("First line");

  // Esc cancels: nothing reaches the terminal.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.wait(300);
  expect(app.texts().some((text) => text.includes("PASTE_ONE"))).toBe(false);

  // Enter confirms: the paste is inserted (bracketed, so it waits for Enter).
  await app.keyboard.press("mod+v");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.keyboard.press("enter");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => app.texts().some((text) => text.endsWith("echo PASTE_TWO")),
    { timeout: 5000 },
  );
  expect(app.texts().some((text) => text.trim() === "PASTE_TWO")).toBe(false);

  await app.keyboard.press("enter");
  await app.waitUntil(
    () =>
      app.texts().some((text) => text.trim() === "PASTE_ONE") &&
      app.texts().some((text) => text.trim() === "PASTE_TWO"),
    { timeout: 5000 },
  );
});

test("right-click multi-line paste confirms in Chinese, cancel and buttons work, compact fits", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    clipboard: `echo RIGHT_ONE${NL}echo RIGHT_TWO`,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });

  await app.rightClick("id:terminal");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(app.texts("id:paste-confirm-lines-terminal").join("")).toBe(
    "剪贴板内容共 2 行，粘贴到终端？",
  );
  expect(app.texts("id:paste-confirm-first-terminal").join("")).toBe(
    "echo RIGHT_ONE",
  );
  expect(app.texts().join("\n")).toContain("粘贴多行内容？");
  expect(app.texts().join("\n")).toContain("首行");

  // Cancel button dismisses without pasting and keeps the terminal usable.
  await app.press("id:paste-cancel-terminal");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.wait(200);
  expect(app.texts().some((text) => text.includes("RIGHT_ONE"))).toBe(false);

  // Confirm button pastes; Enter in the terminal then runs both lines.
  await app.rightClick("id:terminal");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.press("id:paste-confirm-ok-terminal");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => app.texts().some((text) => text.endsWith("echo RIGHT_TWO")),
    { timeout: 5000 },
  );
  await app.keyboard.press("enter");
  await app.waitUntil(
    () =>
      app.texts().some((text) => text.trim() === "RIGHT_ONE") &&
      app.texts().some((text) => text.trim() === "RIGHT_TWO"),
    { timeout: 5000 },
  );

  // The confirmation card stays inside a compact window.
  await app.setViewport(560, 600);
  await app.waitUntil(
    () => app.shows("id:terminal") && app.layout("id:terminal")!.width <= 560,
    { timeout: 5000 },
  );
  await app.rightClick("id:terminal");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  const card = app.layout("id:paste-confirm-card-terminal")!;
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(560);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(600);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
});

test("single-line paste goes straight into the prompt without confirmation", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    clipboard: "echo SINGLE_LINE",
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:terminal");

  await app.keyboard.press("mod+v");
  await app.waitUntil(
    () => app.texts().some((text) => text.endsWith("echo SINGLE_LINE")),
    { timeout: 5000 },
  );
  expect(app.shows("id:paste-confirm-terminal")).toBe(false);
  await app.keyboard.press("enter");
  await app.waitUntil(
    () => app.texts().some((text) => text.trim() === "SINGLE_LINE"),
    { timeout: 5000 },
  );
});

test("paste confirmation preview strips bidi and zero-width characters", async () => {
  const bidi = String.fromCharCode(0x202e);
  const zeroWidth = String.fromCharCode(0x200b);
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    clipboard: `echo ${bidi}VISIBLE${zeroWidth}${NL}echo TWO`,
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:terminal");
  await app.keyboard.press("mod+v");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(app.texts("id:paste-confirm-first-terminal").join("")).toBe(
    "echo VISIBLE",
  );
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
});

test("search open blocks right-click paste and Enter does not confirm it", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    clipboard: `echo BLOCKED_ONE${NL}echo BLOCKED_TWO`,
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:terminal");
  await app.keyboard.press("mod+f");
  await app.waitUntil(() => app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });

  await app.rightClick("id:terminal");
  await app.wait(300);
  expect(app.shows("id:paste-confirm-terminal")).toBe(false);
  expect(app.shows("id:search-overlay-terminal")).toBe(true);

  // Enter stays with the search field/overlay, not a hidden paste dialog.
  await app.keyboard.press("enter");
  await app.wait(200);
  expect(app.shows("id:paste-confirm-terminal")).toBe(false);
  expect(app.texts().some((text) => text.includes("BLOCKED_ONE"))).toBe(false);

  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });
  await app.rightClick("id:terminal");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
});
