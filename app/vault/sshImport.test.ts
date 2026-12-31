import { expect, test } from "nsh/test";

import { emptyVault, type HostEntry, type VaultData } from "./model";
import { generateSshKey, type GeneratedSshKey } from "./sshKey";
import {
  buildImportPreview,
  parseKnownHosts,
  parseSshConfig,
  pendingConflicts,
  resolveImport,
  selectedHostCount,
  selectedKeyCount,
  type SshScan,
  type SshSource,
} from "./sshImport";

function host(overrides: Partial<HostEntry> = {}): HostEntry {
  return {
    id: "h1",
    name: "web-prod-01",
    group: "Production",
    protocol: "ssh",
    address: "203.0.113.10",
    port: 22,
    username: "deploy",
    auth: "password",
    keyId: "",
    identityId: "",
    services: ["terminal"],
    lastConnectedAt: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function data(hosts: HostEntry[] = []): VaultData {
  return { ...emptyVault(), hosts };
}

function sshString(value: string): number[] {
  const bytes = new TextEncoder().encode(value);
  return [
    (bytes.length >>> 24) & 0xff,
    (bytes.length >>> 16) & 0xff,
    (bytes.length >>> 8) & 0xff,
    bytes.length & 0xff,
    ...bytes,
  ];
}

function encryptedKeyText(): string {
  const blob = [0, 0, 0, 11, ...new TextEncoder().encode("ssh-ed25519")];
  const body = [
    ...new TextEncoder().encode("openssh-key-v1\u0000"),
    ...sshString("aes256-ctr"),
    ...sshString("bcrypt"),
    ...sshString("salt"),
    0,
    0,
    0,
    1,
    (blob.length >>> 24) & 0xff,
    (blob.length >>> 16) & 0xff,
    (blob.length >>> 8) & 0xff,
    blob.length & 0xff,
    ...blob,
    ...sshString("private"),
  ];
  let binary = "";
  for (const byte of body) binary += String.fromCharCode(byte);
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${btoa(binary)}\n-----END OPENSSH PRIVATE KEY-----\n`;
}

const CONFIG = [
  "# comment",
  "Host web-import",
  "  HostName 203.0.113.50",
  "  User deploy",
  "  Port 2222",
  "  IdentityFile ~/.ssh/id_test",
  "Host existing-conflict",
  "  HostName 198.51.100.7",
  "Host *.example.com",
  "  User ignored",
  "Match host foo",
  "  Port 2200",
  "Host last",
  "  HostName last.example.org",
].join("\n");

test("parses ssh config hosts and skips wildcard and Match blocks", () => {
  const hosts = parseSshConfig(CONFIG);
  expect(hosts.map((item) => item.alias)).toEqual([
    "web-import",
    "existing-conflict",
    "last",
  ]);
  expect(hosts[0]).toEqual({
    alias: "web-import",
    address: "203.0.113.50",
    port: 2222,
    username: "deploy",
    identityFile: "~/.ssh/id_test",
  });
  expect(hosts[1]!.address).toBe("198.51.100.7");
  expect(hosts[1]!.port).toBe(22);
  expect(hosts[2]!.username).toBe("");
});

test("parses known_hosts into bracketed ports and SHA256 fingerprints", async () => {
  const key = await generateSshKey("ed25519");
  const blob = key.publicKey.split(" ")[1]!;
  const text = [
    "# comment",
    "@cert-authority example.com ssh-ed25519 AAAA",
    `[203.0.113.50]:2222 ssh-ed25519 ${blob}`,
    `hashed.example ssh-ed25519 ${blob}`,
    `203.0.113.50 ssh-ed25519 ${blob}`,
    "|1|abc|def ssh-ed25519 AAAA",
    "203.0.113.50 ssh-ed25519 not-base64!!",
  ].join("\n");
  const entries = await parseKnownHosts(text);
  expect(entries.length).toBe(3);
  for (const entry of entries) {
    expect(entry.fingerprint).toBe(key.fingerprint);
    expect(entry.algorithm).toBe("ssh-ed25519");
  }
  expect(entries.some((entry) => entry.port === 2222)).toBe(true);
  expect(entries.some((entry) => entry.address === "hashed.example")).toBe(true);
});

function fakeSource(scan: SshScan, keys: Record<string, string>): SshSource {
  return {
    scan: async () => scan,
    readKey: async (name) => keys[name] ?? null,
  };
}

test("builds import preview with new/conflict states, keys and known_hosts", async () => {
  const key: GeneratedSshKey = await generateSshKey("ed25519");
  const blob = key.publicKey.split(" ")[1]!;
  const scan: SshScan = {
    supported: true,
    available: true,
    config: CONFIG,
    knownHosts: `[203.0.113.50]:2222 ssh-ed25519 ${blob}`,
    keys: ["id_test", "id_locked"],
  };
  const source = fakeSource(scan, {
    id_test: key.privateKey,
    id_locked: encryptedKeyText(),
  });
  const vault = data([
    host({ id: "h-existing", name: "existing-conflict", address: "198.51.100.7" }),
  ]);
  const preview = await buildImportPreview(scan, source, vault);
  expect(preview.available).toBe(true);
  expect(preview.hosts.map((item) => item.name)).toEqual([
    "web-import",
    "existing-conflict",
    "last",
  ]);
  expect(preview.hosts[0]!.keyName).toBe("id_test");
  expect(preview.hosts[0]!.keyFile).toBe("id_test");
  expect(preview.hosts[0]!.conflict).toBe(false);
  expect(preview.hosts[1]!.conflict).toBe(true);
  expect(preview.hosts[1]!.conflictWith).toBe("h-existing");
  expect(preview.hosts[2]!.conflict).toBe(false);
  expect(preview.keys.length).toBe(1);
  expect(preview.keys[0]!.name).toBe("id_test");
  expect(preview.keys[0]!.fingerprint).toBe(key.fingerprint);
  expect(preview.keys[0]!.alreadyPresent).toBe(false);
  expect(preview.keyErrors).toEqual([{ fileName: "id_locked", code: "encrypted" }]);
  expect(preview.knownHosts.length).toBe(1);
  expect(preview.knownHosts[0]!.address).toBe("203.0.113.50");
  expect(preview.knownHosts[0]!.port).toBe(2222);
  expect(preview.knownHosts[0]!.fingerprint).toBe(key.fingerprint);
  expect(preview.otherSources.every((item) => !item.supported)).toBe(true);

  // Pending conflict blocks resolution; choosing keep-both adds a unique name.
  expect(pendingConflicts(preview)).toBe(1);
  expect(selectedHostCount(preview)).toBe(2);
  expect(selectedKeyCount(preview)).toBe(1);
  expect(resolveImport(preview, vault)).toBeNull();
  preview.hosts[1]!.choice = "keep-both";
  const resolved = resolveImport(preview, vault)!;
  expect(pendingConflicts(preview)).toBe(0);
  expect(resolved.hosts.map((item) => item.name)).toEqual([
    "web-import",
    "existing-conflict copy",
    "last",
  ]);
  expect(resolved.hosts[0]!.auth).toBe("key");
  expect(resolved.hosts[0]!.keyName).toBe("id_test");
  expect(resolved.hosts[2]!.auth).toBe("password");
  expect(resolved.keys.length).toBe(1);
  expect(resolved.knownHosts!.length).toBe(1);

  // merge-group drops the duplicate; skip removes an item entirely.
  preview.hosts[1]!.choice = "merge-group";
  preview.hosts[2]!.skipped = true;
  const merged = resolveImport(preview, vault)!;
  expect(merged.hosts.map((item) => item.name)).toEqual(["web-import"]);
  expect(merged.hosts[0]!.keyName).toBe("id_test");
});

test("reuses existing keys by fingerprint and renames colliding key names", async () => {
  const first = await generateSshKey("ed25519");
  const second = await generateSshKey("ed25519");
  const scan: SshScan = {
    supported: true,
    available: true,
    config: "Host a\n  HostName 192.0.2.1\n",
    knownHosts: null,
    keys: ["id_first", "id_second"],
  };
  const source = fakeSource(scan, {
    id_first: first.privateKey,
    id_second: second.privateKey,
  });
  const vault = data();
  vault.keys.push({
    id: "k-existing",
    name: "id_first",
    algorithm: "ed25519",
    publicKey: first.publicKey,
    fingerprint: first.fingerprint,
    encryptedPrivateKey: "v2.vault.a.b",
    passphraseProtected: false,
    source: "generated",
    createdAt: 1,
  });
  vault.keys.push({
    id: "k-other",
    name: "id_second",
    algorithm: "ed25519",
    publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl",
    fingerprint: "SHA256:other",
    encryptedPrivateKey: "v2.vault.c.d",
    passphraseProtected: false,
    source: "generated",
    createdAt: 1,
  });
  const preview = await buildImportPreview(scan, source, vault);
  expect(preview.keys[0]!.alreadyPresent).toBe(true);
  expect(preview.keys[0]!.name).toBe("id_first");
  expect(preview.keys[0]!.existingKeyId).toBe("k-existing");
  expect(preview.keys[1]!.alreadyPresent).toBe(false);
  expect(preview.keys[1]!.name).toBe("id_second-2");
  const resolved = resolveImport(preview, vault)!;
  expect(resolved.keys.map((key) => key.name)).toEqual(["id_second-2"]);
});

test("reports an unavailable source with no preview items", async () => {
  const scan: SshScan = {
    supported: true,
    available: false,
    config: null,
    knownHosts: null,
    keys: [],
  };
  const preview = await buildImportPreview(scan, fakeSource(scan, {}), data());
  expect(preview.available).toBe(false);
  expect(preview.hosts).toEqual([]);
  expect(preview.keys).toEqual([]);
  expect(resolveImport(preview, data())).toBeNull();
});
