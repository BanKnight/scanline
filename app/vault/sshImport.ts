/**
 * SSH config / known_hosts import preview (design spec §6.2, feature 26).
 * Rust `VaultStore.scanSsh` reads the local `~/.ssh` files with strict path
 * and ownership checks; this module turns the raw text into a preview with
 * new/conflict states and resolves the user's choices into one atomic vault
 * import. Private key text is parsed in memory and only reaches the vault
 * encrypted.
 */

import { VaultStore } from "scanline-native";

import {
  uniqueCopyName,
  validateHostDraft,
  validateKeyName,
  type HostEntry,
  type VaultData,
} from "./model";
import {
  fingerprintForBlob,
  importSshPrivateKey,
  type SshKeyAlgorithm,
} from "./sshKey";
import type {
  ImportApplyInput,
  ImportHostInput,
  ImportKeyInput,
} from "./store";

export interface SshScan {
  supported: boolean;
  available: boolean;
  config: string | null;
  knownHosts: string | null;
  keys: string[];
}

/** Injectable local SSH file source (tests provide an in-memory fake). */
export interface SshSource {
  scan(): Promise<SshScan>;
  readKey(fileName: string): Promise<string | null>;
}

export const NATIVE_SSH_SOURCE: SshSource = {
  scan: async () => {
    const raw = await VaultStore.scanSsh();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      supported: parsed.supported === true,
      available: parsed.available === true,
      config: typeof parsed.config === "string" ? parsed.config : null,
      knownHosts:
        typeof parsed.knownHosts === "string" ? parsed.knownHosts : null,
      keys: Array.isArray(parsed.keys)
        ? parsed.keys.filter((item): item is string => typeof item === "string")
        : [],
    };
  },
  readKey: async (fileName) => {
    const text = await VaultStore.readSshKey(fileName);
    return text === null ? null : text;
  },
};

export interface ConfigHost {
  alias: string;
  address: string;
  port: number;
  username: string;
  identityFile: string;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function validPort(value: string): number | null {
  if (!/^\d{1,5}$/.test(value)) return null;
  const port = Number(value);
  return port >= 1 && port <= 65535 ? port : null;
}

/**
 * Parses `Host` blocks from an OpenSSH client config. Wildcard patterns and
 * `Match` blocks are skipped because they do not describe one concrete host.
 */
export function parseSshConfig(text: string): ConfigHost[] {
  const hosts: ConfigHost[] = [];
  let current: ConfigHost | null = null;
  let currentValid = true;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const match = /^([A-Za-z][A-Za-z0-9]*)(?:\s*=\s*|\s+)(.*)$/.exec(line);
    if (match === null) continue;
    const key = match[1]!.toLowerCase();
    const value = unquote(match[2]!);
    if (key === "host") {
      if (current !== null && currentValid && current.address.length > 0) {
        hosts.push(current);
      }
      const aliases = value.split(/\s+/).filter((alias) => alias.length > 0);
      currentValid =
        aliases.length === 1 &&
        !/[*?!]/.test(aliases[0]!) &&
        aliases[0]!.length <= 64;
      current = currentValid
        ? {
            alias: aliases[0]!,
            address: aliases[0]!,
            port: 22,
            username: "",
            identityFile: "",
          }
        : null;
      continue;
    }
    if (key === "match") {
      if (current !== null && currentValid && current.address.length > 0) {
        hosts.push(current);
      }
      current = null;
      currentValid = false;
      continue;
    }
    if (current === null || !currentValid) continue;
    if (key === "hostname" && value.length > 0) current.address = value;
    else if (key === "user" && value.length > 0) current.username = value;
    else if (key === "port") {
      const port = validPort(value);
      if (port !== null) current.port = port;
    } else if (key === "identityfile" && value.length > 0) {
      current.identityFile = value;
    }
  }
  if (current !== null && currentValid && current.address.length > 0) {
    hosts.push(current);
  }
  return hosts;
}

export interface ParsedKnownHost {
  address: string;
  port: number;
  algorithm: string;
  fingerprint: string;
}

function decodeBase64(text: string): Uint8Array | null {
  try {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function knownHostPattern(token: string): { address: string; port: number } | null {
  if (token.length === 0 || token.startsWith("|") || /[*?!]/.test(token)) {
    return null;
  }
  const bracketed = /^\[([^\]]+)\]:(\d{1,5})$/.exec(token);
  if (bracketed !== null) {
    const port = validPort(bracketed[2]!);
    return port === null ? null : { address: bracketed[1]!, port };
  }
  return token.includes(":") ? null : { address: token, port: 22 };
}

/** Parses plain `known_hosts` lines into address/port + SHA256 fingerprints. */
export async function parseKnownHosts(
  text: string,
): Promise<ParsedKnownHost[]> {
  const out: ParsedKnownHost[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#") || line.startsWith("@")) {
      continue;
    }
    const fields = line.split(/\s+/);
    if (fields.length < 3) continue;
    const [hostField, algorithm, keyField] = fields;
    if (!/^ssh-|^ecdsa-/.test(algorithm!)) continue;
    const blob = decodeBase64(keyField!);
    if (blob === null) continue;
    const fingerprint = await fingerprintForBlob(blob);
    for (const token of hostField!.split(",")) {
      const pattern = knownHostPattern(token);
      if (pattern === null) continue;
      const key = `${pattern.address}:${pattern.port}\u0000${fingerprint}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        address: pattern.address,
        port: pattern.port,
        algorithm: algorithm!,
        fingerprint,
      });
    }
  }
  return out;
}

function identityBaseName(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}

export interface ImportKeyItem {
  fileName: string;
  /** Vault key name this file will be stored as (or reuses). */
  name: string;
  algorithm: SshKeyAlgorithm;
  publicKey: string;
  fingerprint: string;
  privateKey: string;
  /** A key with the same fingerprint already exists in the vault. */
  alreadyPresent: boolean;
  existingKeyId: string;
  skipped: boolean;
}

export interface ImportKeyError {
  fileName: string;
  code: "encrypted" | "unsupported" | "invalid";
}

export type ImportConflictChoice = "keep-both" | "merge-group" | "";

export interface ImportHostItem {
  id: string;
  name: string;
  address: string;
  port: number;
  username: string;
  group: string;
  /** Imported key file this host's IdentityFile points at, if any. */
  keyFile: string;
  /** Resolved key name for `keyFile`; empty when no key applies. */
  keyName: string;
  conflict: boolean;
  conflictWith: string;
  choice: ImportConflictChoice;
  skipped: boolean;
}

export interface ImportPreview {
  supported: boolean;
  available: boolean;
  hosts: ImportHostItem[];
  keys: ImportKeyItem[];
  keyErrors: ImportKeyError[];
  knownHosts: ParsedKnownHost[];
  /** Summary of local sources outside `~/.ssh` (not available yet). */
  otherSources: { id: "putty" | "mobaxterm" | "securecrt"; supported: boolean }[];
}

function uniqueKeyName(base: string, taken: Set<string>): string {
  const clean = base.replace(/[^\x21-\x7e]/g, "").slice(0, 64);
  const candidate = validateKeyName(clean) ? clean : "imported-key";
  if (!taken.has(candidate)) return candidate;
  for (let n = 2; n < 1000; n += 1) {
    const next = `${candidate.slice(0, 60)}-${n}`;
    if (!taken.has(next)) return next;
  }
  return candidate;
}

/** Suggests a unique vault key name from a picked private-key file name. */
export function keyNameFromFile(
  fileName: string,
  keys: readonly { name: string }[],
): string {
  const normalized = fileName.replace(/\\/g, "/");
  const baseName = normalized.slice(normalized.lastIndexOf("/") + 1);
  return uniqueKeyName(
    baseName,
    new Set(keys.map((key) => key.name)),
  );
}

/** Builds the import preview from a scan and the current vault. */
export async function buildImportPreview(
  scan: SshScan,
  source: SshSource,
  data: VaultData,
): Promise<ImportPreview> {
  const keys: ImportKeyItem[] = [];
  const keyErrors: ImportKeyError[] = [];
  const takenNames = new Set(data.keys.map((key) => key.name));
  const byFileName = new Map<string, ImportKeyItem>();
  for (const fileName of scan.keys) {
    let text: string | null = null;
    try {
      text = await source.readKey(fileName);
    } catch {
      text = null;
    }
    if (text === null) continue;
    try {
      const parsed = await importSshPrivateKey(text);
      const existing = data.keys.find(
        (key) => key.fingerprint === parsed.fingerprint,
      );
      if (existing !== undefined) {
        const item: ImportKeyItem = {
          fileName,
          name: existing.name,
          algorithm: existing.algorithm,
          publicKey: parsed.publicKey,
          fingerprint: parsed.fingerprint,
          privateKey: text,
          alreadyPresent: true,
          existingKeyId: existing.id,
          skipped: false,
        };
        keys.push(item);
        byFileName.set(fileName, item);
        continue;
      }
      const name = uniqueKeyName(fileName, takenNames);
      takenNames.add(name);
      const item: ImportKeyItem = {
        fileName,
        name,
        algorithm: parsed.algorithm,
        publicKey: parsed.publicKey,
        fingerprint: parsed.fingerprint,
        privateKey: text,
        alreadyPresent: false,
        existingKeyId: "",
        skipped: false,
      };
      keys.push(item);
      byFileName.set(fileName, item);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      keyErrors.push({
        fileName,
        code: message.includes("encrypted")
          ? "encrypted"
          : message.includes("unsupported")
            ? "unsupported"
            : "invalid",
      });
    }
  }

  const configHosts = parseSshConfig(scan.config ?? "");
  const hosts: ImportHostItem[] = [];
  const seenAliases = new Set<string>();
  for (const config of configHosts) {
    if (seenAliases.has(config.alias)) continue;
    seenAliases.add(config.alias);
    const keyFile =
      config.identityFile.length > 0
        ? identityBaseName(config.identityFile)
        : "";
    const keyItem = keyFile.length > 0 ? byFileName.get(keyFile) : undefined;
    const existing = data.hosts.find(
      (host) =>
        host.name === config.alias ||
        (host.address === config.address && host.port === config.port),
    );
    const valid = validateHostDraft(
      {
        name: config.alias,
        group: "",
        protocol: "ssh",
        address: config.address,
        port: config.port,
        username: config.username,
        auth: "password",
        keyId: "",
        services: ["terminal"],
      },
      data,
    );
    if (!valid.ok) continue;
    hosts.push({
      id: `cfg-${hosts.length}-${config.alias}`,
      name: config.alias,
      address: config.address,
      port: config.port,
      username: config.username,
      group: "",
      keyFile: keyItem === undefined ? "" : keyFile,
      keyName: keyItem === undefined ? "" : keyItem.name,
      conflict: existing !== undefined,
      conflictWith: existing?.id ?? "",
      choice: "",
      skipped: false,
    });
  }

  return {
    supported: scan.supported,
    available: scan.available,
    hosts,
    keys,
    keyErrors,
    knownHosts: await parseKnownHosts(scan.knownHosts ?? ""),
    otherSources: [
      { id: "putty", supported: false },
      { id: "mobaxterm", supported: false },
      { id: "securecrt", supported: false },
    ],
  };
}

export function pendingConflicts(preview: ImportPreview): number {
  return preview.hosts.filter(
    (host) => host.conflict && !host.skipped && host.choice === "",
  ).length;
}

export function selectedHostCount(preview: ImportPreview): number {
  return preview.hosts.filter(
    (host) =>
      !host.skipped && (!host.conflict || host.choice === "keep-both"),
  ).length;
}

export function selectedKeyCount(preview: ImportPreview): number {
  return preview.keys.filter((key) => !key.skipped && !key.alreadyPresent)
    .length;
}

/**
 * Resolves the preview choices into the atomic import input. Returns `null`
 * while a selected conflict still needs a choice or nothing is selected.
 */
export function resolveImport(
  preview: ImportPreview,
  data: VaultData,
): ImportApplyInput | null {
  if (pendingConflicts(preview) > 0) return null;
  const includedKeys = preview.keys.filter(
    (key) => !key.skipped && !key.alreadyPresent,
  );
  const keyInputs: ImportKeyInput[] = includedKeys.map((key) => ({
    name: key.name,
    algorithm: key.algorithm,
    publicKey: key.publicKey,
    fingerprint: key.fingerprint,
    privateKey: key.privateKey,
  }));
  const includedKeyNames = new Set(includedKeys.map((key) => key.name));
  const takenNames = [...data.hosts.map((host) => host.name)];
  const hostInputs: ImportHostInput[] = [];
  for (const host of preview.hosts) {
    if (host.skipped) continue;
    if (host.conflict && host.choice === "merge-group") continue;
    let name = host.name;
    if (host.conflict) {
      name = uniqueCopyName(host.name, takenNames);
    }
    takenNames.push(name);
    const keyExisting =
      host.keyName.length > 0
        ? data.keys.find((key) => key.name === host.keyName)
        : undefined;
    const keyIncluded =
      host.keyName.length > 0 && includedKeyNames.has(host.keyName);
    const useKey = keyExisting !== undefined || keyIncluded;
    hostInputs.push({
      name,
      group: host.group,
      protocol: "ssh",
      address: host.address,
      port: host.port,
      username: host.username,
      auth: useKey ? "key" : "password",
      keyId: keyExisting?.id ?? "",
      keyName: useKey ? host.keyName : undefined,
      identityId: "",
      services: ["terminal"],
    });
  }
  if (hostInputs.length === 0 && keyInputs.length === 0) return null;
  return {
    hosts: hostInputs,
    keys: keyInputs,
    knownHosts: preview.knownHosts.map((entry) => ({
      address: entry.address,
      port: entry.port,
      algorithm: entry.algorithm,
      fingerprint: entry.fingerprint,
    })),
  };
}

export function existingConflictHosts(
  preview: ImportPreview,
  data: VaultData,
): HostEntry[] {
  const ids = new Set(
    preview.hosts
      .filter((host) => host.conflict)
      .map((host) => host.conflictWith),
  );
  return data.hosts.filter((host) => ids.has(host.id));
}
