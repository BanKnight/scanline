import { expect, open, test } from "nsh/test";

const NL = String.fromCharCode(10);
const mark = (payload: string) => `\\033]${payload}\\007`;

function fakeBlock(command: string, output: string, code: number): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output.length > 0 ? `${output}\\r\\n` : ""}` +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

test("android container swaps the rail for the bottom Tab Bar", async () => {
  const app = await open("./../App.tsx", {
    platform: "android",
    locale: "en-US",
    localeSettings: { languages: ["en-US"] },
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  // Same destinations, icons and order as the desktop rail, in a bottom bar.
  expect(app.shows("id:activity-rail")).toBe(false);
  expect(app.shows("id:mobile-tab-bar")).toBe(true);
  const appbar = app.layout("id:mobile-appbar");
  expect(appbar).not.toBe(null);
  expect(appbar!.height).toBe(56);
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

  // Switching destinations keeps the terminal session mounted.
  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-view"), { timeout: 5000 });
  expect(app.accessibility("id:rail-history")?.selected).toBe(true);
  expect(app.shows("id:mobile-tab-bar")).toBe(true);
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-view"), { timeout: 5000 });
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });

  await app.type(
    "id:terminal",
    `${fakeBlock("echo MOBILE_OK", "mobile output", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("mobile output")),
    { timeout: 5000 },
  );

  // A push view (block detail) keeps the Tab Bar visible and reachable: it
  // starts below the 56px app bar and stops above the status bar + Tab Bar.
  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-card-terminal-1"), {
    timeout: 5000,
  });
  await app.press("id:history-open-terminal-1");
  await app.waitUntil(() => app.shows("id:block-detail-view"), {
    timeout: 5000,
  });
  const detail = app.layout("id:block-detail-view");
  expect(detail).not.toBe(null);
  expect(detail!.x).toBe(0);
  expect(detail!.y).toBe(56);
  expect(detail!.width).toBe(390);
  expect(detail!.y + detail!.height).toBe(844 - 28 - 64);
  expect(app.shows("id:mobile-tab-bar")).toBe(true);
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
});

test("android container localizes the Tab Bar in zh-CN", async () => {
  const app = await open("./../App.tsx", {
    platform: "android",
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.shows("id:mobile-tab-bar"), { timeout: 15000 });
  expect(app.accessibility("id:rail-terminal")?.label).toBe("终端");
  expect(app.accessibility("id:rail-hosts")?.label).toBe("主机库");
  expect(app.accessibility("id:rail-history")?.label).toBe("块历史");
  expect(app.accessibility("id:rail-settings")?.label).toBe("设置");
});
