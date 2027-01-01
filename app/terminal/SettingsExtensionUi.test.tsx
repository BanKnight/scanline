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
const INSTALLED = "com.example.installed";
const PACKAGE_LIMIT = 64 * 1024 * 1024;

const state = (app: Awaited<ReturnType<typeof open>>) =>
  JSON.parse(app.texts("id:fixture-extension-state").join("")) as {
    revision: number;
    safeMode: boolean;
    profile: string[];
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
  // Enabling a host module records the user profile choice (removed from the
  // persisted disabled list).
  await app.waitUntil(() => !state(app).profile.includes(HOST), {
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
  await app.waitUntil(() => state(app).profile.includes(HOST), {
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

  // NSH packages show their version/source and can be disabled; enabling a
  // disabled package clears its persisted profile entry and waits for restart.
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
  expect(app.shows(`id:settings-plugin-uninstall-${NSH}`)).toBe(true);
  expect(app.shows(`id:settings-plugin-uninstall-${HOST}`)).toBe(false);

  await app.press(`id:settings-plugin-disable-${NSH}`);
  await app.waitUntil(() => entryState(app, NSH) === "disabled", {
    timeout: 5000,
  });
  await app.waitUntil(() => state(app).profile.includes(NSH), {
    timeout: 5000,
  });
  expect(app.texts(`id:settings-plugin-state-${NSH}`).join("")).toBe(
    "Disabled",
  );
  expect(app.texts(`id:settings-plugin-hint-${NSH}`).join("")).toContain(
    "restart",
  );
  expect(app.shows(`id:settings-plugin-enable-${NSH}`)).toBe(true);
  expect(
    app.texts(`id:settings-plugin-owner-${NSH}-value`).join(""),
  ).toContain("0 commands");

  await app.press(`id:settings-plugin-enable-${NSH}`);
  await app.waitUntil(() => entryState(app, NSH) === "blocked", {
    timeout: 5000,
  });
  await app.waitUntil(() => !state(app).profile.includes(NSH), {
    timeout: 5000,
  });
  expect(app.shows(`id:settings-plugin-action-error-${NSH}`)).toBe(false);
  expect(app.texts(`id:settings-plugin-state-${NSH}`).join("")).toBe("Blocked");
  expect(app.texts(`id:settings-plugin-hint-${NSH}`).join("")).toContain(
    "restart",
  );
  expect(app.shows(`id:settings-plugin-enable-${NSH}`)).toBe(true);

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
  await app.press("id:settings-plugin-safe-mode-switch");
  await app.waitUntil(() => state(app).safeMode === false, { timeout: 5000 });

  // Compact layout keeps package install and uninstall controls usable.
  const mobilePackage = "com.example.mobilepkg";
  app.onPick(() => [
    {
      name: "mobile.nshpkg",
      data: new TextEncoder().encode(`install:${mobilePackage}:1.0.0`),
    },
  ]);
  await app.press("id:settings-plugin-install");
  await app.waitUntil(() => entryState(app, mobilePackage) === "activated", {
    timeout: 5000,
  });
  expect(app.shows(`id:settings-plugin-uninstall-${mobilePackage}`)).toBe(
    true,
  );
  await app.press(`id:settings-plugin-uninstall-${NSH}`);
  await app.waitUntil(
    () => app.shows(`id:settings-plugin-uninstall-prompt-${NSH}`),
    { timeout: 5000 },
  );
  expect(app.shows(`id:settings-plugin-uninstall-cancel-${NSH}`)).toBe(true);
  expect(app.shows(`id:settings-plugin-uninstall-confirm-${NSH}`)).toBe(true);
  await app.press(`id:settings-plugin-uninstall-cancel-${NSH}`);
  await app.waitUntil(
    () => !app.shows(`id:settings-plugin-uninstall-prompt-${NSH}`),
    { timeout: 5000 },
  );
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
  expect(
    app.texts("id:settings-plugin-install-row-hint").join(""),
  ).toContain("选择已签名的 .nshpkg 包");
  expect(
    app.accessibility(`id:settings-plugin-uninstall-${NSH}`)?.label,
  ).toBe(`卸载 ${NSH}`);
  expect(app.shows("id:settings-plugin-install")).toBe(true);

  // A failed user-profile write surfaces a localized warning while the
  // in-memory toggle stays in effect; enabling again clears it.
  await app.press(`id:settings-plugin-enable-${TRUSTED}`);
  await app.waitUntil(() => entryState(app, TRUSTED) === "running", {
    timeout: 5000,
  });
  await app.press(`id:settings-plugin-disable-${TRUSTED}`);
  await app.waitUntil(() => entryState(app, TRUSTED) === "disabled", {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:settings-plugin-profile-warning"), {
    timeout: 5000,
  });
  expect(
    app.texts("id:settings-plugin-profile-warning").join(""),
  ).toBe("用户配置无法保存到 scanline.toml，本次扩展更改仅在重启前生效。");
});

test("a failed user profile save surfaces a warning and clears on a later save", async () => {
  const app = await openDesktopPluginGroup();
  expect(app.shows("id:settings-plugin-profile-warning")).toBe(false);
  await app.press(`id:settings-plugin-enable-${TRUSTED}`);
  await app.waitUntil(() => entryState(app, TRUSTED) === "running", {
    timeout: 5000,
  });
  await app.press(`id:settings-plugin-disable-${TRUSTED}`);
  await app.waitUntil(() => entryState(app, TRUSTED) === "disabled", {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:settings-plugin-profile-warning"), {
    timeout: 5000,
  });
  expect(
    app.texts("id:settings-plugin-profile-warning").join(""),
  ).toContain("restart");
  await app.press(`id:settings-plugin-enable-${TRUSTED}`);
  await app.waitUntil(() => entryState(app, TRUSTED) === "running", {
    timeout: 5000,
  });
  await app.waitUntil(() => !app.shows("id:settings-plugin-profile-warning"), {
    timeout: 5000,
  });
});

test("plugin group installs, upgrades and refuses invalid packages", async () => {
  const app = await openDesktopPluginGroup();
  expect(app.shows("id:settings-plugin-install")).toBe(true);
  expect(
    app.texts("id:settings-plugin-install-row-hint").join(""),
  ).toContain(".nshpkg");
  expect(app.texts("id:settings-plugin-guide").join("")).toContain("upgrades");
  expect(app.shows("id:settings-plugin-install-feedback")).toBe(false);

  app.onPick(() => [
    {
      name: "installed.nshpkg",
      data: new TextEncoder().encode(
        `install:${INSTALLED}:1.0.0`,
      ),
    },
  ]);
  await app.press("id:settings-plugin-install");
  await app.waitUntil(() => entryState(app, INSTALLED) === "activated", {
    timeout: 5000,
  });
  expect(app.picks().length).toBe(1);
  expect(app.picks()[0]!.kind).toBe("files");
  expect(app.picks()[0]!.multiple).toBe(false);
  expect(app.picks()[0]!.maxSize).toBe(PACKAGE_LIMIT);
  expect(app.picks()[0]!.filters[0]!.extensions).toEqual(["nshpkg"]);
  expect(app.picks()[0]!.filters[0]!.name).toBe("NSH extension package");
  expect(
    app.texts(`id:settings-plugin-state-${INSTALLED}`).join(""),
  ).toBe("Active");
  expect(
    app.texts(`id:settings-plugin-meta-${INSTALLED}`).join(""),
  ).toContain("NSH package");
  expect(
    app.texts(`id:settings-plugin-meta-${INSTALLED}`).join(""),
  ).toContain("v1.0.0");
  expect(
    app.texts(`id:settings-plugin-owner-${INSTALLED}-value`).join(""),
  ).toContain("1 commands");
  expect(
    app.texts("id:settings-plugin-install-status").join(""),
  ).toBe(`Installed ${INSTALLED}.`);
  expect(app.shows("id:settings-plugin-install-detail")).toBe(false);

  // Installing a newer package with an existing id upgrades it in place.
  app.onPick(() => [
    {
      name: "nshmod.nshpkg",
      data: new TextEncoder().encode(`install:${NSH}:1.3.0`),
    },
  ]);
  await app.press("id:settings-plugin-install");
  await app.waitUntil(
    () =>
      app
        .texts(`id:settings-plugin-meta-${NSH}`)
        .join("")
        .includes("v1.3.0"),
    { timeout: 5000 },
  );
  expect(entryState(app, NSH)).toBe("activated");
  expect(
    app.texts("id:settings-plugin-install-status").join(""),
  ).toBe(`Updated ${NSH}.`);
  expect(app.picks().length).toBe(2);

  // Cancelling the picker changes nothing and keeps the previous result.
  app.onPick(() => null);
  await app.press("id:settings-plugin-install");
  await app.waitUntil(() => app.picks().length === 3, { timeout: 5000 });
  await app.waitUntil(
    () => app.accessibility("id:settings-plugin-install")?.disabled === false,
    { timeout: 5000 },
  );
  expect(app.texts("id:settings-plugin-install-status").join("")).toBe(
    `Updated ${NSH}.`,
  );
  expect(entryState(app, INSTALLED)).toBe("activated");
  expect(
    app.texts(`id:settings-plugin-meta-${NSH}`).join(""),
  ).toContain("v1.3.0");

  // An invalid package reports the loader error and changes nothing.
  app.onPick(() => [
    {
      name: "broken.nshpkg",
      data: new TextEncoder().encode("garbage"),
    },
  ]);
  await app.press("id:settings-plugin-install");
  await app.waitUntil(
    () =>
      app.shows("id:settings-plugin-install-status") &&
      app.texts("id:settings-plugin-install-status").join("") ===
        "Could not install the package.",
    { timeout: 5000 },
  );
  expect(
    app.texts("id:settings-plugin-install-detail").join(""),
  ).toContain("invalid package");
  expect(entryState(app, INSTALLED)).toBe("activated");
  expect(entryState(app, NSH)).toBe("activated");

  // Safe mode blocks installation and explains why.
  await app.press("id:settings-plugin-safe-mode-switch");
  await app.waitUntil(() => state(app).safeMode === true, { timeout: 5000 });
  expect(app.accessibility("id:settings-plugin-install")?.disabled).toBe(true);
  expect(
    app.texts("id:settings-plugin-install-row-hint").join(""),
  ).toContain("Safe mode blocks package installation");
  await app.press("id:settings-plugin-safe-mode-switch");
  await app.waitUntil(() => state(app).safeMode === false, { timeout: 5000 });
  expect(app.accessibility("id:settings-plugin-install")?.disabled).toBe(false);
});

test("plugin group uninstalls NSH packages after confirmation and reports failures", async () => {
  const app = await openDesktopPluginGroup();
  expect(app.shows(`id:settings-plugin-uninstall-${HOST}`)).toBe(false);
  expect(app.shows(`id:settings-plugin-uninstall-${NSH}`)).toBe(true);

  await app.press(`id:settings-plugin-uninstall-${NSH}`);
  await app.waitUntil(
    () => app.shows(`id:settings-plugin-uninstall-prompt-${NSH}`),
    { timeout: 5000 },
  );
  expect(entryState(app, NSH)).toBe("activated");
  // The trigger stays mounted while the prompt is open so focus is not lost.
  expect(
    app.accessibility(`id:settings-plugin-uninstall-${NSH}`)?.disabled,
  ).toBe(true);
  expect(
    app.accessibility(`id:settings-plugin-uninstall-cancel-${NSH}`)?.label,
  ).toBe(`Cancel uninstalling ${NSH}`);
  expect(
    app.accessibility(`id:settings-plugin-uninstall-confirm-${NSH}`)?.label,
  ).toBe(`Uninstall ${NSH}`);
  await app.press(`id:settings-plugin-uninstall-cancel-${NSH}`);
  await app.waitUntil(
    () => !app.shows(`id:settings-plugin-uninstall-prompt-${NSH}`),
    { timeout: 5000 },
  );
  expect(
    app.accessibility(`id:settings-plugin-uninstall-${NSH}`)?.disabled,
  ).toBe(false);
  expect(entryState(app, NSH)).toBe("activated");

  await app.press(`id:settings-plugin-uninstall-${NSH}`);
  await app.waitUntil(
    () => app.shows(`id:settings-plugin-uninstall-prompt-${NSH}`),
    { timeout: 5000 },
  );
  await app.press(`id:settings-plugin-uninstall-confirm-${NSH}`);
  await app.waitUntil(() => entryState(app, NSH) === undefined, {
    timeout: 5000,
  });
  await app.waitUntil(
    () => !app.shows(`id:settings-plugin-owner-${NSH}`),
    { timeout: 5000 },
  );
  expect(
    app.texts("id:settings-plugin-uninstall-status").join(""),
  ).toBe(`Uninstalled ${NSH}.`);
  expect(
    app.texts(`id:settings-plugin-owner-${HOST}-value`).join(""),
  ).toContain("0 commands");

  // A backend failure keeps the row, shows the error and allows retrying.
  await app.press(`id:settings-plugin-uninstall-${INCOMPATIBLE}`);
  await app.waitUntil(
    () => app.shows(`id:settings-plugin-uninstall-prompt-${INCOMPATIBLE}`),
    { timeout: 5000 },
  );
  await app.press(`id:settings-plugin-uninstall-confirm-${INCOMPATIBLE}`);
  await app.waitUntil(
    () => app.shows(`id:settings-plugin-remove-error-${INCOMPATIBLE}`),
    { timeout: 5000 },
  );
  expect(
    app.texts(`id:settings-plugin-remove-error-${INCOMPATIBLE}`).join(""),
  ).toBe("The package could not be uninstalled.");
  expect(app.shows(`id:settings-plugin-owner-${INCOMPATIBLE}`)).toBe(true);
  expect(entryState(app, INCOMPATIBLE)).toBeDefined();
  await app.press(`id:settings-plugin-uninstall-cancel-${INCOMPATIBLE}`);
  await app.waitUntil(
    () => !app.shows(`id:settings-plugin-uninstall-prompt-${INCOMPATIBLE}`),
    { timeout: 5000 },
  );
  expect(
    app.shows(`id:settings-plugin-remove-error-${INCOMPATIBLE}`),
  ).toBe(false);
});

test("extension themes appear in the appearance picker with localized core themes", async () => {
  const app = await open("./SettingsExtensionFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  await app.press("id:settings-nav-appearance");
  await app.waitUntil(() => app.shows("id:settings-group-appearance"), {
    timeout: 5000,
  });
  // Core themes remain registered through the public API in their order.
  expect(app.shows("id:settings-theme-row-phosphor")).toBe(true);
  expect(app.shows("id:settings-theme-row-amber")).toBe(true);
  expect(app.shows("id:settings-theme-row-ice")).toBe(true);
  // The NSH extension's theme contribution renders in the picker.
  await app.waitUntil(() => app.shows("id:settings-theme-row-nsh-neon"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-theme-row-nsh-neon").join("")).toContain("Neon");
  expect(app.texts("id:settings-theme-row-nsh-neon").join("")).toContain(
    "Extension theme",
  );
});
