import fs from "fs/promises";
import { basename } from "path";
import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Extensions } from "nsh/extensions";
import os from "os";
import { ShellIntegration } from "scanline-native";

import {
  configFilePath,
  saveConfigPatch,
  savePluginSetting,
} from "../settings/runtime";
import { defaultVaultPersistence } from "../vault/store";
import { defaultHistoryPersistence } from "./historyStore";
import { defaultThemePersistence } from "./themeStorage";
import { defaultTrustPersistence } from "./trustStorage";

// Test harness for the headless isolated data directory (Nex suggestion 6).
// It exercises every default persistence path through the real native/NSH
// backends and reports the files written, so tests can prove the paths stay
// under `process.dataDir` and never fall back to a user's real home, vault,
// trust or extension directories.
//
// Safety: it writes only when the host supplied a fresh, private
// `nsh-headless-<pid>-<n>` directory (the NSH headless runner creates those
// under the system temp directory). Running this file directly in a desktop
// or `nsh run` host, where `dataDir` is the real app data directory, reports
// `skipped` without reading or modifying anything. It never touches `~/.ssh`;
// host-import fixtures inject a deterministic SSH source instead.

const VAULT_SEED = '{"version":1,"hosts":[],"keys":[],"identities":[],"knownHosts":[]}';
const VAULT_KEY_SEED = "fixture-vault-key-sentinel";
const TRUST_SEED = '{"version":1,"rules":[],"events":[]}';
const THEME_SEED = '{"version":1,"themes":[]}';
const HISTORY_SEED = '{"version":1,"records":[]}';
const SHELL_SCRIPT = "# scanline data isolation fixture\n";
const HEADLESS_DIR = /^nsh-headless-\d+-\d+$/;
const REPORT_CHUNK_CHARS = 96;

const chunks = signal<string[]>(["pending"]);

function setReport(value: unknown): void {
  const text = JSON.stringify(value);
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += REPORT_CHUNK_CHARS) {
    parts.push(text.slice(i, i + REPORT_CHUNK_CHARS));
  }
  chunks.set(parts);
}

interface DirCheck {
  isolated: boolean;
  mode: number;
}

async function checkDataDir(dir: string): Promise<DirCheck> {
  if (dir.length === 0 || !HEADLESS_DIR.test(basename(dir))) {
    return { isolated: false, mode: 0 };
  }
  try {
    const meta = await fs.lstat(dir);
    const mode = meta.mode & 0o777;
    const privateDir = os.platform() === "windows" || (mode & 0o077) === 0;
    return {
      isolated: !meta.isSymbolicLink() && meta.isDirectory() && privateDir,
      mode,
    };
  } catch {
    return { isolated: false, mode: 0 };
  }
}

async function prepare(): Promise<void> {
  const dataDir = process.dataDir;
  if (dataDir === null || dataDir.length === 0) {
    setReport({ skipped: "no dataDir", dataDir });
    return;
  }
  const check = await checkDataDir(dataDir);
  if (!check.isolated) {
    setReport({ skipped: "not an isolated headless dataDir", dataDir });
    return;
  }
  const initialFiles = (await fs.readdir(dataDir)).slice().sort();
  if (initialFiles.length !== 0) {
    setReport({ skipped: "headless dataDir is not empty", dataDir });
    return;
  }

  const configPath = configFilePath();
  const theme = defaultThemePersistence();
  const history = defaultHistoryPersistence();
  // Capture read-only initial state before the first write so tests can prove
  // this app started with empty Storage and no pre-existing files.
  const initialThemeRead = theme === null ? null : await theme.read();
  const initialHistoryRead = history === null ? null : await history.read();

  const configResult = await saveConfigPatch(
    { appearance: { theme: "ice" } },
    { apply: false },
  );
  const pluginResult = await savePluginSetting("demo", "mode", "fast", {
    apply: false,
  });

  const vault = defaultVaultPersistence();
  const vaultPath = await vault.write("vault.json", VAULT_SEED);
  const vaultRead = await vault.read("vault.json");
  const vaultKeyPath = await vault.write("vault.key", VAULT_KEY_SEED);
  const vaultKeyRead = await vault.read("vault.key");

  const trust = defaultTrustPersistence();
  const trustPath = await trust.write("rules.json", TRUST_SEED);
  const trustRead = await trust.read("rules.json");

  const shellPath = await ShellIntegration.writeBashRc(SHELL_SCRIPT);
  const shellRead =
    shellPath === null ? null : await fs.readFile(shellPath, "utf8");

  let themeRead: string | null = null;
  if (theme !== null) {
    await theme.write(THEME_SEED);
    themeRead = await theme.read();
  }
  let historyRead: string | null = null;
  if (history !== null) {
    await history.write(HISTORY_SEED);
    historyRead = await history.read();
  }

  const configText =
    configPath === null ? null : await fs.readFile(configPath, "utf8");
  const files = (await fs.readdir(dataDir)).slice().sort();

  setReport({
    dataDir,
    dataDirMode: check.mode,
    initialFiles,
    configPath,
    configResult,
    pluginResult,
    configText,
    vaultPath,
    vaultRead,
    vaultKeyPath,
    vaultKeyRead,
    trustPath,
    trustRead,
    shellPath,
    shellRead,
    themeAvailable: theme !== null,
    initialThemeRead,
    themeRead,
    historyAvailable: history !== null,
    initialHistoryRead,
    historyRead,
    extensionCount: Extensions.list().length,
    files,
  });
}

prepare().catch((error) => {
  setReport({ error: String(error) });
});

function DataIsolationFixture() {
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={{ width: 720, height: 420 }}
      titleBar={{ style: "hidden", height: 0 }}
    >
      <View class="flex-1">
        <Each of={chunks()} key="index">
          {(chunk) => (
            <Text testID="fixture-isolation" class="p-2 text-(length:--text-micro)">
              {chunk()}
            </Text>
          )}
        </Each>
      </View>
    </Window>
  );
}

mount(() => <DataIsolationFixture />);
