// Persistent command-block history (M4 activity rail / block history view).
//
// Completed blocks are snapshotted into a bounded local record store so the
// block history view survives restarts. Stored JSON is treated as untrusted
// input: every field is type/length checked, unknown origins/decisions are
// rejected, and records over the byte budget are dropped oldest-first.
// Outputs are truncated for persistence (the live session keeps full output).

import { platform, Storage } from "nsh";

import type { BlockAiExplain, BlockApproval, CommandBlock } from "./blocks";
import { clipTextEnd } from "./safeText";
import type { BlockOrigin } from "./trust";

/** NSH Storage key; on web this is localStorage (per origin, plain text). */
export const HISTORY_STORAGE_KEY = "scanline.history.v1";
export const MAX_HISTORY_STORAGE_BYTES = 512 * 1024;
export const MAX_PERSISTED_HISTORY = 100;
export const MAX_PERSISTED_OUTPUT_CHARS = 4096;
export const MAX_PERSISTED_COMMAND_CHARS = 1024;
export const MAX_PERSISTED_SESSION_TITLE_CHARS = 160;
const MAX_PERSISTED_ACTOR_CHARS = 160;
const MAX_PERSISTED_MODEL_CHARS = 128;
const MAX_PERSISTED_PROVIDER_CHARS = 32;
const MAX_PERSISTED_AI_EXPLAIN_CHARS = 6000;
const HISTORY_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ORIGINS: readonly BlockOrigin[] = ["user", "agent", "nl_confirmed"];
const DECISIONS = ["allow", "allowlist", "deny"] as const;
const PERSISTED_PANEL_PREFIX = "history-";

/** One block saved across restarts (id is a synthetic negative detail id). */
export interface PersistedHistoryRecord {
  id: number;
  historyKey: string;
  sourceBlockId: number;
  sessionTitle: string;
  command: string;
  output: string;
  outputTruncated: boolean;
  exitCode: number | null;
  startedAt: number;
  executedAt: number | null;
  endedAt: number | null;
  origin: BlockOrigin;
  approval: BlockApproval | null;
  aiExplain: BlockAiExplain | null;
  starred: boolean;
}

/** Injectable persistence (default: NSH Storage; tests use in-memory). */
export interface HistoryPersistence {
  read(): string | string | Promise<string | null> | null;
  write(content: string): void | Promise<void>;
}

/** Default cross-platform backend: NSH Storage (5 MB quota, 512 KiB cap). */
export const STORAGE_HISTORY_PERSISTENCE: HistoryPersistence = {
  read: async () => {
    const value = await Storage.getItem(HISTORY_STORAGE_KEY);
    if (value !== null && value.length > MAX_HISTORY_STORAGE_BYTES) {
      throw new Error("history store read: content too large");
    }
    return value;
  },
  write: async (content) => {
    if (content.length > MAX_HISTORY_STORAGE_BYTES) {
      throw new Error("history store write: content too large");
    }
    await Storage.setItem(HISTORY_STORAGE_KEY, content);
  },
};

/**
 * Default persistence: NSH Storage on web and on native hosts with a data
 * directory. Headless test runners have no data directory and keep history
 * in memory so tests cannot leak state into each other.
 */
export function defaultHistoryPersistence(): HistoryPersistence | null {
  if (platform.os === "web") return STORAGE_HISTORY_PERSISTENCE;
  const dataDir = process.dataDir;
  if (dataDir === null || dataDir.length === 0) return null;
  return STORAGE_HISTORY_PERSISTENCE;
}

/** Synthetic panel id used by persisted sessions in the history view. */
export function historyPanelId(historyKey: string): string {
  return PERSISTED_PANEL_PREFIX + historyKey;
}

/** The history session key encoded in a synthetic persisted panel id. */
export function historyKeyFromPanelId(panelId: string): string | null {
  if (!panelId.startsWith(PERSISTED_PANEL_PREFIX)) return null;
  const key = panelId.slice(PERSISTED_PANEL_PREFIX.length);
  return HISTORY_KEY.test(key) ? key : null;
}

function clip(text: string, max: number): string {
  return text.length > max ? clipTextEnd(text, max) : text;
}

/** Builds a bounded record from a finished live block. */
export function recordFromBlock(
  id: number,
  historyKey: string,
  sessionTitle: string,
  block: CommandBlock,
): PersistedHistoryRecord {
  const outputTruncated =
    block.outputTruncated || block.output.length > MAX_PERSISTED_OUTPUT_CHARS;
  const approval =
    block.approval === null
      ? null
      : {
          decision: block.approval.decision,
          actor: clip(block.approval.actor, MAX_PERSISTED_ACTOR_CHARS),
          at: block.approval.at,
        };
  const aiExplain =
    block.aiExplain === null
      ? null
      : {
          provider: clip(block.aiExplain.provider, MAX_PERSISTED_PROVIDER_CHARS),
          model: clip(block.aiExplain.model, MAX_PERSISTED_MODEL_CHARS),
          text: clip(block.aiExplain.text, MAX_PERSISTED_AI_EXPLAIN_CHARS),
          createdAt: block.aiExplain.createdAt,
          ...(block.aiExplain.local !== undefined
            ? { local: block.aiExplain.local }
            : {}),
        };
  return {
    id,
    historyKey,
    sourceBlockId: block.id,
    sessionTitle: clip(sessionTitle, MAX_PERSISTED_SESSION_TITLE_CHARS),
    command: clip(block.command, MAX_PERSISTED_COMMAND_CHARS),
    output: clip(block.output, MAX_PERSISTED_OUTPUT_CHARS),
    outputTruncated,
    exitCode: block.exitCode,
    startedAt: block.startedAt,
    executedAt: block.executedAt,
    endedAt: block.endedAt,
    origin: block.origin,
    approval,
    aiExplain,
    starred: block.starred,
  };
}

/** Reconstructs the read model shown by the history view and detail push. */
export function historyRecordBlock(record: PersistedHistoryRecord): CommandBlock {
  return {
    id: record.id,
    prompt: "",
    command: record.command,
    output: record.output,
    exitCode: record.exitCode,
    state: "done",
    startedAt: record.startedAt,
    executedAt: record.executedAt,
    endedAt: record.endedAt,
    outputTruncated: record.outputTruncated,
    origin: record.origin,
    approval: record.approval,
    aiExplain: record.aiExplain,
    starred: record.starred,
    progress: null,
    programStatus: null,
    programApp: null,
    programTitle: null,
    programMessage: null,
    programKind: null,
  };
}

function historyTime(record: PersistedHistoryRecord): number {
  return record.executedAt ?? record.startedAt;
}

/** Newest first; keeps at most `MAX_PERSISTED_HISTORY` records. */
export function boundHistoryRecords(
  records: readonly PersistedHistoryRecord[],
): PersistedHistoryRecord[] {
  return [...records]
    .sort((left, right) => historyTime(right) - historyTime(left) || left.id - right.id)
    .slice(0, MAX_PERSISTED_HISTORY);
}

export function serializeHistory(records: readonly PersistedHistoryRecord[]): string {
  let kept = boundHistoryRecords(records);
  let text = JSON.stringify({ version: 1, records: kept });
  while (text.length > MAX_HISTORY_STORAGE_BYTES && kept.length > 1) {
    kept = kept.slice(0, -1);
    text = JSON.stringify({ version: 1, records: kept });
  }
  if (text.length > MAX_HISTORY_STORAGE_BYTES && kept.length === 1) {
    // One entry is always small after recordFromBlock's field caps; guard
    // against external/odd records anyway by dropping it.
    return JSON.stringify({ version: 1, records: [] });
  }
  return text;
}

function isSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function isFiniteTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function parseApproval(value: unknown): BlockApproval | null | undefined {
  if (value === null) return null;
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  if (
    !DECISIONS.includes(raw.decision as (typeof DECISIONS)[number]) ||
    typeof raw.actor !== "string" ||
    !isFiniteTime(raw.at)
  ) {
    return undefined;
  }
  return {
    decision: raw.decision as BlockApproval["decision"],
    actor: clip(raw.actor, MAX_PERSISTED_ACTOR_CHARS),
    at: raw.at,
  };
}

function parseExplain(value: unknown): BlockAiExplain | null | undefined {
  if (value === null) return null;
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.provider !== "string" ||
    typeof raw.model !== "string" ||
    typeof raw.text !== "string" ||
    !isFiniteTime(raw.createdAt)
  ) {
    return undefined;
  }
  if (raw.local !== undefined && typeof raw.local !== "boolean") return undefined;
  const explain: BlockAiExplain = {
    provider: clip(raw.provider, MAX_PERSISTED_PROVIDER_CHARS),
    model: clip(raw.model, MAX_PERSISTED_MODEL_CHARS),
    text: clip(raw.text, MAX_PERSISTED_AI_EXPLAIN_CHARS),
    createdAt: raw.createdAt,
  };
  if (raw.local !== undefined) explain.local = raw.local;
  return explain;
}

function parseRecord(value: unknown): PersistedHistoryRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (
    !isSafeInt(raw.id) ||
    raw.id >= 0 ||
    typeof raw.historyKey !== "string" ||
    !HISTORY_KEY.test(raw.historyKey) ||
    !isSafeInt(raw.sourceBlockId) ||
    raw.sourceBlockId <= 0 ||
    typeof raw.sessionTitle !== "string" ||
    typeof raw.command !== "string" ||
    typeof raw.output !== "string" ||
    typeof raw.outputTruncated !== "boolean" ||
    !(raw.exitCode === null || isSafeInt(raw.exitCode)) ||
    !isFiniteTime(raw.startedAt) ||
    !(raw.executedAt === null || isFiniteTime(raw.executedAt)) ||
    !(raw.endedAt === null || isFiniteTime(raw.endedAt)) ||
    !ORIGINS.includes(raw.origin as BlockOrigin) ||
    typeof raw.starred !== "boolean"
  ) {
    return null;
  }
  const approval = parseApproval(raw.approval);
  if (approval === undefined) return null;
  const aiExplain = parseExplain(raw.aiExplain);
  if (aiExplain === undefined) return null;
  return {
    id: raw.id,
    historyKey: raw.historyKey,
    sourceBlockId: raw.sourceBlockId,
    sessionTitle: clip(raw.sessionTitle, MAX_PERSISTED_SESSION_TITLE_CHARS),
    command: clip(raw.command, MAX_PERSISTED_COMMAND_CHARS),
    output: clip(raw.output, MAX_PERSISTED_OUTPUT_CHARS),
    outputTruncated:
      raw.outputTruncated || raw.output.length > MAX_PERSISTED_OUTPUT_CHARS,
    exitCode: raw.exitCode,
    startedAt: raw.startedAt,
    executedAt: raw.executedAt,
    endedAt: raw.endedAt,
    origin: raw.origin as BlockOrigin,
    approval,
    aiExplain,
    starred: raw.starred,
  };
}

/** Parses stored history; invalid or oversized input yields no records. */
export function parseHistory(text: string | null): PersistedHistoryRecord[] {
  if (text === null || text.length === 0 || text.length > MAX_HISTORY_STORAGE_BYTES) {
    return [];
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (typeof data !== "object" || data === null) return [];
  const raw = data as Record<string, unknown>;
  if (raw.version !== 1 || !Array.isArray(raw.records)) return [];
  const records: PersistedHistoryRecord[] = [];
  const ids = new Set<number>();
  const keys = new Set<string>();
  for (const item of raw.records.slice(0, MAX_PERSISTED_HISTORY)) {
    const record = parseRecord(item);
    if (record === null) continue;
    const key = `${record.historyKey}\u0000${record.sourceBlockId}`;
    if (ids.has(record.id) || keys.has(key)) continue;
    ids.add(record.id);
    keys.add(key);
    records.push(record);
  }
  return boundHistoryRecords(records);
}
