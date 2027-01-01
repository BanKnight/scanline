import { mount, platform, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { HostConnector } from "../terminal/hostConnect";
import { FakeSftpHost } from "../terminal/SftpFake";
import { TerminalScreen } from "../terminal/TerminalScreen";
import type { TerminalTransport } from "../terminal/transport";
import { TerminalWorkspace } from "../terminal/workspace";
import type { VaultPersistence } from "../vault/store";

const FINGERPRINT = `SHA256:${"A".repeat(43)}`;

const seededVault = JSON.stringify(
  {
    version: 1,
    hosts: [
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
        lastConnectedAt: null,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ],
    keys: [],
    identities: [],
    knownHosts: [
      {
        address: "198.51.100.24",
        port: 2222,
        algorithm: "ssh-ed25519",
        fingerprint: FINGERPRINT,
        addedAt: 1000,
        updatedAt: 1000,
        previousFingerprint: "",
      },
    ],
    agentKeys: [],
    tunnelRules: [
      {
        id: "r-local",
        hostId: "h-bastion",
        name: "web-local",
        kind: "local",
        bindHost: "localhost",
        bindPort: 8080,
        targetHost: "web",
        targetPort: 80,
        paused: false,
        createdAt: 100,
        updatedAt: 100,
      },
      {
        id: "r-global",
        hostId: "",
        name: "db-remote",
        kind: "remote",
        bindHost: "bastion",
        bindPort: 5432,
        targetHost: "db",
        targetPort: 5432,
        paused: false,
        createdAt: 101,
        updatedAt: 101,
      },
      {
        id: "r-socks",
        hostId: "h-bastion",
        name: "socks",
        kind: "dynamic",
        bindHost: "localhost",
        bindPort: 1080,
        targetHost: "",
        targetPort: 0,
        paused: false,
        createdAt: 102,
        updatedAt: 102,
      },
    ],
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

function fakeTransport(): TerminalTransport {
  return {
    spawn: () => {
      throw new Error("remote transport must not spawn a local shell");
    },
    startRemote: async () => 0,
    nextOutput: () => new Promise<Uint8Array>(() => {}),
    waitExit: () => new Promise<number | null>(() => {}),
    write: () => {},
    resize: () => {},
    close: () => {},
    invalidateForegroundCache: () => {},
    shellInForeground: () => false,
  };
}

const STATS: Record<string, { up: number; down: number }> = {
  "r-local": { up: 125829120, down: 356515840 },
};

class ScreenshotConnector extends FakeSftpHost implements HostConnector {
  private readonly active = new Set<string>();

  async connect() {
    return { algorithm: "ssh-ed25519", fingerprint: FINGERPRINT };
  }

  async decideHostKey(accept: boolean): Promise<boolean> {
    return accept;
  }

  async authenticateKey(): Promise<void> {}
  async authenticatePassword(): Promise<void> {}
  async authenticateAgent(): Promise<void> {}

  transport(): TerminalTransport {
    return fakeTransport();
  }

  async startForward(
    id: string,
    _kind: string,
    bindHost: string,
    bindPort: number,
  ): Promise<string> {
    this.active.add(id);
    return JSON.stringify({ id, bind: `${bindHost}:${bindPort}`, port: bindPort });
  }

  async stopForward(id: string): Promise<void> {
    this.active.delete(id);
  }

  forwardStats(): string {
    return JSON.stringify(
      Array.from(this.active).map((id) => ({
        id,
        up: STATS[id]?.up ?? 0,
        down: STATS[id]?.down ?? 0,
      })),
    );
  }

  close(): void {
    this.active.clear();
    this.closeSftp();
  }
}

const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
  hostConnector: () => new ScreenshotConnector(),
});

function TunnelApp() {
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
        <View class="flex-1 min-h-0">
          <TerminalScreen workspace={workspace} config={config} />
        </View>
      </View>
    </Window>
  );
}

mount(() => <TunnelApp />);
