// SFTP file session model (feature 26; design spec §6.1): remote directory
// browsing, selection, a bounded transfer queue (upload/download) with
// pause/resume/cancel/retry, same-name conflict resolution (replace / keep
// both / skip, applied to all), and an optional local pane for the dual-pane
// layout. The workspace hands over the authenticated connector; credentials
// never live here. Native builds use `SftpLocalFs` over `fs/promises` and the
// system file dialog/picker; tests inject an in-memory local filesystem.

import fs from "fs/promises";
import { Picker, platform, signal } from "nsh";
import {
  FileDialog,
  isAvailable as desktopAvailable,
  revealPath,
} from "nsh/desktop";
import { t, type TranslationKey } from "nsh/i18n";
import { join } from "path";

import {
  parseSftpListing,
  parseSftpReadHandle,
  parseSftpStat,
  type HostConnector,
} from "./hostConnect";
import { sanitizeInlineText } from "./safeText";

/** Connection state of one SFTP session. */
export type SftpStatus = "connected" | "disconnected";

/** One entry of the remote pane's current directory. */
export interface SftpRemoteEntry {
  name: string;
  size: number;
  permissions: number;
  /** Seconds since the Unix epoch. */
  mtime: number;
  dir: boolean;
  link: boolean;
}

/** Local pane file entry (the optional dual-pane layout). */
export interface SftpLocalEntry {
  name: string;
  size: number;
  mtimeMs: number;
  dir: boolean;
}

/** One row of the transfer queue. */
export interface SftpTransfer {
  id: string;
  direction: "upload" | "download";
  /** Display source name (file or folder). */
  name: string;
  /** Remote side's path (directory for uploads, full file path for downloads). */
  remotePath: string;
  /** Local side's path (directory for uploads, full file path for downloads). */
  localPath: string;
  /** Bytes planned (0 while unknown). */
  total: number;
  /** Bytes already transferred. */
  transferred: number;
  /** Whether the target already existed and should be overwritten. */
  replace: boolean;
  state:
    | "queued"
    | "active"
    | "paused"
    | "error"
    | "done"
    | "cancelled";
  /** Localized failure text when state is `error`. */
  error: string;
}

/** Pending same-name conflict question for one queued transfer. */
export interface SftpConflict {
  transferId: string;
  /** Sanitized display name of the remote file (or local file for upload). */
  name: string;
  /** The existing destination path shown to the user. */
  destination: string;
  direction: "upload" | "download";
}

export type SftpConflictChoice = "replace" | "keepBoth" | "skip";

/** A picked local file with its bytes loaded in memory (picker path). */
export interface SftpPickedUpload {
  name: string;
  file: File;
}

/**
 * Local side of an SFTP session (design spec §6.1). The native build wraps
 * `fs/promises` plus the system file dialog/picker; tests inject a fake so
 * local browsing, uploads and downloads run without touching disk.
 */
export interface SftpLocalFs {
  /** Whether local browsing is available in this environment. */
  available(): boolean;
  /** Opens the local pane's initial directory (may be "" when unavailable). */
  initialDir(): Promise<string>;
  /** Lists one local directory. */
  list(dir: string): Promise<SftpLocalEntry[]>;
  /** Resolves an entry name inside `dir` to a path. */
  resolve(dir: string, name: string): string;
  /** Reads one local file's bytes (bounded to `SFTP_LOCAL_READ_MAX`). */
  readFile(path: string): Promise<Uint8Array>;
  /** Whether a local path exists (file or directory). */
  exists(path: string): Promise<boolean>;
  /** Picks local files to upload, with their bytes when readable. */
  pickUpload(): Promise<SftpPickedUpload[]>;
  /** Picks one local directory for the local pane (null when cancelled). */
  pickLocalDir(): Promise<string | null>;
  /** Chooses a local destination directory for downloads. */
  pickDownloadDir(): Promise<string | null>;
  /** Writes a finished download's bytes (fallback path; reports `sftp: exists`). */
  writeFile(path: string, bytes: Uint8Array, replace: boolean): Promise<void>;
  /** Shows or opens a finished local download (best effort). */
  reveal(path: string): Promise<void>;
}

/** Largest single local file read for an upload (matches the fs/promises cap). */
export const SFTP_LOCAL_READ_MAX = 64 * 1024 * 1024;
/** Largest upload queue accepted in one action. */
export const SFTP_UPLOAD_LIMIT = 100;
/** Total upload bytes held in memory by the queue at once (bounds picks). */
export const SFTP_UPLOAD_BYTES_LIMIT = 256 * 1024 * 1024;
/** Bytes written per remote chunk (Rust MAX_WRITE_CHUNK). */
export const SFTP_WRITE_CHUNK = 16 * 1024;
/** Bytes read per remote chunk (Rust MAX_READ). */
export const SFTP_READ_CHUNK = 64 * 1024;
/** Transfers kept in the queue at once (oldest are dropped beyond this). */
export const SFTP_QUEUE_LIMIT = 200;
/** Files a folder download may expand into (bounded). */
const SFTP_FOLDER_FILES_LIMIT = 200;
/** Folders a folder download may walk (bounded). */
const SFTP_FOLDER_DIRS_LIMIT = 500;

/** Native local filesystem adapter (desktop + mobile pickers). */
export class NativeSftpLocalFs implements SftpLocalFs {
  available(): boolean {
    return desktopAvailable || (process.dataDir ?? "").length > 0;
  }

  async initialDir(): Promise<string> {
    const dataDir = process.dataDir;
    return dataDir !== null && dataDir.length > 0 ? dataDir : "";
  }

  async list(dir: string): Promise<SftpLocalEntry[]> {
    const dirents = await fs.readdir(dir, { withFileTypes: true });
    const rows: SftpLocalEntry[] = [];
    for (const dirent of dirents) {
      if (dirent.name.startsWith(".")) continue;
      let size = 0;
      let mtimeMs = 0;
      try {
        const stats = await fs.lstat(join(dir, dirent.name));
        size = stats.size;
        mtimeMs = stats.mtimeMs;
      } catch {
        continue;
      }
      rows.push({
        name: dirent.name,
        size,
        mtimeMs,
        dir: dirent.isDirectory(),
      });
    }
    rows.sort((a, b) => {
      if (a.dir !== b.dir) return a.dir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return rows;
  }

  resolve(dir: string, name: string): string {
    return join(dir, name);
  }

  async readFile(path: string): Promise<Uint8Array> {
    return fs.readFile(path);
  }

  async exists(path: string): Promise<boolean> {
    return fs.exists(path);
  }

  async pickUpload(): Promise<SftpPickedUpload[]> {
    if (desktopAvailable) {
      const paths = await FileDialog.openFiles({});
      const picked: SftpPickedUpload[] = [];
      let total = 0;
      for (const path of paths.slice(0, SFTP_UPLOAD_LIMIT)) {
        const name = path.replace(/\\/g, "/").split("/").pop() ?? "";
        if (name.length === 0) continue;
        const stats = await fs.stat(path);
        if (!stats.isFile()) continue;
        if (stats.size > SFTP_LOCAL_READ_MAX) {
          throw new Error("sftp: too-large");
        }
        if (total + stats.size > SFTP_UPLOAD_BYTES_LIMIT) {
          throw new Error("sftp: too-large");
        }
        const bytes = await fs.readFile(path);
        total += bytes.length;
        picked.push({ name, file: new File([bytes], name) });
      }
      return picked;
    }
    const result = await Picker.pickFiles({
      multiple: true,
      limit: SFTP_UPLOAD_LIMIT,
      maxSize: SFTP_LOCAL_READ_MAX,
    });
    const picked: SftpPickedUpload[] = [];
    let total = 0;
    for (const item of result.slice(0, SFTP_UPLOAD_LIMIT)) {
      if (item.status === "tooLarge") throw new Error("sftp: too-large");
      if (item.status !== "read" || item.file === null) continue;
      if (total + item.file.size > SFTP_UPLOAD_BYTES_LIMIT) {
        throw new Error("sftp: too-large");
      }
      total += item.file.size;
      picked.push({ name: item.name, file: item.file });
    }
    return picked;
  }

  async pickLocalDir(): Promise<string | null> {
    if (!desktopAvailable) return null;
    try {
      return await FileDialog.openFolder({});
    } catch {
      return null;
    }
  }

  async pickDownloadDir(): Promise<string | null> {
    if (desktopAvailable) {
      try {
        return await FileDialog.openFolder({});
      } catch {
        return null;
      }
    }
    const dataDir = process.dataDir;
    return dataDir !== null && dataDir.length > 0 ? dataDir : null;
  }

  async writeFile(
    path: string,
    bytes: Uint8Array,
    replace: boolean,
  ): Promise<void> {
    if (!replace && (await fs.exists(path))) throw new Error("sftp: exists");
    await fs.writeFile(path, bytes);
  }

  async reveal(path: string): Promise<void> {
    if (!desktopAvailable) return;
    try {
      await revealPath(path);
    } catch {
      // Best effort: revealing is a convenience.
    }
  }
}

export interface SftpHostInfo {
  id: string;
  name: string;
  address: string;
  port: number;
  username: string;
}

export interface SftpSessionOptions {
  id: string;
  connector: HostConnector;
  host: SftpHostInfo;
  /** Local filesystem seam; defaults to the native adapter. */
  localFs?: SftpLocalFs;
  /** Initial remote path; empty resolves the server's home directory. */
  initialPath?: string;
}

/** Formats a byte count for the file list and queue (`18.4 MB`, `1.1 KB`). */
export function formatFileSize(bytes: number): string {
  const value = Number.isFinite(bytes) ? Math.max(0, Math.floor(bytes)) : 0;
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let scaled = value / 1024;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  const rounded =
    scaled >= 100 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
  return `${rounded} ${units[unit]}`;
}

/** Formats a permission bitmask as `drwxr-xr-x` (Unix st_mode). */
export function formatPermissions(
  permissions: number,
  dir: boolean,
  link: boolean,
): string {
  const mode = permissions & 0o7777;
  const prefix = link ? "l" : dir ? "d" : "-";
  const bit = (value: number, mask: number, char: string): string =>
    (value & mask) !== 0 ? char : "-";
  return (
    prefix +
    bit(mode, 0o400, "r") +
    bit(mode, 0o200, "w") +
    bit(mode, 0o100, "x") +
    bit(mode, 0o040, "r") +
    bit(mode, 0o020, "w") +
    bit(mode, 0o010, "x") +
    bit(mode, 0o004, "r") +
    bit(mode, 0o002, "w") +
    bit(mode, 0o001, "x")
  );
}

/** Formats a timestamp as `MM-DD HH:MM` (design prototype file table). */
export function formatFileTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const date = new Date(seconds * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Formats a millisecond timestamp like `formatFileTime`. */
export function formatFileTimeMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  return formatFileTime(Math.floor(ms / 1000));
}

/** Joins a remote directory and one child name (single segment, no `.`/`..`). */
export function joinRemote(dir: string, name: string): string {
  const base = dir.endsWith("/") ? dir.slice(0, -1) : dir;
  return `${base}/${name}`;
}

/** Returns a safe single-segment name for conflict copies (`a (2).txt`). */
export function keepBothName(name: string, attempt: number): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  return `${stem} (${attempt})${ext}`;
}

/** Maps a Rust/transport error message to a localized SFTP error string. */
export function sftpErrorText(cause: unknown): string {
  const message =
    cause instanceof Error
      ? cause.message
      : typeof cause === "string"
        ? cause
        : "";
  const detail = sanitizeInlineText(message).trim();
  const key: TranslationKey | null = detail.startsWith("sftp: not-found")
    ? "sftp.errNotFound"
    : detail.startsWith("sftp: permission-denied")
      ? "sftp.errPermission"
      : detail.startsWith("sftp: unsupported") ||
          detail.startsWith("sftp: subsystem-unavailable") ||
          detail.startsWith("sftp: unsupported-version")
        ? "sftp.errUnsupported"
        : detail.startsWith("sftp: exists")
          ? "sftp.errExists"
          : detail.startsWith("sftp: is-directory")
            ? "sftp.errIsDirectory"
            : detail.startsWith("sftp: closed") ||
                detail.startsWith("sftp: channel-failed") ||
                detail.startsWith("sftp: not-authenticated")
              ? "sftp.errClosed"
              : detail.startsWith("sftp: timeout")
                ? "sftp.errTimeout"
                : detail.startsWith("sftp: too-many-handles")
                  ? "sftp.errTooManyHandles"
                  : detail.startsWith("sftp: too-many-entries")
                    ? "sftp.errTooManyEntries"
                    : detail.startsWith("sftp: too-large")
                      ? "sftp.errTooLarge"
                    : detail.startsWith("sftp: invalid-") ||
                        detail.startsWith("sftp: out-of-range")
                      ? "sftp.errInvalid"
                      : detail.startsWith("sftp: local-io")
                        ? "sftp.errLocalIo"
                        : detail.length > 0 && !detail.startsWith("sftp:")
                          ? "sftp.errGeneric"
                          : "sftp.errFailed";
  if (key === "sftp.errGeneric") {
    return t("sftp.errGeneric", { error: detail });
  }
  return t(key);
}

function sortRemoteEntries(entries: SftpRemoteEntry[]): SftpRemoteEntry[] {
  return [...entries].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

function sanitizeEntryName(name: string): string {
  return sanitizeInlineText(name);
}

/**
 * Live state of one SFTP file session (feature 26; design spec §6.1): the
 * remote pane's directory and selection, an optional local pane (dual-pane
 * layout), the transfer queue and conflict prompts. Owns the authenticated
 * connector until `dispose`. Credentials never live here.
 */
export class SftpSession {
  readonly id: string;
  readonly hostId: string;
  readonly host: SftpHostInfo;

  readonly status = signal<SftpStatus>("connected");
  /** Server's home/initial directory once `start()` resolves ("" before). */
  readonly homeDir = signal("");
  readonly remotePath = signal("/");
  readonly remoteEntries = signal<SftpRemoteEntry[]>([]);
  /** Selected remote entry names (single or multi). */
  readonly remoteSelected = signal<string[]>([]);
  /** True while the remote directory is loading or refreshing. */
  readonly remoteLoading = signal(false);
  readonly remoteError = signal("");
  /** Round-trip latency of the last directory listing (ms; 0 when unknown). */
  readonly latencyMs = signal(0);

  /** Local pane state (dual-pane layout; "" when local fs unavailable). */
  readonly localPath = signal("");
  readonly localEntries = signal<SftpLocalEntry[]>([]);
  readonly localSelected = signal<string[]>([]);
  readonly localLoading = signal(false);
  readonly localError = signal("");
  readonly localAvailable = signal(false);

  /** Transfer queue (oldest first; newest appended). */
  readonly transfers = signal<SftpTransfer[]>([]);
  /** Pending same-name conflict question; null when none. */
  readonly conflict = signal<SftpConflict | null>(null);
  /** Last top-level action error (e.g. picker failed); empty when none. */
  readonly actionError = signal("");

  private readonly connector: HostConnector;
  private readonly localFs: SftpLocalFs;
  private readonly initialPath: string;
  private seq = 0;
  private started = false;
  private disposed = false;
  private connectorClosed = false;
  private paused = false;
  private pumping = false;
  /** When set, every remaining conflict is answered with this choice. */
  private applyAllChoice: SftpConflictChoice | null = null;
  /** Open native download handles per transfer id (for cancellation). */
  private readonly downloadHandles = new Map<string, string>();
  /** Picked upload files held in memory until their transfer finishes. */
  private readonly uploadBytes = new Map<string, File>();
  /** Monotonic tokens so a slow directory response never overwrites a newer one. */
  private remoteGeneration = 0;
  private localGeneration = 0;

  constructor(options: SftpSessionOptions) {
    this.id = options.id;
    this.connector = options.connector;
    this.host = options.host;
    this.hostId = options.host.id;
    this.localFs = options.localFs ?? new NativeSftpLocalFs();
    this.initialPath = options.initialPath ?? "";
  }

  /** Display title for the tab, title bar and app bar. */
  title(): string {
    const name = sanitizeInlineText(this.host.name).trim();
    return name.length > 0 ? name : t("session.typeSftp");
  }

  /** `user@host:/path` path-bar label for the remote pane. */
  remoteLabel(): string {
    const user =
      this.host.username.trim().length > 0
        ? sanitizeInlineText(this.host.username.trim())
        : sanitizeInlineText(this.host.name);
    const hostLabel = sanitizeInlineText(this.host.name.trim());
    return `${user}@${hostLabel}:${this.remotePath()}`;
  }

  /** Opens the SFTP subsystem and lists the initial directory. */
  async start(): Promise<void> {
    if (this.started || this.disposed) return;
    this.started = true;
    try {
      const reply = await this.connector.sftpOpen(this.initialPath);
      const initial = parseRemotePath(reply);
      if (this.disposed) return;
      this.homeDir.set(initial);
      await this.loadRemote(initial);
      if (this.localFs.available()) {
        try {
          const dir = await this.localFs.initialDir();
          if (!this.disposed && dir.length > 0) {
            this.localAvailable.set(true);
            await this.loadLocal(dir);
            if (!this.disposed && this.localError().length > 0) {
              this.localAvailable.set(false);
            }
          }
        } catch {
          // Local pane stays hidden when no directory can be read.
        }
      }
    } catch (cause) {
      if (this.disposed) return;
      this.status.set("disconnected");
      this.remoteError.set(sftpErrorText(cause));
    }
  }

  /** Navigates the remote pane to an absolute directory. */
  async openRemote(path: string): Promise<void> {
    if (this.disposed || this.status() !== "connected") return;
    await this.loadRemote(path);
  }

  /** Enters one remote directory entry. */
  async enterRemote(name: string): Promise<void> {
    if (this.disposed || this.status() !== "connected") return;
    await this.loadRemote(joinRemote(this.remotePath(), name));
  }

  /** Re-lists the remote pane's current directory. */
  async refreshRemote(): Promise<void> {
    if (this.disposed || this.status() !== "connected") return;
    await this.loadRemote(this.remotePath());
  }

  /** Steps the remote pane up one directory (stops at `/`). */
  async remoteUp(): Promise<void> {
    if (this.disposed || this.status() !== "connected") return;
    const path = this.remotePath();
    if (path === "/" || path.length === 0) return;
    const slash = path.lastIndexOf("/");
    const parent = slash <= 0 ? "/" : path.slice(0, slash);
    await this.loadRemote(parent);
  }

  /** Selects exactly one remote entry (clears any multi-selection). */
  selectRemote(name: string): void {
    if (this.disposed) return;
    this.remoteSelected.set([name]);
  }

  /** Toggles one remote entry in the multi-selection. */
  toggleRemote(name: string): void {
    if (this.disposed) return;
    this.remoteSelected.update((selected) =>
      selected.includes(name)
        ? selected.filter((item) => item !== name)
        : [...selected, name],
    );
  }

  /** Clears the remote selection. */
  clearRemoteSelection(): void {
    if (this.disposed) return;
    this.remoteSelected.set([]);
  }

  /** Selects exactly one local entry (clears any multi-selection). */
  selectLocal(name: string): void {
    if (this.disposed) return;
    this.localSelected.set([name]);
  }

  /** Toggles one local entry in the multi-selection. */
  toggleLocal(name: string): void {
    if (this.disposed) return;
    this.localSelected.update((selected) =>
      selected.includes(name)
        ? selected.filter((item) => item !== name)
        : [...selected, name],
    );
  }

  /** Clears the local selection. */
  clearLocalSelection(): void {
    if (this.disposed) return;
    this.localSelected.set([]);
  }

  /** Navigates the local pane to an absolute directory. */
  async openLocal(dir: string): Promise<void> {
    if (this.disposed || !this.localAvailable()) return;
    await this.loadLocal(dir);
  }

  /** Lets the user pick another local directory for the local pane. */
  async chooseLocalDir(): Promise<boolean> {
    if (this.disposed) return false;
    let dir: string | null = null;
    try {
      dir = await this.localFs.pickLocalDir();
    } catch {
      this.actionError.set(t("sftp.errLocalIo"));
      return false;
    }
    if (this.disposed || dir === null || dir.length === 0) return false;
    this.localAvailable.set(true);
    await this.loadLocal(dir);
    return this.localError().length === 0;
  }

  /** Enters one local directory entry. */
  async enterLocal(name: string): Promise<void> {
    if (this.disposed || !this.localAvailable()) return;
    const entry = this.localEntries().find((item) => item.name === name);
    if (entry === undefined || !entry.dir) return;
    await this.loadLocal(this.localFs.resolve(this.localPath(), name));
  }

  /** Re-lists the local pane's current directory. */
  async refreshLocal(): Promise<void> {
    if (this.disposed || !this.localAvailable()) return;
    await this.loadLocal(this.localPath());
  }

  /** Steps the local pane up one directory. */
  async localUp(): Promise<void> {
    if (this.disposed || !this.localAvailable()) return;
    const dir = this.localPath().replace(/[\\/]+$/, "");
    if (dir.length === 0) return;
    const slash = Math.max(dir.lastIndexOf("/"), dir.lastIndexOf("\\"));
    if (slash < 0) return;
    const parent = dir.slice(0, slash);
    if (parent.length === 0) return;
    await this.loadLocal(parent);
  }

  /**
   * Uploads the selected local entries (dual-pane layout) into the remote
   * pane's current directory. Returns the number queued.
   */
  async uploadLocalSelected(): Promise<number> {
    if (this.disposed || this.status() !== "connected") return 0;
    const names = this.localSelected();
    const dir = this.localPath();
    if (names.length === 0 || dir.length === 0) return 0;
    this.actionError.set("");
    const items: SftpPickedUpload[] = [];
    const rows = this.localEntries();
    let total = 0;
    for (const name of names) {
      if (!isSafeLocalName(name)) continue;
      const known = rows.find((entry) => entry.name === name);
      if (known !== undefined && known.size > SFTP_UPLOAD_BYTES_LIMIT - total) {
        this.actionError.set(t("sftp.errQueueTooLarge"));
        break;
      }
      const path = this.localFs.resolve(dir, name);
      let bytes: Uint8Array;
      try {
        bytes = await this.localFs.readFile(path);
      } catch (cause) {
        this.actionError.set(sftpErrorText(cause));
        continue;
      }
      if (bytes.length > SFTP_LOCAL_READ_MAX) {
        this.actionError.set(t("sftp.errTooLarge"));
        continue;
      }
      if (bytes.length > SFTP_UPLOAD_BYTES_LIMIT - total) {
        this.actionError.set(t("sftp.errQueueTooLarge"));
        break;
      }
      total += bytes.length;
      items.push({ name, file: new File([bytes], name) });
    }
    if (items.length === 0) return 0;
    return this.enqueueUploads(items);
  }

  /**
   * Opens the system picker (or file dialog) and queues the chosen local
   * files for upload into the remote pane's current directory.
   */
  async pickAndUpload(): Promise<number> {
    if (this.disposed || this.status() !== "connected") return 0;
    this.actionError.set("");
    let picked: SftpPickedUpload[];
    try {
      picked = await this.localFs.pickUpload();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      this.actionError.set(
        message.startsWith("sftp:")
          ? sftpErrorText(cause)
          : t("sftp.pickFailed"),
      );
      return 0;
    }
    if (picked.length === 0) return 0;
    return this.enqueueUploads(picked);
  }

  /** Queues picked/picked-folder files for upload into the remote directory. */
  async enqueueUploads(
    items: SftpPickedUpload[],
    remoteDir = this.remotePath(),
  ): Promise<number> {
    if (this.disposed || this.status() !== "connected") return 0;
    const dir = normalizeRemoteDir(remoteDir);
    if (dir.length === 0) return 0;
    const added: SftpTransfer[] = [];
    let held = 0;
    for (const file of this.uploadBytes.values()) held += file.size;
    for (const item of items.slice(0, SFTP_UPLOAD_LIMIT)) {
      if (!isSafeLocalName(item.name)) continue;
      if (item.file.size > SFTP_UPLOAD_BYTES_LIMIT - held) {
        this.actionError.set(t("sftp.errQueueTooLarge"));
        break;
      }
      held += item.file.size;
      const transfer: SftpTransfer = {
        id: `tx${++this.seq}`,
        direction: "upload",
        name: sanitizeEntryName(item.name),
        remotePath: joinRemote(dir, item.name),
        localPath: "",
        total: item.file.size,
        transferred: 0,
        replace: false,
        state: this.paused ? "paused" : "queued",
        error: "",
      };
      this.uploadBytes.set(transfer.id, item.file);
      added.push(transfer);
    }
    if (added.length === 0) return 0;
    this.appendTransfers(added);
    void this.pump();
    return added.length;
  }

  /**
   * Downloads the selected remote entries into the local pane's directory
   * (dual-pane layout) or, when no local pane exists, into a chosen/picked
   * directory. Folders expand into per-file transfers. Returns the number of
   * transfers queued.
   */
  async downloadSelected(): Promise<number> {
    if (this.disposed || this.status() !== "connected") return 0;
    const names = this.remoteSelected();
    if (names.length === 0) return 0;
    return this.downloadNames(names);
  }

  /** Downloads one remote file into the local pane's directory if available. */
  async downloadEntry(name: string): Promise<number> {
    if (this.disposed || this.status() !== "connected") return 0;
    const entry = this.remoteEntries().find((item) => item.name === name);
    if (entry === undefined || entry.dir) return 0;
    return this.downloadNames([name]);
  }

  private async downloadNames(names: string[]): Promise<number> {
    let localDir = this.localAvailable() ? this.localPath() : "";
    if (localDir.length === 0) {
      try {
        localDir = (await this.localFs.pickDownloadDir()) ?? "";
      } catch {
        this.actionError.set(t("sftp.pickFailed"));
        return 0;
      }
    }
    if (this.disposed) return 0;
    if (localDir.length === 0) return 0;
    // The local pane only becomes visible once a download destination exists.
    if (!this.localAvailable()) {
      this.localAvailable.set(true);
      this.localPath.set(localDir);
    }
    const dir = this.remotePath();
    const rows = this.remoteEntries();
    const added: SftpTransfer[] = [];
    const folderJobs: Array<{ remote: string; local: string }> = [];
    for (const name of names) {
      const entry = rows.find((item) => item.name === name);
      if (entry === undefined) continue;
      // Remote names are untrusted: never let one escape the picked folder or
      // collide with separators/reserved names on the local platform.
      if (!isSafeLocalName(name)) continue;
      if (entry.dir) {
        folderJobs.push({
          remote: joinRemote(dir, name),
          local: this.localFs.resolve(localDir, name),
        });
        continue;
      }
      added.push({
        id: `tx${++this.seq}`,
        direction: "download",
        name: sanitizeEntryName(name),
        remotePath: joinRemote(dir, name),
        localPath: this.localFs.resolve(localDir, name),
        total: entry.size,
        transferred: 0,
        replace: false,
        state: this.paused ? "paused" : "queued",
        error: "",
      });
    }
    if (added.length > 0) this.appendTransfers(added);
    let queued = added.length;
    for (const job of folderJobs) {
      queued += await this.enqueueFolderDownload(job.remote, job.local);
    }
    if (queued > 0) void this.pump();
    return queued;
  }

  /** Pauses one queued or active transfer. */
  pauseTransfer(id: string): void {
    if (this.disposed) return;
    this.updateTransfer(id, (transfer) => {
      if (transfer.state !== "queued" && transfer.state !== "active") {
        return transfer;
      }
      return { ...transfer, state: "paused" };
    });
  }

  /** Resumes one paused transfer. */
  resumeTransfer(id: string): void {
    if (this.disposed) return;
    this.paused = false;
    this.updateTransfer(id, (transfer) =>
      transfer.state === "paused"
        ? { ...transfer, state: "queued" }
        : transfer,
    );
    void this.pump();
  }

  /** Cancels one transfer (active ones stop after the current chunk). */
  cancelTransfer(id: string): void {
    if (this.disposed) return;
    const target = this.transfers().find((item) => item.id === id);
    if (target === undefined) return;
    if (target.state === "done" || target.state === "cancelled") return;
    this.updateTransfer(id, (transfer) =>
      transfer.state === "done" || transfer.state === "cancelled"
        ? transfer
        : { ...transfer, state: "cancelled", error: "" },
    );
    if (this.conflict()?.transferId === id) this.conflict.set(null);
    void this.abortActiveDownload(id);
  }

  /** Removes one finished/failed/cancelled row from the queue. */
  removeTransfer(id: string): void {
    if (this.disposed) return;
    const target = this.transfers().find((item) => item.id === id);
    if (target === undefined) return;
    if (target.state === "active" || target.state === "queued") {
      this.cancelTransfer(id);
      return;
    }
    if (target.state === "paused" || target.state === "error") {
      // Drop the row but stop any handle it still owns.
      void this.abortActiveDownload(id);
    }
    this.transfers.update((rows) => rows.filter((row) => row.id !== id));
    this.uploadBytes.delete(id);
    if (this.conflict()?.transferId === id) this.conflict.set(null);
  }

  /** Retries one failed or cancelled transfer from the start. */
  retryTransfer(id: string): void {
    if (this.disposed) return;
    this.updateTransfer(id, (transfer) =>
      transfer.state === "error" || transfer.state === "cancelled"
        ? {
            ...transfer,
            state: this.paused ? "paused" : "queued",
            transferred: 0,
            error: "",
            replace: false,
          }
        : transfer,
    );
    void this.pump();
  }

  /** Pauses every queued/active transfer and stops the pump. */
  pauseAll(): void {
    if (this.disposed) return;
    this.paused = true;
    this.transfers.update((rows) =>
      rows.map((row) =>
        row.state === "queued" || row.state === "active"
          ? { ...row, state: "paused" }
          : row,
      ),
    );
  }

  /** Resumes every paused transfer. */
  resumeAll(): void {
    if (this.disposed) return;
    this.paused = false;
    this.transfers.update((rows) =>
      rows.map((row) =>
        row.state === "paused" ? { ...row, state: "queued" } : row,
      ),
    );
    void this.pump();
  }

  /** Removes every done/cancelled row. */
  clearFinished(): void {
    if (this.disposed) return;
    this.transfers.update((rows) =>
      rows.filter((row) => row.state !== "done" && row.state !== "cancelled"),
    );
  }

  /**
   * Whether the queue is paused: either no live transfer can run right now or
   * every live row is paused. Drives the queue header's Pause/Resume all.
   */
  allPaused(): boolean {
    const rows = this.transfers().filter(
      (row) =>
        row.state === "queued" ||
        row.state === "active" ||
        row.state === "paused",
    );
    if (this.paused) return true;
    return rows.length > 0 && rows.every((row) => row.state === "paused");
  }

  /** Answers the current same-name conflict. */
  async resolveConflict(
    choice: SftpConflictChoice,
    applyAll = false,
  ): Promise<void> {
    if (this.disposed) return;
    if (applyAll) this.applyAllChoice = choice;
    const current = this.conflict();
    if (current === null) return;
    this.conflict.set(null);
    const transfer = this.transfers().find(
      (row) => row.id === current.transferId,
    );
    if (transfer !== undefined) {
      await this.applyConflictChoice(transfer, choice);
    }
    void this.pump();
  }

  /** Dismisses the open conflict (treated as skip for this transfer). */
  async skipConflict(): Promise<void> {
    await this.resolveConflict("skip", false);
  }

  /** Disconnects the session; the tab stays visible until closed. */
  async disconnect(): Promise<void> {
    if (this.disposed || this.status() === "disconnected") return;
    this.status.set("disconnected");
    this.paused = false;
    this.conflict.set(null);
    this.transfers.update((rows) =>
      rows.map((row) =>
        row.state === "queued" || row.state === "active"
          ? { ...row, state: "cancelled", error: "" }
          : row,
      ),
    );
    for (const [, handle] of this.downloadHandles) {
      try {
        await this.connector.sftpCloseHandle(handle);
      } catch {
        // Best effort: closing the connection cleans up handles.
      }
    }
    this.downloadHandles.clear();
    this.uploadBytes.clear();
    this.closeConnector();
  }

  /** Releases the connector and stops transfer work (idempotent). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.paused = false;
    this.conflict.set(null);
    for (const [, handle] of this.downloadHandles) {
      void this.connector.sftpCloseHandle(handle).catch(() => {});
    }
    this.downloadHandles.clear();
    this.uploadBytes.clear();
    this.closeConnector();
  }

  private closeConnector(): void {
    if (this.connectorClosed) return;
    this.connectorClosed = true;
    try {
      this.connector.close();
    } catch {
      // The connection may already be gone.
    }
  }

  /** Reveals a finished local download in the file manager (best effort). */
  revealDownload(id: string): void {
    const target = this.transfers().find((row) => row.id === id);
    if (target === undefined || target.state !== "done") return;
    void this.localFs.reveal(target.localPath);
  }

  // ── Directory loading ────────────────────────────────────────────────────

  private async loadRemote(path: string): Promise<void> {
    const target = normalizeRemoteDir(path);
    if (target.length === 0 || this.status() !== "connected") return;
    const generation = ++this.remoteGeneration;
    this.remoteLoading.set(true);
    this.remoteError.set("");
    const startedAt = Date.now();
    try {
      const raw = await this.connector.sftpReadDir(target);
      const listing = parseSftpListing(raw);
      if (this.disposed || generation !== this.remoteGeneration) return;
      const resolved = normalizeRemoteDir(listing.path);
      const entries = sortRemoteEntries(
        listing.entries.map((entry) => ({
          name: entry.name,
          size: entry.size,
          permissions: entry.permissions,
          mtime: entry.mtime,
          dir: entry.dir,
          link: entry.link,
        })),
      );
      this.latencyMs.set(Math.max(0, Date.now() - startedAt));
      this.remotePath.set(resolved.length > 0 ? resolved : target);
      this.remoteEntries.set(entries);
      this.remoteSelected.set([]);
    } catch (cause) {
      if (this.disposed || generation !== this.remoteGeneration) return;
      this.remoteError.set(sftpErrorText(cause));
    } finally {
      if (!this.disposed && generation === this.remoteGeneration) {
        this.remoteLoading.set(false);
      }
    }
  }

  private async loadLocal(dir: string): Promise<void> {
    if (!this.localAvailable() && dir.length === 0) return;
    const generation = ++this.localGeneration;
    this.localLoading.set(true);
    this.localError.set("");
    try {
      const entries = await this.localFs.list(dir);
      if (this.disposed || generation !== this.localGeneration) return;
      const rows: SftpLocalEntry[] = entries.map((entry) => ({
        name: entry.name,
        size: entry.size,
        mtimeMs: entry.mtimeMs,
        dir: entry.dir,
      }));
      rows.sort((a, b) => {
        if (a.dir !== b.dir) return a.dir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      this.localPath.set(dir);
      this.localEntries.set(rows);
      this.localSelected.set([]);
    } catch {
      if (this.disposed || generation !== this.localGeneration) return;
      this.localError.set(t("sftp.errLocalIo"));
    } finally {
      if (!this.disposed && generation === this.localGeneration) {
        this.localLoading.set(false);
      }
    }
  }

  // ── Queue mechanics ──────────────────────────────────────────────────────

  private appendTransfers(added: SftpTransfer[]): void {
    this.transfers.update((rows) => {
      const next = [...rows, ...added];
      return next.length > SFTP_QUEUE_LIMIT
        ? next.slice(next.length - SFTP_QUEUE_LIMIT)
        : next;
    });
  }

  private updateTransfer(
    id: string,
    update: (transfer: SftpTransfer) => SftpTransfer,
  ): void {
    let changed = false;
    const next = this.transfers().map((row) => {
      if (row.id !== id) return row;
      const updated = update(row);
      if (updated !== row) changed = true;
      return updated;
    });
    if (changed) this.transfers.set(next);
  }

  /** Walks a remote folder into per-file download transfers (bounded). */
  private async enqueueFolderDownload(
    remoteDir: string,
    localDir: string,
  ): Promise<number> {
    const pending: Array<{ remote: string; local: string }> = [
      { remote: remoteDir, local: localDir },
    ];
    let files = 0;
    let dirs = 1;
    while (pending.length > 0) {
      const current = pending.shift()!;
      let listing: ReturnType<typeof parseSftpListing>;
      try {
        listing = parseSftpListing(
          await this.connector.sftpReadDir(current.remote),
        );
      } catch (cause) {
        this.actionError.set(sftpErrorText(cause));
        continue;
      }
      const added: SftpTransfer[] = [];
      for (const entry of listing.entries) {
        if (entry.name === "." || entry.name === "..") continue;
        if (!isSafeLocalName(entry.name)) continue;
        const remotePath = joinRemote(current.remote, entry.name);
        const localPath = this.localFs.resolve(current.local, entry.name);
        if (entry.dir) {
          dirs += 1;
          if (dirs > SFTP_FOLDER_DIRS_LIMIT) {
            this.actionError.set(t("sftp.errTooManyEntries"));
            if (added.length > 0) this.appendTransfers(added);
            return files;
          }
          pending.push({ remote: remotePath, local: localPath });
          continue;
        }
        files += 1;
        if (files > SFTP_FOLDER_FILES_LIMIT) {
          this.actionError.set(t("sftp.errTooManyEntries"));
          if (added.length > 0) this.appendTransfers(added);
          return files - 1;
        }
        added.push({
          id: `tx${++this.seq}`,
          direction: "download",
          name: sanitizeEntryName(entry.name),
          remotePath,
          localPath,
          total: entry.size,
          transferred: 0,
          replace: false,
          state: this.paused ? "paused" : "queued",
          error: "",
        });
      }
      if (added.length > 0) this.appendTransfers(added);
    }
    return files;
  }

  /** Processes queued transfers one at a time until the queue drains. */
  private async pump(): Promise<void> {
    if (this.pumping || this.disposed) return;
    this.pumping = true;
    try {
      for (;;) {
        if (this.disposed || this.paused || this.status() !== "connected") {
          break;
        }
        if (this.conflict() !== null) break;
        const next = this.transfers().find((row) => row.state === "queued");
        if (next === undefined) break;
        // Resolve the same-name conflict before starting the transfer.
        if (!next.replace) {
          const exists = await this.targetExists(next);
          if (this.disposed || this.paused) break;
          const current = this.transfers().find((row) => row.id === next.id);
          if (current === undefined || current.state !== "queued") continue;
          if (exists) {
            if (this.applyAllChoice !== null) {
              await this.applyConflictChoice(current, this.applyAllChoice);
              continue;
            }
            this.conflict.set({
              transferId: next.id,
              name: next.name,
              destination:
                next.direction === "download"
                  ? next.localPath
                  : next.remotePath,
              direction: next.direction,
            });
            break;
          }
        }
        await this.runTransfer(next.id);
      }
    } finally {
      this.pumping = false;
    }
    // A transfer paused or cancelled mid-flight may have left another queued.
    if (
      !this.disposed &&
      !this.paused &&
      this.status() === "connected" &&
      this.conflict() === null &&
      this.transfers().some((row) => row.state === "queued")
    ) {
      void this.pump();
    }
  }

  private async targetExists(transfer: SftpTransfer): Promise<boolean> {
    try {
      if (transfer.direction === "upload") {
        const raw = await this.connector.sftpStat(transfer.remotePath, false);
        const stat = parseSftpStat(raw);
        return !stat.dir;
      }
      return await this.localFs.exists(transfer.localPath);
    } catch {
      // A missing remote path is not a conflict; other errors let the transfer
      // surface them when it actually runs.
      return false;
    }
  }

  private async applyConflictChoice(
    transfer: SftpTransfer,
    choice: SftpConflictChoice,
  ): Promise<void> {
    if (choice === "skip") {
      this.updateTransfer(transfer.id, (row) =>
        row.state === "queued"
          ? { ...row, state: "cancelled", error: "" }
          : row,
      );
      return;
    }
    if (choice === "replace") {
      this.updateTransfer(transfer.id, (row) => ({ ...row, replace: true }));
      return;
    }
    // keepBoth: find the first free sibling name on the destination side.
    if (transfer.direction === "upload") {
      const dir =
        transfer.remotePath.slice(0, transfer.remotePath.lastIndexOf("/")) ||
        "/";
      let chosen = "";
      for (let attempt = 2; attempt <= 50; attempt += 1) {
        const candidate = joinRemote(dir, keepBothName(transfer.name, attempt));
        let exists = false;
        try {
          parseSftpStat(await this.connector.sftpStat(candidate, false));
          exists = true;
        } catch {
          exists = false;
        }
        if (!exists) {
          chosen = candidate;
          break;
        }
      }
      if (chosen.length === 0) {
        this.markNameExhausted(transfer.id);
        return;
      }
      const renamed = chosen.slice(chosen.lastIndexOf("/") + 1);
      this.updateTransfer(transfer.id, (row) => ({
        ...row,
        remotePath: chosen,
        name: sanitizeEntryName(renamed),
        replace: false,
      }));
    } else {
      const slash = Math.max(
        transfer.localPath.lastIndexOf("/"),
        transfer.localPath.lastIndexOf("\\"),
      );
      const dir = slash >= 0 ? transfer.localPath.slice(0, slash) : "";
      let chosen = "";
      for (let attempt = 2; attempt <= 50; attempt += 1) {
        const candidate = this.localFs.resolve(
          dir,
          keepBothName(transfer.name, attempt),
        );
        if (!(await this.localFs.exists(candidate))) {
          chosen = candidate;
          break;
        }
      }
      if (chosen.length === 0) {
        this.markNameExhausted(transfer.id);
        return;
      }
      const renamed = chosen.replace(/\\/g, "/").split("/").pop() ?? transfer.name;
      this.updateTransfer(transfer.id, (row) => ({
        ...row,
        localPath: chosen,
        name: sanitizeEntryName(renamed),
        replace: false,
      }));
    }
  }

  /** Fails a transfer whose keep-both names are all taken (no pump spin). */
  private markNameExhausted(id: string): void {
    this.updateTransfer(id, (row) => ({
      ...row,
      state: "error",
      error: t("sftp.errKeepBoth"),
    }));
  }

  private async runTransfer(id: string): Promise<void> {
    const transfer = this.transfers().find((row) => row.id === id);
    if (transfer === undefined || transfer.state !== "queued") return;
    this.updateTransfer(id, (row) => ({
      ...row,
      state: "active",
      error: "",
    }));
    try {
      if (transfer.direction === "upload") {
        await this.runUpload(id);
      } else {
        await this.runDownload(id);
      }
      if (this.disposed) return;
      const current = this.transfers().find((row) => row.id === id);
      if (current !== undefined && current.state === "active") {
        this.updateTransfer(id, (row) => ({
          ...row,
          state: "done",
          transferred: row.total,
          error: "",
        }));
        // Only a finished upload releases its picked File; failed, cancelled
        // and paused rows keep it so retry/resume can run again.
        if (transfer.direction === "upload") this.uploadBytes.delete(id);
        void this.refreshAfterTransfer(transfer);
      }
    } catch (cause) {
      if (this.disposed) return;
      const current = this.transfers().find((row) => row.id === id);
      if (current === undefined) return;
      if (current.state === "cancelled" || current.state === "paused") {
        // Paused/cancelled mid-flight: leave the state as the user asked.
        return;
      }
      this.updateTransfer(id, (row) => ({
        ...row,
        state: "error",
        error: sftpErrorText(cause),
      }));
    }
  }

  private async runUpload(id: string): Promise<void> {
    const transfer = this.transfers().find((row) => row.id === id);
    if (transfer === undefined) return;
    const file = this.uploadBytes.get(id);
    if (file === undefined) throw new Error("sftp: local-io");
    const total = file.size;
    this.updateTransfer(id, (row) => ({ ...row, total, transferred: 0 }));
    let handle = "";
    try {
      handle = await this.connector.sftpOpenWrite(transfer.remotePath);
      let offset = 0;
      for (;;) {
        if (this.disposed || this.isStopped(id)) break;
        if (offset >= total) break;
        const end = Math.min(total, offset + SFTP_WRITE_CHUNK);
        const slice = await file.slice(offset, end).arrayBuffer();
        if (this.disposed || this.isStopped(id)) break;
        await this.connector.sftpWriteChunk(handle, offset, new Uint8Array(slice));
        offset += end - offset;
        this.updateTransfer(id, (row) =>
          row.id === id ? { ...row, transferred: offset } : row,
        );
      }
    } finally {
      if (handle.length > 0) {
        try {
          await this.connector.sftpCloseHandle(handle);
        } catch {
          // Closing a failed upload handle is best effort.
        }
      }
    }
  }

  private async runDownload(id: string): Promise<void> {
    const transfer = this.transfers().find((row) => row.id === id);
    if (transfer === undefined) return;
    const native = this.localFs instanceof NativeSftpLocalFs;
    if (native) {
      await this.runNativeDownload(id, transfer);
      return;
    }
    await this.runFallbackDownload(id, transfer);
  }

  /** Native download: Rust streams into a private temp file and renames. */
  private async runNativeDownload(
    id: string,
    transfer: SftpTransfer,
  ): Promise<void> {
    const slash = Math.max(
      transfer.localPath.lastIndexOf("/"),
      transfer.localPath.lastIndexOf("\\"),
    );
    const localDir = slash >= 0 ? transfer.localPath.slice(0, slash) : "";
    const localName = transfer.localPath.slice(slash + 1);
    if (localDir.length === 0 || localName.length === 0) {
      throw new Error("sftp: invalid-local-path");
    }
    const begin = parseSftpReadHandle(
      await this.connector.sftpDownloadBegin(
        transfer.remotePath,
        localDir,
        localName,
      ),
    );
    this.downloadHandles.set(id, begin.handle);
    if (this.disposed || this.isStopped(id)) {
      await this.cancelDownloadHandle(begin.handle);
      return;
    }
    this.updateTransfer(id, (row) => ({
      ...row,
      total: begin.size > 0 ? begin.size : row.total,
      transferred: 0,
    }));
    let offset = 0;
    try {
      for (;;) {
        if (this.disposed || this.isStopped(id)) {
          await this.cancelDownloadHandle(begin.handle);
          return;
        }
        const written = await this.connector.sftpDownloadStep(begin.handle);
        if (written === 0) break;
        offset += written;
        this.updateTransfer(id, (row) =>
          row.id === id ? { ...row, transferred: offset } : row,
        );
      }
      if (this.disposed || this.isStopped(id)) {
        await this.cancelDownloadHandle(begin.handle);
        return;
      }
      await this.connector.sftpDownloadFinish(begin.handle, transfer.replace);
      this.downloadHandles.delete(id);
    } catch (cause) {
      if (this.downloadHandles.has(id)) {
        await this.cancelDownloadHandle(begin.handle);
      }
      throw cause;
    }
  }

  /**
   * Fallback download (tests / non-native adapters): read chunks in memory
   * (bounded to `SFTP_LOCAL_READ_MAX`) and write through the local seam.
   */
  private async runFallbackDownload(
    id: string,
    transfer: SftpTransfer,
  ): Promise<void> {
    const handle = parseSftpReadHandle(
      await this.connector.sftpOpenRead(transfer.remotePath),
    );
    this.updateTransfer(id, (row) => ({
      ...row,
      total: handle.size > 0 ? handle.size : row.total,
      transferred: 0,
    }));
    const chunks: Uint8Array[] = [];
    let offset = 0;
    try {
      for (;;) {
        if (this.disposed || this.isStopped(id)) return;
        const chunk = await this.connector.sftpReadChunk(
          handle.handle,
          offset,
          SFTP_READ_CHUNK,
        );
        if (chunk.length === 0) break;
        chunks.push(chunk);
        offset += chunk.length;
        if (offset > SFTP_LOCAL_READ_MAX) throw new Error("sftp: too-large");
        this.updateTransfer(id, (row) =>
          row.id === id ? { ...row, transferred: offset } : row,
        );
      }
    } finally {
      try {
        await this.connector.sftpCloseHandle(handle.handle);
      } catch {
        // Best effort on error/cancel.
      }
    }
    if (this.disposed || this.isStopped(id)) return;
    const bytes = new Uint8Array(offset);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.length;
    }
    await this.localFs.writeFile(
      transfer.localPath,
      bytes,
      transfer.replace,
    );
  }

  private isStopped(id: string): boolean {
    const current = this.transfers().find((row) => row.id === id);
    return (
      current === undefined ||
      current.state === "paused" ||
      current.state === "cancelled" ||
      current.state === "error"
    );
  }

  private async cancelDownloadHandle(handle: string): Promise<void> {
    try {
      await this.connector.sftpCloseHandle(handle);
    } catch {
      // Best effort on cancel.
    }
    for (const [key, open] of this.downloadHandles) {
      if (open === handle) this.downloadHandles.delete(key);
    }
  }

  private async abortActiveDownload(id: string): Promise<void> {
    const handle = this.downloadHandles.get(id);
    if (handle !== undefined) {
      await this.cancelDownloadHandle(handle);
    }
  }

  private async refreshAfterTransfer(transfer: SftpTransfer): Promise<void> {
    if (this.disposed || this.status() !== "connected") return;
    if (transfer.direction === "upload") {
      const parent =
        transfer.remotePath.slice(0, transfer.remotePath.lastIndexOf("/")) ||
        "/";
      if (normalizeRemoteDir(parent) === this.remotePath()) {
        await this.loadRemote(this.remotePath());
      }
    } else if (this.localAvailable()) {
      await this.refreshLocal();
    }
  }
}

function parseRemotePath(reply: string): string {
  const value = reply.trim();
  if (!value.startsWith("/")) throw new Error("sftp: invalid-path");
  const normalized = normalizeRemoteDir(value);
  if (normalized.length === 0) throw new Error("sftp: invalid-path");
  return normalized;
}

/** Normalizes an absolute remote directory path (no trailing slash, no `.`/`..`). */
export function normalizeRemoteDir(path: string): string {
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

/** True for names Windows treats as devices or rewrites (trailing dot/space). */
export function isWindowsReservedName(name: string): boolean {
  if (name.endsWith(".") || name.endsWith(" ")) return true;
  const stem = (name.split(".")[0] ?? "").replace(/ +$/, "").toUpperCase();
  return /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9]|LPT[1-9])$/.test(stem);
}

/** True when `name` is one safe local file name (no separators/traversal). */
export function isSafeLocalName(
  name: string,
  windows = platform.os === "windows",
): boolean {
  if (name.length === 0 || name.length > 255) return false;
  if (name === "." || name === "..") return false;
  if (/[\\/:]/.test(name)) return false;
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) return false;
  if (windows && isWindowsReservedName(name)) return false;
  return true;
}
