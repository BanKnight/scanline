import { expect, open, test } from "nsh/test";

const DESKTOP = { width: 1240, height: 710 };

test("starts a shell and roundtrips input and output", async () => {
  const app = await open("./App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  const texts = app.texts();
  expect(texts).toContain("Scanline");
  expect(texts).toContain("Phosphor CRT");
  expect(texts.some((text) => /^PID [1-9]\d*$/.test(text))).toBe(true);
  const size = texts.find((text) => /^\d+ × \d+$/.test(text));
  expect(size).toBeDefined();
  const [cols, rows] = size!.split(" × ").map((value) => Number(value));
  expect(cols).toBeGreaterThan(0);
  expect(rows).toBeGreaterThan(0);

  await app.type("label:Terminal", "echo HELLO_$((20+2))\n");
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("HELLO_22")),
    { timeout: 5000 },
  );

  await app.type("label:Terminal", "stty size\n");
  await app.waitUntil(
    () => app.texts().some((text) => text.includes(`${rows} ${cols}`)),
    { timeout: 5000 },
  );
});

test("keeps the PTY size in sync after a window resize", async () => {
  const app = await open("./App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  const initialSize = app.texts().find((text) => /^\d+ × \d+$/.test(text));
  expect(initialSize).toBeDefined();

  await app.setViewport(900, 600);
  await app.waitUntil(
    () => {
      const size = app.texts().find((text) => /^\d+ × \d+$/.test(text));
      return size !== undefined && size !== initialSize;
    },
    { timeout: 5000 },
  );
  const nextSize = app.texts().find((text) => /^\d+ × \d+$/.test(text))!;
  const [cols, rows] = nextSize.split(" × ").map((value) => Number(value));

  await app.type("label:Terminal", "stty size\n");
  await app.waitUntil(
    () => app.texts().some((text) => text.includes(`${rows} ${cols}`)),
    { timeout: 5000 },
  );
});

test("reports the shell exit in the status strip", async () => {
  const app = await open("./App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.type("label:Terminal", "exit 3\n");
  await app.waitUntil(
    () => app.texts().includes("Exited") && app.texts().includes("exit code 3"),
    { timeout: 5000 },
  );
});

test("shows the interface in the system language", async () => {
  const app = await open("./App.tsx", {
    ...DESKTOP,
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.texts().includes("运行中"), { timeout: 10000 });
  const texts = app.texts();
  expect(texts).toContain("Scanline");
  expect(texts).toContain("Phosphor CRT");
  expect(texts.some((text) => /^PID [1-9]\d*$/.test(text))).toBe(true);

  await app.type("label:终端", "exit 3\n");
  await app.waitUntil(
    () => app.texts().includes("已退出") && app.texts().includes("退出码 3"),
    { timeout: 5000 },
  );
  expect(app.texts().includes("Exited")).toBe(false);
  expect(app.texts().includes("exit code 3")).toBe(false);
});

test("drops secondary status details in a compact window", async () => {
  const app = await open("./App.tsx", DESKTOP);
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  expect(app.texts()).toContain("Phosphor CRT");
  expect(app.texts().some((text) => /^PID [1-9]\d*$/.test(text))).toBe(true);

  await app.setViewport(560, 600);
  await app.waitUntil(
    () =>
      !app.texts().includes("Phosphor CRT") &&
      !app.texts().some((text) => /^PID /.test(text)),
    { timeout: 5000 },
  );
  const compact = app.texts();
  expect(compact).toContain("Running");
  expect(compact.some((text) => /^\d+ × \d+$/.test(text))).toBe(true);

  await app.setViewport(900, 600);
  await app.waitUntil(
    () =>
      app.texts().includes("Phosphor CRT") &&
      app.texts().some((text) => /^PID [1-9]\d*$/.test(text)),
    { timeout: 5000 },
  );
});
