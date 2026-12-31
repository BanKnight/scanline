/**
 * SSH key generation and OpenSSH wire encoding on WebCrypto (design spec
 * §6.2, feature 26). Private keys never leave the machine: they are encoded
 * in OpenSSH `openssh-key-v1` format and stored only after AES-GCM
 * encryption in the local vault.
 */

import { VaultStore } from "scanline-native";

export type SshKeyAlgorithm = "ed25519" | "rsa-4096" | "ecdsa-p256";

export interface GeneratedSshKey {
  algorithm: SshKeyAlgorithm;
  /** `authorized_keys` line (type + base64 blob). */
  publicKey: string;
  /** Unencrypted OpenSSH private key text, for vault encryption only. */
  privateKey: string;
  /** `SHA256:<base64-no-padding>` fingerprint of the public key blob. */
  fingerprint: string;
}

const encoder = new TextEncoder();
const OPENSSH_MAGIC = "openssh-key-v1\u0000";

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  out[0] = (value >>> 24) & 0xff;
  out[1] = (value >>> 16) & 0xff;
  out[2] = (value >>> 8) & 0xff;
  out[3] = value & 0xff;
  return out;
}

function sshString(bytes: Uint8Array): Uint8Array {
  return concatBytes([u32(bytes.length), bytes]);
}

function sshText(value: string): Uint8Array {
  return sshString(encoder.encode(value));
}

/** RFC 4251 mpint: big-endian two's complement without redundant zeros. */
function mpint(bytes: Uint8Array): Uint8Array {
  let start = 0;
  while (start < bytes.length && bytes[start] === 0) start += 1;
  const trimmed = bytes.slice(start);
  if (trimmed.length === 0) return sshString(new Uint8Array(0));
  if ((trimmed[0] & 0x80) !== 0) {
    const padded = new Uint8Array(trimmed.length + 1);
    padded.set(trimmed, 1);
    return sshString(padded);
  }
  return sshString(trimmed);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  return fromBase64(padded);
}

function base64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Fingerprint as `SHA256:<unpadded base64>` (OpenSSH default). */
export async function fingerprintForBlob(blob: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", blob));
  return `SHA256:${toBase64(digest).replace(/=+$/, "")}`;
}

/** Short display form used by list rows and reference rows. */
export function shortFingerprint(fingerprint: string): string {
  const body = fingerprint.startsWith("SHA256:") ? fingerprint.slice(7) : fingerprint;
  return `SHA256:${body.slice(0, 16)}…`;
}

function wrapPrivateKey(text: string): string {
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += 70) {
    lines.push(text.slice(i, i + 70));
  }
  return [
    "-----BEGIN OPENSSH PRIVATE KEY-----",
    ...lines,
    "-----END OPENSSH PRIVATE KEY-----",
    "",
  ].join("\n");
}

interface PrivateSection {
  keyType: string;
  fields: Uint8Array[];
}

function encodePrivateKey(publicBlob: Uint8Array, section: PrivateSection): string {
  const check = new Uint8Array(4);
  crypto.getRandomValues(check);
  const checkInt =
    ((check[0] << 24) | (check[1] << 16) | (check[2] << 8) | check[3]) >>> 0;
  const privateParts: Uint8Array[] = [
    u32(checkInt),
    u32(checkInt),
    sshText(section.keyType),
    ...section.fields,
    sshText(""),
  ];
  let privateBytes = concatBytes(privateParts);
  let pad = 1;
  while (privateBytes.length % 8 !== 0) {
    privateBytes = concatBytes([privateBytes, new Uint8Array([pad])]);
    pad += 1;
  }
  const header = concatBytes([
    sshText("none"),
    sshText("none"),
    sshText(""),
    u32(1),
    sshString(publicBlob),
    sshString(privateBytes),
  ]);
  const text = concatBytes([encoder.encode(OPENSSH_MAGIC), header]);
  return wrapPrivateKey(toBase64(text));
}

async function generateEd25519(): Promise<{
  blob: Uint8Array;
  section: PrivateSection;
}> {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ]);
  if (!("publicKey" in pair) || !("privateKey" in pair)) {
    throw new Error("Ed25519 key generation returned a secret key");
  }
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  // RFC 8410 SPKI: 12-byte header + raw 32-byte public key.
  const spkiPrefix = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];
  if (spki.length !== 44 || spkiPrefix.some((byte, i) => spki[i] !== byte)) {
    throw new Error("unexpected Ed25519 public key encoding");
  }
  // RFC 8410 PKCS#8: 16-byte header + 32-byte seed.
  const seed = pkcs8.slice(pkcs8.length - 32);
  if (seed.length !== 32) throw new Error("unexpected Ed25519 private key encoding");
  const rawPub = spki.slice(12);
  const blob = concatBytes([sshText("ssh-ed25519"), sshString(rawPub)]);
  return {
    blob,
    section: {
      keyType: "ssh-ed25519",
      fields: [sshString(rawPub), sshString(concatBytes([seed, rawPub]))],
    },
  };
}

async function generateEcdsaP256(): Promise<{
  blob: Uint8Array;
  section: PrivateSection;
}> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  if (!("publicKey" in pair) || !("privateKey" in pair)) {
    throw new Error("ECDSA key generation returned a secret key");
  }
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (jwk.x === undefined || jwk.y === undefined || jwk.d === undefined) {
    throw new Error("ECDSA key is missing coordinates");
  }
  const x = fromBase64Url(jwk.x);
  const y = fromBase64Url(jwk.y);
  const d = fromBase64Url(jwk.d);
  if (x.length !== 32 || y.length !== 32 || d.length !== 32) {
    throw new Error("unexpected ECDSA P-256 key size");
  }
  const point = concatBytes([new Uint8Array([0x04]), x, y]);
  const blob = concatBytes([
    sshText("ecdsa-sha2-nistp256"),
    sshText("nistp256"),
    sshString(point),
  ]);
  return {
    blob,
    section: {
      keyType: "ecdsa-sha2-nistp256",
      fields: [sshText("nistp256"), sshString(point), mpint(d)],
    },
  };
}

async function generateRsa4096(): Promise<{
  blob: Uint8Array;
  section: PrivateSection;
}> {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 4096,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  if (!("publicKey" in pair) || !("privateKey" in pair)) {
    throw new Error("RSA key generation returned a secret key");
  }
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (
    jwk.n === undefined ||
    jwk.e === undefined ||
    jwk.d === undefined ||
    jwk.p === undefined ||
    jwk.q === undefined ||
    jwk.qi === undefined
  ) {
    throw new Error("RSA key is missing components");
  }
  const n = fromBase64Url(jwk.n);
  const e = fromBase64Url(jwk.e);
  const d = fromBase64Url(jwk.d);
  const p = fromBase64Url(jwk.p);
  const q = fromBase64Url(jwk.q);
  const qi = fromBase64Url(jwk.qi);
  const blob = concatBytes([sshText("ssh-rsa"), mpint(e), mpint(n)]);
  return {
    blob,
    section: {
      keyType: "ssh-rsa",
      fields: [mpint(n), mpint(e), mpint(d), mpint(qi), mpint(p), mpint(q)],
    },
  };
}

/** Generates a private key with WebCrypto and encodes it as OpenSSH. */
export async function generateSshKey(
  algorithm: SshKeyAlgorithm,
): Promise<GeneratedSshKey> {
  if (algorithm === "rsa-4096") {
    // RSA-4096 takes seconds; the native module generates it off the engine
    // thread. Browser builds return an empty array and use WebCrypto below.
    const native = await VaultStore.generateRsa4096();
    if (native.length === 3) {
      return {
        algorithm,
        publicKey: native[0]!,
        privateKey: native[1]!,
        fingerprint: native[2]!,
      };
    }
  }
  const generated =
    algorithm === "ed25519"
      ? await generateEd25519()
      : algorithm === "ecdsa-p256"
        ? await generateEcdsaP256()
        : await generateRsa4096();
  const keyType =
    algorithm === "ed25519"
      ? "ssh-ed25519"
      : algorithm === "ecdsa-p256"
        ? "ecdsa-sha2-nistp256"
        : "ssh-rsa";
  // Yield back to the host between key generation and encoding so long RSA
  // generations do not hold one JS turn.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return {
    algorithm,
    publicKey: `${keyType} ${toBase64(generated.blob)}`,
    privateKey: encodePrivateKey(generated.blob, generated.section),
    fingerprint: await fingerprintForBlob(generated.blob),
  };
}

export interface ImportedSshKey {
  algorithm: SshKeyAlgorithm;
  publicKey: string;
  fingerprint: string;
}

/**
 * Reads metadata from an unencrypted OpenSSH private key (`openssh-key-v1`
 * with `ciphername = "none"`). Encrypted private keys and unknown algorithms
 * are rejected instead of being imported in a half-usable state.
 */
export async function importSshPrivateKey(
  text: string,
): Promise<ImportedSshKey> {
  const begin = "-----BEGIN OPENSSH PRIVATE KEY-----";
  const end = "-----END OPENSSH PRIVATE KEY-----";
  const start = text.indexOf(begin);
  const finish = text.indexOf(end, start);
  if (start < 0 || finish < 0) {
    throw new Error("unsupported private key format");
  }
  const body = text
    .slice(start + begin.length, finish)
    .replace(/\s+/g, "");
  let encoded: Uint8Array;
  try {
    encoded = fromBase64(body);
  } catch {
    throw new Error("invalid private key encoding");
  }
  const magic = encoder.encode(OPENSSH_MAGIC);
  if (encoded.length < magic.length + 8) {
    throw new Error("invalid private key encoding");
  }
  for (let i = 0; i < magic.length; i += 1) {
    if (encoded[i] !== magic[i]) {
      throw new Error("unsupported private key format");
    }
  }
  let offset = magic.length;
  const readString = (): Uint8Array => {
    if (offset + 4 > encoded.length) {
      throw new Error("invalid private key encoding");
    }
    const length =
      (encoded[offset]! << 24) |
      (encoded[offset + 1]! << 16) |
      (encoded[offset + 2]! << 8) |
      encoded[offset + 3]!;
    offset += 4;
    if (length >>> 0 > encoded.length - offset) {
      throw new Error("invalid private key encoding");
    }
    const value = encoded.slice(offset, offset + length);
    offset += length;
    return value;
  };
  const decoder = new TextDecoder();
  const cipher = decoder.decode(readString());
  const kdf = decoder.decode(readString());
  readString(); // kdfoptions
  if (cipher !== "none" || kdf !== "none") {
    throw new Error("encrypted private key not supported");
  }
  if (offset + 4 > encoded.length) {
    throw new Error("invalid private key encoding");
  }
  const nkeys =
    (encoded[offset]! << 24) |
    (encoded[offset + 1]! << 16) |
    (encoded[offset + 2]! << 8) |
    encoded[offset + 3]!;
  offset += 4;
  if (nkeys !== 1) {
    throw new Error("unsupported private key format");
  }
  const blob = readString();
  if (blob.length < 8) {
    throw new Error("invalid private key encoding");
  }
  const typeLength =
    (blob[0]! << 24) | (blob[1]! << 16) | (blob[2]! << 8) | blob[3]!;
  if (typeLength > blob.length - 4) {
    throw new Error("invalid private key encoding");
  }
  const keyType = decoder.decode(blob.slice(4, 4 + typeLength));
  let algorithm: SshKeyAlgorithm;
  if (keyType === "ssh-ed25519") algorithm = "ed25519";
  else if (keyType === "ecdsa-sha2-nistp256") algorithm = "ecdsa-p256";
  else if (keyType === "ssh-rsa") algorithm = "rsa-4096";
  else throw new Error("unsupported key type");
  return {
    algorithm,
    publicKey: `${keyType} ${toBase64(blob)}`,
    fingerprint: await fingerprintForBlob(blob),
  };
}

export type SshKeyImportError = "encrypted" | "unsupported" | "invalid";

/** Maps a private-key parser rejection to a stable import error code. */
export function classifySshKeyImportError(cause: unknown): SshKeyImportError {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (message.includes("encrypted private key")) return "encrypted";
  if (message.includes("unsupported")) return "unsupported";
  return "invalid";
}

export interface EncryptedSecret {
  /** `v2.vault.<iv>.<ciphertext>` or `v2.passphrase.<salt>.<iv>.<ciphertext>` */
  blob: string;
}

const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const PBKDF2_ITERATIONS = 210_000;

type SubtleKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;

async function derivePassphraseKey(
  passphrase: string,
  salt: Uint8Array,
): Promise<SubtleKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function importVaultKey(raw: Uint8Array): Promise<SubtleKey> {
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

const SECRET_AAD = encoder.encode("scanline-vault-secret-v1");

/**
 * Encrypts a private key with the machine vault key, optionally adding a
 * passphrase layer derived with PBKDF2-SHA256 on top. The plaintext never
 * reaches disk, and a passphrase-protected key needs both the machine key
 * and the passphrase to decrypt.
 */
export async function encryptSecret(
  plaintext: string,
  vaultKey: Uint8Array,
  passphrase: string,
): Promise<EncryptedSecret> {
  if (vaultKey.length !== AES_KEY_BYTES) {
    throw new Error("vault key must be 32 bytes");
  }
  const data = encoder.encode(plaintext);
  if (passphrase.length > 0) {
    const inner = await sealWithVaultKey(data, vaultKey);
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const iv = new Uint8Array(GCM_IV_BYTES);
    crypto.getRandomValues(iv);
    const key = await derivePassphraseKey(passphrase, salt);
    const outer = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: SECRET_AAD },
        key,
        encoder.encode(inner),
      ),
    );
    return {
      blob: `v2.passphrase.${toBase64(salt)}.${toBase64(iv)}.${toBase64(outer)}`,
    };
  }
  return { blob: `v2.vault.${await sealWithVaultKey(data, vaultKey)}` };
}

async function sealWithVaultKey(
  data: Uint8Array,
  vaultKey: Uint8Array,
): Promise<string> {
  const iv = new Uint8Array(GCM_IV_BYTES);
  crypto.getRandomValues(iv);
  const key = await importVaultKey(vaultKey);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: SECRET_AAD },
      key,
      data,
    ),
  );
  return `${toBase64(iv)}.${toBase64(ciphertext)}`;
}

async function openWithVaultKey(
  sealed: string,
  vaultKey: Uint8Array,
): Promise<Uint8Array> {
  const pieces = sealed.split(".");
  if (pieces.length !== 2) throw new Error("invalid vault secret");
  const iv = fromBase64(pieces[0]!);
  const ciphertext = fromBase64(pieces[1]!);
  const key = await importVaultKey(vaultKey);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: SECRET_AAD },
      key,
      ciphertext,
    ),
  );
}

/** Decrypts a stored private key; passphrase-protected keys require it. */
export async function decryptSecret(
  blob: string,
  vaultKey: Uint8Array,
  passphrase: string,
): Promise<string> {
  if (vaultKey.length !== AES_KEY_BYTES) {
    throw new Error("vault key must be 32 bytes");
  }
  const parts = blob.split(".");
  if (parts.length < 4 || parts[0] !== "v2") {
    throw new Error("unsupported vault secret format");
  }
  const mode = parts[1];
  if (mode === "vault") {
    if (parts.length !== 4) throw new Error("invalid vault secret");
    const plaintext = await openWithVaultKey(`${parts[2]}.${parts[3]}`, vaultKey);
    return new TextDecoder().decode(plaintext);
  }
  if (mode === "passphrase") {
    if (parts.length !== 5) throw new Error("invalid vault secret");
    if (passphrase.length === 0) throw new Error("passphrase required");
    const salt = fromBase64(parts[2]!);
    const iv = fromBase64(parts[3]!);
    const outer = fromBase64(parts[4]!);
    const key = await derivePassphraseKey(passphrase, salt);
    const inner = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: SECRET_AAD },
      key,
      outer,
    );
    const plaintext = await openWithVaultKey(new TextDecoder().decode(inner), vaultKey);
    return new TextDecoder().decode(plaintext);
  }
  throw new Error("unsupported vault secret mode");
}

/** Base64url random key for the local vault key file. */
export function randomVaultKey(): Uint8Array {
  const key = new Uint8Array(AES_KEY_BYTES);
  crypto.getRandomValues(key);
  return key;
}

export function encodeVaultKey(key: Uint8Array): string {
  return base64Url(key);
}

export function decodeVaultKey(text: string): Uint8Array {
  let key: Uint8Array;
  try {
    key = fromBase64Url(text.trim());
  } catch {
    throw new Error("invalid vault key");
  }
  if (key.length !== AES_KEY_BYTES) throw new Error("invalid vault key");
  return key;
}
