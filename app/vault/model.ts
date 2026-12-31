/**
 * Host/key vault data model (design spec §6.2, feature 26). Pure types,
 * parsing, validation, grouping and reference rules; file and crypto I/O
 * live in `store.ts` and `sshKey.ts`.
 */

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

export interface VaultData {
  version: 1;
  hosts: HostEntry[];
  keys: KeyEntry[];
  identities: IdentityEntry[];
  knownHosts: KnownHostEntry[];
  agentKeys: AgentKeyEntry[];
}

export function emptyVault(): VaultData {
  return {
    version: 1,
    hosts: [],
    keys: [],
    identities: [],
    knownHosts: [],
    agentKeys: [],
  };
}

const MAX_NAME_CHARS = 64;
const MAX_GROUP_CHARS = 40;
const MAX_ADDRESS_CHARS = 253;
const MAX_USERNAME_CHARS = 64;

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
  | "invalid";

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
    !hasControl(trimmed)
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
  if (name.length === 0 || name.length > MAX_NAME_CHARS || hasControl(name)) {
    return { ok: false, error: "name" };
  }
  const group = draft.group.trim();
  if (group.length > MAX_GROUP_CHARS || hasControl(group)) {
    return { ok: false, error: "group" };
  }
  const address = draft.address.trim();
  if (
    address.length === 0 ||
    address.length > MAX_ADDRESS_CHARS ||
    /[\s\u0000-\u001f\u007f-\u009f/\\]/.test(address) ||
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
  if (
    username.length > MAX_USERNAME_CHARS ||
    hasControl(username) ||
    /\s/.test(username)
  ) {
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
    hasControl(name)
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
  if (
    username.length > MAX_USERNAME_CHARS ||
    hasControl(username) ||
    /\s/.test(username)
  ) {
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
