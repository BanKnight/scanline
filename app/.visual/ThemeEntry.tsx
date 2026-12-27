import { mount, signal } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig, type CrtTheme } from "../settings/config";
import { applyCrtTheme } from "../terminal/crt";
import { TerminalScreen } from "../terminal/TerminalScreen";

/** Mounts the shell with a fixed CRT theme for docs/screenshots captures. */
export function mountTheme(theme: CrtTheme) {
  applyCrtTheme(theme);
  const config = signal<AppConfig>({ ...DEFAULT_CONFIG, theme });
  mount(() => (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 36 }}
    >
      <TerminalScreen config={config} />
    </Window>
  ));
}
