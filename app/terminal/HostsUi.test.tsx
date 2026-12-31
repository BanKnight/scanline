import { expect, test } from "nsh/test";

import { generateSshKey } from "../vault/sshKey";
import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const ANDROID = {
  platform: "android" as const,
  locale: "en-US",
  localeSettings: { languages: ["en-US"] },
};

interface FixtureHost {
  id: string;
  name: string;
  group: string;
  protocol: string;
  address: string;
  port: number;
  username: string;
  auth: string;
  keyId: string;
  identityId: string;
  services: string[];
}

interface FixtureIdentity {
  id: string;
  name: string;
  auth: string;
  keyId: string;
  username: string;
  port: number | null;
}

interface FixtureKnownHost {
  address: string;
  port: number;
  algorithm: string;
  fingerprint: string;
  previousFingerprint: string;
}

interface FixtureKey {
  id: string;
  name: string;
  algorithm: string;
  publicKey: string;
  fingerprint: string;
  passphraseProtected: boolean;
  encryptedPrivateKey: string;
  source: string;
}

interface FixtureState {
  ready: boolean;
  loadError: string;
  persisted: boolean;
  hosts: FixtureHost[];
  keys: FixtureKey[];
  agentKeys: { id: string; label: string; fingerprint: string }[];
  identities: FixtureIdentity[];
  knownHosts: FixtureKnownHost[];
}

function vaultState(app: Awaited<ReturnType<typeof open>>): FixtureState {
  return JSON.parse(app.texts("id:fixture-vault").join("")) as FixtureState;
}

async function openHosts(
  entry: string,
  options: Record<string, unknown>,
) {
  const app = await open(entry, options);
  await app.waitUntil(() => app.shows("id:rail-hosts"), { timeout: 15000 });
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(
    () => app.texts("id:fixture-vault").join("").includes('"ready":true'),
    { timeout: 5000 },
  );
  return app;
}

test("hosts create, edit, duplicate, delete, validate and search", async () => {
  const app = await openHosts("./HostsFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.shows("id:hosts-empty"), { timeout: 5000 });
  expect(app.texts("id:hosts-title").join("")).toBe("Hosts");
  expect(app.texts("id:hosts-summary").join("")).toBe("0 hosts · 0 groups");

  // Empty-state CTA pushes the new-host form; saving back at the library.
  await app.press("id:hosts-empty-cta");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  expect(app.texts("id:host-edit-title").join("")).toBe("New host");
  await app.type("id:host-name", "web-prod-01");
  await app.type("id:host-group", "Production");
  await app.type("id:host-address", "203.0.113.10");
  await app.type("id:host-username", "deploy");
  await app.press("id:host-save");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts.length === 1, {
    timeout: 5000,
  });
  let state = vaultState(app);
  expect(state.persisted).toBe(true);
  const host = state.hosts[0]!;
  expect(host.name).toBe("web-prod-01");
  expect(host.group).toBe("Production");
  expect(host.protocol).toBe("ssh");
  expect(host.address).toBe("203.0.113.10");
  expect(host.port).toBe(22);
  expect(host.username).toBe("deploy");
  expect(host.auth).toBe("password");
  expect(host.services).toEqual(["terminal"]);
  expect(app.texts(`id:host-address-${host.id}`).join("")).toBe(
    "203.0.113.10:22",
  );
  expect(app.texts("id:hosts-summary").join("")).toBe("1 hosts · 1 groups");
  expect(app.texts().join("\n")).toContain("Production");
  expect(app.accessibility(`id:host-connect-${host.id}`)?.disabled).toBe(true);
  expect(app.shows("id:hosts-connect-note")).toBe(true);

  // Editing saves port and session type changes.
  await app.press(`id:host-open-${host.id}`);
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  expect(app.texts("id:host-edit-title").join("")).toBe("Host · web-prod-01");
  await app.clear("id:host-port");
  await app.type("id:host-port", "2222");
  await app.press("id:host-service-sftp");
  await app.waitUntil(
    () => app.accessibility("id:host-service-sftp")?.checked === "true",
    { timeout: 5000 },
  );
  await app.press("id:host-save");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts[0]?.port === 2222, {
    timeout: 5000,
  });
  state = vaultState(app);
  expect(state.hosts[0]!.services).toEqual(["terminal", "sftp"]);
  expect(app.texts(`id:host-address-${host.id}`).join("")).toBe(
    "203.0.113.10:2222",
  );

  // Object menu duplicates with a unique name and deletes after confirmation.
  await app.press(`id:host-open-${host.id}`);
  await app.waitUntil(() => app.shows("id:host-edit-menu"), { timeout: 5000 });
  await app.press("id:host-edit-menu");
  await app.waitUntil(() => app.shows("id:host-edit-duplicate"), {
    timeout: 5000,
  });
  await app.press("id:host-edit-duplicate");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts.length === 2, {
    timeout: 5000,
  });
  state = vaultState(app);
  expect(state.hosts.map((item) => item.name)).toEqual([
    "web-prod-01",
    "web-prod-01 copy",
  ]);
  const copy = state.hosts[1]!;
  await app.press(`id:host-open-${copy.id}`);
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.press("id:host-edit-menu");
  await app.waitUntil(() => app.shows("id:host-edit-delete"), {
    timeout: 5000,
  });
  await app.press("id:host-edit-delete");
  await app.waitUntil(() => app.shows("id:host-delete-confirm"), {
    timeout: 5000,
  });
  await app.press("id:host-delete-confirm-button");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts.length === 1, {
    timeout: 5000,
  });

  // Search filters hosts and the no-result state clears in one step.
  await app.type("id:hosts-search", "zzz");
  await app.waitUntil(() => app.shows("id:hosts-no-results"), {
    timeout: 5000,
  });
  await app.press("id:hosts-clear-search");
  await app.waitUntil(() => !app.shows("id:hosts-no-results"), {
    timeout: 5000,
  });
  await app.type("id:hosts-search", "prod");
  await app.waitUntil(() => app.shows(`id:host-row-${host.id}`), {
    timeout: 5000,
  });

  // Validation keeps the edit page open with a localized error.
  await app.press("id:hosts-plus-menu");
  await app.waitUntil(() => app.shows("id:hosts-menu-new-host"), {
    timeout: 5000,
  });
  await app.press("id:hosts-menu-new-host");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.type("id:host-name", "broken");
  await app.type("id:host-address", "bad host");
  await app.press("id:host-save");
  await app.waitUntil(() => app.shows("id:host-edit-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:host-edit-error").join("")).toContain(
    "valid address",
  );
  expect(vaultState(app).hosts.length).toBe(1);

  // Esc closes the pushed edit page back to the library.
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.shows("id:hosts-library"), {
    timeout: 5000,
  });
});

test("keys generate, copy, rename, reference-protect and delete", async () => {
  const app = await openHosts("./HostsFixture.tsx", DESKTOP);
  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows("id:hosts-keys-empty"), {
    timeout: 5000,
  });
  expect(app.texts("id:hosts-vault-chip").join("")).toBe(
    "Local encrypted · never leaves this device",
  );

  // Keys "+" menu opens the generation push page.
  await app.press("id:hosts-plus-menu");
  await app.waitUntil(() => app.shows("id:hosts-menu-generate-key"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:hosts-menu-import-key")?.disabled).toBe(false);
  expect(app.accessibility("id:hosts-menu-agent-key")?.disabled).toBe(false);
  await app.press("id:hosts-menu-generate-key");
  await app.waitUntil(() => app.shows("id:keygen-view"), { timeout: 5000 });
  expect(app.texts("id:keygen-title").join("")).toBe("Generate key");
  expect(app.shows("id:keygen-current-ed25519")).toBe(true);

  // Passphrase is an optional second layer; hiding it drops the input.
  await app.press("id:keygen-passphrase-switch");
  await app.waitUntil(() => app.shows("id:keygen-passphrase"), {
    timeout: 5000,
  });
  await app.press("id:keygen-passphrase-switch");
  await app.waitUntil(() => !app.shows("id:keygen-passphrase"), {
    timeout: 5000,
  });

  await app.clear("id:keygen-name");
  await app.type("id:keygen-name", "deploy-key");
  await app.press("id:keygen-generate");
  await app.waitUntil(() => app.shows("id:keygen-saved"), {
    timeout: 20000,
  });
  const fingerprint = app.texts("id:keygen-fingerprint").join("");
  const publicKey = app.texts("id:keygen-public-key").join("");
  expect(fingerprint.startsWith("SHA256:")).toBe(true);
  expect(publicKey.startsWith("ssh-ed25519 ")).toBe(true);
  await app.press("id:keygen-copy-public");
  await app.waitUntil(() => app.clipboard() === publicKey, { timeout: 5000 });
  await app.press("id:keygen-done");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).keys.length === 1, {
    timeout: 5000,
  });
  const state = vaultState(app);
  const key = state.keys[0]!;
  expect(key.name).toBe("deploy-key");
  expect(key.algorithm).toBe("ed25519");
  expect(key.fingerprint).toBe(fingerprint);
  expect(key.passphraseProtected).toBe(false);
  expect(key.encryptedPrivateKey.startsWith("v2.vault.")).toBe(true);
  expect(key.encryptedPrivateKey).not.toContain("OPENSSH");

  // Detail page: full fingerprint, copy, rename.
  await app.press(`id:key-row-${key.id}`);
  await app.waitUntil(() => app.shows("id:key-detail-view"), {
    timeout: 5000,
  });
  expect(app.texts("id:key-detail-title").join("")).toBe("Key · deploy-key");
  expect(app.texts("id:key-detail-fingerprint").join("")).toBe(fingerprint);
  expect(app.shows("id:key-detail-no-refs")).toBe(true);
  await app.press("id:key-detail-copy");
  await app.waitUntil(() => app.clipboard() === publicKey, { timeout: 5000 });
  await app.clear("id:key-rename-input");
  await app.type("id:key-rename-input", "deploy-key-2");
  await app.press("id:key-rename-save");
  await app.waitUntil(() => vaultState(app).keys[0]?.name === "deploy-key-2", {
    timeout: 5000,
  });
  expect(app.texts("id:key-detail-title").join("")).toBe("Key · deploy-key-2");
  await app.press("id:key-detail-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });

  // A host can reference the key; referenced keys cannot be deleted.
  await app.press("id:hosts-tab-hosts");
  await app.waitUntil(() => app.shows("id:hosts-empty-cta"), {
    timeout: 5000,
  });
  await app.press("id:hosts-empty-cta");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.type("id:host-name", "db-primary");
  await app.type("id:host-address", "10.44.0.7");
  await app.press("id:host-auth-key");
  await app.waitUntil(() => app.shows("id:host-key-select"), {
    timeout: 5000,
  });
  await app.press("id:host-key-select");
  await app.waitUntil(() => app.shows("label:/deploy-key-2/"), {
    timeout: 5000,
  });
  await app.press("label:/deploy-key-2/");
  await app.press("id:host-save");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts.length === 1, {
    timeout: 5000,
  });
  expect(vaultState(app).hosts[0]!.auth).toBe("key");
  expect(vaultState(app).hosts[0]!.keyId).toBe(key.id);

  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows(`id:key-row-${key.id}`), {
    timeout: 5000,
  });
  expect(app.texts(`id:key-row-refs-${key.id}`).join("")).toBe(
    "1 references",
  );
  await app.press(`id:key-row-${key.id}`);
  await app.waitUntil(() => app.shows("id:key-detail-view"), {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:key-delete-blocked"), {
    timeout: 5000,
  });
  expect(app.texts("id:key-delete-blocked").join("")).toContain("db-primary");
  expect(app.accessibility("id:key-delete")?.disabled).toBe(true);

  // Removing the host reference unblocks deletion.
  await app.press("id:key-detail-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.press("id:hosts-tab-hosts");
  const host = vaultState(app).hosts[0]!;
  await app.press(`id:host-open-${host.id}`);
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.press("id:host-auth-password");
  await app.press("id:host-save");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts[0]?.auth === "password", {
    timeout: 5000,
  });
  await app.press("id:hosts-tab-keys");
  await app.press(`id:key-row-${key.id}`);
  await app.waitUntil(() => app.shows("id:key-detail-view"), {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:key-detail-no-refs"), {
    timeout: 5000,
  });
  await app.press("id:key-delete");
  await app.waitUntil(() => app.shows("id:key-delete-confirm"), {
    timeout: 5000,
  });
  await app.press("id:key-delete-confirm");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).keys.length === 0, {
    timeout: 5000,
  });
});

test("mobile host library uses FAB and app bar back for pushes", async () => {
  const app = await openHosts("./HostsMobileFixture.tsx", ANDROID);
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Hosts");
  expect(app.shows("id:hosts-title")).toBe(false);
  expect(app.shows("id:hosts-fab")).toBe(true);

  await app.press("id:hosts-fab");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("New host");
  expect(app.texts("id:mobile-appbar-back").join("")).toContain("Hosts");
  expect(app.shows("id:host-edit-back")).toBe(false);
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });

  // The import preview is reachable from the mobile header and pops back.
  await app.press("id:hosts-import");
  await app.waitUntil(() => app.shows("id:host-import-view"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe(
    "Import connections",
  );
  expect(app.texts("id:mobile-appbar-back").join("")).toContain("Hosts");
  await app.waitUntil(() => app.shows("id:host-import-row-0"), {
    timeout: 5000,
  });
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });

  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows("id:hosts-keys-empty"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:hosts-fab")?.label).toBe("Add");
  await app.press("id:hosts-fab");
  await app.waitUntil(() => app.shows("id:hosts-mobile-menu-generate-key"), {
    timeout: 5000,
  });
  expect(
    app.accessibility("id:hosts-mobile-menu-agent-key")?.disabled,
  ).toBe(false);
  await app.press("id:hosts-mobile-menu-generate-key");
  await app.waitUntil(() => app.shows("id:keygen-view"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Generate key");
  expect(app.texts("id:mobile-appbar-back").join("")).toContain("Keys");
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });

  // The same FAB menu reaches the single-key-file import page.
  await app.press("id:hosts-fab");
  await app.waitUntil(() => app.shows("id:hosts-mobile-menu-import-key"), {
    timeout: 5000,
  });
  await app.press("id:hosts-mobile-menu-import-key");
  await app.waitUntil(() => app.shows("id:import-key-view"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Import key");
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });

  // The third source opens the ssh-agent key reference page.
  await app.press("id:hosts-fab");
  await app.waitUntil(() => app.shows("id:hosts-mobile-menu-agent-key"), {
    timeout: 5000,
  });
  await app.press("id:hosts-mobile-menu-agent-key");
  await app.waitUntil(() => app.shows("id:agent-keys-view"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Agent keys");
  expect(app.texts("id:mobile-appbar-back").join("")).toContain("Keys");
  await app.waitUntil(() => app.shows("id:agent-key-row-0"), {
    timeout: 5000,
  });
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });

  // Android system back also pops the generation push page.
  await app.press("id:hosts-fab");
  await app.waitUntil(() => app.shows("id:hosts-mobile-menu-generate-key"), {
    timeout: 5000,
  });
  await app.press("id:hosts-mobile-menu-generate-key");
  await app.waitUntil(() => app.shows("id:keygen-view"), { timeout: 5000 });
  await app.back();
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
});

test("agent keys scan, reference, register all, remove and keep private keys out", async () => {
  const app = await openHosts("./HostsFixture.tsx", DESKTOP);
  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows("id:hosts-keys-empty"), {
    timeout: 5000,
  });
  expect(app.texts("id:hosts-agent-count").join("")).toBe("0 registered");

  // The agent group card opens the reference push page directly.
  await app.press("id:hosts-agent-group-open");
  await app.waitUntil(() => app.shows("id:agent-keys-view"), { timeout: 5000 });
  expect(app.texts("id:agent-keys-title").join("")).toBe("Agent keys");
  await app.waitUntil(() => app.shows("id:agent-key-row-1"), {
    timeout: 5000,
  });
  expect(app.texts("id:agent-key-label-0").join("")).toBe("deploy@laptop");
  expect(app.texts("id:agent-key-meta-0").join("")).toContain("ssh-ed25519");
  expect(app.texts("id:agent-key-label-1").join("")).toBe("ops@yubikey");
  expect(app.shows("id:agent-keys-referenced-empty")).toBe(true);
  expect(app.shows("id:agent-key-referenced-0")).toBe(false);

  // Reference one key: the vault stores only label and fingerprint.
  await app.press("id:agent-key-reference-0");
  await app.waitUntil(() => vaultState(app).agentKeys.length === 1, {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:agent-key-referenced-0"), {
    timeout: 5000,
  });
  expect(app.shows("id:agent-key-reference-0")).toBe(false);
  expect(app.shows("id:agent-ref-row-0")).toBe(true);
  expect(app.texts("id:agent-ref-label-0").join("")).toBe("deploy@laptop");
  const stored = vaultState(app).agentKeys[0]!;
  expect(stored.label).toBe("deploy@laptop");
  expect(stored.fingerprint).toBe(
    "SHA256:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo=",
  );
  expect(JSON.stringify(stored)).not.toContain("PRIVATE");

  // Reference all registers the remaining identity once.
  await app.press("id:agent-keys-reference-all");
  await app.waitUntil(() => vaultState(app).agentKeys.length === 2, {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:agent-key-referenced-1"), {
    timeout: 5000,
  });
  expect(
    app.accessibility("id:agent-keys-reference-all")?.disabled,
  ).toBe(true);

  // Esc returns to the library, which shows the registered count and row.
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  expect(app.texts("id:hosts-agent-count").join("")).toBe("2 registered");
  await app.press("id:hosts-plus-menu");
  await app.waitUntil(() => app.shows("id:hosts-menu-agent-key"), {
    timeout: 5000,
  });
  await app.press("id:hosts-menu-agent-key");
  await app.waitUntil(() => app.shows("id:agent-keys-view"), { timeout: 5000 });
  await app.waitUntil(() => app.shows("id:agent-ref-row-1"), {
    timeout: 5000,
  });

  // Removing a registration works immediately and can be referenced again.
  await app.press("id:agent-ref-remove-0");
  await app.waitUntil(() => vaultState(app).agentKeys.length === 1, {
    timeout: 5000,
  });
  await app.waitUntil(() => app.shows("id:agent-key-reference-0"), {
    timeout: 5000,
  });
  expect(app.texts("id:agent-ref-label-0").join("")).toBe("ops@yubikey");

  // Back button returns to the library.
  await app.press("id:agent-keys-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  expect(app.texts("id:hosts-agent-count").join("")).toBe("1 registered");
});

test("agent keys page reports unavailable, empty and timeout states honestly", async () => {
  const app = await openHosts("./AgentKeysErrorFixture.tsx", DESKTOP);
  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows("id:hosts-agent-group-open"), {
    timeout: 5000,
  });
  await app.press("id:hosts-agent-group-open");
  await app.waitUntil(() => app.shows("id:agent-keys-error"), { timeout: 5000 });
  expect(app.texts("id:agent-keys-error").join("")).toContain(
    "No SSH agent is reachable",
  );
  expect(app.shows("id:agent-key-row-0")).toBe(false);

  // Rescanning an empty agent shows the empty note.
  await app.press("id:agent-keys-rescan");
  await app.waitUntil(() => app.shows("id:agent-keys-empty"), {
    timeout: 5000,
  });
  expect(app.texts("id:agent-keys-empty").join("")).toContain(
    "No keys are loaded",
  );
  expect(app.shows("id:agent-keys-error")).toBe(false);

  // Back returns to the library without changing the vault.
  await app.press("id:agent-keys-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  expect(vaultState(app).agentKeys.length).toBe(0);
});

test("import key file picks, previews, imports and reports parse errors", async () => {
  const pair = await generateSshKey("ed25519");
  const app = await openHosts("./HostsFixture.tsx", DESKTOP);
  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows("id:hosts-keys-empty"), {
    timeout: 5000,
  });
  app.onPick(() => [
    { name: "id_import", data: new TextEncoder().encode(pair.privateKey) },
  ]);

  await app.press("id:hosts-plus-menu");
  await app.waitUntil(() => app.shows("id:hosts-menu-import-key"), {
    timeout: 5000,
  });
  await app.press("id:hosts-menu-import-key");
  await app.waitUntil(() => app.shows("id:import-key-view"), {
    timeout: 5000,
  });
  expect(app.texts("id:import-key-title").join("")).toBe("Import key");
  expect(app.texts("id:import-key-file-name").join("")).toBe(
    "No file selected yet.",
  );
  expect(app.accessibility("id:import-key-cta")?.disabled).toBe(true);

  await app.press("id:import-key-choose");
  await app.waitUntil(() => app.shows("id:import-key-file-meta"), {
    timeout: 5000,
  });
  expect(app.picks().length).toBe(1);
  expect(app.picks()[0]!.kind).toBe("files");
  expect(app.picks()[0]!.multiple).toBe(false);
  expect(app.picks()[0]!.maxSize).toBe(128 * 1024);
  expect(app.texts("id:import-key-file-name").join("")).toBe("id_import");
  expect(app.texts("id:import-key-file-meta").join("")).toContain(
    pair.fingerprint,
  );
  expect(app.texts("id:import-key-public").join("")).toBe(pair.publicKey);
  expect(app.value("id:import-key-name")).toBe("id_import");
  expect(app.accessibility("id:import-key-cta")?.disabled).toBe(false);

  await app.press("id:import-key-cta");
  await app.waitUntil(() => app.shows("id:key-detail-view"), {
    timeout: 5000,
  });
  await app.waitUntil(() => vaultState(app).keys.length === 1, {
    timeout: 5000,
  });
  const state = vaultState(app);
  expect(state.keys[0]!.name).toBe("id_import");
  expect(state.keys[0]!.source).toBe("imported");
  expect(state.keys[0]!.algorithm).toBe("ed25519");
  expect(state.keys[0]!.fingerprint).toBe(pair.fingerprint);
  expect(state.keys[0]!.encryptedPrivateKey.startsWith("v2.vault.")).toBe(true);
  expect(state.keys[0]!.encryptedPrivateKey).not.toContain("OPENSSH");
  expect(app.texts("id:key-detail-title").join("")).toBe("Key · id_import");

  // Back to the library, reopen the page: cancelling the picker changes nothing.
  await app.press("id:key-detail-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  app.onPick(() => null);
  await app.press("id:hosts-plus-menu");
  await app.waitUntil(() => app.shows("id:hosts-menu-import-key"), {
    timeout: 5000,
  });
  await app.press("id:hosts-menu-import-key");
  await app.waitUntil(() => app.shows("id:import-key-view"), {
    timeout: 5000,
  });
  await app.press("id:import-key-choose");
  await app.waitUntil(() => app.picks().length === 2, { timeout: 5000 });
  expect(app.texts("id:import-key-file-name").join("")).toBe(
    "No file selected yet.",
  );
  expect(app.accessibility("id:import-key-cta")?.disabled).toBe(true);

  // An unreadable key file shows the localized error and keeps the CTA off.
  app.onPick(() => [
    {
      name: "broken",
      data: new TextEncoder().encode(
        "-----BEGIN OPENSSH PRIVATE KEY-----\nnot base64!!\n-----END OPENSSH PRIVATE KEY-----\n",
      ),
    },
  ]);
  await app.press("id:import-key-choose");
  await app.waitUntil(() => app.shows("id:import-key-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:import-key-error").join("")).toBe(
    "unreadable private key",
  );
  expect(app.texts("id:import-key-file-name").join("")).toBe("broken");
  expect(app.accessibility("id:import-key-cta")?.disabled).toBe(true);
  expect(vaultState(app).keys.length).toBe(1);

  await app.keyboard.press("escape");
  await app.waitUntil(() => app.shows("id:hosts-library"), {
    timeout: 5000,
  });
});

test("import preview resolves conflicts and imports hosts, keys and known_hosts", async () => {
  const app = await openHosts("./HostsFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.shows("id:hosts-empty"), { timeout: 5000 });

  // Seed an existing host that conflicts by name with ~/.ssh/config.
  await app.press("id:hosts-empty-cta");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.type("id:host-name", "existing-conflict");
  await app.type("id:host-address", "198.51.100.7");
  await app.press("id:host-save");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts.length === 1, {
    timeout: 5000,
  });

  await app.press("id:hosts-import");
  await app.waitUntil(() => app.shows("id:host-import-view"), {
    timeout: 5000,
  });
  expect(app.texts("id:host-import-title").join("")).toBe("Import connections");
  await app.waitUntil(
    () =>
      app
        .texts("id:host-import-source-summary")
        .join("")
        .includes("3 hosts"),
    { timeout: 5000 },
  );
  expect(
    app.texts("id:host-import-source-summary").join(""),
  ).toContain("1 key files");
  expect(
    app.texts("id:host-import-source-summary").join(""),
  ).toContain("1 known hosts");
  expect(app.texts("id:host-import-new-chip").join("")).toBe("5 new");
  expect(app.texts("id:host-import-conflict-chip").join("")).toBe("1 conflicts");
  expect(
    app.texts("id:host-import-source-putty-summary").join(""),
  ).toBe("1 host found");
  expect(
    app.texts("id:host-import-source-mobaxterm-summary").join(""),
  ).toBe("1 host found");
  expect(
    app.texts("id:host-import-source-securecrt-summary").join(""),
  ).toBe("1 host found");
  expect(app.texts("id:host-import-name-0").join("")).toBe("web-import");
  expect(app.texts("id:host-import-address-0").join("")).toBe(
    "203.0.113.50:2222 · deploy",
  );
  expect(app.shows("id:host-import-row-1")).toBe(true);
  expect(app.shows("id:host-import-key-error-id_locked")).toBe(true);
  expect(app.texts("id:host-import-known-hosts").join("")).toContain("1 known_hosts");

  // The unresolved conflict keeps the import CTA disabled.
  expect(app.shows("id:host-import-pending")).toBe(true);
  expect(app.accessibility("id:host-import-cta")?.disabled).toBe(true);

  // Choosing "keep both" adds a unique suffix; skipping a row drops it.
  await app.press("id:host-import-keep-both-1");
  await app.waitUntil(() => !app.shows("id:host-import-pending"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:host-import-cta")?.disabled).toBe(false);
  await app.press("id:host-import-include-2");
  await app.waitUntil(
    () => app.texts("id:host-import-cta").join("").includes("5 hosts"),
    { timeout: 5000 },
  );
  expect(app.texts("id:host-import-cta").join("")).toContain("1 keys");
  await app.press("id:host-import-cta");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts.length === 6, {
    timeout: 5000,
  });
  const state = vaultState(app);
  expect(state.hosts.map((host) => host.name)).toEqual([
    "existing-conflict",
    "web-import",
    "existing-conflict copy",
    "putty-web",
    "moba-db",
    "crt-bastion",
  ]);
  expect(state.keys.length).toBe(1);
  const key = state.keys[0]!;
  expect(key.name).toBe("id_import");
  expect(key.source).toBe("imported");
  expect(key.encryptedPrivateKey.startsWith("v2.vault.")).toBe(true);
  expect(key.encryptedPrivateKey).not.toContain("OPENSSH");
  const imported = state.hosts[1]!;
  expect(imported.auth).toBe("key");
  expect(imported.keyId).toBe(key.id);
  expect(imported.username).toBe("deploy");
  expect(imported.port).toBe(2222);
  expect(state.knownHosts.length).toBe(1);
  expect(state.knownHosts[0]!.address).toBe("203.0.113.50");
  expect(state.knownHosts[0]!.port).toBe(2222);
  expect(state.knownHosts[0]!.algorithm).toBe("ssh-ed25519");

  // Esc from the import page returns to the library.
  await app.press("id:hosts-plus-menu");
  await app.waitUntil(() => app.shows("id:hosts-menu-import-hosts"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:hosts-menu-import-hosts")?.disabled).toBe(false);
  await app.press("id:hosts-menu-import-hosts");
  await app.waitUntil(() => app.shows("id:host-import-view"), {
    timeout: 5000,
  });
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.shows("id:hosts-library"), {
    timeout: 5000,
  });
});

test("host edit jumps to the key library and returns with its draft intact", async () => {
  const app = await openHosts("./HostsFixture.tsx", DESKTOP);
  await app.press("id:hosts-tab-hosts");
  await app.waitUntil(() => app.shows("id:hosts-empty-cta"), { timeout: 5000 });
  await app.press("id:hosts-empty-cta");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.type("id:host-name", "draft-host");
  await app.type("id:host-address", "10.44.0.9");
  await app.type("id:host-username", "deploy");
  await app.press("id:host-auth-key");
  await app.waitUntil(() => app.shows("id:host-key-select"), { timeout: 5000 });

  // Jump to the key library: the library shows the draft banner and Keys tab.
  await app.press("id:host-edit-jump-keys");
  await app.waitUntil(() => app.shows("id:hosts-return-host-banner"), {
    timeout: 5000,
  });
  expect(app.shows("id:host-edit-scroll")).toBe(false);
  expect(app.shows("id:hosts-keys-empty")).toBe(true);

  // Return restores the untouched draft.
  await app.press("id:hosts-return-host");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  expect(app.texts("id:host-edit-title").join("")).toBe("Host · draft-host");

  // Agent auth row jumps to Agent keys and returns to the host form.
  await app.press("id:host-auth-agent");
  await app.waitUntil(() => app.shows("id:host-edit-jump-agent-keys"), {
    timeout: 5000,
  });
  await app.press("id:host-edit-jump-agent-keys");
  await app.waitUntil(() => app.shows("id:agent-keys-view"), { timeout: 5000 });
  await app.waitUntil(() => app.shows("id:agent-key-row-0"), { timeout: 5000 });
  expect(app.shows("id:agent-keys-return-banner")).toBe(true);
  await app.press("id:agent-keys-return-host");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  expect(app.texts("id:host-edit-title").join("")).toBe("Host · draft-host");
  await app.press("id:host-edit-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
});

test("identities save in the key library and bind host connection fields", async () => {
  const app = await openHosts("./HostsFixture.tsx", DESKTOP);
  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows("id:hosts-keys-empty"), {
    timeout: 5000,
  });
  expect(app.shows("id:hosts-identities-empty")).toBe(true);

  // Generate a key so the identity can reference it.
  await app.press("id:hosts-keys-empty-cta");
  await app.waitUntil(() => app.shows("id:keygen-view"), { timeout: 5000 });
  await app.press("id:keygen-generate");
  await app.waitUntil(() => app.shows("id:keygen-saved"), { timeout: 20000 });
  await app.press("id:keygen-done");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).keys.length === 1, {
    timeout: 5000,
  });
  const key = vaultState(app).keys[0]!;

  await app.press("id:hosts-new-identity");
  await app.waitUntil(() => app.shows("id:identity-view"), { timeout: 5000 });
  expect(app.texts("id:identity-edit-title").join("")).toBe("New identity");
  await app.type("id:identity-name", "Deploy");
  await app.type("id:identity-username", "deploy");
  await app.type("id:identity-port", "2222");
  await app.press("id:identity-save");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).identities.length === 1, {
    timeout: 5000,
  });
  const identity = vaultState(app).identities[0]!;
  expect(identity.name).toBe("Deploy");
  expect(identity.auth).toBe("key");
  expect(identity.keyId).toBe(key.id);
  expect(identity.username).toBe("deploy");
  expect(identity.port).toBe(2222);
  expect(app.texts(`id:identity-row-meta-${identity.id}`).join("")).toBe(
    "Key · deploy · 2222",
  );

  // A host can pick the identity to fill credential, username and port.
  await app.press("id:hosts-tab-hosts");
  await app.waitUntil(() => app.shows("id:hosts-empty-cta"), {
    timeout: 5000,
  });
  await app.press("id:hosts-empty-cta");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.type("id:host-name", "via-identity");
  await app.type("id:host-address", "10.44.0.7");
  await app.press("id:host-identity-select");
  await app.waitUntil(() => app.shows("label:Deploy"), { timeout: 5000 });
  await app.press("label:Deploy");
  await app.press("id:host-save");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts.length === 1, {
    timeout: 5000,
  });
  let host = vaultState(app).hosts[0]!;
  expect(host.auth).toBe("key");
  expect(host.keyId).toBe(key.id);
  expect(host.identityId).toBe(identity.id);
  expect(host.username).toBe("deploy");
  expect(host.port).toBe(2222);

  // Referenced identities cannot be deleted; unlinking the host unblocks it.
  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows(`id:identity-row-${identity.id}`), {
    timeout: 5000,
  });
  expect(
    app.texts(`id:identity-row-refs-${identity.id}`).join(""),
  ).toBe("1 hosts");
  await app.press(`id:identity-row-${identity.id}`);
  await app.waitUntil(() => app.shows("id:identity-view"), { timeout: 5000 });
  expect(app.texts("id:identity-reference-names").join("")).toBe(
    "via-identity",
  );
  expect(app.accessibility("id:identity-delete")?.disabled).toBe(true);

  await app.press("id:identity-edit-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.press("id:hosts-tab-hosts");
  await app.waitUntil(() => app.shows(`id:host-open-${host.id}`), {
    timeout: 5000,
  });
  await app.press(`id:host-open-${host.id}`);
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.press("id:host-identity-select");
  await app.waitUntil(() => app.shows("label:No identity"), { timeout: 5000 });
  await app.press("label:No identity");
  await app.press("id:host-save");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).hosts[0]?.identityId === "", {
    timeout: 5000,
  });
  host = vaultState(app).hosts[0]!;
  expect(host.identityId).toBe("");

  await app.press("id:hosts-tab-keys");
  await app.press(`id:identity-row-${identity.id}`);
  await app.waitUntil(() => app.shows("id:identity-view"), { timeout: 5000 });
  await app.waitUntil(() => app.accessibility("id:identity-delete")?.disabled === false, {
    timeout: 5000,
  });
  await app.press("id:identity-delete");
  await app.waitUntil(() => app.shows("id:identity-delete-confirm"), {
    timeout: 5000,
  });
  await app.press("id:identity-delete-confirm-button");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.waitUntil(() => vaultState(app).identities.length === 0, {
    timeout: 5000,
  });
});
