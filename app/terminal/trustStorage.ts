import { platform, Storage } from "nsh";
import { TrustStore } from "scanline-native";

import type { TrustPersistence } from "./workspace";

/** NSH Storage key prefix for the web trust files. */
export const TRUST_STORAGE_PREFIX = "scanline.trust.";

/** Same 512 KiB cap the native TrustStore enforces per file. */
export const MAX_TRUST_STORAGE_BYTES = 512 * 1024;

/** Same `<stem>.json` shape the native TrustStore accepts. */
const TRUST_NAME = /^[A-Za-z0-9_-]{1,56}\.json$/;

const TRUST_FILES = ["rules.json", "audit.json"] as const;
type TrustFileName = (typeof TRUST_FILES)[number];

function isTrustFile(name: string): name is TrustFileName {
  return name === "rules.json" || name === "audit.json";
}

function storageKey(name: string): string {
  if (!TRUST_NAME.test(name)) {
    throw new Error(`invalid trust store name: ${name}`);
  }
  return TRUST_STORAGE_PREFIX + name;
}

function storageName(key: string): string | null {
  if (!key.startsWith(TRUST_STORAGE_PREFIX)) return null;
  const name = key.slice(TRUST_STORAGE_PREFIX.length);
  return TRUST_NAME.test(name) ? name : null;
}

/** Native platforms: private 0600 files via the Rust TrustStore. */
export const NATIVE_TRUST_PERSISTENCE: TrustPersistence = {
  read: (name) => TrustStore.read(name),
  write: (name, content) => TrustStore.write(name, content),
};

/**
 * Web build: the Rust TrustStore has no filesystem, so trust rules and the
 * audit log live in NSH Storage (localStorage on web, per origin, 5 MB cap;
 * plain text, readable by same-origin scripts and other tabs of the app).
 * Reads apply after startup unless the user already changed the file; the
 * 512 KiB per-file cap matches the native store. `subscribe` propagates
 * changes made by another tab so a revoked rule cannot be revived by a stale
 * tab's next flush.
 */
export const STORAGE_TRUST_PERSISTENCE: TrustPersistence = {
  read: async (name) => {
    const value = await Storage.getItem(storageKey(name));
    if (value !== null && value.length > MAX_TRUST_STORAGE_BYTES) {
      throw new Error("trust store read: file too large");
    }
    return value;
  },
  write: async (name, content) => {
    if (content.length > MAX_TRUST_STORAGE_BYTES) {
      throw new Error("trust store write: content too large");
    }
    await Storage.setItem(storageKey(name), content);
    return null;
  },
  subscribe: (listener) =>
    Storage.on("change", (change) => {
      if (change.key === null || change.key === undefined) {
        // Every entry was removed (e.g. site data cleared): both files are gone.
        for (const name of TRUST_FILES) listener(name, null);
        return;
      }
      const name = storageName(change.key);
      if (name === null || !isTrustFile(name)) return;
      const value = change.value ?? null;
      // Oversized external values are ignored rather than parsed.
      if (value !== null && value.length > MAX_TRUST_STORAGE_BYTES) return;
      listener(name, value);
    }),
};

/** The default trust persistence for this platform. */
export function defaultTrustPersistence(): TrustPersistence {
  return platform.os === "web"
    ? STORAGE_TRUST_PERSISTENCE
    : NATIVE_TRUST_PERSISTENCE;
}
