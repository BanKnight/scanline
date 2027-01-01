import { mount, signal, Text, token, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig, type CrtTheme } from "../settings/config";
import { Button } from "../ui/Button";
import { applyCrtTheme } from "./crt";
import { TerminalScreen } from "./TerminalScreen";

const config = signal<AppConfig>({ ...DEFAULT_CONFIG });

function selectTheme(theme: CrtTheme) {
  // Settings previews apply the palette before the config signal updates;
  // production applies registered themes from the mounted terminal screen.
  applyCrtTheme(theme);
  config.update((current) => ({ ...current, theme }));
}

function SettingsFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1">
        <TerminalScreen config={config} />
        <View class="absolute right-2 top-2 flex-row items-center gap-1">
          <Text testID="shadow-token">{`shadow:${token("shadow-color")}`}</Text>
          <Button
            label="theme-amber"
            testID="theme-amber"
            size="sm"
            onPress={() => selectTheme("amber")}
          />
          <Button
            label="theme-ice"
            testID="theme-ice"
            size="sm"
            onPress={() => selectTheme("ice")}
          />
          <Button
            label="theme-phosphor"
            testID="theme-phosphor"
            size="sm"
            onPress={() => selectTheme("phosphor")}
          />
          <Button
            label="scanlines-toggle"
            testID="scanlines-toggle"
            size="sm"
            onPress={() =>
              config.update((current) => ({
                ...current,
                scanlines: !current.scanlines,
              }))
            }
          />
          <Button
            label="font-large"
            testID="font-large"
            size="sm"
            onPress={() =>
              config.update((current) => ({
                ...current,
                fontSize: 24,
                lineHeight: 34,
              }))
            }
          />
        </View>
      </View>
    </Window>
  );
}

mount(() => <SettingsFixture />);
