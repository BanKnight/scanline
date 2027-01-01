import { computed, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";
import type { ExtensionApi } from "../kernel/hostApi";
import type { NshExtensionInfo } from "../kernel/nshExtensions";

// Test/preview harness for the plugin management surface: host modules from
// the ExtensionManager catalog plus NSH packages from a stubbed loader.
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });

let listed: NshExtensionInfo[] = [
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
];
let installedApi: ExtensionApi | null = null;
const savedProfile = signal<string[]>([]);

const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  pluginSettingSave: null,
  profileSave: async (profile) => {
    savedProfile.set([...profile.disabled]);
    // Deterministic failure trigger for the profile-warning UI test.
    if (profile.disabled.includes("com.example.trustedmod")) {
      return { ok: false, error: "disk full" };
    }
    return { ok: true };
  },
  nshExtensions: {
    list: () => listed,
    activate: async (raw) => {
      const api = raw as ExtensionApi;
      installedApi = api;
      api.commands.register("com.example.nshmod", {
        id: "nsh.hello",
        title: "Nsh hello",
        run() {},
      });
      api.themes.register("com.example.nshmod", {
        id: "nsh-neon",
        label: "Neon",
        hint: "Extension theme",
        accent: "primary",
        cursorSlot: 5,
        palette: {
          background: "#101010",
          ansi: [
            "#101010", "#E06C75", "#5FD3A8", "#D9E8A0", "#5B8DEF", "#A78BFA",
            "#6FE3F5", "#C4D4DE", "#5C6E7A", "#F08A92", "#7FE8BF", "#EAF2B8",
            "#84B4FF", "#C4A8FF", "#9AF0FA", "#EAF6FA",
          ],
        },
      });
      return [
        { id: "com.example.nshmod", ok: true },
        { id: "com.example.incompatible", ok: false, error: "incompatible api" },
        { id: "com.example.nshfail", ok: false, error: "boom" },
      ];
    },
    install: async (source) => {
      if (typeof source === "string") {
        throw new Error("staged ids are not supported in the fixture");
      }
      const bytes =
        source instanceof Uint8Array ? source : new Uint8Array(source);
      const parts = new TextDecoder().decode(bytes).split(":");
      if (parts[0] !== "install" || parts.length !== 3) {
        throw new Error("invalid package: bad signature");
      }
      const id = parts[1] ?? "";
      const version = parts[2] ?? "";
      if (!id.startsWith("com.example.")) {
        throw new Error("invalid package id");
      }
      if (id === "com.example.installfail") {
        return { id, ok: false, error: new Error("activation failed") };
      }
      if (listed.some((entry) => entry.id === id)) {
        listed = listed.map((entry) =>
          entry.id === id
            ? { ...entry, version, build: entry.build + 1, state: "running" }
            : entry,
        );
      } else {
        listed = [
          ...listed,
          { id, version, build: 1, api: "1.0", state: "running" },
        ];
        installedApi?.commands.register(id, {
          id: `${id}.hello`,
          title: "Installed hello",
          run() {},
        });
      }
      return { id, ok: true };
    },
    uninstall: async (id) => {
      if (id === "com.example.incompatible") {
        throw new Error("file is busy");
      }
      listed = listed.filter((entry) => entry.id !== id);
    },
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
      profile: savedProfile(),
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
