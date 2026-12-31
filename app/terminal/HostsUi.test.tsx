import { expect, test } from "nsh/test";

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
  services: string[];
}

interface FixtureKey {
  id: string;
  name: string;
  algorithm: string;
  publicKey: string;
  fingerprint: string;
  passphraseProtected: boolean;
  encryptedPrivateKey: string;
}

interface FixtureState {
  ready: boolean;
  loadError: string;
  persisted: boolean;
  hosts: FixtureHost[];
  keys: FixtureKey[];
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
  expect(app.accessibility("id:hosts-menu-import-key")?.disabled).toBe(true);
  expect(app.accessibility("id:hosts-menu-agent-key")?.disabled).toBe(true);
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

  await app.press("id:hosts-tab-keys");
  await app.waitUntil(() => app.shows("id:hosts-keys-empty"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:hosts-fab")?.label).toBe("New key");
  await app.press("id:hosts-fab");
  await app.waitUntil(() => app.shows("id:keygen-view"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Generate key");
  expect(app.texts("id:mobile-appbar-back").join("")).toContain("Keys");
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });

  // Android system back also pops the generation push page.
  await app.press("id:hosts-fab");
  await app.waitUntil(() => app.shows("id:keygen-view"), { timeout: 5000 });
  await app.back();
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
});
