import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { generateSshKey } from "../vault/sshKey";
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
const testKeyPromise = generateSshKey("ed25519");
const sshSource: SshSource = {
  scan: async () => ({
    supported: true,
    available: true,
    config: [
      "Host web-import",
      "  HostName 203.0.113.50",
      "  User deploy",
      "  Port 2222",
      "  IdentityFile ~/.ssh/id_import",
      "Host existing-conflict",
      "  HostName 198.51.100.7",
      "  User root",
      "Host last",
      "  HostName last.example.org",
      "Host *",
      "  ServerAliveInterval 30",
    ].join("\n"),
    knownHosts:
      "[203.0.113.50]:2222 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl",
    keys: ["id_import", "id_locked"],
  }),
  readKey: async (name) => {
    if (name === "id_import") return (await testKeyPromise).privateKey;
    if (name === "id_locked") {
      return "-----BEGIN OPENSSH PRIVATE KEY-----\nnot base64!!\n-----END OPENSSH PRIVATE KEY-----\n";
    }
    return null;
  },
  scanOther: async () => ({
    supported: true,
    sources: [
      {
        id: "putty",
        supported: true,
        available: true,
        config:
          "[putty-web]\nHostName=203.0.113.60\nPortNumber=2222\nUserName=deploy\nProtocol=ssh\n[putty-rdp]\nHostName=203.0.113.61\nProtocol=rdp\n",
        error: null,
      },
      {
        id: "mobaxterm",
        supported: true,
        available: true,
        config:
          "[Bookmarks]\nmoba-db = #109#0%198.51.100.70%22%ops%-1%tech%0%\n",
        error: null,
      },
      {
        id: "securecrt",
        supported: true,
        available: true,
        config:
          "[crt-bastion]\nHostname=192.0.2.71\nPort=2200\nUsername=admin\nProtocol=SSH2\n[crt-telnet]\nHostname=192.0.2.72\nProtocol=TELNET\n",
        error: null,
      },
    ],
  }),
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
              identityId: host.identityId,
              services: host.services,
            })),
            identities: workspace.vault.data().identities.map((identity) => ({
              id: identity.id,
              name: identity.name,
              auth: identity.auth,
              keyId: identity.keyId,
              username: identity.username,
              port: identity.port,
            })),
            keys: workspace.vault.data().keys.map((key) => ({
              id: key.id,
              name: key.name,
              algorithm: key.algorithm,
              publicKey: key.publicKey,
              fingerprint: key.fingerprint,
              passphraseProtected: key.passphraseProtected,
              encryptedPrivateKey: key.encryptedPrivateKey,
              source: key.source,
            })),
            agentKeys: workspace.vault.data().agentKeys.map((key) => ({
              id: key.id,
              label: key.label,
              fingerprint: key.fingerprint,
            })),
            knownHosts: workspace.vault.data().knownHosts.map((entry) => ({
              address: entry.address,
              port: entry.port,
              algorithm: entry.algorithm,
              fingerprint: entry.fingerprint,
              previousFingerprint: entry.previousFingerprint,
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
