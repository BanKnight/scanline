// Shared in-memory SFTP server for tests, fixtures and screenshot apps. It
// implements the `HostConnector` SFTP methods over a small virtual tree so the
// SFTP model and panel can run without native SSH. File contents are produced
// on the fly from a deterministic pattern, so large prototype files cost no
// memory; tests may seed entries and inject failures.

import type { HostConnector, SftpEntry } from "./hostConnect";

export interface FakeSftpNode {
  dir: boolean;
  link: boolean;
  /** Seconds since the Unix epoch. */
  mtime: number;
  permissions: number;
  /** File size in bytes (0 for directories). */
  size: number;
  /** Fill byte for generated file contents. */
  fill: number;
  /** Explicit bytes when a test seeds a file; generated from `fill` otherwise. */
  data?: Uint8Array;
}

/** Default tree mirroring the design prototype's `/srv/app`. */
export function defaultSftpTree(): Map<string, FakeSftpNode> {
  const dir = (mtime: number, permissions = 0o755): FakeSftpNode => ({
    dir: true,
    link: false,
    mtime,
    permissions,
    size: 0,
    fill: 0,
  });
  const file = (
    size: number,
    mtime: number,
    permissions = 0o644,
    fill = 0x20,
  ): FakeSftpNode => ({
    dir: false,
    link: false,
    mtime,
    permissions,
    size,
    fill,
  });
  const tree = new Map<string, FakeSftpNode>();
  tree.set("/", dir(1_760_000_000));
  tree.set("/home", dir(1_760_000_000));
  tree.set("/home/deploy", dir(1_760_000_000));
  tree.set("/home/deploy/notes.txt", file(128, 1_760_000_000));
  tree.set("/srv", dir(1_760_000_000));
  tree.set("/srv/app", dir(1_760_000_000));
  tree.set("/srv/app/src", dir(1_760_000_000));
  tree.set("/srv/app/logs", dir(1_760_000_000));
  tree.set("/srv/app/dist.tar.gz", file(19_293_542, 1_762_510_320));
  tree.set("/srv/app/docker-compose.yml", file(1_126, 1_762_301_580));
  tree.set("/srv/app/app.py", file(4_301, 1_762_112_700));
  return tree;
}

/** One recorded SFTP call (tests assert on the sequence). */
export interface FakeSftpCall {
  method: string;
  args: unknown[];
}

export interface FakeSftpOptions {
  /** Virtual tree; defaults to `defaultSftpTree()`. */
  tree?: Map<string, FakeSftpNode>;
  /** Initial directory returned by `sftpOpen` (default `/home/deploy`). */
  home?: string;
  /** Optional hook to log every SFTP method call. */
  onCall?: (call: FakeSftpCall) => void;
  /** Makes `sftpOpen` reject with this message. */
  openError?: string;
  /** Makes `sftpReadDir` reject for the given path (message). */
  readDirErrors?: Map<string, string>;
  /** Makes chunk reads fail once a transfer reaches this many bytes. */
  failReadAfter?: number;
  /** Makes chunk writes fail once a transfer reaches this many bytes. */
  failWriteAfter?: number;
}

export type FakeSftpMethodName =
  | "sftpOpen"
  | "sftpRealpath"
  | "sftpReadDir"
  | "sftpStat"
  | "sftpMkdir"
  | "sftpRmdir"
  | "sftpRemove"
  | "sftpRename"
  | "sftpOpenRead"
  | "sftpReadChunk"
  | "sftpOpenWrite"
  | "sftpWriteChunk"
  | "sftpCloseHandle"
  | "sftpDownloadBegin"
  | "sftpDownloadStep"
  | "sftpDownloadFinish"
  | "close";

export interface FakeSftpServer {
  tree: Map<string, FakeSftpNode>;
  calls: FakeSftpCall[];
  /** Files on the virtual tree at the end (path → byte count). */
  fileSizes(): Record<string, number>;
  /** Writes a virtual file (tests seed upload conflicts/targets). */
  putFile(path: string, size: number, fill?: number): void;
  /** The 16 `HostConnector` SFTP methods plus `close`. */
  sftp: Pick<HostConnector, FakeSftpMethodName>;
}

/** The SFTP subset of `HostConnector` backed by an in-memory tree. */
export function fakeSftpMethods(
  options?: FakeSftpOptions,
): Pick<HostConnector, FakeSftpMethodName> {
  return createFakeSftpServer(options).sftp;
}

/**
 * Base class for fake connectors in fixtures: implements every SFTP method
 * over an in-memory tree; subclasses add `connect`/auth/forward/close.
 */
export class FakeSftpHost {
  protected readonly server = createFakeSftpServer();

  sftpOpen(path: string): Promise<string> {
    return this.server.sftp.sftpOpen(path);
  }

  sftpRealpath(path: string): Promise<string> {
    return this.server.sftp.sftpRealpath(path);
  }

  sftpReadDir(path: string): Promise<string> {
    return this.server.sftp.sftpReadDir(path);
  }

  sftpStat(path: string, follow: boolean): Promise<string> {
    return this.server.sftp.sftpStat(path, follow);
  }

  sftpMkdir(path: string): Promise<void> {
    return this.server.sftp.sftpMkdir(path);
  }

  sftpRmdir(path: string): Promise<void> {
    return this.server.sftp.sftpRmdir(path);
  }

  sftpRemove(path: string): Promise<void> {
    return this.server.sftp.sftpRemove(path);
  }

  sftpRename(from: string, to: string): Promise<void> {
    return this.server.sftp.sftpRename(from, to);
  }

  sftpOpenRead(path: string): Promise<string> {
    return this.server.sftp.sftpOpenRead(path);
  }

  sftpReadChunk(
    handle: string,
    offset: number,
    len: number,
  ): Promise<Uint8Array> {
    return this.server.sftp.sftpReadChunk(handle, offset, len);
  }

  sftpOpenWrite(path: string): Promise<string> {
    return this.server.sftp.sftpOpenWrite(path);
  }

  sftpWriteChunk(
    handle: string,
    offset: number,
    data: Uint8Array,
  ): Promise<void> {
    return this.server.sftp.sftpWriteChunk(handle, offset, data);
  }

  sftpCloseHandle(handle: string): Promise<void> {
    return this.server.sftp.sftpCloseHandle(handle);
  }

  sftpDownloadBegin(
    remotePath: string,
    localDir: string,
    localName: string,
  ): Promise<string> {
    return this.server.sftp.sftpDownloadBegin(remotePath, localDir, localName);
  }

  sftpDownloadStep(handle: string): Promise<number> {
    return this.server.sftp.sftpDownloadStep(handle);
  }

  sftpDownloadFinish(handle: string, replace: boolean): Promise<void> {
    return this.server.sftp.sftpDownloadFinish(handle, replace);
  }

  /** Subclasses call this from `close()` to drop open SFTP handles. */
  protected closeSftp(): void {
    this.server.sftp.close();
  }
}

function parentOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash <= 0 ? "/" : path.slice(0, slash);
}

function normalizeDir(path: string): string {
  const trimmed = path.trim();
  if (!trimmed.startsWith("/")) return "";
  const parts: string[] = [];
  for (const part of trimmed.split("/")) {
    if (part.length === 0 || part === ".") continue;
    if (part === "..") return "";
    parts.push(part);
  }
  return `/${parts.join("/")}`;
}

function sliceNode(node: FakeSftpNode, offset: number, len: number): Uint8Array {
  const end = Math.min(node.size, offset + len);
  const count = Math.max(0, end - offset);
  if (node.data !== undefined) return node.data.slice(offset, end);
  const out = new Uint8Array(count);
  out.fill(node.fill & 0xff);
  return out;
}

interface OpenHandle {
  kind: "read" | "write" | "download";
  path: string;
  size: number;
  offset: number;
  readBytes: number;
  writtenBytes: number;
  filled: number;
  localDir: string;
  localName: string;
}

export function createFakeSftpServer(
  options: FakeSftpOptions = {},
): FakeSftpServer {
  const tree = options.tree ?? defaultSftpTree();
  const home = options.home ?? "/home/deploy";
  const calls: FakeSftpCall[] = [];

  const log = (method: string, ...args: unknown[]) => {
    calls.push({ method, args });
    options.onCall?.({ method, args });
  };

  const requireNode = (path: string): FakeSftpNode => {
    const node = tree.get(path);
    if (node === undefined) throw new Error("sftp: not-found");
    return node;
  };

  const handles = new Map<string, OpenHandle>();
  let handleSeq = 0;
  const nextHandle = (): string => `fh${++handleSeq}`;

  const sftp: FakeSftpServer["sftp"] = {
    async sftpOpen(path: string): Promise<string> {
      log("sftpOpen", path);
      if (options.openError !== undefined) throw new Error(options.openError);
      if (path.length > 0) {
        const target = normalizeDir(path);
        const node = tree.get(target);
        if (node === undefined || !node.dir) throw new Error("sftp: not-found");
        return target;
      }
      return normalizeDir(home) || "/";
    },

    async sftpRealpath(path: string): Promise<string> {
      log("sftpRealpath", path);
      return normalizeDir(path.length > 0 ? path : home) || "/";
    },

    async sftpReadDir(path: string): Promise<string> {
      log("sftpReadDir", path);
      const target = normalizeDir(path);
      const injected = options.readDirErrors?.get(target);
      if (injected !== undefined) throw new Error(injected);
      const node = tree.get(target);
      if (node === undefined) throw new Error("sftp: not-found");
      if (!node.dir) throw new Error("sftp: failed");
      const prefix = target === "/" ? "/" : `${target}/`;
      const entries: SftpEntry[] = [];
      for (const [entryPath, entry] of tree) {
        if (!entryPath.startsWith(prefix)) continue;
        const rest = entryPath.slice(prefix.length);
        if (rest.length === 0 || rest.includes("/")) continue;
        entries.push({
          name: rest,
          size: entry.size,
          permissions: (entry.dir ? 0o040000 : 0o100000) | entry.permissions,
          mtime: entry.mtime,
          dir: entry.dir,
          link: entry.link,
        });
      }
      return JSON.stringify({ path: target, entries });
    },

    async sftpStat(path: string, follow: boolean): Promise<string> {
      log("sftpStat", path, follow);
      const target = normalizeDir(path);
      const node = tree.get(target);
      if (node === undefined) throw new Error("sftp: not-found");
      return JSON.stringify({
        size: node.size,
        permissions: (node.dir ? 0o040000 : 0o100000) | node.permissions,
        uid: 1000,
        gid: 1000,
        mtime: node.mtime,
        atime: node.mtime,
        dir: node.dir,
        link: node.link,
      });
    },

    async sftpMkdir(path: string): Promise<void> {
      log("sftpMkdir", path);
      const target = normalizeDir(path);
      if (tree.has(target)) throw new Error("sftp: exists");
      const parent = tree.get(parentOf(target));
      if (parent === undefined || !parent.dir) throw new Error("sftp: not-found");
      tree.set(target, {
        dir: true,
        link: false,
        mtime: 1_760_000_000,
        permissions: 0o755,
        size: 0,
        fill: 0,
      });
    },

    async sftpRmdir(path: string): Promise<void> {
      log("sftpRmdir", path);
      const target = normalizeDir(path);
      const node = requireNode(target);
      if (!node.dir) throw new Error("sftp: failed");
      const prefix = target === "/" ? "/" : `${target}/`;
      for (const key of tree.keys()) {
        if (key.startsWith(prefix)) throw new Error("sftp: failed");
      }
      tree.delete(target);
    },

    async sftpRemove(path: string): Promise<void> {
      log("sftpRemove", path);
      const target = normalizeDir(path);
      const node = requireNode(target);
      if (node.dir) throw new Error("sftp: is-directory");
      tree.delete(target);
    },

    async sftpRename(from: string, to: string): Promise<void> {
      log("sftpRename", from, to);
      const source = normalizeDir(from);
      const dest = normalizeDir(to);
      const node = requireNode(source);
      if (tree.has(dest)) throw new Error("sftp: exists");
      const prefix = source === "/" ? "/" : `${source}/`;
      const moved: Array<[string, string, FakeSftpNode]> = [];
      for (const [key, value] of tree) {
        if (key === source) {
          moved.push([key, dest, value]);
        } else if (key.startsWith(prefix)) {
          moved.push([key, `${dest}${key.slice(source.length)}`, value]);
        }
      }
      for (const [key] of moved) tree.delete(key);
      for (const [, mapped, value] of moved) tree.set(mapped, value);
      void node;
    },

    async sftpOpenRead(path: string): Promise<string> {
      log("sftpOpenRead", path);
      const target = normalizeDir(path);
      const node = requireNode(target);
      if (node.dir) throw new Error("sftp: is-directory");
      const handle = nextHandle();
      handles.set(handle, {
        kind: "read",
        path: target,
        size: node.size,
        offset: 0,
        readBytes: 0,
        writtenBytes: 0,
        filled: 0,
        localDir: "",
        localName: "",
      });
      return JSON.stringify({ handle, size: node.size });
    },

    async sftpReadChunk(
      handle: string,
      offset: number,
      len: number,
    ): Promise<Uint8Array> {
      log("sftpReadChunk", handle, offset, len);
      const entry = handles.get(handle);
      if (entry === undefined) throw new Error("sftp: invalid-handle");
      if (offset < 0 || len < 0 || len > 64 * 1024) {
        throw new Error("sftp: out-of-range");
      }
      const node = tree.get(entry.path);
      if (node === undefined) throw new Error("sftp: not-found");
      const chunk =
        offset >= node.size ? new Uint8Array() : sliceNode(node, offset, len);
      entry.offset = offset + chunk.length;
      entry.readBytes += chunk.length;
      if (
        options.failReadAfter !== undefined &&
        entry.readBytes > options.failReadAfter
      ) {
        throw new Error("sftp: channel-failed");
      }
      return chunk;
    },

    async sftpOpenWrite(path: string): Promise<string> {
      log("sftpOpenWrite", path);
      const target = normalizeDir(path);
      const parent = tree.get(parentOf(target));
      if (parent === undefined || !parent.dir) throw new Error("sftp: not-found");
      const handle = nextHandle();
      handles.set(handle, {
        kind: "write",
        path: target,
        size: 0,
        offset: 0,
        readBytes: 0,
        writtenBytes: 0,
        filled: 0,
        localDir: "",
        localName: "",
      });
      return handle;
    },

    async sftpWriteChunk(
      handle: string,
      offset: number,
      data: Uint8Array,
    ): Promise<void> {
      log("sftpWriteChunk", handle, offset, data.length);
      const entry = handles.get(handle);
      if (entry === undefined || entry.kind !== "write") {
        throw new Error("sftp: invalid-handle");
      }
      if (offset < 0 || data.length > 16 * 1024) {
        throw new Error("sftp: out-of-range");
      }
      entry.writtenBytes += data.length;
      if (
        options.failWriteAfter !== undefined &&
        entry.writtenBytes > options.failWriteAfter
      ) {
        throw new Error("sftp: channel-failed");
      }
      entry.size = Math.max(entry.size, offset + data.length);
    },

    async sftpCloseHandle(handle: string): Promise<void> {
      log("sftpCloseHandle", handle);
      const entry = handles.get(handle);
      if (entry === undefined) return;
      handles.delete(handle);
      if (entry.kind === "write") {
        const previous = tree.get(entry.path);
        tree.set(entry.path, {
          dir: false,
          link: false,
          mtime: 1_762_600_000,
          permissions: previous?.permissions ?? 0o644,
          size: entry.size,
          fill: 0x41,
        });
      }
    },

    async sftpDownloadBegin(
      remotePath: string,
      localDir: string,
      localName: string,
    ): Promise<string> {
      log("sftpDownloadBegin", remotePath, localDir, localName);
      const target = normalizeDir(remotePath);
      const node = requireNode(target);
      if (node.dir) throw new Error("sftp: is-directory");
      const handle = nextHandle();
      handles.set(handle, {
        kind: "download",
        path: target,
        size: node.size,
        offset: 0,
        readBytes: 0,
        writtenBytes: 0,
        filled: 0,
        localDir,
        localName,
      });
      return JSON.stringify({ handle, size: node.size });
    },

    async sftpDownloadStep(handle: string): Promise<number> {
      log("sftpDownloadStep", handle);
      const entry = handles.get(handle);
      if (entry === undefined || entry.kind !== "download") {
        throw new Error("sftp: invalid-handle");
      }
      const remaining = entry.size - entry.filled;
      if (remaining <= 0) return 0;
      const written = Math.min(remaining, 64 * 1024);
      entry.filled += written;
      entry.writtenBytes += written;
      if (
        options.failReadAfter !== undefined &&
        entry.writtenBytes > options.failReadAfter
      ) {
        throw new Error("sftp: channel-failed");
      }
      return written;
    },

    async sftpDownloadFinish(
      handle: string,
      replace: boolean,
    ): Promise<void> {
      log("sftpDownloadFinish", handle, replace);
      const entry = handles.get(handle);
      if (entry === undefined || entry.kind !== "download") {
        throw new Error("sftp: invalid-handle");
      }
      const dest = `${entry.localDir.replace(/\/$/, "")}/${entry.localName}`;
      if (tree.has(dest) && !replace) {
        handles.delete(handle);
        throw new Error("sftp: exists");
      }
      const source = tree.get(entry.path);
      tree.set(dest, {
        dir: false,
        link: false,
        mtime: 1_762_600_000,
        permissions: 0o644,
        size: entry.writtenBytes,
        fill: source?.fill ?? 0x41,
      });
      handles.delete(handle);
    },

    close(): void {
      log("close");
      handles.clear();
    },
  };

  return {
    tree,
    calls,
    fileSizes() {
      const out: Record<string, number> = {};
      for (const [path, node] of tree) {
        if (!node.dir) out[path] = node.size;
      }
      return out;
    },
    putFile(path: string, size: number, fill = 0x41) {
      const target = normalizeDir(path);
      const ancestors = target.split("/").filter((part) => part.length > 0);
      let current = "";
      for (let index = 0; index < ancestors.length - 1; index += 1) {
        current += `/${ancestors[index]}`;
        if (!tree.has(current)) {
          tree.set(current, {
            dir: true,
            link: false,
            mtime: 1_760_000_000,
            permissions: 0o755,
            size: 0,
            fill: 0,
          });
        }
      }
      tree.set(target, {
        dir: false,
        link: false,
        mtime: 1_762_600_000,
        permissions: 0o644,
        size,
        fill,
      });
    },
    sftp,
  };
}
