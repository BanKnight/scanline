import { computed, horizontalSizeClass, mount, platform, Scroll, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { DEFAULT_CONFIG, type AppConfig } from "../settings/config";
import type { VaultPersistence } from "../vault/store";
import { Button } from "../ui/Button";
import type { HostConnector } from "./hostConnect";
import { FakeSftpHost } from "./SftpFake";
import { allPanels } from "./layout";
import { TerminalScreen } from "./TerminalScreen";
import type { TerminalTransport } from "./transport";
import { TerminalWorkspace } from "./workspace";

// Test/preview harness for extension tunnel rule requests: routes
// `transports.requestRule` through the live workspace confirmation overlay.
const STORED = `SHA256:${"A".repeat(43)}`;

function host(
  id: string,
  name: string,
  address: string,
  port: number,
  username: string,
  services: string[],
) {
  return {
    id,
    name,
    group: "Test",
    protocol: "ssh",
    address,
    port,
    username,
    auth: "password",
    keyId: "",
    identityId: "",
    services,
    lastConnectedAt: null,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

function rule(
  id: string,
  hostId: string,
  name: string,
  kind: "local" | "remote" | "dynamic",
  bindHost: string,
  bindPort: number,
  targetHost: string,
  targetPort: number,
  paused: boolean,
  createdAt: number,
) {
  return {
    id,
    hostId,
    name,
    kind,
    bindHost,
    bindPort,
    targetHost,
    targetPort,
    paused,
    createdAt,
    updatedAt: createdAt,
  };
}

const seed = {
  version: 1,
  hosts: [
    host("h-tunnel", "bastion", "203.0.113.20", 2222, "deploy", [
      "terminal",
      "tunnel",
    ]),
    host("h-plain", "web-01", "203.0.113.21", 22, "deploy", ["terminal"]),
  ],
  keys: [],
  identities: [],
  knownHosts: [
    {
      address: "203.0.113.20",
      port: 2222,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
    {
      address: "203.0.113.21",
      port: 22,
      algorithm: "ssh-ed25519",
      fingerprint: STORED,
      addedAt: 1000,
      updatedAt: 1000,
      previousFingerprint: "",
    },
  ],
  agentKeys: [],
  tunnelRules: [
    rule("r-local", "h-tunnel", "web-local", "local", "localhost", 8080, "web", 80, false, 100),
    rule("r-global", "", "db-remote", "remote", "bastion", 5432, "db", 5432, false, 101),
  ],
};

const files = new Map<string, string>([["vault.json", JSON.stringify(seed)]]);
let failWrites = false;
let slowWrites = false;
const memory: VaultPersistence = {
  read: async (name) => files.get(name) ?? null,
  write: async (name, content) => {
    if (slowWrites && name === "vault.json") {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (failWrites && name === "vault.json") {
      throw new Error("disk full");
    }
    files.set(name, content);
    return null;
  },
};

const calls = signal<string[]>([]);
function log(entry: string) {
  calls.update((current) => [...current, entry]);
}

const pendingOutputs: Array<(value: Uint8Array) => void> = [];

function fakeTransport(): TerminalTransport {
  log("createTransport");
  return {
    spawn: () => {
      throw new Error("remote transport must not spawn a local shell");
    },
    startRemote: async () => 0,
    nextOutput: () =>
      new Promise<Uint8Array>((resolve) => {
        pendingOutputs.push(resolve);
      }),
    waitExit: () => new Promise<number | null>(() => {}),
    write: () => {},
    resize: () => {},
    close: () => {
      for (const resolve of pendingOutputs.splice(0)) {
        resolve(new Uint8Array());
      }
    },
    invalidateForegroundCache: () => {},
    shellInForeground: () => false,
  };
}

class FakeConnector extends FakeSftpHost implements HostConnector {
  private readonly active = new Set<string>();

  async connect(address: string, port: number) {
    log(`connect:${address}:${port}`);
    return { algorithm: "ssh-ed25519", fingerprint: STORED };
  }

  async decideHostKey(accept: boolean): Promise<boolean> {
    log(`decide:${accept ? "true" : "false"}`);
    return accept;
  }

  async authenticateKey(username: string): Promise<void> {
    log(`authKey:${username}`);
  }

  async authenticatePassword(username: string, password: string): Promise<void> {
    log(`authPassword:${username}:${password === "s3cret" ? "ok" : "bad"}`);
    if (password !== "s3cret") {
      throw new Error("ssh auth: password rejected");
    }
  }

  async authenticateAgent(username: string): Promise<void> {
    log(`authAgent:${username}`);
  }

  transport(): TerminalTransport {
    return fakeTransport();
  }

  async startForward(
    id: string,
    kind: string,
    bindHost: string,
    bindPort: number,
    targetHost: string,
    targetPort: number,
  ): Promise<string> {
    log(`startForward:${id}:${kind}:${bindHost}:${bindPort}:${targetHost}:${targetPort}`);
    if (targetHost === "broken") {
      throw new Error("ssh forward: bind failed: address already in use");
    }
    if (this.active.has(id)) {
      throw new Error("ssh forward: forward id is already active");
    }
    this.active.add(id);
    if (kind === "remote" && bindPort === 0) {
      return JSON.stringify({
        id,
        bind: `${bindHost}:15432`,
        port: 15432,
      });
    }
    return JSON.stringify({ id, bind: `${bindHost}:${bindPort}`, port: bindPort });
  }

  async stopForward(id: string): Promise<void> {
    log(`stopForward:${id}`);
    if (!this.active.has(id)) {
      throw new Error("ssh forward task: forward is not active");
    }
    this.active.delete(id);
  }

  forwardStats(): string {
    return JSON.stringify(
      Array.from(this.active).map((id) => ({ id, up: 0, down: 0 })),
    );
  }

  close(): void {
    log("close");
    this.active.clear();
    this.closeSftp();
  }
}

const workspace = new TerminalWorkspace({
  trustPersistence: null,
  historyPersistence: null,
  vaultPersistence: memory,
  hostConnector: () => new FakeConnector(),
});
const config = signal<AppConfig>({ ...DEFAULT_CONFIG });

workspace.plugins.kernel.syncOwners([
  { id: "core", trusted: true },
  { id: "demo" },
]);
for (const capability of [
  "terminals.read",
  "transports.read",
  "audit.read",
  "trust.rules",
]) {
  workspace.plugins.authorization.allow("demo", capability);
}
workspace.plugins.authorization.allow("demo", "transports.write", "host:h-tunnel");
workspace.plugins.authorization.allow("demo", "transports.write", "scope:global");
workspace.plugins.authorization.allow("demo", "transports.write", "host:h-plain");

const outcome = signal("idle");
const audit = signal("");
const rules = signal("");
const ruleCount = signal(0);

function refresh() {
  try {
    audit.set(
      workspace.plugins.api
        .audit.recent("demo")
        .map((event) =>
          [
            event.kind,
            event.source ?? "-",
            event.actor ?? "-",
            event.decision ?? "-",
            event.command ?? "-",
            event.ruleId ?? "-",
            event.detail ?? "-",
          ].join("|"),
        )
        .join("\n"),
    );
  } catch {
    // The owner may have been removed by the test; keep the last snapshot.
  }
  rules.set(
    workspace.vault
      .data()
      .tunnelRules.map((item) =>
        [
          item.id,
          item.hostId === "" ? "global" : item.hostId,
          item.name,
          item.kind,
          `${item.bindHost}:${item.bindPort}`,
          item.kind === "dynamic"
            ? "dynamic"
            : `${item.targetHost}:${item.targetPort}`,
          item.paused ? "paused" : "active",
        ].join("|"),
      )
      .join("\n"),
  );
}
refresh();

function requestRule(
  hostId: string,
  draft: {
    name: string;
    kind: "local" | "remote" | "dynamic";
    bindHost: string;
    bindPort: string | number;
    targetHost: string;
    targetPort: string | number;
  },
  task = "",
) {
  try {
    outcome.set(
      workspace.plugins.api.transports.requestRule("demo", hostId, draft, task),
    );
  } catch (error) {
    outcome.set(
      error instanceof Error
        ? `error:${error.message}`
        : `error:${String(error)}`,
    );
  }
}

function removeHost(hostId: string) {
  void workspace.vault.deleteHost(hostId).then(() => {
    refresh();
  });
}

function TransportRuleFixture() {
  const compact = computed(() => horizontalSizeClass() === "compact");
  return (
    <Window
      id="main"
      title="Scanline"
      defaultSize={
        platform.os === "android"
          ? { width: 390, height: 844 }
          : { width: 1240, height: 710 }
      }
      titleBar={{ style: "hidden", height: 36 }}
    >
      <View class="flex-1 min-h-0 flex-col">
        <View class="shrink-0 flex-row flex-wrap gap-1 p-1">
              <Button
                label="host rule"
                size="sm"
                testID="fixture-request-host"
                onPress={() => {
                  requestRule(
                    "h-tunnel",
                    {
                      name: "api-local",
                      kind: "local",
                      bindHost: "localhost",
                      bindPort: "9001",
                      targetHost: "web",
                      targetPort: "80",
                    },
                    "from plugin",
                  );
                }}
              />
              <Button
                label="global rule"
                size="sm"
                testID="fixture-request-global"
                onPress={() => {
                  requestRule(
                    "",
                    {
                      name: "cache-remote",
                      kind: "remote",
                      bindHost: "",
                      bindPort: "0",
                      targetHost: "cache",
                      targetPort: "6379",
                    },
                    "global from plugin",
                  );
                }}
              />
              <Button
                label="wildcard rule"
                size="sm"
                testID="fixture-request-wildcard"
                onPress={() => {
                  requestRule("h-tunnel", {
                    name: "wide-local",
                    kind: "local",
                    bindHost: "0.0.0.0",
                    bindPort: "9002",
                    targetHost: "web",
                    targetPort: "80",
                  });
                }}
              />
              <Button
                label="revokable rule"
                size="sm"
                testID="fixture-request-revokable"
                onPress={() => {
                  requestRule("h-tunnel", {
                    name: "revoke-local",
                    kind: "local",
                    bindHost: "localhost",
                    bindPort: "9006",
                    targetHost: "web",
                    targetPort: "80",
                  });
                }}
              />
              <Button
                label="dynamic rule"
                size="sm"
                testID="fixture-request-dynamic"
                onPress={() => {
                  requestRule("h-tunnel", {
                    name: "socks2",
                    kind: "dynamic",
                    bindHost: "127.0.0.1",
                    bindPort: "1081",
                    targetHost: "",
                    targetPort: "0",
                  });
                }}
              />
              <Button
                label="bad host rule"
                size="sm"
                testID="fixture-request-bad-host"
                onPress={() => {
                  requestRule("h-plain", {
                    name: "plain-local",
                    kind: "local",
                    bindHost: "localhost",
                    bindPort: "9003",
                    targetHost: "web",
                    targetPort: "80",
                  });
                }}
              />
              <Button
                label="conflict rule"
                size="sm"
                testID="fixture-request-conflict"
                onPress={() => {
                  requestRule("h-tunnel", {
                    name: "dup-local",
                    kind: "local",
                    bindHost: "127.0.0.1",
                    bindPort: "8080",
                    targetHost: "web",
                    targetPort: "80",
                  });
                }}
              />
              <Button
                label="broken host rule"
                size="sm"
                testID="fixture-request-broken"
                onPress={() => {
                  requestRule("h-tunnel", {
                    name: "broken-local",
                    kind: "local",
                    bindHost: "localhost",
                    bindPort: "9004",
                    targetHost: "broken",
                    targetPort: "80",
                  });
                }}
              />
              <Button
                label="long task rule"
                size="sm"
                testID="fixture-request-long"
                onPress={() => {
                  requestRule(
                    "h-tunnel",
                    {
                      name: "long-local",
                      kind: "local",
                      bindHost: "localhost",
                      bindPort: "9005",
                      targetHost: "web",
                      targetPort: "80",
                    },
                    ` ${"t".repeat(200)} `,
                  );
                }}
              />
              <Button
                label="connect tunnel"
                size="sm"
                testID="fixture-connect-tunnel"
                onPress={() => {
                  void workspace.connectHostTunnel("h-tunnel");
                }}
              />
              <Button
                label="remove host"
                size="sm"
                testID="fixture-remove-host"
                onPress={() => {
                  removeHost("h-tunnel");
                }}
              />
              <Button
                label="fail vault"
                size="sm"
                testID="fixture-fail-vault"
                onPress={() => {
                  failWrites = !failWrites;
                }}
              />
              <Button
                label="slow vault"
                size="sm"
                testID="fixture-slow-vault"
                onPress={() => {
                  slowWrites = !slowWrites;
                }}
              />
              <Button
                label="back"
                size="sm"
                testID="fixture-back"
                onPress={() => {
                  workspace.handleBack();
                }}
              />
              <Button label="refresh" size="sm" testID="fixture-refresh" onPress={refresh} />
        </View>
        <View class="flex-1 min-h-0 flex-row">
          <Scroll
            class="w-[200px] shrink-0 min-h-0 border-r border-sep bg-elevated"
            contentClass="flex-col p-2"
          >
            <Text testID="fixture-outcome">{outcome()}</Text>
            <Text testID="fixture-audit">{audit()}</Text>
            <Text testID="fixture-rules">{rules()}</Text>
            <Text testID="fixture-panels">
              {JSON.stringify(
                workspace.layout() === null
                  ? []
                  : allPanels(workspace.layout()!).map((panelId) => ({
                      id: panelId,
                      type: workspace.panelSessionType(panelId),
                    })),
              )}
            </Text>
            <Text testID="fixture-request-state">
              {JSON.stringify(
                workspace.transportRuleRequest() === null
                  ? null
                  : {
                      hostId: workspace.transportRuleRequest()!.hostId,
                      scope: workspace.transportRuleRequest()!.scope,
                      owner: workspace.transportRuleRequest()!.owner,
                      resource: workspace.transportRuleRequest()!.resource,
                      hostLabel: workspace.transportRuleRequest()!.hostLabel,
                      affectedHosts:
                        workspace.transportRuleRequest()!.affectedHosts,
                      name: workspace.transportRuleRequest()!.name,
                      kind: workspace.transportRuleRequest()!.kind,
                      bindHost: workspace.transportRuleRequest()!.bindHost,
                      bindPort: workspace.transportRuleRequest()!.bindPort,
                      targetHost: workspace.transportRuleRequest()!.targetHost,
                      targetPort: workspace.transportRuleRequest()!.targetPort,
                      wildcard: workspace.transportRuleRequest()!.wildcard,
                      dynamic: workspace.transportRuleRequest()!.dynamic,
                      actor: workspace.transportRuleRequest()!.actor,
                      task: workspace.transportRuleRequest()!.task,
                      taskTruncated: workspace.transportRuleRequest()!.taskTruncated,
                      saving: workspace.transportRuleRequest()!.saving ?? false,
                      error: workspace.transportRuleRequest()!.error ?? "",
                      retryable:
                        workspace.transportRuleRequest()!.retryable === true,
                      approvalPending:
                        workspace.plugins.api.terminals.status("demo")
                          .approvalPending,
                    },
              )}
            </Text>
            <Text testID="fixture-tunnel-state">
              {JSON.stringify(
                workspace.activeTunnel() === null
                  ? null
                  : {
                      status: workspace.activeTunnel()!.status(),
                      events: workspace.activeTunnel()!.events().map((item) => item.text),
                      rules: workspace.activeTunnel()!.rules().map((row) => ({
                        id: row.rule.id,
                        name: row.rule.name,
                        hostId: row.rule.hostId,
                        state: row.state,
                        bind: row.bind,
                        actualPort: row.actualPort,
                      })),
                    },
              )}
            </Text>
            <Text testID="fixture-calls">{JSON.stringify(calls())}</Text>
          </Scroll>
          <If when={!compact()}>
            <View class="w-[150px] shrink-0 flex-col gap-1 border-r border-sep bg-elevated p-2">
              <Button
                label="keybar"
                size="sm"
                testID="fixture-keybar"
                onPress={() => {
                  workspace.openKeybarEditor();
                }}
              />
              <Button
                label="rename host"
                size="sm"
                testID="fixture-rename-host"
                onPress={() => {
                  void workspace.vault
                    .saveHost("h-tunnel", {
                      name: "bastion-renamed",
                      group: "Test",
                      protocol: "ssh",
                      address: "203.0.113.20",
                      port: "2222",
                      username: "deploy",
                      auth: "password",
                      keyId: "",
                      services: ["terminal", "tunnel"],
                    })
                    .then(() => {
                      outcome.set("renamed");
                      refresh();
                    });
                }}
              />
              <Button
                label="revoke policy"
                size="sm"
                testID="fixture-revoke-policy"
                onPress={() => {
                  workspace.plugins.authorization.deny(
                    "demo",
                    "transports.write",
                    "host:h-tunnel",
                  );
                }}
              />
              <Button
                label="remove owner"
                size="sm"
                testID="fixture-remove-owner"
                onPress={() => {
                  workspace.plugins.kernel.syncOwners([
                    { id: "core", trusted: true },
                  ]);
                }}
              />
            </View>
          </If>
          <View class="flex-1 min-h-0">
            <TerminalScreen workspace={workspace} config={config} />
          </View>
        </View>
      </View>
    </Window>
  );
}

mount(() => <TransportRuleFixture />);
