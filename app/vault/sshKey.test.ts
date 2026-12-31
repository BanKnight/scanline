import { expect, test } from "nsh/test";

import {
  decodeVaultKey,
  decryptSecret,
  encodeVaultKey,
  encryptSecret,
  fingerprintForBlob,
  generateSshKey,
  randomVaultKey,
  shortFingerprint,
} from "./sshKey";

function base64Blob(publicKey: string): Uint8Array {
  const binary = atob(publicKey.split(" ")[1]);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

test("generates OpenSSH ed25519 and ECDSA P-256 keys with SHA256 fingerprints", async () => {
  const ed = await generateSshKey("ed25519");
  expect(ed.algorithm).toBe("ed25519");
  expect(ed.publicKey.startsWith("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5")).toBe(true);
  expect(ed.privateKey.startsWith("-----BEGIN OPENSSH PRIVATE KEY-----\n")).toBe(true);
  expect(ed.privateKey.trimEnd().endsWith("-----END OPENSSH PRIVATE KEY-----")).toBe(true);
  expect(ed.fingerprint.startsWith("SHA256:")).toBe(true);
  expect(ed.fingerprint.includes("=")).toBe(false);
  expect(ed.fingerprint).toBe(await fingerprintForBlob(base64Blob(ed.publicKey)));
  expect(shortFingerprint(ed.fingerprint)).toBe(
    `SHA256:${ed.fingerprint.slice(7, 23)}…`,
  );

  const ec = await generateSshKey("ecdsa-p256");
  expect(ec.publicKey.startsWith("ecdsa-sha2-nistp256 ")).toBe(true);
  expect(ec.privateKey.startsWith("-----BEGIN OPENSSH PRIVATE KEY-----")).toBe(true);
  expect(ec.fingerprint).toBe(await fingerprintForBlob(base64Blob(ec.publicKey)));
  expect(ec.fingerprint).not.toBe(ed.fingerprint);
});

test(
  "generates an RSA-4096 key",
  async () => {
    const rsa = await generateSshKey("rsa-4096");
    expect(rsa.publicKey.startsWith("ssh-rsa ")).toBe(true);
    expect(rsa.fingerprint).toBe(await fingerprintForBlob(base64Blob(rsa.publicKey)));
  },
  60_000,
);

test("encrypts secrets with the vault key and optional passphrase", async () => {
  const vaultKey = randomVaultKey();
  expect(decodeVaultKey(encodeVaultKey(vaultKey))).toEqual(vaultKey);
  expect(() => decodeVaultKey("short")).toThrow("invalid vault key");

  const secret = "-----BEGIN OPENSSH PRIVATE KEY-----\nsecret\n";
  const sealed = await encryptSecret(secret, vaultKey, "");
  expect(sealed.blob.startsWith("v2.vault.")).toBe(true);
  expect(sealed.blob).not.toContain("secret");
  expect(await decryptSecret(sealed.blob, vaultKey, "")).toBe(secret);
  expect(encryptSecret(secret, new Uint8Array(31), "")).rejects.toThrow(
    "32 bytes",
  );

  const withPassphrase = await encryptSecret(secret, vaultKey, "correct horse");
  expect(withPassphrase.blob.startsWith("v2.passphrase.")).toBe(true);
  expect(await decryptSecret(withPassphrase.blob, vaultKey, "correct horse")).toBe(
    secret,
  );
  expect(decryptSecret(withPassphrase.blob, vaultKey, "")).rejects.toThrow(
    "passphrase required",
  );
  expect(decryptSecret(withPassphrase.blob, vaultKey, "wrong")).rejects.toThrow();
  const otherKey = randomVaultKey();
  expect(decryptSecret(sealed.blob, otherKey, "")).rejects.toThrow();
  expect(decryptSecret("v1.vault.a.b", vaultKey, "")).rejects.toThrow(
    "unsupported",
  );
  // Passphrase keys still need the machine vault key.
  expect(
    decryptSecret(withPassphrase.blob, otherKey, "correct horse"),
  ).rejects.toThrow();
});
