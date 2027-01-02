import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness where writing the config fails: saving a custom theme
// persists the theme but applying it must surface a warning on Appearance.
let stored: string | null = null;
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
  configSave: async () => ({ ok: false, error: "disk full" }),
});

function ThemeApplyErrorFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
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

mount(() => <ThemeApplyErrorFixture />);
