import { expect, open, test } from "nsh/test";

test("measures the TSX PTY pipeline latency", async () => {
  const app = await open("./LatencyFixture.tsx", { width: 800, height: 500 });
  await app.waitUntil(() => app.texts("id:result").length === 1, { timeout: 5000 });
  await app.press("id:run");
  await app.waitUntil(
    () => {
      const text = app.texts("id:result")[0] ?? "";
      return text !== "idle" && text !== "running";
    },
    { timeout: 30000 },
  );
  const result = app.texts("id:result")[0];
  console.log("latency fixture:", result);
  const match = result.match(/^echo=([\d.]+)ms command=([\d.]+)ms$/);
  expect(match).not.toBeNull();
  // Generous regression guards on the Linux headless dev host; the measured
  // baseline is ~0.4ms echo / ~1.1ms command (QuickJS debug). A polling
  // regression (the old 5ms loop) would push echo above 5ms.
  expect(Number(match![1])).toBeLessThan(5);
  expect(Number(match![2])).toBeLessThan(10);
}, 60_000);
