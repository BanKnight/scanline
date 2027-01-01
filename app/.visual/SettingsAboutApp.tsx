import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalScreen } from "../terminal/TerminalScreen";
import { TerminalWorkspace } from "../terminal/workspace";

// Visual capture harness for the About → Diagnostics group: one disabled host
// module so the exported composition report carries a real user-layer override.
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
});
workspace.extensionManager.register({
  id: "demo.host",
  version: "2.0.0",
  activate() {},
});

function SettingsAboutApp() {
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

mount(() => <SettingsAboutApp />);
