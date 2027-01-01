import { mount, Picker, platform, signal, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig, type ConfigPatch } from "../settings/config";
import type { HostConnector } from "../terminal/hostConnect";
import type { SftpLocalEntry, SftpLocalFs, SftpPickedUpload } from "../terminal/sftp";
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
        id: "h-deploy",
        name: "prod",
        group: "Production",
        protocol: "ssh",
        address: "198.51.100.31",
        port: 22,
        username: "deploy",
        auth: "password",
        keyId: "",
        identityId: "",
        services: ["terminal", "sftp"],
        lastConnectedAt: null,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ],
    keys: [],
    identities: [],
    knownHosts: [
      {
        address: "198.51.100.31",
        port: 22,
        algorithm: "ssh-ed25519",
        fingerprint: FINGERPRINT,
        addedAt: 1000,
        updatedAt: 1000,
        previousFingerprint: "",
      },
    ],
    agentKeys: [],
    tunnelRules: [],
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

interface MemNode {
  dir: boolean;
  size: number;
  mtimeMs: number;
  data: Uint8Array;
}

/**
 * Deterministic local filesystem mirroring the design prototype's dual-pane
 * local column (`~/dev/pkg`: dist.tar.gz, release-notes.md, charts/).
 */
class ScreenshotLocalFs implements SftpLocalFs {
  private readonly nodes = new Map<string, MemNode>();

  constructor() {
    const dir = (path: string) =>
      this.nodes.set(path, {
        dir: true,
        size: 0,
        mtimeMs: 1_762_500_000_000,
        data: new Uint8Array(),
      });
    const file = (path: string, size: number) =>
      this.nodes.set(path, {
        dir: false,
        size,
        mtimeMs: 1_762_455_120_000,
        data: new Uint8Array(Math.min(size, 4096)),
      });
    dir("/home/deploy");
    dir("/home/deploy/dev");
    dir("/home/deploy/dev/pkg");
    dir("/home/deploy/dev/pkg/charts");
    file("/home/deploy/dev/pkg/dist.tar.gz", 19_293_542);
    file("/home/deploy/dev/pkg/release-notes.md", 2_150);
    file("/home/deploy/dev/pkg/charts/throughput.svg", 8_412);
  }

  available(): boolean {
    return true;
  }

  async initialDir(): Promise<string> {
    return "/home/deploy/dev/pkg";
  }

  async list(path: string): Promise<SftpLocalEntry[]> {
    const node = this.nodes.get(path);
    if (node === undefined || !node.dir) throw new Error("enoent");
    const prefix = path.endsWith("/") ? path : `${path}/`;
    const rows: SftpLocalEntry[] = [];
    for (const [entryPath, entry] of this.nodes) {
      if (!entryPath.startsWith(prefix)) continue;
      const rest = entryPath.slice(prefix.length);
      if (rest.length === 0 || rest.includes("/")) continue;
      rows.push({
        name: rest,
        size: entry.size,
        mtimeMs: entry.mtimeMs,
        dir: entry.dir,
      });
    }
    rows.sort((a, b) => {
      if (a.dir !== b.dir) return a.dir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return rows;
  }

  resolve(dir: string, name: string): string {
    const base = dir.endsWith("/") ? dir.slice(0, -1) : dir;
    return `${base}/${name}`;
  }

  async readFile(path: string): Promise<Uint8Array> {
    const node = this.nodes.get(path);
    if (node === undefined || node.dir) throw new Error("sftp: local-io");
    if (node.data.length === node.size) return node.data;
    const out = new Uint8Array(node.size);
    out.set(node.data);
    return out;
  }

  async exists(path: string): Promise<boolean> {
    return this.nodes.has(path);
  }

  async pickUpload(): Promise<SftpPickedUpload[]> {
    const result = await Picker.pickFiles({
      multiple: true,
      limit: 100,
      maxSize: 64 * 1024 * 1024,
    });
    const picked: SftpPickedUpload[] = [];
    for (const item of result) {
      if (item.status === "tooLarge") throw new Error("sftp: too-large");
      if (item.status !== "read" || item.file === null) continue;
      picked.push({ name: item.name, file: item.file });
    }
    return picked;
  }

  async pickLocalDir(): Promise<string | null> {
    return null;
  }

  async pickDownloadDir(): Promise<string | null> {
    return "/home/deploy/dev/pkg";
  }

  async writeFile(
    path: string,
    bytes: Uint8Array,
    replace: boolean,
  ): Promise<void> {
    if (!replace && this.nodes.has(path)) throw new Error("sftp: exists");
    this.nodes.set(path, {
      dir: false,
      size: bytes.length,
      mtimeMs: 1_762_500_000_000,
      data: bytes,
    });
  }

  async reveal(): Promise<void> {}
}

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

/** Hold an upload of dist.tar.gz at 45% so the capture shows a live row. */
const HOLD_PATH = "/srv/app/dist.tar.gz";
const HOLD_AT = Math.floor(19_293_542 * 0.45);
const HOLD_MS = 9000;

class ScreenshotConnector extends FakeSftpHost implements HostConnector {
  private readonly uploadHandles = new Set<string>();
  private readonly held = new Set<string>();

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

  /** The host opens its SFTP sessions in /srv/app (matches the prototype). */
  sftpOpen(path: string): Promise<string> {
    if (path.length === 0) return Promise.resolve("/srv/app");
    return super.sftpOpen(path);
  }

  async startForward(): Promise<string> {
    throw new Error("unused");
  }

  async stopForward(): Promise<void> {}

  forwardStats(): string {
    return "[]";
  }

  sftpOpenWrite(path: string): Promise<string> {
    return this.server.sftp.sftpOpenWrite(path).then((handle) => {
      if (path === HOLD_PATH) this.uploadHandles.add(handle);
      return handle;
    });
  }

  async sftpWriteChunk(
    handle: string,
    offset: number,
    data: Uint8Array,
  ): Promise<void> {
    if (
      this.uploadHandles.has(handle) &&
      !this.held.has(handle) &&
      offset + data.length >= HOLD_AT
    ) {
      this.held.add(handle);
      // Pause mid-write so the queue row holds a 45% bar while the capture
      // takes the single-pane, dual-pane and conflict screenshots.
      await new Promise<void>((resolve) => setTimeout(resolve, HOLD_MS));
    }
    return this.server.sftp.sftpWriteChunk(handle, offset, data);
  }

  close(): void {
    this.uploadHandles.clear();
    this.held.clear();
    this.closeSftp();
  }
}

const config = signal<AppConfig>({ ...DEFAULT_CONFIG });
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
  hostConnector: () => new ScreenshotConnector(),
  sftpLocal: new ScreenshotLocalFs(),
  configSave: async (patch: ConfigPatch) => {
    if (patch.terminal?.dualPane !== undefined) {
      config.update((current) => ({
        ...current,
        dualPane: patch.terminal!.dualPane === true,
      }));
    }
    return { ok: true };
  },
});

function SftpApp() {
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

mount(() => <SftpApp />);
