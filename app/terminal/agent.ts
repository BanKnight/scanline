// Agent pane core (M4 feature 21): the five-state program-status protocol,
// agent presets and per-session agent state. Pure functions only — no NSH
// runtime imports — so parsing, sanitizing and status mapping are unit
// testable without a UI.
//
// SECURITY: every in-band sequence handled here (OSC 9;4 progress,
// OSC 1337;Scanline status/agent/step/ask/tokens) is untrusted text written
// by whatever program owns the PTY. It may update visible status/steps and
// *request* an approval, but it never authorizes execution: commands still go
// through the workspace trust gate (allowlist, impact analysis, user choice).

import type { TranslationKey } from "nsh/i18n";

import {
  clipTextEnd,
  normalizeLookalikeSpaces,
  sanitizeInlineText,
} from "./safeText";

/** Program status reported by an agent or a program (design spec §4). */
export type ProgramStatus =
  | "idle"
  | "working"
  | "waiting-on-user"
  | "finished"
  | "failed";

export const PROGRAM_STATUSES: readonly ProgramStatus[] = [
  "idle",
  "working",
  "waiting-on-user",
  "finished",
  "failed",
];

export function parseProgramStatus(value: string): ProgramStatus | null {
  switch (value) {
    case "idle":
    case "working":
    case "waiting-on-user":
    case "finished":
    case "failed":
      return value;
    default:
      return null;
  }
}

const STATUS_KEY: Record<ProgramStatus, TranslationKey> = {
  idle: "agent.status.idle",
  working: "agent.status.working",
  "waiting-on-user": "agent.status.waiting",
  finished: "agent.status.finished",
  failed: "agent.status.failed",
};

export function agentStatusKey(status: ProgramStatus): TranslationKey {
  return STATUS_KEY[status];
}

/** OSC 9;4 progress state: 1 normal, 2 error, 3 indeterminate, 4 warning. */
export type BlockProgressState = "normal" | "error" | "warning" | "indeterminate";

export interface BlockProgress {
  state: BlockProgressState;
  /** Percentage 0–100 when known; null while indeterminate. */
  value: number | null;
}

export interface AgentPreset {
  id: AgentId;
  label: string;
}

export type AgentId = "claude-code" | "codex-cli";

export const AGENT_PRESETS: readonly AgentPreset[] = [
  { id: "claude-code", label: "Claude Code" },
  { id: "codex-cli", label: "Codex CLI" },
];

export const DEFAULT_AGENT_ID: AgentId = "claude-code";

export function agentLabel(id: AgentId): string {
  for (const preset of AGENT_PRESETS) {
    if (preset.id === id) return preset.label;
  }
  return AGENT_PRESETS[0]!.label;
}

/** Maps a reported program name (e.g. `claude`, `codex-cli`) to a preset. */
export function agentIdForName(name: string): AgentId | null {
  const normalized = name.trim().toLowerCase().replace(/[\s_]+/g, "-");
  switch (normalized) {
    case "claude":
    case "claude-code":
      return "claude-code";
    case "codex":
    case "codex-cli":
      return "codex-cli";
    default:
      return null;
  }
}

export type AgentStepKind = "done" | "note";

export interface AgentStep {
  id: number;
  kind: AgentStepKind;
  text: string;
  at: number;
}

export interface AgentState {
  agentId: AgentId;
  status: ProgramStatus;
  /** Latest action summary (sanitized, bounded); "" when none. */
  action: string;
  steps: AgentStep[];
  /** Command the agent is waiting to have approved; "" when none. */
  awaiting: string;
  stepSeq: number;
}

export const MAX_AGENT_STEPS = 50;
export const MAX_AGENT_STEP_CHARS = 200;
export const MAX_AGENT_ACTION_CHARS = 160;
/** Upper bound for a single reported token count (sanity cap). */
export const MAX_AGENT_TOKENS = 1_000_000_000;

export function initialAgentState(agentId: AgentId = DEFAULT_AGENT_ID): AgentState {
  return {
    agentId,
    status: "idle",
    action: "",
    steps: [],
    awaiting: "",
    stepSeq: 0,
  };
}

/** Whether a session has anything worth listing in the activity radar. */
export function hasAgentActivity(state: AgentState): boolean {
  return (
    state.status !== "idle" ||
    state.action.length > 0 ||
    state.awaiting.length > 0 ||
    state.steps.length > 0
  );
}

/** A pending approval (or awaiting command) makes the agent wait on the user. */
export function effectiveAgentStatus(state: AgentState): ProgramStatus {
  return state.awaiting.length > 0 ? "waiting-on-user" : state.status;
}

function clipStepText(text: string): string {
  // Clip before the (global-regex) sanitizer so an adversarial 4 KiB OSC
  // payload only pays for the bounded step text plus one code point.
  const bounded = clipTextEnd(text, MAX_AGENT_STEP_CHARS + 1);
  return clipTextEnd(sanitizeInlineText(bounded), MAX_AGENT_STEP_CHARS).trim();
}

function clipActionText(text: string): string {
  const bounded = clipTextEnd(text, MAX_AGENT_ACTION_CHARS + 1);
  return clipTextEnd(sanitizeInlineText(bounded), MAX_AGENT_ACTION_CHARS).trim();
}

export function appendAgentStep(
  state: AgentState,
  kind: AgentStepKind,
  text: string,
  at: number,
): AgentState {
  const clean = clipStepText(text);
  if (clean.length === 0) return state;
  const stepSeq = state.stepSeq + 1;
  const steps = [...state.steps, { id: stepSeq, kind, text: clean, at }];
  if (steps.length > MAX_AGENT_STEPS) {
    steps.splice(0, steps.length - MAX_AGENT_STEPS);
  }
  return { ...state, steps, stepSeq };
}

/** Sets the latest action and status while keeping the step list. */
export function applyAgentStatus(
  state: AgentState,
  status: ProgramStatus,
  action: string,
): AgentState {
  const clean = clipActionText(action);
  const nextAction = clean.length > 0 ? clean : state.action;
  if (state.status === status && state.action === nextAction) return state;
  return { ...state, status, action: nextAction };
}

/** Marks the agent as waiting for approval of `command`. */
export function markAgentAwaiting(state: AgentState, command: string): AgentState {
  const clean = clipActionText(command);
  if (clean.length === 0) return state;
  if (state.status === "waiting-on-user" && state.awaiting === clean) return state;
  return { ...state, status: "waiting-on-user", awaiting: clean };
}

/** Marks the agent as working on `action` and clears any awaiting command. */
export function markAgentWorking(state: AgentState, action: string): AgentState {
  const clean = clipActionText(action);
  const nextAction = clean.length > 0 ? clean : state.action;
  if (
    state.status === "working" &&
    state.action === nextAction &&
    state.awaiting.length === 0
  ) {
    return state;
  }
  return {
    ...state,
    status: "working",
    action: nextAction,
    awaiting: "",
  };
}

/** Clears a pending approval; a denied request leaves the agent working. */
export function clearAgentAwaiting(
  state: AgentState,
  nextStatus: ProgramStatus = "working",
): AgentState {
  if (state.awaiting.length === 0) return state;
  return {
    ...state,
    awaiting: "",
    status: state.status === "waiting-on-user" ? nextStatus : state.status,
  };
}

export function switchAgentPreset(state: AgentState, agentId: AgentId): AgentState {
  if (state.agentId === agentId) return state;
  return initialAgentState(agentId);
}

// ---- OSC 7501 program status (Nex Program Status Protocol) ----
// A program (an AI CLI, an editor, a deploy tool) reports foreground status
// with `ESC ] 7501 ; key=value:... BEL/ST`. Every report is untrusted terminal
// output: it only feeds visible status, block metadata and the activity radar,
// never execution or approval decisions.

export type Osc7501State = "idle" | "working" | "done" | "blocked" | "error" | "clear";

export type StatusKind = "permission" | "question" | "auth";

export interface ProgramStatusReport {
  state: Osc7501State;
  /** Record id ("" for the root record); ids with `/` form a tree. */
  id: string;
  /** Why a blocked program waits (only kept when state is `blocked`). */
  kind: StatusKind | null;
  /** Percentage 0–100 (only kept when state is `working` or `blocked`). */
  progress: number | null;
  app: string | null;
  title: string | null;
  message: string | null;
}

/** Maximum complete OSC 7501 sequence length (ESC through ST), in bytes. */
export const MAX_STATUS_SEQUENCE = 4096;
export const MAX_PROGRAM_RECORDS = 256;
const STATUS_KEY_MAX_LEN = 16;
const MAX_ID_CHARS = 128;
const MAX_ID_LEVELS = 8;
const MAX_ID_SEGMENT = 32;
const MAX_APP_CHARS = 32;

const utf8Fatal = new TextDecoder("utf-8", { fatal: true });
const utf8Encoder = new TextEncoder();

function utf8Length(text: string): number {
  return utf8Encoder.encode(text).length;
}

const VALUE_PATTERN = /^[A-Za-z0-9_.,+/=-]*$/;
const ID_SEGMENT_PATTERN = /^[A-Za-z0-9_.+-]+$/;
const APP_PATTERN = /^[A-Za-z0-9_.+-]+$/;

function validStatusId(id: string): boolean {
  if (id.length === 0 || id.length > MAX_ID_CHARS) return false;
  const segments = id.split("/");
  if (segments.length > MAX_ID_LEVELS) return false;
  for (const segment of segments) {
    if (
      segment.length === 0 ||
      segment.length > MAX_ID_SEGMENT ||
      !ID_SEGMENT_PATTERN.test(segment)
    ) {
      return false;
    }
  }
  return true;
}

function validStatusApp(app: string): boolean {
  return app.length > 0 && app.length <= MAX_APP_CHARS && APP_PATTERN.test(app);
}

/** Strict standard base64 (optional padding), matching the protocol rules. */
function decodeStatusBase64(input: string): Uint8Array | null {
  const bytes = input;
  let end = bytes.length;
  let pad = 0;
  while (end > 0 && bytes.charCodeAt(end - 1) === 0x3d) {
    end -= 1;
    pad += 1;
    if (pad > 2) return null;
  }
  if (pad > 0 && bytes.length % 4 !== 0) return null;
  for (let i = 0; i < end; i += 1) {
    if (bytes.charCodeAt(i) === 0x3d) return null;
  }
  if (end % 4 === 1) return null;
  if (pad > 0) {
    const expected = end % 4 === 2 ? 2 : end % 4 === 3 ? 1 : -1;
    if (pad !== expected) return null;
  }
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < end; i += 1) {
    const c = bytes.charCodeAt(i);
    let value: number;
    if (c >= 0x41 && c <= 0x5a) value = c - 0x41;
    else if (c >= 0x61 && c <= 0x7a) value = c - 0x61 + 26;
    else if (c >= 0x30 && c <= 0x39) value = c - 0x30 + 52;
    else if (c === 0x2b) value = 62;
    else if (c === 0x2f) value = 63;
    else return null;
    buf = (buf << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
      buf &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(out);
}

/**
 * Decodes a base64 UTF-8 text field: bounded encoded/decoded length, valid
 * UTF-8, no control characters, invisible format marks stripped.
 */
function decodeStatusText(
  value: string,
  maxEncoded: number,
  maxDecoded: number,
): string | null {
  if (value.length > maxEncoded) return null;
  const bytes = decodeStatusBase64(value);
  if (bytes === null || bytes.length > maxDecoded) return null;
  let text: string;
  try {
    text = utf8Fatal.decode(bytes);
  } catch {
    return null;
  }
  // Control characters reject the whole report; lookalike spaces normalize
  // and every invisible/format mark is stripped via the shared display
  // sanitizers (same set that gates raw terminal writes).
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return null;
  }
  return sanitizeInlineText(normalizeLookalikeSpaces(text));
}

/**
 * Parses one OSC 7501 payload (after `ESC ]`, e.g. `7501;state=working:msg=...`)
 * or the `7501;?` feature query. `bel` reflects the query terminator so the
 * reply echoes it. Returns null when the report is rejected.
 */
export function parseOsc7501(
  payload: string,
  bel = true,
): ProtocolEvent | null {
  if (!payload.startsWith("7501;")) return null;
  // Bound the complete sequence (ESC ] ... BEL/ST) by UTF-8 bytes, not
  // UTF-16 code units, before any parsing or query detection.
  const seqLen = 2 + utf8Length(payload) + (bel ? 1 : 2);
  if (seqLen > MAX_STATUS_SEQUENCE) return null;
  const rest = payload.slice(5);
  if (rest.trim() === "?") {
    return { kind: "program-status-query", bel };
  }
  let state: Osc7501State | null = null;
  let id = "";
  let kind: StatusKind | null = null;
  let progress: number | null = null;
  let app: string | null = null;
  let title: string | null = null;
  let message: string | null = null;
  for (const rawPair of rest.split(":")) {
    const pair = rawPair.trim();
    const eq = pair.indexOf("=");
    if (eq === -1) continue;
    const key = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (key.length === 0 || !/^[a-z]+$/.test(key)) continue;
    if (key.length > STATUS_KEY_MAX_LEN) return null;
    if (!VALUE_PATTERN.test(value)) continue;
    switch (key) {
      case "state":
        switch (value) {
          case "idle":
          case "working":
          case "done":
          case "blocked":
          case "error":
          case "clear":
            state = value;
            break;
          default:
            return null;
        }
        break;
      case "id":
        if (!validStatusId(value)) return null;
        id = value;
        break;
      case "kind":
        kind =
          value === "permission" || value === "question" || value === "auth"
            ? value
            : null;
        break;
      case "progress": {
        if (/^\d{1,3}$/.test(value)) {
          const parsed = Number(value);
          progress = parsed <= 100 ? parsed : null;
        } else {
          progress = null;
        }
        break;
      }
      case "app":
        app = validStatusApp(value) ? value : null;
        break;
      case "title": {
        const decoded = decodeStatusText(value, 256, 192);
        if (decoded === null) return null;
        title = decoded.length > 0 ? decoded : null;
        break;
      }
      case "msg": {
        const decoded = decodeStatusText(value, 2732, 2048);
        if (decoded === null) return null;
        message = decoded.length > 0 ? decoded : null;
        break;
      }
      default:
        break;
    }
  }
  if (state === null) return null;
  if (state !== "blocked") kind = null;
  if (state !== "working" && state !== "blocked") progress = null;
  const report: ProgramStatusReport = {
    state,
    id,
    kind,
    progress,
    app,
    title,
    message,
  };
  return { kind: "program-status", report };
}

/** Five-state mapping of an OSC 7501 state (`clear` removes records). */
export function programStatusFromState(state: Osc7501State): ProgramStatus | null {
  switch (state) {
    case "idle":
      return "idle";
    case "working":
      return "working";
    case "done":
      return "finished";
    case "blocked":
      return "waiting-on-user";
    case "error":
      return "failed";
    case "clear":
      return null;
  }
}

const PROGRAM_KIND_KEY: Record<StatusKind, TranslationKey> = {
  permission: "program.kind.permission",
  question: "program.kind.question",
  auth: "program.kind.auth",
};

export function programKindKey(kind: StatusKind): TranslationKey {
  return PROGRAM_KIND_KEY[kind];
}

/** Fixed reply to `OSC 7501;?`, terminated the way the query was. */
export function programStatusQueryReply(bel: boolean): string {
  return (
    "\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth" +
    (bel ? "\x07" : "\x1b\\")
  );
}

/** Snapshot of the summary of a session's OSC 7501 records. */
export interface ProgramSummary {
  state: Osc7501State;
  status: ProgramStatus;
  /** Id of the record that won the summary; "" for the root record. */
  id: string;
  app: string | null;
  title: string | null;
  message: string | null;
  kind: StatusKind | null;
  progress: number | null;
}

interface ProgramRecord {
  report: ProgramStatusReport;
  seq: number;
}

const STATE_RANK: Record<Osc7501State, number> = {
  blocked: 4,
  error: 3,
  working: 2,
  done: 1,
  idle: 0,
  clear: 0,
};

/**
 * Record store for OSC 7501 reports (Nex StatusStore semantics): a report
 * replaces the record with its id, ids with `/` form a tree, `clear` removes
 * a record and its children, at most MAX_PROGRAM_RECORDS are kept (oldest
 * update evicted), and the summary picks the most urgent state's newest
 * record.
 */
function sanitizeStatusText(
  value: string | null,
  max: number,
): string | null {
  if (value === null) return null;
  const clean = clipTextEnd(
    sanitizeInlineText(normalizeLookalikeSpaces(value)),
    max,
  ).trim();
  return clean.length > 0 ? clean : null;
}

/**
 * Normalizes a report from any channel (in-band parser or host hook) so
 * untrusted or oversized fields never reach the store: ids outside the
 * grammar fall back to the root record, app/title/message are bounded and
 * sanitized, kind/progress follow their state rules.
 */
export function normalizeProgramReport(
  report: ProgramStatusReport,
): ProgramStatusReport | null {
  const state = report.state;
  // A `clear` that names a record outside the id grammar must not collapse
  // into the empty-id "clear everything" form; host hooks get a no-op.
  if (state === "clear" && report.id.length > 0 && !validStatusId(report.id)) {
    return null;
  }
  const id =
    report.id.length > 0 && validStatusId(report.id) ? report.id : "";
  const kind =
    state === "blocked" &&
    (report.kind === "permission" ||
      report.kind === "question" ||
      report.kind === "auth")
      ? report.kind
      : null;
  const progress =
    (state === "working" || state === "blocked") &&
    report.progress !== null &&
    Number.isFinite(report.progress) &&
    report.progress >= 0 &&
    report.progress <= 100
      ? Math.round(report.progress)
      : null;
  const app =
    report.app !== null && validStatusApp(report.app) ? report.app : null;
  return {
    state,
    id,
    kind,
    progress,
    app,
    title: sanitizeStatusText(report.title, 192),
    message: sanitizeStatusText(report.message, 2048),
  };
}

export class ProgramStatusStore {
  private readonly records = new Map<string, ProgramRecord>();
  private seq = 0;
  /** Counts per state so drop fast paths stay O(1) when empty. */
  private counts: Record<Osc7501State, number> = {
    idle: 0,
    working: 0,
    done: 0,
    blocked: 0,
    error: 0,
    clear: 0,
  };

  get size(): number {
    return this.records.size;
  }

  private forget(key: string): void {
    const existing = this.records.get(key);
    if (existing === undefined) return;
    this.records.delete(key);
    const state = existing.report.state;
    if (this.counts[state] > 0) this.counts[state] -= 1;
  }

  /** Applies one validated report; returns whether the summary may change. */
  apply(input: ProgramStatusReport): boolean {
    const report = normalizeProgramReport(input);
    if (report === null) return false;
    const id = report.id;
    if (report.state === "clear") {
      if (id.length === 0) {
        if (this.records.size === 0) return false;
        this.records.clear();
        this.counts = {
          idle: 0,
          working: 0,
          done: 0,
          blocked: 0,
          error: 0,
          clear: 0,
        };
        return true;
      }
      const prefix = `${id}/`;
      let changed = false;
      for (const key of [...this.records.keys()]) {
        if (key === id || key.startsWith(prefix)) {
          this.forget(key);
          changed = true;
        }
      }
      return changed;
    }
    if (!this.records.has(id) && this.records.size >= MAX_PROGRAM_RECORDS) {
      let oldestKey: string | null = null;
      let oldestSeq = Infinity;
      for (const [key, record] of this.records) {
        if (record.seq < oldestSeq) {
          oldestSeq = record.seq;
          oldestKey = key;
        }
      }
      if (oldestKey !== null) this.forget(oldestKey);
    }
    const previous = this.records.get(id);
    if (previous !== undefined) {
      const state = previous.report.state;
      if (this.counts[state] > 0) this.counts[state] -= 1;
    }
    this.seq += 1;
    this.records.set(id, { report, seq: this.seq });
    this.counts[report.state] += 1;
    return true;
  }

  clear(): boolean {
    if (this.records.size === 0) return false;
    this.records.clear();
    this.counts = {
      idle: 0,
      working: 0,
      done: 0,
      blocked: 0,
      error: 0,
      clear: 0,
    };
    return true;
  }

  /** A new shell prompt ends the working and blocked records. */
  dropWorkingAndBlocked(): boolean {
    if (this.counts.working === 0 && this.counts.blocked === 0) return false;
    return this.dropWhere((state) => state === "working" || state === "blocked");
  }

  /** A person saw the session: its finished records end. */
  dropDone(): boolean {
    if (this.counts.done === 0) return false;
    return this.dropWhere((state) => state === "done");
  }

  private dropWhere(predicate: (state: Osc7501State) => boolean): boolean {
    let changed = false;
    for (const [key, record] of [...this.records]) {
      if (predicate(record.report.state)) {
        this.forget(key);
        changed = true;
      }
    }
    return changed;
  }

  /** The program a record belongs to: its own app, else the nearest ancestor's. */
  effectiveApp(id: string): string | null {
    let path = id;
    for (;;) {
      const own = this.records.get(path)?.report.app ?? null;
      if (own !== null) return own;
      const slash = path.lastIndexOf("/");
      if (slash === -1) {
        if (path.length === 0) return null;
        path = "";
      } else {
        path = path.slice(0, slash);
      }
    }
  }

  /** Most urgent state's newest record; null when no records exist. */
  summary(): ProgramSummary | null {
    if (this.records.size === 0) return null;
    let bestRank = -1;
    for (const record of this.records.values()) {
      const rank = STATE_RANK[record.report.state];
      if (rank > bestRank) bestRank = rank;
    }
    let newest: ProgramRecord | null = null;
    for (const record of this.records.values()) {
      if (STATE_RANK[record.report.state] !== bestRank) continue;
      if (newest === null || record.seq > newest.seq) newest = record;
    }
    const report = newest!.report;
    return {
      state: report.state,
      status: programStatusFromState(report.state) ?? "idle",
      id: report.id,
      app: this.effectiveApp(report.id),
      title: report.title,
      message: report.message,
      kind: report.kind,
      progress: report.progress,
    };
  }
}

// ---- Protocol events ----

export type ProtocolEvent =
  | { kind: "progress"; progress: BlockProgress | null }
  | { kind: "status"; status: ProgramStatus; action: string }
  | {
      kind: "agent-status";
      agentId: AgentId;
      status: ProgramStatus;
      action: string;
    }
  | { kind: "agent-step"; kindOfStep: AgentStepKind; text: string }
  | { kind: "agent-ask"; command: string; inBand?: boolean }
  | { kind: "agent-tokens"; count: number }
  | { kind: "program-status"; report: ProgramStatusReport }
  | { kind: "program-status-query"; bel: boolean };

/** Parses OSC `9;4;<state>[;<percent>]` (Windows Terminal style progress). */
export function parseOsc94(payload: string): ProtocolEvent | null {
  if (!payload.startsWith("9;4;")) return null;
  const parts = payload.split(";");
  const state = parts[2] ?? "";
  if (state === "0") return { kind: "progress", progress: null };
  let mapped: BlockProgressState;
  switch (state) {
    case "1":
      mapped = "normal";
      break;
    case "2":
      mapped = "error";
      break;
    case "3":
      mapped = "indeterminate";
      break;
    case "4":
      mapped = "warning";
      break;
    default:
      return null;
  }
  if (mapped === "indeterminate") {
    return { kind: "progress", progress: { state: mapped, value: null } };
  }
  const raw = parts[3] ?? "";
  if (!/^\d{1,3}$/.test(raw)) {
    return { kind: "progress", progress: { state: mapped, value: null } };
  }
  const value = Math.max(0, Math.min(100, Number(raw)));
  return { kind: "progress", progress: { state: mapped, value } };
}

/** Parses `1337;Scanline;<verb>;...` emitted by an agent integration. */
export function parseScanlineProtocol(payload: string): ProtocolEvent | null {
  if (!payload.startsWith("1337;Scanline;")) return null;
  const parts = payload.slice("1337;Scanline;".length).split(";");
  const verb = parts[0];
  switch (verb) {
    case "status": {
      const status = parseProgramStatus(parts[1] ?? "");
      if (status === null) return null;
      const action = clipActionText(parts.slice(2).join(";"));
      return { kind: "status", status, action };
    }
    case "agent": {
      const agentId = agentIdForName(parts[1] ?? "");
      if (agentId === null) return null;
      const status = parseProgramStatus(parts[2] ?? "");
      if (status === null) return null;
      const action = clipActionText(parts.slice(3).join(";"));
      return { kind: "agent-status", agentId, status, action };
    }
    case "step": {
      const kindOfStep = parts[1];
      if (kindOfStep !== "done" && kindOfStep !== "note") return null;
      const text = clipStepText(parts.slice(2).join(";"));
      if (text.length === 0) return null;
      return { kind: "agent-step", kindOfStep, text };
    }
    case "ask": {
      const command = parts.slice(1).join(";").trim();
      if (command.length === 0) return null;
      return { kind: "agent-ask", command };
    }
    case "tokens": {
      const raw = parts[1] ?? "";
      if (!/^\d{1,10}$/.test(raw)) return null;
      const count = Number(raw);
      if (!Number.isFinite(count) || count <= 0) return null;
      return { kind: "agent-tokens", count: Math.min(count, MAX_AGENT_TOKENS) };
    }
    default:
      return null;
  }
}

/** Compact token count for the radar footer (`41.2k`, `1.2M`, `850`). */
export function formatTokens(count: number): string {
  const value = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(1)}k`;
  return `${(value / 1_000_000).toFixed(1)}M`;
}

/** Local calendar day key (`YYYY-MM-DD`) used to reset the daily token sum. */
export function localDayKey(at: number): string {
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
