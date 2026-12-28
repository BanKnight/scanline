import { expect, open, test } from "nsh/test";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);

type App = Awaited<ReturnType<typeof open>>;

const countText = (app: App, panelId = "terminal") =>
  app.texts(`id:search-count-${panelId}`).join("");

const statusText = (app: App) => app.texts().join("\n");

test("Ctrl+F searches output, navigates matches, syncs status and returns focus", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  // The variables keep the query text out of the echoed command line.
  await app.type(
    "id:terminal",
    `X=Alp; Y=alp; echo "\${X}ha_UP"; echo "\${Y}ha_low"${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("alpha_low")),
    { timeout: 5000 },
  );

  await app.keyboard.press("mod+f");
  await app.waitUntil(() => app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });
  expect(countText(app)).toBe("0/0");

  await app.type("id:search-input-terminal", "alpha");
  await app.waitUntil(() => countText(app) === "1/2", { timeout: 5000 });
  expect(app.texts("id:search-preview-terminal").join(" ")).toContain("Alpha_UP");
  expect(app.texts("id:search-preview-terminal").join(" ")).toContain("Line");
  expect(statusText(app)).toContain("Search 1/2 · Enter next");

  // Enter in the field goes to the next match; Shift+Enter goes back.
  await app.keyboard.press("enter");
  await app.waitUntil(() => countText(app) === "2/2", { timeout: 5000 });
  expect(app.texts("id:search-preview-terminal").join(" ")).toContain("alpha_low");
  expect(statusText(app)).toContain("Search 2/2 · Enter next");
  await app.keyboard.press("shift+enter");
  await app.waitUntil(() => countText(app) === "1/2", { timeout: 5000 });

  // The overlay buttons navigate too and wrap around the ends.
  await app.press("id:search-prev-terminal");
  await app.waitUntil(() => countText(app) === "2/2", { timeout: 5000 });
  await app.press("id:search-next-terminal");
  await app.waitUntil(() => countText(app) === "1/2", { timeout: 5000 });

  // Aa matches case-sensitively: only lowercase alpha_low remains.
  await app.press("id:search-case-terminal");
  await app.waitUntil(() => countText(app) === "1/1", { timeout: 5000 });
  expect(app.texts("id:search-preview-terminal").join(" ")).toContain("alpha_low");
  await app.press("id:search-case-terminal");
  await app.waitUntil(() => countText(app) === "1/2", { timeout: 5000 });

  // Esc closes the overlay and returns keyboard focus to the terminal.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });
  expect(statusText(app)).not.toContain("Search ");

  for (const key of ["e", "c", "h", "o", "space", "o", "k", "enter"]) {
    await app.keyboard.press(key);
  }
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("ok")),
    { timeout: 5000 },
  );
});

test("regex mode finds matches, reports invalid patterns and clears with the query", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.type("id:terminal", `P=ab; echo "\${P}c \${P}c123"${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("abc abc123")),
    { timeout: 5000 },
  );

  await app.keyboard.press("mod+f");
  await app.waitUntil(() => app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });
  await app.press("id:search-regex-terminal");
  await app.type("id:search-input-terminal", "ab[a-z]+");
  await app.waitUntil(() => countText(app) === "1/2", { timeout: 5000 });

  // An invalid pattern shows a message and no matches, in the overlay and
  // the status strip.
  await app.clear("id:search-input-terminal");
  await app.type("id:search-input-terminal", "[");
  await app.waitUntil(
    () => statusText(app).includes("Invalid regex · Esc close"),
    { timeout: 5000 },
  );
  expect(app.texts("id:search-preview-terminal").join(" ")).toContain(
    "Invalid regular expression",
  );
  expect(countText(app)).toBe("0/0");

  // An empty query hides the preview row and the status segment.
  await app.clear("id:search-input-terminal");
  await app.waitUntil(() => !app.shows("id:search-preview-terminal"), {
    timeout: 5000,
  });
  expect(statusText(app)).not.toContain("Invalid regex");
  expect(countText(app)).toBe("0/0");

  // A valid query with no match.
  await app.type("id:search-input-terminal", "nomatch_XYZ");
  await app.waitUntil(
    () => statusText(app).includes("No matches · Esc close"),
    { timeout: 5000 },
  );

  await app.press("id:search-close-terminal");
  await app.waitUntil(() => !app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });
});

test("search is per pane, closes on focus change, and fits Chinese compact layouts", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });

  await app.type("id:terminal", `Q=one; echo "\${Q}FIRST"${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("oneFIRST")),
    { timeout: 5000 },
  );

  await app.keyboard.press("mod+f");
  await app.waitUntil(() => app.shows("id:search-overlay-terminal"), {
    timeout: 5000,
  });
  await app.type("id:search-input-terminal", "oneFIRST");
  await app.waitUntil(() => countText(app) === "1/1", { timeout: 5000 });
  expect(app.texts("id:search-preview-terminal").join(" ")).toContain("第 ");
  expect(statusText(app)).toContain("搜索 1/1 · Enter 下一处");
  expect(app.count("label:搜索终端")).toBe(1);

  // Splitting moves focus to the new pane and closes the old pane's search.
  await app.keyboard.press("mod+\\");
  await app.waitUntil(() => app.shows("id:terminal-2"), { timeout: 5000 });
  expect(app.shows("id:search-overlay-terminal")).toBe(false);
  expect(statusText(app)).not.toContain("搜索 ");

  // The new pane searches its own session only.
  await app.keyboard.press("mod+f");
  await app.waitUntil(() => app.shows("id:search-overlay-terminal-2"), {
    timeout: 5000,
  });
  await app.type("id:search-input-terminal-2", "oneFIRST");
  await app.waitUntil(
    () => statusText(app).includes("无匹配 · Esc 关闭"),
    { timeout: 5000 },
  );
  expect(countText(app, "terminal-2")).toBe("0/0");

  // The overlay fits a compact one-pane layout and stays inside the window.
  await app.setViewport(560, 600);
  await app.waitUntil(
    () => app.shows("id:search-overlay-terminal-2") && app.count("label:终端") === 1,
    { timeout: 5000 },
  );
  const overlay = app.layout("id:search-overlay-terminal-2")!;
  expect(overlay.x).toBeGreaterThanOrEqual(0);
  expect(overlay.x + overlay.width).toBeLessThanOrEqual(560);
  expect(overlay.y).toBeGreaterThanOrEqual(0);
});
