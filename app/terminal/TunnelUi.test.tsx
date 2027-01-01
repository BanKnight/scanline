import { expect, test } from "nsh/test";
import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const ANDROID = {
  platform: "android" as const,
  locale: "en-US",
  localeSettings: { languages: ["en-US"] },
};

type App = Awaited<ReturnType<typeof open>>;

interface TunnelRuleState {
  id: string;
  state: string;
  bind: string;
  actualPort: number;
  error: string;
  paused: boolean;
  up: number;
  down: number;
}

interface State {
  ready: boolean;
  hosts: number;
  pending: boolean;
  error: string;
  credential: { kind: string; host: string; username: string } | null;
  panels: Array<{ id: string; type: string }>;
  focused: string;
  calls: string[];
  lastConnected: Record<string, number | null>;
  rules: Array<{
    id: string;
    hostId: string;
    name: string;
    kind: string;
    bindHost: string;
    bindPort: number;
    targetHost: string;
    targetPort: number;
    paused: boolean;
  }>;
  tunnel: {
    id: string;
    title: string;
    status: string;
    formOpen: boolean;
    rules: TunnelRuleState[];
    events: string[];
  } | null;
}

function core(calls: string[]): string[] {
  return calls.filter(
    (call) =>
      !call.startsWith("resize:") &&
      !call.startsWith("write:") &&
      call !== "transport" &&
      call !== "createTransport",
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

async function openHosts(options: Record<string, unknown> = DESKTOP) {
  const app = await open("./TunnelFixture.tsx", options);
  await app.waitUntil(() => app.shows("id:rail-hosts"), { timeout: 15000 });
  await app.press("id:rail-hosts");
  await app.waitUntil(() => app.shows("id:hosts-library"), { timeout: 5000 });
  await waitState(app, (value) => value.ready && value.hosts === 3);
  return app;
}

async function enterCredential(app: App, value: string) {
  await app.waitUntil(() => app.shows("id:host-credential-input"), {
    timeout: 5000,
  });
  await app.type("id:host-credential-input", value);
  await app.press("id:host-credential-submit");
}

async function openTunnel(app: App, hostId: string) {
  await app.press(`id:host-connect-menu-${hostId}`);
  await app.waitUntil(() => app.shows(`id:host-connect-tunnel-${hostId}`), {
    timeout: 5000,
  });
  await app.press(`id:host-connect-tunnel-${hostId}`);
  await enterCredential(app, "s3cret");
  await waitState(
    app,
    (value) =>
      value.panels.some((panel) => panel.type === "tunnel") &&
      !value.pending &&
      value.tunnel !== null &&
      value.tunnel.rules.every(
        (row) => row.state !== "stopped" && row.state !== "starting",
      ),
  );
}

test("connect as tunnel opens a tunnel tab, starts rules and updates the status bar", async () => {
  const app = await openHosts();

  // A host without the tunnel service keeps the entry disabled and explains why.
  await app.press("id:host-connect-menu-h-plain");
  await app.waitUntil(() => app.shows("id:host-connect-tunnel-h-plain"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:host-connect-tunnel-h-plain")?.disabled).toBe(
    true,
  );
  expect(app.texts().join("\n")).toContain(
    "Enable the Tunnel session type for this host first.",
  );
  expect(app.texts().join("\n")).toContain(
    "Enable the SFTP session type for this host first.",
  );
  expect(app.accessibility("id:host-connect-sftp-h-plain")?.disabled).toBe(true);
  expect(app.accessibility("id:host-connect-rdp-h-plain")?.disabled).toBe(true);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:host-connect-tunnel-h-plain"), {
    timeout: 5000,
  });

  await openTunnel(app, "h-tunnel");
  await app.waitUntil(() => app.shows("id:tunnel-banner"), { timeout: 5000 });
  const after = state(app);
  expect(after.error).toBe("");
  expect(after.panels.map((panel) => panel.type)).toEqual([
    "terminal",
    "tunnel",
  ]);
  expect(typeof after.lastConnected["h-tunnel"]).toBe("number");
  // Tunnel startup never opens a shell transport.
  expect(after.calls.some((call) => call === "transport")).toBe(false);
  expect(after.calls.some((call) => call.startsWith("startRemote:"))).toBe(
    false,
  );
  expect(core(after.calls)).toEqual([
    "connect:203.0.113.20:2222",
    "decide:true",
    "authPassword:deploy:ok",
    "startForward:r-local:local:localhost:8080:web:80",
    "startForward:r-socks:dynamic:localhost:1080::0",
    "startForward:r-global:remote:bastion:5432:db:5432",
  ]);

  expect(app.texts("id:tunnel-status-chip").join("")).toBe(
    "Tunnel established",
  );
  expect(app.texts("id:tunnel-via").join("")).toBe("via bastion");
  expect(app.texts("id:tunnel-elapsed").join("")).toContain("up ");
  expect(app.texts("id:tunnel-table-head").join("")).toBe(
    "NameTypeListen → TargetStatusActions",
  );
  expect(app.texts("id:tunnel-rule-name-r-local").join("")).toBe("web-local");
  expect(app.texts("id:tunnel-rule-kind-r-local").join("")).toBe("Local L");
  expect(app.texts("id:tunnel-rule-path-r-local").join("")).toBe(
    "localhost:8080 → web:80",
  );
  expect(app.texts("id:tunnel-rule-state-r-local").join("")).toBe("Active");
  expect(app.texts("id:tunnel-rule-kind-r-paused").join("")).toBe("Local L");
  expect(app.texts("id:tunnel-rule-state-r-paused").join("")).toBe("Paused");
  expect(app.texts("id:tunnel-rule-path-r-socks").join("")).toBe(
    "localhost:1080 → Dynamic",
  );
  expect(app.texts("id:tunnel-rule-kind-r-socks").join("")).toBe(
    "Dynamic SOCKS5",
  );
  expect(app.texts("id:tunnel-rule-path-r-global").join("")).toBe(
    "bastion:5432 → db:5432",
  );
  expect(app.texts("id:tunnel-rule-kind-r-global").join("")).toBe("Remote R");
  expect(app.texts("id:tunnel-rule-state-r-global").join("")).toBe("Active");
  expect(app.texts("id:tunnel-events").join("")).toContain(
    "Rule web-local started · listening localhost:8080",
  );
  expect(app.texts("id:tunnel-events").join("")).not.toContain("s3cret");

  // Stats arrive on the once-a-second tick and roll up in the banner.
  await app.waitUntil(
    () => app.texts("id:tunnel-traffic").join("") === "↑ 120 MB · ↓ 340 MB",
    { timeout: 5000 },
  );
  expect(app.texts("id:status-tunnel-title").join("")).toBe("bastion");
  expect(app.texts("id:status-tunnel").join("")).toContain("Tunnel");
  expect(app.texts("id:status-tunnel-summary").join("")).toBe(
    "4 rules · 1 paused",
  );
  expect(app.texts("id:status-tunnel-socks").join("")).toBe("SOCKS5:1080");

  // Pausing flips the status-bar summary without dropping the session.
  await app.press("id:tunnel-pause-r-local");
  await waitState(
    app,
    (value) =>
      value.tunnel!.rules.find((row) => row.id === "r-local")?.state ===
      "paused",
  );
  await app.waitUntil(
    () =>
      app.texts("id:tunnel-rule-state-r-local").join("") === "Paused" &&
      app.texts("id:tunnel-rule-state-r-paused").join("") === "Paused",
    { timeout: 5000 },
  );
  expect(app.texts("id:status-tunnel-summary").join("")).toBe(
    "4 rules · 2 paused",
  );
  const pausedVault = state(app).rules.find((rule) => rule.id === "r-local");
  expect(pausedVault?.paused).toBe(true);

  // Resuming starts the forward again and clears the persisted pause.
  await app.press("id:tunnel-resume-r-local");
  await waitState(
    app,
    (value) =>
      value.tunnel!.rules.find((row) => row.id === "r-local")?.state ===
      "active",
  );
  await app.waitUntil(
    () =>
      app.texts("id:tunnel-rule-state-r-local").join("") === "Active" &&
      app.texts("id:status-tunnel-summary").join("") === "4 rules · 1 paused",
    { timeout: 5000 },
  );
  expect(state(app).rules.find((rule) => rule.id === "r-local")?.paused).toBe(
    false,
  );
  const resumed = state(app);
  expect(resumed.calls.at(-1)).toBe(
    "startForward:r-local:local:localhost:8080:web:80",
  );
});

test("new tunnel rule form validates, conflicts and adds host or global rules", async () => {
  const app = await openHosts();
  await openTunnel(app, "h-tunnel");
  await app.waitUntil(() => app.shows("id:tunnel-new-rule"), { timeout: 5000 });
  const baseRules = state(app).rules.length;

  // Esc closes the form without saving.
  await app.press("id:tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-rule-form"), { timeout: 5000 });
  expect(app.texts("id:tunnel-form-title").join("")).toBe("New tunnel rule");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), {
    timeout: 5000,
  });

  // Empty name and missing listen port report field errors.
  await app.press("id:tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
  await app.press("id:tunnel-form-save");
  await app.waitUntil(
    () => app.texts("id:tunnel-form-error").join("") === "Enter a rule name.",
    { timeout: 5000 },
  );
  await app.type("id:tunnel-form-name", "api-local");
  await app.press("id:tunnel-form-save");
  await app.waitUntil(
    () =>
      app.texts("id:tunnel-form-error").join("") ===
      "Listen port must be 1–65535 (0 lets the server pick for remote).",
    { timeout: 5000 },
  );

  // An identical host-scope rule is rejected as a conflict.
  await app.type("id:tunnel-form-bind-host", "localhost");
  await app.type("id:tunnel-form-bind-port", "8080");
  await app.type("id:tunnel-form-target-host", "web");
  await app.type("id:tunnel-form-target-port", "80");
  await app.press("id:tunnel-form-save");
  await app.waitUntil(
    () =>
      app.texts("id:tunnel-form-error").join("") ===
      "Another rule in this scope already uses that listen address.",
    { timeout: 5000 },
  );
  expect(state(app).rules.length).toBe(baseRules);

  // A fresh listen port saves on this host and starts right away.
  await app.clear("id:tunnel-form-bind-port");
  await app.type("id:tunnel-form-bind-port", "8081");
  await app.clear("id:tunnel-form-target-host");
  await app.type("id:tunnel-form-target-host", "api");
  await app.clear("id:tunnel-form-target-port");
  await app.type("id:tunnel-form-target-port", "8081");
  await app.press("id:tunnel-form-save");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), {
    timeout: 5000,
  });
  await waitState(
    app,
    (value) =>
      value.rules.length === baseRules + 1 &&
      value.tunnel!.rules.some(
        (row) =>
          row.state === "active" &&
          row.id !== "r-local" &&
          row.id !== "r-socks" &&
          row.id !== "r-global",
      ),
  );
  const added = state(app).rules.find((rule) => rule.name === "api-local");
  expect(added?.hostId).toBe("h-tunnel");
  expect(added?.kind).toBe("local");
  expect(added?.bindPort).toBe(8081);
  expect(added?.targetHost).toBe("api");
  expect(added?.targetPort).toBe(8081);
  expect(added?.paused).toBe(false);
  const apiId = added!.id;
  await app.waitUntil(
    () =>
      app.texts(`id:tunnel-rule-path-${apiId}`).join("") ===
      "localhost:8081 → api:8081",
    { timeout: 5000 },
  );
  expect(state(app).calls).toContain(
    `startForward:${apiId}:local:localhost:8081:api:8081`,
  );

  // The same rule saved to the global library is allowed: another scope.
  await app.press("id:tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
  await app.type("id:tunnel-form-name", "api-global");
  await app.type("id:tunnel-form-bind-host", "localhost");
  await app.type("id:tunnel-form-bind-port", "8080");
  await app.type("id:tunnel-form-target-host", "api");
  await app.type("id:tunnel-form-target-port", "8081");
  await app.press("id:tunnel-scope-global");
  await app.waitUntil(
    () => app.accessibility("id:tunnel-scope-global")?.checked === "true",
    { timeout: 5000 },
  );
  await app.press("id:tunnel-form-save");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), {
    timeout: 5000,
  });
  await waitState(app, (value) => value.rules.length === baseRules + 2);
  const globalRule = state(app).rules.find((rule) => rule.name === "api-global");
  expect(globalRule?.hostId).toBe("");

  // Remote forwarding accepts an empty listen port (server-assigned).
  await app.press("id:tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
  await app.type("id:tunnel-form-name", "remote-auto");
  await app.press("id:tunnel-kind-remote");
  await app.waitUntil(
    () => app.accessibility("id:tunnel-kind-remote")?.checked === "true",
    { timeout: 5000 },
  );
  await app.type("id:tunnel-form-bind-host", "bastion");
  await app.type("id:tunnel-form-target-host", "intranet");
  await app.type("id:tunnel-form-target-port", "8080");
  await app.press("id:tunnel-form-save");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), {
    timeout: 5000,
  });
  await waitState(app, (value) => value.rules.length === baseRules + 3);
  const remoteRule = state(app).rules.find((rule) => rule.name === "remote-auto");
  expect(remoteRule?.kind).toBe("remote");
  expect(remoteRule?.bindPort).toBe(0);
  expect(remoteRule?.targetHost).toBe("intranet");
  expect(remoteRule?.targetPort).toBe(8080);

  // Dynamic SOCKS hides the target fields and saves empty target values.
  await app.press("id:tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
  expect(app.shows("id:tunnel-form-target-host")).toBe(true);
  expect(app.shows("id:tunnel-form-target-port")).toBe(true);
  await app.type("id:tunnel-form-name", "socks-2");
  await app.press("id:tunnel-kind-dynamic");
  await app.waitUntil(
    () => app.accessibility("id:tunnel-kind-dynamic")?.checked === "true",
    { timeout: 5000 },
  );
  await app.waitUntil(() => !app.shows("id:tunnel-form-target-host"), {
    timeout: 5000,
  });
  expect(app.shows("id:tunnel-form-target-port")).toBe(false);
  await app.type("id:tunnel-form-bind-port", "1081");
  await app.press("id:tunnel-form-save");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), {
    timeout: 5000,
  });
  await waitState(app, (value) => value.rules.length === baseRules + 4);
  const dynamicRule = state(app).rules.find((rule) => rule.name === "socks-2");
  expect(dynamicRule?.kind).toBe("dynamic");
  expect(dynamicRule?.bindHost).toBe("");
  expect(dynamicRule?.bindPort).toBe(1081);
  expect(dynamicRule?.targetHost).toBe("");
  expect(dynamicRule?.targetPort).toBe(0);

  // Dynamic rules explain the unauthenticated SOCKS5 exposure in the form.
  await app.press("id:tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
  await app.press("id:tunnel-kind-dynamic");
  await app.waitUntil(() => app.shows("id:tunnel-form-socks-note"), {
    timeout: 5000,
  });
  expect(app.texts("id:tunnel-form-socks-note").join("")).toContain(
    "SOCKS5 accepts local clients without authentication",
  );
  await app.press("id:tunnel-form-cancel");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), {
    timeout: 5000,
  });

  // A wildcard listen address warns and needs a second confirming press.
  await app.press("id:tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
  await app.type("id:tunnel-form-name", "wildcard-web");
  await app.type("id:tunnel-form-bind-host", "0.0.0.0");
  await app.type("id:tunnel-form-bind-port", "7070");
  await app.type("id:tunnel-form-target-host", "web");
  await app.type("id:tunnel-form-target-port", "80");
  await app.waitUntil(() => app.shows("id:tunnel-form-wildcard-note"), {
    timeout: 5000,
  });
  await app.press("id:tunnel-form-save");
  await app.waitUntil(() => app.shows("id:tunnel-form-wildcard-confirm"), {
    timeout: 5000,
  });
  expect(state(app).rules.length).toBe(baseRules + 4);
  expect(app.shows("id:tunnel-rule-form")).toBe(true);
  await app.press("id:tunnel-form-save");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), {
    timeout: 5000,
  });
  await waitState(app, (value) => value.rules.length === baseRules + 5);
  const wildcardRule = state(app).rules.find(
    (rule) => rule.name === "wildcard-web",
  );
  expect(wildcardRule?.bindHost).toBe("0.0.0.0");
  expect(wildcardRule?.bindPort).toBe(7070);
});

test("rule actions copy the ssh command, delete a rule and report start failures", async () => {
  const app = await openHosts();
  await openTunnel(app, "h-tunnel");
  await app.waitUntil(() => app.shows("id:tunnel-rule-menu-r-local"), {
    timeout: 5000,
  });

  // Copy ssh command reaches the clipboard.
  await app.press("id:tunnel-rule-menu-r-local");
  await app.waitUntil(() => app.shows("id:tunnel-copy-ssh-r-local"), {
    timeout: 5000,
  });
  await app.press("id:tunnel-copy-ssh-r-local");
  await app.waitUntil(
    () =>
      app.clipboard() ===
      "ssh -N -L localhost:8080:web:80 deploy@203.0.113.20 -p 2222",
    { timeout: 5000 },
  );
  await app.waitUntil(() => !app.shows("id:tunnel-copy-ssh-r-local"), {
    timeout: 5000,
  });

  // Deleting stops the live forward and removes the persisted rule.
  await app.press("id:tunnel-rule-menu-r-local");
  await app.waitUntil(() => app.shows("id:tunnel-delete-rule-r-local"), {
    timeout: 5000,
  });
  await app.press("id:tunnel-delete-rule-r-local");
  await app.waitUntil(() => app.shows("id:tunnel-delete-confirm-r-local"), {
    timeout: 5000,
  });
  expect(app.texts("id:tunnel-delete-confirm-text-r-local").join("")).toBe(
    'Delete rule "web-local"?',
  );
  // Cancel keeps the rule; confirming deletes it.
  await app.press("id:tunnel-delete-cancel-r-local");
  await app.waitUntil(() => !app.shows("id:tunnel-delete-confirm-r-local"), {
    timeout: 5000,
  });
  expect(state(app).rules.some((rule) => rule.id === "r-local")).toBe(true);
  await app.press("id:tunnel-rule-menu-r-local");
  await app.waitUntil(() => app.shows("id:tunnel-delete-rule-r-local"), {
    timeout: 5000,
  });
  await app.press("id:tunnel-delete-rule-r-local");
  await app.waitUntil(() => app.shows("id:tunnel-delete-confirm-r-local"), {
    timeout: 5000,
  });
  await app.press("id:tunnel-delete-confirm-r-local");
  await waitState(
    app,
    (value) =>
      !value.rules.some((rule) => rule.id === "r-local") &&
      !value.tunnel!.rules.some((row) => row.id === "r-local"),
  );
  expect(app.shows("id:tunnel-rule-row-r-local")).toBe(false);
  expect(state(app).calls).toContain("stopForward:r-local");
  expect(app.texts("id:tunnel-events").join("")).toContain(
    "Rule web-local deleted",
  );

  // A failing forward surfaces an error row with a sanitized message.
  await app.press("id:tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
  await app.type("id:tunnel-form-name", "fail-local");
  await app.type("id:tunnel-form-bind-host", "localhost");
  await app.type("id:tunnel-form-bind-port", "9099");
  await app.type("id:tunnel-form-target-host", "broken");
  await app.type("id:tunnel-form-target-port", "9090");
  await app.press("id:tunnel-form-save");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), {
    timeout: 5000,
  });
  await waitState(
    app,
    (value) =>
      value.tunnel!.rules.some(
        (row) => row.error.length > 0 && row.state === "error",
      ),
  );
  const broken = state(app).rules.find((rule) => rule.name === "fail-local");
  expect(broken).toBeDefined();
  const errorText = app.texts(`id:tunnel-rule-error-${broken!.id}`).join("");
  expect(errorText).toContain("address already in use");
  expect(app.texts(`id:tunnel-rule-state-${broken!.id}`).join("")).toBe(
    "Failed",
  );
  expect(app.texts("id:tunnel-events").join("")).toContain(
    "Rule fail-local: could not start forwarding",
  );
});

test("disconnecting stops forwards, keeps rules and closing releases the tab", async () => {
  const app = await openHosts();
  await openTunnel(app, "h-tunnel");
  await app.waitUntil(() => app.shows("id:tunnel-disconnect"), {
    timeout: 5000,
  });

  await app.press("id:tunnel-disconnect");
  await waitState(app, (value) => value.tunnel?.status === "disconnected");
  await app.waitUntil(
    () =>
      app.texts("id:tunnel-status-chip").join("") === "Tunnel disconnected" &&
      app.shows("id:tunnel-disconnected-note"),
    { timeout: 5000 },
  );
  const stopped = state(app);
  const stops = stopped.calls.filter((call) => call.startsWith("stopForward:"));
  expect(stops.sort()).toEqual([
    "stopForward:r-global",
    "stopForward:r-local",
    "stopForward:r-socks",
  ]);
  expect(stopped.calls.at(-1)).toBe("close");
  expect(stopped.tunnel!.rules.find((row) => row.id === "r-local")?.state).toBe(
    "stopped",
  );
  expect(stopped.rules.length).toBe(4);
  expect(app.accessibility("id:tunnel-disconnect")?.disabled).toBe(true);
  expect(app.accessibility("id:tunnel-new-rule")?.disabled).toBe(true);
  expect(app.texts("id:tunnel-rule-state-r-local").join("")).toBe("Stopped");
  expect(app.texts("id:tunnel-events").join("")).toContain("Tunnel disconnected");

  // Closing the tab drops the tunnel panel; closing the tab is a plain tab close.
  await app.press("id:tunnel-close");
  await waitState(
    app,
    (value) => !value.panels.some((panel) => panel.type === "tunnel"),
  );
  expect(app.shows("id:tunnel-banner")).toBe(false);
  expect(app.shows("id:tunnel-panel-terminal-2")).toBe(false);
});

test("switching tabs keeps the tunnel session and its rules alive", async () => {
  const app = await openHosts();
  await openTunnel(app, "h-tunnel");
  await app.waitUntil(() => app.shows("id:tunnel-rule-row-r-local"), {
    timeout: 5000,
  });
  const tunnelPanel = state(app).panels.find((panel) => panel.type === "tunnel")!
    .id;
  const closeCount = state(app).calls.filter((call) => call === "close").length;

  // A new terminal tab becomes focused; switching back reveals the tunnel intact.
  await app.press(`id:new-tab-${tunnelPanel}`);
  await app.waitUntil(
    () => state(app).panels.filter((panel) => panel.type === "terminal").length === 2,
    { timeout: 5000 },
  );
  await app.waitUntil(() => app.shows("id:tunnel-banner") === false, {
    timeout: 5000,
  });
  expect(state(app).calls.filter((call) => call === "close").length).toBe(
    closeCount,
  );

  await app.keyboard.press("alt+2");
  await app.waitUntil(() => app.shows("id:tunnel-banner"), { timeout: 5000 });
  expect(state(app).tunnel?.status).toBe("connected");
  expect(state(app).tunnel?.rules.find((row) => row.id === "r-local")?.state).toBe(
    "active",
  );
  expect(app.texts("id:tunnel-events").join("")).toContain(
    "Rule web-local started",
  );
  expect(app.texts("id:status-tunnel-title").join("")).toBe("bastion");

  // Switching to a terminal tab hides the tunnel status strip.
  await app.keyboard.press("alt+1");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
  expect(app.shows("id:status-tunnel")).toBe(false);
  expect(state(app).calls.filter((call) => call === "close").length).toBe(
    closeCount,
  );
});

test("session type menu follows host services and opens honest placeholders", async () => {
  const app = await openHosts();
  await app.press("id:rail-terminal");
  await app.waitUntil(() => app.shows("id:session-type-menu-terminal"), {
    timeout: 5000,
  });
  await app.press("id:session-type-menu-terminal");
  await app.waitUntil(() => app.shows("id:session-type-terminal"), {
    timeout: 5000,
  });
  expect(app.shows("id:session-type-sftp")).toBe(true);
  expect(app.shows("id:session-type-tunnel")).toBe(true);
  expect(app.shows("id:session-type-rdp")).toBe(true);
  expect(app.accessibility("id:session-type-tunnel")?.disabled).toBe(true);
  expect(app.shows("id:session-type-agent-pane")).toBe(true);
  expect(app.texts().join("\n")).toContain(
    "Open tunnels from the host library (host menu → Open tunnel).",
  );

  // SFTP opens a real file-transfer tab that guides the user to the host library
  // until a session is connected.
  await app.press("id:session-type-sftp");
  await app.waitUntil(() => app.shows("id:sftp-connect-guide"), {
    timeout: 5000,
  });
  expect(app.texts("id:sftp-connect-title").join("")).toBe(
    "No SFTP session connected",
  );
  expect(app.texts("id:sftp-connect-guide").join("")).toContain(
    "choose Connect options → Open SFTP",
  );
  await app.waitUntil(
    () => state(app).panels.some((panel) => panel.type === "sftp"),
    { timeout: 5000 },
  );

  // The type menu on an SFTP tab disables the agent pane entry.
  const sftpPanel = state(app).panels.find((panel) => panel.type === "sftp")!.id;
  await app.press(`id:session-type-menu-${sftpPanel}`);
  await app.waitUntil(() => app.shows("id:session-type-rdp"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:session-type-agent-pane")?.disabled).toBe(true);
  await app.press("id:session-type-rdp");
  await app.waitUntil(() => app.shows("id:rdp-placeholder"), { timeout: 5000 });
  expect(app.texts("id:rdp-placeholder-title").join("")).toBe(
    "Remote desktop (RDP) is not available yet",
  );
  expect(app.texts("id:rdp-placeholder").join("")).toContain(
    "reserved for a future release",
  );

  // Closing the RDP placeholder returns to the SFTP tab; Ctrl+W closes it
  // back to the terminal.
  await app.press("id:rdp-placeholder-close");
  await app.waitUntil(() => !app.shows("id:rdp-placeholder"), { timeout: 5000 });
  expect(app.shows("id:sftp-connect-guide")).toBe(true);
  await app.keyboard.press("mod+w");
  await app.waitUntil(() => app.shows("id:terminal"), { timeout: 5000 });
  await waitState(
    app,
    (value) => !value.panels.some((panel) => panel.type === "sftp" || panel.type === "rdp"),
  );
});

test("android tunnel app bar, rule cards, form and sessions drawer follow services", async () => {
  const app = await openHosts(ANDROID);
  await app.waitUntil(() => app.shows("id:rail-hosts"), { timeout: 15000 });
  // Mobile opens a host directly from its library row; the edit page menu
  // holds the tunnel entry.
  await app.press("id:host-open-h-tunnel");
  await app.waitUntil(() => app.shows("id:host-edit-view"), { timeout: 5000 });
  await app.press("id:host-edit-menu");
  await app.waitUntil(() => app.shows("id:host-edit-connect-tunnel"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:host-edit-connect-tunnel")?.disabled).toBe(false);
  expect(app.accessibility("id:host-edit-connect-sftp")?.disabled).toBe(true);
  expect(app.accessibility("id:host-edit-connect-rdp")?.disabled).toBe(true);
  await app.press("id:host-edit-connect-tunnel");
  await enterCredential(app, "s3cret");
  await waitState(
    app,
    (value) =>
      value.tunnel !== null &&
      !value.pending &&
      value.tunnel.rules.every(
        (row) => row.state !== "stopped" && row.state !== "starting",
      ),
  );
  await app.waitUntil(() => app.shows("id:tunnel-banner"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("bastion");
  expect(app.shows("id:mobile-tunnel-new-rule")).toBe(true);
  expect(app.shows("id:mobile-tunnel-menu")).toBe(true);
  expect(app.shows("id:tunnel-mobile-body")).toBe(true);
  expect(app.texts("id:tunnel-banner").join("")).toContain(
    "Tunnel established",
  );
  expect(app.texts("id:tunnel-via").join("")).toBe("via bastion");
  expect(app.shows("id:tunnel-rule-card-r-local")).toBe(true);
  expect(app.texts("id:tunnel-rule-path-r-local").join("")).toBe(
    "localhost:8080 → web:80",
  );
  expect(app.texts("id:tunnel-rule-kind-r-local").join("")).toBe("Local L");
  await app.waitUntil(
    () =>
      app.texts("id:tunnel-rule-traffic-r-local").join("") ===
      "↑ 120 MB · ↓ 340 MB",
    { timeout: 5000 },
  );
  await app.waitUntil(
    () => app.texts("id:tunnel-traffic").join("") === "↑ 120 MB · ↓ 340 MB",
    { timeout: 5000 },
  );
  // Tapping a rule card reveals its per-direction traffic detail.
  expect(app.shows("id:tunnel-rule-traffic-detail-r-local")).toBe(false);
  await app.press("id:tunnel-rule-toggle-r-local");
  await app.waitUntil(
    () => app.shows("id:tunnel-rule-traffic-detail-r-local"),
    { timeout: 5000 },
  );
  expect(
    app.texts("id:tunnel-rule-traffic-up-r-local").join(""),
  ).toBe("↑ 120 MB");
  expect(
    app.texts("id:tunnel-rule-traffic-down-r-local").join(""),
  ).toBe("↓ 340 MB");
  await app.press("id:tunnel-rule-toggle-r-local");
  await app.waitUntil(
    () => !app.shows("id:tunnel-rule-traffic-detail-r-local"),
    { timeout: 5000 },
  );

  // The app bar "+" opens the new-rule form; cancel closes it.
  await app.press("id:mobile-tunnel-new-rule");
  await app.waitUntil(() => app.shows("id:tunnel-form-card"), { timeout: 5000 });
  expect(app.texts("id:tunnel-form-title").join("")).toBe("New tunnel rule");
  await app.press("id:tunnel-form-cancel");
  await app.waitUntil(() => !app.shows("id:tunnel-rule-form"), { timeout: 5000 });

  // The tunnel menu lists both sessions plus disconnect and close actions.
  await app.press("id:mobile-tunnel-menu");
  await app.waitUntil(() => app.shows("id:mobile-session-terminal"), {
    timeout: 5000,
  });
  expect(app.shows("id:mobile-session-terminal-2")).toBe(true);
  expect(app.shows("id:mobile-tunnel-disconnect")).toBe(true);
  expect(app.shows("id:mobile-tunnel-close")).toBe(true);
  await app.press("id:mobile-session-terminal");
  await app.waitUntil(
    () => state(app).focused === "terminal" && app.shows("id:terminal"),
    { timeout: 5000 },
  );

  // The sessions drawer lists session types enabled on some host.
  await app.press("id:mobile-sessions-menu");
  await app.waitUntil(() => app.shows("id:mobile-new-session"), {
    timeout: 5000,
  });
  expect(app.shows("id:mobile-new-sftp")).toBe(true);
  expect(app.shows("id:mobile-new-tunnel")).toBe(true);
  expect(app.shows("id:mobile-new-rdp")).toBe(true);
  expect(app.accessibility("id:mobile-new-tunnel")?.disabled).toBe(true);
  expect(app.texts().join("\n")).toContain(
    "Open tunnels from the host library (host menu → Open tunnel).",
  );
  await app.press("id:mobile-new-sftp");
  await app.waitUntil(() => app.shows("id:sftp-connect-guide"), {
    timeout: 5000,
  });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("Files (SFTP)");
  // The SFTP app bar offers upload (disabled until connected) and a session menu.
  expect(app.shows("id:mobile-sftp-upload")).toBe(true);
  expect(app.accessibility("id:mobile-sftp-upload")?.disabled).toBe(true);
  expect(app.shows("id:mobile-sftp-menu")).toBe(true);
  await app.press("id:mobile-sftp-menu");
  await app.waitUntil(() => app.shows("id:mobile-sftp-close"), {
    timeout: 5000,
  });
  expect(app.shows("id:mobile-new-session")).toBe(true);
  expect(app.shows("id:mobile-session-terminal-2")).toBe(true);
  await app.press("id:mobile-sftp-close");
  // Closing the last tab falls back to the tunnel tab (the previous active tab).
  await app.waitUntil(() => app.shows("id:tunnel-banner"), { timeout: 5000 });
  expect(app.texts("id:mobile-appbar-title").join("")).toBe("bastion");

  // The disconnect action lives in the tunnel app bar menu.
  await app.press("id:mobile-tunnel-menu");
  await app.waitUntil(() => app.shows("id:mobile-tunnel-disconnect"), {
    timeout: 5000,
  });
  await app.press("id:mobile-tunnel-disconnect");
  await waitState(app, (value) => value.tunnel?.status === "disconnected");
  await app.waitUntil(
    () =>
      app.texts("id:tunnel-status-chip").join("") === "Tunnel disconnected" &&
      app.shows("id:tunnel-disconnected-note"),
    { timeout: 5000 },
  );
  await app.press("id:tunnel-close");
  await app.waitUntil(
    () => !state(app).panels.some((panel) => panel.type === "tunnel"),
    { timeout: 5000 },
  );
});
