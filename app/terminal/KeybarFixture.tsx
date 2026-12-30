import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { Button } from "../ui/Button";
import { TerminalScreen } from "./TerminalScreen";

// Test/preview harness for key bar settings delivered through the config prop.
const config = signal<AppConfig>(DEFAULT_CONFIG);

function KeybarFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 390, height: 844 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <View class="flex-row gap-1 p-1">
          <Button
            label="ordered"
            size="sm"
            testID="fixture-keybar-ordered"
            onPress={() =>
              config.set({
                ...DEFAULT_CONFIG,
                keybar: { visible: true, keys: ["ctrl", "tab", "pipe"] },
              })
            }
          />
          <Button
            label="hidden"
            size="sm"
            testID="fixture-keybar-hidden"
            onPress={() =>
              config.set({
                ...DEFAULT_CONFIG,
                keybar: {
                  visible: false,
                  keys: [...DEFAULT_CONFIG.keybar.keys],
                },
              })
            }
          />
          <Button
            label="default"
            size="sm"
            testID="fixture-keybar-default"
            onPress={() => config.set({ ...DEFAULT_CONFIG })}
          />
        </View>
        <TerminalScreen config={config} />
      </View>
    </Window>
  );
}

mount(() => <KeybarFixture />);
