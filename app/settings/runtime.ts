import fs from "fs/promises";
import { signal } from "nsh";
import { join } from "path";

import { applyCrtTheme } from "../terminal/crt";
import { DEFAULT_CONFIG, type AppConfig, type ConfigError } from "./config";
import {
  CONFIG_FILE_NAME,
  ConfigWatcher,
  type ConfigReader,
  type ConfigWatcherOptions,
} from "./watcher";

/** The live settings, updated when `scanline.toml` is saved. */
export const appConfig = signal<AppConfig>({ ...DEFAULT_CONFIG });

/** The last invalid-file report; empty while the file is valid or absent. */
export const appConfigErrors = signal<ConfigError[]>([]);

let activeWatcher: ConfigWatcher | null = null;
let activeStop: (() => void) | null = null;
let subscribers = 0;
// Module-level so a screen remount does not re-run the whole-site setTheme
// for the theme that is already applied.
let appliedTheme: AppConfig["theme"] | null = null;

function sameConfig(a: AppConfig, b: AppConfig): boolean {
  return (
    a.theme === b.theme &&
    a.scanlines === b.scanlines &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.lineHeight === b.lineHeight &&
    a.scrollback === b.scrollback &&
    a.keybar.visible === b.keybar.visible &&
    sameKeybarKeys(a.keybar.keys, b.keybar.keys) &&
    sameAi(a.ai, b.ai) &&
    sameSnippets(a.snippets, b.snippets)
  );
}

function sameKeybarKeys(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameAi(a: AppConfig["ai"], b: AppConfig["ai"]): boolean {
  return (
    a.provider === b.provider &&
    a.endpoint === b.endpoint &&
    a.model === b.model &&
    a.apiKeyEnv === b.apiKeyEnv &&
    a.ghostCompletion === b.ghostCompletion &&
    a.explain === b.explain &&
    a.timeoutMs === b.timeoutMs
  );
}

function sameSnippets(a: AppConfig["snippets"], b: AppConfig["snippets"]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i]!;
    const right = b[i]!;
    if (
      left.id !== right.id ||
      left.name !== right.name ||
      left.command !== right.command
    ) {
      return false;
    }
    const leftKeys = Object.keys(left.defaults).sort();
    const rightKeys = Object.keys(right.defaults).sort();
    if (leftKeys.length !== rightKeys.length) return false;
    for (let k = 0; k < leftKeys.length; k += 1) {
      const key = leftKeys[k]!;
      if (key !== rightKeys[k] || left.defaults[key] !== right.defaults[key]) {
        return false;
      }
    }
  }
  return true;
}

/** The largest `scanline.toml` read; protects the poll loop from log files. */
export const CONFIG_MAX_BYTES = 64 * 1024;

export interface ConfigFileInfo {
  isFile(): boolean;
  isSymbolicLink(): boolean;
  size: number;
}

/** Rejects config paths that are not regular files or exceed the size cap. */
export function validateConfigFile(info: ConfigFileInfo): void {
  if (info.isSymbolicLink()) throw new Error("scanline.toml must not be a symlink");
  if (!info.isFile()) throw new Error("scanline.toml must be a regular file");
  if (info.size > CONFIG_MAX_BYTES) {
    throw new Error(`scanline.toml is larger than ${CONFIG_MAX_BYTES} bytes`);
  }
}

/** `<dataDir>/scanline.toml`, or `null` on hosts without a data directory. */
export function configFilePath(): string | null {
  const dataDir = process.dataDir;
  return dataDir === null || dataDir.length === 0 ? null : join(dataDir, CONFIG_FILE_NAME);
}

function isEnoent(cause: unknown): boolean {
  return (
    typeof cause === "object" &&
    cause !== null &&
    (cause as { code?: unknown }).code === "ENOENT"
  );
}

async function readConfigFile(path: string): Promise<string | null> {
  try {
    const info = await fs.lstat(path);
    validateConfigFile(info);
  } catch (cause) {
    if (isEnoent(cause)) return null;
    throw cause;
  }
  try {
    return await fs.readFile(path, "utf8");
  } catch (cause) {
    if (isEnoent(cause)) return null;
    throw cause;
  }
}

export interface SettingsSource {
  path: string | null;
  read: ConfigReader;
  schedule?: ConfigWatcherOptions["schedule"];
  pollMs?: number;
}

/** Starts watching a settings source; returns a stop function for cleanup. */
export function startSettingsWith(source: SettingsSource): () => void {
  activeWatcher?.stop();
  activeWatcher = null;
  if (source.path === null) return () => {};
  const watcher = new ConfigWatcher({
    path: source.path,
    read: source.read,
    schedule: source.schedule,
    pollMs: source.pollMs,
    onChange: (next) => {
      // Editing font/scrollback must not rebuild and reapply the whole-site
      // theme; only a theme value change triggers setTheme.
      if (next.theme !== appliedTheme) {
        appliedTheme = next.theme;
        applyCrtTheme(next.theme);
      }
      if (appConfigErrors().length > 0) appConfigErrors.set([]);
      if (!sameConfig(appConfig(), next)) appConfig.set(next);
    },
    onErrors: (errors) => {
      appConfigErrors.set(errors);
      for (const error of errors) {
        const where = error.line > 0 ? `scanline.toml:${error.line}` : "scanline.toml";
        console.warn(`${where}: ${error.message}`);
      }
    },
  });
  activeWatcher = watcher;
  watcher.start();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    watcher.stop();
    if (activeWatcher === watcher) activeWatcher = null;
  };
}

/**
 * Starts watching `<dataDir>/scanline.toml`, shared by every mounted screen;
 * the last screen to unmount stops the watcher.
 */
export function startSettings(): () => void {
  subscribers += 1;
  if (subscribers === 1) {
    activeStop = startSettingsWith({ path: configFilePath(), read: readConfigFile });
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    subscribers -= 1;
    if (subscribers === 0) {
      activeStop?.();
      activeStop = null;
    }
  };
}
