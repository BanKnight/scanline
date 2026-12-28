import { expect, open, test } from "nsh/test";

function parseSummary(summary: string): { count: number; first: string; last: string } {
  const [count, first, last] = summary.split(":");
  return { count: Number(count), first, last };
}

async function waitRows(app: Awaited<ReturnType<typeof open>>): Promise<number> {
  await app.waitUntil(
    () => Number(app.texts("id:rows")[0] ?? "0") > 0,
    { timeout: 5000 },
  );
  return Number(app.texts("id:rows")[0]);
}

async function dump(app: Awaited<ReturnType<typeof open>>): Promise<string> {
  const before = app.texts("id:summary")[0];
  await app.press("id:dump");
  await app.waitUntil(() => app.texts("id:summary")[0] !== before, { timeout: 5000 });
  return app.texts("id:summary")[0];
}

test("retains the default scrollback and trims to the configured line count", async () => {
  // `scrollback` is read when the emulator is created, so each capacity is
  // checked on its own mount (a live config edit keeps the current session).
  const fullApp = await open("./ScrollbackFixture.tsx", { width: 800, height: 500 });
  const fullRows = await waitRows(fullApp);
  await fullApp.press("id:write-1200");
  const full = parseSummary(await dump(fullApp));
  expect(full.last).toBe("ROW_1200");
  expect(full.first).toBe(`ROW_${1201 - full.count}`);
  expect(full.count).toBeGreaterThanOrEqual(1000);
  expect(full.count).toBeLessThanOrEqual(1000 + fullRows + 1);

  const smallApp = await open("./ScrollbackSmallFixture.tsx", { width: 800, height: 500 });
  const smallRows = await waitRows(smallApp);
  await smallApp.press("id:write-300");
  const trimmed = parseSummary(await dump(smallApp));
  expect(trimmed.last).toBe("ROW_300");
  expect(trimmed.first).toBe(`ROW_${301 - trimmed.count}`);
  expect(trimmed.count).toBeGreaterThanOrEqual(40);
  expect(trimmed.count).toBeLessThanOrEqual(40 + smallRows + 1);

  const zeroApp = await open("./ScrollbackZeroFixture.tsx", { width: 800, height: 500 });
  const zeroRows = await waitRows(zeroApp);
  await zeroApp.press("id:write-300");
  const screenOnly = parseSummary(await dump(zeroApp));
  expect(screenOnly.last).toBe("ROW_300");
  expect(screenOnly.first).toBe(`ROW_${301 - screenOnly.count}`);
  expect(screenOnly.count).toBeLessThanOrEqual(zeroRows + 1);
});

test("follows the bottom and stays parked while scrolled up", async () => {
  const app = await open("./../App.tsx", { width: 1240, height: 710, platform: "linux" });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });

  await app.type(
    "label:Terminal",
    "clear; seq 101 350; (sleep 0.8; echo LATE_OUTPUT) &\n",
  );
  await app.waitUntil(() => app.texts().some((text) => text.trim() === "350"), {
    timeout: 5000,
  });
  await app.wait(100);
  expect(app.texts().includes("350")).toBe(true);

  // Scrolled up: background output does not yank the viewport to the bottom.
  await app.wheel("id:terminal", { y: -10000 });
  await app.waitUntil(() => app.texts().includes("101"), { timeout: 5000 });
  expect(app.texts().some((text) => text.includes("LATE_OUTPUT"))).toBe(false);
  await app.wait(1200);
  expect(app.texts().includes("101")).toBe(true);
  expect(app.texts().some((text) => text.includes("LATE_OUTPUT"))).toBe(false);

  // Returning to the bottom shows the output that arrived meanwhile.
  await app.wheel("id:terminal", { y: 10000 });
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("LATE_OUTPUT")),
    { timeout: 5000 },
  );
  expect(app.texts().includes("101")).toBe(false);

  // At the bottom, new output follows the viewport.
  await app.type("label:Terminal", "echo FOLLOW_OK\n");
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("FOLLOW_OK") && !text.includes("echo")),
    { timeout: 5000 },
  );
});
