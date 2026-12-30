import { expect, test } from "nsh/test";
import { open } from "./testSupport";

import {
  EXTRA_TOUCH_KEYS,
  keybarSequence,
  TOUCH_KEYS,
  TOUCH_KEY_DEFS,
  touchKeysFor,
} from "./MobileKeyBar";
import { TerminalWorkspace } from "./workspace";

const NL = String.fromCharCode(10);
const BS = String.fromCharCode(92);
const ESC = String.fromCharCode(27);
const mark = (payload: string) => `\\033]${payload}\\007`;

const ANDROID = {
  platform: "android" as const,
  locale: "en-US",
  localeSettings: { languages: ["en-US"] },
};

const ANDROID_ZH = {
  platform: "android" as const,
  locale: "zh-CN",
  localeSettings: { languages: ["zh-CN"] },
};

function fakeBlock(command: string, output: string, code: number): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output.length > 0 ? `${output}\\r\\n` : ""}` +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

function setTitle(title: string): string {
  // A plain prompt stops the shell's PS1 from overwriting the title after
  // the command returns.
  return `PS1='$ '; printf '${BS}033]0;${title}${BS}007'${NL}`;
}

function keybarRowOrder(app: Awaited<ReturnType<typeof open>>): string[] {
  const order: string[] = [];
  const visit = (nodes: ReturnType<typeof app.layoutTree>) => {
    for (const node of nodes) {
      if (node.testID?.startsWith("keybar-row-")) order.push(node.testID);
      visit(node.children);
    }
  };
  visit(app.layoutTree());
  return order;
}

test("touch key bar maps keys and the sticky Ctrl modifier to bytes", () => {
  const plain: Record<string, string> = {
    esc: ESC,
    ctrl: "",
    tab: "\t",
    left: `${ESC}[D`,
    up: `${ESC}[A`,
    down: `${ESC}[B`,
    right: `${ESC}[C`,
    minus: "-",
    pipe: "|",
  };
  const ctrl: Record<string, string> = {
    esc: ESC,
    ctrl: "",
    tab: "\t",
    left: `${ESC}[1;5D`,
    up: `${ESC}[1;5A`,
    down: `${ESC}[1;5B`,
    right: `${ESC}[1;5C`,
    minus: "\x1f",
    pipe: "\x1c",
    h: "\x08",
    j: "\x0a",
    k: "\x0b",
    l: "\x0c",
    colon: ":",
    slash: "\x1f",
    home: `${ESC}[1;5H`,
    end: `${ESC}[1;5F`,
    pgup: `${ESC}[5;5~`,
    pgdn: `${ESC}[6;5~`,
  };
  const extraPlain: Record<string, string> = {
    h: "h",
    j: "j",
    k: "k",
    l: "l",
    colon: ":",
    slash: "/",
    home: `${ESC}[H`,
    end: `${ESC}[F`,
    pgup: `${ESC}[5~`,
    pgdn: `${ESC}[6~`,
  };
  expect(TOUCH_KEYS.length).toBe(9);
  expect(TOUCH_KEY_DEFS.length).toBe(19);
  for (const key of TOUCH_KEYS) {
    expect(keybarSequence(key.id, false)).toBe(plain[key.id]);
    expect(keybarSequence(key.id, true)).toBe(ctrl[key.id]);
  }
  for (const key of EXTRA_TOUCH_KEYS) {
    expect(keybarSequence(key.id, false)).toBe(extraPlain[key.id]);
    expect(keybarSequence(key.id, true)).toBe(ctrl[key.id]);
  }
});

test("sendTouchKey sends bytes only from the live terminal view", () => {
  const workspace = new TerminalWorkspace({ trustPersistence: null });
  const session = workspace.activeSession();
  expect(session).not.toBe(null);
  const sent: string[] = [];
  session!.userInput = (data: string) => {
    sent.push(data);
    return { submitted: "", changed: false, foreground: true };
  };
  expect(workspace.sendTouchKey(`${ESC}[A`)).toBe(true);
  expect(sent).toEqual([`${ESC}[A`]);

  // Overlays and other destinations own the input, matching the terminal's
  // own gating; nothing reaches the session.
  workspace.view.set("settings");
  expect(workspace.sendTouchKey("x")).toBe(false);
  workspace.view.set("terminal");
  workspace.paletteOpen.set(true);
  expect(workspace.sendTouchKey("x")).toBe(false);
  workspace.paletteOpen.set(false);
  workspace.blockDetail.set({ panelId: "terminal", blockId: 1 });
  expect(workspace.sendTouchKey("x")).toBe(false);
  workspace.blockDetail.set(null);
  expect(sent.length).toBe(1);
  workspace.dispose();
});

test("android container swaps the rail for the §7.6 chrome", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  // Same destinations, icons and order as the desktop rail, in a bottom bar.
  expect(app.shows("id:activity-rail")).toBe(false);
  expect(app.shows("id:mobile-tab-bar")).toBe(true);
  const appbar = app.layout("id:mobile-appbar");
  expect(appbar).not.toBe(null);
  expect(appbar!.x).toBe(0);
  expect(appbar!.y).toBe(0);
  expect(appbar!.width).toBe(390);
  expect(appbar!.height).toBe(56);
  expect(app.accessibility("id:mobile-appbar")?.label).toBe("App bar");
  expect(app.texts("id:mobile-appbar-title").join("").length).toBeGreaterThan(0);

  const bar = app.layout("id:mobile-tab-bar");
  expect(bar).not.toBe(null);
  expect(bar!.width).toBe(390);
  expect(bar!.height).toBe(64);
  // The bottom Tab Bar sits at the bottom edge, under the 28px status bar.
  expect(bar!.y).toBe(844 - 64);

  expect(app.accessibility("id:rail-terminal")?.label).toBe("Terminal");
  expect(app.accessibility("id:rail-hosts")?.label).toBe("Hosts");
  expect(app.accessibility("id:rail-history")?.label).toBe("Block history");
  expect(app.accessibility("id:rail-settings")?.label).toBe("Settings");
  expect(app.accessibility("id:rail-terminal")?.selected).toBe(true);
  expect(app.texts("id:rail-terminal").join("")).toBe("Terminal");

  // The desktop session tab strip and pane toolbar collapse into the app
  // bar's title and menus.
  expect(app.shows("id:session-tab-terminal")).toBe(false);
  expect(app.shows("id:tab-badge-terminal")).toBe(false);

  // 34px touch key bar above the status bar + Tab Bar, with 33×26 key caps.
  const keybar = app.layout("id:mobile-keybar");
  expect(keybar).not.toBe(null);
  expect(keybar!.x).toBe(0);
  expect(keybar!.width).toBe(390);
  expect(keybar!.height).toBe(34);
  expect(keybar!.y + keybar!.height).toBe(844 - 28 - 64);
  expect(app.accessibility("id:mobile-keybar")?.label).toBe("Touch key bar");
  const escKey = app.layout("id:mobile-key-esc");
  expect(escKey).not.toBe(null);
  expect(escKey!.width).toBe(33);
  expect(escKey!.height).toBe(26);
  expect(app.accessibility("id:mobile-key-esc")?.label).toBe("Esc");
  expect(app.accessibility("id:mobile-key-up")?.label).toBe("Up arrow");
  expect(app.accessibility("id:mobile-key-ctrl")?.selected).toBe(false);

  // 52px FABs stack above the key bar and stay inside the right margin.
  const fab = app.layout("id:mobile-fab");
  expect(fab).not.toBe(null);
  expect(fab!.width).toBe(52);
  expect(fab!.height).toBe(52);
  expect(fab!.x + fab!.width).toBe(390 - 16);
  expect(fab!.y + fab!.height).toBe(keybar!.y - 16);
  const paletteFab = app.layout("id:mobile-palette-fab");
  expect(paletteFab).not.toBe(null);
  expect(paletteFab!.width).toBe(52);
  expect(paletteFab!.height).toBe(52);
  expect(paletteFab!.x).toBe(fab!.x);
  expect(paletteFab!.y + paletteFab!.height).toBe(keybar!.y - 76);

  // Switching destinations keeps the terminal session mounted; each
  // destination reports its title in the app bar.
  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-view"), { timeout: 5000 });
  expect(app.accessibility("id:rail-history")?.selected).toBe(true);
  expect(app.shows("id:mobile-tab-bar")).toBe(true);
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Block history");
  expect(app.shows("id:history-title")).toBe(false);
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Settings");
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-view"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Hosts");
  expect(app.shows("id:hosts-title")).toBe(false);
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("").length).toBeGreaterThan(0);

  await app.type(
    "id:terminal",
    `${fakeBlock("echo MOBILE_OK", "mobile output", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("mobile output")),
    { timeout: 5000 },
  );
});

test("android push views cover the app bar and keep the Tab Bar", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  await app.type(
    "id:terminal",
    `${fakeBlock("echo PUSH_OK", "push output", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("push output")),
    { timeout: 5000 },
  );

  // A push view (block detail) takes over the app bar's 56px header and
  // stops above the status bar + Tab Bar, keeping the Tab Bar reachable.
  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-card-terminal-1"), {
    timeout: 5000,
  });
  await app.press("id:history-open-terminal-1");
  await app.waitUntil(() => app.shows("id:block-detail-view"), {
    timeout: 5000,
  });
  expect(app.shows("id:mobile-appbar")).toBe(false);
  const detail = app.layout("id:block-detail-view");
  expect(detail).not.toBe(null);
  expect(detail!.x).toBe(0);
  expect(detail!.y).toBe(0);
  expect(detail!.width).toBe(390);
  expect(detail!.y + detail!.height).toBe(844 - 28 - 64);
  expect(app.shows("id:mobile-tab-bar")).toBe(true);

  // Back restores the app bar with the history title and the list.
  await app.press("id:block-detail-back");
  await app.waitUntil(() => !app.shows("id:block-detail-view"), {
    timeout: 5000,
  });
  expect(app.shows("id:mobile-appbar")).toBe(true);
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Block history");
  expect(app.shows("id:history-view")).toBe(true);
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
});

test("android app bar switches sessions and splits panes", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  await app.type("id:terminal", setTitle("alpha"));
  await app.waitUntil(
    () => app.texts("id:mobile-appbar-title").join("") === "alpha",
    { timeout: 5000 },
  );
  expect(app.shows("id:terminal")).toBe(true);
  expect(app.shows("id:terminal-2")).toBe(false);

  // The sessions drawer lists the running session and starts a new one; the
  // new session becomes the focused pane and the app bar title follows it.
  await app.press("id:mobile-sessions-menu");
  await app.waitUntil(() => app.shows("id:mobile-session-terminal"), {
    timeout: 5000,
  });
  expect(app.texts().includes("New terminal session")).toBe(true);
  await app.press("id:mobile-new-session");
  await app.waitUntil(
    () =>
      app.shows("id:terminal-2") && !app.texts().includes("New terminal session"),
    { timeout: 5000 },
  );
  await app.waitUntil(
    () => app.texts("id:mobile-appbar-title").join("") !== "alpha",
    { timeout: 5000 },
  );

  await app.type("id:terminal-2", setTitle("beta"));
  await app.waitUntil(
    () => app.texts("id:mobile-appbar-title").join("") === "beta",
    { timeout: 5000 },
  );

  // Switching back reveals the first session with its title intact.
  await app.press("id:mobile-sessions-menu");
  await app.waitUntil(
    () =>
      app.shows("id:mobile-session-terminal") &&
      app.shows("id:mobile-session-terminal-2"),
    { timeout: 5000 },
  );
  await app.press("id:mobile-session-terminal");
  await app.waitUntil(
    () =>
      app.shows("id:terminal") &&
      !app.texts().includes("New terminal session") &&
      app.texts("id:mobile-appbar-title").join("") === "alpha",
    { timeout: 5000 },
  );

  // Split right creates a third pane; the compact container reveals it.
  await app.press("id:mobile-pane-menu");
  await app.waitUntil(() => app.texts().includes("Split right"), {
    timeout: 5000,
  });
  expect(app.texts()).toContain("Mirror right");
  await app.press("id:mobile-split-right");
  await app.waitUntil(
    () =>
      app.shows("id:terminal-3") && !app.texts().includes("Split right"),
    { timeout: 5000 },
  );
  expect(app.texts("id:mobile-appbar-title").join("")).not.toBe("alpha");

  // Closing the pane merges its tab into the neighbor, so the session stays
  // open as the active tab. Closing that merged tab then falls back to beta.
  await app.press("id:mobile-pane-menu");
  await app.waitUntil(() => app.texts().includes("Close pane"), {
    timeout: 5000,
  });
  await app.press("id:mobile-close-pane");
  await app.waitUntil(() => !app.texts().includes("Close pane"), {
    timeout: 5000,
  });
  expect(app.shows("id:terminal-3")).toBe(true);
  expect(app.shows("id:terminal")).toBe(false);

  await app.press("id:mobile-pane-menu");
  await app.waitUntil(() => app.texts().includes("Close pane"), {
    timeout: 5000,
  });
  await app.press("id:mobile-close-pane");
  await app.waitUntil(
    () =>
      app.shows("id:terminal-2") &&
      app.texts("id:mobile-appbar-title").join("") === "beta",
    { timeout: 5000 },
  );
  expect(app.shows("id:terminal-3")).toBe(false);

  // The first session survived the pane merge and tab close.
  await app.press("id:mobile-sessions-menu");
  await app.waitUntil(() => app.shows("id:mobile-session-terminal"), {
    timeout: 5000,
  });
  await app.press("id:mobile-session-terminal");
  await app.waitUntil(
    () =>
      app.shows("id:terminal") &&
      app.texts("id:mobile-appbar-title").join("") === "alpha",
    { timeout: 5000 },
  );
});

test("android key bar sends bytes and Ctrl is sticky", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
  // Typing into the terminal with a soft keyboard keeps the touch key bar.
  await app.setKeyboardHeight(300);

  // Read the next three raw bytes from the PTY with od. Ctrl+Esc cancels the
  // armed modifier without sending a byte, so Up still arrives as ESC [ A.
  await app.type(
    "id:terminal",
    `stty -icanon -isig min 1 -echo; printf READY1; od -An -tx1 -N 3; stty sane; printf DONE1${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("READY1")),
    { timeout: 5000 },
  );
  await app.press("id:mobile-key-ctrl");
  await app.waitUntil(
    () => app.accessibility("id:mobile-key-ctrl")?.selected === true,
    { timeout: 5000 },
  );
  await app.press("id:mobile-key-esc");
  await app.waitUntil(
    () => app.accessibility("id:mobile-key-ctrl")?.selected === false,
    { timeout: 5000 },
  );
  await app.press("id:mobile-key-up");
  await app.waitUntil(
    () =>
      app.texts().some((text) => text.includes("1b 5b 41")) &&
      app.texts().some((text) => text.includes("DONE1")),
    { timeout: 5000 },
  );

  // Ctrl + pipe sends C0 FS (0x1c) and disarms Ctrl.
  await app.type(
    "id:terminal",
    `stty -icanon -isig min 1 -echo; printf READY2; od -An -tx1 -N 1; stty sane; printf DONE2${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("READY2")),
    { timeout: 5000 },
  );
  await app.press("id:mobile-key-ctrl");
  await app.waitUntil(
    () => app.accessibility("id:mobile-key-ctrl")?.selected === true,
    { timeout: 5000 },
  );
  await app.press("id:mobile-key-pipe");
  await app.waitUntil(
    () =>
      app.texts().some((text) => text.includes("1c")) &&
      app.texts().some((text) => text.includes("DONE2")),
    { timeout: 5000 },
  );
  await app.waitUntil(
    () => app.accessibility("id:mobile-key-ctrl")?.selected === false,
    { timeout: 5000 },
  );
});

test("android settings group list pushes details with app bar back", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Settings");
  expect(app.shows("id:settings-title")).toBe(false);
  expect(app.shows("id:settings-mobile-row-appearance")).toBe(true);
  expect(app.shows("id:settings-mobile-row-terminal")).toBe(true);
  expect(app.shows("id:settings-mobile-row-ai")).toBe(true);
  expect(app.shows("id:settings-mobile-row-config")).toBe(true);
  expect(
    app.texts("id:settings-mobile-row-appearance-summary").join(""),
  ).toBe("Phosphor CRT · Scanlines On");
  expect(app.texts("id:settings-mobile-row-terminal-summary").join("")).toBe(
    "Default · 13 px",
  );
  expect(app.texts("id:settings-mobile-row-ai-summary").join("")).toBe(
    "Local first · BYOK endpoints",
  );
  expect(app.shows("id:settings-mobile-ai-chip")).toBe(true);

  // Tapping a group pushes its content; the app bar shows the group title
  // with a back button, and the Tab Bar stays visible.
  await app.press("id:settings-mobile-row-appearance");
  await app.waitUntil(() => app.shows("id:settings-mobile-detail"), {
    timeout: 5000,
  });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Appearance");
  expect(app.shows("id:mobile-appbar-back")).toBe(true);
  expect(app.shows("id:settings-group-appearance")).toBe(true);
  expect(app.texts("id:settings-theme-value").join("")).toBe("Phosphor CRT");
  expect(app.shows("id:mobile-tab-bar")).toBe(true);

  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  expect(app.shows("id:settings-mobile-detail")).toBe(false);
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Settings");

  // Double-tapping the active Settings Tab pops a pushed group back to root.
  await app.press("id:settings-mobile-row-ai");
  await app.waitUntil(() => app.shows("id:settings-group-ai"), {
    timeout: 5000,
  });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("AI");
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-group-ai"), {
    timeout: 500,
  });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  expect(app.shows("id:settings-group-ai")).toBe(false);
});

test("android container localizes the container in zh-CN", async () => {
  const app = await open("./../App.tsx", ANDROID_ZH);
  await app.waitUntil(() => app.shows("id:mobile-tab-bar"), { timeout: 15000 });
  expect(app.accessibility("id:mobile-appbar")?.label).toBe("应用栏");
  expect(app.texts("id:mobile-appbar-title").join("").length).toBeGreaterThan(0);
  expect(app.accessibility("id:rail-terminal")?.label).toBe("终端");
  expect(app.accessibility("id:rail-hosts")?.label).toBe("主机库");
  expect(app.accessibility("id:rail-history")?.label).toBe("块历史");
  expect(app.accessibility("id:rail-settings")?.label).toBe("设置");
  expect(app.accessibility("id:mobile-keybar")?.label).toBe("触控键位栏");
  expect(app.accessibility("id:mobile-key-up")?.label).toBe("上方向键");

  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("设置");
  expect(app.texts("id:settings-mobile-row-appearance-summary").join("")).toBe(
    "Phosphor CRT · 扫描线 开",
  );
  await app.press("id:settings-mobile-row-ai");
  await app.waitUntil(() => app.shows("id:settings-group-ai"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:mobile-appbar-back")?.label).toBe("返回");
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("AI");
});

test("android command palette opens as a bottom sheet with touch rows", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  await app.press("id:mobile-palette-fab");
  await app.waitUntil(() => app.shows("id:palette-card"), { timeout: 5000 });
  const card = app.layout("id:palette-card");
  expect(card).not.toBe(null);
  // The sheet is full-width and anchored to the bottom edge of the stage.
  expect(card!.x).toBe(0);
  expect(card!.width).toBe(390);
  expect(card!.y).toBeGreaterThan(0);
  expect(card!.y + card!.height).toBe(844);
  expect(app.shows("id:palette")).toBe(true);

  // The close button and result rows meet the 44px touch target.
  const close = app.layout("id:palette-close");
  expect(close).not.toBe(null);
  expect(close!.width).toBe(44);
  expect(close!.height).toBe(44);
  await app.waitUntil(() => app.shows("id:palette-row-cmd-new-tab"), {
    timeout: 5000,
  });
  const row = app.layout("id:palette-row-cmd-new-tab");
  expect(row).not.toBe(null);
  expect(row!.height).toBeGreaterThanOrEqual(44);

  await app.press("id:palette-close");
  await app.waitUntil(() => !app.shows("id:palette"), { timeout: 5000 });
  expect(app.shows("id:terminal")).toBe(true);

  // A command row runs from the sheet and closes it back to the new pane.
  await app.press("id:mobile-palette-fab");
  await app.waitUntil(() => app.shows("id:palette-row-cmd-new-tab"), {
    timeout: 5000,
  });
  await app.press("id:palette-row-cmd-new-tab");
  await app.waitUntil(
    () => app.shows("id:terminal-2") && !app.shows("id:palette"),
    { timeout: 5000 },
  );
});

test("touch key bar order follows the configured key set", () => {
  expect(touchKeysFor(["ctrl", "esc", "pipe"]).map((key) => key.id)).toEqual([
    "ctrl",
    "esc",
    "pipe",
  ]);
  // Unknown ids are dropped; an empty selection falls back to the defaults.
  expect(touchKeysFor(["up", "bogus" as never, "up"]).map((key) => key.id)).toEqual([
    "up",
  ]);
  expect(touchKeysFor([]).map((key) => key.id)).toEqual(TOUCH_KEYS.map((key) => key.id));
});

test("keybar settings hide or reorder the touch key bar", async () => {
  const app = await open("./KeybarFixture.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
  expect(app.shows("id:mobile-key-esc")).toBe(true);

  // Live settings updates reorder and filter the bar without a remount.
  await app.press("id:fixture-keybar-ordered");
  await app.waitUntil(() => !app.shows("id:mobile-key-esc"), {
    timeout: 5000,
  });
  expect(app.shows("id:mobile-key-ctrl")).toBe(true);
  expect(app.shows("id:mobile-key-tab")).toBe(true);
  expect(app.shows("id:mobile-key-pipe")).toBe(true);
  expect(app.shows("id:mobile-key-up")).toBe(false);

  // Back to defaults restores all nine caps.
  await app.press("id:fixture-keybar-default");
  await app.waitUntil(() => app.shows("id:mobile-key-esc"), {
    timeout: 5000,
  });
  expect(app.shows("id:mobile-key-pipe")).toBe(true);

  // Hiding the bar frees its 34px row; the terminal and FABs stay mounted.
  await app.press("id:fixture-keybar-hidden");
  await app.waitUntil(() => !app.shows("id:mobile-keybar"), {
    timeout: 5000,
  });
  expect(app.shows("id:terminal")).toBe(true);
  expect(app.shows("id:mobile-fab")).toBe(true);
  expect(app.shows("id:mobile-palette-fab")).toBe(true);
});

test("key set editor opens from the key bar, edits presets and reports save errors", async () => {
  // NSH 0.12 headless apps have a writable dataDir; this fixture's writer
  // reports the host-without-config-path error the save state must surface.
  const app = await open("./KeybarSaveErrorFixture.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
  expect(app.shows("id:keybar-editor")).toBe(false);

  // Long press on the touch key bar pushes the editor.
  await app.longPress("id:mobile-key-esc");
  await app.waitUntil(() => app.shows("id:keybar-editor"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Key set");
  expect(app.texts("id:mobile-appbar-back").join("")).toContain("Terminal");
  expect(app.shows("id:mobile-keybar")).toBe(false);
  expect(app.shows("id:mobile-fab")).toBe(false);
  expect(app.shows("id:mobile-tab-bar")).toBe(true);
  expect(app.accessibility("id:keybar-preset-default")?.selected).toBe(true);
  expect(app.shows("id:keybar-row-esc")).toBe(true);
  expect(app.shows("id:keybar-row-pipe")).toBe(true);
  expect(app.shows("id:keybar-preview-up")).toBe(true);

  // Dragging the first row onto the last moves it to the end (custom preset).
  expect(keybarRowOrder(app)).toEqual([
    "keybar-row-esc",
    "keybar-row-ctrl",
    "keybar-row-tab",
    "keybar-row-left",
    "keybar-row-up",
    "keybar-row-down",
    "keybar-row-right",
    "keybar-row-minus",
    "keybar-row-pipe",
  ]);
  // NSH 0.12 clips selectors to the visible area of scroll views, so bring the
  // last row into view before dragging onto it.
  await app.scroll("id:keybar-editor-body", 196);
  await app.waitUntil(() => {
    const layout = app.layout("id:keybar-row-pipe");
    return layout !== null && !layout.clipped;
  }, { timeout: 5000 });
  await app.drag("id:keybar-row-esc", "id:keybar-row-pipe", { hold: 600 });
  await app.waitUntil(() => keybarRowOrder(app)[8] === "keybar-row-esc", {
    timeout: 5000,
  });
  expect(keybarRowOrder(app).slice(0, 2)).toEqual([
    "keybar-row-ctrl",
    "keybar-row-tab",
  ]);
  expect(app.accessibility("id:keybar-preset-custom")?.selected).toBe(true);

  // vi preset swaps the preview and rows to HJKL navigation keys.
  await app.press("id:keybar-preset-vi");
  await app.waitUntil(() => app.shows("id:keybar-row-h"), { timeout: 5000 });
  expect(app.shows("id:keybar-preview-h")).toBe(true);
  expect(app.shows("id:keybar-preview-left")).toBe(false);
  expect(app.shows("id:keybar-row-colon")).toBe(true);
  expect(app.accessibility("id:keybar-preset-vi")?.selected).toBe(true);

  // Removing or adding a key switches to the custom preset.
  await app.press("id:keybar-remove-colon");
  await app.waitUntil(() => !app.shows("id:keybar-row-colon"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:keybar-preset-custom")?.selected).toBe(true);

  await app.press("id:keybar-add");
  await app.waitUntil(() => app.shows("id:keybar-add-panel"), {
    timeout: 5000,
  });
  await app.press("id:keybar-add-home");
  await app.waitUntil(() => app.shows("id:keybar-row-home"), {
    timeout: 5000,
  });
  expect(app.shows("id:keybar-add-panel")).toBe(false);
  expect(app.shows("id:keybar-preview-home")).toBe(true);

  // The fixture's writer reports an unavailable config path; the editor shows
  // the sanitized error.
  await app.press("id:keybar-save");
  await app.waitUntil(() => app.shows("id:keybar-save-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:keybar-save-error").join("")).toContain(
    "Could not save: config path unavailable",
  );

  // Back returns to the terminal with the live key set unchanged.
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => !app.shows("id:keybar-editor"), {
    timeout: 5000,
  });
  expect(app.texts("id:mobile-appbar-title").join("")).not.toBe("Key set");
  expect(app.shows("id:mobile-keybar")).toBe(true);
  expect(app.shows("id:mobile-key-h")).toBe(false);
  expect(app.shows("id:mobile-key-esc")).toBe(true);
});

test("key set editor opens from settings and saves custom keys", async () => {
  const app = await open("./KeybarEditorFixture.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  await app.press("id:settings-mobile-row-terminal");
  await app.waitUntil(() => app.shows("id:settings-keybar-row"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-keybar-row-value").join("")).toBe(
    "Default · 9 keys",
  );
  await app.press("id:settings-keybar-row");
  await app.waitUntil(() => app.shows("id:keybar-editor"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Key set");
  expect(app.texts("id:mobile-appbar-back").join("")).toContain("Settings");

  // Build a custom set from the vi preset.
  await app.press("id:keybar-preset-vi");
  await app.waitUntil(() => app.shows("id:keybar-row-h"), { timeout: 5000 });
  await app.press("id:keybar-remove-colon");
  await app.waitUntil(() => !app.shows("id:keybar-row-colon"), {
    timeout: 5000,
  });
  await app.press("id:keybar-add");
  await app.waitUntil(() => app.shows("id:keybar-add-home"), {
    timeout: 5000,
  });
  await app.press("id:keybar-add-home");
  await app.waitUntil(() => app.shows("id:keybar-row-home"), {
    timeout: 5000,
  });
  await app.press("id:keybar-save");
  await app.waitUntil(() => app.shows("id:keybar-save-status"), {
    timeout: 5000,
  });
  expect(app.texts("id:keybar-save-status").join("")).toBe(
    "Saved to scanline.toml",
  );
  expect(app.texts("id:fixture-saved").join("")).toBe(
    JSON.stringify({
      visible: true,
      keys: ["esc", "ctrl", "tab", "h", "j", "k", "l", "minus", "pipe", "home"],
    }),
  );

  // Back returns to the settings terminal detail with the new summary.
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => !app.shows("id:keybar-editor"), {
    timeout: 5000,
  });
  expect(app.shows("id:settings-mobile-detail")).toBe(true);
  expect(app.texts("id:settings-keybar-row-value").join("")).toBe(
    "Custom · 10 keys",
  );
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  // The live key bar follows the saved set.
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:mobile-keybar"), { timeout: 5000 });
  expect(app.shows("id:mobile-key-h")).toBe(true);
  expect(app.shows("id:mobile-key-up")).toBe(false);
});

test("key set editor enforces the 12 slot limit and zh-CN copy", async () => {
  const app = await open("./KeybarEditorFixture.tsx", ANDROID_ZH);
  await app.waitUntil(() => app.shows("id:mobile-tab-bar"), { timeout: 15000 });
  await app.longPress("id:mobile-keybar");
  await app.waitUntil(() => app.shows("id:keybar-editor"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("键位集");
  expect(app.texts("id:mobile-appbar-back").join("")).toContain("终端");
  expect(app.texts("id:keybar-save").join("")).toBe("保存到 scanline.toml");

  for (const id of ["home", "end", "pgup"]) {
    await app.press("id:keybar-add");
    await app.waitUntil(() => app.shows(`id:keybar-add-${id}`), {
      timeout: 5000,
    });
    await app.press(`id:keybar-add-${id}`);
    await app.waitUntil(() => app.shows(`id:keybar-row-${id}`), {
      timeout: 5000,
    });
  }
  expect(app.texts("id:keybar-add").join("")).toContain("已达上限（12 槽）");
  expect(app.accessibility("id:keybar-add")?.disabled).toBe(true);
  expect(app.shows("id:keybar-add-panel")).toBe(false);
  await app.press("id:keybar-save");
  await app.waitUntil(() => app.shows("id:keybar-save-status"), {
    timeout: 5000,
  });
  const saved = JSON.parse(app.texts("id:fixture-saved").join("")) as {
    keys: string[];
  };
  expect(saved.keys.length).toBe(12);
  expect(saved.keys.slice(0, 9)).toEqual([
    "esc",
    "ctrl",
    "tab",
    "left",
    "up",
    "down",
    "right",
    "minus",
    "pipe",
  ]);
  expect(saved.keys.slice(9)).toEqual(["home", "end", "pgup"]);
});

test("mobile back and tab helpers pop push views and bound font zoom", () => {
  const workspace = new TerminalWorkspace({ trustPersistence: null });
  expect(workspace.popPushView()).toBe(false);
  expect(workspace.handleBack()).toBe(false);

  workspace.view.set("settings");
  workspace.openSettingsGroup("appearance");
  expect(workspace.handleTabPress("settings", 1)).toBe(true);
  expect(workspace.settingsGroup()).toBe("appearance");
  expect(workspace.handleTabPress("settings", 2)).toBe(true);
  expect(workspace.settingsGroup()).toBe("");
  expect(workspace.handleTabPress("settings", 0)).toBe(true);

  workspace.view.set("terminal");
  expect(workspace.openKeybarEditor("terminal")).toBe(true);
  expect(workspace.popPushView()).toBe(true);
  expect(workspace.keybarEditorOpen()).toBe(false);

  expect(workspace.terminalFontStep()).toBe(0);
  expect(workspace.pinchTerminal(1.05)).toBe(false);
  expect(workspace.pinchTerminal(1.2)).toBe(true);
  expect(workspace.terminalFontStep()).toBe(1);
  expect(workspace.pinchTerminal(0.7)).toBe(true);
  expect(workspace.terminalFontStep()).toBe(0);
  for (let i = 0; i < 20; i += 1) workspace.stepTerminalFont(1);
  expect(workspace.terminalFontStep()).toBe(8);
  for (let i = 0; i < 20; i += 1) workspace.stepTerminalFont(-1);
  expect(workspace.terminalFontStep()).toBe(-4);
  workspace.dispose();
});

test("android hardware keyboard hides the touch key bar; touch restores it", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
  expect(app.shows("id:mobile-keybar")).toBe(true);

  await app.keyboard.press("a");
  await app.waitUntil(() => !app.shows("id:mobile-keybar"), { timeout: 5000 });

  await app.press("id:terminal");
  await app.waitUntil(() => app.shows("id:mobile-keybar"), { timeout: 5000 });

  // A visible on-screen keyboard keeps the bar available for modifiers.
  await app.setKeyboardHeight(300);
  await app.keyboard.press("a");
  await app.waitUntil(() => app.shows("id:mobile-keybar"), { timeout: 5000 });
  expect(app.shows("id:mobile-keybar")).toBe(true);
});

test("android left-edge swipe pops a pushed settings group", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  await app.press("id:settings-mobile-row-appearance");
  await app.waitUntil(() => app.shows("id:settings-mobile-detail"), {
    timeout: 5000,
  });

  // A swipe starting away from the edge does not go back.
  await app.touch([
    {
      id: 1,
      actions: [
        { type: "down", target: "id:terminal-shell", position: { x: 180, y: 400 } },
        { type: "move", position: { x: 330, y: 402 } },
        { type: "up" },
      ],
    },
  ]);
  expect(app.shows("id:settings-mobile-detail")).toBe(true);

  await app.touch([
    {
      id: 1,
      actions: [
        { type: "down", target: "id:terminal-shell", position: { x: 8, y: 400 } },
        { type: "move", position: { x: 180, y: 404 } },
        { type: "up" },
      ],
    },
  ]);
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  expect(app.shows("id:settings-mobile-detail")).toBe(false);
});

test("android pinch changes the terminal font step", async () => {
  const app = await open("./GestureFixture.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), {
    timeout: 15000,
  });
  expect(app.texts("id:fixture-font-step").join("")).toBe("0");

  await app.touch([
    {
      id: 1,
      actions: [
        { type: "down", target: "id:terminal-shell", position: { x: 160, y: 420 } },
        { type: "move", position: { x: 110, y: 420 } },
        { type: "up" },
      ],
    },
    {
      id: 2,
      actions: [
        { type: "down", target: "id:terminal-shell", position: { x: 230, y: 420 } },
        { type: "move", position: { x: 280, y: 420 } },
        { type: "up" },
      ],
    },
  ]);
  await app.waitUntil(
    () => app.texts("id:fixture-font-step").join("") === "1",
    { timeout: 5000 },
  );

  await app.touch([
    {
      id: 1,
      actions: [
        { type: "down", target: "id:terminal-shell", position: { x: 90, y: 420 } },
        { type: "move", position: { x: 160, y: 420 } },
        { type: "up" },
      ],
    },
    {
      id: 2,
      actions: [
        { type: "down", target: "id:terminal-shell", position: { x: 300, y: 420 } },
        { type: "move", position: { x: 230, y: 420 } },
        { type: "up" },
      ],
    },
  ]);
  await app.waitUntil(
    () => app.texts("id:fixture-font-step").join("") === "0",
    { timeout: 5000 },
  );
});

test("android long-press on a history card enters selection mode", async () => {
  const app = await open("./../App.tsx", ANDROID);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });
  await app.type(
    "id:terminal",
    `${fakeBlock("echo SEL_ONE", "sel one", 0)}${NL}${fakeBlock("echo SEL_TWO", "sel two", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("sel two")),
    { timeout: 5000 },
  );
  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-open-terminal-1"), {
    timeout: 5000,
  });
  await app.longPress("id:history-open-terminal-1");
  await app.waitUntil(() => app.shows("id:history-selection-bar"), {
    timeout: 5000,
  });
  expect(app.texts("id:history-selection-count").join("")).toBe("1 selected");
  expect(app.shows("id:history-select-terminal-1")).toBe(true);

  await app.press("id:history-open-terminal-2");
  await app.waitUntil(
    () => app.texts("id:history-selection-count").join("") === "2 selected",
    { timeout: 5000 },
  );
  await app.press("id:history-copy-selected");
  await app.waitUntil(
    () =>
      (app.clipboard() ?? "").includes("echo SEL_ONE") &&
      (app.clipboard() ?? "").includes("echo SEL_TWO"),
    { timeout: 5000 },
  );
  await app.waitUntil(() => !app.shows("id:history-selection-bar"), {
    timeout: 5000,
  });
});
