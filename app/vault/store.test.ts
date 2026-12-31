import { expect, test } from "nsh/test";

import {
  emptyVault,
  parseVault,
  type HostEntry,
} from "./model";
import { encodeVaultKey, randomVaultKey } from "./sshKey";
import { VaultController, type VaultPersistence } from "./store";

function memoryPersistence(initial: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(initial));
  const writes: string[] = [];
  const persistence: VaultPersistence = {
    read: async (name) => files.get(name) ?? null,
    write: async (name, content) => {
      writes.push(name);
      files.set(name, content);
      return name;
    },
  };
  return { files, writes, persistence };
}

function controller(persistence: VaultPersistence | null, now = 1_700_000_000_000) {
  let counter = 0;
  const hostIds = ["h1", "h2", "h3", "h4", "h5"];
  const keyIds = ["k1", "k2", "k3"];
  return new VaultController({
    persistence,
    now: () => now,
    id: () => {
      const id = counter;
      counter += 1;
      return id < hostIds.length && counter <= hostIds.length
        ? hostIds[id]!
        : keyIds[id - hostIds.length] ?? `id-${id}`;
    },
  });
}

const webDraft = {
  name: "web-prod-01",
  group: "Production",
  protocol: "ssh" as const,
  address: "203.0.113.10",
  port: "22",
  username: "deploy",
  auth: "password" as const,
  keyId: "",
  services: ["terminal"] as const,
};

test("first start creates the machine key and saves hosts atomically", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  expect(vault.ready()).toBe(true);
  expect(memory.files.has("vault.key")).toBe(true);
  expect(memory.files.has("vault.json")).toBe(false);

  const created = await vault.saveHost(null, webDraft);
  expect(created.ok).toBe(true);
  const host = created.ok ? created.host : null;
  expect(host?.id).toBe("h1");
  expect(host?.port).toBe(22);
  expect(host?.lastConnectedAt).toBe(null);
  expect(memory.writes).toEqual(["vault.key", "vault.json"]);
  const stored = parseVault(memory.files.get("vault.json")!);
  expect(stored.hosts.map((h) => h.name)).toEqual(["web-prod-01"]);

  // A fresh controller sees the same vault from disk.
  const second = controller(memory.persistence);
  await second.start();
  expect(second.data().hosts.map((h) => h.name)).toEqual(["web-prod-01"]);
});

test("saveHost validates, updates, duplicates and deletes", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const created = await vault.saveHost(null, webDraft);
  expect(created.ok).toBe(true);
  const id = created.ok ? created.host.id : "";

  const invalid = await vault.saveHost(null, { ...webDraft, name: " " });
  expect(invalid).toEqual({ ok: false, error: "name" });

  const updated = await vault.saveHost(id, {
    ...webDraft,
    name: "web-renamed",
    port: 2222,
    group: "Ops",
    services: ["terminal", "sftp"],
  });
  expect(updated.ok && updated.host.name).toBe("web-renamed");
  expect(updated.ok && updated.host.port).toBe(2222);
  expect(updated.ok && updated.host.services).toEqual(["terminal", "sftp"]);
  expect(vault.data().hosts.length).toBe(1);

  const copy = await vault.duplicateHost(id);
  expect(copy.ok && copy.host.name).toBe("web-renamed copy");
  expect(vault.data().hosts.length).toBe(2);
  expect(vault.data().hosts[1]!.id).not.toBe(id);

  expect(await vault.deleteHost(id)).toEqual({ ok: true });
  expect(vault.data().hosts.map((h) => h.name)).toEqual(["web-renamed copy"]);
  expect(await vault.deleteHost("missing")).toEqual({
    ok: false,
    error: "notFound",
  });
});

test("generated keys are encrypted, referenced keys cannot be deleted", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const generated = await vault.generateKey({
    name: "",
    algorithm: "ed25519",
    passphrase: "secret passphrase",
  });
  expect(generated.ok).toBe(true);
  const key = generated.ok ? generated.key : null;
  expect(key?.name).toBe("ed25519");
  expect(key?.passphraseProtected).toBe(true);
  expect(key?.fingerprint.startsWith("SHA256:")).toBe(true);
  expect(key?.encryptedPrivateKey.startsWith("v2.passphrase.")).toBe(true);
  expect(key?.encryptedPrivateKey).not.toContain("OPENSSH PRIVATE KEY");
  const stored = parseVault(memory.files.get("vault.json")!);
  expect(stored.keys[0]!.encryptedPrivateKey).toBe(key?.encryptedPrivateKey);
  expect(memory.files.get("vault.json")!).not.toContain("OPENSSH PRIVATE KEY");

  const duplicate = await vault.generateKey({
    name: "ed25519",
    algorithm: "ed25519",
    passphrase: "",
  });
  expect(duplicate).toEqual({ ok: false, error: "nameTaken" });

  const host = await vault.saveHost(null, {
    ...webDraft,
    auth: "key",
    keyId: key!.id,
  });
  expect(host.ok).toBe(true);
  const hostId = host.ok ? host.host.id : "";
  expect(await vault.deleteKey(key!.id)).toEqual({
    ok: false,
    error: "referenced",
  });
  expect(await vault.renameKey(key!.id, "build-key")).toEqual({ ok: true });
  expect(vault.data().keys[0]!.name).toBe("build-key");
  expect(await vault.renameKey(key!.id, "build-key")).toEqual({ ok: true });
  expect(
    await vault.saveHost(hostId, {
      ...webDraft,
      auth: "password",
      keyId: "",
    }),
  ).toMatchObject({ ok: true, host: { keyId: "" } });
  expect(await vault.deleteKey(key!.id)).toEqual({ ok: true });
  expect(vault.data().keys.length).toBe(0);
});

test("storage failures keep the previous vault and corrupt files report a load error", async () => {
  const memory = memoryPersistence();
  let failWrites = false;
  const flaky: VaultPersistence = {
    read: memory.persistence.read,
    write: async (name, content) => {
      if (failWrites) throw new Error("disk full");
      return memory.persistence.write(name, content);
    },
  };
  const vault = controller(flaky);
  await vault.start();
  const ok = await vault.saveHost(null, webDraft);
  expect(ok.ok).toBe(true);
  failWrites = true;
  const failed = await vault.saveHost(null, { ...webDraft, name: "second" });
  expect(failed).toEqual({ ok: false, error: "storage" });
  expect(vault.storageFailed()).toBe(true);
  expect(vault.data().hosts.length).toBe(1);

  const corrupt = memoryPersistence({
    "vault.key": encodeVaultKey(randomVaultKey()),
    "vault.json": "{broken",
  });
  const broken = controller(corrupt.persistence);
  await broken.start();
  expect(broken.ready()).toBe(true);
  expect(broken.loadError()).toContain("not valid JSON");
  expect(broken.storageFailed()).toBe(true);
  expect(
    await broken.saveHost(null, webDraft),
  ).toEqual({ ok: false, error: "invalid" });

  // Memory-only mode (persistence null) still supports key generation.
  const memoryOnly = controller(null);
  const key = await memoryOnly.generateKey({
    name: "mem",
    algorithm: "ed25519",
    passphrase: "",
  });
  expect(key.ok).toBe(true);
  expect(memoryOnly.data().keys.length).toBe(1);
  expect(emptyVault().hosts).toEqual([]);
});
