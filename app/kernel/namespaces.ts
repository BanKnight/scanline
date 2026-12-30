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
  outputChars: 4096,
  patternChars: 200,
  detailChars: 160,
  auditCommandChars: 512,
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
  detail?: string;
  channel?: string;
}

/** Host-owned data source wired by the workspace (or a test fixture). */
export interface HostNamespaceProvider {
  listSessions(): HostSessionSummary[];
  /** `undefined` means the session id is unknown. */
  readBlocks(sessionId: string, limit: number): HostBlockSnapshot[] | undefined;
  listTrustRules?(): HostTrustRule[];
  /** Newest-first trust audit events; the host applies the cap. */
  readTrustAudit?(limit: number): HostAuditEvent[];
}

export const EMPTY_NAMESPACE_PROVIDER: HostNamespaceProvider = {
  listSessions: () => [],
  readBlocks: () => undefined,
  listTrustRules: () => [],
  readTrustAudit: () => [],
};

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const INVISIBLE =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;
const INVISIBLE_KEEP_LINES =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;
const BLOCK_STATES = new Set(["prompt", "command", "running", "done"]);
const SESSION_STATES = new Set(["starting", "running", "exited", "failed"]);
const RULE_SCOPES = new Set(["global", "terminal"]);
const RULE_ORIGINS = new Set(["approval", "manual"]);
const AUDIT_KINDS = new Set(["approval", "rule-hit", "deny", "ai"]);
const AUDIT_DECISIONS = new Set(["allow", "allowlist", "deny"]);
const AUDIT_SOURCES = new Set(["agent", "plugin", "ai"]);
const MAX_COUNTER = 1_000_000_000;

function cleanLine(text: string, max: number): string {
  return text.replace(INVISIBLE, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanOutput(text: string, max: number): string {
  return text.replace(INVISIBLE_KEEP_LINES, "").slice(0, max);
}

/** Strips invisible controls and collapses line breaks to spaces. */
function cleanPattern(text: string, max: number): string {
  return text
    .replace(/\r\n|\r|\n/g, " ")
    .replace(INVISIBLE, "")
    .slice(0, max);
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
        next.command = cleanLine(entry.command, NAMESPACE_LIMITS.auditCommandChars);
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
      if (typeof entry.detail === "string") {
        next.detail = cleanLine(entry.detail, NAMESPACE_LIMITS.detailChars);
      }
      if (entry.channel === "in-band") next.channel = "in-band";
      result.push(next);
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
