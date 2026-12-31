import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import { generateSshKey } from "../vault/sshKey";
import type { AgentKeySource } from "../vault/agentKeys";
import type { SshSource } from "../vault/sshImport";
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
        label: "deploy@workstation",
        algorithm: "ssh-ed25519",
        fingerprint:
          "SHA256:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo=",
      },
      {
        label: "ops@yubikey-5",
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
