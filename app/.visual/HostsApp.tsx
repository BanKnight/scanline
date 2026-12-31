import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { VaultPersistence } from "../vault/store";
import { TerminalScreen } from "../terminal/TerminalScreen";
import { TerminalWorkspace } from "../terminal/workspace";

const now = Date.now();
const day = 24 * 60 * 60 * 1000;

const seededVault = JSON.stringify(
  {
    version: 1,
    hosts: [
      {
        id: "h-web",
        name: "web-prod-01",
        group: "Production",
        protocol: "ssh",
        address: "203.0.113.10",
        port: 22,
        username: "deploy",
        auth: "key",
        keyId: "k-deploy",
        identityId: "",
        services: ["terminal", "sftp"],
        lastConnectedAt: now - 2 * 60 * 60 * 1000,
        createdAt: now - 30 * day,
        updatedAt: now - 30 * day,
      },
      {
        id: "h-db",
        name: "db-primary",
        group: "Production",
        protocol: "ssh",
        address: "10.44.0.7",
        port: 22,
        username: "ops",
        auth: "key",
        keyId: "k-deploy",
        identityId: "",
        services: ["terminal"],
        lastConnectedAt: now - day,
        createdAt: now - 20 * day,
        updatedAt: now - 20 * day,
      },
      {
        id: "h-bastion",
        name: "bastion",
        group: "Staging",
        protocol: "ssh",
        address: "198.51.100.24",
        port: 2222,
        username: "admin",
        auth: "password",
        keyId: "",
        identityId: "",
        services: ["terminal", "tunnel"],
        lastConnectedAt: now - 5 * day,
        createdAt: now - 10 * day,
        updatedAt: now - 10 * day,
      },
      {
        id: "h-nas",
        name: "nas-office",
        group: "Home",
        protocol: "ssh",
        address: "192.168.1.20",
        port: 22,
        username: "admin",
        auth: "password",
        keyId: "",
        identityId: "",
        services: ["terminal", "sftp", "tunnel"],
        lastConnectedAt: null,
        createdAt: now - 3 * day,
        updatedAt: now - 3 * day,
      },
    ],
    keys: [
      {
        id: "k-deploy",
        name: "deploy-key",
        algorithm: "ed25519",
        publicKey:
          "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl deploy@scanline",
        fingerprint:
          "SHA256:9x2kQy2qS0b0Z0eJm2gWz6fXk1aM5nR8tV3pC4uD7hE",
        encryptedPrivateKey: "v2.vault.demo-encrypted-private-key",
        passphraseProtected: false,
        source: "generated",
        createdAt: now - 25 * day,
      },
      {
        id: "k-work",
        name: "work-laptop",
        algorithm: "ecdsa-p256",
        publicKey:
          "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEmKSENjQEezOmxkZMy7opKgwFB9nkt5YRrYMjNuG5N87uRgg6CLrbo5wAdT/y6v0mKV0U2w0WZ2YB/++Tpockg= work@scanline",
        fingerprint:
          "SHA256:3rY1mB7cV0zQ5nT8wK2pL6sX9aD4gJ7eH1uC5fN2tZ8",
        encryptedPrivateKey: "v2.vault.demo-encrypted-private-key-2",
        passphraseProtected: true,
        source: "generated",
        createdAt: now - 12 * day,
      },
    ],
    identities: [
      {
        id: "i-deploy",
        name: "Deploy",
        auth: "key",
        keyId: "k-deploy",
        username: "deploy",
        port: 22,
      },
    ],
    knownHosts: [],
    agentKeys: [],
  },
  null,
  2,
);

const files = new Map<string, string>([["vault.json", seededVault]]);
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

function HostsApp() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <HostsApp />);
