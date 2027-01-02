import { join } from "path";
import { expect, open as openBase, test } from "nsh/test";
import { ShellIntegration, TrustStore, VaultStore } from "scanline-native";

import {
  configFilePath,
  saveConfigPatch,
  savePluginSetting,
} from "../settings/runtime";
import { defaultVaultPersistence } from "../vault/store";
import { defaultHistoryPersistence } from "./historyStore";
import { defaultThemePersistence } from "./themeStorage";
import { defaultTrustPersistence } from "./trustStorage";

const VAULT_SEED = '{"version":1,"hosts":[],"keys":[],"identities":[],"knownHosts":[]}';
const VAULT_KEY_SEED = "fixture-vault-key-sentinel";
const TRUST_SEED = '{"version":1,"rules":[],"events":[]}';
const THEME_SEED = '{"version":1,"themes":[]}';
const HISTORY_SEED = '{"version":1,"records":[]}';
const SHELL_SCRIPT = "# scanline data isolation fixture\n";
// Invalid sentinels: if a future host unexpectedly writes despite a null
// JS dataDir, this payload is visibly not a valid vault, trust rule or rc.
const NO_DIR_VAULT_SENTINEL = "data-isolation-sentinel-vault";
const NO_DIR_TRUST_SENTINEL = "data-isolation-sentinel-trust";
const NO_DIR_SHELL_SENTINEL = "# data-isolation-sentinel-shell\n";

interface IsolationReport {
  skipped?: string;
  error?: string;
  dataDir: string | null;
  dataDirMode: number;
  initialFiles: string[];
  configPath: string | null;
  configResult: { ok: boolean; error?: string };
  pluginResult: { ok: boolean; error?: string };
  configText: string | null;
  vaultPath: string | null;
  vaultRead: string | null;
  vaultKeyPath: string | null;
  vaultKeyRead: string | null;
  trustPath: string | null;
  trustRead: string | null;
  shellPath: string | null;
  shellRead: string | null;
  themeAvailable: boolean;
  initialThemeRead: string | null;
  themeRead: string | null;
  historyAvailable: boolean;
  initialHistoryRead: string | null;
  historyRead: string | null;
  extensionCount: number;
  files: string[];
}

function parseReport(app: Awaited<ReturnType<typeof openBase>>): IsolationReport {
  const text = app.texts("id:fixture-isolation").join("");
  expect(text).not.toBe("pending");
  return JSON.parse(text) as IsolationReport;
}

async function openFixture(): Promise<{
  app: Awaited<ReturnType<typeof openBase>>;
  report: IsolationReport;
}> {
  // Use openBase rather than testSupport.open: this fixture must exercise the
  // real ShellIntegration writer, and it never starts a shell.
  const app = await openBase("./DataIsolationFixture.tsx", {
    width: 720,
    height: 420,
  });
  await app.waitUntil(
    () => {
      const text = app.texts("id:fixture-isolation").join("");
      return (
        app.shows("id:fixture-isolation") &&
        text.startsWith("{") &&
        text.endsWith("}")
      );
    },
    { timeout: 10000 },
  );
  return { app, report: parseReport(app) };
}

test("hosts without a data directory never fall back to real user paths", async () => {
  // Native headless unit-test host (no app engine context, no web Storage).
  expect(process.dataDir).toBe(null);
  expect(configFilePath()).toBe(null);
  expect(defaultThemePersistence()).toBe(null);
  expect(defaultHistoryPersistence()).toBe(null);

  // Native stores report "no data directory" instead of writing to HOME or a
  // default app-data path. Probe reads first so an inconsistent future host
  // fails before any write call is attempted.
  expect(await VaultStore.read("vault.json")).toBe(null);
  expect(await VaultStore.read("vault.key")).toBe(null);
  expect(await TrustStore.read("rules.json")).toBe(null);
  expect(await defaultVaultPersistence().read("vault.json")).toBe(null);
  expect(await defaultTrustPersistence().read("rules.json")).toBe(null);

  expect(await VaultStore.write("vault.json", NO_DIR_VAULT_SENTINEL)).toBe(null);
  expect(await VaultStore.write("vault.key", VAULT_KEY_SEED)).toBe(null);
  expect(await TrustStore.write("rules.json", NO_DIR_TRUST_SENTINEL)).toBe(null);
  expect(
    await ShellIntegration.writeBashRc(NO_DIR_SHELL_SENTINEL),
  ).toBe(null);
  expect(
    await defaultVaultPersistence().write("vault.json", NO_DIR_VAULT_SENTINEL),
  ).toBe(null);
  expect(
    await defaultTrustPersistence().write("rules.json", NO_DIR_TRUST_SENTINEL),
  ).toBe(null);

  // Settings and plugin settings fail closed instead of creating files.
  expect(
    await saveConfigPatch({ appearance: { theme: "ice" } }, { apply: false }),
  ).toEqual({ ok: false, error: "config path unavailable" });
  expect(
    await savePluginSetting("demo", "mode", "fast", { apply: false }),
  ).toEqual({ ok: false, error: "config path unavailable" });
});

test("default persistence writes only under the headless isolated dataDir", async () => {
  const first = await openFixture();
  const report = first.report;
  expect(report.error).toBeUndefined();
  expect(report.skipped).toBeUndefined();
  const dataDir = report.dataDir;
  expect(dataDir).not.toBe(null);
  if (dataDir === null) return;

  // The fixture only writes to a fresh, owner-private headless temp directory
  // named by NSH's runner; anything else is reported as skipped.
  expect(dataDir.length).toBeGreaterThan(0);
  expect(report.initialFiles).toEqual([]);
  expect(report.dataDirMode & 0o077).toBe(0);
  expect(report.initialThemeRead).toBe(null);
  expect(report.initialHistoryRead).toBe(null);

  // Settings and plugin persistence use <dataDir>/scanline.toml.
  expect(report.configPath).toBe(join(dataDir, "scanline.toml"));
  expect(report.configResult).toEqual({ ok: true });
  expect(report.pluginResult).toEqual({ ok: true });
  expect(report.configText).toContain('[appearance]\ntheme = "ice"');
  expect(report.configText).toContain('[plugin_settings."demo"]\nmode = "fast"');

  // Native vault/trust/shell writers return paths under the same dataDir and
  // preserve the exact bytes written.
  expect(report.vaultPath).toBe(join(dataDir, "vault", "vault.json"));
  expect(report.vaultRead).toBe(VAULT_SEED);
  expect(report.vaultKeyPath).toBe(join(dataDir, "vault", "vault.key"));
  expect(report.vaultKeyRead).toBe(VAULT_KEY_SEED);
  expect(report.trustPath).toBe(join(dataDir, "trust", "rules.json"));
  expect(report.trustRead).toBe(TRUST_SEED);
  expect(report.shellPath).toBe(
    join(dataDir, "shell-integration", "bash.rc"),
  );
  expect(report.shellRead).toBe(SHELL_SCRIPT);

  // Theme and history defaults use NSH Storage scoped to this headless app.
  expect(report.themeAvailable).toBe(true);
  expect(report.themeRead).toBe(THEME_SEED);
  expect(report.historyAvailable).toBe(true);
  expect(report.historyRead).toBe(HISTORY_SEED);
  const stored = first.app.storage();
  expect(Object.keys(stored).sort()).toEqual([
    "scanline.history.v1",
    "scanline.themes.v1",
  ]);
  expect(stored["scanline.themes.v1"]).toBe(THEME_SEED);
  expect(stored["scanline.history.v1"]).toBe(HISTORY_SEED);

  // Headless apps must not see host-installed NSH extensions. Extension
  // install/activate storage is covered by kernel/NshExtensions tests; this
  // assertion guards against leaking the host extension directory into tests.
  expect(report.extensionCount).toBe(0);

  expect(report.files).toContain("scanline.toml");
  expect(report.files).toContain("vault");
  expect(report.files).toContain("trust");
  expect(report.files).toContain("shell-integration");

  // A second headless app gets its own fresh dataDir and empty Storage, so
  // neither files nor NSH Storage leak across app instances.
  const second = await openFixture();
  expect(second.report.error).toBeUndefined();
  expect(second.report.skipped).toBeUndefined();
  expect(second.report.dataDir).not.toBe(null);
  expect(second.report.dataDir).not.toBe(dataDir);
  expect(second.report.initialFiles).toEqual([]);
  expect(second.report.initialThemeRead).toBe(null);
  expect(second.report.initialHistoryRead).toBe(null);
  expect(Object.keys(second.app.storage()).sort()).toEqual([
    "scanline.history.v1",
    "scanline.themes.v1",
  ]);
  expect(first.app.storage()["scanline.themes.v1"]).toBe(THEME_SEED);
});
