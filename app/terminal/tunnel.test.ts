import { expect, test } from "nsh/test";

import {
  formatDuration,
  formatTraffic,
  forwardIdFor,
  TunnelSession,
} from "./tunnel";
import { parseForwardStats, parseForwardStart } from "./hostConnect";
import { fakeSftpMethods } from "./SftpFake";
import { VaultController } from "../vault/store";

test("formatTraffic and formatDuration round numbers for the tunnel banner", () => {
  expect(formatTraffic(0)).toBe("0 B");
  expect(formatTraffic(1023)).toBe("1023 B");
  expect(formatTraffic(1024)).toBe("1 KB");
  expect(formatTraffic(125829120)).toBe("120 MB");
  expect(formatTraffic(356515840)).toBe("340 MB");
  expect(formatTraffic(1024 * 1024 * 1024 * 2.5)).toBe("2.5 GB");
  expect(formatTraffic(-5)).toBe("0 B");
  expect(formatTraffic(Number.NaN)).toBe("0 B");

  expect(formatDuration(0)).toBe("0s");
  expect(formatDuration(42_000)).toBe("42s");
  expect(formatDuration(14 * 60_000)).toBe("14m");
  expect(formatDuration((2 * 60 + 14) * 60_000)).toBe("2h14m");
  expect(formatDuration(-1)).toBe("0s");
});

test("forwardIdFor maps rule ids onto the forward-id alphabet", () => {
  expect(forwardIdFor("r-local")).toBe("r-local");
  expect(forwardIdFor("rule:1/a b")).toBe("rule_1_a_b");
  expect(forwardIdFor("")).toBe("rule");
  expect(forwardIdFor("x".repeat(80)).length).toBe(64);
});

test("parseForwardStart and parseForwardStats reject malformed responses", () => {
  expect(parseForwardStart('{"id":"a","bind":"localhost:8080","port":8080}')).toEqual({
    id: "a",
    bind: "localhost:8080",
    port: 8080,
  });
  for (const bad of [
    "not json",
    '{"id":"","bind":"x","port":1}',
    '{"id":"a","bind":5,"port":1}',
    '{"id":"a","bind":"x","port":1.5}',
  ]) {
    expect(() => parseForwardStart(bad)).toThrow("forward response is malformed");
  }
  expect(parseForwardStats("[]")).toEqual([]);
  expect(parseForwardStats("not json")).toEqual([]);
  expect(
    parseForwardStats(
      JSON.stringify([
        { id: "a", up: 10, down: 20 },
        { id: "", up: 1, down: 1 },
        { id: "b", up: -5, down: 1 },
        { id: "c", up: "1", down: 1 },
        "junk",
      ]),
    ),
  ).toEqual([
    { id: "a", up: 10, down: 20 },
    { id: "", up: 1, down: 1 },
    { id: "b", up: 0, down: 1 },
  ]);
});

test("TunnelSession starts unpaused rules, tracks stats and stops on dispose", async () => {
  const calls: string[] = [];
  let active = new Set<string>();
  const connector = {
    ...fakeSftpMethods(),
    async connect() {
      return { algorithm: "ssh-ed25519", fingerprint: "SHA256:x" };
    },
    async decideHostKey(accept: boolean) {
      return accept;
    },
    async authenticateKey() {},
    async authenticatePassword() {},
    async authenticateAgent() {},
    transport() {
      throw new Error("tunnel must not request a shell transport");
    },
    async startForward(
      id: string,
      _kind: string,
      bindHost: string,
      bindPort: number,
    ) {
      calls.push(`start:${id}:${bindHost}:${bindPort}`);
      active.add(id);
      return JSON.stringify({ id, bind: `${bindHost}:${bindPort}`, port: bindPort });
    },
    async stopForward(id: string) {
      calls.push(`stop:${id}`);
      if (!active.has(id)) {
        throw new Error("ssh forward task: forward is not active");
      }
      active.delete(id);
    },
    forwardStats() {
      return JSON.stringify(
        Array.from(active).map((id) => ({
          id,
          up: id === "r-a" ? 2048 : 0,
          down: 0,
        })),
      );
    },
    close() {
      calls.push("close");
      active.clear();
    },
  };
  const vault = new VaultController({
    persistence: {
      read: async (name) =>
        name === "vault.json"
          ? JSON.stringify({
              version: 1,
              hosts: [
                {
                  id: "h1",
                  name: "bastion",
                  group: "Test",
                  protocol: "ssh",
                  address: "203.0.113.20",
                  port: 22,
                  username: "deploy",
                  auth: "password",
                  keyId: "",
                  identityId: "",
                  services: ["terminal", "tunnel"],
                  lastConnectedAt: null,
                  createdAt: 1,
                  updatedAt: 1,
                },
              ],
              keys: [],
              identities: [],
              knownHosts: [],
              agentKeys: [],
              tunnelRules: [
                {
                  id: "r-a",
                  hostId: "h1",
                  name: "a",
                  kind: "local",
                  bindHost: "localhost",
                  bindPort: 9001,
                  targetHost: "t",
                  targetPort: 1,
                  paused: false,
                  createdAt: 1,
                  updatedAt: 1,
                },
                {
                  id: "r-b",
                  hostId: "",
                  name: "b",
                  kind: "dynamic",
                  bindHost: "",
                  bindPort: 1080,
                  targetHost: "",
                  targetPort: 0,
                  paused: true,
                  createdAt: 2,
                  updatedAt: 2,
                },
              ],
            })
          : null,
      write: async () => null,
    },
  });
  await vault.start();
  const session = new TunnelSession({
    id: "t1",
    connector,
    host: { id: "h1", name: "bastion", address: "203.0.113.20", port: 22, username: "deploy" },
    effectiveUsername: "deploy",
    vault,
  });
  session.start();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const rows = session.rules();
  expect(rows.length).toBe(2);
  expect(rows[0]!.state).toBe("active");
  expect(rows[1]!.state).toBe("paused");
  expect(rows[1]!.bind).toBe("127.0.0.1:1080");
  expect(calls).toEqual(["start:r-a:localhost:9001"]);
  expect(session.title()).toBe("bastion");
  expect(session.sshCommand("r-a")).toBe(
    "ssh -N -L localhost:9001:t:1 deploy@203.0.113.20",
  );
  session.refreshStats();
  expect(session.rules()[0]!.up).toBe(2048);
  await session.disconnect();
  expect(session.status()).toBe("disconnected");
  expect(calls).toContain("stop:r-a");
  expect(calls).toContain("close");
  session.dispose();
});

function hostJson(extra: Record<string, unknown> = {}) {
  return {
    id: "h1",
    name: "bastion",
    group: "Test",
    protocol: "ssh",
    address: "203.0.113.20",
    port: 22,
    username: "deploy",
    auth: "password",
    keyId: "",
    identityId: "",
    services: ["terminal", "tunnel"],
    lastConnectedAt: null,
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  };
}

function ruleJson(extra: Record<string, unknown> = {}) {
  return {
    id: "r-a",
    hostId: "h1",
    name: "a",
    kind: "local",
    bindHost: "localhost",
    bindPort: 9001,
    targetHost: "t",
    targetPort: 1,
    paused: false,
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  };
}

function makeVault(options: {
  hosts?: unknown[];
  rules?: unknown[];
  failWrites?: () => boolean;
}) {
  let fail = options.failWrites ?? (() => false);
  const vault = new VaultController({
    persistence: {
      read: async (name) =>
        name === "vault.json"
          ? JSON.stringify({
              version: 1,
              hosts: options.hosts ?? [hostJson()],
              keys: [],
              identities: [],
              knownHosts: [],
              agentKeys: [],
              tunnelRules: options.rules ?? [ruleJson()],
            })
          : null,
      write: async () => {
        if (fail()) throw new Error("disk full");
        return null;
      },
    },
  });
  return {
    vault,
    setFail: (value: () => boolean) => {
      fail = value;
    },
  };
}

function controllableConnector() {
  const calls: string[] = [];
  const active = new Set<string>();
  const pending: Array<{
    id: string;
    bindHost: string;
    bindPort: number;
    resolve: (reply: string) => void;
    reject: (cause: Error) => void;
  }> = [];
  let stats = "[]";
  const connector = {
    ...fakeSftpMethods(),
    async connect() {
      return { algorithm: "ssh-ed25519", fingerprint: "SHA256:x" };
    },
    async decideHostKey(accept: boolean) {
      return accept;
    },
    async authenticateKey() {},
    async authenticatePassword() {},
    async authenticateAgent() {},
    transport() {
      throw new Error("tunnel must not request a shell transport");
    },
    startForward(
      id: string,
      _kind: string,
      bindHost: string,
      bindPort: number,
    ) {
      calls.push(`start:${id}:${bindHost}:${bindPort}`);
      return new Promise<string>((resolve, reject) => {
        pending.push({ id, bindHost, bindPort, resolve, reject });
      });
    },
    async stopForward(id: string) {
      calls.push(`stop:${id}`);
      active.delete(id);
    },
    forwardStats() {
      return stats;
    },
    close() {
      calls.push("close");
      active.clear();
    },
  };
  return {
    connector,
    calls,
    active,
    pending,
    setStats: (next: string) => {
      stats = next;
    },
    complete(index: number) {
      const request = pending[index]!;
      active.add(request.id);
      request.resolve(
        JSON.stringify({
          id: request.id,
          bind: `${request.bindHost}:${request.bindPort}`,
          port: request.bindPort,
        }),
      );
    },
  };
}

test("TunnelSession stops a forward that was paused, deleted or disconnected while starting", async () => {
  const { vault } = makeVault({});
  await vault.start();
  const host = {
    id: "h1",
    name: "bastion",
    address: "203.0.113.20",
    port: 22,
    username: "deploy",
  };

  {
    const control = controllableConnector();
    const session = new TunnelSession({
      id: "t1",
      connector: control.connector,
      host,
      effectiveUsername: "deploy",
      vault,
    });
    session.start();
    expect(session.rules()[0]!.state).toBe("starting");
    await session.pauseRule("r-a");
    control.complete(0);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(control.calls).toContain("stop:r-a");
    expect(session.rules()[0]!.state).toBe("paused");
    expect(session.rules()[0]!.rule.paused).toBe(true);
    session.dispose();
  }
  // Restore the paused rule for the next scenario.
  await vault.setTunnelRulePaused("r-a", false);
  {
    const control = controllableConnector();
    const session = new TunnelSession({
      id: "t2",
      connector: control.connector,
      host,
      effectiveUsername: "deploy",
      vault,
    });
    session.start();
    const deleting = session.deleteRule("r-a");
    control.complete(0);
    await deleting;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(control.calls).toContain("stop:r-a");
    expect(session.rules().length).toBe(0);
    session.dispose();
  }
  // Re-add the rule for the disconnect scenario.
  const readded = await vault.saveTunnelRule(null, "h1", {
    name: "a",
    kind: "local",
    bindHost: "localhost",
    bindPort: 9001,
    targetHost: "t",
    targetPort: 1,
  });
  expect(readded.ok).toBe(true);
  const readdedId = readded.ok ? readded.rule.id : "";
  {
    const control = controllableConnector();
    const session = new TunnelSession({
      id: "t3",
      connector: control.connector,
      host,
      effectiveUsername: "deploy",
      vault,
    });
    session.start();
    const disconnecting = session.disconnect();
    control.complete(0);
    await disconnecting;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(control.calls).toContain(`stop:${readdedId}`);
    expect(session.status()).toBe("disconnected");
    expect(session.rules()[0]!.state).toBe("stopped");
    session.dispose();
  }
});

test("TunnelSession keeps the live rule when a vault write fails and logs the failure", async () => {
  const control = controllableConnector();
  const { vault, setFail } = makeVault({ failWrites: () => false });
  await vault.start();
  const session = new TunnelSession({
    id: "t1",
    connector: control.connector,
    host: {
      id: "h1",
      name: "bastion",
      address: "203.0.113.20",
      port: 22,
      username: "deploy",
    },
    effectiveUsername: "deploy",
    vault,
  });
  session.start();
  control.complete(0);
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(session.rules()[0]!.state).toBe("active");

  setFail(() => true);
  await session.pauseRule("r-a");
  expect(session.rules()[0]!.state).toBe("active");
  expect(session.rules()[0]!.rule.paused).toBe(false);
  expect(vault.data().tunnelRules[0]!.paused).toBe(false);
  expect(control.calls.filter((entry) => entry === "stop:r-a").length).toBe(0);
  expect(
    session.events().some((event) => event.text.includes("could not save the change")),
  ).toBe(true);

  // Deletion fails: the rule stays, the error is logged and the live forward
  // is brought back (it was stopped before the write was attempted).
  const deleting = session.deleteRule("r-a");
  for (let i = 0; i < 50 && control.pending.length < 2; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  expect(control.calls.filter((entry) => entry === "stop:r-a").length).toBe(1);
  control.complete(1);
  await deleting;
  expect(session.rules()[0]!.rule.id).toBe("r-a");
  expect(session.rules()[0]!.state).toBe("active");
  expect(control.active.has("r-a")).toBe(true);
  expect(
    session.events().filter((event) => event.text.includes("could not save the change")).length,
  ).toBe(2);

  // Editing a rule fails the same way: the row keeps the previous values.
  const failedSave = await session.saveRule("r-a", "host", {
    name: "renamed",
    kind: "local",
    bindHost: "localhost",
    bindPort: 9002,
    targetHost: "t",
    targetPort: 1,
  });
  expect(failedSave.ok).toBe(false);
  expect(session.rules()[0]!.rule.name).toBe("a");

  setFail(() => false);
  const saving = session.saveRule("r-a", "host", {
    name: "renamed",
    kind: "local",
    bindHost: "localhost",
    bindPort: 9002,
    targetHost: "t",
    targetPort: 1,
  });
  for (let i = 0; i < 100 && control.pending.length < 3; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  control.complete(2);
  const ok = await saving;
  expect(ok.ok).toBe(true);
  expect(session.rules()[0]!.rule.name).toBe("renamed");
  expect(control.calls.filter((entry) => entry === "stop:r-a").length).toBe(2);
  session.dispose();
});

test("TunnelSession sanitizes title and event text and caches forward stats", async () => {
  const control = controllableConnector();
  const { vault } = makeVault({});
  await vault.start();
  const session = new TunnelSession({
    id: "t1",
    connector: control.connector,
    host: {
      id: "h1",
      name: "\u202ehost\u0007 ",
      address: "203.0.113.20",
      port: 22,
      username: "deploy",
    },
    effectiveUsername: "deploy",
    vault,
  });
  expect(session.title()).toBe("host");
  session.start();
  expect(
    session
      .events()
      .some((event) => event.text.includes("Tunnel established via host")),
  ).toBe(true);
  for (const event of session.events()) {
    expect(/[\u202a-\u202e\u0007]/.test(event.text)).toBe(false);
  }
  control.complete(0);
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(
    session.events().some((event) => event.text.includes("Rule a started")),
  ).toBe(true);
  // A connector failure message with invisible controls is sanitized too.
  await session.pauseRule("r-a");
  const resuming = session.resumeRule("r-a");
  for (let i = 0; i < 50 && control.pending.length < 2; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  const second = control.pending[1]!;
  second.reject(new Error("bind \u202efailed\u0007"));
  await resuming;
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(
    session
      .events()
      .some((event) => event.text.includes("Rule a: could not start forwarding: bind failed")),
  ).toBe(true);
  for (const event of session.events()) {
    expect(/[\u202a-\u202e\u0007]/.test(event.text)).toBe(false);
  }

  control.setStats("not json");
  session.refreshStats();
  expect(session.rules()[0]!.up).toBe(0);
  control.setStats(
    JSON.stringify([
      { id: "r-a", up: 10, down: 20 },
      { id: "r-a", up: 99, down: 99 },
    ]),
  );
  session.refreshStats();
  // A repeated id keeps the last entry in the payload.
  expect(session.rules()[0]!.up).toBe(99);
  expect(session.rules()[0]!.down).toBe(99);
  control.setStats(
    JSON.stringify([
      { id: "r-a", up: 11, down: 21 },
      { id: "r-a", up: 500, down: 500 },
    ]),
  );
  session.refreshStats();
  // A changed payload updates the counters again.
  expect(session.rules()[0]!.up).toBe(500);
  session.dispose();
});

test("TunnelSession.validateDraft mirrors the vault rules for host and global scope", async () => {
  const { vault } = makeVault({
    rules: [
      ruleJson({ id: "r-a", hostId: "h1", kind: "local", bindHost: "localhost", bindPort: 9001 }),
      ruleJson({
        id: "r-g",
        hostId: "",
        name: "g",
        kind: "remote",
        bindHost: "bastion",
        bindPort: 5432,
        targetHost: "db",
        targetPort: 5432,
      }),
    ],
  });
  await vault.start();
  const session = new TunnelSession({
    id: "t1",
    connector: controllableConnector().connector,
    host: {
      id: "h1",
      name: "bastion",
      address: "203.0.113.20",
      port: 22,
      username: "deploy",
    },
    effectiveUsername: "deploy",
    vault,
  });
  const local = {
    name: "x",
    kind: "local" as const,
    bindHost: "127.0.0.1",
    bindPort: 9001,
    targetHost: "other",
    targetPort: 2,
  };
  expect(session.validateDraft("host", local)).toBe("tunnelConflict");
  expect(session.validateDraft("global", local)).toBeNull();
  expect(
    session.validateDraft("host", { ...local, bindHost: "", bindPort: 9001 }),
  ).toBe("tunnelConflict");
  expect(
    session.validateDraft("host", { ...local, kind: "dynamic", bindPort: 9001 }),
  ).toBe("tunnelConflict");
  expect(
    session.validateDraft("host", { ...local, bindHost: "0.0.0.0", bindPort: 9002 }),
  ).toBeNull();
  const remote = {
    name: "y",
    kind: "remote" as const,
    bindHost: "bastion",
    bindPort: 5432,
    targetHost: "DB",
    targetPort: 5432,
  };
  expect(session.validateDraft("global", remote)).toBe("tunnelConflict");
  // Local and remote listeners never collide with each other.
  expect(session.validateDraft("global", { ...remote, kind: "local" })).toBeNull();
  expect(session.validateDraft("global", { ...local, bindHost: "", bindPort: 0 })).toBe(
    "bindPort",
  );
  session.dispose();
});
