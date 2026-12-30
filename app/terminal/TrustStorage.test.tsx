import { Storage } from "nsh";
import { expect, test } from "nsh/test";

import {
  serializeAudit,
  serializeRules,
  type AuditEvent,
  type TrustRule,
} from "./trust";
import {
  MAX_TRUST_STORAGE_BYTES,
  STORAGE_TRUST_PERSISTENCE,
  TRUST_STORAGE_PREFIX,
} from "./trustStorage";
import { TerminalWorkspace, type TrustPersistence } from "./workspace";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check: () => boolean, timeout = 2000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error("waitFor timed out");
    await sleep(5);
  }
}

function globalRule(overrides: Partial<TrustRule> = {}): TrustRule {
  return {
    id: "r3",
    pattern: "^cargo test$",
    scope: "global",
    origin: "manual",
    createdAt: 1000,
    lastHitAt: null,
    hits: 2,
    ...overrides,
  };
}

function auditEvent(overrides: Partial<AuditEvent> = {}): AuditEvent {
  return {
    id: "e7",
    at: 2000,
    kind: "rule-hit",
    blockId: null,
    command: "cargo test",
    source: "agent",
    actor: "agent",
    decision: "allowlist",
    ruleId: "r3",
    ...overrides,
  };
}

interface SharedMemory {
  files: Map<string, string>;
  persistence: TrustPersistence;
}

/**
 * An async in-memory store that behaves like NSH Storage across tabs: writes
 * by one subscriber notify the others (never the writer itself), and reads
 * resolve on a later microtask.
 */
function sharedMemory(): SharedMemory {
  const files = new Map<string, string>();
  const listeners = new Set<(name: string, content: string | null) => void>();
  const persistence: TrustPersistence = {
    read: async (name) => files.get(name) ?? null,
    write: async (name, content) => {
      files.set(name, content);
      for (const listener of [...listeners]) listener(name, content);
      return name;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return { files, persistence };
}

test("async trust storage loads persisted rules and audit after startup", async () => {
  const { files, persistence } = sharedMemory();
  files.set("rules.json", serializeRules([globalRule()]));
  files.set("audit.json", serializeAudit([auditEvent()]));

  const workspace = new TerminalWorkspace({ trustPersistence: persistence });
  await waitFor(() => workspace.trustRules().length === 1);
  expect(workspace.trustRules()[0]!.pattern).toBe("^cargo test$");
  expect(workspace.auditEvents().length).toBe(1);
  expect(workspace.auditEvents()[0]!.command).toBe("cargo test");

  // Loaded ids advance the sequences so new entries never collide.
  const added = workspace.addTrustRule("^cargo build$", "global");
  expect(added.ok).toBe(true);
  if (added.ok) expect(added.rule.id).toBe("r4");
  workspace.dispose();
});

test("a change made before the async load resolves merges with stored data", async () => {
  let release: (value: string | null) => void = () => {};
  const stored = new Promise<string | null>((resolve) => {
    release = resolve;
  });
  const files = new Map<string, string>();
  const persistence: TrustPersistence = {
    read: (name) => {
      if (name === "rules.json") return stored;
      return files.get(name) ?? null;
    },
    write: (name, content) => {
      files.set(name, content);
      return name;
    },
  };

  const workspace = new TerminalWorkspace({ trustPersistence: persistence });
  expect(workspace.addTrustRule("^cargo build$", "global").ok).toBe(true);
  release(serializeRules([globalRule()]));
  await sleep(10);
  const patterns = workspace.trustRules().map((rule) => rule.pattern).sort();
  expect(patterns).toEqual(["^cargo build$", "^cargo test$"]);
  const ids = workspace.trustRules().map((rule) => rule.id);
  expect(new Set(ids).size).toBe(2);
  workspace.dispose();
});

test("an audit event recorded before the async load keeps stored history", async () => {
  let release: (value: string | null) => void = () => {};
  const stored = new Promise<string | null>((resolve) => {
    release = resolve;
  });
  const files = new Map<string, string>();
  const persistence: TrustPersistence = {
    read: (name) => {
      if (name === "audit.json") return stored;
      return files.get(name) ?? null;
    },
    write: (name, content) => {
      files.set(name, content);
      return name;
    },
  };
  const workspace = new TerminalWorkspace({ trustPersistence: persistence });
  // Record a local audit event while the stored audit file is still loading.
  (workspace as unknown as {
    recordAudit(event: Record<string, unknown>): void;
  }).recordAudit({ kind: "deny", blockId: null, command: "rm -rf /tmp/x" });
  release(serializeAudit([auditEvent()]));
  await sleep(10);
  const events = workspace.auditEvents();
  expect(events.length).toBe(2);
  expect(events.some((event) => event.command === "cargo test")).toBe(true);
  expect(events.some((event) => event.kind === "deny")).toBe(true);
  workspace.dispose();
});

test("dispose flushes async writes and a new workspace reads them back", async () => {
  const { files, persistence } = sharedMemory();
  const first = new TerminalWorkspace({ trustPersistence: persistence });
  expect(first.addTrustRule("^cargo test$", "global").ok).toBe(true);
  first.dispose();
  await waitFor(() => files.has("rules.json"));
  expect(files.get("rules.json")).toContain("^cargo test$");

  const second = new TerminalWorkspace({ trustPersistence: persistence });
  await waitFor(() => second.trustRules().length === 1);
  expect(second.trustRules()[0]!.pattern).toBe("^cargo test$");
  second.dispose();
});

test("another tab's revocation applies and is not revived by a stale flush", async () => {
  const { files, persistence } = sharedMemory();
  files.set("rules.json", serializeRules([globalRule()]));
  const tabA = new TerminalWorkspace({ trustPersistence: persistence });
  const tabB = new TerminalWorkspace({ trustPersistence: persistence });
  await waitFor(
    () =>
      tabA.trustRules().length === 1 &&
      tabB.trustRules().length === 1 &&
      tabB.trustRules()[0]!.id === "r3",
  );

  // A revokes the stored rule; B receives the change and stops matching it.
  expect(tabA.removeTrustRule("r3")).toBe(true);
  tabA.dispose();
  await waitFor(() => tabB.trustRules().length === 0);

  // B's next change writes only what B knows: the revoked rule stays gone.
  expect(tabB.addTrustRule("^cargo build$", "global").ok).toBe(true);
  tabB.dispose();
  await waitFor(() => files.get("rules.json")!.includes("^cargo build$"));
  expect(files.get("rules.json")).not.toContain("^cargo test$");
});

test("a failed write keeps changes in memory and raises the storage warning", async () => {
  const rejection: TrustPersistence = {
    read: async () => null,
    write: async () => {
      throw new Error("quota exceeded");
    },
  };
  const workspace = new TerminalWorkspace({ trustPersistence: rejection });
  expect(workspace.trustStorageFailed()).toBe(false);
  expect(workspace.addTrustRule("^cargo test$", "global").ok).toBe(true);
  workspace.dispose();
  await waitFor(() => workspace.trustStorageFailed());
  expect(workspace.trustRules().length).toBe(1);
});

test("Storage trust persistence stores prefixed keys, enforces the cap and rejects unsafe names", async () => {
  await STORAGE_TRUST_PERSISTENCE.write(
    "rules.json",
    serializeRules([globalRule()]),
  );
  const text = await STORAGE_TRUST_PERSISTENCE.read("rules.json");
  expect(text).not.toBe(null);
  expect(text!).toContain("^cargo test$");

  let threw = false;
  try {
    await STORAGE_TRUST_PERSISTENCE.read("../rules.json");
  } catch {
    threw = true;
  }
  expect(threw).toBe(true);

  threw = false;
  try {
    await STORAGE_TRUST_PERSISTENCE.write(
      "rules.json",
      "x".repeat(MAX_TRUST_STORAGE_BYTES + 1),
    );
  } catch {
    threw = true;
  }
  expect(threw).toBe(true);

  // Clean up the prefixed key so later runs start clean.
  expect(TRUST_STORAGE_PREFIX).toBe("scanline.trust.");
  await Storage.removeItem(`${TRUST_STORAGE_PREFIX}rules.json`);
});
