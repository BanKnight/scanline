import fs from "fs/promises";
import { platform, setColorScheme, signal } from "nsh";
import { join } from "path";

import {
  DEFAULT_CONFIG,
  mergeConfig,
  parseConfigToml,
  updateConfigToml,
  updateKeybarToml,
  updatePluginSettingToml,
  updateProfileToml,
  type AppConfig,
  type ConfigError,
  type ConfigPatch,
  type KeybarConfig,
  type ProfileUserConfig,
} from "./config";
import {
  CONFIG_FILE_NAME,
  ConfigWatcher,
  type ConfigReader,
  type ConfigWatcherOptions,
} from "./watcher";

/** Apple platforms use Command for `mod` in shortcut labels and conflicts. */
export function appleKeysForPlatform(): boolean {
  return platform.os === "macos" || platform.os === "ios";
}

/** The live settings, updated when `scanline.toml` is saved. */
export const appConfig = signal<AppConfig>({ ...DEFAULT_CONFIG });

/** The last invalid-file report; empty while the file is valid or absent. */
export const appConfigErrors = signal<ConfigError[]>([]);

let activeWatcher: ConfigWatcher | null = null;
let activeStop: (() => void) | null = null;
let subscribers = 0;
let activeReady: Promise<void> = Promise.resolve();
// Module-level so a screen remount does not re-run setColorScheme for the
// scheme that is already applied. Themes are applied by the mounted terminal
// screen from the host theme registry (core + extension contributions).
let appliedColorScheme: AppConfig["colorScheme"] | null = null;

/** Applies whole-site runtime effects for a new config (color scheme). */
function applyRuntimeConfig(next: AppConfig): void {
  if (next.colorScheme !== appliedColorScheme) {
    appliedColorScheme = next.colorScheme;
    setColorScheme(next.colorScheme);
  }
}

function sameShortcuts(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function sameConfig(a: AppConfig, b: AppConfig): boolean {
  return (
    a.theme === b.theme &&
    a.scanlines === b.scanlines &&
    a.colorScheme === b.colorScheme &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.lineHeight === b.lineHeight &&
    a.scrollback === b.scrollback &&
    a.cursorStyle === b.cursorStyle &&
    a.copyOnSelect === b.copyOnSelect &&
    a.rightClickPaste === b.rightClickPaste &&
    a.dualPane === b.dualPane &&
    a.shell === b.shell &&
    a.keybar.visible === b.keybar.visible &&
    sameStringList(a.keybar.keys, b.keybar.keys) &&
    sameStringList(a.profileUser.disabled, b.profileUser.disabled) &&
    sameAi(a.ai, b.ai) &&
    sameSnippets(a.snippets, b.snippets) &&
    sameShortcuts(a.shortcuts, b.shortcuts) &&
    samePluginSettings(a.pluginSettings, b.pluginSettings)
  );
}

function samePluginSettings(
  a: Readonly<Record<string, Readonly<Record<string, string>>>>,
  b: Readonly<Record<string, Readonly<Record<string, string>>>>,
): boolean {
  if (a === b) return true;
  const aOwners = Object.keys(a);
  const bOwners = Object.keys(b);
  if (aOwners.length !== bOwners.length) return false;
  for (const owner of aOwners) {
    if (!Object.hasOwn(b, owner)) return false;
    const left = a[owner]!;
    const right = b[owner]!;
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    for (const key of leftKeys) {
      if (!Object.hasOwn(right, key) || left[key] !== right[key]) return false;
    }
  }
  return true;
}

function sameStringList(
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

export interface ConfigSaveResult {
  ok: boolean;
  error?: string;
}

/** File access seam for settings writers (tests inject a virtual store). */
export interface ConfigStore {
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
}

export interface SaveConfigOptions {
  /** Defaults to the real `<dataDir>/scanline.toml` store. */
  store?: ConfigStore;
  /** Defaults to `configFilePath()`; pass `null` when unavailable. */
  path?: string | null;
  /** When false, the live `appConfig` is not updated (watcher/tests). */
  apply?: boolean;
}

function configErrorMessage(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause);
  return text
    .replace(
      /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]+/g,
      " ",
    )
    .slice(0, 512);
}

/** Writes a regular config file through a sibling temp file and rename. */
async function writeConfigFileAtomic(path: string, text: string): Promise<void> {
  if (new TextEncoder().encode(text).length > CONFIG_MAX_BYTES) {
    throw new Error(`scanline.toml is larger than ${CONFIG_MAX_BYTES} bytes`);
  }
  try {
    const info = await fs.lstat(path);
    validateConfigFile(info);
  } catch (cause) {
    if (!isEnoent(cause)) throw cause;
  }
  const temp = `${path}.tmp-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  try {
    await fs.writeFile(temp, text);
    await fs.rename(temp, path);
  } catch (cause) {
    try {
      await fs.unlink(temp);
    } catch {
      // Best effort: the temp write may have failed before creating a file.
    }
    throw cause;
  }
}

const defaultConfigStore: ConfigStore = {
  read: readConfigFile,
  write: writeConfigFileAtomic,
};

let configSaveTail: Promise<unknown> = Promise.resolve();

/** Serializes settings saves so two editors never interleave read-modify-write. */
function enqueueConfigSave<T>(task: () => Promise<T>): Promise<T> {
  const next = configSaveTail.then(task, task);
  configSaveTail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/**
 * Saves the keybar table into `scanline.toml` without disturbing other keys,
 * comments or tables. The existing file is validated by the parser before
 * writing; the live `appConfig` updates immediately on success.
 */
export async function saveKeybarConfig(
  keybar: KeybarConfig,
  options: SaveConfigOptions = {},
): Promise<ConfigSaveResult> {
  const path = options.path === undefined ? configFilePath() : options.path;
  if (path === null) {
    return { ok: false, error: "config path unavailable" };
  }
  const store = options.store ?? defaultConfigStore;
  return enqueueConfigSave(async () => {
    try {
      const source = await store.read(path);
      const next = updateKeybarToml(source ?? "", keybar);
      const parsed = parseConfigToml(next);
      if (parsed.errors.length > 0) {
        return {
          ok: false,
          error: "scanline.toml has errors; fix them before saving",
        };
      }
      await store.write(path, next);
      if (options.apply !== false) {
        appConfig.set({
          ...appConfig(),
          keybar: { visible: keybar.visible, keys: [...keybar.keys] },
        });
      }
      return { ok: true };
    } catch (cause) {
      return { ok: false, error: configErrorMessage(cause) };
    }
  });
}

/**
 * Saves the user profile layer into `[profile.user]` without disturbing
 * other keys, comments or tables. The written file is validated by the
 * parser before replacing it; the live `appConfig` updates immediately on
 * success.
 */
export async function saveProfileUser(
  profileUser: ProfileUserConfig,
  options: SaveConfigOptions = {},
): Promise<ConfigSaveResult> {
  const path = options.path === undefined ? configFilePath() : options.path;
  if (path === null) {
    return { ok: false, error: "config path unavailable" };
  }
  const store = options.store ?? defaultConfigStore;
  return enqueueConfigSave(async () => {
    try {
      const source = await store.read(path);
      const next = updateProfileToml(source ?? "", profileUser);
      const parsed = parseConfigToml(next);
      if (parsed.errors.length > 0) {
        return {
          ok: false,
          error: "scanline.toml has errors; fix them before saving",
        };
      }
      await store.write(path, next);
      if (options.apply !== false) {
        appConfig.set({
          ...appConfig(),
          profileUser: { disabled: [...profileUser.disabled] },
        });
      }
      return { ok: true };
    } catch (cause) {
      return { ok: false, error: configErrorMessage(cause) };
    }
  });
}

/**
 * Applies a settings-page patch to `scanline.toml` without disturbing other
 * keys, comments or tables. The written file is validated by the parser
 * before replacing the file; the live `appConfig` updates immediately on
 * success (and runtime effects such as the theme or color scheme follow).
 */
export async function saveConfigPatch(
  patch: ConfigPatch,
  options: SaveConfigOptions = {},
): Promise<ConfigSaveResult> {
  const path = options.path === undefined ? configFilePath() : options.path;
  if (path === null) {
    return { ok: false, error: "config path unavailable" };
  }
  const store = options.store ?? defaultConfigStore;
  const appleKeys = appleKeysForPlatform();
  return enqueueConfigSave(async () => {
    try {
      const source = await store.read(path);
      const next = updateConfigToml(source ?? "", patch, { appleKeys });
      const parsed = parseConfigToml(next, { appleKeys });
      if (parsed.errors.length > 0) {
        return {
          ok: false,
          error: "scanline.toml has errors; fix them before saving",
        };
      }
      await store.write(path, next);
      if (options.apply !== false) {
        const merged = mergeConfig(DEFAULT_CONFIG, parsed.overrides);
        applyRuntimeConfig(merged);
        appConfig.set(merged);
      }
      return { ok: true };
    } catch (cause) {
      return { ok: false, error: configErrorMessage(cause) };
    }
  });
}

export interface SettingsSource {
  path: string | null;
  read: ConfigReader;
  schedule?: ConfigWatcherOptions["schedule"];
  pollMs?: number;
  /** Apple shortcut conventions (`mod` = Command); defaults to the platform. */
  appleKeys?: boolean;
}

/**
 * Persists one plugin setting under `[plugin_settings."<owner>"]` without
 * disturbing other keys, comments or tables. Passing `null` removes the key.
 * The written file is pre-validated by the parser before replacing it.
 */
export async function savePluginSetting(
  owner: string,
  key: string,
  value: string | null,
  options: SaveConfigOptions = {},
): Promise<ConfigSaveResult> {
  const path = options.path === undefined ? configFilePath() : options.path;
  if (path === null) {
    return { ok: false, error: "config path unavailable" };
  }
  const store = options.store ?? defaultConfigStore;
  return enqueueConfigSave(async () => {
    try {
      const source = await store.read(path);
      const next = updatePluginSettingToml(source ?? "", owner, key, value);
      const parsed = parseConfigToml(next);
      if (parsed.errors.length > 0) {
        return {
          ok: false,
          error: "scanline.toml has errors; fix them before saving",
        };
      }
      await store.write(path, next);
      if (options.apply !== false) {
        const current = appConfig();
        const settings: Record<string, Record<string, string>> = {};
        for (const existingOwner of Object.keys(current.pluginSettings)) {
          settings[existingOwner] = { ...current.pluginSettings[existingOwner]! };
        }
        if (value === null) {
          const ownerSettings = Object.hasOwn(settings, owner)
            ? settings[owner]!
            : undefined;
          if (ownerSettings !== undefined) {
            delete ownerSettings[key];
            if (Object.keys(ownerSettings).length === 0) delete settings[owner];
          }
        } else {
          if (!Object.hasOwn(settings, owner)) settings[owner] = {};
          settings[owner]![key] = value;
        }
        appConfig.set({ ...current, pluginSettings: settings });
      }
      return { ok: true };
    } catch (cause) {
      return { ok: false, error: configErrorMessage(cause) };
    }
  });
}

/**
 * Resolves once the active settings source has completed its first read (or
 * was stopped before it could); resolves immediately when nothing is watching.
 * Startup uses this to apply persisted settings before activating NSH packages.
 */
export function configReady(): Promise<void> {
  return activeReady;
}

/** Starts watching a settings source; returns a stop function for cleanup. */
export function startSettingsWith(source: SettingsSource): () => void {
  activeWatcher?.stop();
  activeWatcher = null;
  activeReady = Promise.resolve();
  if (source.path === null) return () => {};
  let settled = false;
  let resolveReady: (() => void) | null = null;
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });
  const settleReady = () => {
    if (settled) return;
    settled = true;
    resolveReady?.();
  };
  activeReady = ready;
  const appleKeys =
    source.appleKeys === undefined ? appleKeysForPlatform() : source.appleKeys;
  const watcher = new ConfigWatcher({
    path: source.path,
    read: source.read,
    schedule: source.schedule,
    pollMs: source.pollMs,
    appleKeys,
    onChange: (next) => {
      // Editing font/scrollback must not reapply the whole-site color scheme.
      applyRuntimeConfig(next);
      if (appConfigErrors().length > 0) appConfigErrors.set([]);
      if (!sameConfig(appConfig(), next)) appConfig.set(next);
      settleReady();
    },
    onErrors: (errors) => {
      appConfigErrors.set(errors);
      for (const error of errors) {
        const where = error.line > 0 ? `scanline.toml:${error.line}` : "scanline.toml";
        console.warn(`${where}: ${error.message}`);
      }
      settleReady();
    },
  });
  activeWatcher = watcher;
  watcher.start();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    settleReady();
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
