/**
 * Host/key vault data model (design spec §6.2, feature 26). Pure types,
 * parsing, validation, grouping and reference rules; file and crypto I/O
 * live in `store.ts` and `sshKey.ts`.
 */

import {
  isUnspecifiedHost,
  validCanonicalTunnelHost,
  validTunnelHostName,
} from "../kernel/tunnelHost";
import type { SshKeyAlgorithm } from "./sshKey";

export type HostProtocol = "ssh" | "rdp";
export type HostService = "terminal" | "sftp" | "tunnel" | "rdp";
export type AuthMethod = "password" | "key" | "agent";

export const HOST_PROTOCOLS: readonly HostProtocol[] = ["ssh", "rdp"];
export const HOST_SERVICES: readonly HostService[] = [
  "terminal",
  "sftp",
  "tunnel",
  "rdp",
];
export const AUTH_METHODS: readonly AuthMethod[] = ["password", "key", "agent"];
export const KEY_ALGORITHMS: readonly SshKeyAlgorithm[] = [
  "ed25519",
  "rsa-4096",
  "ecdsa-p256",
];

export interface HostEntry {
  id: string;
  name: string;
  group: string;
  protocol: HostProtocol;
  address: string;
  port: number;
  username: string;
  auth: AuthMethod;
  /** Referenced key entry id; empty unless `auth === "key"`. */
  keyId: string;
  /** Referenced identity entry id; empty when none. */
  identityId: string;
  /** Enabled session types (design spec §6.2: new-session menu follows these). */
  services: HostService[];
  lastConnectedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface KeyEntry {
  id: string;
  name: string;
  algorithm: SshKeyAlgorithm;
  publicKey: string;
  fingerprint: string;
  /** AES-GCM blob from `encryptSecret`; plaintext private key never stored. */
  encryptedPrivateKey: string;
  passphraseProtected: boolean;
  source: "generated" | "imported";
  createdAt: number;
}

export type IdentityAuth = "key" | "agent";

export interface IdentityEntry {
  id: string;
  name: string;
  auth: IdentityAuth;
  /** Referenced key entry id; empty for `agent` identities. */
  keyId: string;
  username: string;
  /** Default port; `null` inherits the host's port. */
  port: number | null;
}

export interface KnownHostEntry {
  address: string;
  port: number;
  algorithm: string;
  fingerprint: string;
  addedAt: number;
  updatedAt: number;
  previousFingerprint: string;
}

export interface AgentKeyEntry {
  id: string;
  label: string;
  fingerprint: string;
}

/** Port-forwarding rule kinds (design spec §6.1; feature 26). */
export type TunnelRuleKind = "local" | "remote" | "dynamic";
export const TUNNEL_RULE_KINDS: readonly TunnelRuleKind[] = [
  "local",
  "remote",
  "dynamic",
];

/**
 * One persisted tunnel rule (design spec §6.1: rules persist at two scopes —
 * Host or global library). `hostId === ""` means the global library; runtime
 * state (actual port, byte counters, events) is never persisted.
 */
export interface TunnelRuleEntry {
  id: string;
  /** Owning host id; empty string = global library. */
  hostId: string;
  name: string;
  kind: TunnelRuleKind;
  bindHost: string;
  bindPort: number;
  targetHost: string;
  targetPort: number;
  paused: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface VaultData {
  version: 1;
  hosts: HostEntry[];
  keys: KeyEntry[];
  identities: IdentityEntry[];
  knownHosts: KnownHostEntry[];
  agentKeys: AgentKeyEntry[];
  tunnelRules: TunnelRuleEntry[];
}

export function emptyVault(): VaultData {
  return {
    version: 1,
    hosts: [],
    keys: [],
    identities: [],
    knownHosts: [],
    agentKeys: [],
    tunnelRules: [],
  };
}

const MAX_NAME_CHARS = 64;
const MAX_GROUP_CHARS = 40;
const MAX_ADDRESS_CHARS = 253;
const MAX_USERNAME_CHARS = 64;

// Bidi controls/isolates, line/paragraph separators, zero-width marks and
// BOM (same set as `terminal/safeText.ts`). Stored names and addresses must
// not visually spoof other entries or hide text.
const UNSAFE_INVISIBLE =
  /[\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;
// Hostname / IPv4 / IPv6 literal alphabet (letters, digits, dots, hyphens,
// underscores and colons; brackets for bracketed IPv6 literals).
const HOST_ADDRESS_PATTERN = /^[A-Za-z0-9._:\[\]-]+$/;
// POSIX login names that are also safe as a shell token in the copyable
// `ssh` command (no whitespace, quoting or option-leading hyphen).
const USERNAME_PATTERN = /^[A-Za-z0-9._-]+$/;
// Saved rule ids are used as forward ids and in tests; keep them simple,
// bounded and unique.
const RULE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function hasUnsafeText(value: string): boolean {
  return hasControl(value) || UNSAFE_INVISIBLE.test(value);
}

function validAddress(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_ADDRESS_CHARS &&
    HOST_ADDRESS_PATTERN.test(value) &&
    !value.startsWith("-")
  );
}

function validUsername(value: string): boolean {
  return (
    value.length <= MAX_USERNAME_CHARS &&
    (value.length === 0 ||
      (USERNAME_PATTERN.test(value) && !value.startsWith("-")))
  );
}

function isStringArray(value: unknown, allowed: readonly string[]): boolean {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === "string" && allowed.includes(item))
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function parseVault(text: string): VaultData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("vault.json is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("vault.json must be an object");
  }
  const record = raw as Record<string, unknown>;
  if (record.version !== 1) {
    throw new Error("unsupported vault version");
  }
  const hostsRaw = record.hosts;
  const keysRaw = record.keys;
  if (!Array.isArray(hostsRaw) || !Array.isArray(keysRaw)) {
    throw new Error("vault.json is missing hosts or keys");
  }
  for (const host of hostsRaw) {
    if (typeof host !== "object" || host === null) {
      throw new Error("invalid host entry");
    }
    const h = host as Record<string, unknown>;
    if (
      typeof h.id !== "string" ||
      typeof h.name !== "string" ||
      typeof h.group !== "string" ||
      !HOST_PROTOCOLS.includes(h.protocol as HostProtocol) ||
      typeof h.address !== "string" ||
      !isFiniteNumber(h.port) ||
      typeof h.username !== "string" ||
      !AUTH_METHODS.includes(h.auth as AuthMethod) ||
      typeof h.keyId !== "string" ||
      typeof h.identityId !== "string" ||
      !isStringArray(h.services, HOST_SERVICES)
    ) {
      throw new Error("invalid host entry");
    }
    const last = h.lastConnectedAt;
    if (last !== null && !isFiniteNumber(last)) {
      throw new Error("invalid host entry");
    }
    if (!isFiniteNumber(h.createdAt) || !isFiniteNumber(h.updatedAt)) {
      throw new Error("invalid host entry");
    }
  }
  for (const key of keysRaw) {
    if (typeof key !== "object" || key === null) {
      throw new Error("invalid key entry");
    }
    const k = key as Record<string, unknown>;
    if (
      typeof k.id !== "string" ||
      typeof k.name !== "string" ||
      !KEY_ALGORITHMS.includes(k.algorithm as SshKeyAlgorithm) ||
      typeof k.publicKey !== "string" ||
      typeof k.fingerprint !== "string" ||
      typeof k.encryptedPrivateKey !== "string" ||
      typeof k.passphraseProtected !== "boolean" ||
      (k.source !== "generated" && k.source !== "imported") ||
      !isFiniteNumber(k.createdAt)
    ) {
      throw new Error("invalid key entry");
    }
  }
  // Older/partial files may omit the later sections; default them.
  const identities = Array.isArray(record.identities) ? record.identities : [];
  const knownHosts = Array.isArray(record.knownHosts) ? record.knownHosts : [];
  const agentKeys = Array.isArray(record.agentKeys) ? record.agentKeys : [];
  const tunnelRules = Array.isArray(record.tunnelRules)
    ? record.tunnelRules
    : [];
  const hostIds = new Set<string>();
  for (const host of hostsRaw) {
    hostIds.add((host as Record<string, unknown>).id as string);
  }
  for (const item of identities) {
    if (typeof item !== "object" || item === null) {
      throw new Error("invalid vault section");
    }
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.id !== "string" ||
      typeof entry.name !== "string" ||
      (entry.auth !== "key" && entry.auth !== "agent") ||
      typeof entry.keyId !== "string" ||
      typeof entry.username !== "string" ||
      (entry.port !== null && !isFiniteNumber(entry.port))
    ) {
      throw new Error("invalid identity entry");
    }
  }
  for (const item of knownHosts) {
    if (typeof item !== "object" || item === null) {
      throw new Error("invalid vault section");
    }
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.address !== "string" ||
      !isFiniteNumber(entry.port) ||
      typeof entry.algorithm !== "string" ||
      typeof entry.fingerprint !== "string" ||
      typeof entry.previousFingerprint !== "string" ||
      !isFiniteNumber(entry.addedAt) ||
      !isFiniteNumber(entry.updatedAt)
    ) {
      throw new Error("invalid known host entry");
    }
  }
  for (const item of agentKeys) {
    if (typeof item !== "object" || item === null) {
      throw new Error("invalid vault section");
    }
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.id !== "string" ||
      typeof entry.label !== "string" ||
      typeof entry.fingerprint !== "string"
    ) {
      throw new Error("invalid agent key entry");
    }
  }
  const ruleIds = new Set<string>();
  for (const item of tunnelRules) {
    if (typeof item !== "object" || item === null) {
      throw new Error("invalid vault section");
    }
    const entry = item as Record<string, unknown>;
    const kind = entry.kind as TunnelRuleKind;
    const dynamic = kind === "dynamic";
    const bindMin = kind === "remote" ? 0 : 1;
    if (
      typeof entry.id !== "string" ||
      !RULE_ID_PATTERN.test(entry.id) ||
      ruleIds.has(entry.id) ||
      typeof entry.hostId !== "string" ||
      (entry.hostId !== "" && !hostIds.has(entry.hostId)) ||
      typeof entry.name !== "string" ||
      entry.name.trim().length === 0 ||
      entry.name.length > MAX_NAME_CHARS ||
      hasUnsafeText(entry.name) ||
      !TUNNEL_RULE_KINDS.includes(kind) ||
      typeof entry.bindHost !== "string" ||
      (entry.bindHost.trim().length > 0 &&
        (!validHostText(entry.bindHost.trim()) ||
          !validTunnelBindHost(entry.bindHost.trim()))) ||
      !isFiniteNumber(entry.bindPort) ||
      !Number.isInteger(entry.bindPort) ||
      entry.bindPort < bindMin ||
      entry.bindPort > 65535 ||
      typeof entry.targetHost !== "string" ||
      !isFiniteNumber(entry.targetPort) ||
      !Number.isInteger(entry.targetPort) ||
      entry.targetPort < (dynamic ? 0 : 1) ||
      entry.targetPort > 65535 ||
      (dynamic &&
        (entry.targetHost !== "" || entry.targetPort !== 0)) ||
      (!dynamic && !validTunnelTargetHost(entry.targetHost.trim())) ||
      typeof entry.paused !== "boolean" ||
      !isFiniteNumber(entry.createdAt) ||
      !isFiniteNumber(entry.updatedAt)
    ) {
      throw new Error("invalid tunnel rule entry");
    }
    ruleIds.add(entry.id);
  }
  return {
    version: 1,
    hosts: hostsRaw.map((host) => {
      const h = host as HostEntry;
      return { ...h, services: [...h.services] };
    }),
    keys: keysRaw as KeyEntry[],
    identities: identities as IdentityEntry[],
    knownHosts: knownHosts as KnownHostEntry[],
    agentKeys: agentKeys as AgentKeyEntry[],
    tunnelRules: tunnelRules as TunnelRuleEntry[],
  };
}

export function serializeVault(data: VaultData): string {
  return JSON.stringify(
    {
      version: 1,
      hosts: data.hosts,
      keys: data.keys,
      identities: data.identities,
      knownHosts: data.knownHosts,
      agentKeys: data.agentKeys,
      tunnelRules: data.tunnelRules ?? [],
    },
    null,
    2,
  );
}

export type VaultErrorCode =
  | "passphrase"
  | "name"
  | "address"
  | "port"
  | "group"
  | "username"
  | "services"
  | "keyMissing"
  | "nameTaken"
  | "referenced"
  | "notFound"
  | "storage"
  | "invalid"
  | "tunnelName"
  | "tunnelKind"
  | "bindHost"
  | "bindPort"
  | "targetHost"
  | "targetPort"
  | "tunnelConflict";

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: VaultErrorCode };

function hasControl(value: string): boolean {
  return /[\u0000-\u001f\u007f-\u009f]/.test(value);
}

export function validateKeyName(name: string): boolean {
  const trimmed = name.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_NAME_CHARS &&
    !hasUnsafeText(trimmed)
  );
}

export function validateHostDraft(
  draft: {
    name: string;
    group: string;
    protocol: HostProtocol;
    address: string;
    port: string | number;
    username: string;
    auth: AuthMethod;
    keyId: string;
    identityId?: string;
    services: readonly HostService[];
  },
  data: VaultData,
): ValidationResult<{
  name: string;
  group: string;
  protocol: HostProtocol;
  address: string;
  port: number;
  username: string;
  auth: AuthMethod;
  keyId: string;
  identityId: string;
  services: HostService[];
}> {
  const name = draft.name.trim();
  if (name.length === 0 || name.length > MAX_NAME_CHARS || hasUnsafeText(name)) {
    return { ok: false, error: "name" };
  }
  const group = draft.group.trim();
  if (group.length > MAX_GROUP_CHARS || hasUnsafeText(group)) {
    return { ok: false, error: "group" };
  }
  const address = draft.address.trim();
  if (
    !validAddress(address) ||
    address.includes("://")
  ) {
    return { ok: false, error: "address" };
  }
  const portText = String(draft.port).trim();
  if (!/^\d{1,5}$/.test(portText)) {
    return { ok: false, error: "port" };
  }
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: "port" };
  }
  const username = draft.username.trim();
  if (!validUsername(username)) {
    return { ok: false, error: "username" };
  }
  const services = HOST_SERVICES.filter((service) =>
    draft.services.includes(service),
  );
  if (services.length === 0) {
    return { ok: false, error: "services" };
  }
  const identityId = draft.identityId ?? "";
  const identity =
    identityId === ""
      ? undefined
      : data.identities.find((item) => item.id === identityId);
  if (identityId !== "" && identity === undefined) {
    return { ok: false, error: "keyMissing" };
  }
  if (
    identity === undefined &&
    draft.auth === "key" &&
    !data.keys.some((key) => key.id === draft.keyId)
  ) {
    return { ok: false, error: "keyMissing" };
  }
  if (
    identity !== undefined &&
    identity.auth === "key" &&
    !data.keys.some((key) => key.id === identity.keyId)
  ) {
    return { ok: false, error: "keyMissing" };
  }
  return {
    ok: true,
    value: {
      name,
      group,
      address,
      port,
      username,
      protocol: draft.protocol === "rdp" ? "rdp" : "ssh",
      auth: identity === undefined ? draft.auth : identity.auth,
      keyId:
        identity !== undefined
          ? identity.keyId
          : draft.auth === "key"
            ? draft.keyId
            : "",
      identityId,
      services,
    },
  };
}

export function defaultPort(protocol: HostProtocol): number {
  return protocol === "rdp" ? 3389 : 22;
}

/** Formats `host:port`, bracketing IPv6 literals. */
export function formatHostAddress(address: string, port: number): string {
  const needsBrackets = address.includes(":") && !address.startsWith("[");
  return `${needsBrackets ? `[${address}]` : address}:${port}`;
}

export function hostServiceLabels(
  services: readonly HostService[],
): HostService[] {
  return HOST_SERVICES.filter((service) => services.includes(service));
}

export function hostPrimaryIcon(
  services: readonly HostService[],
): "terminal" | "folder" | "tunnel" | "monitor" {
  const first = hostServiceLabels(services)[0] ?? "terminal";
  return first === "terminal"
    ? "terminal"
    : first === "sftp"
      ? "folder"
      : first === "tunnel"
        ? "tunnel"
        : "monitor";
}

export interface HostGroup {
  name: string;
  hosts: HostEntry[];
}

/** Groups hosts by their local group, keeping first-seen group order. */
export function groupHosts(
  hosts: readonly HostEntry[],
  query: string,
): HostGroup[] {
  const needle = query.trim().toLocaleLowerCase();
  const groups: HostGroup[] = [];
  const index = new Map<string, HostGroup>();
  for (const host of hosts) {
    if (needle.length > 0 && !hostMatches(host, needle)) continue;
    let group = index.get(host.group);
    if (group === undefined) {
      group = { name: host.group, hosts: [] };
      index.set(host.group, group);
      groups.push(group);
    }
    group.hosts.push(host);
  }
  return groups;
}

function hostMatches(host: HostEntry, needle: string): boolean {
  const fields = [
    host.name,
    host.address,
    host.group,
    host.username,
    formatHostAddress(host.address, host.port),
    ...host.services,
  ];
  return fields.some((field) => field.toLocaleLowerCase().includes(needle));
}

export function filterKeys(keys: readonly KeyEntry[], query: string): KeyEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length === 0) return [...keys];
  return keys.filter((key) =>
    [key.name, key.algorithm, key.fingerprint, key.publicKey].some((field) =>
      field.toLocaleLowerCase().includes(needle),
    ),
  );
}

/** Hosts and identities that reference a key (referenced keys cannot be deleted). */
export function keyReferences(
  data: VaultData,
  keyId: string,
): { hosts: HostEntry[]; identities: IdentityEntry[] } {
  const identities = data.identities.filter(
    (identity) => identity.auth === "key" && identity.keyId === keyId,
  );
  const identityIds = new Set(identities.map((identity) => identity.id));
  return {
    hosts: data.hosts.filter(
      (host) =>
        (host.auth === "key" && host.keyId === keyId) ||
        (host.identityId !== "" && identityIds.has(host.identityId)),
    ),
    identities,
  };
}

export function keyReferenceCount(data: VaultData, keyId: string): number {
  const refs = keyReferences(data, keyId);
  return refs.hosts.length + refs.identities.length;
}

/** Hosts that reference an identity (referenced identities cannot be deleted). */
export function identityReferences(
  data: VaultData,
  identityId: string,
): HostEntry[] {
  if (identityId === "") return [];
  return data.hosts.filter((host) => host.identityId === identityId);
}

export function filterIdentities(
  identities: readonly IdentityEntry[],
  query: string,
): IdentityEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length === 0) return [...identities];
  return identities.filter((identity) =>
    [identity.name, identity.username].some((field) =>
      field.toLocaleLowerCase().includes(needle),
    ),
  );
}

export interface IdentityDraft {
  name: string;
  auth: IdentityAuth;
  keyId: string;
  username: string;
  port: string | number | null;
}

export function validateIdentityDraft(
  draft: IdentityDraft,
  data: VaultData,
): ValidationResult<{
  name: string;
  auth: IdentityAuth;
  keyId: string;
  username: string;
  port: number | null;
}> {
  const name = draft.name.trim();
  if (
    name.length === 0 ||
    name.length > MAX_NAME_CHARS ||
    hasUnsafeText(name)
  ) {
    return { ok: false, error: "name" };
  }
  if (draft.auth !== "key" && draft.auth !== "agent") {
    return { ok: false, error: "invalid" };
  }
  if (
    draft.auth === "key" &&
    !data.keys.some((key) => key.id === draft.keyId)
  ) {
    return { ok: false, error: "keyMissing" };
  }
  const username = draft.username.trim();
  if (!validUsername(username)) {
    return { ok: false, error: "username" };
  }
  let port: number | null = null;
  if (draft.port !== null && String(draft.port).trim() !== "") {
    const text = String(draft.port).trim();
    if (!/^\d{1,5}$/.test(text)) return { ok: false, error: "port" };
    const parsed = Number(text);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      return { ok: false, error: "port" };
    }
    port = parsed;
  }
  return {
    ok: true,
    value: {
      name,
      auth: draft.auth,
      keyId: draft.auth === "key" ? draft.keyId : "",
      username,
      port,
    },
  };
}

/** Draft of one tunnel rule as typed in the rule form (feature 26). */
export interface TunnelRuleDraft {
  name: string;
  kind: TunnelRuleKind;
  bindHost: string;
  bindPort: string | number;
  targetHost: string;
  targetPort: string | number;
  paused?: boolean;
}

/** Target/listen host without control or invisible characters. */
function validHostText(host: string): boolean {
  return validTunnelHostName(host) && !UNSAFE_INVISIBLE.test(host);
}

/** Listen host: canonical all-interface spellings only (no numeric bypass). */
function validTunnelBindHost(host: string): boolean {
  // `*`, `0`, `0.0`, `0x0`, expanded zero Ipv6 and other non-canonical
  // all-interface spellings are rejected here (canonical `0.0.0.0`, `::`,
  // `[::]` remain allowed).
  return validHostText(host) && validCanonicalTunnelHost(host);
}

/** Target host: not an all-interface literal (targets go to connect()). */
function validTunnelTargetHost(host: string): boolean {
  return validHostText(host) && validCanonicalTunnelHost(host);
}

/**
 * Canonical listen address for conflict checks: an empty host, `localhost`
 * and `127.0.0.1` all bind the same loopback interface.
 */
function normalizedListenHost(host: string): string {
  const value = host.trim().toLowerCase();
  if (value === "" || value === "localhost" || value === "127.0.0.1") {
    return "127.0.0.1";
  }
  if (isUnspecifiedHost(value)) return "0.0.0.0";
  return value;
}

/**
 * Validates a tunnel rule draft (mirrors the Rust forwarding engine limits:
 * id/host/port bounds). Same-scope conflicts compare local and dynamic rules
 * as one listener class (both bind on this machine); remote rules bind on
 * the server and compare listen address, port and target. Two sessions that
 * pick the same listen address at runtime surface the engine error inline.
 */
export function validateTunnelRuleDraft(
  draft: TunnelRuleDraft,
  existing: readonly TunnelRuleEntry[],
  options: { hostId: string; ruleId?: string | null },
): ValidationResult<{
  name: string;
  kind: TunnelRuleKind;
  bindHost: string;
  bindPort: number;
  targetHost: string;
  targetPort: number;
  paused: boolean;
}> {
  const name = draft.name.trim();
  if (
    name.length === 0 ||
    name.length > MAX_NAME_CHARS ||
    hasUnsafeText(name)
  ) {
    return { ok: false, error: "tunnelName" };
  }
  const kind = draft.kind;
  if (!TUNNEL_RULE_KINDS.includes(kind)) {
    return { ok: false, error: "tunnelKind" };
  }
  const bindHost = draft.bindHost.trim();
  if (bindHost.length > 0 && !validTunnelBindHost(bindHost)) {
    return { ok: false, error: "bindHost" };
  }
  const bindText = String(draft.bindPort).trim();
  if (bindText.length > 0 && !/^\d{1,5}$/.test(bindText)) {
    return { ok: false, error: "bindPort" };
  }
  const bindPort = bindText.length > 0 ? Number(bindText) : 0;
  const bindMin = kind === "remote" ? 0 : 1;
  if (
    !Number.isInteger(bindPort) ||
    bindPort < bindMin ||
    bindPort > 65535
  ) {
    return { ok: false, error: "bindPort" };
  }
  const isDynamic = kind === "dynamic";
  const targetHost = isDynamic ? "" : draft.targetHost.trim();
  let targetPort = 0;
  if (!isDynamic) {
    if (!validTunnelTargetHost(targetHost)) {
      return { ok: false, error: "targetHost" };
    }
    const targetText = String(draft.targetPort).trim();
    if (!/^\d{1,5}$/.test(targetText)) {
      return { ok: false, error: "targetPort" };
    }
    targetPort = Number(targetText);
    if (
      !Number.isInteger(targetPort) ||
      targetPort < 1 ||
      targetPort > 65535
    ) {
      return { ok: false, error: "targetPort" };
    }
  }
  const listenHost = normalizedListenHost(bindHost);
  const sameScope = existing.filter(
    (rule) =>
      rule.hostId === options.hostId &&
      rule.id !== (options.ruleId ?? null),
  );
  const conflicts = sameScope.some((rule) => {
    if (normalizedListenHost(rule.bindHost) !== listenHost) return false;
    if (rule.bindPort !== bindPort) return false;
    if (kind === "remote" || rule.kind === "remote") {
      return (
        rule.kind === "remote" &&
        kind === "remote" &&
        rule.targetHost.toLowerCase() === targetHost.toLowerCase() &&
        rule.targetPort === targetPort
      );
    }
    return true;
  });
  if (conflicts) {
    return { ok: false, error: "tunnelConflict" };
  }
  return {
    ok: true,
    value: {
      name,
      kind,
      bindHost,
      bindPort,
      targetHost,
      targetPort,
      paused: draft.paused === true,
    },
  };
}

// Safe unquoted characters for POSIX shells. A token made only of these
// stays readable; anything else is single-quoted so copied commands never
// reinterpret host data as shell syntax.
const SHELL_SAFE_TOKEN = /^[A-Za-z0-9._:/@%+=,\[\]-]+$/;

function shellQuote(token: string): string {
  if (token.length === 0) return "''";
  if (SHELL_SAFE_TOKEN.test(token)) return token;
  return `'${token.replace(/'/g, "'\\''")}'`;
}

/** The `ssh -L/-R/-D` equivalent of a tunnel rule for copying to any terminal. */
export function tunnelSshCommand(
  rule: Pick<
    TunnelRuleEntry,
    | "kind"
    | "bindHost"
    | "bindPort"
    | "targetHost"
    | "targetPort"
  >,
  host: Pick<HostEntry, "address" | "port" | "username">,
  effectiveUsername?: string,
): string {
  const user =
    (effectiveUsername !== undefined && effectiveUsername.length > 0
      ? effectiveUsername
      : host.username
    ).trim();
  // Empty listen hosts bind loopback in the Rust engine (remote forwards pass
  // `127.0.0.1` to `tcpip_forward`), so the copyable command matches that.
  const bind = rule.bindHost.trim() || "127.0.0.1";
  const address =
    host.address.includes(":") && !host.address.startsWith("[")
      ? `[${host.address}]`
      : host.address;
  const target = `${user.length > 0 ? `${user}@` : ""}${address}`;
  const portArg = host.port !== 22 ? ` -p ${shellQuote(String(host.port))}` : "";
  let forward = "";
  if (rule.kind === "dynamic") {
    forward = `-D ${shellQuote(`${bind}:${rule.bindPort}`)}`;
  } else {
    const flag = rule.kind === "remote" ? "-R" : "-L";
    forward = `${flag} ${shellQuote(
      `${bind}:${rule.bindPort}:${rule.targetHost}:${rule.targetPort}`,
    )}`;
  }
  return `ssh -N ${forward} ${shellQuote(target)}${portArg}`;
}

/** Default unique key name for an algorithm: `ed25519`, `ed25519-2`, … */
export function defaultKeyName(
  algorithm: SshKeyAlgorithm,
  keys: readonly KeyEntry[],
): string {
  const base = algorithm;
  const taken = new Set(keys.map((key) => key.name));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${keys.length + 1}`;
}

export function uniqueCopyName(base: string, taken: readonly string[]): string {
  const names = new Set(taken);
  const first = `${base} copy`;
  if (!names.has(first)) return first;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base} copy ${n}`;
    if (!names.has(candidate)) return candidate;
  }
  return `${base} copy ${taken.length + 1}`;
}

export interface RelativeDay {
  kind: "today" | "yesterday" | "days" | "date";
  days: number;
  date: string;
  time: string;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function relativeDay(timestamp: number, now: number): RelativeDay {
  const date = new Date(timestamp);
  const today = new Date(now);
  const dayStart = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
  const todayStart = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  ).getTime();
  const days = Math.max(0, Math.round((todayStart - dayStart) / 86_400_000));
  const iso = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
    date.getDate(),
  )}`;
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (days === 0) return { kind: "today", days, date: iso, time };
  if (days === 1) return { kind: "yesterday", days, date: iso, time };
  if (days < 7) return { kind: "days", days, date: iso, time };
  return { kind: "date", days, date: iso, time };
}

/** `YYYY-MM-DD` in local time for key import rows. */
export function formatDate(timestamp: number): string {
  return relativeDay(timestamp, timestamp).date;
}

export function algorithmLabel(algorithm: SshKeyAlgorithm): string {
  return algorithm === "ed25519"
    ? "Ed25519"
    : algorithm === "rsa-4096"
      ? "RSA-4096"
      : "ECDSA P-256";
}
