// SSH connection seam for the host library (feature 26). The workspace owns
// the trust decisions (host-key approval, credential prompts, audit); a
// `HostConnector` is the transport side: key exchange, host-key decision,
// authentication and handing the connected client to a terminal session.
// Native builds use `NativeHostConnector` (Rust `SshClient` over russh); tests
// inject a deterministic fake.

import { platform } from "nsh";
import { SshClient } from "scanline-native";

import { SshTransport, type TerminalTransport } from "./transport";

/** Server host key observed during key exchange (before trust is decided). */
export interface HostKeyInfo {
  algorithm: string;
  fingerprint: string;
}

/** Result of starting one forwarding rule (`startForward` JSON). */
export interface ForwardStartInfo {
  id: string;
  /** Actual listen address, e.g. `127.0.0.1:8080` (port may be ephemeral). */
  bind: string;
  port: number;
}

/** Byte counters of one active forwarding rule. */
export interface ForwardStatsEntry {
  id: string;
  up: number;
  down: number;
}

/**
 * One remote SFTP directory listing parsed from the native JSON reply.
 * `path` is the server's resolved absolute directory path.
 */
export interface SftpListing {
  path: string;
  entries: SftpEntry[];
}

/** One entry of a remote directory as returned by the SFTP subsystem. */
export interface SftpEntry {
  name: string;
  size: number;
  permissions: number;
  mtime: number;
  dir: boolean;
  link: boolean;
}

/** Metadata of one remote path (`sftp_stat` JSON). */
export interface SftpStat {
  size: number;
  permissions: number;
  uid: number;
  gid: number;
  mtime: number;
  atime: number;
  dir: boolean;
  link: boolean;
}

/** Result of opening a read handle (`sftp_open_read`/`sftp_download_begin` JSON). */
export interface SftpReadHandle {
  handle: string;
  size: number;
}

export interface HostConnector {
  /**
   * Opens the connection and resolves once the server presented its host key;
   * the handshake stays paused until `decideHostKey`.
   */
  connect(address: string, port: number): Promise<HostKeyInfo>;
  /** Accepts (completes the handshake) or rejects (closes) the host key. */
  decideHostKey(accept: boolean): Promise<boolean>;
  authenticateKey(username: string, secret: string): Promise<void>;
  authenticatePassword(username: string, password: string): Promise<void>;
  /** Signs in with whichever identity the local ssh-agent offers. */
  authenticateAgent(username: string): Promise<void>;
  /** Transport for the shell channel, sharing this connection's client. */
  transport(): TerminalTransport;
  /** Starts one port-forwarding rule (feature 26; authenticated SSH only). */
  startForward(
    id: string,
    kind: string,
    bindHost: string,
    bindPort: number,
    targetHost: string,
    targetPort: number,
  ): Promise<string>;
  /** Stops one forwarding rule by id; resolves once removed. */
  stopForward(id: string): Promise<void>;
  /** Active rules and byte counters as JSON (`ForwardStatsEntry[]`). */
  forwardStats(): string;
  /** Opens the SFTP subsystem (once) and resolves the initial directory. */
  sftpOpen(path: string): Promise<string>;
  /** Resolves `path` on the server (`"."` when empty) to an absolute path. */
  sftpRealpath(path: string): Promise<string>;
  /** Lists one remote directory as JSON (`SftpListing`). */
  sftpReadDir(path: string): Promise<string>;
  /** Stats a remote path (follows symlinks when `follow` is true) as JSON. */
  sftpStat(path: string, follow: boolean): Promise<string>;
  /** Creates one remote directory. */
  sftpMkdir(path: string): Promise<void>;
  /** Removes one empty remote directory. */
  sftpRmdir(path: string): Promise<void>;
  /** Removes one remote file. */
  sftpRemove(path: string): Promise<void>;
  /** Renames one remote path. */
  sftpRename(from: string, to: string): Promise<void>;
  /** Opens a remote file read-only; resolves with JSON `SftpReadHandle`. */
  sftpOpenRead(path: string): Promise<string>;
  /** Reads up to `len` bytes at `offset`; empty at end of file. */
  sftpReadChunk(handle: string, offset: number, len: number): Promise<Uint8Array>;
  /** Creates or truncates a remote file for writing; resolves with the handle id. */
  sftpOpenWrite(path: string): Promise<string>;
  /** Writes one chunk (at most 16 KiB) at `offset` to a write handle. */
  sftpWriteChunk(handle: string, offset: number, data: Uint8Array): Promise<void>;
  /** Closes an open remote handle (unknown handles resolve). */
  sftpCloseHandle(handle: string): Promise<void>;
  /** Starts a download into `local_dir/local_name` (private temp file). */
  sftpDownloadBegin(
    remotePath: string,
    localDir: string,
    localName: string,
  ): Promise<string>;
  /** Downloads one chunk (64 KiB); resolves with the written byte count. */
  sftpDownloadStep(handle: string): Promise<number>;
  /** Finishes a download: syncs temp file and moves it into place. */
  sftpDownloadFinish(handle: string, replace: boolean): Promise<void>;
  /** Closes the connection when no session took it over. */
  close(): void;
}

/** One connection attempt; `null` when SSH is unavailable. */
export type HostConnectorFactory = () => HostConnector | null;

/** Credential the global overlay asks for right before connecting. */
export type HostCredentialKind = "password" | "passphrase";

export interface HostCredentialRequest {
  hostId: string;
  hostName: string;
  username: string;
  address: string;
  port: number;
  kind: HostCredentialKind;
  /** Localized error from a previous attempt (e.g. wrong passphrase). */
  error: string;
}

function parseHostKey(json: string): HostKeyInfo {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("host key response is malformed");
  }
  if (typeof raw !== "object" || raw === null) {
    throw new Error("host key response is malformed");
  }
  const record = raw as Record<string, unknown>;
  if (
    typeof record.algorithm !== "string" ||
    typeof record.fingerprint !== "string" ||
    record.algorithm.length === 0 ||
    record.fingerprint.length === 0
  ) {
    throw new Error("host key response is malformed");
  }
  return {
    algorithm: record.algorithm,
    fingerprint: record.fingerprint,
  };
}

class NativeHostConnector implements HostConnector {
  private readonly client = new SshClient();
  private handedOver = false;

  async connect(address: string, port: number): Promise<HostKeyInfo> {
    return parseHostKey(await this.client.connect(address, port));
  }

  decideHostKey(accept: boolean): Promise<boolean> {
    return this.client.decideHostKey(accept);
  }

  authenticateKey(username: string, secret: string): Promise<void> {
    return this.client.authenticateKey(username, secret);
  }

  authenticatePassword(username: string, password: string): Promise<void> {
    return this.client.authenticatePassword(username, password);
  }

  authenticateAgent(username: string): Promise<void> {
    return this.client.authenticateAgent(username);
  }

  transport(): TerminalTransport {
    this.handedOver = true;
    return new SshTransport(this.client);
  }

  startForward(
    id: string,
    kind: string,
    bindHost: string,
    bindPort: number,
    targetHost: string,
    targetPort: number,
  ): Promise<string> {
    return this.client.startForward(
      id,
      kind,
      bindHost,
      bindPort,
      targetHost,
      targetPort,
    );
  }

  stopForward(id: string): Promise<void> {
    return this.client.stopForward(id);
  }

  forwardStats(): string {
    return this.client.forwardStats();
  }

  sftpOpen(path: string): Promise<string> {
    return this.client.sftpOpen(path);
  }

  sftpRealpath(path: string): Promise<string> {
    return this.client.sftpRealpath(path);
  }

  sftpReadDir(path: string): Promise<string> {
    return this.client.sftpReadDir(path);
  }

  sftpStat(path: string, follow: boolean): Promise<string> {
    return this.client.sftpStat(path, follow);
  }

  sftpMkdir(path: string): Promise<void> {
    return this.client.sftpMkdir(path);
  }

  sftpRmdir(path: string): Promise<void> {
    return this.client.sftpRmdir(path);
  }

  sftpRemove(path: string): Promise<void> {
    return this.client.sftpRemove(path);
  }

  sftpRename(from: string, to: string): Promise<void> {
    return this.client.sftpRename(from, to);
  }

  sftpOpenRead(path: string): Promise<string> {
    return this.client.sftpOpenRead(path);
  }

  sftpReadChunk(
    handle: string,
    offset: number,
    len: number,
  ): Promise<Uint8Array> {
    return this.client.sftpReadChunk(handle, offset, len);
  }

  sftpOpenWrite(path: string): Promise<string> {
    return this.client.sftpOpenWrite(path);
  }

  sftpWriteChunk(
    handle: string,
    offset: number,
    data: Uint8Array,
  ): Promise<void> {
    return this.client.sftpWriteChunk(handle, offset, data);
  }

  sftpCloseHandle(handle: string): Promise<void> {
    return this.client.sftpCloseHandle(handle);
  }

  sftpDownloadBegin(
    remotePath: string,
    localDir: string,
    localName: string,
  ): Promise<string> {
    return this.client.sftpDownloadBegin(remotePath, localDir, localName);
  }

  sftpDownloadStep(handle: string): Promise<number> {
    return this.client.sftpDownloadStep(handle);
  }

  sftpDownloadFinish(handle: string, replace: boolean): Promise<void> {
    return this.client.sftpDownloadFinish(handle, replace);
  }

  close(): void {
    if (!this.handedOver) this.client.close();
  }
}

/** Parses the `startForward` JSON reply; throws on malformed input. */
export function parseForwardStart(json: string): ForwardStartInfo {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("forward response is malformed");
  }
  if (typeof raw !== "object" || raw === null) {
    throw new Error("forward response is malformed");
  }
  const record = raw as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    record.id.length === 0 ||
    typeof record.bind !== "string" ||
    typeof record.port !== "number" ||
    !Number.isInteger(record.port)
  ) {
    throw new Error("forward response is malformed");
  }
  return { id: record.id, bind: record.bind, port: record.port };
}

/** Parses `forwardStats()` JSON defensively; invalid entries are dropped. */
export function parseForwardStats(json: string): ForwardStatsEntry[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const entries: ForwardStatsEntry[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (
      typeof record.id !== "string" ||
      typeof record.up !== "number" ||
      typeof record.down !== "number" ||
      !Number.isFinite(record.up) ||
      !Number.isFinite(record.down)
    ) {
      continue;
    }
    entries.push({
      id: record.id,
      up: Math.max(0, record.up),
      down: Math.max(0, record.down),
    });
  }
  return entries;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonRecord(json: string, label: string): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error(`${label} is malformed`);
  }
  if (!isRecord(raw)) throw new Error(`${label} is malformed`);
  return raw;
}

/** Parses the `sftp_read_dir` JSON reply; throws on malformed input. */
export function parseSftpListing(json: string): SftpListing {
  const record = parseJsonRecord(json, "sftp listing");
  if (typeof record.path !== "string" || !Array.isArray(record.entries)) {
    throw new Error("sftp listing is malformed");
  }
  const entries: SftpEntry[] = [];
  for (const item of record.entries) {
    if (!isRecord(item)) continue;
    if (
      typeof item.name !== "string" ||
      item.name.length === 0 ||
      item.name.length > 255 ||
      /[\u0000-\u001f\u007f-\u009f]/.test(item.name) ||
      typeof item.size !== "number" ||
      !Number.isFinite(item.size) ||
      typeof item.permissions !== "number" ||
      !Number.isFinite(item.permissions) ||
      typeof item.mtime !== "number" ||
      !Number.isFinite(item.mtime) ||
      typeof item.dir !== "boolean" ||
      typeof item.link !== "boolean"
    ) {
      continue;
    }
    entries.push({
      name: item.name,
      size: Math.max(0, Math.floor(item.size)),
      permissions: Math.max(0, Math.floor(item.permissions)),
      mtime: Math.max(0, Math.floor(item.mtime)),
      dir: item.dir,
      link: item.link,
    });
  }
  return { path: record.path, entries };
}

/** Parses the `sftp_stat` JSON reply; throws on malformed input. */
export function parseSftpStat(json: string): SftpStat {
  const record = parseJsonRecord(json, "sftp stat");
  const num = (key: string): number => {
    const value = record[key];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error("sftp stat is malformed");
    }
    return Math.max(0, Math.floor(value));
  };
  if (typeof record.dir !== "boolean" || typeof record.link !== "boolean") {
    throw new Error("sftp stat is malformed");
  }
  return {
    size: num("size"),
    permissions: num("permissions"),
    uid: num("uid"),
    gid: num("gid"),
    mtime: num("mtime"),
    atime: num("atime"),
    dir: record.dir,
    link: record.link,
  };
}

/** Parses the `sftp_open_read`/`sftp_download_begin` JSON reply. */
export function parseSftpReadHandle(json: string): SftpReadHandle {
  const record = parseJsonRecord(json, "sftp handle");
  if (
    typeof record.handle !== "string" ||
    record.handle.length === 0 ||
    typeof record.size !== "number" ||
    !Number.isFinite(record.size)
  ) {
    throw new Error("sftp handle is malformed");
  }
  return { handle: record.handle, size: Math.max(0, Math.floor(record.size)) };
}

/** Native SSH connections exist on every target except the browser shell. */
export function canConnectNative(): boolean {
  return platform.os !== "web";
}

/** Native SSH connector factory. */
export function createNativeHostConnector(): HostConnector {
  return new NativeHostConnector();
}
