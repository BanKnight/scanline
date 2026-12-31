import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { AgentKeySource } from "../vault/agentKeys";
import type { SshSource } from "../vault/sshImport";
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
const sshSource: SshSource = {
  scan: async () => ({
    supported: true,
    available: true,
    config: "Host mobile-import\n  HostName 192.0.2.40\n  User deploy\n",
    knownHosts: null,
    keys: [],
  }),
  readKey: async () => null,
};
const agentKeySource: AgentKeySource = {
  scan: async () => ({
    ok: true,
    keys: [
      {
        label: "deploy@laptop",
        algorithm: "ssh-ed25519",
        fingerprint:
          "SHA256:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo=",
      },
      {
        label: "ops@yubikey",
        algorithm: "ssh-rsa",
        fingerprint:
          "SHA256:YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXowMTIzNDU=",
      },
    ],
    error: "",
  }),
};
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
  sshSource,
  agentKeySource,
  hostConnector: null,
});

function HostsMobileFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 390, height: 844 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <Text testID="fixture-vault" class="h-4 text-(length:--text-micro)">
          {JSON.stringify({
            ready: workspace.vault.ready(),
            hosts: workspace.vault.data().hosts.map((host) => ({
              id: host.id,
              name: host.name,
            })),
            keys: workspace.vault.data().keys.map((key) => ({
              id: key.id,
              name: key.name,
            })),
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

mount(() => <HostsMobileFixture />);
