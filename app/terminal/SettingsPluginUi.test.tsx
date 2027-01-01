import { expect, test } from "nsh/test";

import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const ANDROID = {
  platform: "android" as const,
  locale: "en-US",
  localeSettings: { languages: ["en-US"] },
};

const state = (app: Awaited<ReturnType<typeof open>>) =>
  JSON.parse(app.texts("id:fixture-plugin-state").join("")) as {
    autoSync: string | null;
    syncMode: string | null;
    mirror: string | null;
    hasToken: boolean;
  };

async function openPluginSettings(
  entry: string,
  options: Record<string, unknown>,
) {
  const app = await open(entry, options);
  await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  await app.press("id:settings-nav-plugin");
  await app.waitUntil(() => app.shows("id:settings-group-plugin"), {
    timeout: 5000,
  });
  return app;
}

test("plugin settings render contributed controls and write the kernel namespace", async () => {
  const app = await openPluginSettings("./SettingsPluginFixture.tsx", DESKTOP);

  expect(
    app.texts("id:settings-plugin-owner-demo-value").join(""),
  ).toContain("4 settings");
  expect(app.shows("id:settings-group-plugin-settings")).toBe(true);
  const toggleRow = "settings-plugin-setting-demo-autoSync";
  const selectRow = "settings-plugin-setting-demo-syncMode";
  const textRow = "settings-plugin-setting-demo-mirror";
  expect(app.texts(`id:${toggleRow}-hint`).join("")).toBe(
    "demo · Sync snippets after each save.",
  );
  expect(app.accessibility(`id:${toggleRow}-switch`)?.checked).toBe("false");
  expect(app.texts(`id:${selectRow}-value`).join("")).toBe("Fast");
  expect(app.value(`id:${textRow}-input`)).toBe("/srv/mirror");
  expect(app.accessibility(`id:${textRow}-apply`)?.disabled).toBe(true);

  await app.press(`id:${toggleRow}-switch`);
  await app.waitUntil(() => state(app).autoSync === "true", { timeout: 5000 });
  expect(app.accessibility(`id:${toggleRow}-switch`)?.checked).toBe("true");

  await app.press(`id:${selectRow}-select`);
  await app.press("label:Strict");
  await app.waitUntil(() => state(app).syncMode === "strict", {
    timeout: 5000,
  });
  expect(app.texts(`id:${selectRow}-value`).join("")).toBe("Strict");

  await app.clear(`id:${textRow}-input`);
  await app.type(`id:${textRow}-input`, "/tmp/mirror");
  expect(app.accessibility(`id:${textRow}-apply`)?.disabled).toBe(false);
  await app.press(`id:${textRow}-apply`);
  await app.waitUntil(() => state(app).mirror === "/tmp/mirror", {
    timeout: 5000,
  });
  expect(app.value(`id:${textRow}-input`)).toBe("/tmp/mirror");
  expect(app.accessibility(`id:${textRow}-apply`)?.disabled).toBe(true);

  // External writes show up without a manual refresh and discard a stale
  // dirty draft instead of displaying it.
  await app.press("id:fixture-set-mirror");
  await app.waitUntil(() => state(app).mirror === "/mnt/remote", {
    timeout: 5000,
  });
  expect(app.value(`id:${textRow}-input`)).toBe("/mnt/remote");
  await app.clear(`id:${textRow}-input`);
  await app.type(`id:${textRow}-input`, "/stale/draft");
  await app.press("id:fixture-set-mirror-alt");
  await app.waitUntil(() => state(app).mirror === "/opt/mirror", {
    timeout: 5000,
  });
  expect(app.value(`id:${textRow}-input`)).toBe("/opt/mirror");
  expect(app.accessibility(`id:${textRow}-apply`)?.disabled).toBe(true);
  // Returning the stored value to the draft's old base does not revive the
  // stale draft after an external write.
  await app.press("id:fixture-set-mirror");
  await app.waitUntil(() => state(app).mirror === "/mnt/remote", {
    timeout: 5000,
  });
  expect(app.value(`id:${textRow}-input`)).toBe("/mnt/remote");
  expect(app.accessibility(`id:${textRow}-apply`)?.disabled).toBe(true);

  // Disposing the contribution removes its row through the kernel revision.
  await app.press("id:fixture-dispose-toggle");
  await app.waitUntil(
    () => app.shows(`id:${toggleRow}`) === false,
    { timeout: 5000 },
  );
  expect(app.shows("id:settings-group-plugin-settings")).toBe(true);
  expect(
    app.texts("id:settings-plugin-owner-demo-value").join(""),
  ).toContain("3 settings");
});

test("secret settings stay masked, in memory only, and are never persisted", async () => {
  const app = await openPluginSettings("./SettingsPluginFixture.tsx", DESKTOP);
  const row = "settings-plugin-setting-demo-token";
  expect(app.texts(`id:${row}-hint`).join("")).toBe(
    "demo · Optional API token. · Memory only, not saved to scanline.toml",
  );
  expect(app.value(`id:${row}-input`)).toBe("");
  expect(app.accessibility(`id:${row}-apply`)?.disabled).toBe(true);

  await app.type(`id:${row}-input`, "s3cret-token");
  await app.press(`id:${row}-apply`);
  await app.waitUntil(() => state(app).hasToken === true, { timeout: 5000 });
  expect(app.value(`id:${row}-input`)).toBe("");
  expect(app.accessibility(`id:${row}-apply`)?.disabled).toBe(true);
  // No scanline.toml save is requested for a secret value.
  expect(app.texts("id:fixture-saved").join("")).toBe("");
});

test("plugin setting write failures surface a localized error and keep the old value", async () => {
  const app = await openPluginSettings("./SettingsPluginFixture.tsx", DESKTOP);
  await app.press("id:fixture-fill-settings");
  await app.waitUntil(() => state(app).autoSync === null, { timeout: 5000 });
  await app.press("id:settings-plugin-setting-demo-autoSync-switch");
  await app.waitUntil(
    () =>
      app
        .texts("id:settings-plugin-setting-demo-autoSync-hint")
        .join("")
        .includes("limit reached"),
    { timeout: 5000 },
  );
  expect(state(app).autoSync).toBe(null);
  expect(
    app.accessibility("id:settings-plugin-setting-demo-autoSync-switch")?.checked,
  ).toBe("false");
});

test("mobile settings pushes the plugin group with working contributed controls", async () => {
  const app = await open("./SettingsPluginFixture.tsx", ANDROID);
  await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  await app.press("id:settings-mobile-row-plugin");
  await app.waitUntil(() => app.shows("id:settings-group-plugin"), {
    timeout: 5000,
  });
  expect(app.shows("id:settings-group-plugin-settings")).toBe(true);

  await app.press("id:settings-plugin-setting-demo-autoSync-switch");
  await app.waitUntil(() => state(app).autoSync === "true", { timeout: 5000 });
  await app.press("id:settings-plugin-setting-demo-syncMode-select");
  await app.press("label:Strict");
  await app.waitUntil(() => state(app).syncMode === "strict", {
    timeout: 5000,
  });
});

test("contributed setting text follows the active locale", async () => {
  const app = await openPluginSettings("./SettingsPluginFixture.tsx", {
    width: 1240,
    height: 710,
    platform: "linux",
    locale: "zh-CN",
    localeSettings: { languages: ["zh-CN"] },
  });
  const toggleRow = "settings-plugin-setting-demo-autoSync";
  const selectRow = "settings-plugin-setting-demo-syncMode";
  const textRow = "settings-plugin-setting-demo-mirror";
  expect(app.accessibility(`id:${toggleRow}-switch`)?.label).toBe("自动同步");
  expect(app.texts(`id:${toggleRow}-hint`).join("")).toBe(
    "demo · 每次保存后同步片段。",
  );
  expect(app.accessibility(`id:${textRow}-input`)?.label).toBe("镜像路径");
  expect(app.accessibility(`id:${textRow}-apply`)?.label).toBe("应用 镜像路径");
  expect(
    app.accessibility("id:settings-plugin-setting-demo-token-input")?.label,
  ).toBe("访问令牌");
  await app.press(`id:${selectRow}-select`);
  expect(app.shows("label:严格")).toBe(true);
  await app.press("label:严格");
  await app.waitUntil(() => state(app).syncMode === "strict", {
    timeout: 5000,
  });
  expect(app.texts(`id:${selectRow}-value`).join("")).toBe("严格");
});

test("storage failures show a warning that a later successful save clears", async () => {
  const app = await openPluginSettings("./SettingsPluginFixture.tsx", DESKTOP);
  const toggleRow = "settings-plugin-setting-demo-autoSync";
  const selectRow = "settings-plugin-setting-demo-syncMode";
  expect(app.shows("id:settings-plugin-storage-warning")).toBe(false);

  await app.press("id:fixture-fail-saves");
  await app.press(`id:${toggleRow}-switch`);
  await app.waitUntil(
    () => app.shows("id:settings-plugin-storage-warning"),
    { timeout: 5000 },
  );
  expect(
    app.texts("id:settings-plugin-storage-warning").join(""),
  ).toContain("Plugin settings could not be saved");
  // The write failed but the value stays live in the kernel namespace.
  expect(state(app).autoSync).toBe("true");

  await app.press("id:fixture-fail-saves");
  await app.press(`id:${selectRow}-select`);
  await app.press("label:Strict");
  await app.waitUntil(
    () => app.shows("id:settings-plugin-storage-warning") === false,
    { timeout: 5000 },
  );
  expect(state(app).syncMode).toBe("strict");
});
