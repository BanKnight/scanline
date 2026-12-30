import { expect, test } from "nsh/test";
import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);

// Fake OSC 133 markers printed by the shell (headless app has no bash
// integration rc): A prompt start, B command start, C execution start,
// D exit code. The literal `\033`/`\007` escapes are interpreted by printf.
const mark = (payload: string) => `\\033]${payload}\\007`;

function fakeBlock(command: string, output: string, code: number): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output.length > 0 ? `${output}\\r\\n` : ""}` +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

function runningBlock(command: string): string {
  return `printf '${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n${mark("133;C")}'`;
}

const texts = (app: Awaited<ReturnType<typeof open>>) => app.texts().join("\n");

test("block drawer lists blocks, copies, explains failures and reruns", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  // Open the drawer before any command: empty state, and typing still goes
  // to the focused terminal behind the drawer.
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  expect(app.texts("id:blocks-title-terminal").join("")).toBe("Command blocks");
  expect(texts(app)).toContain("Run a command to see its block here");
  expect(app.shows("id:block-card-1")).toBe(false);

  await app.type("id:terminal", `${fakeBlock("echo BLOCK_OK", "hello block", 0)}${NL}`);
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  expect(app.texts("id:block-title-1").join("")).toBe("echo BLOCK_OK");
  expect(app.texts("id:block-cmd-1").join("")).toBe("echo BLOCK_OK");
  expect(app.texts("id:block-out-1").join("")).toBe("hello block");
  expect(app.texts("id:block-meta-1").join("")).toContain("exit 0");
  expect(app.texts("id:blocks-count-terminal").join("")).toBe("1");
  expect(texts(app)).not.toContain("Run a command to see its block here");
  expect(app.shows("id:block-explain-1")).toBe(false);

  // Copy command and copy output reach the clipboard.
  await app.press("id:block-copy-1");
  await app.waitUntil(() => app.clipboard() === "echo BLOCK_OK", { timeout: 5000 });
  await app.press("id:block-copy-out-1");
  await app.waitUntil(() => app.clipboard() === "hello block", { timeout: 5000 });

  // A failing block shows exit 1 and the explain entry (guidance state: no
  // AI model is configured yet in M2).
  await app.type(
    "id:terminal",
    `${fakeBlock("echo RERUN_$((40+2))", "oops failed", 1)}${NL}`,
  );
  await app.waitUntil(() => app.shows("id:block-card-2"), { timeout: 5000 });
  expect(app.texts("id:block-meta-2").join("")).toContain("exit 1");
  expect(app.texts("id:blocks-count-terminal").join("")).toBe("2");
  await app.press("id:block-explain-2");
  await app.waitUntil(() => app.shows("id:block-explain-hint-2"), {
    timeout: 5000,
  });
  expect(app.texts("id:block-explain-hint-2").join("")).toContain(
    "No AI model configured yet",
  );

  // Rerun asks for confirmation first (untrusted OSC 133 command), showing
  // the full sanitized command; confirming sends it and closes the drawer.
  await app.press("id:block-rerun-2");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(texts(app)).toContain("Rerun this command?");
  expect(app.texts("id:paste-confirm-first-terminal").join("")).toBe(
    "echo RERUN_$((40+2))",
  );
  expect(app.texts().some((text) => text.includes("RERUN_42"))).toBe(false);
  await app.press("id:paste-confirm-ok-terminal");
  await app.waitUntil(() => !app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.waitUntil(() => !app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("RERUN_42")),
    { timeout: 5000 },
  );
});

test("a running block shows Running, disables rerun, and Esc closes to the terminal", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.type(
    "id:terminal",
    `${runningBlock("echo DONE_$((2+2))")}${NL}`,
  );
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  expect(app.texts("id:block-meta-1").join("")).toBe("Running");
  // Rerun is disabled while a block is still running.
  expect(app.enabled("id:block-rerun-1")).toBe(false);
  expect(app.shows("id:blocks-panel-terminal")).toBe(true);
  expect(app.texts().some((text) => text.includes("DONE_4"))).toBe(false);

  // Once the block reports done and the shell is foreground, the prompt line
  // recovers to a known empty line without waiting for another keypress.
  await app.type("id:terminal", `printf '${mark("133;D;0")}'${NL}`);
  await app.waitUntil(
    () =>
      app.texts("id:block-meta-1").join("").includes("exit 0") &&
      app.enabled("id:block-rerun-1"),
    { timeout: 5000 },
  );
  await app.press("id:block-rerun-1");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.press("id:paste-confirm-ok-terminal");
  await app.waitUntil(() => !app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  await app.waitUntil(() => app.texts().some((text) => text.includes("DONE_4")), {
    timeout: 5000,
  });

  // Esc closes the drawer and keyboard focus is back on the terminal.
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  for (const key of ["e", "c", "h", "o", "space", "F", "O", "C", "U", "S", "enter"]) {
    await app.keyboard.press(key);
  }
  await app.waitUntil(
    () => app.texts().some((text) => text.trim() === "focus"),
    { timeout: 5000 },
  );
});

test("forged unsafe block commands are sanitized for display and cannot be rerun", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  const bidi = String.fromCharCode(0x202e);
  const zeroWidth = String.fromCharCode(0x200b);
  // Command contains a bidi override; output contains bidi + zero-width marks.
  await app.type(
    "id:terminal",
    `${fakeBlock(`echo ${bidi}SAFE`, `out${bidi}${zeroWidth}put`, 0)}${NL}`,
  );
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 10000 });
  expect(app.texts("id:block-cmd-1").join("")).toBe("echo SAFE");
  expect(app.texts("id:block-out-1").join("")).toBe("output");
  expect(app.enabled("id:block-rerun-1")).toBe(false);

  // A forged multi-line command is rejected for rerun as well.
  const newline = String.fromCharCode(92) + "n"; // printf escape -> LF in command
  await app.type(
    "id:terminal",
    `${fakeBlock(`echo OK${newline}echo SECOND`, "ok", 0)}${NL}`,
  );
  await app.waitUntil(() => app.shows("id:block-card-2"), { timeout: 10000 });
  expect(app.texts("id:block-title-2").join("")).toBe("echo OK");
  expect(app.enabled("id:block-rerun-2")).toBe(false);
});

test("block drawer is per pane, closes on focus/search changes and fits Chinese compact", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });

  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  expect(app.texts("id:blocks-title-terminal").join("")).toBe("命令块");
  expect(texts(app)).toContain("运行命令后，命令块会显示在这里");

  // Splitting focuses the new pane and closes the old pane's drawer.
  await app.keyboard.press("mod+\\");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(app.shows("id:blocks-panel-terminal")).toBe(false);

  // Opening the drawer on the right pane is isolated to it.
  await app.press("id:blocks-toggle-terminal-2");
  await app.waitUntil(() => app.shows("id:blocks-panel-terminal-2"), {
    timeout: 5000,
  });
  expect(app.shows("id:blocks-panel-terminal")).toBe(false);

  // Moving focus to the left pane closes the right pane's drawer.
  await app.keyboard.press("alt+left");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
  expect(app.shows("id:blocks-panel-terminal-2")).toBe(false);

  // Search and the block drawer are mutually exclusive.
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  await app.keyboard.press("mod+f");
  await app.waitUntil(() => app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });
  expect(app.shows("id:blocks-panel-terminal")).toBe(false);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });

  // The drawer fills a compact pane and stays inside the window.
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:blocks-panel-terminal"), {
    timeout: 5000,
  });
  await app.setViewport(560, 600);
  await app.waitUntil(
    () => app.shows("id:blocks-panel-terminal") && app.shows("id:terminal"),
    { timeout: 5000 },
  );
  const panel = app.layout("id:blocks-panel-terminal")!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(560);
  expect(panel.y).toBeGreaterThanOrEqual(0);
  expect(panel.y + panel.height).toBeLessThanOrEqual(600);
});

test("rerun is disabled while the prompt has text and recovers after Ctrl+C", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.type("id:terminal", `${fakeBlock("echo GATE_$((40+2))", "ok", 0)}${NL}`);
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  await app.waitUntil(() => app.enabled("id:block-rerun-1"), { timeout: 5000 });

  // Partial prompt text would be prepended to a rerun, so rerun disables.
  await app.type("id:terminal", "echo PARTIAL");
  await app.waitUntil(() => app.enabled("id:block-rerun-1") === false, {
    timeout: 5000,
  });

  // Clearing the line restores the gate without reopening the drawer.
  await app.keyboard.press("ctrl+c");
  await app.waitUntil(() => app.enabled("id:block-rerun-1"), { timeout: 5000 });
});
