import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { VaultPersistence } from "../vault/store";
import { Button } from "../ui/Button";
import type { HostConnector } from "./hostConnect";
import { FakeSftpHost } from "./SftpFake";
import { allPanels } from "./layout";
import { TerminalScreen } from "./TerminalScreen";
import type { TerminalTransport } from "./transport";
import { TerminalWorkspace } from "./workspace";

const STORED = `SHA256:${"A".repeat(43)}`;
const NEW = `SHA256:${"B".repeat(43)}`;
const KEY_FP = `SHA256:${"K".repeat(43)}`;

function host(
  id: string,
  name: string,
  address: string,
  port: number,
  username: string,
  auth: "password" | "key" | "agent",
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    name,
    group: "Test",
    protocol: "ssh",
    address,
    port,
    username,
    auth,
    keyId: "",
    identityId: "",
    services: ["terminal"],
    lastConnectedAt: null,
    createdAt: 1000,
    updatedAt: 1000,
    ...extra,
  };
}

const seed = {
  version: 1,
  hosts: [
    host("h-pass", "web-prod-01", "203.0.113.10", 2222, "deploy", "password"),
    host("h-new", "fresh-host", "198.51.100.20", 22, "deploy", "password"),
    host("h-key", "key-host", "192.0.2.30", 22, "deploy", "key"),
    host("h-changed", "changed-host", "203.0.113.99", 22, "deploy", "password"),
    host("h-fail", "fail-auth", "203.0.113.12", 22, "deploy", "password"),
    host("h-agent", "agent-host", "192.0.2.40", 22, "deploy", "agent"),
    host("h-agent-fail", "agent-rejected", "192.0.2.43", 22, "deploy", "agent"),
    host("h-agent-none", "agent-missing", "192.0.2.44", 22, "deploy", "agent"),
    host("h-agent-empty", "agent-empty", "192.0.2.45", 22, "deploy", "agent"),
    host("h-agent-error", "agent-stuck", "192.0.2.46", 22, "deploy", "agent"),
    host("h-nouser", "no-user", "192.0.2.41", 22, "", "password"),
    host("h-rdp", "rdp-host", "192.0.2.42", 3389, "Administrator", "password", {
      protocol: "rdp",
      services: ["rdp"],
    }),
  ],
  keys: [],
  identities: [],
  knownHosts: [
    {
      address: "203.0.113.10",
      port: 2222,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
    {
      address: "192.0.2.30",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: KEY_FP,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
    {
      address: "203.0.113.99",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
    {
      address: "203.0.113.12",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
    {
      address: "192.0.2.40",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
    {
      address: "192.0.2.43",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
    ...[44, 45, 46].map((last) => ({
      address: `192.0.2.${last}`,
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    })),
  ],
  agentKeys: [],
};

const files = new Map<string, string>([["vault.json", JSON.stringify(seed)]]);
const memory: VaultPersistence = {
  read: async (name) => files.get(name) ?? null,
  write: async (name, content) => {
    files.set(name, content);
    return null;
  },
};

const SERVER_FINGERPRINTS: Record<string, string> = {
  "203.0.113.10": STORED,
  "198.51.100.20": NEW,
  "192.0.2.30": KEY_FP,
  "203.0.113.99": NEW,
  "203.0.113.12": STORED,
  "192.0.2.40": STORED,
  "192.0.2.43": STORED,
  "192.0.2.44": STORED,
  "192.0.2.45": STORED,
  "192.0.2.46": STORED,
  "192.0.2.41": STORED,
  "192.0.2.42": STORED,
};

const calls = signal<string[]>([]);
function log(entry: string) {
  calls.update((current) => [...current, entry]);
}
const pendingOutputs: Array<(value: Uint8Array) => void> = [];

function fakeTransport(): TerminalTransport {
  log("createTransport");
  return {
    spawn: () => {
      throw new Error("remote transport must not spawn a local shell");
    },
    startRemote: async (cols, rows) => {
      log(`startRemote:${cols}x${rows}`);
      return 0;
    },
    nextOutput: () =>
      new Promise<Uint8Array>((resolve) => {
        pendingOutputs.push(resolve);
      }),
    waitExit: () => new Promise<number | null>(() => {}),
    write: (data) => {
      log(`write:${Array.from(data).join(",")}`);
    },
    resize: (cols, rows) => {
      log(`resize:${cols}x${rows}`);
    },
    close: () => {
      log("transportClose");
      for (const resolve of pendingOutputs.splice(0)) {
        resolve(new Uint8Array());
      }
    },
    invalidateForegroundCache: () => {},
    shellInForeground: () => false,
  };
}

class FakeConnector extends FakeSftpHost implements HostConnector {
  private address = "";

  async connect(address: string, port: number) {
    this.address = address;
    log(`connect:${address}:${port}`);
    return {
      algorithm: "ssh-ed25519",
      fingerprint: SERVER_FINGERPRINTS[address] ?? STORED,
    };
  }

  async decideHostKey(accept: boolean): Promise<boolean> {
    log(`decide:${accept ? "true" : "false"}`);
    return accept;
  }

  async authenticateKey(username: string, secret: string): Promise<void> {
    log(`authKey:${username}:${secret.length > 0 ? "set" : "empty"}`);
  }

  async authenticatePassword(username: string, password: string): Promise<void> {
    log(`authPassword:${username}:${password === "s3cret" ? "ok" : "bad"}`);
    if (this.address === "203.0.113.12") {
      throw new Error("ssh auth: password rejected");
    }
    if (password !== "s3cret") {
      throw new Error("ssh auth: password rejected");
    }
  }

  async authenticateAgent(username: string): Promise<void> {
    log(`authAgent:${username}`);
    if (this.address === "192.0.2.43") {
      throw new Error("ssh auth: agent key rejected");
    }
    if (this.address === "192.0.2.44") {
      throw new Error("ssh agent: unavailable: SSH_AUTH_SOCK");
    }
    if (this.address === "192.0.2.45") {
      throw new Error("ssh agent: no identities");
    }
    if (this.address === "192.0.2.46") {
      throw new Error("ssh agent: timed out");
    }
  }

  transport(): TerminalTransport {
    log("transport");
    return fakeTransport();
  }

  async startForward(
    id: string,
    kind: string,
    bindHost: string,
    bindPort: number,
    targetHost: string,
    targetPort: number,
  ): Promise<string> {
    log(`startForward:${id}:${kind}:${bindHost}:${bindPort}:${targetHost}:${targetPort}`);
    return JSON.stringify({ id, bind: `${bindHost}:${bindPort}`, port: bindPort });
  }

  async stopForward(id: string): Promise<void> {
    log(`stopForward:${id}`);
  }

  forwardStats(): string {
    return "[]";
  }

  close(): void {
    log("close");
    this.closeSftp();
  }
}

const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
  hostConnector: () => new FakeConnector(),
});
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const setupDone = signal(false);

async function prepare() {
  await workspace.vault.start();
  const generated = await workspace.vault.generateKey({
    name: "deploy-key",
    algorithm: "ed25519",
    passphrase: "open sesame",
  });
  if (generated.ok) {
    await workspace.vault.saveHost("h-key", {
      name: "key-host",
      group: "Test",
      protocol: "ssh",
      address: "192.0.2.30",
      port: 22,
      username: "deploy",
      auth: "key",
      keyId: generated.key.id,
      identityId: "",
      services: ["terminal"],
    });
  }
  setupDone.set(true);
}

function HostConnectFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 1240, height: 710 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <View class="flex-row flex-wrap gap-1 p-1">
          <Button
            label="setup"
            size="sm"
            testID="fixture-setup"
            onPress={() => {
              void prepare();
            }}
          />
          <Button
            label="back"
            size="sm"
            testID="fixture-back"
            onPress={() => {
              workspace.handleBack();
            }}
          />
        </View>
        <Text testID="fixture-state" class="h-4 text-(length:--text-micro)">
          {JSON.stringify({
            setupDone: setupDone(),
            pending: workspace.hostConnectPending(),
            error: workspace.hostConnectError(),
            credential:
              workspace.hostCredentialRequest() === null
                ? null
                : {
                    kind: workspace.hostCredentialRequest()!.kind,
                    host: workspace.hostCredentialRequest()!.hostName,
                    username: workspace.hostCredentialRequest()!.username,
                    error: workspace.hostCredentialRequest()!.error,
                  },
            panels: workspace.layout() === null ? 0 : allPanels(workspace.layout()!).length,
            calls: calls(),
            audit: workspace.auditEvents().map((event) => ({
              kind: event.kind,
              host: event.host,
              hostPort: event.hostPort,
              hostKeyDecision: event.hostKeyDecision,
              fingerprint: event.fingerprint,
            })),
            knownHosts: workspace.vault.data().knownHosts.map((entry) => ({
              address: entry.address,
              port: entry.port,
              fingerprint: entry.fingerprint,
              previousFingerprint: entry.previousFingerprint,
            })),
            lastConnected: Object.fromEntries(
              workspace.vault
                .data()
                .hosts.map((item) => [item.id, item.lastConnectedAt]),
            ),
            keys: workspace.vault.data().keys.length,
          })}
        </Text>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <HostConnectFixture />);
