import { expect, test } from "nsh/test";

import { PluginKernel } from "./registry";
import {
  readStatusSlot,
  readStatusSlots,
  runStatusItem,
  STATUS_SLOTS,
  UI_SLOT_LIMITS,
} from "./uiSlots";

test("status slots sanitize declarative data, order, limit and link only live commands", async () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);
  let runs = 0;
  kernel.registerCommand("demo", {
    id: "demo-run",
    run() {
      runs += 1;
    },
  });
  kernel.registerUi("demo", STATUS_SLOTS.left, {
    id: "demo-beta",
    order: 2,
    data: {
      label: " Beta\u0007  ready ",
      tone: "danger",
      commandId: "demo-run",
      tooltip: " Run \u0000 now ",
    },
  });
  kernel.registerUi("core", STATUS_SLOTS.left, {
    id: "core-alpha",
    order: 1,
    data: { label: "Alpha", tone: "accent" },
  });
  kernel.registerUi("demo", STATUS_SLOTS.left, {
    id: "demo-missing",
    order: 3,
    data: { label: "Missing command", commandId: "ghost.cmd" },
  });
  kernel.registerUi("demo", STATUS_SLOTS.left, {
    id: "demo-invalid",
    order: 0,
    data: null,
  });
  kernel.registerUi("demo", STATUS_SLOTS.left, {
    id: "demo-blank",
    order: 0,
    data: { label: " \u0007 " },
  });
  kernel.registerUi("demo", STATUS_SLOTS.left, {
    id: "demo-tone",
    order: 4,
    data: { label: "Tone", tone: "bogus" },
  });
  kernel.registerUi("demo", STATUS_SLOTS.right, {
    id: "demo-version",
    data: { label: "v1", tooltip: "" },
  });

  const left = readStatusSlot(kernel, STATUS_SLOTS.left);
  expect(left.map((item) => item.id)).toEqual([
    "core-alpha",
    "demo-beta",
    "demo-missing",
    "demo-tone",
  ]);
  expect(left[0]).toMatchObject({
    slot: "status.left",
    owner: "core",
    label: "Alpha",
    tone: "accent",
  });
  expect(left[1]).toMatchObject({
    slot: "status.left",
    owner: "demo",
    order: 2,
    label: "Beta ready",
    tone: "danger",
    commandId: "demo-run",
    tooltip: "Run now",
  });
  expect(left[2].commandId).toBe(undefined);
  expect(left[3].tone).toBe("default");
  expect(left[3].commandId).toBe(undefined);

  const both = readStatusSlots(kernel);
  expect(both.left.length).toBe(4);
  expect(both.right).toEqual([
    {
      slot: "status.right",
      id: "demo-version",
      owner: "demo",
      order: 0,
      label: "v1",
      tone: "default",
    },
  ]);
  expect(readStatusSlot(kernel, "status.unknown")).toEqual([]);
  expect(readStatusSlot(kernel, STATUS_SLOTS.left, 0)).toEqual([]);
  expect(readStatusSlot(kernel, STATUS_SLOTS.left, 2).map((item) => item.id)).toEqual([
    "core-alpha",
    "demo-beta",
  ]);

  kernel.registerUi("demo", STATUS_SLOTS.left, {
    id: "demo-long",
    order: 9,
    data: { label: "x".repeat(120) },
  });
  const long = readStatusSlot(kernel, STATUS_SLOTS.left, 10).find(
    (item) => item.id === "demo-long",
  );
  expect(long?.label.length).toBe(UI_SLOT_LIMITS.labelChars);

  expect(await runStatusItem(kernel, left[1])).toBe(true);
  expect(runs).toBe(1);
  expect(await runStatusItem(kernel, left[0])).toBe(false);
  const command = kernel.registerCommand("demo", {
    id: "demo-temp",
    run() {
      runs += 10;
    },
  });
  kernel.registerUi("demo", STATUS_SLOTS.right, {
    id: "demo-temp-slot",
    data: { label: "Temp", commandId: "demo-temp" },
  });
  const temp = readStatusSlot(kernel, STATUS_SLOTS.right).find(
    (item) => item.id === "demo-temp-slot",
  );
  expect(temp?.commandId).toBe("demo-temp");
  command();
  expect(
    readStatusSlot(kernel, STATUS_SLOTS.right).find(
      (item) => item.id === "demo-temp-slot",
    )?.commandId,
  ).toBe(undefined);
});

test("kernel subscriptions notify on slot, command and disposal changes", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core" }, { id: "demo" }]);
  let changes = 0;
  const unsubscribe = kernel.subscribe(() => {
    changes += 1;
  });
  const command = kernel.registerCommand("demo", {
    id: "demo-run",
    run() {},
  });
  expect(changes).toBeGreaterThanOrEqual(1);
  const before = changes;
  const slot = kernel.registerUi("demo", STATUS_SLOTS.right, {
    id: "demo-badge",
    data: { label: "Demo", commandId: "demo-run" },
  });
  expect(changes).toBeGreaterThan(before);
  const afterRegister = changes;
  slot();
  expect(changes).toBeGreaterThan(afterRegister);
  const afterDispose = changes;
  command();
  expect(changes).toBeGreaterThan(afterDispose);

  kernel.subscribe(() => {
    throw new Error("observer failure");
  });
  expect(() =>
    kernel.registerUi("demo", STATUS_SLOTS.right, { id: "demo-ok", data: { label: "ok" } }),
  ).not.toThrow();

  const frozen = changes;
  unsubscribe();
  kernel.registerUi("demo", STATUS_SLOTS.right, { id: "demo-next", data: { label: "next" } });
  expect(changes).toBe(frozen);
  expect(() => kernel.subscribe(null as never)).toThrow();
});
