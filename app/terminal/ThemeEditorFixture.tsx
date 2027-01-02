import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig, type ConfigPatch } from "../settings/config";
import { applyConfigPatch } from "./settingsFixture";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for theme import and the theme editor: an in-memory
// theme store lets tests assert what would be persisted and reloaded.
let stored: string | null = null;
const saved = signal("");
const store = signal("");
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  themePersistence: {
    read: () => stored,
    write: (content: string) => {
      stored = content;
      store.set(content);
    },
  },
  configSave: async (patch: ConfigPatch) => {
    saved.set(JSON.stringify(patch));
    config.set(applyConfigPatch(config(), patch));
    return { ok: true };
  },
});

function ThemeEditorFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <Text testID="fixture-saved" class="h-4 text-(length:--text-micro)">
          {saved()}
        </Text>
        <Text testID="fixture-theme-store" class="h-4 text-(length:--text-micro)">
          {store()}
        </Text>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <ThemeEditorFixture />);
