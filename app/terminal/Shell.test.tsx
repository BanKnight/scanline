import { expect, test } from "nsh/test";

import { createBashRcLoader } from "./shell";

test("bash rc loader retries after a failed write and caches success", async () => {
  let calls = 0;
  const load = createBashRcLoader((script) => {
    calls += 1;
    expect(script.length).toBeGreaterThan(0);
    if (calls === 1) throw new Error("disk busy");
    return "/tmp/bash.rc";
  });

  expect(await load()).toBe(null);
  expect(calls).toBe(1);

  // The failure was not cached: the next session retries and succeeds.
  expect(await load()).toBe("/tmp/bash.rc");
  expect(calls).toBe(2);

  // Success is cached for subsequent sessions.
  expect(await load()).toBe("/tmp/bash.rc");
  expect(calls).toBe(2);
});

test("bash rc loader caches a successful null (no data directory)", async () => {
  let calls = 0;
  const load = createBashRcLoader(() => {
    calls += 1;
    return null;
  });
  expect(await load()).toBe(null);
  expect(await load()).toBe(null);
  expect(calls).toBe(1);
});
