/**
 * Reactive host/key vault store (feature 26). Native builds persist under
 * `<dataDir>/vault/` through `VaultStore` (0700 directory, 0600 files, atomic
 * writes); private keys are AES-GCM blobs and the per-machine key lives in
 * `vault.key`. Web builds fall back to NSH Storage with the same shape.
 */

import { platform, signal, Storage } from "nsh";
import { VaultStore } from "scanline-native";

import {
  findKnownHost,
  isHostKeyFingerprint,
  pruneUnusedKnownHosts,
} from "./knownHosts";
import {
  defaultKeyName,
  emptyVault,
  identityReferences,
  keyReferences,
  parseVault,
  serializeVault,
  uniqueCopyName,
  validateHostDraft,
  validateIdentityDraft,
  validateKeyName,
  validateTunnelRuleDraft,
  type AuthMethod,
  type HostEntry,
  type HostProtocol,
  type HostService,
  type IdentityDraft,
  type IdentityEntry,
  type KeyEntry,
  type KnownHostEntry,
  type TunnelRuleDraft,
  type TunnelRuleEntry,
  type VaultData,
  type VaultErrorCode,
} from "./model";
import {
  decodeVaultKey,
  decryptSecret,
  encodeVaultKey,
  encryptSecret,
  generateSshKey,
  importSshPrivateKey,
  randomVaultKey,
  classifySshKeyImportError,
  type ImportedSshKey,
  type SshKeyAlgorithm,
} from "./sshKey";

export interface VaultPersistence {
  read(name: "vault.json" | "vault.key"): Promise<string | null>;
  write(
    name: "vault.json" | "vault.key",
    content: string,
  ): Promise<string | null>;
}

/** Native platforms: private 0600 files via the Rust VaultStore. */
export const NATIVE_VAULT_PERSISTENCE: VaultPersistence = {
  read: async (name) => VaultStore.read(name),
  write: async (name, content) => VaultStore.write(name, content),
};

const VAULT_STORAGE_PREFIX = "scanline.vault.";
const MAX_VAULT_STORAGE_BYTES = 4 * 1024 * 1024;

function vaultStorageKey(name: "vault.json" | "vault.key"): string {
  return VAULT_STORAGE_PREFIX + name;
}

/**
 * Web build: the native VaultStore has no filesystem, so the vault lives in
 * NSH Storage (localStorage on web, plain text, readable by same-origin
 * scripts). Private keys are still stored only as encrypted blobs, but the
 * vault key sits beside them in the same origin; the UI labels this as web
 * preview storage rather than local encrypted vault.
 */
export const STORAGE_VAULT_PERSISTENCE: VaultPersistence = {
  read: async (name) => {
    const value = await Storage.getItem(vaultStorageKey(name));
    if (value !== null && value.length > MAX_VAULT_STORAGE_BYTES) {
      throw new Error("vault file too large");
    }
    return value;
  },
  write: async (name, content) => {
    if (content.length > MAX_VAULT_STORAGE_BYTES) {
      throw new Error("vault file too large");
    }
    await Storage.setItem(vaultStorageKey(name), content);
    return null;
  },
};

export function defaultVaultPersistence(): VaultPersistence {
  return platform.os === "web"
    ? STORAGE_VAULT_PERSISTENCE
    : NATIVE_VAULT_PERSISTENCE;
}

export interface VaultOptions {
  /** Defaults to the platform persistence; `null` keeps the vault in memory. */
  persistence?: VaultPersistence | null;
  now?: () => number;
  id?: () => string;
}

export type VaultOpResult =
  | { ok: true }
  | { ok: false; error: VaultErrorCode };

export type VaultHostResult =
  | { ok: true; host: HostEntry }
  | { ok: false; error: VaultErrorCode };

export type VaultKeyResult =
  | { ok: true; key: KeyEntry }
  | { ok: false; error: VaultErrorCode };

export type VaultKeyImportError =
  | VaultErrorCode
  | "encrypted"
  | "unsupported"
  | "keyInvalid";

export type VaultKeyImportResult =
  | { ok: true; key: KeyEntry; existing: boolean }
  | { ok: false; error: VaultKeyImportError };

export type VaultIdentityResult =
  | { ok: true; identity: IdentityEntry }
  | { ok: false; error: VaultErrorCode };

export type VaultImportOpResult =
  | VaultImportResult
  | { ok: false; error: VaultErrorCode };

export type VaultSecretResult =
  | { ok: true; secret: string }
  | { ok: false; error: VaultErrorCode };

export interface HostKeyDraft {
  address: string;
  port: number;
  algorithm: string;
  fingerprint: string;
}

const HOST_KEY_CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function validHostKeyDraft(input: HostKeyDraft): boolean {
  const address = input.address.trim();
  const algorithm = input.algorithm.trim();
  return (
    address.length > 0 &&
    address.length <= 253 &&
    !HOST_KEY_CONTROL.test(address) &&
    Number.isInteger(input.port) &&
    input.port >= 1 &&
    input.port <= 65535 &&
    algorithm.length > 0 &&
    algorithm.length <= 64 &&
    !HOST_KEY_CONTROL.test(algorithm) &&
    input.fingerprint.startsWith("SHA256:") &&
    input.fingerprint.length <= 128 &&
    !HOST_KEY_CONTROL.test(input.fingerprint)
  );
}

export interface HostDraft {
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
}

/** A key parsed from an imported private key file, before encryption. */
export interface ImportKeyInput {
  name: string;
  algorithm: SshKeyAlgorithm;
  publicKey: string;
  fingerprint: string;
  privateKey: string;
}

/** A host resolved from an import preview; `keyName` links to an imported key. */
export interface ImportHostInput extends Omit<HostDraft, "keyId"> {
  keyName?: string;
  keyId?: string;
}

export interface ImportKnownHostInput {
  address: string;
  port: number;
  algorithm: string;
  fingerprint: string;
}

export interface ImportApplyInput {
  hosts: readonly ImportHostInput[];
  keys: readonly ImportKeyInput[];
  knownHosts?: readonly ImportKnownHostInput[];
}

export interface VaultImportResult {
  ok: true;
  addedHosts: number;
  addedKeys: number;
  knownHosts: number;
}

export type VaultTunnelRuleResult =
  | { ok: true; rule: TunnelRuleEntry }
  | { ok: false; error: VaultErrorCode };

function errorMessage(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause);
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").slice(0, 512);
}

let idCounter = 0;

function fallbackId(): string {
  idCounter += 1;
  return `v${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function newId(idFn: () => string): string {
  try {
    return idFn();
  } catch {
    return fallbackId();
  }
}

/**
 * Owns the live vault data and serializes every read-modify-write so two
 * quick edits never interleave. Hosts and keys are small, so whole-file
 * writes are simple and atomic.
 */
export class VaultController {
  readonly data = signal<VaultData>(emptyVault());
  readonly ready = signal(false);
  readonly loadError = signal("");
  readonly storageFailed = signal(false);

  private readonly persistence: VaultPersistence | null;
  private readonly nowFn: () => number;
  private readonly idFn: () => string;
  private key: Uint8Array | null = null;
  private startPromise: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: VaultOptions = {}) {
    this.persistence =
      options.persistence === undefined
        ? defaultVaultPersistence()
        : options.persistence;
    this.nowFn = options.now ?? (() => Date.now());
    this.idFn = options.id ?? (() => crypto.randomUUID());
  }

  /** Loads the vault once and creates the machine key on first run. */
  start(): Promise<void> {
    if (this.startPromise === null) this.startPromise = this.load();
    return this.startPromise;
  }

  private async load(): Promise<void> {
    try {
      let rawKey: string | null = null;
      let rawVault: string | null = null;
      if (this.persistence !== null) {
        rawKey = await this.persistence.read("vault.key");
        rawVault = await this.persistence.read("vault.json");
      }
      if (rawKey === null) {
        this.key = randomVaultKey();
        if (this.persistence !== null) {
          await this.persistence.write("vault.key", encodeVaultKey(this.key));
        }
      } else {
        this.key = decodeVaultKey(rawKey);
      }
      if (rawVault !== null) this.data.set(parseVault(rawVault));
    } catch (cause) {
      this.loadError.set(errorMessage(cause));
      this.storageFailed.set(true);
    } finally {
      this.ready.set(true);
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async commit(next: VaultData): Promise<VaultOpResult> {
    if (this.persistence !== null) {
      try {
        await this.persistence.write("vault.json", serializeVault(next));
      } catch (cause) {
        this.storageFailed.set(true);
        console.warn(`vault save failed: ${errorMessage(cause)}`);
        return { ok: false, error: "storage" };
      }
    }
    this.storageFailed.set(false);
    this.data.set(next);
    return { ok: true };
  }

  private async run<T>(
    task: (data: VaultData) => Promise<T>,
  ): Promise<T | { ok: false; error: VaultErrorCode }> {
    await this.start();
    if (this.loadError().length > 0) return { ok: false, error: "invalid" };
    return this.enqueue(() => task(this.data()));
  }

  /** Creates or updates a host from the edit form draft. */
  saveHost(id: string | null, draft: HostDraft): Promise<VaultHostResult> {
    return this.run(async (data) => {
      const validated = validateHostDraft(draft, data);
      if (!validated.ok) return validated;
      const now = this.nowFn();
      if (id === null) {
        const host: HostEntry = {
          id: newId(this.idFn),
          ...validated.value,
          lastConnectedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        const saved = await this.commit({
          ...data,
          hosts: [...data.hosts, host],
        });
        return saved.ok ? { ok: true as const, host } : saved;
      }
      const existing = data.hosts.find((host) => host.id === id);
      if (existing === undefined) return { ok: false, error: "notFound" as const };
      const host: HostEntry = {
        ...existing,
        ...validated.value,
        updatedAt: now,
      };
      const saved = await this.commit({
        ...data,
        hosts: data.hosts.map((item) => (item.id === id ? host : item)),
      });
      return saved.ok ? { ok: true as const, host } : saved;
    });
  }

  deleteHost(id: string): Promise<VaultOpResult> {
    return this.run(async (data) => {
      if (!data.hosts.some((host) => host.id === id)) {
        return { ok: false, error: "notFound" as const };
      }
      const hosts = data.hosts.filter((host) => host.id !== id);
      return this.commit({
        ...data,
        hosts,
        knownHosts: pruneUnusedKnownHosts(hosts, data.knownHosts),
        // Host-scoped tunnel rules go with their host; global library rules
        // (`hostId === ""`) stay.
        tunnelRules: data.tunnelRules.filter((rule) => rule.hostId !== id),
      });
    });
  }

  /** Copies a host with a unique "<name> copy" name, right after the original. */
  duplicateHost(id: string): Promise<VaultHostResult> {
    return this.run(async (data) => {
      const index = data.hosts.findIndex((host) => host.id === id);
      if (index < 0) return { ok: false, error: "notFound" as const };
      const source = data.hosts[index]!;
      const now = this.nowFn();
      const copy: HostEntry = {
        ...source,
        id: newId(this.idFn),
        name: uniqueCopyName(
          source.name,
          data.hosts.map((host) => host.name),
        ),
        lastConnectedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      const hosts = [...data.hosts];
      hosts.splice(index + 1, 0, copy);
      const saved = await this.commit({ ...data, hosts });
      return saved.ok ? { ok: true as const, host: copy } : saved;
    });
  }

  /**
   * Generates a key with WebCrypto (RSA-4096 natively), encrypts its private
   * key into the vault, and stores only the encrypted blob plus public data.
   */
  generateKey(input: {
    name?: string;
    algorithm: SshKeyAlgorithm;
    passphrase: string;
  }): Promise<VaultKeyResult> {
    return this.run(async (data) => {
      const requested = input.name === undefined ? "" : input.name.trim();
      const name =
        requested.length > 0 ? requested : defaultKeyName(input.algorithm, data.keys);
      if (!validateKeyName(name)) return { ok: false, error: "name" as const };
      if (data.keys.some((key) => key.name === name)) {
        return { ok: false, error: "nameTaken" as const };
      }
      const vaultKey = this.key;
      if (vaultKey === null) return { ok: false, error: "storage" as const };
      try {
        const generated = await generateSshKey(input.algorithm);
        const secret = await encryptSecret(
          generated.privateKey,
          vaultKey,
          input.passphrase,
        );
        const entry: KeyEntry = {
          id: newId(this.idFn),
          name,
          algorithm: input.algorithm,
          publicKey: generated.publicKey,
          fingerprint: generated.fingerprint,
          encryptedPrivateKey: secret.blob,
          passphraseProtected: input.passphrase.length > 0,
          source: "generated",
          createdAt: this.nowFn(),
        };
        const saved = await this.commit({
          ...data,
          keys: [...data.keys, entry],
        });
        return saved.ok ? { ok: true as const, key: entry } : saved;
      } catch (cause) {
        console.warn(`vault key generation failed: ${errorMessage(cause)}`);
        return { ok: false, error: "invalid" as const };
      }
    });
  }

  /**
   * Imports one unencrypted OpenSSH private key file as a vault key. The
   * fingerprint is the identity: re-importing the same key returns the
   * existing entry (`existing: true`) instead of creating a duplicate.
   */
  importKey(input: {
    name: string;
    privateKey: string;
  }): Promise<VaultKeyImportResult> {
    return this.run(async (data) => {
      const name = input.name.trim();
      if (!validateKeyName(name)) return { ok: false, error: "name" as const };
      if (input.privateKey.length > 128 * 1024) {
        return { ok: false, error: "keyInvalid" as const };
      }
      let parsed: ImportedSshKey;
      try {
        parsed = await importSshPrivateKey(input.privateKey);
      } catch (cause) {
        const kind = classifySshKeyImportError(cause);
        return {
          ok: false,
          error:
            kind === "encrypted"
              ? ("encrypted" as const)
              : kind === "unsupported"
                ? ("unsupported" as const)
                : ("keyInvalid" as const),
        };
      }
      const existing = data.keys.find(
        (key) => key.fingerprint === parsed.fingerprint,
      );
      if (existing !== undefined) {
        return { ok: true as const, key: existing, existing: true };
      }
      if (data.keys.some((key) => key.name === name)) {
        return { ok: false, error: "nameTaken" as const };
      }
      const vaultKey = this.key;
      if (vaultKey === null) return { ok: false, error: "storage" as const };
      try {
        const secret = await encryptSecret(input.privateKey, vaultKey, "");
        const entry: KeyEntry = {
          id: newId(this.idFn),
          name,
          algorithm: parsed.algorithm,
          publicKey: parsed.publicKey,
          fingerprint: parsed.fingerprint,
          encryptedPrivateKey: secret.blob,
          passphraseProtected: false,
          source: "imported",
          createdAt: this.nowFn(),
        };
        const saved = await this.commit({
          ...data,
          keys: [...data.keys, entry],
        });
        return saved.ok
          ? { ok: true as const, key: entry, existing: false }
          : (saved as VaultKeyImportResult);
      } catch (cause) {
        console.warn(`vault key import failed: ${errorMessage(cause)}`);
        return { ok: false, error: "keyInvalid" as const };
      }
    });
  }

  renameKey(id: string, name: string): Promise<VaultOpResult> {
    return this.run(async (data) => {
      const trimmed = name.trim();
      if (!validateKeyName(trimmed)) return { ok: false, error: "name" as const };
      if (data.keys.some((key) => key.id !== id && key.name === trimmed)) {
        return { ok: false, error: "nameTaken" as const };
      }
      if (!data.keys.some((key) => key.id === id)) {
        return { ok: false, error: "notFound" as const };
      }
      return this.commit({
        ...data,
        keys: data.keys.map((key) =>
          key.id === id ? { ...key, name: trimmed } : key,
        ),
      });
    });
  }

  /** Deletes a key only when no host or identity references it. */
  deleteKey(id: string): Promise<VaultOpResult> {
    return this.run(async (data) => {
      if (!data.keys.some((key) => key.id === id)) {
        return { ok: false, error: "notFound" as const };
      }
      const refs = keyReferences(data, id);
      if (refs.hosts.length > 0 || refs.identities.length > 0) {
        return { ok: false, error: "referenced" as const };
      }
      return this.commit({
        ...data,
        keys: data.keys.filter((key) => key.id !== id),
      });
    });
  }

  /** Creates or updates an identity entry (key/agent + username + port). */
  saveIdentity(
    id: string | null,
    draft: IdentityDraft,
  ): Promise<VaultIdentityResult> {
    return this.run(async (data) => {
      const validated = validateIdentityDraft(draft, data);
      if (!validated.ok) return validated;
      const value = validated.value;
      if (
        data.identities.some(
          (identity) => identity.id !== id && identity.name === value.name,
        )
      ) {
        return { ok: false, error: "nameTaken" as const };
      }
      if (id === null) {
        const identity: IdentityEntry = {
          id: newId(this.idFn),
          ...value,
        };
        const saved = await this.commit({
          ...data,
          identities: [...data.identities, identity],
        });
        return saved.ok
          ? { ok: true as const, identity }
          : (saved as { ok: false; error: VaultErrorCode });
      }
      const existing = data.identities.find((item) => item.id === id);
      if (existing === undefined) {
        return { ok: false, error: "notFound" as const };
      }
      const identity: IdentityEntry = { ...existing, ...value };
      const saved = await this.commit({
        ...data,
        identities: data.identities.map((item) =>
          item.id === id ? identity : item,
        ),
      });
      return saved.ok
        ? { ok: true as const, identity }
        : (saved as { ok: false; error: VaultErrorCode });
    });
  }

  /** Deletes an identity only when no host references it. */
  deleteIdentity(id: string): Promise<VaultOpResult> {
    return this.run(async (data) => {
      if (!data.identities.some((identity) => identity.id === id)) {
        return { ok: false, error: "notFound" as const };
      }
      if (identityReferences(data, id).length > 0) {
        return { ok: false, error: "referenced" as const };
      }
      return this.commit({
        ...data,
        identities: data.identities.filter((identity) => identity.id !== id),
      });
    });
  }

  /**
   * Registers a public identity offered by the local ssh-agent. Only the
   * label and fingerprint are stored; the private key stays in the agent.
   */
  addAgentKey(input: {
    label: string;
    fingerprint: string;
  }): Promise<VaultOpResult> {
    return this.run(async (data) => {
      const label = input.label
        .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
        .trim()
        .slice(0, 120);
      const fingerprint = input.fingerprint.trim();
      if (label.length === 0 || !isHostKeyFingerprint(fingerprint)) {
        return { ok: false, error: "invalid" as const };
      }
      if (data.agentKeys.some((key) => key.fingerprint === fingerprint)) {
        return { ok: true as const };
      }
      if (data.agentKeys.length >= 100) {
        return { ok: false, error: "invalid" as const };
      }
      return this.commit({
        ...data,
        agentKeys: [
          ...data.agentKeys,
          { id: newId(this.idFn), label, fingerprint },
        ],
      });
    });
  }

  /** Removes an ssh-agent reference from the key library. */
  removeAgentKey(id: string): Promise<VaultOpResult> {
    return this.run(async (data) => {
      if (!data.agentKeys.some((key) => key.id === id)) {
        return { ok: false, error: "notFound" as const };
      }
      return this.commit({
        ...data,
        agentKeys: data.agentKeys.filter((key) => key.id !== id),
      });
    });
  }

  /**
   * Remembers a new server host key ("Accept and remember"). An existing
   * entry with a different fingerprint is never overwritten here; that
   * requires the explicit `updateHostKey` path.
   */
  rememberHostKey(input: HostKeyDraft): Promise<VaultOpResult> {
    return this.run(async (data) => {
      if (!validHostKeyDraft(input)) return { ok: false, error: "invalid" as const };
      const address = input.address.trim();
      const existing = findKnownHost(data.knownHosts, address, input.port);
      if (existing !== undefined) {
        if (existing.fingerprint === input.fingerprint) return { ok: true as const };
        return { ok: false, error: "invalid" as const };
      }
      const now = this.nowFn();
      return this.commit({
        ...data,
        knownHosts: [
          ...data.knownHosts,
          {
            address,
            port: input.port,
            algorithm: input.algorithm.trim(),
            fingerprint: input.fingerprint,
            addedAt: now,
            updatedAt: now,
            previousFingerprint: "",
          },
        ],
      });
    });
  }

  /**
   * Decrypts a stored private key for one connection attempt. The plaintext
   * is returned to the caller only and is never stored in a signal or on
   * disk; a passphrase-protected key needs its passphrase each time.
   */
  decryptPrivateKey(
    keyId: string,
    passphrase = "",
  ): Promise<VaultSecretResult> {
    return this.run(async (data) => {
      const key = data.keys.find((item) => item.id === keyId);
      if (key === undefined) return { ok: false, error: "notFound" as const };
      const vaultKey = this.key;
      if (vaultKey === null) return { ok: false, error: "storage" as const };
      try {
        const secret = await decryptSecret(
          key.encryptedPrivateKey,
          vaultKey,
          passphrase,
        );
        return { ok: true as const, secret };
      } catch {
        return {
          ok: false,
          error: key.passphraseProtected
            ? ("passphrase" as const)
            : ("invalid" as const),
        };
      }
    });
  }

  /**
   * Creates or updates one tunnel rule (feature 26; design spec §6.1).
   * `hostId === ""` stores it in the global library, otherwise on that host.
   * Validation is shared with the rule form (`validateTunnelRuleDraft`).
   */
  saveTunnelRule(
    id: string | null,
    hostId: string,
    draft: TunnelRuleDraft,
  ): Promise<VaultTunnelRuleResult> {
    return this.run(async (data) => {
      if (hostId !== "" && !data.hosts.some((host) => host.id === hostId)) {
        return { ok: false, error: "notFound" as const };
      }
      const existing = id === null ? undefined : data.tunnelRules.find((rule) => rule.id === id);
      if (id !== null && existing === undefined) {
        return { ok: false, error: "notFound" as const };
      }
      const validated = validateTunnelRuleDraft(draft, data.tunnelRules, {
        hostId,
        ruleId: id,
      });
      if (!validated.ok) return validated;
      const now = this.nowFn();
      let rule: TunnelRuleEntry;
      let nextRules: TunnelRuleEntry[];
      if (existing === undefined) {
        rule = {
          id: newId(this.idFn),
          hostId,
          ...validated.value,
          createdAt: now,
          updatedAt: now,
        };
        nextRules = [...data.tunnelRules, rule];
      } else {
        rule = {
          ...existing,
          hostId,
          ...validated.value,
          createdAt: existing.createdAt,
          updatedAt: now,
        };
        nextRules = data.tunnelRules.map((item) =>
          item.id === rule.id ? rule : item,
        );
      }
      const saved = await this.commit({ ...data, tunnelRules: nextRules });
      return saved.ok
        ? { ok: true as const, rule }
        : (saved as { ok: false; error: VaultErrorCode });
    });
  }

  /** Removes one persisted tunnel rule (the live forward is stopped by the caller). */
  deleteTunnelRule(id: string): Promise<VaultOpResult> {
    return this.run(async (data) => {
      if (!data.tunnelRules.some((rule) => rule.id === id)) {
        return { ok: false, error: "notFound" as const };
      }
      return this.commit({
        ...data,
        tunnelRules: data.tunnelRules.filter((rule) => rule.id !== id),
      });
    });
  }

  /** Persists a rule's paused flag without touching its other fields. */
  setTunnelRulePaused(id: string, paused: boolean): Promise<VaultOpResult> {
    return this.run(async (data) => {
      const existing = data.tunnelRules.find((rule) => rule.id === id);
      if (existing === undefined) {
        return { ok: false, error: "notFound" as const };
      }
      const now = this.nowFn();
      return this.commit({
        ...data,
        tunnelRules: data.tunnelRules.map((rule) =>
          rule.id === id ? { ...rule, paused, updatedAt: now } : rule,
        ),
      });
    });
  }

  /** Records a successful connection time without changing host config. */
  markHostConnected(hostId: string): Promise<VaultOpResult> {
    return this.run(async (data) => {
      const existing = data.hosts.find((host) => host.id === hostId);
      if (existing === undefined) {
        return { ok: false, error: "notFound" as const };
      }
      const host: HostEntry = { ...existing, lastConnectedAt: this.nowFn() };
      return this.commit({
        ...data,
        hosts: data.hosts.map((item) => (item.id === hostId ? host : item)),
      });
    });
  }

  /**
   * Replaces a changed host key after the user explicitly confirmed the
   * update; `previousFingerprint` must still match the stored fingerprint,
   * and the old value is kept in `previousFingerprint` for audit reference.
   */
  updateHostKey(
    input: HostKeyDraft & { previousFingerprint: string },
  ): Promise<VaultOpResult> {
    return this.run(async (data) => {
      if (!validHostKeyDraft(input)) return { ok: false, error: "invalid" as const };
      const existing = findKnownHost(data.knownHosts, input.address, input.port);
      if (existing === undefined) return { ok: false, error: "notFound" as const };
      if (
        existing.fingerprint !== input.previousFingerprint ||
        existing.fingerprint === input.fingerprint
      ) {
        return { ok: false, error: "invalid" as const };
      }
      const now = this.nowFn();
      return this.commit({
        ...data,
        knownHosts: data.knownHosts.map((entry) =>
          entry === existing
            ? {
                ...entry,
                algorithm: input.algorithm.trim(),
                fingerprint: input.fingerprint,
                previousFingerprint: existing.fingerprint,
                updatedAt: now,
              }
            : entry,
        ),
      });
    });
  }

  /**
   * Applies an import preview atomically: encrypted private keys become new
   * key entries (deduplicated by fingerprint), hosts resolve `keyName` to the
   * imported or existing key, and known_hosts entries merge by address+port.
   */
  applyImport(input: ImportApplyInput): Promise<VaultImportOpResult> {
    return this.run(async (data) => {
      const vaultKey = this.key;
      if (vaultKey === null) return { ok: false, error: "storage" as const };
      const now = this.nowFn();
      const keys = [...data.keys];
      const keyIdByName = new Map(keys.map((key) => [key.name, key.id]));
      let addedKeys = 0;
      try {
        for (const item of input.keys) {
          const existing = keys.find(
            (key) => key.fingerprint === item.fingerprint,
          );
          if (existing !== undefined) {
            keyIdByName.set(item.name, existing.id);
            continue;
          }
          const name = item.name.trim();
          if (!validateKeyName(name)) {
            return { ok: false, error: "name" as const };
          }
          if (keys.some((key) => key.name === name)) {
            return { ok: false, error: "nameTaken" as const };
          }
          const secret = await encryptSecret(item.privateKey, vaultKey, "");
          const entry: KeyEntry = {
            id: newId(this.idFn),
            name,
            algorithm: item.algorithm,
            publicKey: item.publicKey,
            fingerprint: item.fingerprint,
            encryptedPrivateKey: secret.blob,
            passphraseProtected: false,
            source: "imported",
            createdAt: now,
          };
          keys.push(entry);
          keyIdByName.set(name, entry.id);
          addedKeys += 1;
        }
      } catch (cause) {
        console.warn(`vault import encrypt failed: ${errorMessage(cause)}`);
        return { ok: false, error: "invalid" as const };
      }
      const next: VaultData = { ...data, keys };
      const hosts = [...data.hosts];
      for (const item of input.hosts) {
        let keyId = item.keyId ?? "";
        if (keyId === "" && item.keyName !== undefined && item.keyName !== "") {
          const resolved = keyIdByName.get(item.keyName);
          if (resolved === undefined) {
            return { ok: false, error: "keyMissing" as const };
          }
          keyId = resolved;
        }
        const validated = validateHostDraft({ ...item, keyId }, next);
        if (!validated.ok) return validated;
        if (hosts.some((host) => host.name === validated.value.name)) {
          return { ok: false, error: "nameTaken" as const };
        }
        hosts.push({
          id: newId(this.idFn),
          ...validated.value,
          lastConnectedAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      const knownHosts = [...data.knownHosts];
      const incoming = input.knownHosts ?? [];
      for (const item of incoming) {
        const index = knownHosts.findIndex(
          (entry) =>
            entry.address === item.address && entry.port === item.port,
        );
        if (index >= 0) {
          const previous = knownHosts[index]!;
          if (previous.fingerprint !== item.fingerprint) {
            knownHosts[index] = {
              ...previous,
              algorithm: item.algorithm,
              fingerprint: item.fingerprint,
              previousFingerprint: previous.fingerprint,
              updatedAt: now,
            };
          }
          continue;
        }
        knownHosts.push({
          address: item.address,
          port: item.port,
          algorithm: item.algorithm,
          fingerprint: item.fingerprint,
          addedAt: now,
          updatedAt: now,
          previousFingerprint: "",
        });
      }
      const saved = await this.commit({
        ...data,
        keys,
        hosts,
        knownHosts,
      });
      if (!saved.ok) return saved;
      return {
        ok: true as const,
        addedHosts: input.hosts.length,
        addedKeys,
        knownHosts: incoming.length,
      };
    });
  }
}
