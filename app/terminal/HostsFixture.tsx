import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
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
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
});

function HostsFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <Text testID="fixture-vault" class="h-4 text-(length:--text-micro)">
          {JSON.stringify({
            ready: workspace.vault.ready(),
            loadError: workspace.vault.loadError(),
            persisted: files.has("vault.json"),
            hosts: workspace.vault.data().hosts.map((host) => ({
              id: host.id,
              name: host.name,
              group: host.group,
              protocol: host.protocol,
              address: host.address,
              port: host.port,
              username: host.username,
              auth: host.auth,
              keyId: host.keyId,
              services: host.services,
            })),
            keys: workspace.vault.data().keys.map((key) => ({
              id: key.id,
              name: key.name,
              algorithm: key.algorithm,
              publicKey: key.publicKey,
              fingerprint: key.fingerprint,
              passphraseProtected: key.passphraseProtected,
              encryptedPrivateKey: key.encryptedPrivateKey,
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

mount(() => <HostsFixture />);
