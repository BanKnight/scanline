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

import { clipTextEnd, sanitizeInlineText } from "./safeText";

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
  | { kind: "agent-tokens"; count: number };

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
