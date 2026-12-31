import { expect, test } from "nsh/test";

import {
  emptyVault,
  parseVault,
  type HostEntry,
  type TunnelRuleDraft,
} from "./model";
import { encodeVaultKey, generateSshKey, randomVaultKey } from "./sshKey";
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

test("identities save, reference-protect keys and delete cleanly", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const generated = await vault.generateKey({
    name: "deploy-key",
    algorithm: "ed25519",
    passphrase: "",
  });
  expect(generated.ok).toBe(true);
  const keyId = generated.ok ? generated.key.id : "";

  const saved = await vault.saveIdentity(null, {
    name: "Deploy",
    auth: "key",
    keyId,
    username: "deploy",
    port: "2222",
  });
  expect(saved.ok).toBe(true);
  const identityId = saved.ok ? saved.identity.id : "";
  expect(vault.data().identities.length).toBe(1);
  expect(vault.data().identities[0]!.port).toBe(2222);

  // Duplicate identity names are rejected; edits keep the same id.
  expect(
    await vault.saveIdentity(null, {
      name: "Deploy",
      auth: "agent",
      keyId: "",
      username: "",
      port: null,
    }),
  ).toEqual({ ok: false, error: "nameTaken" });
  const edited = await vault.saveIdentity(identityId, {
    name: "Deploy",
    auth: "key",
    keyId,
    username: "ops",
    port: null,
  });
  expect(edited.ok).toBe(true);
  expect(vault.data().identities[0]!.username).toBe("ops");
  expect(vault.data().identities[0]!.port).toBe(null);

  // A key referenced only through an identity cannot be deleted.
  expect(await vault.deleteKey(keyId)).toEqual({
    ok: false,
    error: "referenced",
  });

  // A host using the identity blocks identity deletion; key deletion still blocked.
  const hostResult = await vault.saveHost(null, {
    ...webDraft,
    name: "via-id",
    auth: "key",
    keyId: "",
    identityId,
    services: ["terminal"],
  });
  expect(hostResult.ok).toBe(true);
  expect(vault.data().hosts[0]!.identityId).toBe(identityId);
  expect(vault.data().hosts[0]!.keyId).toBe(keyId);
  expect(await vault.deleteIdentity(identityId)).toEqual({
    ok: false,
    error: "referenced",
  });

  const hostId = hostResult.ok ? hostResult.host.id : "";
  expect((await vault.deleteHost(hostId)).ok).toBe(true);
  expect((await vault.deleteIdentity(identityId)).ok).toBe(true);
  expect(vault.data().identities).toEqual([]);
  expect((await vault.deleteKey(keyId)).ok).toBe(true);
  expect(await vault.deleteIdentity("missing")).toEqual({
    ok: false,
    error: "notFound",
  });
});

test("applyImport encrypts keys, links hosts and merges known_hosts atomically", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const imported = await generateSshKey("ed25519");
  const before = await vault.saveHost(null, {
    ...webDraft,
    name: "existing",
  });
  expect(before.ok).toBe(true);

  const result = await vault.applyImport({
    keys: [
      {
        name: "id_import",
        algorithm: imported.algorithm,
        publicKey: imported.publicKey,
        fingerprint: imported.fingerprint,
        privateKey: imported.privateKey,
      },
    ],
    hosts: [
      {
        name: "imported-host",
        group: "",
        protocol: "ssh",
        address: "203.0.113.50",
        port: 2222,
        username: "deploy",
        auth: "key",
        keyName: "id_import",
        identityId: "",
        services: ["terminal"],
      },
    ],
    knownHosts: [
      {
        address: "203.0.113.50",
        port: 2222,
        algorithm: "ssh-ed25519",
        fingerprint: imported.fingerprint,
      },
    ],
  });
  expect(result).toEqual({
    ok: true,
    addedHosts: 1,
    addedKeys: 1,
    knownHosts: 1,
  });
  const data = vault.data();
  expect(data.keys.length).toBe(1);
  expect(data.keys[0]!.source).toBe("imported");
  expect(data.keys[0]!.encryptedPrivateKey.startsWith("v2.vault.")).toBe(true);
  expect(data.keys[0]!.encryptedPrivateKey).not.toContain("BEGIN OPENSSH");
  expect(data.hosts.length).toBe(2);
  const host = data.hosts[1]!;
  expect(host.auth).toBe("key");
  expect(host.keyId).toBe(data.keys[0]!.id);
  expect(data.knownHosts[0]!.port).toBe(2222);

  // Re-importing with a new fingerprint keeps the previous one for audit.
  const second = await vault.applyImport({
    keys: [],
    hosts: [],
    knownHosts: [
      {
        address: "203.0.113.50",
        port: 2222,
        algorithm: "ssh-ed25519",
        fingerprint: "SHA256:changed",
      },
    ],
  });
  expect(second.ok).toBe(true);
  expect(vault.data().knownHosts[0]!.fingerprint).toBe("SHA256:changed");
  expect(vault.data().knownHosts[0]!.previousFingerprint).toBe(
    imported.fingerprint,
  );

  // A failing host name conflict aborts the whole batch: no partial key/host.
  const failed = await vault.applyImport({
    keys: [
      {
        name: "id_second",
        algorithm: imported.algorithm,
        publicKey: imported.publicKey,
        fingerprint: "SHA256:other",
        privateKey: imported.privateKey,
      },
    ],
    hosts: [
      {
        name: "existing",
        group: "",
        protocol: "ssh",
        address: "198.51.100.9",
        port: 22,
        username: "",
        auth: "password",
        identityId: "",
        services: ["terminal"],
      },
    ],
  });
  expect(failed).toEqual({ ok: false, error: "nameTaken" });
  expect(vault.data().keys.length).toBe(1);
  expect(vault.data().hosts.length).toBe(2);

  const missingKey = await vault.applyImport({
    keys: [],
    hosts: [
      {
        name: "no-key",
        group: "",
        protocol: "ssh",
        address: "198.51.100.10",
        port: 22,
        username: "",
        auth: "key",
        keyName: "missing",
        identityId: "",
        services: ["terminal"],
      },
    ],
  });
  expect(missingKey).toEqual({ ok: false, error: "keyMissing" });
  expect(vault.data().hosts.length).toBe(2);
});

test("rememberHostKey adds and never overwrites; updateHostKey replaces with audit history", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const key = {
    address: "203.0.113.10",
    port: 22,
    algorithm: "ssh-ed25519",
    fingerprint: "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  };
  expect(await vault.rememberHostKey(key)).toEqual({ ok: true });
  expect(vault.data().knownHosts).toEqual([
    {
      address: "203.0.113.10",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: key.fingerprint,
      addedAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      previousFingerprint: "",
    },
  ]);
  // Re-remembering the same key is idempotent and writes nothing.
  const writesBefore = memory.writes.length;
  expect(await vault.rememberHostKey(key)).toEqual({ ok: true });
  expect(memory.writes.length).toBe(writesBefore);

  // Remembering a different key for the same address+port is refused, not
  // silently overwritten; the explicit update path is required.
  const next = {
    ...key,
    fingerprint: "SHA256:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
  };
  expect(await vault.rememberHostKey(next)).toEqual({
    ok: false,
    error: "invalid",
  });
  expect(await vault.updateHostKey({ ...next, previousFingerprint: "SHA256:stale" })).toEqual({
    ok: false,
    error: "invalid",
  });
  expect(await vault.updateHostKey({ ...next, previousFingerprint: key.fingerprint })).toEqual({
    ok: true,
  });
  expect(vault.data().knownHosts[0]!.fingerprint).toBe(next.fingerprint);
  expect(vault.data().knownHosts[0]!.previousFingerprint).toBe(key.fingerprint);

  // Invalid drafts are rejected before touching the vault.
  expect(
    await vault.rememberHostKey({ ...key, port: 70000 }),
  ).toEqual({ ok: false, error: "invalid" });
  expect(
    await vault.rememberHostKey({ ...key, fingerprint: "MD5:bad" }),
  ).toEqual({ ok: false, error: "invalid" });
  expect(
    await vault.updateHostKey({
      ...key,
      address: "198.51.100.1",
      previousFingerprint: key.fingerprint,
    }),
  ).toEqual({ ok: false, error: "notFound" });
});


test("deleteHost prunes known_hosts only when no remaining host uses the address", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const first = await vault.saveHost(null, { ...webDraft, name: "primary" });
  const second = await vault.saveHost(null, { ...webDraft, name: "secondary" });
  expect(first.ok && second.ok).toBe(true);
  expect(
    await vault.rememberHostKey({
      address: "203.0.113.10",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    }),
  ).toEqual({ ok: true });
  const third = await vault.saveHost(null, {
    ...webDraft,
    name: "other",
    address: "198.51.100.7",
  });
  expect(third.ok).toBe(true);
  expect(
    await vault.rememberHostKey({
      address: "198.51.100.7",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: "SHA256:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
    }),
  ).toEqual({ ok: true });
  expect(vault.data().knownHosts.length).toBe(2);

  const firstId = first.ok ? first.host.id : "";
  expect(await vault.deleteHost(firstId)).toEqual({ ok: true });
  expect(vault.data().knownHosts.map((entry) => entry.address)).toEqual([
    "203.0.113.10",
    "198.51.100.7",
  ]);
  const secondId = second.ok ? second.host.id : "";
  expect(await vault.deleteHost(secondId)).toEqual({ ok: true });
  expect(vault.data().knownHosts.map((entry) => entry.address)).toEqual([
    "198.51.100.7",
  ]);
});

test("importKey encrypts one private key, deduplicates by fingerprint and rejects bad input", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const pair = await generateSshKey("ed25519");
  const imported = await vault.importKey({
    name: "id_import",
    privateKey: pair.privateKey,
  });
  expect(imported.ok).toBe(true);
  if (!imported.ok) return;
  expect(imported.existing).toBe(false);
  expect(imported.key.name).toBe("id_import");
  expect(imported.key.source).toBe("imported");
  expect(imported.key.algorithm).toBe("ed25519");
  expect(imported.key.fingerprint).toBe(pair.fingerprint);
  expect(imported.key.publicKey).toBe(pair.publicKey);
  expect(imported.key.passphraseProtected).toBe(false);
  expect(imported.key.encryptedPrivateKey.startsWith("v2.vault.")).toBe(true);
  expect(memory.files.get("vault.json")!).not.toContain("OPENSSH PRIVATE KEY");

  // Re-importing the same key under another name returns the existing entry.
  const again = await vault.importKey({
    name: "second-name",
    privateKey: pair.privateKey,
  });
  expect(again).toEqual({ ok: true, key: imported.key, existing: true });
  expect(vault.data().keys.length).toBe(1);

  // A different key colliding with an existing name is rejected.
  const other = await generateSshKey("ed25519");
  expect(
    await vault.importKey({ name: "id_import", privateKey: other.privateKey }),
  ).toEqual({ ok: false, error: "nameTaken" });
  expect(
    await vault.importKey({ name: " ", privateKey: other.privateKey }),
  ).toEqual({ ok: false, error: "name" });
  expect(
    await vault.importKey({ name: "broken", privateKey: "not a key" }),
  ).toEqual({ ok: false, error: "unsupported" });
  expect(
    await vault.importKey({
      name: "bad-base64",
      privateKey:
        "-----BEGIN OPENSSH PRIVATE KEY-----\nnot base64!!\n-----END OPENSSH PRIVATE KEY-----\n",
    }),
  ).toEqual({ ok: false, error: "keyInvalid" });

  // Minimal encrypted and unsupported OpenSSH envelopes map to clear codes.
  const enc = new TextEncoder();
  const u32 = (value: number): Uint8Array => {
    const out = new Uint8Array(4);
    out[0] = (value >>> 24) & 0xff;
    out[1] = (value >>> 16) & 0xff;
    out[2] = (value >>> 8) & 0xff;
    out[3] = value & 0xff;
    return out;
  };
  const str = (value: string): Uint8Array => {
    const bytes = enc.encode(value);
    const out = new Uint8Array(4 + bytes.length);
    out.set(u32(bytes.length), 0);
    out.set(bytes, 4);
    return out;
  };
  const bytes = (parts: Uint8Array[]): Uint8Array => {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  };
  const pem = (body: Uint8Array): string => {
    let binary = "";
    for (const byte of body) binary += String.fromCharCode(byte);
    return `-----BEGIN OPENSSH PRIVATE KEY-----\n${btoa(binary)}\n-----END OPENSSH PRIVATE KEY-----\n`;
  };
  const magic = enc.encode("openssh-key-v1\0");
  const encrypted = pem(
    bytes([magic, str("aes256-ctr"), str("bcrypt"), str(""), u32(0)]),
  );
  expect(
    await vault.importKey({ name: "enc", privateKey: encrypted }),
  ).toEqual({ ok: false, error: "encrypted" });
  const unsupportedBlob = bytes([
    str("ssh-unknown1"),
    u32(1),
    new Uint8Array([0]),
  ]);
  const unsupported = pem(
    bytes([
      magic,
      str("none"),
      str("none"),
      str(""),
      u32(1),
      u32(unsupportedBlob.length),
      unsupportedBlob,
      u32(1),
      new Uint8Array([0]),
    ]),
  );
  expect(
    await vault.importKey({ name: "dss", privateKey: unsupported }),
  ).toEqual({ ok: false, error: "unsupported" });
  expect(vault.data().keys.length).toBe(1);
});

test("agent keys register public identities only, deduplicate and remove", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const first = {
    label: "deploy@laptop",
    fingerprint: "SHA256:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo=",
  };
  expect(await vault.addAgentKey(first)).toEqual({ ok: true });
  expect(vault.data().agentKeys).toHaveLength(1);
  expect(vault.data().agentKeys[0]!.label).toBe("deploy@laptop");
  expect(vault.data().agentKeys[0]!.fingerprint).toBe(first.fingerprint);

  // Registering the same fingerprint again is a no-op.
  const writesBefore = memory.writes.length;
  expect(await vault.addAgentKey(first)).toEqual({ ok: true });
  expect(memory.writes.length).toBe(writesBefore);
  expect(vault.data().agentKeys).toHaveLength(1);

  // Invalid fingerprints and empty labels are rejected; labels are sanitized.
  expect(
    await vault.addAgentKey({ label: "bad", fingerprint: "MD5:not-a-key" }),
  ).toEqual({ ok: false, error: "invalid" });
  expect(
    await vault.addAgentKey({ label: "  \u0000 ", fingerprint: first.fingerprint }),
  ).toEqual({ ok: false, error: "invalid" });
  expect(
    await vault.addAgentKey({
      label: "ops\n@yubikey",
      fingerprint: "SHA256:YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXowMTIzNDU=",
    }),
  ).toEqual({ ok: true });
  expect(vault.data().agentKeys[1]!.label).toBe("ops @yubikey");

  // Registration persists across controllers and never stores key material.
  const stored = memory.files.get("vault.json")!;
  expect(stored).not.toContain("PRIVATE KEY");
  const reopened = controller(memory.persistence);
  await reopened.start();
  expect(reopened.data().agentKeys.map((key) => key.label)).toEqual([
    "deploy@laptop",
    "ops @yubikey",
  ]);

  const id = reopened.data().agentKeys[0]!.id;
  expect(await reopened.removeAgentKey(id)).toEqual({ ok: true });
  expect(reopened.data().agentKeys.map((key) => key.label)).toEqual([
    "ops @yubikey",
  ]);
  expect(await reopened.removeAgentKey(id)).toEqual({
    ok: false,
    error: "notFound",
  });
});


test("tunnel rules save, update, pause and delete with scope checks", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  const added = await vault.saveHost(null, webDraft);
  expect(added.ok).toBe(true);

  const draft: TunnelRuleDraft = {
    name: "web-local",
    kind: "local",
    bindHost: "localhost",
    bindPort: "8080",
    targetHost: "web",
    targetPort: "80",
  };
  // Host scope requires an existing host; global scope uses "".
  expect(await vault.saveTunnelRule(null, "missing", draft)).toEqual({
    ok: false,
    error: "notFound",
  });
  const created = await vault.saveTunnelRule(null, "h1", draft);
  expect(created.ok).toBe(true);
  if (!created.ok) return;
  expect(created.rule).toMatchObject({
    hostId: "h1",
    name: "web-local",
    kind: "local",
    bindHost: "localhost",
    bindPort: 8080,
    targetHost: "web",
    targetPort: 80,
    paused: false,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  });
  const ruleId = created.rule.id;

  // Same listen+target in the same scope conflicts.
  expect(await vault.saveTunnelRule(null, "h1", draft)).toEqual({
    ok: false,
    error: "tunnelConflict",
  });
  // The same listen+target is allowed in the global library.
  const globalRule = await vault.saveTunnelRule(null, "", draft);
  expect(globalRule.ok).toBe(true);
  if (!globalRule.ok) return;
  expect(globalRule.rule.hostId).toBe("");

  // Validation errors are passed through unchanged.
  expect(
    await vault.saveTunnelRule(null, "h1", {
      ...draft,
      name: "",
    }),
  ).toEqual({ ok: false, error: "tunnelName" });
  expect(
    await vault.saveTunnelRule(null, "h1", {
      ...draft,
      kind: "local",
      bindPort: "0",
    }),
  ).toEqual({ ok: false, error: "bindPort" });

  // Updating a rule preserves createdAt and may change its scope.
  const vaultLater = new VaultController({
    persistence: memory.persistence,
    now: () => 1_700_000_005_000,
    id: () => "unused",
  });
  await vaultLater.start();
  const updated = await vaultLater.saveTunnelRule(ruleId, "h1", {
    ...draft,
    name: "web-local-2",
    bindPort: "8081",
  });
  expect(updated.ok).toBe(true);
  if (!updated.ok) return;
  expect(updated.rule).toMatchObject({
    id: ruleId,
    name: "web-local-2",
    bindPort: 8081,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_005_000,
  });
  expect(
    await vaultLater.saveTunnelRule("missing", "h1", draft),
  ).toEqual({ ok: false, error: "notFound" });

  // Pause flips the flag and bumps updatedAt without touching other fields.
  expect(await vaultLater.setTunnelRulePaused(ruleId, true)).toEqual({
    ok: true,
  });
  const paused = vaultLater
    .data()
    .tunnelRules.find((rule) => rule.id === ruleId);
  expect(paused).toMatchObject({
    paused: true,
    name: "web-local-2",
    updatedAt: 1_700_000_005_000,
  });
  expect(await vaultLater.setTunnelRulePaused(ruleId, false)).toEqual({
    ok: true,
  });
  expect(
    vaultLater.data().tunnelRules.find((rule) => rule.id === ruleId)?.paused,
  ).toBe(false);
  expect(await vaultLater.setTunnelRulePaused("missing", true)).toEqual({
    ok: false,
    error: "notFound",
  });

  // Delete removes only the requested rule.
  expect(await vaultLater.deleteTunnelRule(ruleId)).toEqual({ ok: true });
  expect(await vaultLater.deleteTunnelRule(ruleId)).toEqual({
    ok: false,
    error: "notFound",
  });
  const remaining = vaultLater.data().tunnelRules;
  expect(remaining.map((rule) => rule.id)).toEqual([globalRule.rule.id]);
});

test("deleteHost removes the host's tunnel rules but keeps global rules", async () => {
  const memory = memoryPersistence();
  const vault = controller(memory.persistence);
  await vault.start();
  await vault.saveHost(null, webDraft);
  const draft: TunnelRuleDraft = {
    name: "web-local",
    kind: "local",
    bindHost: "localhost",
    bindPort: "8080",
    targetHost: "web",
    targetPort: "80",
  };
  const hostRule = await vault.saveTunnelRule(null, "h1", draft);
  const globalRule = await vault.saveTunnelRule(null, "", {
    ...draft,
    name: "global-rule",
    bindPort: "9090",
  });
  expect(hostRule.ok && globalRule.ok).toBe(true);
  if (!hostRule.ok || !globalRule.ok) return;

  expect(await vault.deleteHost("h1")).toEqual({ ok: true });
  expect(vault.data().tunnelRules.map((rule) => rule.id)).toEqual([
    globalRule.rule.id,
  ]);
  // The persisted file matches (no orphaned host rules after reload).
  const raw = memory.files.get("vault.json");
  expect(raw).toBeTruthy();
  const reloaded = new VaultController({
    persistence: memory.persistence,
    now: () => 1_700_000_000_000,
    id: () => "unused",
  });
  await reloaded.start();
  expect(reloaded.data().tunnelRules.map((rule) => rule.id)).toEqual([
    globalRule.rule.id,
  ]);
  expect(reloaded.data().hosts).toEqual([]);
});
