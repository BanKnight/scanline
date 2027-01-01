import { mount, platform, signal, Text, View } from "nsh";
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

function host(
  id: string,
  name: string,
  address: string,
  port: number,
  username: string,
  services: string[],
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
    auth: "password",
    keyId: "",
    identityId: "",
    services,
    lastConnectedAt: null,
    createdAt: 1000,
    updatedAt: 1000,
    ...extra,
  };
}

function rule(
  id: string,
  hostId: string,
  name: string,
  kind: "local" | "remote" | "dynamic",
  bindHost: string,
  bindPort: number,
  targetHost: string,
  targetPort: number,
  paused: boolean,
  createdAt: number,
) {
  return {
    id,
    hostId,
    name,
    kind,
    bindHost,
    bindPort,
    targetHost,
    targetPort,
    paused,
    createdAt,
    updatedAt: createdAt,
  };
}

const seed = {
  version: 1,
  hosts: [
    host("h-tunnel", "bastion", "203.0.113.20", 2222, "deploy", [
      "terminal",
      "tunnel",
    ]),
    host("h-plain", "web-01", "203.0.113.21", 22, "deploy", ["terminal"]),
    host("h-other", "nas-01", "203.0.113.22", 22, "ops", [
      "terminal",
      "sftp",
      "rdp",
    ]),
  ],
  keys: [],
  identities: [],
  knownHosts: [
    {
      address: "203.0.113.20",
      port: 2222,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
    {
      address: "203.0.113.21",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
  ],
  agentKeys: [],
  tunnelRules: [
    rule("r-local", "h-tunnel", "web-local", "local", "localhost", 8080, "web", 80, false, 100),
    rule("r-paused", "h-tunnel", "cache-local", "local", "localhost", 6379, "cache", 6379, true, 101),
    rule("r-socks", "h-tunnel", "socks", "dynamic", "localhost", 1080, "", 0, false, 102),
    rule("r-global", "", "db-remote", "remote", "bastion", 5432, "db", 5432, false, 103),
  ],
};

const files = new Map<string, string>([["vault.json", JSON.stringify(seed)]]);
const memory: VaultPersistence = {
  read: async (name) => files.get(name) ?? null,
  write: async (name, content) => {
    files.set(name, content);
    return null;
  },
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

const STATS: Record<string, { up: number; down: number }> = {
  "r-local": { up: 125829120, down: 356515840 },
  "r-socks": { up: 4096, down: 8192 },
  "r-global": { up: 1024, down: 2048 },
};

class FakeConnector extends FakeSftpHost implements HostConnector {
  private readonly active = new Set<string>();

  async connect(address: string, port: number) {
    log(`connect:${address}:${port}`);
    return { algorithm: "ssh-ed25519", fingerprint: STORED };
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
    if (password !== "s3cret") {
      throw new Error("ssh auth: password rejected");
    }
  }

  async authenticateAgent(username: string): Promise<void> {
    log(`authAgent:${username}`);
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
    if (targetHost === "broken") {
      throw new Error("ssh forward: bind failed: address already in use");
    }
    if (this.active.has(id)) {
      throw new Error("ssh forward: forward id is already active");
    }
    this.active.add(id);
    if (kind === "remote" && bindPort === 0) {
      return JSON.stringify({
        id,
        bind: `${bindHost}:15432`,
        port: 15432,
      });
    }
    return JSON.stringify({ id, bind: `${bindHost}:${bindPort}`, port: bindPort });
  }

  async stopForward(id: string): Promise<void> {
    log(`stopForward:${id}`);
    if (!this.active.has(id)) {
      throw new Error("ssh forward task: forward is not active");
    }
    this.active.delete(id);
  }

  forwardStats(): string {
    const entries = Array.from(this.active).map((id) => ({
      id,
      up: STATS[id]?.up ?? 0,
      down: STATS[id]?.down ?? 0,
    }));
    return JSON.stringify(entries);
  }

  close(): void {
    log("close");
    this.active.clear();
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

function TunnelFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={
        platform.os === "android"
          ? { width: 390, height: 844 }
          : { width: 1240, height: 710 }
      }
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1 flex-col">
        <View class="flex-row flex-wrap gap-1 p-1">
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
            ready: workspace.vault.ready(),
            hosts: workspace.vault.data().hosts.length,
            pending: workspace.hostConnectPending(),
            error: workspace.hostConnectError(),
            credential:
              workspace.hostCredentialRequest() === null
                ? null
                : {
                    kind: workspace.hostCredentialRequest()!.kind,
                    host: workspace.hostCredentialRequest()!.hostName,
                    username: workspace.hostCredentialRequest()!.username,
                  },
            panels:
              workspace.layout() === null
                ? []
                : allPanels(workspace.layout()!).map((panelId) => ({
                    id: panelId,
                    type: workspace.panelSessionType(panelId),
                  })),
            focused: workspace.focusedPanel(),
            calls: calls(),
            lastConnected: Object.fromEntries(
              workspace.vault.data().hosts.map((item) => [
                item.id,
                item.lastConnectedAt,
              ]),
            ),
            rules: workspace.vault.data().tunnelRules.map((item) => ({
              id: item.id,
              hostId: item.hostId,
              name: item.name,
              kind: item.kind,
              bindHost: item.bindHost,
              bindPort: item.bindPort,
              targetHost: item.targetHost,
              targetPort: item.targetPort,
              paused: item.paused,
            })),
            tunnel:
              workspace.activeTunnel() === null
                ? null
                : {
                    id: workspace.activeTunnel()!.id,
                    title: workspace.activeTunnel()!.title(),
                    status: workspace.activeTunnel()!.status(),
                    formOpen: workspace.activeTunnel()!.formOpen(),
                    rules: workspace.activeTunnel()!.rules().map((row) => ({
                      id: row.rule.id,
                      state: row.state,
                      bind: row.bind,
                      actualPort: row.actualPort,
                      error: row.error,
                      paused: row.rule.paused,
                      up: row.up,
                      down: row.down,
                    })),
                    events: workspace.activeTunnel()!.events().map((event) => event.text),
                  },
          })}
        </Text>
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <TunnelFixture />);
