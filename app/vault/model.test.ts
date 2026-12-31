import { expect, test } from "nsh/test";

import {
  defaultKeyName,
  defaultPort,
  emptyVault,
  filterIdentities,
  filterKeys,
  formatHostAddress,
  groupHosts,
  hostPrimaryIcon,
  identityReferences,
  keyReferenceCount,
  keyReferences,
  parseVault,
  relativeDay,
  serializeVault,
  uniqueCopyName,
  validateHostDraft,
  validateIdentityDraft,
  validateKeyName,
  type HostEntry,
  type IdentityEntry,
  type KeyEntry,
  type VaultData,
} from "./model";

function host(overrides: Partial<HostEntry> = {}): HostEntry {
  return {
    id: "h1",
    name: "web-prod-01",
    group: "Production",
    protocol: "ssh",
    address: "203.0.113.10",
    port: 22,
    username: "deploy",
    auth: "key",
    keyId: "k1",
    identityId: "",
    services: ["terminal"],
    lastConnectedAt: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function key(overrides: Partial<KeyEntry> = {}): KeyEntry {
  return {
    id: "k1",
    name: "ed25519",
    algorithm: "ed25519",
    publicKey: "ssh-ed25519 AAAA",
    fingerprint: "SHA256:abcdef",
    encryptedPrivateKey: "v2.vault.a.b",
    passphraseProtected: false,
    source: "generated",
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

test("vault data round-trips and rejects malformed files", () => {
  const data: VaultData = {
    ...emptyVault(),
    hosts: [host()],
    keys: [key()],
  };
  const parsed = parseVault(serializeVault(data));
  expect(parsed).toEqual(data);
  expect(() => parseVault("{")).toThrow("not valid JSON");
  expect(() => parseVault("[]")).toThrow("must be an object");
  expect(() => parseVault('{"version":2,"hosts":[],"keys":[]}')).toThrow(
    "unsupported",
  );
  expect(() => parseVault('{"version":1,"hosts":[],"keys":[{"id":"x"}]}')).toThrow(
    "invalid key entry",
  );
  // Partial files default the optional later sections.
  const partial = parseVault('{"version":1,"hosts":[],"keys":[]}');
  expect(partial.knownHosts).toEqual([]);
  expect(partial.identities).toEqual([]);
});

test("validateHostDraft checks names, addresses, ports, services and key refs", () => {
  const data = { ...emptyVault(), keys: [key()] };
  const base = {
    name: "  web  ",
    group: " Prod ",
    protocol: "ssh" as const,
    address: " 10.0.0.1 ",
    port: "22",
    username: " deploy ",
    auth: "key" as const,
    keyId: "k1",
    services: ["terminal", "sftp"] as const,
  };
  expect(validateHostDraft(base, data)).toEqual({
    ok: true,
    value: {
      name: "web",
      group: "Prod",
      protocol: "ssh",
      address: "10.0.0.1",
      port: 22,
      username: "deploy",
      auth: "key",
      keyId: "k1",
      identityId: "",
      services: ["terminal", "sftp"],
    },
  });
  expect(validateHostDraft({ ...base, name: " " }, data)).toEqual({
    ok: false,
    error: "name",
  });
  expect(validateHostDraft({ ...base, address: "10.0.0.1/x" }, data)).toEqual({
    ok: false,
    error: "address",
  });
  expect(validateHostDraft({ ...base, address: "http://x" }, data)).toEqual({
    ok: false,
    error: "address",
  });
  for (const port of ["0", "65536", "22a", "", "-1"]) {
    expect(validateHostDraft({ ...base, port }, data)).toEqual({
      ok: false,
      error: "port",
    });
  }
  expect(validateHostDraft({ ...base, port: 65535 }, data).ok).toBe(true);
  expect(validateHostDraft({ ...base, services: [] }, data)).toEqual({
    ok: false,
    error: "services",
  });
  expect(
    validateHostDraft({ ...base, services: ["rdp", "terminal"] }, data),
  ).toMatchObject({ ok: true, value: { services: ["terminal", "rdp"] } });
  expect(validateHostDraft({ ...base, keyId: "missing" }, data)).toEqual({
    ok: false,
    error: "keyMissing",
  });
  expect(
    validateHostDraft({ ...base, auth: "password", keyId: "missing" }, data),
  ).toMatchObject({ ok: true, value: { keyId: "" } });
  expect(validateHostDraft({ ...base, username: "a b" }, data)).toEqual({
    ok: false,
    error: "username",
  });
  expect(validateHostDraft({ ...base, group: "g".repeat(41) }, data)).toEqual({
    ok: false,
    error: "group",
  });
  const ipv6 = validateHostDraft(
    { ...base, address: "2001:db8::1", port: 2222 },
    data,
  );
  expect(ipv6.ok).toBe(true);
  expect(formatHostAddress("2001:db8::1", 2222)).toBe("[2001:db8::1]:2222");
  expect(formatHostAddress("10.0.0.1", 22)).toBe("10.0.0.1:22");
});

test("groups, filters and sorts hosts for the list view", () => {
  const hosts = [
    host({ id: "h1", name: "web-prod-01", group: "Production" }),
    host({
      id: "h2",
      name: "db-primary",
      group: "Production",
      address: "10.44.0.7",
    }),
    host({
      id: "h3",
      name: "home-nas",
      group: "Home lab",
      address: "192.168.1.20",
      services: ["terminal", "sftp"],
    }),
    host({ id: "h4", name: "solo", group: "" }),
  ];
  const groups = groupHosts(hosts, "");
  expect(groups.map((group) => group.name)).toEqual([
    "Production",
    "Home lab",
    "",
  ]);
  expect(groups[0]!.hosts.map((h) => h.name)).toEqual(["web-prod-01", "db-primary"]);
  expect(groupHosts(hosts, "NAS").map((g) => g.hosts[0]!.name)).toEqual([
    "home-nas",
  ]);
  expect(groupHosts(hosts, "10.44").map((g) => g.hosts[0]!.name)).toEqual([
    "db-primary",
  ]);
  expect(groupHosts(hosts, "sftp").map((g) => g.hosts[0]!.name)).toEqual([
    "home-nas",
  ]);
  expect(groupHosts(hosts, "nothing").length).toBe(0);
  expect(hostPrimaryIcon(["sftp", "terminal"])).toBe("terminal");
  expect(hostPrimaryIcon(["sftp"])).toBe("folder");
  expect(hostPrimaryIcon(["tunnel", "rdp"])).toBe("tunnel");
  expect(hostPrimaryIcon(["rdp"])).toBe("monitor");
  expect(defaultPort("rdp")).toBe(3389);
  expect(defaultPort("ssh")).toBe(22);
});

test("key references, names and search", () => {
  const data: VaultData = {
    ...emptyVault(),
    hosts: [
      host({ id: "h1", keyId: "k1" }),
      host({ id: "h2", keyId: "k1" }),
      host({ id: "h3", auth: "password", keyId: "" }),
    ],
    keys: [
      key(),
      key({
        id: "k2",
        name: "rsa",
        algorithm: "rsa-4096",
        fingerprint: "SHA256:zzz",
      }),
    ],
  };
  expect(keyReferenceCount(data, "k1")).toBe(2);
  expect(keyReferenceCount(data, "k2")).toBe(0);
  expect(filterKeys(data.keys, "rsa").map((k) => k.name)).toEqual(["rsa"]);
  expect(filterKeys(data.keys, "zzz").map((k) => k.name)).toEqual(["rsa"]);
  expect(filterKeys(data.keys, "").length).toBe(2);
  expect(defaultKeyName("ed25519", data.keys)).toBe("ed25519-2");
  expect(defaultKeyName("ecdsa-p256", data.keys)).toBe("ecdsa-p256");
  expect(uniqueCopyName("web", ["web", "web copy"])).toBe("web copy 2");
  expect(validateKeyName("  ok  ")).toBe(true);
  expect(validateKeyName("")).toBe(false);
  expect(validateKeyName("a\nb")).toBe(false);
});

test("relative day labels classify today, yesterday, recent days and dates", () => {
  const now = new Date(2026, 11, 31, 12, 0, 0).getTime();
  expect(relativeDay(new Date(2026, 11, 31, 9, 5).getTime(), now)).toMatchObject({
    kind: "today",
    time: "09:05",
  });
  expect(relativeDay(new Date(2026, 11, 30, 18, 22).getTime(), now)).toMatchObject({
    kind: "yesterday",
    time: "18:22",
  });
  expect(relativeDay(new Date(2026, 11, 28, 8, 0).getTime(), now)).toMatchObject({
    kind: "days",
    days: 3,
  });
  expect(relativeDay(new Date(2026, 8, 12, 8, 0).getTime(), now)).toMatchObject({
    kind: "date",
    date: "2026-09-12",
  });
});

function identity(overrides: Partial<IdentityEntry> = {}): IdentityEntry {
  return {
    id: "i1",
    name: "Deploy",
    auth: "key",
    keyId: "k1",
    username: "deploy",
    port: 22,
    ...overrides,
  };
}

test("identities derive host auth and protect referenced keys", () => {
  const base = host({ identityId: "" });
  const data: VaultData = {
    ...emptyVault(),
    keys: [key()],
    hosts: [base],
    identities: [identity()],
  };
  const viaIdentity = validateHostDraft(
    {
      name: "via-id",
      group: "",
      protocol: "ssh",
      address: "10.0.0.2",
      port: 22,
      username: "someone",
      auth: "password",
      keyId: "",
      identityId: "i1",
      services: ["terminal"],
    },
    data,
  );
  expect(viaIdentity.ok).toBe(true);
  if (viaIdentity.ok) {
    expect(viaIdentity.value.auth).toBe("key");
    expect(viaIdentity.value.keyId).toBe("k1");
    expect(viaIdentity.value.identityId).toBe("i1");
  }
  const missing = validateHostDraft(
    {
      name: "via-id",
      group: "",
      protocol: "ssh",
      address: "10.0.0.2",
      port: 22,
      username: "",
      auth: "password",
      keyId: "",
      identityId: "nope",
      services: ["terminal"],
    },
    data,
  );
  expect(missing).toEqual({ ok: false, error: "keyMissing" });

  const hostWithIdentity = host({ id: "h2", name: "bound", auth: "key", keyId: "k1", identityId: "i1" });
  const linked: VaultData = { ...data, hosts: [hostWithIdentity] };
  const refs = keyReferences(linked, "k1");
  expect(refs.identities.map((item) => item.id)).toEqual(["i1"]);
  expect(refs.hosts.map((item) => item.id)).toEqual(["h2"]);
  expect(keyReferenceCount(linked, "k1")).toBe(2);
  expect(identityReferences(linked, "i1").map((item) => item.id)).toEqual([
    "h2",
  ]);

  const parsed = parseVault(serializeVault({ ...linked, identities: [identity()] }));
  expect(parsed.identities[0]!.auth).toBe("key");
  const missingAuth =
    '{"version":1,"hosts":[],"keys":[],"identities":[{"id":"i1","name":"A","keyId":"","username":"","port":null}]}';
  expect(() => parseVault(missingAuth)).toThrow("invalid identity entry");
});

test("validateIdentityDraft validates name, credential, username and port", () => {
  const data: VaultData = { ...emptyVault(), keys: [key()] };
  const ok = validateIdentityDraft(
    {
      name: " Deploy ",
      auth: "key",
      keyId: "k1",
      username: " deploy ",
      port: "",
    },
    data,
  );
  expect(ok).toEqual({
    ok: true,
    value: {
      name: "Deploy",
      auth: "key",
      keyId: "k1",
      username: "deploy",
      port: null,
    },
  });
  expect(
    validateIdentityDraft(
      { name: "A", auth: "agent", keyId: "k1", username: "", port: 2200 },
      data,
    ),
  ).toEqual({
    ok: true,
    value: { name: "A", auth: "agent", keyId: "", username: "", port: 2200 },
  });
  expect(
    validateIdentityDraft(
      { name: "", auth: "agent", keyId: "", username: "", port: null },
      data,
    ),
  ).toEqual({ ok: false, error: "name" });
  expect(
    validateIdentityDraft(
      { name: "A", auth: "key", keyId: "missing", username: "", port: null },
      data,
    ),
  ).toEqual({ ok: false, error: "keyMissing" });
  expect(
    validateIdentityDraft(
      { name: "A", auth: "agent", keyId: "", username: "", port: "99999" },
      data,
    ),
  ).toEqual({ ok: false, error: "port" });
  expect(
    filterIdentities([identity(), identity({ id: "i2", name: "Ops", auth: "agent" })], "ops").map(
      (item) => item.id,
    ),
  ).toEqual(["i2"]);
});
