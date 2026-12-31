// Host key trust checks against the local vault's `known_hosts` (feature 26,
// design spec §6.2). Pure functions: no NSH imports, unit-testable without a
// UI; every value read back from the vault is treated as untrusted.

import type { HostEntry, KnownHostEntry } from "./model";

export type KnownHostCheck =
  | { kind: "new" }
  | { kind: "match"; entry: KnownHostEntry }
  | { kind: "changed"; entry: KnownHostEntry };

/** Case-folds DNS names and unwraps `[ipv6]` brackets for lookups. */
export function normalizeHostAddress(address: string): string {
  const trimmed = address.trim();
  const unwrapped =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  return unwrapped.toLowerCase();
}

/** Finds the stored entry for `address:port`, if any. */
export function findKnownHost(
  knownHosts: readonly KnownHostEntry[],
  address: string,
  port: number,
): KnownHostEntry | undefined {
  const normalized = normalizeHostAddress(address);
  return knownHosts.find(
    (entry) =>
      entry.port === port &&
      normalizeHostAddress(entry.address) === normalized,
  );
}

/**
 * Compares an observed server host key fingerprint with the vault:
 * a missing entry is a first connection, an equal fingerprint trusts the
 * server, and any other fingerprint is a changed key (possible MITM).
 */
export function checkKnownHost(
  knownHosts: readonly KnownHostEntry[],
  address: string,
  port: number,
  fingerprint: string,
): KnownHostCheck {
  const entry = findKnownHost(knownHosts, address, port);
  if (entry === undefined) return { kind: "new" };
  return entry.fingerprint === fingerprint
    ? { kind: "match", entry }
    : { kind: "changed", entry };
}

/** Shape check for a server-reported fingerprint before it enters the vault. */
export function isHostKeyFingerprint(value: string): boolean {
  return /^SHA256:[A-Za-z0-9+/]{43}=?$/.test(value);
}


/**
 * Drops `known_hosts` entries that no remaining host points at. Deleting a
 * host removes its stored server fingerprint only when no other host shares
 * the same normalized address and port.
 */
export function pruneUnusedKnownHosts(
  hosts: readonly HostEntry[],
  knownHosts: readonly KnownHostEntry[],
): KnownHostEntry[] {
  return knownHosts.filter((entry) => {
    const normalized = normalizeHostAddress(entry.address);
    return hosts.some(
      (host) =>
        host.port === entry.port &&
        normalizeHostAddress(host.address) === normalized,
    );
  });
}
