import { expect, test } from "nsh/test";

import {
  checkKnownHost,
  findKnownHost,
  isHostKeyFingerprint,
  normalizeHostAddress,
  pruneUnusedKnownHosts,
} from "./knownHosts";
import type { HostEntry, KnownHostEntry } from "./model";

const entry = (overrides: Partial<KnownHostEntry> = {}): KnownHostEntry => ({
  address: "203.0.113.10",
  port: 22,
  algorithm: "ssh-ed25519",
  fingerprint: "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  addedAt: 1000,
  updatedAt: 1000,
  previousFingerprint: "",
  ...overrides,
});

test("normalizeHostAddress folds DNS case and unwraps IPv6 brackets", () => {
  expect(normalizeHostAddress(" Example.COM ")).toBe("example.com");
  expect(normalizeHostAddress("[2001:DB8::1]")).toBe("2001:db8::1");
  expect(normalizeHostAddress("2001:db8::1")).toBe("2001:db8::1");
});

test("checkKnownHost reports new, match and changed keys per address+port", () => {
  const stored = entry();
  expect(checkKnownHost([], "203.0.113.10", 22, stored.fingerprint)).toEqual({
    kind: "new",
  });
  // Port is part of the identity: a key on 2222 does not match port 22.
  expect(checkKnownHost([stored], "203.0.113.10", 2222, stored.fingerprint)).toEqual({
    kind: "new",
  });
  const match = checkKnownHost(
    [stored],
    "203.0.113.10",
    22,
    stored.fingerprint,
  );
  expect(match.kind).toBe("match");
  const changed = checkKnownHost(
    [stored],
    "203.0.113.10",
    22,
    "SHA256:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
  );
  expect(changed.kind).toBe("changed");
  if (changed.kind === "changed") {
    expect(changed.entry.fingerprint).toBe(stored.fingerprint);
  }
  expect(findKnownHost([stored], "203.0.113.10", 22)?.fingerprint).toBe(
    stored.fingerprint,
  );
});

test("isHostKeyFingerprint accepts OpenSSH SHA256 fingerprints only", () => {
  expect(
    isHostKeyFingerprint(
      "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ),
  ).toBe(true);
  expect(
    isHostKeyFingerprint(
      "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    ),
  ).toBe(true);
  expect(isHostKeyFingerprint("SHA256:short")).toBe(false);
  expect(isHostKeyFingerprint("MD5:aa:bb")).toBe(false);
  expect(
    isHostKeyFingerprint(
      "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n",
    ),
  ).toBe(false);
});


test("pruneUnusedKnownHosts keeps entries still referenced by a host", () => {
  const host = (id: string, address: string, port: number): HostEntry => ({
    id,
    name: id,
    group: "",
    protocol: "ssh",
    address,
    port,
    username: "deploy",
    auth: "password",
    keyId: "",
    identityId: "",
    services: ["terminal"],
    lastConnectedAt: null,
    createdAt: 1000,
    updatedAt: 1000,
  });
  const stored = [
    entry(),
    entry({ address: "198.51.100.7", port: 2222 }),
    entry({ address: "2001:db8::1", port: 22 }),
  ];
  expect(
    pruneUnusedKnownHosts(
      [host("a", "203.0.113.10", 22), host("b", "198.51.100.7", 22)],
      stored,
    ).map((item) => `${item.address}:${item.port}`),
  ).toEqual(["203.0.113.10:22"]);
  // DNS case and IPv6 brackets share the same normalized identity.
  expect(
    pruneUnusedKnownHosts(
      [host("a", "EXAMPLE.com", 22), host("b", "[2001:DB8::1]", 22)],
      [entry({ address: "example.com" }), stored[2]!],
    ).length,
  ).toBe(2);
  expect(pruneUnusedKnownHosts([], stored)).toEqual([]);
});
