import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for §7.6 gestures: exposes the live font zoom step so
// a headless pinch can be asserted without relying on terminal cell metrics.
const config = signal<AppConfig>(DEFAULT_CONFIG);
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
});

function GestureFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 390, height: 844 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="relative flex-1">
        <TerminalScreen workspace={workspace} config={config} />
        <View
          class="absolute right-2 top-2"
          style={{ zIndex: 99, pointerEvents: "none" }}
        >
          <Text
            class="text-(length:--text-micro) text-ink-1"
            testID="fixture-font-step"
          >
            {String(workspace.terminalFontStep())}
          </Text>
        </View>
      </View>
    </Window>
  );
}

mount(() => <GestureFixture />);
