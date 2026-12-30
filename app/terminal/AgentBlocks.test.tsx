import { expect, test } from "nsh/test";
import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);
const mark = (payload: string) => `\\033]${payload}\\007`;

function fakeBlock(command: string, output: string, code: number, status?: string): string {
  const body =
    `${mark("133;A")}$ ${mark("133;B")}${command}\\r\\n` +
    `${mark("133;C")}${output}\\r\\n` +
    (status === undefined ? "" : `${mark(`1337;Scanline;status;${status}`)}`) +
    `${mark(`133;D;${code}`)}`;
  return `printf '${body}'`;
}

test("running blocks show OSC 9;4 progress and the drawer filters by program status", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  // A finished block with a reported failed program status.
  await app.type(
    "id:terminal",
    `${fakeBlock("make test", "FAILED", 1, "failed")}${NL}`,
  );
  await app.wait(500);
  // A running block reporting normalized 40% progress.
  await app.type(
    "id:terminal",
    `printf '${mark("133;A")}$ ${mark("133;B")}cargo bench\\r\\n${mark("133;C")}\\033]9;4;1;40\\007'${NL}`,
  );
  await app.wait(400);

  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-card-1"), { timeout: 5000 });
  await app.waitUntil(() => app.shows("id:block-progress-2"), { timeout: 5000 });
  expect(app.shows("id:block-progress-1")).toBe(false);
  expect(app.texts("id:blocks-filter-label-terminal").join("")).toBe("All");

  // Filter by program status: only the failed block remains, then reset to all.
  await app.press("id:blocks-filter-terminal");
  await app.waitUntil(() => app.shows("id:blocks-filter-option-failed"), {
    timeout: 5000,
  });
  await app.press("id:blocks-filter-option-failed");
  await app.waitUntil(() => !app.shows("id:block-card-2"), { timeout: 5000 });
  expect(app.shows("id:block-card-1")).toBe(true);
  expect(app.texts("id:blocks-filter-label-terminal").join("")).toBe("Failed");

  await app.press("id:blocks-filter-terminal");
  await app.waitUntil(() => app.shows("id:blocks-filter-option-all"), {
    timeout: 5000,
  });
  await app.press("id:blocks-filter-option-all");
  await app.waitUntil(() => app.shows("id:block-card-2"), { timeout: 5000 });
  expect(app.texts("id:blocks-filter-label-terminal").join("")).toBe("All");
});

test("a working block without OSC 9;4 shows indeterminate progress on the tab and card", async () => {
  const app = await open("./../App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);
  await app.type(
    "id:terminal",
    `printf '${mark("133;A")}$ ${mark("133;B")}cargo test\r\n${mark("133;C")}${mark("1337;Scanline;status;working")}'${NL}`,
  );
  await app.waitUntil(() => app.shows("id:tab-progress-terminal"), {
    timeout: 5000,
  });
  await app.press("id:blocks-toggle-terminal");
  await app.waitUntil(() => app.shows("id:block-progress-1"), { timeout: 5000 });
  expect(app.shows("id:block-progress-1")).toBe(true);
});
