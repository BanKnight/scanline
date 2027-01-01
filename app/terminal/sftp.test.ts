import { expect, test } from "nsh/test";

import type { HostConnector } from "./hostConnect";
import { createFakeSftpServer, type FakeSftpServer } from "./SftpFake";
import {
  formatFileSize,
  formatFileTime,
  formatPermissions,
  isSafeLocalName,
  isWindowsReservedName,
  joinRemote,
  keepBothName,
  normalizeRemoteDir,
  SFTP_UPLOAD_BYTES_LIMIT,
  SFTP_WRITE_CHUNK,
  SftpSession,
  sftpErrorText,
  type SftpLocalEntry,
  type SftpLocalFs,
  type SftpPickedUpload,
} from "./sftp";

interface MemNode {
  dir: boolean;
  size: number;
  data: Uint8Array;
}

/** In-memory local filesystem implementing the `SftpLocalFs` seam. */
class MemoryLocalFs implements SftpLocalFs {
  readonly nodes = new Map<string, MemNode>();
  readonly calls: string[] = [];
  readonly reveals: string[] = [];
  pickDirs: string[] = [];
  picked: SftpPickedUpload[] = [];
  pickError: Error | null = null;
  isAvailable = true;

  constructor(seed: Record<string, string | Uint8Array> = {}) {
    for (const [path, value] of Object.entries(seed)) {
      this.put(path, value);
    }
  }

  put(path: string, value: string | Uint8Array): void {
    const bytes =
      typeof value === "string" ? new TextEncoder().encode(value) : value;
    for (const dir of parents(path)) {
      if (!this.nodes.has(dir)) {
        this.nodes.set(dir, { dir: true, size: 0, data: new Uint8Array() });
      }
    }
    this.nodes.set(path, {
      dir: false,
      size: bytes.length,
      data: bytes,
    });
  }

  fileText(path: string): string {
    const node = this.nodes.get(path);
    if (node === undefined) return "";
    return new TextDecoder().decode(node.data);
  }

  available(): boolean {
    return this.isAvailable;
  }

  async initialDir(): Promise<string> {
    return "/local";
  }

  async list(dir: string): Promise<SftpLocalEntry[]> {
    this.calls.push(`list:${dir}`);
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
    this.calls.push(`read:${path}`);
    const node = this.nodes.get(path);
    if (node === undefined || node.dir) throw new Error("sftp: local-io");
    return node.data;
  }

  async exists(path: string): Promise<boolean> {
    return this.nodes.has(path);
  }

  async pickUpload(): Promise<SftpPickedUpload[]> {
    if (this.pickError !== null) throw this.pickError;
    return this.picked;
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
    this.calls.push(`write:${path}:${replace ? "replace" : "no"}`);
    if (!replace && this.nodes.has(path)) throw new Error("sftp: exists");
    this.put(path, bytes);
  }

  async reveal(path: string): Promise<void> {
    this.reveals.push(path);
  }
}

function parents(path: string): string[] {
  const out: string[] = [];
  const parts = path.split("/").filter((part) => part.length > 0);
  let current = "";
  for (let index = 0; index < parts.length - 1; index += 1) {
    current += `/${parts[index]}`;
    out.push(current);
  }
  return out;
}

const HOST = {
  id: "h-1",
  name: "nas-01",
  address: "203.0.113.22",
  port: 22,
  username: "ops",
};

interface ConnectorOptions {
  sftpOpen?: (path: string) => Promise<string>;
  close?: () => void;
}

function connectWith(
  server: FakeSftpServer,
  options: ConnectorOptions = {},
): HostConnector {
  return {
    async connect() {
      return { algorithm: "ssh-ed25519", fingerprint: "SHA256:x" };
    },
    async decideHostKey(accept: boolean) {
      return accept;
    },
    async authenticateKey() {},
    async authenticatePassword() {},
    async authenticateAgent() {},
    transport() {
      throw new Error("sftp must not request a shell transport");
    },
    async startForward() {
      throw new Error("unused");
    },
    async stopForward() {},
    forwardStats() {
      return "[]";
    },
    ...server.sftp,
    sftpOpen: options.sftpOpen ?? server.sftp.sftpOpen,
    close: options.close ?? server.sftp.close,
  };
}

async function settle(
  session: SftpSession,
  predicate: () => boolean,
  timeout = 4000,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) {
      throw new Error(
        `condition not met: ${JSON.stringify(session.transfers())}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function fileOf(name: string, content: string): SftpPickedUpload {
  const bytes = new TextEncoder().encode(content);
  return { name, file: new File([bytes], name) };
}

function makeSession(
  connector: HostConnector,
  localFs: SftpLocalFs,
  id = "s1",
): SftpSession {
  return new SftpSession({
    id,
    connector,
    host: HOST,
    localFs,
  });
}

test("formatters, names and errors follow the SFTP panel rules", () => {
  expect(formatFileSize(0)).toBe("0 B");
  expect(formatFileSize(1126)).toBe("1.1 KB");
  expect(formatFileSize(4301)).toBe("4.2 KB");
  expect(formatFileSize(19_293_542)).toBe("18.4 MB");
  expect(formatFileSize(Number.NaN)).toBe("0 B");

  expect(formatPermissions(0o100644, false, false)).toBe("-rw-r--r--");
  expect(formatPermissions(0o040755, true, false)).toBe("drwxr-xr-x");
  expect(formatPermissions(0o120777, false, true)).toBe("lrwxrwxrwx");

  expect(formatFileTime(0)).toBe("—");
  expect(formatFileTime(Number.NaN)).toBe("—");
  expect(formatFileTime(1_762_510_320)).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/);

  expect(joinRemote("/srv/app", "src")).toBe("/srv/app/src");
  expect(joinRemote("/", "etc")).toBe("/etc");
  expect(keepBothName("dist.tar.gz", 2)).toBe("dist.tar (2).gz");
  expect(keepBothName("README", 3)).toBe("README (3)");
  expect(keepBothName(".bashrc", 2)).toBe(".bashrc (2)");

  expect(normalizeRemoteDir("/srv/app/")).toBe("/srv/app");
  expect(normalizeRemoteDir("/srv//app/./x")).toBe("/srv/app/x");
  expect(normalizeRemoteDir("/srv/../etc")).toBe("");
  expect(normalizeRemoteDir("relative")).toBe("");
  expect(normalizeRemoteDir("/")).toBe("/");

  expect(sftpErrorText(new Error("sftp: not-found"))).toBe(
    "File or folder not found.",
  );
  expect(sftpErrorText(new Error("sftp: permission-denied"))).toBe(
    "Permission denied.",
  );
  expect(sftpErrorText(new Error("sftp: exists"))).toBe(
    "A file with that name already exists.",
  );
  expect(sftpErrorText(new Error("sftp: subsystem-unavailable"))).toBe(
    "The server does not support SFTP.",
  );
  expect(sftpErrorText(new Error("sftp: channel-failed"))).toBe(
    "The SFTP connection is closed.",
  );
  expect(sftpErrorText(new Error("sftp: too-many-entries"))).toBe(
    "This folder has too many entries to list or transfer here.",
  );
  expect(sftpErrorText(new Error("sftp: too-many-handles"))).toBe(
    "Too many files are open in this SFTP session. Close some transfers and try again.",
  );
  expect(isSafeLocalName("ok.txt", false)).toBe(true);
  expect(isSafeLocalName("..\\evil.bat", false)).toBe(false);
  expect(isSafeLocalName("c:evil", false)).toBe(false);
  expect(isSafeLocalName("x".repeat(256), false)).toBe(false);
  expect(isSafeLocalName("CON", false)).toBe(true);
  expect(isSafeLocalName("CON", true)).toBe(false);
  expect(isSafeLocalName("a.", true)).toBe(false);
  expect(isWindowsReservedName("nul.txt")).toBe(true);
  expect(isWindowsReservedName("notes.md")).toBe(false);
  expect(sftpErrorText(new Error("ssh: handshake failed"))).toBe(
    "SFTP failed: ssh: handshake failed",
  );
  expect(sftpErrorText(new Error("sftp: unknown-code"))).toBe(
    "SFTP request failed.",
  );
});

test("SftpSession connects, lists the home directory and navigates", async () => {
  const server = createFakeSftpServer();
  const local = new MemoryLocalFs({ "/local/work/hello.txt": "hello" });
  const session = makeSession(connectWith(server), local);
  expect(session.title()).toBe("nas-01");
  await session.start();
  expect(session.status()).toBe("connected");
  expect(session.homeDir()).toBe("/home/deploy");
  expect(session.remotePath()).toBe("/home/deploy");
  expect(session.remoteEntries().map((entry) => entry.name)).toEqual([
    "notes.txt",
  ]);
  expect(session.remoteLabel()).toBe("ops@nas-01:/home/deploy");
  expect(session.localAvailable()).toBe(true);
  expect(session.localPath()).toBe("/local");
  expect(session.localEntries().map((entry) => entry.name)).toEqual(["work"]);

  await session.enterRemote("notes.txt");
  expect(session.remoteError()).toBe("SFTP request failed.");
  await session.enterRemote("missing");
  expect(session.remoteError()).toBe("File or folder not found.");
  await session.openRemote("/srv/app");
  expect(session.remotePath()).toBe("/srv/app");
  expect(session.remoteEntries().map((entry) => entry.name)).toEqual([
    "logs",
    "src",
    "app.py",
    "dist.tar.gz",
    "docker-compose.yml",
  ]);
  expect(session.remoteEntries()[0].dir).toBe(true);

  session.selectRemote("app.py");
  session.toggleRemote("dist.tar.gz");
  expect(session.remoteSelected()).toEqual(["app.py", "dist.tar.gz"]);
  session.toggleRemote("app.py");
  expect(session.remoteSelected()).toEqual(["dist.tar.gz"]);
  session.clearRemoteSelection();
  expect(session.remoteSelected()).toEqual([]);
  await session.enterRemote("src");
  expect(session.remotePath()).toBe("/srv/app/src");
  await session.remoteUp();
  expect(session.remotePath()).toBe("/srv/app");
  await session.remoteUp();
  await session.remoteUp();
  expect(session.remotePath()).toBe("/");
  await session.remoteUp();
  expect(session.remotePath()).toBe("/");

  await session.enterLocal("work");
  expect(session.localPath()).toBe("/local/work");
  expect(session.localEntries().map((entry) => entry.name)).toEqual([
    "hello.txt",
  ]);
  await session.localUp();
  expect(session.localPath()).toBe("/local");

  local.pickDirs.push("/local/work");
  expect(await session.chooseLocalDir()).toBe(true);
  expect(session.localPath()).toBe("/local/work");
  local.pickDirs.push("/missing");
  expect(await session.chooseLocalDir()).toBe(false);
  expect(session.localError()).toBe(
    "Could not read or write the local folder.",
  );

  session.dispose();
});

test("SftpSession reports open and directory errors and disconnects", async () => {
  const closed: string[] = [];
  const failing = createFakeSftpServer({
    readDirErrors: new Map([["/srv/app", "sftp: permission-denied"]]),
  });
  const session = makeSession(
    connectWith(failing, {
      close: () => {
        closed.push("close");
        failing.sftp.close();
      },
    }),
    new MemoryLocalFs(),
  );
  await session.start();
  expect(session.remotePath()).toBe("/home/deploy");
  await session.openRemote("/srv/app");
  expect(session.remoteError()).toBe("Permission denied.");
  expect(session.remotePath()).toBe("/home/deploy");

  const brokenClosed: string[] = [];
  const broken = makeSession(
    connectWith(createFakeSftpServer(), {
      sftpOpen: async () => {
        throw new Error("sftp: subsystem-unavailable");
      },
      close: () => {
        brokenClosed.push("close");
      },
    }),
    new MemoryLocalFs(),
    "s2",
  );
  await broken.start();
  expect(broken.status()).toBe("disconnected");
  expect(broken.remoteError()).toBe("The server does not support SFTP.");
  await broken.openRemote("/srv");
  expect(broken.remotePath()).toBe("/");

  await session.disconnect();
  expect(session.status()).toBe("disconnected");
  expect(closed).toEqual(["close"]);
  session.dispose();
  session.dispose();
  broken.dispose();
  expect(closed).toEqual(["close"]);
  expect(brokenClosed).toEqual(["close"]);
});

test("uploads chunk through writes, use the picker and resolve conflicts", async () => {
  const server = createFakeSftpServer();
  const local = new MemoryLocalFs({
    "/local/up/big.bin": new Uint8Array(40_000).fill(0x5a),
    "/local/up/small.txt": "small",
  });
  const session = makeSession(connectWith(server), local);
  await session.start();
  expect(session.localAvailable()).toBe(true);
  await session.openRemote("/srv/app");
  await session.enterLocal("up");
  expect(session.localPath()).toBe("/local/up");

  session.selectLocal("big.bin");
  expect(session.localSelected()).toEqual(["big.bin"]);
  expect(await session.uploadLocalSelected()).toBe(1);
  await settle(session, () =>
    session.transfers().some((row) => row.state === "done"),
  );
  const upload = session.transfers()[0];
  expect(upload.direction).toBe("upload");
  expect(upload.remotePath).toBe("/srv/app/big.bin");
  expect(upload.transferred).toBe(40_000);
  expect(server.fileSizes()["/srv/app/big.bin"]).toBe(40_000);
  const chunkWrites = server.calls.filter(
    (call) => call.method === "sftpWriteChunk",
  );
  expect(chunkWrites.map((call) => call.args[2])).toEqual([
    SFTP_WRITE_CHUNK,
    SFTP_WRITE_CHUNK,
    40_000 - 2 * SFTP_WRITE_CHUNK,
  ]);
  await settle(session, () =>
    session.remoteEntries().some((entry) => entry.name === "big.bin"),
  );

  // A same-name picker upload asks for a decision; keep-both renames it.
  server.putFile("/srv/app/small.txt", 5);
  local.picked = [fileOf("small.txt", "fresh")];
  expect(await session.pickAndUpload()).toBe(1);
  await settle(session, () => session.conflict() !== null);
  expect(session.conflict()!.name).toBe("small.txt");
  expect(session.conflict()!.destination).toBe("/srv/app/small.txt");
  expect(session.conflict()!.direction).toBe("upload");
  await session.resolveConflict("keepBoth");
  await settle(
    session,
    () =>
      session.transfers().length === 2 &&
      session.transfers()[1].state === "done",
  );
  expect(session.transfers()[1].name).toBe("small (2).txt");
  expect(server.fileSizes()["/srv/app/small (2).txt"]).toBe(5);

  // replace overwrites the remote file.
  server.putFile("/srv/app/small.txt", 7);
  await session.enqueueUploads([fileOf("small.txt", "fresh")]);
  await settle(session, () => session.conflict() !== null);
  await session.resolveConflict("replace");
  await settle(session, () => session.transfers().at(-1)?.state === "done");
  expect(server.fileSizes()["/srv/app/small.txt"]).toBe(5);

  // apply-all skip cancels every remaining conflict.
  server.putFile("/srv/app/small.txt", 5);
  await session.enqueueUploads([
    fileOf("small.txt", "one"),
    fileOf("small (2).txt", "two"),
  ]);
  await settle(session, () => session.conflict() !== null);
  await session.resolveConflict("skip", true);
  await settle(
    session,
    () =>
      session.transfers().length === 5 &&
      session.transfers().slice(3).every((row) => row.state === "cancelled"),
  );
  expect(session.conflict()).toBeNull();

  // Picker errors surface as a localized action error.
  local.pickError = new Error("denied");
  expect(await session.pickAndUpload()).toBe(0);
  expect(session.actionError()).toBe("Could not open the file picker.");
  local.pickError = null;

  // Unsafe names are rejected before queuing.
  expect(
    await session.enqueueUploads([fileOf("../escape", "bad"), fileOf("a/b", "bad")]),
  ).toBe(0);
  session.dispose();
});

test("downloads use the local seam, honor conflicts and expand folders", async () => {
  const tree = createFakeSftpServer().tree;
  const dirNode = (mtime: number, permissions = 0o755) => ({
    dir: true,
    link: false,
    mtime,
    permissions,
    size: 0,
    fill: 0,
  });
  tree.set("/srv/app/pkg", dirNode(1_760_000_000));
  tree.set("/srv/app/pkg/a.txt", {
    dir: false,
    link: false,
    mtime: 1_762_600_000,
    permissions: 0o644,
    size: 3,
    fill: 0x61,
  });
  tree.set("/srv/app/pkg/deep", dirNode(1_762_600_000));
  tree.set("/srv/app/existing.txt", {
    dir: false,
    link: false,
    mtime: 1_762_600_000,
    permissions: 0o644,
    size: 6,
    fill: 0x78,
  });
  tree.set("/srv/app/pkg/deep/b.txt", {
    dir: false,
    link: false,
    mtime: 1_762_600_000,
    permissions: 0o644,
    size: 2,
    fill: 0x62,
  });
  const server = createFakeSftpServer({ tree });
  const local = new MemoryLocalFs();
  local.isAvailable = false;
  const session = makeSession(connectWith(server), local);
  await session.start();
  expect(session.localAvailable()).toBe(false);
  await session.openRemote("/srv/app");

  local.pickDirs.push("/home/deploy");
  session.selectRemote("app.py");
  expect(await session.downloadSelected()).toBe(1);
  await settle(session, () => session.transfers()[0]?.state === "done");
  expect(session.transfers()[0].localPath).toBe("/home/deploy/app.py");
  expect(local.nodes.get("/home/deploy/app.py")?.size).toBe(4301);
  expect(session.localAvailable()).toBe(true);
  expect(session.localPath()).toBe("/home/deploy");

  // Downloading an existing local file prompts; keep-both creates a sibling.
  local.put("/home/deploy/existing.txt", "keep me");
  await session.downloadEntry("existing.txt");
  await settle(session, () => session.conflict() !== null);
  expect(session.conflict()!.direction).toBe("download");
  expect(session.conflict()!.destination).toBe("/home/deploy/existing.txt");
  await session.resolveConflict("keepBoth");
  await settle(session, () => session.transfers().at(-1)?.state === "done");
  expect(session.transfers().at(-1)?.localPath).toBe(
    "/home/deploy/existing (2).txt",
  );
  expect(local.fileText("/home/deploy/existing.txt")).toBe("keep me");
  expect(local.nodes.get("/home/deploy/existing (2).txt")?.size).toBe(6);

  // Folder downloads walk subdirectories into per-file transfers.
  await session.openRemote("/srv/app");
  session.selectRemote("pkg");
  const before = session.transfers().length;
  expect(await session.downloadSelected()).toBe(2);
  await settle(
    session,
    () =>
      session.transfers().length === before + 2 &&
      session.transfers().slice(before).every((row) => row.state === "done"),
  );
  expect(local.nodes.get("/home/deploy/pkg/a.txt")?.size).toBe(3);
  expect(local.nodes.get("/home/deploy/pkg/deep/b.txt")?.size).toBe(2);

  // Reveal on a finished row forwards to the local seam.
  const doneId = session.transfers().at(-1)!.id;
  session.revealDownload(doneId);
  expect(local.reveals).toEqual(["/home/deploy/pkg/deep/b.txt"]);
  session.dispose();
});

test("queue pause, resume, cancel, retry and clear finished", async () => {
  const failing = createFakeSftpServer({ failWriteAfter: 10_000 });
  const local = new MemoryLocalFs();
  const session = makeSession(connectWith(failing), local);
  await session.start();
  await session.openRemote("/srv/app");
  const big = new Uint8Array(40_000).fill(0x33);
  await session.enqueueUploads([{ name: "fail.bin", file: new File([big], "fail.bin") }]);
  await settle(session, () => session.transfers()[0]?.state === "error");
  expect(session.transfers()[0].error).toBe("The SFTP connection is closed.");
  expect(session.allPaused()).toBe(false);

  session.pauseAll();
  expect(session.allPaused()).toBe(true);
  // Retrying while the queue is paused stays paused instead of running.
  session.retryTransfer(session.transfers()[0].id);
  expect(session.transfers()[0].state).toBe("paused");
  expect(session.transfers()[0].transferred).toBe(0);
  await session.enqueueUploads([fileOf("later.txt", "later")]);
  expect(session.transfers().at(-1)?.state).toBe("paused");
  expect(session.allPaused()).toBe(true);
  session.resumeAll();
  expect(session.allPaused()).toBe(false);
  // The failed upload left a partial remote file, so retry prompts to replace.
  await settle(session, () => session.conflict() !== null);
  await session.resolveConflict("replace");
  await settle(session, () => session.transfers()[0]?.state === "error");
  await settle(session, () => session.transfers().at(-1)?.state === "done");

  // Cancel a queued row: it never touches the network.
  session.pauseAll();
  await session.enqueueUploads([fileOf("never.txt", "never")]);
  const queuedId = session.transfers().at(-1)!.id;
  expect(session.transfers().at(-1)?.state).toBe("paused");
  session.cancelTransfer(queuedId);
  expect(session.transfers().at(-1)?.state).toBe("cancelled");
  session.clearFinished();
  expect(session.transfers().some((row) => row.state === "cancelled")).toBe(false);
  session.removeTransfer(session.transfers()[0].id);
  expect(session.transfers().some((row) => row.state === "error")).toBe(false);

  // A healthy server finishes uploads; clearFinished drops done rows.
  const healthy = createFakeSftpServer();
  const ok = makeSession(connectWith(healthy), local, "s2");
  await ok.start();
  await ok.openRemote("/srv/app");
  await ok.enqueueUploads([fileOf("ok.txt", "done")]);
  await settle(ok, () => ok.transfers()[0]?.state === "done");
  ok.clearFinished();
  expect(ok.transfers()).toEqual([]);

  // A failed read marks the download as an error with the same mapping.
  const unreadable = createFakeSftpServer({
    readDirErrors: new Map([["/srv/app", "sftp: permission-denied"]]),
  });
  const denied = makeSession(connectWith(unreadable), local, "s3");
  await denied.start();
  await denied.openRemote("/srv/app");
  expect(denied.remoteError()).toBe("Permission denied.");
  denied.dispose();
  session.dispose();
  ok.dispose();
});

test("failed and paused uploads keep their picked file for retry and resume", async () => {
  const server = createFakeSftpServer();
  const base = connectWith(server);
  let failFirst = true;
  let writes = 0;
  let sessionRef: SftpSession | null = null;
  const connector: HostConnector = {
    ...base,
    async sftpWriteChunk(handle, offset, data) {
      writes += 1;
      if (failFirst) {
        failFirst = false;
        throw new Error("sftp: channel-failed");
      }
      if (writes === 2 && sessionRef !== null) sessionRef.pauseAll();
      return base.sftpWriteChunk(handle, offset, data);
    },
  };
  const local = new MemoryLocalFs();
  const session = makeSession(connector, local);
  sessionRef = session;
  await session.start();
  await session.openRemote("/srv/app");
  const bytes = new Uint8Array(40_000).fill(0x37);
  await session.enqueueUploads([
    { name: "big.bin", file: new File([bytes], "big.bin") },
  ]);
  await settle(session, () => session.transfers()[0]?.state === "error");
  // The failure is the transport error, not a lost File ("local-io").
  expect(session.transfers()[0].error).toBe("The SFTP connection is closed.");

  session.retryTransfer(session.transfers()[0].id);
  await settle(session, () => session.conflict() !== null);
  await session.resolveConflict("replace");
  await settle(session, () => session.transfers()[0]?.state === "paused");
  expect(session.transfers()[0].transferred).toBe(16_384);
  session.resumeAll();
  await settle(session, () => session.transfers()[0]?.state === "done");
  expect(server.tree.get("/srv/app/big.bin")?.size).toBe(40_000);
  session.dispose();
});

test("stale directory replies and saturated keep-both names do not corrupt state", async () => {
  const server = createFakeSftpServer();
  const base = connectWith(server);
  let slowPending: Promise<string> | null = null;
  let slowStarted = false;
  const connector: HostConnector = {
    ...base,
    async sftpReadDir(path) {
      if (path === "/srv/app" && slowPending === null) {
        slowStarted = true;
        slowPending = new Promise<string>((resolve) => {
          // Reply only after the newer navigation has already landed.
          setTimeout(() => {
            base.sftpReadDir("/srv/app").then(resolve);
          }, 120);
        });
        return slowPending;
      }
      return base.sftpReadDir(path);
    },
  };
  const local = new MemoryLocalFs();
  const session = makeSession(connector, local);
  await session.start();
  const slow = session.openRemote("/srv/app");
  while (!slowStarted) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await session.openRemote("/srv/app/logs");
  expect(session.remotePath()).toBe("/srv/app/logs");
  await slow;
  // The late /srv/app reply must not replace the newer /srv/app/logs listing.
  expect(session.remotePath()).toBe("/srv/app/logs");
  expect(session.remoteLoading()).toBe(false);

  // Upload conflict with every keep-both candidate already taken fails the row
  // instead of looping between stat and conflict.
  for (let attempt = 1; attempt <= 51; attempt += 1) {
    const label = attempt === 1 ? "dup.txt" : keepBothName("dup.txt", attempt);
    server.putFile(`/srv/app/${label}`, 1);
  }
  await session.openRemote("/srv/app");
  await session.enqueueUploads([fileOf("dup.txt", "new")]);
  await settle(session, () => session.conflict() !== null);
  await session.resolveConflict("keepBoth");
  await settle(
    session,
    () => session.transfers().at(-1)?.state === "error",
  );
  expect(session.transfers().at(-1)?.error).toBe(
    "All keep-both names are taken. Choose another action for this file.",
  );
  session.dispose();
});

test("hostile remote names, deep folders and oversized uploads are bounded", async () => {
  const tree = createFakeSftpServer().tree;
  const fileNode = (size: number) => ({
    dir: false,
    link: false,
    mtime: 1_762_600_000,
    permissions: 0o644,
    size,
    fill: 0x61,
  });
  const dirNode = (mtime: number) => ({
    dir: true,
    link: false,
    mtime,
    permissions: 0o755,
    size: 0,
    fill: 0,
  });
  tree.set("/srv/app/..\\evil.bat", fileNode(4));
  tree.set("/srv/app/c:evil.txt", fileNode(4));
  tree.set("/srv/app/ok.txt", fileNode(4));
  // A folder tree with more subfolders than the 500-folder expansion limit.
  tree.set("/srv/app/many", dirNode(1_762_600_000));
  for (let index = 0; index < 502; index += 1) {
    tree.set(`/srv/app/many/d${index}`, dirNode(1_762_600_000));
  }
  const server = createFakeSftpServer({ tree });
  const local = new MemoryLocalFs({ "/local/seed.txt": "x" });
  const session = makeSession(connectWith(server), local);
  await session.start();
  await session.openRemote("/srv/app");

  // Names with separators or drive colons never become download transfers.
  session.selectRemote("..\\evil.bat");
  session.toggleRemote("c:evil.txt");
  expect(await session.downloadSelected()).toBe(0);
  expect(session.transfers()).toEqual([]);
  expect(local.nodes.has("/local/..\\evil.bat")).toBe(false);
  session.selectRemote("ok.txt");
  expect(await session.downloadSelected()).toBe(1);
  await settle(session, () => session.transfers()[0]?.state === "done");
  expect(session.transfers()[0].localPath).toBe("/local/ok.txt");

  // Folder expansion stops at the folder count limit.
  session.selectRemote("many");
  expect(await session.downloadSelected()).toBe(0);
  expect(session.actionError()).toBe(
    "This folder has too many entries to list or transfer here.",
  );

  // The upload queue bounds total held bytes across all queued picks.
  session.pauseAll();
  const sized = (name: string, size: number): File => {
    const file = new File([], name);
    Object.defineProperty(file, "size", { value: size });
    return file;
  };
  const before = session.transfers().length;
  const queued = await session.enqueueUploads([
    { name: "a.bin", file: sized("a.bin", SFTP_UPLOAD_BYTES_LIMIT) },
    { name: "b.bin", file: sized("b.bin", 1) },
  ]);
  expect(queued).toBe(1);
  expect(session.transfers().length).toBe(before + 1);
  expect(session.actionError()).toBe(
    "The selected files are too large to queue at once (limit 256 MB total).",
  );
  session.dispose();
});
