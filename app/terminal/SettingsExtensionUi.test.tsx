import { expect, test } from "nsh/test";

import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const ANDROID = {
  platform: "android" as const,
  locale: "en-US",
  localeSettings: { languages: ["en-US"] },
};

const HOST = "com.example.hostmod";
const TRUSTED = "com.example.trustedmod";
const FAIL = "com.example.failmod";
const NSH = "com.example.nshmod";
const INCOMPATIBLE = "com.example.incompatible";
const NSHFAIL = "com.example.nshfail";

const state = (app: Awaited<ReturnType<typeof open>>) =>
  JSON.parse(app.texts("id:fixture-extension-state").join("")) as {
    revision: number;
    safeMode: boolean;
    list: [string, string, string][];
  };

const entryState = (app: Awaited<ReturnType<typeof open>>, id: string) =>
  state(app).list.find((entry) => entry[0] === id)?.[2];

async function openDesktopPluginGroup() {
  const app = await open("./SettingsExtensionFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  await app.press("id:settings-nav-plugin");
  await app.waitUntil(() => app.shows("id:settings-group-plugin"), {
    timeout: 5000,
  });
  await app.waitUntil(() => entryState(app, NSH) === "activated", {
    timeout: 5000,
  });
  return app;
}

test("plugin management lists host modules and NSH packages and controls host lifecycle", async () => {
  const app = await openDesktopPluginGroup();

  // Host module starts disabled with its metadata, counts, and an Enable action.
  expect(
    app.texts(`id:settings-plugin-state-${HOST}`).join(""),
  ).toBe("Disabled");
  expect(app.texts(`id:settings-plugin-meta-${HOST}`).join("")).toContain(
    "Host module",
  );
  expect(app.texts(`id:settings-plugin-meta-${HOST}`).join("")).toContain(
    "v2.0.0",
  );
  expect(app.texts(`id:settings-plugin-meta-${HOST}`).join("")).toContain(
    "third-party",
  );
  expect(
    app.texts(`id:settings-plugin-owner-${HOST}-value`).join(""),
  ).toContain("0 commands");
  expect(app.shows(`id:settings-plugin-enable-${HOST}`)).toBe(true);
  expect(app.shows(`id:settings-plugin-disable-${HOST}`)).toBe(false);
  expect(app.shows(`id:settings-plugin-reload-${HOST}`)).toBe(false);

  await app.press(`id:settings-plugin-enable-${HOST}`);
  await app.waitUntil(() => entryState(app, HOST) === "running", {
    timeout: 5000,
  });
  expect(app.texts(`id:settings-plugin-state-${HOST}`).join("")).toBe(
    "Running",
  );
  expect(
    app.texts(`id:settings-plugin-owner-${HOST}-value`).join(""),
  ).toContain("1 commands");
  expect(app.shows(`id:settings-plugin-enable-${HOST}`)).toBe(false);
  expect(app.shows(`id:settings-plugin-disable-${HOST}`)).toBe(true);
  expect(app.shows(`id:settings-plugin-reload-${HOST}`)).toBe(true);

  const beforeReload = state(app).revision;
  await app.press(`id:settings-plugin-reload-${HOST}`);
  await app.waitUntil(() => state(app).revision > beforeReload, {
    timeout: 5000,
  });
  expect(entryState(app, HOST)).toBe("running");
  expect(app.texts(`id:settings-plugin-state-${HOST}`).join("")).toBe(
    "Running",
  );
  expect(
    app.texts(`id:settings-plugin-owner-${HOST}-value`).join(""),
  ).toContain("1 commands");
  expect(app.shows(`id:settings-plugin-action-error-${HOST}`)).toBe(false);

  await app.press(`id:settings-plugin-disable-${HOST}`);
  await app.waitUntil(() => entryState(app, HOST) === "disabled", {
    timeout: 5000,
  });
  expect(app.texts(`id:settings-plugin-state-${HOST}`).join("")).toBe(
    "Disabled",
  );
  expect(
    app.texts(`id:settings-plugin-owner-${HOST}-value`).join(""),
  ).toContain("0 commands");
  expect(app.shows(`id:settings-plugin-enable-${HOST}`)).toBe(true);

  // A failed activation surfaces the error and offers Enable again.
  await app.press(`id:settings-plugin-enable-${FAIL}`);
  await app.waitUntil(() => entryState(app, FAIL) === "failed", {
    timeout: 5000,
  });
  expect(app.texts(`id:settings-plugin-state-${FAIL}`).join("")).toBe("Failed");
  expect(app.texts(`id:settings-plugin-error-${FAIL}`).join("")).toContain(
    "boom",
  );
  expect(app.shows(`id:settings-plugin-enable-${FAIL}`)).toBe(true);

  // NSH packages show their version/source and can be disabled, but enabling
  // or reloading requires a restart, so no stale action is offered.
  expect(app.texts(`id:settings-plugin-state-${NSH}`).join("")).toBe("Active");
  expect(app.texts(`id:settings-plugin-meta-${NSH}`).join("")).toContain(
    "NSH package",
  );
  expect(app.texts(`id:settings-plugin-meta-${NSH}`).join("")).toContain(
    "v1.2.0",
  );
  expect(
    app.texts(`id:settings-plugin-owner-${NSH}-value`).join(""),
  ).toContain("1 commands");
  expect(app.shows(`id:settings-plugin-disable-${NSH}`)).toBe(true);
  expect(app.shows(`id:settings-plugin-reload-${NSH}`)).toBe(false);

  await app.press(`id:settings-plugin-disable-${NSH}`);
  await app.waitUntil(() => entryState(app, NSH) === "disabled", {
    timeout: 5000,
  });
  expect(app.texts(`id:settings-plugin-state-${NSH}`).join("")).toBe(
    "Disabled",
  );
  expect(app.texts(`id:settings-plugin-hint-${NSH}`).join("")).toContain(
    "restart",
  );
  expect(app.shows(`id:settings-plugin-enable-${NSH}`)).toBe(false);
  expect(
    app.texts(`id:settings-plugin-owner-${NSH}-value`).join(""),
  ).toContain("0 commands");

  expect(
    app.texts(`id:settings-plugin-state-${INCOMPATIBLE}`).join(""),
  ).toBe("Incompatible");
  expect(
    app.texts(`id:settings-plugin-hint-${INCOMPATIBLE}`).join(""),
  ).toContain("incompatible");
  expect(app.shows(`id:settings-plugin-enable-${INCOMPATIBLE}`)).toBe(false);
  expect(app.shows(`id:settings-plugin-disable-${INCOMPATIBLE}`)).toBe(false);

  // A package that fails activation reports the error and needs a restart.
  expect(app.texts(`id:settings-plugin-state-${NSHFAIL}`).join("")).toBe(
    "Failed",
  );
  expect(app.texts(`id:settings-plugin-error-${NSHFAIL}`).join("")).toContain(
    "boom",
  );
  expect(app.texts(`id:settings-plugin-hint-${NSHFAIL}`).join("")).toContain(
    "restart",
  );
  expect(app.shows(`id:settings-plugin-enable-${NSHFAIL}`)).toBe(false);
  expect(app.shows(`id:settings-plugin-reload-${NSHFAIL}`)).toBe(false);
});

test("safe mode blocks untrusted host modules and keeps trusted modules running", async () => {
  const app = await openDesktopPluginGroup();
  await app.press(`id:settings-plugin-enable-${HOST}`);
  await app.waitUntil(() => entryState(app, HOST) === "running", {
    timeout: 5000,
  });
  await app.press(`id:settings-plugin-enable-${TRUSTED}`);
  await app.waitUntil(() => entryState(app, TRUSTED) === "running", {
    timeout: 5000,
  });
  expect(app.accessibility("id:settings-plugin-safe-mode-switch")?.checked).toBe(
    "false",
  );

  await app.press("id:settings-plugin-safe-mode-switch");
  await app.waitUntil(() => state(app).safeMode === true, { timeout: 5000 });
  expect(app.accessibility("id:settings-plugin-safe-mode-switch")?.checked).toBe(
    "true",
  );
  expect(entryState(app, HOST)).toBe("blocked");
  expect(entryState(app, TRUSTED)).toBe("running");
  expect(entryState(app, NSH)).toBe("blocked");
  expect(app.texts(`id:settings-plugin-state-${HOST}`).join("")).toBe(
    "Blocked",
  );
  expect(app.texts(`id:settings-plugin-hint-${HOST}`).join("")).toContain(
    "safe mode",
  );
  // Enable stays visible but disabled while safe mode blocks the module.
  expect(app.accessibility(`id:settings-plugin-enable-${HOST}`)?.disabled).toBe(
    true,
  );
  expect(
    app.accessibility(`id:settings-plugin-reload-${TRUSTED}`)?.disabled,
  ).toBe(false);
  expect(app.texts(`id:settings-plugin-state-${NSH}`).join("")).toBe(
    "Blocked",
  );
  // NSH packages blocked by safe mode explain both safe mode and the restart.
  expect(app.texts(`id:settings-plugin-hint-${NSH}`).join("")).toContain(
    "safe mode",
  );
  expect(app.texts(`id:settings-plugin-hint-${NSH}`).join("")).toContain(
    "restart",
  );

  await app.press("id:settings-plugin-safe-mode-switch");
  await app.waitUntil(() => state(app).safeMode === false, { timeout: 5000 });
  expect(entryState(app, HOST)).toBe("running");
  expect(entryState(app, TRUSTED)).toBe("running");
  // NSH packages cannot re-activate after safe-mode rollback without a restart.
  expect(entryState(app, NSH)).toBe("blocked");
  expect(app.texts(`id:settings-plugin-hint-${NSH}`).join("")).toContain(
    "restart",
  );
});

test("mobile plugin group exposes management controls in the compact layout", async () => {
  const app = await open("./SettingsExtensionFixture.tsx", ANDROID);
  await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  await app.press("id:settings-mobile-row-plugin");
  await app.waitUntil(() => app.shows("id:settings-group-plugin"), {
    timeout: 5000,
  });
  await app.waitUntil(() => entryState(app, NSH) === "activated", {
    timeout: 5000,
  });
  expect(app.shows("id:settings-plugin-safe-mode-switch")).toBe(true);
  await app.press(`id:settings-plugin-enable-${HOST}`);
  await app.waitUntil(() => entryState(app, HOST) === "running", {
    timeout: 5000,
  });
  expect(app.texts(`id:settings-plugin-state-${HOST}`).join("")).toBe(
    "Running",
  );
  expect(app.shows(`id:settings-plugin-disable-${HOST}`)).toBe(true);
  await app.press("id:settings-plugin-safe-mode-switch");
  await app.waitUntil(() => state(app).safeMode === true, { timeout: 5000 });
  expect(entryState(app, HOST)).toBe("blocked");
});

test("plugin management strings follow the active locale", async () => {
  const app = await open("./SettingsExtensionFixture.tsx", {
    width: 1240,
    height: 710,
    platform: "linux",
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  await app.press("id:settings-nav-plugin");
  await app.waitUntil(() => app.shows("id:settings-group-plugin"), {
    timeout: 5000,
  });
  await app.waitUntil(() => entryState(app, NSH) === "activated", {
    timeout: 5000,
  });
  expect(
    app.accessibility("id:settings-plugin-safe-mode-switch")?.label,
  ).toBe("安全模式");
  expect(app.texts(`id:settings-plugin-state-${HOST}`).join("")).toBe(
    "已禁用",
  );
  expect(app.texts(`id:settings-plugin-meta-${HOST}`).join("")).toContain(
    "宿主模块",
  );
  expect(app.texts(`id:settings-plugin-meta-${HOST}`).join("")).toContain(
    "第三方",
  );
  expect(app.texts(`id:settings-plugin-state-${NSH}`).join("")).toBe(
    "已激活",
  );
});
