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

test("status bar renders plugin slots, runs their commands and drops removed contributions", async () => {
  const app = await open("./PluginSlotFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  expect(app.shows("id:status-plugin-demo-badge")).toBe(true);
  expect(app.shows("id:status-plugin-demo-version")).toBe(true);
  expect(app.texts("id:status-plugin-demo-badge").join("")).toContain("Plugin ready");
  expect(app.texts("id:status-plugin-demo-version").join("")).toContain("Demo 1.0");
  expect(app.texts("id:fixture-runs").join("")).toBe("runs:0");

  await app.press("id:status-plugin-demo-badge");
  await app.waitUntil(() => app.texts("id:fixture-runs").join("") === "runs:1", {
    timeout: 5000,
  });

  await app.type(
    "id:terminal",
    `${fakeBlock("echo PLUGIN_BLOCK_OK", "PLUGIN_BLOCK_OK", 0)}${NL}`,
  );
  await app.waitUntil(
    () => app.texts("id:fixture-block-event").join("").endsWith(":done:0"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-block-event").join("")).not.toContain(
    "PLUGIN_BLOCK_OK",
  );

  await app.press("id:fixture-read-blocks");
  await app.waitUntil(
    () => app.texts("id:fixture-blocks").join("").includes("PLUGIN_BLOCK_OK"),
    { timeout: 5000 },
  );
  const blocksText = app.texts("id:fixture-blocks").join("");
  expect(blocksText).toContain("echo PLUGIN_BLOCK_OK");

  await app.press("id:fixture-remove-badge");
  await app.waitUntil(() => !app.shows("id:status-plugin-demo-badge"), {
    timeout: 5000,
  });
  expect(app.shows("id:status-plugin-demo-version")).toBe(true);
});
