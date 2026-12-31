import { expect, open, test } from "nsh/test";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };

type App = Awaited<ReturnType<typeof open>>;

interface State {
  setupDone: boolean;
  pending: boolean;
  error: string;
  credential: {
    kind: string;
    host: string;
    username: string;
    error: string;
  } | null;
  panels: number;
  calls: string[];
  audit: Array<{
    kind: string;
    host: string;
    hostPort: number;
    hostKeyDecision?: string;
    fingerprint?: string;
  }>;
  knownHosts: Array<{
    address: string;
    port: number;
    fingerprint: string;
    previousFingerprint: string;
  }>;
  lastConnected: Record<string, number | null>;
  keys: number;
}

function core(calls: string[]): string[] {
  return calls.filter(
    (call) => !call.startsWith("resize:") && !call.startsWith("write:"),
  );
}

function state(app: App): State {
  return JSON.parse(app.texts("id:fixture-state").join("")) as State;
}

async function waitState(
  app: App,
  predicate: (value: State) => boolean,
  timeout = 8000,
) {
  await app.waitUntil(
    () => {
      try {
        return predicate(state(app));
      } catch {
        return false;
      }
    },
    { timeout },
  );
}

async function openHosts() {
  const app = await open("./HostConnectFixture.tsx", DESKTOP);
  await app.waitUntil(() => app.shows("id:rail-hosts"), { timeout: 15000 });
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await app.press("id:fixture-setup");
  await waitState(app, (value) => value.setupDone && value.keys === 1);
  return app;
}

async function connect(app: App, hostId: string) {
  await app.press(`id:host-connect-${hostId}`);
}

async function enterCredential(app: App, value: string) {
  await app.waitUntil(() => app.shows("id:host-credential-input"), {
    timeout: 5000,
  });
  await app.type("id:host-credential-input", value);
  await app.press("id:host-credential-submit");
}

test("password sign-in to a known host opens a remote tab and records the connection", async () => {
  const app = await openHosts();
  expect(state(app).panels).toBe(1);
  expect(Boolean(app.accessibility("id:host-connect-h-pass")?.disabled)).toBe(false);

  await connect(app, "h-pass");
  await app.waitUntil(() => app.shows("id:host-credential-card"), {
    timeout: 5000,
  });
  expect(app.texts("id:host-credential-title").join("")).toBe(
    "Connect with password",
  );
  expect(app.texts("id:host-credential-source").join("")).toBe(
    "deploy@web-prod-01 (203.0.113.10:2222)",
  );
  expect(app.texts("id:host-credential-label").join("")).toBe("Password");
  expect(app.accessibility("id:host-credential-submit")?.disabled).toBe(true);

  await app.type("id:host-credential-input", "s3cret");
  expect(Boolean(app.accessibility("id:host-credential-submit")?.disabled)).toBe(false);
  await app.press("id:host-credential-submit");
  await app.waitUntil(() => !app.shows("id:host-credential-overlay"), {
    timeout: 5000,
  });
  await waitState(
    app,
    (value) =>
      value.calls.some((call) => call.startsWith("startRemote:")) &&
      !value.pending,
  );
  const after = state(app);
  expect(after.error).toBe("");
  expect(after.panels).toBe(2);
  expect(typeof after.lastConnected["h-pass"]).toBe("number");
  expect(core(after.calls)).toEqual([
    "connect:203.0.113.10:2222",
    "decide:true",
    "authPassword:deploy:ok",
    "transport",
    "createTransport",
    "startRemote:80x24",
  ]);
  expect(app.shows("id:hosts-library")).toBe(false);
  // The password is not echoed into the terminal or stored anywhere visible.
  expect(app.texts().join("\n")).not.toContain("s3cret");
});

test("Esc, Cancel and Android back cancel the credential prompt without connecting", async () => {
  const app = await openHosts();

  await connect(app, "h-pass");
  await app.waitUntil(() => app.shows("id:host-credential-card"), {
    timeout: 5000,
  });
  await app.keyboard.press("escape");
  await waitState(app, (value) => value.credential === null && !value.pending);
  expect(app.shows("id:host-credential-overlay")).toBe(false);
  expect(state(app).calls).toEqual([]);
  expect(state(app).panels).toBe(1);

  await connect(app, "h-pass");
  await app.waitUntil(() => app.shows("id:host-credential-cancel"), {
    timeout: 5000,
  });
  await app.press("id:host-credential-cancel");
  await waitState(app, (value) => value.credential === null && !value.pending);
  expect(app.shows("id:host-credential-overlay")).toBe(false);
  expect(state(app).calls).toEqual([]);

  await connect(app, "h-pass");
  await app.waitUntil(() => app.shows("id:host-credential-card"), {
    timeout: 5000,
  });
  await app.press("id:fixture-back");
  await waitState(app, (value) => value.credential === null && !value.pending);
  expect(app.shows("id:host-credential-overlay")).toBe(false);
  expect(state(app).calls).toEqual([]);
});

test("new host asks to remember the fingerprint before authenticating", async () => {
  const app = await openHosts();
  await connect(app, "h-new");
  await enterCredential(app, "s3cret");
  await app.waitUntil(() => app.shows("id:host-key-overlay"), { timeout: 5000 });
  expect(app.texts("id:host-key-title").join("")).toBe("New host key");
  expect(app.texts("id:host-key-fingerprint").join("")).toBe(
    `SHA256:${"B".repeat(43)}`,
  );
  // The handshake stays paused until the user decides.
  await waitState(app, (value) => value.calls.length === 1);
  expect(state(app).calls).toEqual(["connect:198.51.100.20:22"]);
  expect(state(app).lastConnected["h-new"]).toBeNull();

  await app.press("id:host-key-remember");
  await waitState(
    app,
    (value) =>
      value.calls.some((call) => call.startsWith("startRemote:")) &&
      !value.pending,
  );
  const after = state(app);
  expect(core(after.calls)).toEqual([
    "connect:198.51.100.20:22",
    "decide:true",
    "authPassword:deploy:ok",
    "transport",
    "createTransport",
    "startRemote:80x24",
  ]);
  expect(after.panels).toBe(2);
  expect(after.knownHosts.some((entry) => entry.address === "198.51.100.20"))
    .toBe(true);
  expect(after.audit[0]?.kind).toBe("host-key");
  expect(after.audit[0]?.host).toBe("fresh-host");
  expect(after.audit[0]?.hostPort).toBe(22);
  expect(after.audit[0]?.hostKeyDecision).toBe("remember");
});

test("changed host key is rejected: connection closes without authenticating", async () => {
  const app = await openHosts();
  await connect(app, "h-changed");
  await enterCredential(app, "s3cret");
  await app.waitUntil(() => app.shows("id:host-key-overlay"), { timeout: 5000 });
  expect(app.texts("id:host-key-title").join("")).toBe("Host key changed");
  expect(app.shows("id:host-key-accept")).toBe(false);
  expect(app.shows("id:host-key-remember")).toBe(false);
  expect(app.shows("id:host-key-update")).toBe(true);

  await app.press("id:host-key-reject");
  await waitState(app, (value) => value.error.length > 0 && !value.pending);
  const after = state(app);
  expect(after.error).toBe("Host key rejected; the connection was closed.");
  expect(after.calls).toEqual(["connect:203.0.113.99:22", "close"]);
  expect(after.panels).toBe(1);
  expect(after.audit[0].hostKeyDecision).toBe("reject");
  expect(after.knownHosts.find((entry) => entry.address === "203.0.113.99")?.fingerprint)
    .toBe(`SHA256:${"A".repeat(43)}`);
  expect(app.shows("id:hosts-connect-error")).toBe(true);
  expect(app.texts("id:hosts-connect-error").join("")).toContain(
    "Host key rejected; the connection was closed.",
  );

  await app.press("id:hosts-connect-error-dismiss");
  await waitState(app, (value) => value.error === "");
  expect(app.shows("id:hosts-connect-error")).toBe(false);
});

test("protected key asks for the passphrase, retries on wrong input and signs in", async () => {
  const app = await openHosts();
  await connect(app, "h-key");
  await app.waitUntil(() => app.shows("id:host-credential-card"), {
    timeout: 5000,
  });
  expect(app.texts("id:host-credential-title").join("")).toBe(
    "Unlock private key",
  );
  expect(app.texts("id:host-credential-label").join("")).toBe("Passphrase");
  expect(app.texts("id:host-credential-source").join("")).toBe(
    "deploy@key-host (192.0.2.30:22)",
  );

  await enterCredential(app, "wrong");
  await app.waitUntil(() => app.texts("id:host-credential-error").join("") === "Wrong passphrase.", {
    timeout: 5000,
  });
  expect(state(app).calls).toEqual([]);
  expect(state(app).credential?.error).toBe("Wrong passphrase.");

  await app.type("id:host-credential-input", "open sesame");
  await app.press("id:host-credential-submit");
  await waitState(
    app,
    (value) =>
      value.calls.some((call) => call.startsWith("startRemote:")) &&
      !value.pending,
    8000,
  );
  const after = state(app);
  expect(after.error).toBe("");
  expect(after.panels).toBe(2);
  expect(core(after.calls)).toEqual([
    "connect:192.0.2.30:22",
    "decide:true",
    "authKey:deploy:set",
    "transport",
    "createTransport",
    "startRemote:80x24",
  ]);
  expect(typeof after.lastConnected["h-key"]).toBe("number");
  expect(app.texts().join("\n")).not.toContain("open sesame");
});

test("three wrong passphrases close the prompt with an error", async () => {
  const app = await openHosts();
  await connect(app, "h-key");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await enterCredential(app, "nope");
    if (attempt < 2) {
      await app.waitUntil(
        () => app.texts("id:host-credential-error").join("") === "Wrong passphrase.",
        { timeout: 5000 },
      );
    }
  }
  await waitState(app, (value) => value.credential === null && !value.pending);
  expect(app.shows("id:host-credential-overlay")).toBe(false);
  expect(state(app).error).toBe("Wrong passphrase.");
  expect(state(app).calls).toEqual([]);
});

test("agent authentication signs in with the ssh-agent without prompting", async () => {
  const app = await openHosts();
  await connect(app, "h-agent");
  await waitState(
    app,
    (value) =>
      value.calls.some((call) => call.startsWith("startRemote:")) &&
      !value.pending,
  );
  expect(app.shows("id:host-credential-overlay")).toBe(false);
  const after = state(app);
  expect(after.error).toBe("");
  expect(after.panels).toBe(2);
  expect(typeof after.lastConnected["h-agent"]).toBe("number");
  expect(core(after.calls)).toEqual([
    "connect:192.0.2.40:22",
    "decide:true",
    "authAgent:deploy",
    "transport",
    "createTransport",
    "startRemote:80x24",
  ]);
});

test("agent rejection surfaces a localized error and closes the connection", async () => {
  const app = await openHosts();
  await connect(app, "h-agent-fail");
  await waitState(app, (value) => value.error.length > 0 && !value.pending);
  const after = state(app);
  expect(after.error).toBe("The SSH agent has no key accepted by this server.");
  expect(core(after.calls)).toEqual([
    "connect:192.0.2.43:22",
    "decide:true",
    "authAgent:deploy",
    "close",
  ]);
  expect(after.panels).toBe(1);
  expect(after.lastConnected["h-agent-fail"]).toBeNull();
  expect(app.shows("id:hosts-connect-error")).toBe(true);
});

test("agent failures map to localized messages and close the connection", async () => {
  const app = await openHosts();

  await connect(app, "h-agent-none");
  await waitState(app, (value) => value.error.length > 0 && !value.pending);
  expect(state(app).error).toBe(
    "No SSH agent is reachable. Start the SSH agent (OpenSSH Agent or Pageant on Windows) and load a key, then try again.",
  );
  expect(core(state(app).calls)).toEqual([
    "connect:192.0.2.44:22",
    "decide:true",
    "authAgent:deploy",
    "close",
  ]);
  expect(state(app).panels).toBe(1);

  await connect(app, "h-agent-empty");
  await waitState(
    app,
    (value) =>
      value.error.includes("no keys loaded") &&
      value.calls.filter((call) => call === "close").length === 2,
  );
  expect(state(app).error).toBe(
    "The SSH agent has no keys loaded. Add one with ssh-add and try again.",
  );

  await connect(app, "h-agent-error");
  await waitState(
    app,
    (value) =>
      value.error.includes("Agent sign-in failed") &&
      value.calls.filter((call) => call === "close").length === 3,
  );
  expect(state(app).error).toBe(
    "Agent sign-in failed. Make sure the SSH agent is running and unlocked, then try again.",
  );
  expect(state(app).panels).toBe(1);
});

test("honest errors: missing username, RDP and rejected password", async () => {
  const app = await openHosts();

  await connect(app, "h-nouser");
  await waitState(app, (value) => value.error.includes("Set a username"));
  expect(state(app).calls).toEqual([]);

  await connect(app, "h-rdp");
  await waitState(app, (value) => value.error.includes("Only SSH hosts"));
  expect(state(app).calls).toEqual([]);

  await connect(app, "h-fail");
  await enterCredential(app, "s3cret");
  await waitState(app, (value) => value.error.length > 0 && !value.pending);
  const after = state(app);
  expect(after.error).toBe("Connection failed: ssh auth: password rejected");
  expect(after.calls).toEqual([
    "connect:203.0.113.12:22",
    "decide:true",
    "authPassword:deploy:ok",
    "close",
  ]);
  expect(after.panels).toBe(1);
  expect(after.lastConnected["h-fail"]).toBeNull();
});

test("host edit object menu connects the saved host", async () => {
  const app = await openHosts();
  await app.press("id:host-open-h-pass");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.press("id:host-edit-menu");
  await app.waitUntil(() => app.shows("id:host-edit-connect"), {
    timeout: 5000,
  });
  await app.press("id:host-edit-connect");
  await app.waitUntil(() => app.shows("id:host-credential-card"), {
    timeout: 5000,
  });
  expect(app.shows("id:host-edit-view")).toBe(false);
  await enterCredential(app, "s3cret");
  await waitState(
    app,
    (value) =>
      value.calls.some((call) => call.startsWith("startRemote:")) &&
      !value.pending,
  );
  expect(state(app).panels).toBe(2);
  expect(state(app).lastConnected["h-pass"]).not.toBeNull();
});
