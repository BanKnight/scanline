import { expect, test } from "nsh/test";

import { KernelError } from "../kernel/registry";
import type { VaultPersistence } from "../vault/store";
import type { HostConnector } from "./hostConnect";
import { FakeSftpHost } from "./SftpFake";
import { allPanels } from "./layout";
import type { TerminalTransport } from "./transport";
import {
  TerminalWorkspace,
  type TrustPersistence,
} from "./workspace";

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

interface PersistenceOptions {
  failVaultWrite?: () => boolean;
  writeDelayMs?: number;
  readDelayMs?: number;
}

function memoryPersistence(options: PersistenceOptions = {}) {
  const files = new Map<string, string>([
    ["vault.json", JSON.stringify(seed)],
  ]);
  const persistence: VaultPersistence = {
    read: async (name) => {
      if (options.readDelayMs !== undefined) {
        await delay(options.readDelayMs);
      }
      return files.get(name) ?? null;
    },
    write: async (name, content) => {
      if (options.writeDelayMs !== undefined) {
        await delay(options.writeDelayMs);
      }
      if (name === "vault.json" && options.failVaultWrite?.() === true) {
        throw new Error("disk full");
      }
      files.set(name, content);
      return null;
    },
  };
  return { files, persistence };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitFor<T>(
  check: () => T | undefined | null | false,
  timeout = 3000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      let value: T | undefined | null | false;
      try {
        value = check();
      } catch (cause) {
        reject(cause);
        return;
      }
      if (value !== undefined && value !== null && value !== false) {
        resolve(value);
        return;
      }
      if (Date.now() - started > timeout) {
        reject(new Error("timed out waiting for condition"));
        return;
      }
      setTimeout(tick, 5);
    };
    tick();
  });
}

async function vaultReady(workspace: TerminalWorkspace) {
  await waitFor(() => (workspace.vault.ready() ? true : null));
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError
      ? error.code
      : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

function pluginWorkspace(options: {
  persistence?: VaultPersistence;
  trustPersistence?: TrustPersistence | null;
  authorize?: boolean;
  connector?: () => HostConnector;
} = {}): TerminalWorkspace {
  const workspace = new TerminalWorkspace({
    trustPersistence: options.trustPersistence ?? null,
    historyPersistence: null,
    vaultPersistence: options.persistence ?? memoryPersistence().persistence,
    hostConnector: options.connector ?? null,
  });
  workspace.plugins.kernel.syncOwners([
    { id: "core", trusted: true },
    { id: "demo" },
  ]);
  workspace.plugins.authorization.allow("demo", "terminals.read");
  workspace.plugins.authorization.allow("demo", "transports.read");
  workspace.plugins.authorization.allow("demo", "audit.read");
  workspace.plugins.authorization.allow("demo", "trust.rules");
  if (options.authorize !== false) {
    workspace.plugins.authorization.allow(
      "demo",
      "transports.write",
      "host:h-tunnel",
    );
    workspace.plugins.authorization.allow(
      "demo",
      "transports.write",
      "scope:global",
    );
  }
  return workspace;
}

const localDraft = {
  name: "api-local",
  kind: "local" as const,
  bindHost: "localhost",
  bindPort: "9001",
  targetHost: "web",
  targetPort: "80",
};

test("tunnel rule requests require policy, confirm before saving, audit decisions and never allowlist", async () => {
  const workspace = pluginWorkspace({ authorize: false });
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;

    // Without `transports.write` the request throws and leaves an audited
    // deny decision; the overlay never opens.
    expect(
      codeOf(() => api.transports.requestRule("demo", "h-tunnel", localDraft)),
    ).toBe("ERR_KERNEL_DENIED");
    const policyDeny = workspace.plugins.authorization.audit("demo").at(-1)!;
    expect(policyDeny.capability).toBe("transports.write");
    expect(policyDeny.resource).toBe("host:h-tunnel");
    expect(policyDeny.decision).toBe("deny");
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.vault.data().tunnelRules.length).toBe(2);

    workspace.plugins.authorization.allow(
      "demo",
      "transports.write",
      "host:h-tunnel",
    );
    workspace.plugins.authorization.allow(
      "demo",
      "transports.write",
      "scope:global",
    );

    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft, "from plugin"),
    ).toBe("pending");
    const request = workspace.transportRuleRequest()!;
    expect(request.hostId).toBe("h-tunnel");
    expect(request.scope).toBe("host");
    expect(request.hostLabel).toBe("bastion");
    expect(request.name).toBe("api-local");
    expect(request.kind).toBe("local");
    expect(request.bindHost).toBe("localhost");
    expect(request.bindPort).toBe("9001");
    expect(request.targetHost).toBe("web");
    expect(request.targetPort).toBe("80");
    expect(request.wildcard).toBe(false);
    expect(request.dynamic).toBe(false);
    expect(request.owner).toBe("demo");
    expect(request.resource).toBe("host:h-tunnel");
    expect(request.affectedHosts).toEqual([]);
    expect(request.actor).toBe("plugin:demo");
    expect(request.task).toBe("from plugin");
    expect(request.taskTruncated).toBe(false);
    expect(request.saving).toBeUndefined();
    expect(request.error).toBeUndefined();
    expect(request.retryable).toBeUndefined();
    expect(workspace.hasGlobalApproval()).toBe(true);
    expect(api.terminals.status("demo").approvalPending).toBe(true);
    expect(workspace.auditEvents().length).toBe(0);
    expect(workspace.vault.data().tunnelRules.length).toBe(2);

    // While pending, further writes and global overlays are refused or
    // blocked; panels cannot be closed.
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        ...localDraft,
        name: "second",
      }),
    ).toBe("refused");
    expect(
      workspace.requestApproval(workspace.focusedPanel(), {
        command: "echo x",
        source: "plugin",
      }),
    ).toBe("refused");
    expect(
      workspace.requestAiCommand(workspace.focusedPanel(), "echo ai"),
    ).toBe(false);
    expect(workspace.openKeybarEditor()).toBe(false);
    workspace.openPalette();
    expect(workspace.paletteOpen()).toBe(false);
    workspace.openTrustRules();
    expect(workspace.trustRulesOpen()).toBe(false);
    workspace.closePanel(workspace.focusedPanel());
    expect(
      allPanels(workspace.layout()!).includes(workspace.focusedPanel()),
    ).toBe(true);
    expect(workspace.transportRuleRequest()).not.toBeNull();

    // Deny writes a deny audit, keeps the vault and never allowlists.
    expect(workspace.resolveTransportRule("deny")).toBe(true);
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.hasGlobalApproval()).toBe(false);
    expect(api.terminals.status("demo").approvalPending).toBe(false);
    const denied = workspace.auditEvents().at(-1)!;
    expect(denied.kind).toBe("deny");
    expect(denied.blockId).toBeNull();
    expect(denied.scope).toBe("host");
    expect(denied.hostId).toBe("h-tunnel");
    expect(denied.ruleName).toBe("api-local");
    expect(denied.command).toBe("local localhost:9001 → web:80");
    expect(denied.decision).toBe("deny");
    expect(denied.source).toBe("plugin");
    expect(denied.actor).toBe("plugin:demo");
    expect(denied.detail).toBe("from plugin");
    expect(denied.ruleId).toBeUndefined();
    expect(workspace.vault.data().tunnelRules.length).toBe(2);
    expect(workspace.trustRules().length).toBe(0);

    // Android back denies and falls back to the host label as the detail.
    expect(api.transports.requestRule("demo", "h-tunnel", localDraft)).toBe(
      "pending",
    );
    expect(workspace.handleBack()).toBe(true);
    expect(workspace.transportRuleRequest()).toBeNull();
    const backDenied = workspace.auditEvents().at(-1)!;
    expect(backDenied.kind).toBe("deny");
    expect(backDenied.command).toBe("local localhost:9001 → web:80");
    expect(backDenied.detail).toBe("bastion");

    // Esc / dismiss also counts as a deny.
    expect(api.transports.requestRule("demo", "h-tunnel", localDraft)).toBe(
      "pending",
    );
    workspace.dismissTransportRule();
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.auditEvents().at(-1)?.kind).toBe("deny");
    expect(workspace.auditEvents().length).toBe(3);

    // Approval saves the rule into the host scope and records an approval
    // audit with the new rule id; no allowlist rule is created.
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft, "from plugin"),
    ).toBe("pending");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const saved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "api-local");
    expect(saved).not.toBeNull();
    expect(saved!.hostId).toBe("h-tunnel");
    expect(saved!.kind).toBe("local");
    expect(saved!.bindHost).toBe("localhost");
    expect(saved!.bindPort).toBe(9001);
    expect(saved!.targetHost).toBe("web");
    expect(saved!.targetPort).toBe(80);
    expect(saved!.paused).toBe(false);
    const approved = workspace.auditEvents().at(-1)!;
    expect(approved.kind).toBe("approval");
    expect(approved.blockId).toBeNull();
    expect(approved.command).toBe("local localhost:9001 → web:80");
    expect(approved.decision).toBe("allow");
    expect(approved.source).toBe("plugin");
    expect(approved.actor).toBe("plugin:demo");
    expect(approved.ruleId).toBe(saved!.id);
    expect(approved.scope).toBe("host");
    expect(approved.hostId).toBe("h-tunnel");
    expect(approved.ruleName).toBe("api-local");
    expect(approved.detail).toBe("from plugin");
    expect(workspace.trustRules().length).toBe(0);
    expect(
      workspace.auditEvents().some((event) => event.kind === "rule-hit"),
    ).toBe(false);

    // After settling, overlays open normally again.
    expect(workspace.openKeybarEditor()).toBe(true);
    workspace.closeKeybarEditor();
  } finally {
    workspace.dispose();
  }
});

test("draft variants keep canonical audit commands and task bounds", async () => {
  const workspace = pluginWorkspace();
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;

    // Remote forward with an empty listen host and automatic port binds
    // loopback (`127.0.0.1`) and prints `auto`, matching the overlay preview
    // and the native forward engine.
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        name: "cache-remote",
        kind: "remote",
        bindHost: "",
        bindPort: "0",
        targetHost: "cache",
        targetPort: "6379",
      }),
    ).toBe("pending");
    let request = workspace.transportRuleRequest()!;
    expect(request.scope).toBe("host");
    expect(request.bindHost).toBe("");
    expect(request.bindPort).toBe("0");
    expect(request.wildcard).toBe(false);
    expect(request.dynamic).toBe(false);
    expect(workspace.resolveTransportRule("deny")).toBe(true);
    expect(workspace.auditEvents().at(-1)?.command).toBe(
      "remote 127.0.0.1:auto → cache:6379",
    );

    // Wildcard listen hosts are flagged; dynamic rules target `dynamic`.
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        name: "wide-local",
        kind: "local",
        bindHost: "0.0.0.0",
        bindPort: "9002",
        targetHost: "web",
        targetPort: "80",
      }),
    ).toBe("pending");
    request = workspace.transportRuleRequest()!;
    expect(request.wildcard).toBe(true);
    expect(request.dynamic).toBe(false);
    workspace.dismissTransportRule();
    expect(workspace.auditEvents().at(-1)?.command).toBe(
      "local 0.0.0.0:9002 → web:80",
    );

    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        name: "socks2",
        kind: "dynamic",
        bindHost: "127.0.0.1",
        bindPort: "1081",
        targetHost: "",
        targetPort: "0",
      }),
    ).toBe("pending");
    request = workspace.transportRuleRequest()!;
    expect(request.dynamic).toBe(true);
    expect(request.wildcard).toBe(false);
    expect(request.targetHost).toBe("");
    expect(request.targetPort).toBe("0");
    workspace.dismissTransportRule();
    expect(workspace.auditEvents().at(-1)?.command).toBe(
      "dynamic 127.0.0.1:1081 → dynamic",
    );

    // Long task labels are clipped to the 160-char bound and flagged.
    expect(
      api.transports.requestRule(
        "demo",
        "h-tunnel",
        localDraft,
        ` ${"t".repeat(200)} `,
      ),
    ).toBe("pending");
    request = workspace.transportRuleRequest()!;
    expect(request.task.length).toBe(160);
    expect(request.task).toBe("t".repeat(160));
    expect(request.taskTruncated).toBe(true);
    workspace.dismissTransportRule();
    expect(workspace.auditEvents().at(-1)?.detail).toBe("t".repeat(160));

    // Global library rules use `scope:global`, apply no host and save with
    // an empty hostId.
    expect(
      api.transports.requestRule(
        "demo",
        "",
        {
          name: "cache-remote",
          kind: "remote",
          bindHost: "bastion",
          bindPort: "15433",
          targetHost: "cache",
          targetPort: "6379",
        },
        "global from plugin",
      ),
    ).toBe("pending");
    request = workspace.transportRuleRequest()!;
    expect(request.scope).toBe("global");
    expect(request.hostId).toBe("");
    expect(request.owner).toBe("demo");
    expect(request.resource).toBe("scope:global");
    expect(request.affectedHosts).toEqual([]);
    expect(request.hostLabel).toBe("Global library");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const globalSaved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "cache-remote");
    expect(globalSaved?.hostId).toBe("");
    expect(globalSaved?.bindPort).toBe(15433);
    const approved = workspace.auditEvents().at(-1)!;
    expect(approved.kind).toBe("approval");
    expect(approved.decision).toBe("allow");
    expect(approved.ruleId).toBe(globalSaved!.id);
    expect(approved.scope).toBe("global");
    expect(approved.hostId).toBeUndefined();
    expect(approved.ruleName).toBe("cache-remote");
    expect(approved.command).toBe("remote bastion:15433 → cache:6379");
    expect(approved.detail).toBe("global from plugin");

    // Dynamic rules pass the dynamic target through to the vault.
    expect(
      api.transports.requestRule(
        "demo",
        "h-tunnel",
        {
          name: "socks2",
          kind: "dynamic",
          bindHost: "127.0.0.1",
          bindPort: "1081",
          targetHost: "ignored",
          targetPort: "9999",
        },
        "socks",
      ),
    ).toBe("pending");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const socks = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "socks2");
    expect(socks?.kind).toBe("dynamic");
    expect(socks?.targetHost).toBe("");
    expect(socks?.targetPort).toBe(0);
    expect(socks?.bindPort).toBe(1081);
  } finally {
    workspace.dispose();
  }
});

test("busy, unavailable and invalid requests are refused before prompting", async () => {
  // Vault not ready yet: refused synchronously.
  const slow = pluginWorkspace({
    persistence: memoryPersistence({ readDelayMs: 40 }).persistence,
  });
  try {
    expect(slow.vault.ready()).toBe(false);
    expect(
      slow.plugins.api.transports.requestRule("demo", "h-tunnel", localDraft),
    ).toBe("refused");
    expect(slow.transportRuleRequest()).toBeNull();
    await vaultReady(slow);
  } finally {
    slow.dispose();
  }

  // Vault load error: refused once ready.
  const brokenWorkspace = pluginWorkspace({
    persistence: {
      read: async (name) =>
        name === "vault.json" ? "{not-json" : null,
      write: async () => null,
    },
  });
  try {
    await vaultReady(brokenWorkspace);
    expect(brokenWorkspace.vault.loadError().length).toBeGreaterThan(0);
    expect(
      brokenWorkspace.plugins.api.transports.requestRule(
        "demo",
        "h-tunnel",
        localDraft,
      ),
    ).toBe("refused");
    expect(brokenWorkspace.transportRuleRequest()).toBeNull();
  } finally {
    brokenWorkspace.dispose();
  }

  const workspace = pluginWorkspace();
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;

    workspace.plugins.authorization.allow(
      "demo",
      "transports.write",
      "host:h-plain",
    );
    workspace.plugins.authorization.allow(
      "demo",
      "transports.write",
      "host:h-missing",
    );
    // Missing tunnel service on the host.
    expect(
      api.transports.requestRule("demo", "h-plain", {
        ...localDraft,
        name: "plain-local",
      }),
    ).toBe("refused");
    // Unknown host.
    expect(
      api.transports.requestRule("demo", "h-missing", localDraft),
    ).toBe("refused");
    // Conflict with an existing rule in the same scope (127.0.0.1 and
    // localhost normalize to the same listen address).
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        ...localDraft,
        name: "dup-local",
        bindHost: "127.0.0.1",
        bindPort: "8080",
      }),
    ).toBe("refused");
    // Local rules cannot bind port 0 (kernel accepts the port shape; the
    // rule validator refuses it at the host gate).
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        ...localDraft,
        bindPort: "0",
      }),
    ).toBe("refused");
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(0);

    // Kernel-level shape errors throw before the provider sees the draft.
    expect(
      codeOf(() =>
        api.transports.requestRule("demo", "h-tunnel", {
          ...localDraft,
          targetHost: "bad host",
        }),
      ),
    ).toBe("ERR_KERNEL_INVALID");
    expect(
      codeOf(() =>
        api.transports.requestRule("demo", "h-tunnel", {
          ...localDraft,
          name: "",
        }),
      ),
    ).toBe("ERR_KERNEL_INVALID");

    // Busy host overlays refuse before prompting.
    expect(workspace.openKeybarEditor()).toBe(true);
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft),
    ).toBe("refused");
    workspace.closeKeybarEditor();
    workspace.openPalette();
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft),
    ).toBe("refused");
    workspace.closePalette();
    workspace.openTrustRules();
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft),
    ).toBe("refused");
    workspace.closeTrustRules();
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(0);
  } finally {
    workspace.dispose();
  }
});

test("approval failures keep the overlay with an error and record no approval", async () => {
  let failWrites = false;
  const workspace = pluginWorkspace({
    persistence: memoryPersistence({
      failVaultWrite: () => failWrites,
    }).persistence,
  });
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;

    // The host disappears while the overlay is open.
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft, "from plugin"),
    ).toBe("pending");
    const removed = await workspace.vault.deleteHost("h-tunnel");
    expect(removed.ok).toBe(true);
    let before = workspace.auditEvents().length;
    expect(workspace.resolveTransportRule("allow")).toBe(false);
    expect(workspace.transportRuleRequest()?.error).toBe("unavailable");
    expect(workspace.transportRuleRequest()?.retryable).toBe(false);
    expect(workspace.auditEvents().length).toBe(before);
    // The overlay stays open; deny still records.
    expect(workspace.resolveTransportRule("deny")).toBe(true);
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(before + 1);
    expect(workspace.auditEvents().at(-1)?.kind).toBe("deny");

    // Restore the host for the remaining cases.
    const restored = await workspace.vault.saveHost(null, {
      name: "bastion",
      group: "Test",
      protocol: "ssh",
      address: "203.0.113.20",
      port: "2222",
      username: "deploy",
      auth: "password",
      keyId: "",
      services: ["terminal", "tunnel"],
    });
    expect(restored.ok).toBe(true);
    const hostId = restored.ok ? restored.host.id : "";
    workspace.plugins.authorization.allow(
      "demo",
      "transports.write",
      `host:${hostId}`,
    );

    // A conflicting rule appears while the overlay is open.
    expect(
      api.transports.requestRule("demo", hostId, {
        ...localDraft,
        name: "race-local",
        bindPort: "9100",
      }),
    ).toBe("pending");
    const raced = await workspace.vault.saveTunnelRule(null, hostId, {
      name: "racer",
      kind: "local",
      bindHost: "localhost",
      bindPort: 9100,
      targetHost: "web",
      targetPort: 80,
      paused: false,
    });
    expect(raced.ok).toBe(true);
    before = workspace.auditEvents().length;
    expect(workspace.resolveTransportRule("allow")).toBe(false);
    expect(workspace.transportRuleRequest()?.error).toBe("tunnelConflict");
    expect(workspace.transportRuleRequest()?.retryable).toBe(false);
    expect(workspace.auditEvents().length).toBe(before);
    expect(workspace.resolveTransportRule("deny")).toBe(true);

    // Vault write failure surfaces `storage` and records no approval.
    const rulesBefore = workspace.vault.data().tunnelRules.length;
    failWrites = true;
    expect(
      api.transports.requestRule("demo", hostId, {
        ...localDraft,
        name: "store-local",
        bindPort: "9200",
      }),
    ).toBe("pending");
    const auditBeforeStore = workspace.auditEvents().length;
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(
      () =>
        workspace.transportRuleRequest() !== null &&
        workspace.transportRuleRequest()!.saving !== true &&
        workspace.transportRuleRequest()!.error === "storage",
      );
    expect(workspace.transportRuleRequest()).not.toBeNull();
    expect(workspace.transportRuleRequest()?.retryable).toBe(true);
    expect(workspace.auditEvents().length).toBe(auditBeforeStore);
    expect(workspace.vault.data().tunnelRules.length).toBe(rulesBefore);
    // Deny is still recorded from the failed overlay.
    expect(workspace.resolveTransportRule("deny")).toBe(true);
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.auditEvents().at(-1)?.kind).toBe("deny");
    expect(workspace.auditEvents().at(-1)?.command).toBe(
      "local localhost:9200 → web:80",
    );
  } finally {
    workspace.dispose();
  }
});

test("decisions are ignored while saving and dispose clears silently", async () => {
  let blockWrites = false;
  let releaseWrite: (() => void) | null = null;
  const gateway = memoryPersistence();
  const persistence: VaultPersistence = {
    read: (name) => gateway.persistence.read(name),
    write: async (name, content) => {
      if (name === "vault.json" && blockWrites) {
        await new Promise<void>((resolve) => {
          releaseWrite = resolve;
        });
        blockWrites = false;
      }
      return gateway.persistence.write(name, content);
    },
  };
  const workspace = pluginWorkspace({ persistence });
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft, "saving"),
    ).toBe("pending");
    blockWrites = true;
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    const saving = workspace.transportRuleRequest()!;
    expect(saving.saving).toBe(true);
    expect(saving.error).toBeUndefined();
    // While the approved save is in flight, further decisions are ignored.
    expect(workspace.resolveTransportRule("allow")).toBe(false);
    expect(workspace.resolveTransportRule("deny")).toBe(false);
    expect(workspace.transportRuleRequest()).toBe(saving);
    await waitFor(() => releaseWrite !== null);
    releaseWrite!();
    await waitFor(() => workspace.transportRuleRequest() === null);
    expect(workspace.auditEvents().at(-1)?.kind).toBe("approval");
    expect(workspace.vault.data().tunnelRules.some((r) => r.name === "api-local")).toBe(true);

    // Dispose drops a pending request without auditing or saving.
    const second = workspace.plugins.api;
    expect(
      second.transports.requestRule("demo", "h-tunnel", {
        ...localDraft,
        name: "late-local",
        bindPort: "9300",
      }),
    ).toBe("pending");
    const before = workspace.auditEvents().length;
    workspace.dispose();
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(before);
    expect(workspace.vault.data().tunnelRules.some((r) => r.name === "late-local")).toBe(false);
    expect(workspace.resolveTransportRule("allow")).toBe(false);
    expect(workspace.resolveTransportRule("deny")).toBe(false);
    expect(workspace.auditEvents().length).toBe(before);
  } finally {
    workspace.dispose();
  }
});

class FakeTunnelConnector extends FakeSftpHost implements HostConnector {
  private readonly active = new Set<string>();
  constructor(private readonly calls: string[]) {
    super();
  }
  async connect() {
    this.calls.push("connect");
    return { algorithm: "ssh-ed25519", fingerprint: STORED };
  }
  async decideHostKey(accept: boolean): Promise<boolean> {
    this.calls.push(`decide:${accept ? "true" : "false"}`);
    return accept;
  }
  async authenticateKey(username: string): Promise<void> {
    this.calls.push(`authKey:${username}`);
  }
  async authenticatePassword(
    username: string,
    password: string,
  ): Promise<void> {
    this.calls.push(
      `authPassword:${username}:${password === "s3cret" ? "ok" : "bad"}`,
    );
    if (password !== "s3cret") throw new Error("ssh auth: password rejected");
  }
  async authenticateAgent(username: string): Promise<void> {
    this.calls.push(`authAgent:${username}`);
  }
  transport(): TerminalTransport {
    throw new Error("tunnel sessions never open a shell");
  }
  async startForward(
    id: string,
    kind: string,
    bindHost: string,
    bindPort: number,
    targetHost: string,
    targetPort: number,
  ): Promise<string> {
    this.calls.push(
      `startForward:${id}:${kind}:${bindHost}:${bindPort}:${targetHost}:${targetPort}`,
    );
    if (targetHost === "broken") {
      throw new Error("ssh forward: bind failed: address already in use");
    }
    this.active.add(id);
    if (kind === "remote" && bindPort === 0) {
      return JSON.stringify({ id, bind: `${bindHost}:15432`, port: 15432 });
    }
    return JSON.stringify({
      id,
      bind: `${bindHost}:${bindPort}`,
      port: bindPort,
    });
  }
  async stopForward(id: string): Promise<void> {
    this.calls.push(`stopForward:${id}`);
    this.active.delete(id);
  }
  forwardStats(): string {
    return JSON.stringify(
      Array.from(this.active).map((id) => ({ id, up: 0, down: 0 })),
    );
  }
  close(): void {
    this.calls.push("close");
    this.active.clear();
    this.closeSftp();
  }
}

async function connectTunnelTab(workspace: TerminalWorkspace) {
  const connect = workspace.connectHostTunnel("h-tunnel");
  await waitFor(() => workspace.hostCredentialRequest() !== null);
  expect(workspace.resolveHostCredential("s3cret")).toBe(true);
  await connect;
  await waitFor(() => {
    const tunnel = workspace.activeTunnel();
    return (
      tunnel !== null &&
      tunnel.status() === "connected" &&
      tunnel.rules().length > 0 &&
      tunnel.rules().every((row) => row.state !== "starting")
    );
  });
  return workspace.activeTunnel()!;
}

test("an open tunnel tab adopts approved rules and starts their forwards", async () => {
  const calls: string[] = [];
  const workspace = pluginWorkspace({
    connector: () => new FakeTunnelConnector(calls),
  });
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;

    // Connect through the tunnel purpose: password prompt then tunnel tab.
    const connect = workspace.connectHostTunnel("h-tunnel");
    await waitFor(() => workspace.hostCredentialRequest() !== null);
    expect(workspace.resolveHostCredential("s3cret")).toBe(true);
    await connect;
    await waitFor(() => {
      const tunnel = workspace.activeTunnel();
      return (
        tunnel !== null &&
        tunnel.status() === "connected" &&
        tunnel.rules().length === 2 &&
        tunnel.rules().every((row) => row.state === "active")
      );
    });
    const tunnel = workspace.activeTunnel()!;
    const beforeRules = tunnel.rules().map((row) => row.rule.id).sort();
    expect(beforeRules).toEqual(["r-global", "r-local"]);

    // Host-scoped rule: saved and started on the connected tunnel.
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft, "from plugin"),
    ).toBe("pending");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const hostSaved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "api-local")!;
    expect(hostSaved.hostId).toBe("h-tunnel");
    await waitFor(
      () =>
        tunnel.rules().some(
          (row) => row.rule.id === hostSaved.id && row.state === "active",
        ) || false,
    );
    const hostRow = tunnel.rules().find((row) => row.rule.id === hostSaved.id)!;
    expect(hostRow.bind).toBe("localhost:9001");
    expect(hostRow.actualPort).toBe(9001);
    expect(calls).toContain(
      `startForward:${hostSaved.id}:local:localhost:9001:web:80`,
    );
    const events = tunnel.events().map((event) => event.text);
    expect(events).toContain("Rule api-local saved");
    expect(events).toContain("Rule api-local started · listening localhost:9001");
    const approved = workspace.auditEvents().at(-1)!;
    expect(approved.kind).toBe("approval");
    expect(approved.ruleId).toBe(hostSaved.id);

    // Global library rule with an automatic remote port: the connected
    // tunnel adopts it too, showing the server-assigned port.
    expect(
      api.transports.requestRule(
        "demo",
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
      ),
    ).toBe("pending");
    expect(workspace.transportRuleRequest()?.hostLabel).toBe("Global library");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const globalSaved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "cache-remote")!;
    expect(globalSaved.hostId).toBe("");
    expect(globalSaved.bindPort).toBe(0);
    await waitFor(
      () =>
        tunnel.rules().some(
          (row) => row.rule.id === globalSaved.id && row.state === "active",
        ) || false,
    );
    const globalRow = tunnel.rules().find(
      (row) => row.rule.id === globalSaved.id,
    )!;
    expect(globalRow.bind).toBe(":15432");
    expect(globalRow.actualPort).toBe(15432);
    expect(calls).toContain(
      `startForward:${globalSaved.id}:remote::0:cache:6379`,
    );
    const globalEvents = tunnel.events().map((event) => event.text);
    expect(globalEvents).toContain("Rule cache-remote saved");
    expect(globalEvents).toContain(
      "Rule cache-remote started · listening :15432",
    );
    expect(workspace.auditEvents().at(-1)?.command).toBe(
      "remote 127.0.0.1:auto → cache:6379",
    );
    expect(workspace.auditEvents().at(-1)?.ruleId).toBe(globalSaved.id);

    // A rule whose forward fails to start is still saved and audited as an
    // approval; the tunnel row carries the sanitized failure.
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        name: "broken-local",
        kind: "local",
        bindHost: "localhost",
        bindPort: "9004",
        targetHost: "broken",
        targetPort: "80",
      }),
    ).toBe("pending");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const brokenSaved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "broken-local")!;
    await waitFor(
      () =>
        tunnel.rules().some(
          (row) => row.rule.id === brokenSaved.id && row.state === "error",
        ) || false,
    );
    const brokenRow = tunnel.rules().find(
      (row) => row.rule.id === brokenSaved.id,
    )!;
    expect(brokenRow.error).toContain("address already in use");
    expect(tunnel.events().map((event) => event.text).join("\n")).toContain(
      "Rule broken-local: could not start forwarding",
    );
    expect(workspace.auditEvents().at(-1)?.kind).toBe("approval");
    expect(workspace.auditEvents().at(-1)?.ruleId).toBe(brokenSaved.id);
  } finally {
    workspace.dispose();
  }
});

test("global library rules save without a tunnel tab and no host scope applies", async () => {
  const workspace = pluginWorkspace();
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;
    expect(workspace.activeTunnel()).toBeNull();
    expect(
      api.transports.requestRule(
        "demo",
        "",
        {
          name: "cache-remote",
          kind: "remote",
          bindHost: "bastion",
          bindPort: "15433",
          targetHost: "cache",
          targetPort: "6379",
        },
        "global from plugin",
      ),
    ).toBe("pending");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const saved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "cache-remote");
    expect(saved?.hostId).toBe("");
    expect(saved?.bindPort).toBe(15433);
    expect(workspace.activeTunnel()).toBeNull();
    expect(workspace.auditEvents().at(-1)?.kind).toBe("approval");
    expect(workspace.auditEvents().at(-1)?.ruleId).toBe(saved!.id);
  } finally {
    workspace.dispose();
  }
});

test("approval re-checks owner policy, vault availability and host label", async () => {
  let failWrites = false;
  const workspace = pluginWorkspace({
    persistence: memoryPersistence({
      failVaultWrite: () => failWrites,
    }).persistence,
  });
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;

    // Policy revoked while the overlay is open: approval is refused as
    // `revoked`, nothing is written or audited; the failure is permanent.
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft, "revoked"),
    ).toBe("pending");
    workspace.plugins.authorization.deny(
      "demo",
      "transports.write",
      "host:h-tunnel",
    );
    let before = workspace.auditEvents().length;
    expect(workspace.resolveTransportRule("allow")).toBe(false);
    expect(workspace.transportRuleRequest()?.error).toBe("revoked");
    expect(workspace.transportRuleRequest()?.retryable).toBe(false);
    expect(workspace.transportRuleRequest()?.saving).toBe(false);
    expect(workspace.auditEvents().length).toBe(before);
    expect(workspace.vault.data().tunnelRules.some((r) => r.name === "api-local")).toBe(false);
    expect(workspace.resolveTransportRule("deny")).toBe(true);
    expect(workspace.auditEvents().at(-1)?.kind).toBe("deny");
    workspace.plugins.authorization.allow(
      "demo",
      "transports.write",
      "host:h-tunnel",
    );

    // Vault becomes unavailable while the overlay is open: retryable
    // `unavailableStore`, no audit; recovers once the vault is healthy again.
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft, "store down"),
    ).toBe("pending");
    workspace.vault.loadError.set("vault offline");
    before = workspace.auditEvents().length;
    expect(workspace.resolveTransportRule("allow")).toBe(false);
    expect(workspace.transportRuleRequest()?.error).toBe("unavailableStore");
    expect(workspace.transportRuleRequest()?.retryable).toBe(true);
    expect(workspace.auditEvents().length).toBe(before);
    workspace.vault.loadError.set("");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const saved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "api-local");
    expect(saved).not.toBeNull();
    expect(workspace.auditEvents().at(-1)?.kind).toBe("approval");
    expect(workspace.auditEvents().at(-1)?.ruleId).toBe(saved!.id);

    // Host renamed while the overlay is open: `hostChanged` is retryable,
    // updates the displayed label and the next approval saves.
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        ...localDraft,
        name: "rename-local",
        bindPort: "9500",
      }),
    ).toBe("pending");
    const renamed = await workspace.vault.saveHost("h-tunnel", {
      name: "bastion-renamed",
      group: "Test",
      protocol: "ssh",
      address: "203.0.113.20",
      port: "2222",
      username: "deploy",
      auth: "password",
      keyId: "",
      services: ["terminal", "tunnel"],
    });
    expect(renamed.ok).toBe(true);
    before = workspace.auditEvents().length;
    expect(workspace.resolveTransportRule("allow")).toBe(false);
    expect(workspace.transportRuleRequest()?.error).toBe("hostChanged");
    expect(workspace.transportRuleRequest()?.retryable).toBe(true);
    expect(workspace.transportRuleRequest()?.hostLabel).toBe("bastion-renamed");
    expect(workspace.auditEvents().length).toBe(before);
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    expect(
      workspace.vault.data().tunnelRules.some((r) => r.name === "rename-local"),
    ).toBe(true);
    expect(workspace.auditEvents().at(-1)?.hostId).toBe("h-tunnel");

    // Storage failure is retryable: once writes recover, approving again
    // saves and clears the overlay.
    failWrites = true;
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        ...localDraft,
        name: "retry-local",
        bindPort: "9600",
      }),
    ).toBe("pending");
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(
      () =>
        workspace.transportRuleRequest() !== null &&
        workspace.transportRuleRequest()!.saving !== true &&
        workspace.transportRuleRequest()!.error === "storage",
    );
    expect(workspace.transportRuleRequest()?.retryable).toBe(true);
    failWrites = false;
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const retried = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "retry-local");
    expect(retried).not.toBeNull();
    expect(workspace.auditEvents().at(-1)?.ruleId).toBe(retried!.id);
  } finally {
    workspace.dispose();
  }
});

test("removing the request owner closes the pending overlay silently", async () => {
  const workspace = pluginWorkspace();
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;
    expect(api.transports.requestRule("demo", "h-tunnel", localDraft)).toBe(
      "pending",
    );
    expect(workspace.transportRuleRequest()).not.toBeNull();
    const before = workspace.auditEvents().length;
    workspace.plugins.kernel.syncOwners([{ id: "core", trusted: true }]);
    expect(workspace.transportRuleRequest()).toBeNull();
    expect(workspace.auditEvents().length).toBe(before);
    expect(workspace.vault.data().tunnelRules.length).toBe(2);
    expect(workspace.resolveTransportRule("allow")).toBe(false);
    expect(workspace.resolveTransportRule("deny")).toBe(false);
    expect(workspace.auditEvents().length).toBe(before);
  } finally {
    workspace.dispose();
  }
});

test("an in-flight approval still audits on dispose and a rejected save resets to retryable", async () => {
  let blockWrites = false;
  let releaseWrite: (() => void) | null = null;
  const gateway = memoryPersistence();
  const persistence: VaultPersistence = {
    read: (name) => gateway.persistence.read(name),
    write: async (name, content) => {
      if (name === "vault.json" && blockWrites) {
        await new Promise<void>((resolve) => {
          releaseWrite = resolve;
        });
        blockWrites = false;
      }
      return gateway.persistence.write(name, content);
    },
  };
  const trustFiles = new Map<string, string>();
  const trustPersistence: TrustPersistence = {
    read: (name) => trustFiles.get(name) ?? null,
    write: (name, content) => {
      trustFiles.set(name, content);
      return name;
    },
  };
  const workspace = pluginWorkspace({ persistence, trustPersistence });
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;

    // Disposing while the approved vault write is in flight: the rule still
    // reaches the vault and its approval audit is recorded and flushed.
    expect(
      api.transports.requestRule("demo", "h-tunnel", {
        ...localDraft,
        name: "late-audit",
        bindPort: "9400",
      }),
    ).toBe("pending");
    blockWrites = true;
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => releaseWrite !== null);
    workspace.dispose();
    releaseWrite!();
    await waitFor(() =>
      workspace.auditEvents().some(
        (event) => event.kind === "approval" && event.ruleName === "late-audit",
      ),
    );
    const approved = workspace.auditEvents().at(-1)!;
    expect(approved.kind).toBe("approval");
    expect(approved.decision).toBe("allow");
    expect(approved.ruleId).toBeDefined();
    expect(approved.scope).toBe("host");
    expect(approved.hostId).toBe("h-tunnel");
    expect(approved.ruleName).toBe("late-audit");
    expect(gateway.files.has("vault.json")).toBe(true);
    expect(trustFiles.get("audit.json") ?? "").toContain("late-audit");
  } finally {
    workspace.dispose();
  }

  // A save promise that rejects (instead of resolving `{ ok: false }`)
  // resets the overlay to retryable `storage` without an unhandled
  // rejection, and approving again after the store recovers saves the rule.
  const retry = pluginWorkspace();
  try {
    await vaultReady(retry);
    const original = retry.vault.saveTunnelRule.bind(retry.vault);
    let rejectOnce = true;
    retry.vault.saveTunnelRule = () => {
      if (rejectOnce) {
        rejectOnce = false;
        return Promise.reject(new Error("boom"));
      }
      return original(null, retry.transportRuleRequest()!.hostId, {
        name: retry.transportRuleRequest()!.name,
        kind: retry.transportRuleRequest()!.kind,
        bindHost: retry.transportRuleRequest()!.bindHost,
        bindPort: Number(retry.transportRuleRequest()!.bindPort),
        targetHost: retry.transportRuleRequest()!.targetHost,
        targetPort: Number(retry.transportRuleRequest()!.targetPort),
        paused: false,
      });
    };
    expect(
      retry.plugins.api.transports.requestRule("demo", "h-tunnel", localDraft),
    ).toBe("pending");
    expect(retry.resolveTransportRule("allow")).toBe(true);
    await waitFor(
      () =>
        retry.transportRuleRequest() !== null &&
        retry.transportRuleRequest()!.saving !== true &&
        retry.transportRuleRequest()!.error === "storage",
    );
    expect(retry.transportRuleRequest()?.retryable).toBe(true);
    expect(retry.auditEvents().length).toBe(0);
    retry.vault.saveTunnelRule = original;
    expect(retry.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => retry.transportRuleRequest() === null);
    expect(
      retry.vault.data().tunnelRules.some((r) => r.name === "api-local"),
    ).toBe(true);
    expect(retry.auditEvents().at(-1)?.kind).toBe("approval");
  } finally {
    retry.dispose();
  }
});

test("global rules list affected tunnel tabs and connected tabs win over disconnected ones", async () => {
  const calls: string[] = [];
  const workspace = pluginWorkspace({
    connector: () => new FakeTunnelConnector(calls),
  });
  try {
    await vaultReady(workspace);
    const api = workspace.plugins.api;
    const globalDraft = {
      name: "cache-remote",
      kind: "remote" as const,
      bindHost: "",
      bindPort: "0",
      targetHost: "cache",
      targetPort: "6379",
    };

    // No tunnel tab open: the global overlay says so.
    expect(api.transports.requestRule("demo", "", globalDraft)).toBe("pending");
    expect(workspace.transportRuleRequest()?.affectedHosts).toEqual([]);
    expect(workspace.resolveTransportRule("deny")).toBe(true);

    // Two connected tabs; the focused one disconnects. The remaining
    // connected tab still counts as affected.
    const first = await connectTunnelTab(workspace);
    const second = await connectTunnelTab(workspace);
    expect(second).not.toBe(first);
    await second.disconnect();
    expect(second.status()).toBe("disconnected");
    expect(workspace.activeTunnel()).toBe(second);
    expect(api.transports.requestRule("demo", "", globalDraft)).toBe("pending");
    expect(workspace.transportRuleRequest()?.affectedHosts).toEqual([
      { hostId: "h-tunnel", label: "bastion", connected: true },
    ]);
    expect(workspace.resolveTransportRule("deny")).toBe(true);

    // All tabs disconnected: the host is listed as disconnected.
    await first.disconnect();
    expect(api.transports.requestRule("demo", "", globalDraft)).toBe("pending");
    expect(workspace.transportRuleRequest()?.affectedHosts).toEqual([
      { hostId: "h-tunnel", label: "bastion", connected: false },
    ]);
    expect(workspace.resolveTransportRule("deny")).toBe(true);

    // Focus stays on a disconnected tab while another tab for the same host
    // is connected: approval adopts the connected tab, not the focused one.
    const connected = await connectTunnelTab(workspace);
    const focused = await connectTunnelTab(workspace);
    expect(focused).not.toBe(connected);
    await focused.disconnect();
    expect(workspace.activeTunnel()).toBe(focused);
    expect(
      api.transports.requestRule("demo", "h-tunnel", localDraft, "host rule"),
    ).toBe("pending");
    expect(workspace.transportRuleRequest()?.affectedHosts).toEqual([]);
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const hostSaved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "api-local")!;
    expect(
      connected.rules().some(
        (row) => row.rule.id === hostSaved.id && row.state === "active",
      ),
    ).toBe(true);
    expect(focused.rules().some((row) => row.rule.id === hostSaved.id)).toBe(
      false,
    );
    expect(calls).toContain(
      `startForward:${hostSaved.id}:local:localhost:9001:web:80`,
    );

    // Global rule: the connected tab adopts it while the focused tab is
    // disconnected.
    expect(api.transports.requestRule("demo", "", globalDraft)).toBe("pending");
    expect(workspace.transportRuleRequest()?.affectedHosts).toEqual([
      { hostId: "h-tunnel", label: "bastion", connected: true },
    ]);
    expect(workspace.resolveTransportRule("allow")).toBe(true);
    await waitFor(() => workspace.transportRuleRequest() === null);
    const globalSaved = workspace.vault
      .data()
      .tunnelRules.find((item) => item.name === "cache-remote")!;
    expect(
      connected.rules().some(
        (row) => row.rule.id === globalSaved.id && row.state === "active",
      ),
    ).toBe(true);
    expect(focused.rules().some((row) => row.rule.id === globalSaved.id)).toBe(
      false,
    );
  } finally {
    workspace.dispose();
  }
});
