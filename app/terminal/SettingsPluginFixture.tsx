import { computed, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig, type ConfigPatch } from "../settings/config";
import { Button } from "../ui/Button";
import { applyConfigPatch } from "./settingsFixture";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for plugin-contributed settings: a demo owner
// declares toggle, select and text settings rendered by the settings page and
// stored in the kernel's per-owner namespace.
const saved = signal("");
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  configSave: async (patch: ConfigPatch) => {
    saved.set(JSON.stringify(patch));
    config.set(applyConfigPatch(config(), patch));
    return { ok: true };
  },
});

workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
const disposeToggle = workspace.plugins.api.settings.register("demo", {
  key: "autoSync",
  label: "Auto sync",
  description: "Sync snippets after each save.",
  kind: "toggle",
  order: 1,
});
workspace.plugins.api.settings.register("demo", {
  key: "syncMode",
  label: "Sync mode",
  description: "How conflicts resolve.",
  kind: "select",
  order: 2,
  options: [
    { label: "Fast", value: "fast" },
    { label: "Strict", value: "strict" },
  ],
});
workspace.plugins.api.settings.register("demo", {
  key: "mirror",
  label: "Mirror path",
  description: "Remote mirror directory.",
  kind: "text",
  defaultValue: "/srv/mirror",
  placeholder: "Path",
  order: 3,
});

function SettingsPluginFixture() {
  const pluginState = computed(() => {
    workspace.pluginRevision();
    const kernel = workspace.plugins.kernel;
    return JSON.stringify({
      autoSync: kernel.getSetting("demo", "autoSync") ?? null,
      syncMode: kernel.getSetting("demo", "syncMode") ?? null,
      mirror: kernel.getSetting("demo", "mirror") ?? null,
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
        </View>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <SettingsPluginFixture />);
