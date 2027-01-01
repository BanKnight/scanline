import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalScreen } from "../terminal/TerminalScreen";
import { TerminalWorkspace } from "../terminal/workspace";

// Visual capture harness for plugin-contributed settings: a demo owner
// declares toggle, select, text and secret settings rendered in the settings page.
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  // Visual capture must not write scanline.toml.
  pluginSettingSave: null,
});

workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
// One disabled host module so the capture shows the management row actions.
workspace.extensionManager.register({
  id: "demo.host",
  version: "2.0.0",
  activate() {},
});
workspace.plugins.api.settings.register("demo", {
  key: "autoSync",
  label: "Auto sync",
  description: "Sync snippets after each save.",
  kind: "toggle",
  order: 1,
});
workspace.plugins.api.settings.register("demo", {
  key: "syncMode",
  label: "Sync mode",
  description: "How conflicts resolve.",
  kind: "select",
  order: 2,
  options: [
    { label: "Fast", value: "fast" },
    { label: "Strict", value: "strict" },
  ],
});
workspace.plugins.api.settings.register("demo", {
  key: "mirror",
  label: "Mirror path",
  description: "Remote mirror directory.",
  kind: "text",
  defaultValue: "/srv/mirror",
  placeholder: "Path",
  order: 3,
});
workspace.plugins.api.settings.register("demo", {
  key: "token",
  label: "Access token",
  description: "Optional API token.",
  kind: "secret",
  placeholder: "Enter a token",
  order: 4,
});
workspace.plugins.api.settings.set("demo", "autoSync", "true");
workspace.plugins.api.settings.set("demo", "syncMode", "strict");

function PluginSettingsApp() {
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

mount(() => <PluginSettingsApp />);
