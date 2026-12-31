import { expect, open, test } from "nsh/test";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const STORED = `SHA256:${"A".repeat(43)}`;
const NEW = `SHA256:${"B".repeat(43)}`;
const OTHER = `SHA256:${"C".repeat(43)}`;

const texts = (app: Awaited<ReturnType<typeof open>>) => app.texts().join("\n");

async function openFixture() {
  const app = await open("./HostKeyFixture.tsx", DESKTOP);
  await app.waitUntil(
    () => app.texts("id:fixture-outcome").join("") === "idle",
    { timeout: 10000 },
  );
  return app;
}

async function outcome(app: Awaited<ReturnType<typeof open>>, value: string) {
  await app.waitUntil(
    () => app.texts("id:fixture-outcome").join("") === value,
    { timeout: 5000 },
  );
}

test("matching known_hosts fingerprint proceeds without a prompt", async () => {
  const app = await openFixture();
  await app.press("id:fixture-match");
  await outcome(app, "matched");
  expect(app.shows("id:host-key-overlay")).toBe(false);
  expect(texts(app)).not.toContain("host-key");
});

test("first connection shows the SHA256 fingerprint and remembers the key", async () => {
  const app = await openFixture();
  await app.press("id:fixture-new");
  await app.waitUntil(() => app.shows("id:host-key-overlay"), { timeout: 5000 });
  expect(app.texts("id:host-key-title").join("")).toBe("New host key");
  expect(app.texts("id:host-key-source").join("")).toBe(
    "fresh-host · 198.51.100.20:22",
  );
  expect(app.texts("id:host-key-fingerprint").join("")).toBe(OTHER);
  expect(app.texts("id:host-key-algorithm").join("")).toBe(
    "Server key type: ssh-ed25519",
  );
  expect(app.shows("id:host-key-accept")).toBe(true);
  expect(app.shows("id:host-key-remember")).toBe(true);
  expect(app.shows("id:host-key-reject")).toBe(true);
  expect(app.shows("id:host-key-update")).toBe(false);

  await app.press("id:host-key-remember");
  await outcome(app, "remembered");
  await app.waitUntil(() => !app.shows("id:host-key-overlay"), { timeout: 5000 });
  const known = JSON.parse(app.texts("id:fixture-known").join(""));
  expect(known.length).toBe(2);
  expect(known[1]).toEqual({
    address: "198.51.100.20",
    port: 22,
    fingerprint: OTHER,
    previousFingerprint: "",
  });
  const audit = JSON.parse(app.texts("id:fixture-audit").join(""));
  expect(audit).toEqual([
    {
      kind: "host-key",
      host: "fresh-host",
      hostPort: 22,
      hostKeyDecision: "remember",
      fingerprint: OTHER,
    },
  ]);
});

test("accept once trusts the session but does not store; reject and Android back refuse", async () => {
  const app = await openFixture();
  await app.press("id:fixture-new");
  await app.waitUntil(() => app.shows("id:host-key-card"), { timeout: 5000 });
  await app.press("id:host-key-accept");
  await outcome(app, "accepted");
  let known = JSON.parse(app.texts("id:fixture-known").join(""));
  expect(known.length).toBe(1);
  let audit = JSON.parse(app.texts("id:fixture-audit").join(""));
  expect(audit[0].hostKeyDecision).toBe("accept");

  // Esc rejects and is audited.
  await app.press("id:fixture-new");
  await app.waitUntil(() => app.shows("id:host-key-card"), { timeout: 5000 });
  await app.keyboard.press("escape");
  await outcome(app, "rejected");
  await app.waitUntil(() => !app.shows("id:host-key-overlay"), { timeout: 5000 });
  known = JSON.parse(app.texts("id:fixture-known").join(""));
  expect(known.length).toBe(1);
  audit = JSON.parse(app.texts("id:fixture-audit").join(""));
  expect(audit.map((item: { hostKeyDecision: string }) => item.hostKeyDecision)).toEqual([
    "accept",
    "reject",
  ]);

  // Android back rejects too (never connects and never stores).
  await app.press("id:fixture-new");
  await app.waitUntil(() => app.shows("id:host-key-card"), { timeout: 5000 });
  await app.press("id:fixture-back");
  await outcome(app, "rejected");
  expect(app.shows("id:host-key-overlay")).toBe(false);
  known = JSON.parse(app.texts("id:fixture-known").join(""));
  expect(known.length).toBe(1);
});

test("changed host key warns in red and only an explicit update replaces it", async () => {
  const app = await openFixture();
  await app.press("id:fixture-changed");
  await app.waitUntil(() => app.shows("id:host-key-overlay"), { timeout: 5000 });
  expect(app.texts("id:host-key-title").join("")).toBe("Host key changed");
  expect(app.texts("id:host-key-source").join("")).toBe(
    "web-prod-01 · 203.0.113.10:2222",
  );
  expect(app.texts("id:host-key-fingerprint").join("")).toBe(NEW);
  expect(app.texts("id:host-key-previous").join("")).toBe(STORED);
  expect(app.texts("id:host-key-message").join("")).toContain(
    "man-in-the-middle",
  );
  // Changed keys never offer accept-once or remember.
  expect(app.shows("id:host-key-accept")).toBe(false);
  expect(app.shows("id:host-key-remember")).toBe(false);
  expect(app.shows("id:host-key-update")).toBe(true);
  expect(app.shows("id:host-key-reject")).toBe(true);

  // Reject leaves the stored fingerprint untouched.
  await app.press("id:host-key-reject");
  await outcome(app, "rejected");
  let known = JSON.parse(app.texts("id:fixture-known").join(""));
  expect(known[0].fingerprint).toBe(STORED);

  // Explicit update replaces the key and keeps the old one for audit.
  await app.press("id:fixture-changed");
  await app.waitUntil(() => app.shows("id:host-key-card"), { timeout: 5000 });
  await app.press("id:host-key-update");
  await outcome(app, "updated");
  await app.waitUntil(() => !app.shows("id:host-key-overlay"), { timeout: 5000 });
  known = JSON.parse(app.texts("id:fixture-known").join(""));
  expect(known[0]).toEqual({
    address: "203.0.113.10",
    port: 2222,
    fingerprint: NEW,
    previousFingerprint: STORED,
  });
  const audit = JSON.parse(app.texts("id:fixture-audit").join(""));
  expect(audit[0].hostKeyDecision).toBe("reject");
  expect(audit[1]).toEqual({
    kind: "host-key",
    host: "web-prod-01",
    hostPort: 2222,
    hostKeyDecision: "update",
    fingerprint: NEW,
    previousFingerprint: STORED,
  });

  // After the update, the new fingerprint matches without prompting.
  await app.press("id:fixture-changed");
  await outcome(app, "matched");
  expect(app.shows("id:host-key-overlay")).toBe(false);
});

test("malformed fingerprints are refused without opening the overlay", async () => {
  const app = await openFixture();
  await app.press("id:fixture-invalid");
  await outcome(app, "refused");
  expect(app.shows("id:host-key-overlay")).toBe(false);
  expect(JSON.parse(app.texts("id:fixture-audit").join(""))).toEqual([]);
});
