/**
 * Business namespace services exposed through the public extension API (M4
 * feature 29, ADR 0002 §1/§3).
 *
 * Every operation checks `owner + capability + resource` against the host
 * authorization policy (default deny, audited) before touching host state.
 * Values crossing into extension code are bounded copies with control and
 * invisible characters stripped; providers stay host-owned and are never
 * exposed directly.
 */

import {
  AuthorizationKernel,
  type AuthorizationContext,
} from "./authorization";
import { KernelError } from "./registry";
import {
  MAX_TUNNEL_HOST_CHARS,
  validCanonicalTunnelHost,
} from "./tunnelHost";
import {
  clipTextEnd,
  CONTROL_OR_INVISIBLE_BODY_SOURCE,
  hasControlOrInvisible,
  hasWriteUnsafe,
  INVISIBLE_BODY_SOURCE,
  UNICODE_SPACE_BODY_SOURCE,
  WRITE_UNSAFE_CHAR,
} from "./safeChars";

export const NAMESPACE_LIMITS = {
  sessions: 32,
  blocks: 50,
  rules: 200,
  audit: 200,
  auditDefault: 50,
  idChars: 64,
  sessionIdChars: 64,
  titleChars: 160,
  commandChars: 1024,
  // Raw terminal write text: every char can expand to at most 2 visible
  // escape chars, so 256 chars keeps the full preview within the 512-char
  // audit command bound (the prompt and audit always show the whole payload).
  writeChars: 256,
  outputChars: 4096,
  patternChars: 200,
  detailChars: 160,
  auditCommandChars: 512,
  plugins: 32,
  modelChars: 128,
  platformChars: 32,
  transportNameChars: 64,
  transportHostChars: MAX_TUNNEL_HOST_CHARS,
  aiTimeoutMin: 1_000,
  aiTimeoutMax: 120_000,
  aiTimeoutDefault: 20_000,
} as const;

export interface HostSessionSummary {
  id: string;
  title: string;
  status: string;
  cols: number;
  rows: number;
}

export interface HostBlockSnapshot {
  id: number;
  state: string;
  exitCode: number | null;
  command: string;
  output: string;
  startedAt: number;
  endedAt: number | null;
}

export interface HostTrustRule {
  id: string;
  pattern: string;
  scope: string;
  origin: string;
  createdAt: number;
  lastHitAt: number | null;
  hits: number;
  workspaceId?: string;
}

export interface HostAuditEvent {
  id: string;
  at: number;
  kind: string;
  blockId: number | null;
  command?: string;
  decision?: string;
  source?: string;
  actor?: string;
  ruleId?: string;
  rulePattern?: string;
  /** Tunnel rule request fields (`transports.requestRule`). */
  scope?: string;
  hostId?: string;
  ruleName?: string;
  detail?: string;
  channel?: string;
  host?: string;
  hostPort?: number;
  algorithm?: string;
  fingerprint?: string;
  previousFingerprint?: string;
  hostKeyDecision?: string;
}

/** AI configuration state visible to extensions; never includes endpoints or keys. */
export interface HostAiStatus {
  provider: string | null;
  model: string | null;
  ghostCompletion: boolean;
  explain: boolean;
  timeoutMs: number;
}

/** Transport availability summary; no connection details or credentials. */
export interface HostTransportStatus {
  kind: "pty" | "web";
  platform: string;
  remote: boolean;
}

export type HostTransportRuleKind = "local" | "remote" | "dynamic";

/** Tunnel rule draft requested by an extension; never saved before consent. */
export interface HostTransportRuleDraft {
  name: string;
  kind: HostTransportRuleKind;
  bindHost: string;
  bindPort: string | number;
  targetHost: string;
  targetPort: string | number;
}

/**
 * Outcome of an extension-originated tunnel rule request: `pending` means
 * the host confirmation overlay opened (the rule is written to the vault
 * only after the user approves); `refused` means busy overlays, an
 * unavailable vault/host, an invalid or conflicting rule or a missing host
 * provider rejected it. Tunnel rules are never allowlisted.
 */
export type HostTransportRuleOutcome = "pending" | "refused";

export interface HostTransportRuleRequest {
  owner: string;
  /** Target host id; empty string = the global tunnel rule library. */
  hostId: string;
  draft: HostTransportRuleDraft;
  /** Optional task label shown in the confirmation overlay and audit detail. */
  task: string;
  /** True when the task label was clipped to the 160-char bound. */
  taskTruncated: boolean;
}

/** Host runtime summary for the focused terminal view. */
export interface HostTerminalStatus {
  focusedSession: string | null;
  approvalPending: boolean;
}

/**
 * Outcome of an extension-originated execution request routed through the
 * host trust gate: `allowed` ran immediately via an allowlist rule,
 * `pending` opened the approval overlay, `refused` was rejected before or at
 * the gate (busy shell, unsafe command, overlay conflict, unknown session).
 */
export type HostExecOutcome = "allowed" | "pending" | "refused";

export interface HostExecRequest {
  owner: string;
  sessionId: string;
  command: string;
  /** Optional task label shown in the approval overlay and audit detail. */
  task: string;
}

export interface HostBlockRerunRequest {
  owner: string;
  sessionId: string;
  blockId: number;
}

/**
 * Outcome of an extension-originated block deletion request: `pending` means
 * the host confirmation overlay opened (the block is not deleted until the
 * user approves); `refused` means busy overlays, invalid input or a missing
 * host provider rejected it. Block deletion is never allowlisted.
 */
export type HostBlockDeleteOutcome = "pending" | "refused";

export interface HostBlockDeleteRequest {
  owner: string;
  sessionId: string;
  blockId: number;
  /** Optional task label shown in the confirmation overlay and audit detail. */
  task: string;
}

/**
 * Outcome of an extension-originated AI explanation request: `pending` means
 * the host confirmation overlay opened (no provider request is sent until the
 * user approves); `refused` means busy overlays, an unavailable AI
 * configuration, an invalid/missing block or a missing host provider rejected
 * it. The extension never sees the endpoint, API key or request target.
 */
export type HostAiExplainOutcome = "pending" | "refused";

export interface HostAiExplainRequest {
  owner: string;
  sessionId: string;
  blockId: number;
  /** Optional task label shown in the confirmation overlay and audit detail. */
  task: string;
  /** True when the task label was clipped to the 160-char bound. */
  taskTruncated: boolean;
}

/**
 * Outcome of an extension-originated trust rule write request: `pending` means
 * the confirmation overlay opened for the user (the rule is not written until
 * they approve); `refused` means busy overlays, invalid/duplicate rules or a
 * missing host provider rejected it.
 */
export type HostTrustRuleOutcome = "pending" | "refused";

export interface HostTrustRuleRequest {
  owner: string;
  pattern: string;
  scope: "global" | "terminal";
}

export interface HostTrustRuleRemovalRequest {
  owner: string;
  ruleId: string;
}

/**
 * Outcome of an extension-originated raw terminal write request: `pending`
 * means the host confirmation overlay opened (nothing is written until the
 * user approves); `refused` means busy overlays, invalid input or a missing
 * host provider rejected it. Raw terminal input is never allowlisted.
 */
export type HostTerminalWriteOutcome = "pending" | "refused";

export interface HostTerminalWriteRequest {
  owner: string;
  sessionId: string;
  /** Validated printable text; `\t`, `\n` and `\r` are allowed. */
  text: string;
  task: string;
}

/**
 * Outcome of an extension-originated session close request: `pending` means
 * the host confirmation overlay opened (the session stays open until the user
 * approves); `refused` means busy overlays, an unknown session or a missing
 * host provider rejected it.
 */
export type HostSessionCloseOutcome = "pending" | "refused";

export interface HostSessionCloseRequest {
  owner: string;
  sessionId: string;
  /** Optional task label shown in the confirmation overlay and audit detail. */
  task: string;
}

/** Kernel owner summary exposed through the read-only plugins namespace. */
export interface HostPluginInfo {
  id: string;
  trusted: boolean;
  commands: number;
  ui: number;
  diagnostics: number;
}

/** Host-owned data source wired by the workspace (or a test fixture). */
export interface HostNamespaceProvider {
  listSessions(): HostSessionSummary[];
  /** `undefined` means the session id is unknown. */
  readBlocks(sessionId: string, limit: number): HostBlockSnapshot[] | undefined;
  listTrustRules?(): HostTrustRule[];
  /** Newest-first trust audit events; the host applies the cap. */
  readTrustAudit?(limit: number): HostAuditEvent[];
  readAiStatus?(): HostAiStatus;
  readTransportStatus?(): HostTransportStatus;
  readTerminalStatus?(): HostTerminalStatus;
  listPlugins?(): HostPluginInfo[];
  /** Open a new terminal session/tab for the extension; returns its id or null. */
  openSession?(): string | null;
  /** Ask the user to confirm closing a session; never closes directly. */
  requestSessionClose?(request: HostSessionCloseRequest): HostSessionCloseOutcome;
  /** Route an extension command through approval + allowlist + trust audit. */
  requestExec?(request: HostExecRequest): HostExecOutcome;
  /** Re-run an existing block's command through the same trust gate. */
  requestBlockRerun?(request: HostBlockRerunRequest): HostExecOutcome;
  /** Ask the user to confirm deleting one finished block; never deletes directly. */
  requestBlockDelete?(request: HostBlockDeleteRequest): HostBlockDeleteOutcome;
  /** Ask the user to confirm saving one tunnel rule; never writes the vault directly. */
  requestTransportRule?(request: HostTransportRuleRequest): HostTransportRuleOutcome;
  /** Ask the user to confirm sending one finished block to the configured AI provider. */
  requestAiExplain?(request: HostAiExplainRequest): HostAiExplainOutcome;
  /** Ask the user to confirm adding an allowlist rule; never writes directly. */
  requestTrustRule?(request: HostTrustRuleRequest): HostTrustRuleOutcome;
  /** Ask the user to confirm removing one rule; never writes directly. */
  requestTrustRuleRemoval?(
    request: HostTrustRuleRemovalRequest,
  ): HostTrustRuleOutcome;
  /** Ask the user to confirm writing raw text into a session; never writes directly. */
  requestTerminalWrite?(request: HostTerminalWriteRequest): HostTerminalWriteOutcome;
}

export const DEFAULT_AI_STATUS: Readonly<HostAiStatus> = {
  provider: null,
  model: null,
  ghostCompletion: false,
  explain: false,
  timeoutMs: NAMESPACE_LIMITS.aiTimeoutDefault,
};

export const DEFAULT_TRANSPORT_STATUS: Readonly<HostTransportStatus> = {
  kind: "web",
  platform: "unknown",
  remote: false,
};

export const DEFAULT_TERMINAL_STATUS: Readonly<HostTerminalStatus> = {
  focusedSession: null,
  approvalPending: false,
};

export const EMPTY_NAMESPACE_PROVIDER: HostNamespaceProvider = {
  listSessions: () => [],
  readBlocks: () => undefined,
  listTrustRules: () => [],
  readTrustAudit: () => [],
  readAiStatus: () => ({ ...DEFAULT_AI_STATUS }),
  readTransportStatus: () => ({ ...DEFAULT_TRANSPORT_STATUS }),
  readTerminalStatus: () => ({ ...DEFAULT_TERMINAL_STATUS }),
  listPlugins: () => [],
};

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// Shared character-safety set (kernel/safeChars): every value crossing into
// extension code is cleaned with the same invisible/format ranges that gate
// raw terminal writes and AI prompt payloads.
const INVISIBLE = new RegExp(`[${CONTROL_OR_INVISIBLE_BODY_SOURCE}]`, "gu");
const INVISIBLE_KEEP_LINES = new RegExp(
  `[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f-\\u009f${INVISIBLE_BODY_SOURCE}]`,
  "gu",
);
const BLOCK_STATES = new Set(["prompt", "command", "running", "done"]);
const SESSION_STATES = new Set(["starting", "running", "exited", "failed"]);
const RULE_SCOPES = new Set(["global", "terminal"]);
const RULE_ORIGINS = new Set(["approval", "manual"]);
const AUDIT_KINDS = new Set(["approval", "rule-hit", "deny", "ai", "host-key"]);
const AUDIT_DECISIONS = new Set(["allow", "allowlist", "remove", "deny"]);
const AUDIT_SOURCES = new Set(["agent", "plugin", "ai"]);
const HOST_KEY_DECISIONS = new Set(["accept", "remember", "update", "reject"]);
const AI_PROVIDERS = new Set(["ollama", "openai", "anthropic"]);
const TRANSPORT_KINDS = new Set(["pty", "web"]);
const TRANSPORT_RULE_KINDS = new Set(["local", "remote", "dynamic"]);
const TRANSPORT_PLATFORMS = new Set([
  "linux",
  "windows",
  "macos",
  "web",
  "android",
  "ios",
  "unknown",
]);
const MAX_COUNTER = 1_000_000_000;

const WRITE_UNSAFE_ALL = new RegExp(WRITE_UNSAFE_CHAR.source, "gu");
// Space separators in WRITE_UNSAFE_CHAR collapse to a plain space first so
// cleaning keeps word boundaries (e.g. full-width spaces in CJK text).
const UNICODE_SPACES = new RegExp(`[${UNICODE_SPACE_BODY_SOURCE}]`, "g");
const AUDIT_CONTROL_OR_INVISIBLE = new RegExp(
  `[${CONTROL_OR_INVISIBLE_BODY_SOURCE}]`,
  "gu",
);

function cleanLineBounded(
  text: string,
  max: number,
): { text: string; truncated: boolean } {
  const clean = text
    .replace(INVISIBLE, "")
    .replace(UNICODE_SPACES, " ")
    .replace(WRITE_UNSAFE_ALL, "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return { text: clean, truncated: false };
  return { text: clipTextEnd(clean, max), truncated: true };
}

function cleanLine(text: string, max: number): string {
  return cleanLineBounded(text, max).text;
}

function cleanOutput(text: string, max: number): string {
  return clipTextEnd(
    text
      .replace(/\r\n|\r/g, "\n")
      .replace(UNICODE_SPACES, " ")
      .replace(INVISIBLE_KEEP_LINES, ""),
    max,
  );
}

/** Same audit-command canonicalization as the trust store (edge blanks kept, `…` marker). */
function cleanAuditCommand(text: string, max: number): string {
  const clean = text
    .replace(AUDIT_CONTROL_OR_INVISIBLE, "")
    .replace(UNICODE_SPACES, " ");
  if (clean.length === 0) return "";
  if (clean.length <= max) return clean;
  return `${clipTextEnd(clean, Math.max(0, max - 1))}…`;
}

/** Strips invisible controls and collapses line breaks to spaces. */
function cleanPattern(text: string, max: number): string {
  return clipTextEnd(
    text.replace(/\r\n|\r|\n/g, " ").replace(INVISIBLE, ""),
    max,
  );
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function denied(capability: string): KernelError {
  return new KernelError("ERR_KERNEL_DENIED", `${capability} denied`);
}

export class NamespaceHost {
  private readonly authorization: AuthorizationKernel;
  private readonly provider: HostNamespaceProvider;

  constructor(
    authorization: AuthorizationKernel,
    provider: HostNamespaceProvider = EMPTY_NAMESPACE_PROVIDER,
  ) {
    this.authorization = authorization;
    this.provider = provider;
  }

  /** Authorized, bounded session summaries for extensions. */
  sessionsList(owner: string): HostSessionSummary[] {
    this.require(owner, "sessions.read");
    let raw: HostSessionSummary[];
    try {
      raw = this.provider.listSessions();
    } catch {
      raw = [];
    }
    const result: HostSessionSummary[] = [];
    const seen = new Set<string>();
    for (const entry of raw) {
      if (result.length >= NAMESPACE_LIMITS.sessions) break;
      if (typeof entry !== "object" || entry === null) continue;
      if (typeof entry.id !== "string" || !SESSION_ID.test(entry.id)) continue;
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      const title = typeof entry.title === "string"
        ? cleanLine(entry.title, NAMESPACE_LIMITS.titleChars)
        : "";
      const status =
        typeof entry.status === "string" && SESSION_STATES.has(entry.status)
          ? entry.status
          : "starting";
      result.push({
        id: entry.id,
        title,
        status,
        cols: clampInt(entry.cols, 80, 1, 10000),
        rows: clampInt(entry.rows, 24, 1, 10000),
      });
    }
    return result;
  }

  /**
   * Opens a new terminal session for an extension. Requires `sessions.write`
   * on the `workspace` resource (default deny, audited); returns the new
   * session id, or null when the host refused (busy overlay, no provider).
   * Only a validated session id ever crosses back to the extension.
   */
  sessionsCreate(owner: string): string | null {
    this.require(owner, "sessions.write", "workspace");
    let id: unknown;
    try {
      id = this.provider.openSession?.();
    } catch {
      id = undefined;
    }
    if (
      typeof id !== "string" ||
      id.length === 0 ||
      id.length > NAMESPACE_LIMITS.sessionIdChars ||
      !SESSION_ID.test(id)
    ) {
      return null;
    }
    return id;
  }

  /**
   * Requests closing one session. Requires `sessions.write` for the session
   * resource (default deny, audited); the provider only opens a confirmation
   * overlay and returns `pending`, and the host closes the session only after
   * the user approves. Provider failures settle as `refused`.
   */
  sessionsClose(
    owner: string,
    sessionId: string,
    task: string = "",
  ): HostSessionCloseOutcome {
    this.requireSessionId(sessionId);
    const context: AuthorizationContext = { session: sessionId };
    this.require(owner, "sessions.write", `session:${sessionId}`, context);
    const label = typeof task === "string"
      ? cleanLine(task, NAMESPACE_LIMITS.detailChars)
      : "";
    let outcome: unknown;
    try {
      outcome = this.provider.requestSessionClose?.({
        owner,
        sessionId,
        task: label,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "pending" ? "pending" : "refused";
  }

  /** Authorized recent blocks of one session, bounded and text-sanitized. */
  blocksRecent(
    owner: string,
    sessionId: string,
    limit: number = 20,
  ): HostBlockSnapshot[] {
    if (
      typeof sessionId !== "string" ||
      sessionId.length === 0 ||
      sessionId.length > NAMESPACE_LIMITS.sessionIdChars ||
      !SESSION_ID.test(sessionId)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid session id: ${String(sessionId)}`,
      );
    }
    const cap = clampInt(limit, 20, 1, NAMESPACE_LIMITS.blocks);
    const context: AuthorizationContext = { session: sessionId };
    this.require(owner, "blocks.read", `session:${sessionId}`, context);
    let raw: HostBlockSnapshot[] | undefined;
    try {
      raw = this.provider.readBlocks(sessionId, cap);
    } catch {
      raw = undefined;
    }
    if (!Array.isArray(raw)) return [];
    const result: HostBlockSnapshot[] = [];
    for (const entry of raw) {
      if (result.length >= cap) break;
      if (typeof entry !== "object" || entry === null) continue;
      if (
        typeof entry.id !== "number" ||
        !Number.isFinite(entry.id) ||
        !BLOCK_STATES.has(entry.state)
      ) {
        continue;
      }
      const exitCode =
        entry.exitCode === null
          ? null
          : clampInt(entry.exitCode, 0, 0, 255);
      result.push({
        id: Math.trunc(entry.id),
        state: entry.state,
        exitCode,
        command:
          typeof entry.command === "string"
            ? cleanLine(entry.command, NAMESPACE_LIMITS.commandChars)
            : "",
        output:
          typeof entry.output === "string"
            ? cleanOutput(entry.output, NAMESPACE_LIMITS.outputChars)
            : "",
        startedAt: clampInt(entry.startedAt, 0, 0, Number.MAX_SAFE_INTEGER),
        endedAt:
          entry.endedAt === null
            ? null
            : clampInt(entry.endedAt, 0, 0, Number.MAX_SAFE_INTEGER),
      });
    }
    return result;
  }

  /** Authorized, bounded trust allowlist rules. */
  trustRules(owner: string): HostTrustRule[] {
    this.require(owner, "trust.rules");
    let raw: HostTrustRule[];
    try {
      raw = this.provider.listTrustRules?.() ?? [];
    } catch {
      raw = [];
    }
    if (!Array.isArray(raw)) return [];
    const result: HostTrustRule[] = [];
    const seen = new Set<string>();
    for (const entry of raw) {
      if (result.length >= NAMESPACE_LIMITS.rules) break;
      if (typeof entry !== "object" || entry === null) continue;
      const id = typeof entry.id === "string"
        ? cleanLine(entry.id, NAMESPACE_LIMITS.idChars)
        : "";
      if (id.length === 0 || seen.has(id)) continue;
      if (typeof entry.pattern !== "string") continue;
      if (typeof entry.scope !== "string" || !RULE_SCOPES.has(entry.scope)) continue;
      if (typeof entry.origin !== "string" || !RULE_ORIGINS.has(entry.origin)) continue;
      seen.add(id);
      const next: HostTrustRule = {
        id,
        pattern: cleanPattern(entry.pattern, NAMESPACE_LIMITS.patternChars),
        scope: entry.scope,
        origin: entry.origin,
        createdAt: clampInt(
          entry.createdAt,
          0,
          0,
          Number.MAX_SAFE_INTEGER,
        ),
        lastHitAt:
          entry.lastHitAt === null
            ? null
            : clampInt(entry.lastHitAt, 0, 0, Number.MAX_SAFE_INTEGER),
        hits: clampInt(entry.hits, 0, 0, MAX_COUNTER),
      };
      if (typeof entry.workspaceId === "string") {
        const workspaceId = cleanLine(entry.workspaceId, NAMESPACE_LIMITS.idChars);
        if (workspaceId.length > 0) next.workspaceId = workspaceId;
      }
      result.push(next);
    }
    return result;
  }

  /** Authorized, newest-first copy of trust audit events. */
  auditRecent(owner: string, limit: number = NAMESPACE_LIMITS.auditDefault): HostAuditEvent[] {
    const cap = clampInt(limit, NAMESPACE_LIMITS.auditDefault, 1, NAMESPACE_LIMITS.audit);
    this.require(owner, "audit.read");
    let raw: HostAuditEvent[];
    try {
      raw = this.provider.readTrustAudit?.(cap) ?? [];
    } catch {
      raw = [];
    }
    if (!Array.isArray(raw)) return [];
    const result: HostAuditEvent[] = [];
    const seen = new Set<string>();
    for (const entry of raw) {
      if (result.length >= cap) break;
      if (typeof entry !== "object" || entry === null) continue;
      const id = typeof entry.id === "string"
        ? cleanLine(entry.id, NAMESPACE_LIMITS.idChars)
        : "";
      if (id.length === 0 || seen.has(id)) continue;
      if (typeof entry.kind !== "string" || !AUDIT_KINDS.has(entry.kind)) continue;
      seen.add(id);
      const next: HostAuditEvent = {
        id,
        at: clampInt(entry.at, 0, 0, Number.MAX_SAFE_INTEGER),
        kind: entry.kind,
        blockId:
          typeof entry.blockId === "number" && Number.isFinite(entry.blockId)
            ? clampInt(entry.blockId, 0, 0, Number.MAX_SAFE_INTEGER)
            : null,
      };
      if (typeof entry.command === "string") {
        const command = cleanAuditCommand(
          entry.command,
          NAMESPACE_LIMITS.auditCommandChars,
        );
        if (command.length > 0) next.command = command;
      }
      if (typeof entry.decision === "string" && AUDIT_DECISIONS.has(entry.decision)) {
        next.decision = entry.decision;
      }
      if (typeof entry.source === "string" && AUDIT_SOURCES.has(entry.source)) {
        next.source = entry.source;
      }
      if (typeof entry.actor === "string") {
        next.actor = cleanLine(entry.actor, NAMESPACE_LIMITS.detailChars);
      }
      if (typeof entry.ruleId === "string") {
        next.ruleId = cleanLine(entry.ruleId, NAMESPACE_LIMITS.idChars);
      }
      if (typeof entry.rulePattern === "string") {
        next.rulePattern = cleanPattern(
          entry.rulePattern,
          NAMESPACE_LIMITS.patternChars,
        );
      }
      if (entry.scope === "global" || entry.scope === "host") {
        next.scope = entry.scope;
      }
      if (typeof entry.hostId === "string") {
        const hostId = cleanLine(entry.hostId, NAMESPACE_LIMITS.idChars);
        if (hostId.length > 0) next.hostId = hostId;
      }
      if (typeof entry.ruleName === "string") {
        const ruleName = cleanLine(
          entry.ruleName,
          NAMESPACE_LIMITS.transportNameChars,
        );
        if (ruleName.length > 0) next.ruleName = ruleName;
      }
      if (typeof entry.detail === "string") {
        next.detail = cleanLine(entry.detail, NAMESPACE_LIMITS.detailChars);
      }
      if (entry.channel === "in-band") next.channel = "in-band";
      if (typeof entry.host === "string") {
        next.host = cleanLine(entry.host, NAMESPACE_LIMITS.detailChars);
      }
      if (
        typeof entry.hostPort === "number" &&
        Number.isInteger(entry.hostPort) &&
        entry.hostPort >= 1 &&
        entry.hostPort <= 65535
      ) {
        next.hostPort = entry.hostPort;
      }
      if (typeof entry.algorithm === "string") {
        next.algorithm = cleanLine(entry.algorithm, NAMESPACE_LIMITS.idChars);
      }
      if (typeof entry.fingerprint === "string") {
        next.fingerprint = cleanLine(entry.fingerprint, 128);
      }
      if (typeof entry.previousFingerprint === "string") {
        next.previousFingerprint = cleanLine(entry.previousFingerprint, 128);
      }
      if (
        typeof entry.hostKeyDecision === "string" &&
        HOST_KEY_DECISIONS.has(entry.hostKeyDecision)
      ) {
        next.hostKeyDecision = entry.hostKeyDecision;
      }
      result.push(next);
    }
    return result;
  }

  /** Authorized AI configuration summary (no endpoint or key metadata). */
  aiStatus(owner: string): HostAiStatus {
    this.require(owner, "ai.read");
    let raw: HostAiStatus | undefined;
    try {
      raw = this.provider.readAiStatus?.();
    } catch {
      raw = undefined;
    }
    if (typeof raw !== "object" || raw === null) return { ...DEFAULT_AI_STATUS };
    const provider =
      typeof raw.provider === "string" && AI_PROVIDERS.has(raw.provider)
        ? raw.provider
        : null;
    const model =
      typeof raw.model === "string"
        ? cleanLine(raw.model, NAMESPACE_LIMITS.modelChars)
        : "";
    return {
      provider,
      model: model.length > 0 ? model : null,
      ghostCompletion: raw.ghostCompletion === true,
      explain: raw.explain === true,
      timeoutMs: clampInt(
        raw.timeoutMs,
        NAMESPACE_LIMITS.aiTimeoutDefault,
        NAMESPACE_LIMITS.aiTimeoutMin,
        NAMESPACE_LIMITS.aiTimeoutMax,
      ),
    };
  }

  /** Authorized transport summary (local PTY vs. web placeholder). */
  transportStatus(owner: string): HostTransportStatus {
    this.require(owner, "transports.read");
    let raw: HostTransportStatus | undefined;
    try {
      raw = this.provider.readTransportStatus?.();
    } catch {
      raw = undefined;
    }
    if (typeof raw !== "object" || raw === null) {
      return { ...DEFAULT_TRANSPORT_STATUS };
    }
    return {
      kind:
        typeof raw.kind === "string" && TRANSPORT_KINDS.has(raw.kind)
          ? raw.kind
          : DEFAULT_TRANSPORT_STATUS.kind,
      platform:
        typeof raw.platform === "string" && TRANSPORT_PLATFORMS.has(raw.platform)
          ? raw.platform
          : DEFAULT_TRANSPORT_STATUS.platform,
      remote: raw.remote === true,
    };
  }

  /**
   * Requests saving one tunnel rule from an extension. Requires
   * `transports.write` for the target resource (`scope:global` for the
   * global library, `host:<id>` for a host-scoped rule; default deny,
   * audited). The provider only opens the host confirmation overlay and
   * returns `pending`, so the extension never writes the vault directly and
   * tunnel rules are never allowlisted. The host id and draft shape/chars
   * are validated here; missing hosts, unavailable tunnel support, conflicts
   * and provider failures settle as `refused`.
   */
  transportsRequestRule(
    owner: string,
    hostId: string,
    draft: HostTransportRuleDraft,
    task: string = "",
  ): HostTransportRuleOutcome {
    if (typeof hostId !== "string") {
      throw new KernelError("ERR_KERNEL_INVALID", "host id must be a string");
    }
    // The host id shapes the authorization resource, so validate its format
    // before the policy check (same order as `requireSessionId` in the
    // terminals/blocks/ai namespaces); malformed ids fail without touching
    // host state and without opening an overlay.
    if (
      hostId !== "" &&
      (hostId.length > NAMESPACE_LIMITS.idChars || !SESSION_ID.test(hostId))
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        "host id must be a printable id within limits",
      );
    }
    // Authorize before validating the draft so even malformed probes by an
    // ungranted owner leave an audited deny decision.
    this.require(
      owner,
      "transports.write",
      hostId === "" ? "scope:global" : `host:${hostId}`,
    );
    const clean = this.cleanTransportRuleDraft(draft);
    const label = typeof task === "string"
      ? cleanLineBounded(task, NAMESPACE_LIMITS.detailChars)
      : { text: "", truncated: false };
    let outcome: unknown;
    try {
      outcome = this.provider.requestTransportRule?.({
        owner,
        hostId,
        draft: clean,
        task: label.text,
        taskTruncated: label.truncated,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "pending" ? "pending" : "refused";
  }

  private cleanTransportRuleDraft(draft: unknown): HostTransportRuleDraft {
    if (typeof draft !== "object" || draft === null || Array.isArray(draft)) {
      throw new KernelError("ERR_KERNEL_INVALID", "rule draft must be an object");
    }
    const raw = draft as Record<string, unknown>;
    if (
      typeof raw.name !== "string" ||
      typeof raw.kind !== "string" ||
      typeof raw.bindHost !== "string" ||
      typeof raw.targetHost !== "string"
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        "rule draft fields must have valid types",
      );
    }
    const name = raw.name.trim();
    if (
      name.length === 0 ||
      name.length > NAMESPACE_LIMITS.transportNameChars ||
      hasControlOrInvisible(name) ||
      hasWriteUnsafe(name)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        "rule name must be a single-line printable string within limits",
      );
    }
    if (!TRANSPORT_RULE_KINDS.has(raw.kind)) {
      throw new KernelError("ERR_KERNEL_INVALID", "invalid tunnel rule kind");
    }
    const bindHost = raw.bindHost.trim();
    const targetHost = raw.targetHost.trim();
    for (const host of [bindHost, targetHost]) {
      if (
        host.length > NAMESPACE_LIMITS.transportHostChars ||
        hasControlOrInvisible(host) ||
        hasWriteUnsafe(host) ||
        (host.length > 0 && !validCanonicalTunnelHost(host))
      ) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          "rule host must be a single-line printable string within limits",
        );
      }
    }
    const bindPort = this.cleanTransportRulePort(raw.bindPort);
    const targetPort = this.cleanTransportRulePort(raw.targetPort);
    return {
      name,
      kind: raw.kind as HostTransportRuleKind,
      bindHost,
      bindPort,
      targetHost,
      targetPort,
    };
  }

  private cleanTransportRulePort(value: unknown): string {
    if (typeof value === "number") {
      if (!Number.isInteger(value) || value < 0 || value > 65535) {
        throw new KernelError("ERR_KERNEL_INVALID", "invalid rule port");
      }
      return String(value);
    }
    if (typeof value !== "string") {
      throw new KernelError("ERR_KERNEL_INVALID", "rule port must be a string or number");
    }
    const trimmed = value.trim();
    if (trimmed.length > 0 && !/^\d{1,5}$/.test(trimmed)) {
      throw new KernelError("ERR_KERNEL_INVALID", "invalid rule port");
    }
    if (trimmed.length > 0 && Number(trimmed) > 65535) {
      throw new KernelError("ERR_KERNEL_INVALID", "invalid rule port");
    }
    return trimmed;
  }

  /** Authorized terminal view status: focused session and approval gate. */
  terminalStatus(owner: string): HostTerminalStatus {
    this.require(owner, "terminals.read");
    let raw: HostTerminalStatus | undefined;
    try {
      raw = this.provider.readTerminalStatus?.();
    } catch {
      raw = undefined;
    }
    if (typeof raw !== "object" || raw === null) {
      return { ...DEFAULT_TERMINAL_STATUS };
    }
    return {
      focusedSession:
        typeof raw.focusedSession === "string" &&
        SESSION_ID.test(raw.focusedSession)
          ? raw.focusedSession
          : null,
      approvalPending: raw.approvalPending === true,
    };
  }

  /**
   * Requests execution of a single-line command in one live session. The
   * host authorization policy must allow `terminals.exec` for the session
   * resource (default deny, audited); the command then enters the host trust
   * gate like an agent request: an allowlist rule runs it and records a
   * `rule-hit` audit event attributed to `plugin:<owner>`, otherwise the
   * approval overlay opens and the outcome is settled by the user (audit
   * `approval` / `deny`). Never writes raw PTY bytes and never bypasses the
   * gate; `refused` covers busy prompts, overlay conflicts and unsafe input.
   */
  terminalsExec(
    owner: string,
    sessionId: string,
    command: string,
    task: string = "",
  ): HostExecOutcome {
    this.requireSessionId(sessionId);
    const context: AuthorizationContext = { session: sessionId };
    this.require(owner, "terminals.exec", `session:${sessionId}`, context);
    if (typeof command !== "string") {
      throw new KernelError("ERR_KERNEL_INVALID", "command must be a string");
    }
    const trimmed = command.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > NAMESPACE_LIMITS.commandChars ||
      hasControlOrInvisible(trimmed)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        "command must be a single-line printable string within limits",
      );
    }
    const label = typeof task === "string"
      ? cleanLine(task, NAMESPACE_LIMITS.detailChars)
      : "";
    let outcome: unknown;
    try {
      outcome = this.provider.requestExec?.({
        owner,
        sessionId,
        command: trimmed,
        task: label,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "allowed" || outcome === "pending"
      ? outcome
      : "refused";
  }

  /**
   * Requests a rerun of one captured block in a live session through the
   * same trust gate as `terminalsExec`. Requires `blocks.exec` for the
   * session resource; the block id is validated here, and unknown blocks or
   * sessions settle as `refused` (the host never invents a command).
   */
  blocksRerun(
    owner: string,
    sessionId: string,
    blockId: number,
  ): HostExecOutcome {
    this.requireSessionId(sessionId);
    this.requireBlockId(blockId);
    const context: AuthorizationContext = {
      session: sessionId,
      block: String(blockId),
    };
    this.require(owner, "blocks.exec", `session:${sessionId}`, context);
    let outcome: unknown;
    try {
      outcome = this.provider.requestBlockRerun?.({
        owner,
        sessionId,
        blockId,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "allowed" || outcome === "pending"
      ? outcome
      : "refused";
  }

  /**
   * Requests deleting one finished captured block from an extension.
   * Requires `blocks.delete` for the session resource (default deny, audited);
   * the provider only opens the host confirmation overlay and returns
   * `pending`, so the extension never deletes blocks directly. The session
   * and block ids are validated here; missing or active blocks and provider
   * failures settle as `refused`.
   */
  blocksDelete(
    owner: string,
    sessionId: string,
    blockId: number,
    task: string = "",
  ): HostBlockDeleteOutcome {
    this.requireSessionId(sessionId);
    const context: AuthorizationContext = {
      session: sessionId,
      block: String(blockId),
    };
    // Authorize before validating the block id so even malformed probes by an
    // ungranted owner leave an audited deny decision.
    this.require(owner, "blocks.delete", `session:${sessionId}`, context);
    this.requireBlockId(blockId);
    const label = typeof task === "string"
      ? cleanLine(task, NAMESPACE_LIMITS.detailChars)
      : "";
    let outcome: unknown;
    try {
      outcome = this.provider.requestBlockDelete?.({
        owner,
        sessionId,
        blockId,
        task: label,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "pending" ? "pending" : "refused";
  }

  /**
   * Requests an AI explanation of one finished captured block from an
   * extension. Requires `ai.explain` for the session resource (default deny,
   * audited); the provider only opens the host confirmation overlay and
   * returns `pending`, so the extension never triggers a network request and
   * never sees the endpoint, API key or response body. The session and block
   * ids are validated here; missing/active blocks, a disabled or unconfigured
   * AI provider and provider failures settle as `refused`.
   */
  aiExplain(
    owner: string,
    sessionId: string,
    blockId: number,
    task: string = "",
  ): HostAiExplainOutcome {
    this.requireSessionId(sessionId);
    const context: AuthorizationContext = {
      session: sessionId,
      block: String(blockId),
    };
    // Authorize before validating the block id so even malformed probes by an
    // ungranted owner leave an audited deny decision.
    this.require(owner, "ai.explain", `session:${sessionId}`, context);
    this.requireBlockId(blockId);
    const label = typeof task === "string"
      ? cleanLineBounded(task, NAMESPACE_LIMITS.detailChars)
      : { text: "", truncated: false };
    let outcome: unknown;
    try {
      outcome = this.provider.requestAiExplain?.({
        owner,
        sessionId,
        blockId,
        task: label.text,
        taskTruncated: label.truncated,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "pending" ? "pending" : "refused";
  }

  /**
   * Requests adding a trust allowlist rule from an extension. Requires
   * `trust.write` for the rule's scope resource (`scope:global` or
   * `scope:terminal`, default deny, audited); the provider only opens the
   * host confirmation overlay and returns `pending`, so the extension never
   * writes the allowlist directly. Invalid patterns/scopes throw
   * `ERR_KERNEL_INVALID`; provider failures settle as `refused`.
   */
  trustRequestRule(
    owner: string,
    pattern: string,
    scope: string = "global",
  ): HostTrustRuleOutcome {
    if (typeof scope !== "string" || !RULE_SCOPES.has(scope)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid rule scope: ${String(scope)}`,
      );
    }
    const ruleScope = scope === "terminal" ? "terminal" : "global";
    this.require(owner, "trust.write", `scope:${ruleScope}`);
    if (typeof pattern !== "string") {
      throw new KernelError("ERR_KERNEL_INVALID", "rule pattern must be a string");
    }
    const trimmed = pattern.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > NAMESPACE_LIMITS.patternChars ||
      hasControlOrInvisible(trimmed) ||
      hasWriteUnsafe(trimmed)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        "rule pattern must be a single-line printable string within limits",
      );
    }
    let outcome: unknown;
    try {
      outcome = this.provider.requestTrustRule?.({
        owner,
        pattern: trimmed,
        scope: ruleScope,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "pending" ? "pending" : "refused";
  }

  /**
   * Requests removing one trust allowlist rule from an extension. Requires
   * `trust.write` for the rule's scope resource (derived from the current
   * rules; unknown ids are checked against `scope:global`). The host provider
   * only opens the confirmation overlay and returns `pending`; only the
   * user's approval removes the rule, never the extension directly. Invalid
   * rule ids throw `ERR_KERNEL_INVALID`; unknown rules and provider failures
   * settle as `refused`.
   */
  trustRequestRuleRemoval(
    owner: string,
    ruleId: string,
  ): HostTrustRuleOutcome {
    let found: HostTrustRule | undefined;
    try {
      const rules = this.provider.listTrustRules?.() ?? [];
      if (Array.isArray(rules)) {
        found = rules.find((rule) => rule?.id === ruleId);
      }
    } catch {
      found = undefined;
    }
    const ruleScope = found?.scope === "terminal" ? "terminal" : "global";
    this.require(owner, "trust.write", `scope:${ruleScope}`);
    if (
      typeof ruleId !== "string" ||
      ruleId.length === 0 ||
      ruleId.length > NAMESPACE_LIMITS.idChars ||
      !SESSION_ID.test(ruleId) ||
      hasControlOrInvisible(ruleId)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        "rule id must be a printable id within limits",
      );
    }
    if (found === undefined) return "refused";
    let outcome: unknown;
    try {
      outcome = this.provider.requestTrustRuleRemoval?.({
        owner,
        ruleId,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "pending" ? "pending" : "refused";
  }

  /**
   * Requests writing raw text into one live session. Requires
   * `terminals.write` for the session resource (default deny, audited); text
   * is validated as non-empty printable input (up to 256 chars, newline /
   * carriage return / tab allowed, other controls and invisible marks
   * rejected). The host provider only opens a confirmation overlay and
   * returns `pending`; the extension never writes the PTY directly and raw
   * input is never allowlisted. Provider failures settle as `refused`.
   */
  terminalsWrite(
    owner: string,
    sessionId: string,
    text: string,
    task: string = "",
  ): HostTerminalWriteOutcome {
    this.requireSessionId(sessionId);
    const context: AuthorizationContext = { session: sessionId };
    this.require(owner, "terminals.write", `session:${sessionId}`, context);
    if (typeof text !== "string") {
      throw new KernelError("ERR_KERNEL_INVALID", "write text must be a string");
    }
    if (
      text.length === 0 ||
      text.length > NAMESPACE_LIMITS.writeChars ||
      hasWriteUnsafe(text)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        "write text must be printable input within limits",
      );
    }
    const label = typeof task === "string"
      ? cleanLine(task, NAMESPACE_LIMITS.detailChars)
      : "";
    let outcome: unknown;
    try {
      outcome = this.provider.requestTerminalWrite?.({
        owner,
        sessionId,
        text,
        task: label,
      });
    } catch {
      outcome = undefined;
    }
    return outcome === "pending" ? "pending" : "refused";
  }

  private requireBlockId(blockId: number): void {
    if (
      typeof blockId !== "number" ||
      !Number.isFinite(blockId) ||
      !Number.isInteger(blockId) ||
      blockId < 0 ||
      blockId > Number.MAX_SAFE_INTEGER
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid block id: ${String(blockId)}`,
      );
    }
  }

  private requireSessionId(sessionId: string): void {
    if (
      typeof sessionId !== "string" ||
      sessionId.length === 0 ||
      sessionId.length > NAMESPACE_LIMITS.sessionIdChars ||
      !SESSION_ID.test(sessionId)
    ) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid session id: ${String(sessionId)}`,
      );
    }
  }

  /** Authorized plugin owner summaries with bounded contribution counts. */
  pluginsList(owner: string): HostPluginInfo[] {
    this.require(owner, "plugins.read");
    let raw: HostPluginInfo[];
    try {
      raw = this.provider.listPlugins?.() ?? [];
    } catch {
      raw = [];
    }
    if (!Array.isArray(raw)) return [];
    const result: HostPluginInfo[] = [];
    const seen = new Set<string>();
    for (const entry of raw) {
      if (result.length >= NAMESPACE_LIMITS.plugins) break;
      if (typeof entry !== "object" || entry === null) continue;
      if (typeof entry.id !== "string" || !SESSION_ID.test(entry.id)) continue;
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      result.push({
        id: entry.id,
        trusted: entry.trusted === true,
        commands: clampInt(entry.commands, 0, 0, MAX_COUNTER),
        ui: clampInt(entry.ui, 0, 0, MAX_COUNTER),
        diagnostics: clampInt(entry.diagnostics, 0, 0, MAX_COUNTER),
      });
    }
    return result;
  }

  private require(
    owner: string,
    capability: string,
    resource?: string,
    context?: AuthorizationContext,
  ): void {
    const result = this.authorization.check(owner, capability, resource, context);
    if (!result.allowed) throw denied(capability);
  }
}
