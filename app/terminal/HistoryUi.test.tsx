import { expect, test } from "nsh/test";
import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);
const mark = (payload: string) => `\\033]${payload}\\007`;

function fakeBlock(command: string, output: string, code: number): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output.length > 0 ? `${output}\\r\\n` : ""}` +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

test("block history survives a workspace restart and stays actionable", async () => {
  const app = await open("./HistoryPersistFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 15000 });

  await app.type(
    "id:terminal",
    `${fakeBlock("echo PERSISTED", "persisted output", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("persisted output")),
    { timeout: 5000 },
  );
  await app.wait(150);

  await app.press("id:fixture-restart");
  await app.wait(250);
  expect(app.texts().some((text) => text.includes("persisted output"))).toBe(false);

  await app.press("id:rail-history");
  await app.waitUntil(() => app.shows("id:history-view"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("echo PERSISTED")),
    { timeout: 5000 },
  );
  expect(app.texts("id:history-count").join("")).toBe("1 blocks · 1 sessions");
  expect(app.texts().join("\n")).toContain("persisted output");

  // Opening the persisted snapshot reaches block detail and works with star.
  await app.press("Open block details: echo PERSISTED");
  await app.waitUntil(() => app.shows("id:block-detail-view"), { timeout: 5000 });
  expect(app.texts().join("\n")).toContain("persisted output");
  await app.press("id:block-detail-menu");
  await app.waitUntil(() => app.shows("id:block-detail-star"), { timeout: 5000 });
  await app.press("id:block-detail-star");
  await app.waitUntil(() => app.texts().join("\n").includes("Starred"), {
    timeout: 5000,
  });
  await app.press("id:block-detail-back");
  await app.waitUntil(() => !app.shows("id:block-detail-view"), { timeout: 5000 });
  await app.waitUntil(
    () =>
      app
        .texts()
        .some((text) => text.includes("Starred") && text.includes("exit 0")),
    { timeout: 5000 },
  );

  // Deleting the persisted block removes it from history.
  await app.press("Open block details: echo PERSISTED");
  await app.waitUntil(() => app.shows("id:block-detail-view"), { timeout: 5000 });
  await app.press("id:block-detail-menu");
  await app.waitUntil(() => app.shows("id:block-detail-delete"), { timeout: 5000 });
  await app.press("id:block-detail-delete");
  await app.waitUntil(() => app.shows("id:history-empty"), { timeout: 5000 });
});
