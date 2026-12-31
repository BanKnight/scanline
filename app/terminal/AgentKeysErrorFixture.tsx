import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { AgentKeySource } from "../vault/agentKeys";
import type { VaultPersistence } from "../vault/store";
import { TerminalScreen } from "./TerminalScreen";
import { TerminalWorkspace } from "./workspace";

const files = new Map<string, string>();
const memory: VaultPersistence = {
  read: async (name) => files.get(name) ?? null,
  write: async (name, content) => {
    files.set(name, content);
    return null;
  },
};
let scans = 0;
const agentKeySource: AgentKeySource = {
  scan: async () => {
    scans += 1;
    return scans === 1
      ? { ok: false, keys: [], error: "ssh agent: unavailable: SSH_AUTH_SOCK" }
      : { ok: true, keys: [], error: "" };
  },
};
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
  agentKeySource,
  hostConnector: null,
});

function AgentKeysErrorFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <Text
          testID="fixture-vault"
          class="h-4 text-(length:--text-micro)"
        >
          {JSON.stringify({
            ready: workspace.vault.ready(),
            agentKeys: workspace.vault.data().agentKeys.map((key) => ({
              id: key.id,
              label: key.label,
              fingerprint: key.fingerprint,
            })),
          })}
        </Text>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <AgentKeysErrorFixture />);
