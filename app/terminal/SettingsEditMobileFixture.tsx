import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig, type ConfigPatch } from "../settings/config";
import { applyConfigPatch } from "./settingsFixture";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for the mobile settings page: captures saved patches
// and applies them to the injected live config like the real writer.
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

function SettingsEditMobileFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 390, height: 844 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <Text testID="fixture-saved" class="h-4 text-(length:--text-micro)">
          {saved()}
        </Text>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <SettingsEditMobileFixture />);
