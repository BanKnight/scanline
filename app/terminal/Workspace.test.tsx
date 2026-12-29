import { expect, open, test } from "nsh/test";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);

function paneCount(app: Awaited<ReturnType<typeof open>>): number {
  return ["id:terminal", "id:terminal-2", "id:terminal-3", "id:terminal-4"].filter(
    (id) => app.shows(id),
  ).length;
}

test("new tab, tab switching and closing a tab keep the other session", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  expect(app.count("role:tab")).toBe(1);

  await app.keyboard.press("mod+t");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(app.count("role:tab")).toBe(2);
  await app.type("id:terminal-2", `echo SECOND_TAB_$((2+2))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("SECOND_TAB_4")),
    { timeout: 5000 },
  );

  // Alt+1 goes back to the first tab; its session still runs.
  await app.keyboard.press("alt+1");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
  await app.type("id:terminal", `echo FIRST_TAB_$((3+3))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("FIRST_TAB_6")),
    { timeout: 5000 },
  );

  // Alt+2 then Ctrl+Tab cycle back to the first tab.
  await app.keyboard.press("alt+2");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  await app.keyboard.press("ctrl+tab");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });

  // Ctrl+W on the only pane closes its tab and activates the other.
  await app.keyboard.press("mod+w");
  await app.waitUntil(() => !app.shows("id:terminal"), { timeout: 5000 });
  expect(app.shows("id:terminal-2")).toBe(true);
  expect(app.count("role:tab")).toBe(1);
  await app.type("id:terminal-2", `echo STILL_$((5+5))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("STILL_10")),
    { timeout: 5000 },
  );
});

test("plus button adds a tab to its pane", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("id:new-tab-terminal");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(app.count("role:tab")).toBe(2);
  // The new tab is focused; the toolbar follows its active panel.
  await app.press("id:new-tab-terminal-2");
  await app.waitUntil(() => app.shows("id:terminal-3"), { timeout: 5000 });
  expect(app.count("role:tab")).toBe(3);
});

test("splits panes, routes focus and merges a closed pane's tabs back", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  // Left pane holds two tabs; the second one has a marker in its output.
  await app.keyboard.press("mod+t");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  await app.type("id:terminal-2", `echo MERGE_$((40+2))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("MERGE_42")),
    { timeout: 5000 },
  );

  // Split right from the pane menu of the focused pane (terminal-2).
  await app.press("id:pane-menu-terminal-2");
  await app.waitUntil(() => app.texts().includes("Split right"), {
    timeout: 5000,
  });
  await app.press("Split right");
  await app.waitUntil(() => app.shows("id:terminal-3"), { timeout: 5000 });
  expect(paneCount(app)).toBe(2);
  const right = app.layout("id:terminal-3")!;
  expect(right.width).toBeLessThan(700);

  // Alt+Left focuses the left pane; Ctrl+W closes it and merges its tabs
  // into the right pane, with terminal-2's session and output intact.
  await app.keyboard.press("alt+left");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  await app.keyboard.press("mod+w");
  await app.waitUntil(() => paneCount(app) === 1, { timeout: 5000 });
  expect(app.shows("id:terminal-3")).toBe(false);
  expect(app.shows("id:terminal-2")).toBe(true);
  expect(app.count("role:tab")).toBe(3);
  expect(app.texts().some((text) => text.includes("MERGE_42"))).toBe(true);

  await app.type("id:terminal-2", `echo AFTER_MERGE_$((7*6))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("AFTER_MERGE_42")),
    { timeout: 5000 },
  );

  // The merged-in terminal-3 session is still alive under its tab.
  await app.keyboard.press("alt+1");
  await app.waitUntil(() => app.shows("id:terminal-3"), { timeout: 5000 });
  await app.type("id:terminal-3", `echo RIGHT_ALIVE_$((8+1))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("RIGHT_ALIVE_9")),
    { timeout: 5000 },
  );
});

test("mirrors a session across panes and keeps it alive as panes close", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.press("id:pane-menu-terminal");
  await app.waitUntil(() => app.texts().includes("Mirror right"), {
    timeout: 5000,
  });
  await app.press("Mirror right");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(paneCount(app)).toBe(2);
  expect(app.texts().filter((text) => text === "Mirrored").length).toBe(2);

  // Output from the input on the left view reaches the mirrored right view.
  await app.type("id:terminal", `echo MIRROR_$((3+4))${NL}`);
  await app.waitUntil(
    () =>
      app.texts("id:terminal").some((text) => text.includes("MIRROR_7")) &&
      app.texts("id:terminal-2").some((text) => text.includes("MIRROR_7")),
    { timeout: 5000 },
  );

  // Typing into the left view focused its pane; focus the mirrored right
  // pane, then close it so its tab merges back into the left pane. The
  // session still runs and both tabs are marked as mirrored.
  await app.keyboard.press("alt+right");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  await app.keyboard.press("mod+w");
  await app.waitUntil(() => paneCount(app) === 1, { timeout: 5000 });
  expect(app.count("role:tab")).toBe(2);
  expect(app.texts().filter((text) => text === "Mirrored").length).toBe(2);
  await app.type("id:terminal-2", `echo STILL_SYNCED_$((9+1))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("STILL_SYNCED_10")),
    { timeout: 5000 },
  );

  // Closing the mirrored tab keeps the session alive for the last tab.
  await app.keyboard.press("mod+w");
  await app.waitUntil(() => !app.shows("id:terminal-2"), { timeout: 5000 });
  expect(app.shows("id:terminal")).toBe(true);
  expect(app.texts().filter((text) => text === "Mirrored").length).toBe(0);
  await app.type("id:terminal", `echo ALIVE_$((6+6))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("ALIVE_12")),
    { timeout: 5000 },
  );
});

test("splits down and stops at four panes", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.keyboard.press("mod+\\");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  const first = app.layout("id:terminal")!;
  const second = app.layout("id:terminal-2")!;
  expect(second.x).toBeGreaterThan(first.x);
  expect(Math.abs(second.y - first.y)).toBeLessThan(1);

  await app.keyboard.press("mod+shift+\\");
  await app.waitUntil(() => app.shows("id:terminal-3"), { timeout: 5000 });
  const third = app.layout("id:terminal-3")!;
  const right = app.layout("id:terminal-2")!;
  expect(third.y).toBeGreaterThan(right.y);
  expect(Math.abs(third.x - right.x)).toBeLessThan(1);

  await app.keyboard.press("mod+\\");
  await app.waitUntil(() => app.shows("id:terminal-4"), { timeout: 5000 });
  expect(paneCount(app)).toBe(4);

  // A fifth split is refused.
  await app.keyboard.press("mod+\\");
  await app.wait(200);
  expect(paneCount(app)).toBe(4);
  expect(app.shows("id:terminal-5")).toBe(false);

  // The pane menu disables its split and mirror actions at the limit.
  await app.press("id:pane-menu-terminal-4");
  await app.waitUntil(() => app.texts().includes("Split right"), {
    timeout: 5000,
  });
  const menu = app.accessibility();
  const disabledItems: string[] = [];
  const walk = (node: { role?: string | null; name: string; disabled: boolean; children: typeof node[] }) => {
    if (node.role === "menuitem" && node.disabled) disabledItems.push(node.name);
    for (const child of node.children) walk(child);
  };
  if (menu !== null) walk(menu);
  expect(disabledItems.some((name) => name.includes("Split right"))).toBe(true);
  expect(disabledItems.some((name) => name.includes("Mirror right"))).toBe(true);
});

test("closing a non-focused pane keeps focus on the focused pane", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.keyboard.press("mod+\\");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(paneCount(app)).toBe(2);

  // Close the left pane from its own menu while focus stays on the right.
  await app.press("id:pane-menu-terminal");
  await app.waitUntil(() => app.texts().includes("Close pane"), {
    timeout: 5000,
  });
  await app.press("Close pane");
  await app.waitUntil(() => paneCount(app) === 1, { timeout: 5000 });
  expect(app.shows("id:terminal-2")).toBe(true);
  expect(app.count("role:tab")).toBe(2);

  await app.type("id:terminal-2", `echo KEEP_FOCUS_$((1+1))${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("KEEP_FOCUS_2")),
    { timeout: 5000 },
  );
});

test("shows pane actions in Chinese and keeps compact mode to one pane", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });
  expect(app.count("label:新建终端标签")).toBe(1);

  await app.press("id:pane-menu-terminal");
  await app.waitUntil(() => app.texts().includes("向右分屏"), {
    timeout: 5000,
  });
  expect(app.texts()).toContain("向右镜像");
  expect(app.texts()).toContain("关闭窗格");
  await app.press("向右分屏");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(paneCount(app)).toBe(2);

  // Below 600 points the dock area shows one group at a time; the newly
  // focused pane is the group shown.
  await app.setViewport(560, 600);
  await app.waitUntil(
    () => paneCount(app) === 1 && app.shows("id:terminal-2"),
    { timeout: 5000 },
  );
  await app.setViewport(1240, 710);
  await app.waitUntil(() => paneCount(app) === 2, { timeout: 5000 });
});
