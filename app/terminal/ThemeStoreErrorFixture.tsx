import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for a failing custom-theme store: reading rejects and
// writes throw, so the settings page must surface the persistence warning.
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  themePersistence: {
    read: () => Promise.reject(new Error("denied")),
    write: () => {
      throw new Error("disk full");
    },
  },
});

function ThemeStoreErrorFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 min-h-0">
        <TerminalScreen workspace={workspace} config={config} />
      </View>
    </Window>
  );
}

mount(() => <ThemeStoreErrorFixture />);
