import { computed, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";
import type { ExtensionApi } from "../kernel/hostApi";

// Test/preview harness for the plugin management surface: host modules from
// the ExtensionManager catalog plus NSH packages from a stubbed loader.
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });

const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  pluginSettingSave: null,
  nshExtensions: {
    list: () => [
      {
        id: "com.example.nshmod",
        version: "1.2.0",
        build: 3,
        api: "1.0",
        state: "running",
      },
      {
        id: "com.example.incompatible",
        version: "0.9.0",
        build: 1,
        api: "0.9",
        state: "incompatible",
      },
      {
        id: "com.example.nshfail",
        version: "1.0.0",
        build: 1,
        api: "1.0",
        state: "running",
      },
    ],
    activate: async (raw) => {
      const api = raw as ExtensionApi;
      api.commands.register("com.example.nshmod", {
        id: "nsh.hello",
        title: "Nsh hello",
        run() {},
      });
      return [
        { id: "com.example.nshmod", ok: true },
        { id: "com.example.incompatible", ok: false, error: "incompatible api" },
        { id: "com.example.nshfail", ok: false, error: "boom" },
      ];
    },
    uninstall: async () => {},
  },
});

workspace.extensionManager.register({
  id: "com.example.hostmod",
  version: "2.0.0",
  activate(api) {
    api.commands.register("com.example.hostmod", {
      id: "host.hello",
      title: "Host hello",
      run() {},
    });
  },
});
workspace.extensionManager.register({
  id: "com.example.trustedmod",
  version: "1.0.0",
  trusted: true,
  activate() {},
});
workspace.extensionManager.register({
  id: "com.example.failmod",
  version: "0.5.0",
  activate() {
    throw new Error("boom");
  },
});
void workspace.startNshExtensions();

function SettingsExtensionFixture() {
  const extensionState = computed(() => {
    const revision = workspace.pluginRevision();
    const control = workspace.extensionControl;
    return JSON.stringify({
      revision,
      safeMode: control.safeMode,
      list: control
        .list()
        .map((entry) => [entry.id, entry.source, entry.state]),
    });
  });
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <Text
          testID="fixture-extension-state"
          class="h-4 text-(length:--text-micro)"
        >
          {extensionState()}
        </Text>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <SettingsExtensionFixture />);
