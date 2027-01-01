import { mount, Picker, platform, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig, type ConfigPatch } from "../settings/config";
import type { VaultPersistence } from "../vault/store";
import { Button } from "../ui/Button";
import type { HostConnector } from "./hostConnect";
import type { TerminalTransport } from "./transport";
import { allPanels } from "./layout";
import type { SftpLocalEntry, SftpLocalFs, SftpPickedUpload } from "./sftp";
import { FakeSftpHost } from "./SftpFake";
import { TerminalScreen } from "./TerminalScreen";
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

const seed = {
  version: 1,
  hosts: [
    host("h-files", "nas-01", "203.0.113.22", 22, "ops", [
      "terminal",
      "sftp",
    ]),
    host("h-plain", "web-01", "203.0.113.21", 22, "deploy", ["terminal"]),
  ],
  keys: [],
  identities: [],
  knownHosts: [
    {
      address: "203.0.113.22",
      port: 22,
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
  tunnelRules: [],
};

const files = new Map<string, string>([["vault.json", JSON.stringify(seed)]]);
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
  data: Uint8Array;
}

class MemoryLocalFs implements SftpLocalFs {
  readonly nodes = new Map<string, MemNode>();
  pickDirs: string[] = [];
  picked: SftpPickedUpload[] = [];

  constructor() {
    this.put("/home/local/work/hello.txt", "hello");
    this.put("/home/local/work/notes.md", "notes");
    this.put("/home/local/README", "readme");
  }

  put(path: string, value: string | Uint8Array): void {
    const bytes =
      typeof value === "string" ? new TextEncoder().encode(value) : value;
    const parts = path.split("/").filter((part) => part.length > 0);
    let current = "";
    for (let index = 0; index < parts.length - 1; index += 1) {
      current += `/${parts[index]}`;
      if (!this.nodes.has(current)) {
        this.nodes.set(current, { dir: true, size: 0, data: new Uint8Array() });
      }
    }
    this.nodes.set(path, { dir: false, size: bytes.length, data: bytes });
  }

  available(): boolean {
    return true;
  }

  async initialDir(): Promise<string> {
    return "/home/local";
  }

  async list(dir: string): Promise<SftpLocalEntry[]> {
    const node = this.nodes.get(dir);
    if (node === undefined || !node.dir) throw new Error("enoent");
    const prefix = dir.endsWith("/") ? dir : `${dir}/`;
    const rows: SftpLocalEntry[] = [];
    for (const [path, entry] of this.nodes) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (rest.length === 0 || rest.includes("/")) continue;
      rows.push({
        name: rest,
        size: entry.size,
        mtimeMs: 1_762_600_000_000,
        dir: entry.dir,
      });
    }
    return rows;
  }

  resolve(dir: string, name: string): string {
    const base = dir.endsWith("/") ? dir.slice(0, -1) : dir;
    return `${base}/${name}`;
  }

  async readFile(path: string): Promise<Uint8Array> {
    const node = this.nodes.get(path);
    if (node === undefined || node.dir) throw new Error("sftp: local-io");
    return node.data;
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
    return this.pickDirs.shift() ?? null;
  }

  async pickDownloadDir(): Promise<string | null> {
    return this.pickDirs.shift() ?? null;
  }

  async writeFile(
    path: string,
    bytes: Uint8Array,
    replace: boolean,
  ): Promise<void> {
    if (!replace && this.nodes.has(path)) throw new Error("sftp: exists");
    this.put(path, bytes);
  }

  async reveal(path: string): Promise<void> {
    calls.update((current) => [...current, `reveal:${path}`]);
  }
}

const calls = signal<string[]>([]);
function log(entry: string) {
  calls.update((current) => [...current, entry]);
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

const localFs = new MemoryLocalFs();

class FakeConnector extends FakeSftpHost implements HostConnector {
  async connect(address: string, port: number) {
    log(`connect:${address}:${port}`);
    return { algorithm: "ssh-ed25519", fingerprint: STORED };
  }

  async decideHostKey(accept: boolean): Promise<boolean> {
    log(`decide:${accept ? "true" : "false"}`);
    return accept;
  }

  async authenticateKey(username: string): Promise<void> {
    log(`authKey:${username}`);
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
    return fakeTransport();
  }

  async startForward(): Promise<string> {
    throw new Error("unused");
  }

  async stopForward(): Promise<void> {}

  forwardStats(): string {
    return "[]";
  }

  close(): void {
    log("close");
    this.closeSftp();
  }
}

let saveCount = 0;
const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
  hostConnector: () => new FakeConnector(),
  sftpLocal: localFs,
  configSave: async (patch: ConfigPatch) => {
    saveCount += 1;
    if (patch.terminal?.dualPane !== undefined) {
      config.update((current) => ({
        ...current,
        dualPane: patch.terminal!.dualPane === true,
      }));
    }
    return { ok: true };
  },
});
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });

function SftpFixture() {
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
          <Button
            label="disconnect"
            size="sm"
            testID="fixture-disconnect"
            onPress={() => {
              const sftp = workspace.activeSftp();
              if (sftp !== null) void sftp.disconnect();
            }}
          />
        </View>
        <Text testID="fixture-state" class="h-4 text-(length:--text-micro)">
          {JSON.stringify({
            ready: workspace.vault.ready(),
            hosts: workspace.vault.data().hosts.length,
            pending: workspace.hostConnectPending(),
            error: workspace.hostConnectError(),
            panels:
              workspace.layout() === null
                ? []
                : allPanels(workspace.layout()!).map((panelId) => ({
                    id: panelId,
                    type: workspace.panelSessionType(panelId),
                  })),
            focused: workspace.focusedPanel(),
            calls: calls(),
            saveCount,
            dualPane: config().dualPane,
            sftp:
              workspace.activeSftp() === null
                ? null
                : {
                    id: workspace.activeSftp()!.id,
                    title: workspace.activeSftp()!.title(),
                    status: workspace.activeSftp()!.status(),
                    remotePath: workspace.activeSftp()!.remotePath(),
                    remoteEntries: workspace
                      .activeSftp()!
                      .remoteEntries()
                      .map((entry) => entry.name),
                    remoteSelected: workspace.activeSftp()!.remoteSelected(),
                    localPath: workspace.activeSftp()!.localPath(),
                    localEntries: workspace
                      .activeSftp()!
                      .localEntries()
                      .map((entry) => entry.name),
                    localSelected: workspace.activeSftp()!.localSelected(),
                    conflict: workspace.activeSftp()!.conflict(),
                    actionError: workspace.activeSftp()!.actionError(),
                    transfers: workspace.activeSftp()!.transfers().map((row) => ({
                      id: row.id,
                      direction: row.direction,
                      name: row.name,
                      remotePath: row.remotePath,
                      localPath: row.localPath,
                      total: row.total,
                      transferred: row.transferred,
                      replace: row.replace,
                      state: row.state,
                      error: row.error,
                    })),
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

mount(() => <SftpFixture />);
