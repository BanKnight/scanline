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

test("plugin exec routes through approval, deny audit and allowlist hits", async () => {
  const app = await open("./PluginExecFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  // No allowlist rule: the approval overlay opens as a plugin source.
  await app.press("id:fixture-plugin-exec");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  expect(app.texts("id:fixture-outcome").join("")).toBe("pending");
  expect(app.texts("id:approval-source").join("")).toContain("plugin:demo");
  expect(app.texts("id:approval-source").join("")).toContain("from plugin");
  expect(app.texts("id:approval-command").join("")).toBe("echo PLUGIN_RUN");

  await app.press("id:approval-deny");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-audit").join("").includes("deny|plugin|plugin:demo|deny|echo PLUGIN_RUN"),
    { timeout: 5000 },
  );

  // Allow once runs the command and records a plugin-sourced approval.
  await app.press("id:fixture-plugin-exec");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.press("id:approval-allow");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("PLUGIN_RUN")),
    { timeout: 5000 },
  );
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-audit").join("").includes("approval|plugin|plugin:demo|allow|echo PLUGIN_RUN"),
    { timeout: 5000 },
  );
  expect(app.texts("id:fixture-audit").join("")).not.toContain("rule-hit|");

  // With an allowlist rule, the request runs immediately and records rule-hit.
  await app.press("id:fixture-plugin-rule");
  await app.press("id:fixture-plugin-exec");
  await app.waitUntil(() => app.texts("id:fixture-outcome").join("") === "allowed", {
    timeout: 5000,
  });
  expect(app.shows("id:approval-overlay")).toBe(false);
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-audit").join("").includes("rule-hit|plugin|plugin:demo|-|echo PLUGIN_RUN"),
    { timeout: 5000 },
  );
});

test("plugin block rerun reuses the captured command and trust gate", async () => {
  const app = await open("./PluginExecFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.wait(300);

  await app.type("id:terminal", `${fakeBlock("echo PLUGIN_RUN", "PLUGIN_RUN", 0)}${NL}`);
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("PLUGIN_RUN")),
    { timeout: 5000 },
  );
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-block-count").join("") === "blocks:1",
    { timeout: 5000 },
  );

  // No rule yet: rerun opens the approval overlay with the block command.
  await app.press("id:fixture-plugin-rerun");
  await app.waitUntil(() => app.shows("id:approval-overlay"), { timeout: 5000 });
  expect(app.texts("id:approval-command").join("")).toBe("echo PLUGIN_RUN");
  expect(app.texts("id:approval-source").join("")).toContain("plugin:demo");
  await app.press("id:approval-deny");
  await app.waitUntil(() => !app.shows("id:approval-overlay"), { timeout: 5000 });

  // Allowlisted rerun runs immediately.
  await app.press("id:fixture-plugin-rule");
  await app.press("id:fixture-plugin-rerun");
  await app.waitUntil(() => app.texts("id:fixture-outcome").join("") === "allowed", {
    timeout: 5000,
  });
  await app.press("id:fixture-audit-refresh");
  await app.waitUntil(
    () => app.texts("id:fixture-audit").join("").includes("rule-hit|plugin|plugin:demo|-|echo PLUGIN_RUN"),
    { timeout: 5000 },
  );
});
