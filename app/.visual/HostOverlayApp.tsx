import { mount, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { HostConnector } from "../terminal/hostConnect";
import { FakeSftpHost } from "../terminal/SftpFake";
import { TerminalScreen } from "../terminal/TerminalScreen";
import type { TerminalTransport } from "../terminal/transport";
import { TerminalWorkspace } from "../terminal/workspace";
import type { VaultPersistence } from "../vault/store";

const NEW_FINGERPRINT = `SHA256:${"B".repeat(43)}`;

const seededVault = JSON.stringify(
  {
    version: 1,
    hosts: [
      {
        id: "h-shell",
        name: "web-prod-01",
        group: "Production",
        protocol: "ssh",
        address: "203.0.113.10",
        port: 2222,
        username: "deploy",
        auth: "password",
        keyId: "",
        identityId: "",
        services: ["terminal"],
        lastConnectedAt: null,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ],
    keys: [],
    identities: [],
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

class ScreenshotConnector extends FakeSftpHost implements HostConnector {
  async connect() {
    return { algorithm: "ssh-ed25519", fingerprint: NEW_FINGERPRINT };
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

  async startForward(id: string, kind: string, bindHost: string, bindPort: number): Promise<string> {
    return JSON.stringify({ id, bind: `${bindHost}:${bindPort}`, port: bindPort });
  }

  async stopForward(): Promise<void> {}

  forwardStats(): string {
    return "[]";
  }

  close(): void {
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

function HostOverlayApp() {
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

mount(() => <HostOverlayApp />);
