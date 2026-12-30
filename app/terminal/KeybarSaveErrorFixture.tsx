import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for the key set editor save-error state: the writer
// reports the sanitized "config path unavailable" error a host without a
// writable data directory produces.
const config = signal<AppConfig>(DEFAULT_CONFIG);
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  keybarSave: async () => ({ ok: false, error: "config path unavailable" }),
});

function KeybarSaveErrorFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 390, height: 844 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 min-h-0">
        <TerminalScreen workspace={workspace} config={config} />
      </View>
    </Window>
  );
}

mount(() => <KeybarSaveErrorFixture />);
