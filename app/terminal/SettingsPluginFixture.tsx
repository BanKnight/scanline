import { computed, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig, type ConfigPatch } from "../settings/config";
import { Button } from "../ui/Button";
import { applyConfigPatch, applyPluginSetting } from "./settingsFixture";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for plugin-contributed settings: a demo owner
// declares toggle, select, text and secret settings rendered by the settings page and
// stored in the kernel's per-owner namespace, mirrored into an in-memory
// scanline.toml stand-in through pluginSettingSave.
const saved = signal("");
const saveFails = signal(false);
const config = signal<AppConfig>({ ...DEFAULT_CONFIG, pluginSettings: {} });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  configSave: async (patch: ConfigPatch) => {
    saved.set(JSON.stringify(patch));
    config.set(applyConfigPatch(config(), patch));
    return { ok: true };
  },
  pluginSettingSave: async (owner, key, value) => {
    if (saveFails()) return { ok: false, error: "disk full" };
    saved.set(JSON.stringify({ owner, key, value }));
    config.set(applyPluginSetting(config(), owner, key, value));
    return { ok: true };
  },
});

workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
const disposeToggle = workspace.plugins.api.settings.register("demo", {
  key: "autoSync",
  label: { en: "Auto sync", "zh-CN": "自动同步" },
  description: {
    en: "Sync snippets after each save.",
    "zh-CN": "每次保存后同步片段。",
  },
  kind: "toggle",
  order: 1,
});
workspace.plugins.api.settings.register("demo", {
  key: "syncMode",
  label: { en: "Sync mode", "zh-CN": "同步模式" },
  description: {
    en: "How conflicts resolve.",
    "zh-CN": "冲突解决方式。",
  },
  kind: "select",
  order: 2,
  options: [
    { label: { en: "Fast", "zh-CN": "快速" }, value: "fast" },
    { label: { en: "Strict", "zh-CN": "严格" }, value: "strict" },
  ],
});
workspace.plugins.api.settings.register("demo", {
  key: "mirror",
  label: { en: "Mirror path", "zh-CN": "镜像路径" },
  description: {
    en: "Remote mirror directory.",
    "zh-CN": "远程镜像目录。",
  },
  kind: "text",
  defaultValue: "/srv/mirror",
  placeholder: { en: "Path", "zh-CN": "路径" },
  order: 3,
});
workspace.plugins.api.settings.register("demo", {
  key: "token",
  label: { en: "Access token", "zh-CN": "访问令牌" },
  description: {
    en: "Optional API token.",
    "zh-CN": "可选的 API 令牌。",
  },
  kind: "secret",
  placeholder: { en: "Enter a new token", "zh-CN": "输入新令牌" },
  order: 4,
});

function SettingsPluginFixture() {
  const pluginState = computed(() => {
    workspace.pluginRevision();
    const kernel = workspace.plugins.kernel;
    return JSON.stringify({
      autoSync: kernel.getSetting("demo", "autoSync") ?? null,
      syncMode: kernel.getSetting("demo", "syncMode") ?? null,
      mirror: kernel.getSetting("demo", "mirror") ?? null,
      hasToken: kernel.getSetting("demo", "token") !== undefined,
    });
  });
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <View class="flex-row items-center gap-2">
          <Text testID="fixture-saved" class="h-4 text-(length:--text-micro)">
            {saved()}
          </Text>
          <Text
            testID="fixture-plugin-state"
            class="h-4 text-(length:--text-micro)"
          >
            {pluginState()}
          </Text>
          <Button
            label="dispose toggle"
            size="sm"
            testID="fixture-dispose-toggle"
            onPress={() => disposeToggle()}
          />
          <Button
            label="set mirror"
            size="sm"
            testID="fixture-set-mirror"
            onPress={() =>
              workspace.plugins.kernel.setSetting("demo", "mirror", "/mnt/remote")
            }
          />
          <Button
            label="set mirror alt"
            size="sm"
            testID="fixture-set-mirror-alt"
            onPress={() =>
              workspace.plugins.kernel.setSetting("demo", "mirror", "/opt/mirror")
            }
          />
          <Button
            label="fill settings"
            size="sm"
            testID="fixture-fill-settings"
            onPress={() => {
              for (let i = 0; i < 32; i += 1) {
                workspace.plugins.kernel.setSetting("demo", `fill${i}`, "v");
              }
            }}
          />
          <Button
            label="fail saves"
            size="sm"
            testID="fixture-fail-saves"
            onPress={() => saveFails.update((value) => !value)}
          />
        </View>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <SettingsPluginFixture />);
