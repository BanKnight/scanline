import { expect, test } from "nsh/test";

import type { CommandBlock } from "./blocks";
import {
  boundHistoryRecords,
  historyKeyFromPanelId,
  historyPanelId,
  historyRecordBlock,
  MAX_HISTORY_STORAGE_BYTES,
  MAX_PERSISTED_COMMAND_CHARS,
  MAX_PERSISTED_HISTORY,
  MAX_PERSISTED_OUTPUT_CHARS,
  MAX_PERSISTED_SESSION_TITLE_CHARS,
  parseHistory,
  recordFromBlock,
  serializeHistory,
  type HistoryPersistence,
  type PersistedHistoryRecord,
} from "./historyStore";
import { TerminalWorkspace } from "./workspace";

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

function block(overrides: Partial<CommandBlock> = {}): CommandBlock {
  return {
    id: 1,
    prompt: "$",
    command: "echo hello",
    output: "hello\n",
    exitCode: 0,
    state: "done",
    startedAt: 1000,
    executedAt: 1010,
    endedAt: 1020,
    outputTruncated: false,
    origin: "user",
    approval: null,
    aiExplain: null,
    starred: false,
    progress: null,
    programStatus: null,
    programApp: null,
    programTitle: null,
    programMessage: null,
    programKind: null,
    ...overrides,
  };
}

function record(
  overrides: Partial<PersistedHistoryRecord> = {},
): PersistedHistoryRecord {
  return {
    ...recordFromBlock(-1, "hold", "bash", block()),
    ...overrides,
  };
}

interface MemoryPersistence extends HistoryPersistence {
  content: string | null;
  writes: number;
}

function memory(initial: string | null = null): MemoryPersistence {
  const store: MemoryPersistence = {
    content: initial,
    writes: 0,
    read() {
      return store.content;
    },
    write(content: string) {
      store.content = content;
      store.writes += 1;
    },
  };
  return store;
}

test("history records clip fields and roundtrip through serialize/parse", () => {
  const source = block({
    id: 7,
    command: "c".repeat(MAX_PERSISTED_COMMAND_CHARS + 50),
    output: "o".repeat(MAX_PERSISTED_OUTPUT_CHARS + 50),
    origin: "agent",
    approval: { decision: "allowlist", actor: "a".repeat(300), at: 900 },
    aiExplain: {
      provider: "p".repeat(60),
      model: "m".repeat(300),
      text: "e".repeat(7000),
      createdAt: 950,
      local: true,
    },
    starred: true,
  });
  const saved = recordFromBlock(-3, "hkey", "t".repeat(300), source);
  expect(saved.id).toBe(-3);
  expect(saved.command.length).toBe(MAX_PERSISTED_COMMAND_CHARS);
  expect(saved.output.length).toBe(MAX_PERSISTED_OUTPUT_CHARS);
  expect(saved.outputTruncated).toBe(true);
  expect(saved.sessionTitle.length).toBe(MAX_PERSISTED_SESSION_TITLE_CHARS);
  expect(saved.approval?.actor.length).toBe(160);
  expect(saved.aiExplain?.text.length).toBe(6000);
  expect(saved.aiExplain?.model.length).toBe(128);
  expect(saved.aiExplain?.provider.length).toBe(32);

  const text = serializeHistory([saved]);
  const parsed = parseHistory(text);
  expect(parsed.length).toBe(1);
  expect(parsed[0]!.id).toBe(-3);
  expect(parsed[0]!.historyKey).toBe("hkey");
  expect(parsed[0]!.starred).toBe(true);
  expect(parsed[0]!.origin).toBe("agent");
  expect(parsed[0]!.approval).toEqual(saved.approval);
  expect(parsed[0]!.aiExplain).toEqual(saved.aiExplain);
  expect(historyRecordBlock(parsed[0]!).state).toBe("done");
  expect(historyRecordBlock(parsed[0]!).outputTruncated).toBe(true);
});

test("parseHistory rejects malformed and hostile stored data", () => {
  expect(parseHistory(null)).toEqual([]);
  expect(parseHistory("")).toEqual([]);
  expect(parseHistory("not json")).toEqual([]);
  expect(parseHistory('{"version":2,"records":[]}')).toEqual([]);
  expect(parseHistory('{"version":1,"records":"nope"}')).toEqual([]);
  expect(parseHistory("x".repeat(MAX_HISTORY_STORAGE_BYTES + 1))).toEqual([]);

  const good = record({ id: -1, historyKey: "good", command: "echo ok" });
  const bad = [
    { ...good, id: 1 }, // positive id
    { ...good, historyKey: "../escape" },
    { ...good, origin: "root" },
    { ...good, approval: { decision: "maybe", actor: "x", at: 1 } },
    { ...good, approval: "yes" },
    { ...good, aiExplain: { provider: "p", model: "m", text: "t", createdAt: "x" } },
    { ...good, startedAt: -1 },
    { ...good, exitCode: 1.5 },
    { ...good, starred: "true" },
  ];
  const json = JSON.stringify({
    version: 1,
    records: [
      good,
      ...bad,
      { ...good, id: -2, historyKey: "good", sourceBlockId: 1 }, // duplicate key
      { ...good, id: -1, historyKey: "other" }, // duplicate id
      { ...good, id: -4, historyKey: "other", sourceBlockId: 2 },
    ],
  });
  const parsed = parseHistory(json);
  expect(parsed.map((entry) => entry.id)).toEqual([-4, -1]);
  expect(parsed.map((entry) => entry.command)).toEqual(["echo ok", "echo ok"]);
});

test("serializeHistory enforces the record count, byte cap and newest-first order", () => {
  const many: PersistedHistoryRecord[] = [];
  for (let i = 0; i < 140; i += 1) {
    many.push(
      record({
        id: -(i + 1),
        historyKey: `h${i}`,
        sourceBlockId: i + 1,
        startedAt: 1000 + i,
        executedAt: 1000 + i,
        command: "echo " + i,
      }),
    );
  }
  const bounded = boundHistoryRecords(many);
  expect(bounded.length).toBe(MAX_PERSISTED_HISTORY);
  expect(bounded[0]!.startedAt).toBe(1139);
  expect(bounded[99]!.startedAt).toBe(1040);

  // With large fields the 512 KiB budget drops oldest records.
  const heavy: PersistedHistoryRecord[] = [];
  for (let i = 0; i < MAX_PERSISTED_HISTORY; i += 1) {
    heavy.push(
      record({
        id: -(i + 1),
        historyKey: `heavy${i}`,
        sourceBlockId: i + 1,
        startedAt: 5000 + i,
        executedAt: 5000 + i,
        command: "x".repeat(MAX_PERSISTED_COMMAND_CHARS),
        output: "y".repeat(MAX_PERSISTED_OUTPUT_CHARS),
        aiExplain: {
          provider: "anthropic",
          model: "claude",
          text: "z".repeat(6000),
          createdAt: 5000 + i,
        },
      }),
    );
  }
  const text = serializeHistory(heavy);
  expect(text.length).toBeLessThanOrEqual(MAX_HISTORY_STORAGE_BYTES);
  const parsed = parseHistory(text);
  expect(parsed.length).toBeGreaterThan(0);
  expect(parsed.length).toBeLessThan(MAX_PERSISTED_HISTORY);
  expect(parsed[0]!.startedAt).toBe(5000 + MAX_PERSISTED_HISTORY - 1);
});

test("workspace restores persisted history and supports detail actions", async () => {
  const older = record({
    id: -1,
    historyKey: "hold",
    sourceBlockId: 2,
    sessionTitle: "old session",
    command: "echo OLD",
    output: "old out\n",
    startedAt: 1000,
    executedAt: 1000,
    endedAt: 1010,
    exitCode: 1,
  });
  const newer = record({
    id: -2,
    historyKey: "hnew",
    sourceBlockId: 1,
    sessionTitle: "new session",
    command: "echo NEW",
    output: "new out\n",
    startedAt: 2000,
    executedAt: 2000,
    endedAt: 2020,
  });
  const persistence = memory(serializeHistory([older, newer]));
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: persistence,
  });
  expect(workspace.historyStorageFailed()).toBe(false);
  expect(workspace.historyEntries().map((entry) => entry.block.command)).toEqual([
    "echo NEW",
    "echo OLD",
  ]);
  const panelId = historyPanelId("hnew");
  expect(historyKeyFromPanelId(panelId)).toBe("hnew");
  expect(historyKeyFromPanelId("terminal-1")).toBe(null);
  const entry = workspace.blockDetailEntry(panelId, -2);
  expect(entry?.sessionTitle).toBe("new session");
  expect(entry?.block.command).toBe("echo NEW");
  expect(workspace.openBlockDetail(panelId, -2)).toBe(true);
  expect(workspace.blockDetail()).toEqual({ panelId, blockId: -2 });

  expect(workspace.toggleBlockStar(panelId, -2)).toBe(true);
  expect(workspace.toggleBlockStar("terminal", -2)).toBe(false);
  await waitFor(() => persistence.content?.includes('"starred":true') === true);
  expect(parseHistory(persistence.content)[0]!.starred).toBe(true);

  workspace.recordAiExplain(panelId, -2, "anthropic", "claude-test", "explained", false);
  expect(workspace.blockDetailEntry(panelId, -2)?.block.aiExplain?.text).toBe(
    "explained",
  );
  expect(workspace.auditEvents().length).toBe(1);
  await waitFor(() => persistence.content?.includes("explained") === true);

  expect(workspace.deleteBlock(panelId, -2)).toBe(true);
  expect(workspace.blockDetail()).toBe(null);
  expect(workspace.historyEntries().map((item) => item.block.command)).toEqual([
    "echo OLD",
  ]);
  await waitFor(() => persistence.content?.includes("echo NEW") === false);
  expect(workspace.deleteBlock(panelId, -2)).toBe(false);
  workspace.dispose();
});

test("async history load applies stored records after startup", async () => {
  const seed = serializeHistory([
    record({ id: -5, historyKey: "hdelayed", sourceBlockId: 1 }),
  ]);
  let resolveRead: (value: string | null) => void = () => {};
  const persistence: HistoryPersistence = {
    read: () =>
      new Promise<string | null>((resolve) => {
        resolveRead = resolve;
      }),
    write: () => {},
  };
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: persistence,
  });
  expect(workspace.historyEntries().length).toBe(0);
  resolveRead(seed);
  await waitFor(() => workspace.historyEntries().length === 1);
  expect(workspace.historyEntries()[0]!.block.command).toBe("echo hello");
  workspace.dispose();
});

test("history storage failures surface without breaking in-memory actions", async () => {
  const failingRead: HistoryPersistence = {
    read: () => {
      throw new Error("disk gone");
    },
    write: () => {},
  };
  const failed = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: failingRead,
  });
  expect(failed.historyStorageFailed()).toBe(true);
  failed.dispose();

  const seeded = serializeHistory([record({ id: -7, historyKey: "hfail" })]);
  const rejectingWrite: HistoryPersistence = {
    read: () => seeded,
    write: async () => {
      throw new Error("quota full");
    },
  };
  const workspace = new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: rejectingWrite,
  });
  const panelId = historyPanelId("hfail");
  expect(workspace.toggleBlockStar(panelId, -7)).toBe(true);
  expect(workspace.blockDetailEntry(panelId, -7)?.block.starred).toBe(true);
  await waitFor(
    () => workspace.historyStorageFailed() === true,
    3000,
  );
  workspace.dispose();
});
