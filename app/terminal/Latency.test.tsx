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
    { timeout: 60000 },
  );
  const result = app.texts("id:result")[0];
  console.log("latency fixture:", result);
  const read = (key: string): number => {
    const match = result.match(new RegExp(`${key}=([\\d.]+)ms`));
    expect(match).not.toBeNull();
    return Number(match![1]);
  };
  // Generous regression guards on the Linux headless dev host; the measured
  // baseline is sub-millisecond for echo/command (QuickJS debug) on an idle
  // host and a few ms for a 64 KiB chunk through decode + trackers + write.
  // PTY roundtrip samples include OS scheduling, so they get more headroom on
  // shared hosts; pure pipeline guards stay tighter. p99 guards catch tail
  // regressions that an average hides.
  expect(read("echo_p50")).toBeLessThan(4);
  expect(read("echo_p99")).toBeLessThan(25);
  expect(read("command_p50")).toBeLessThan(15);
  expect(read("command_p99")).toBeLessThan(45);
  expect(read("chunk_p50")).toBeLessThan(6);
  expect(read("chunk_p99")).toBeLessThan(25);
  expect(read("chunk64_p50")).toBeLessThan(20);
  expect(read("chunk64_p99")).toBeLessThan(40);
  expect(read("block_p50")).toBeLessThan(10);
  expect(read("block_p99")).toBeLessThan(25);
}, 120_000);
