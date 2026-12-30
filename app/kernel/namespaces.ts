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
  sessionIdChars: 64,
  titleChars: 160,
  commandChars: 1024,
  outputChars: 4096,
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

/** Host-owned data source wired by the workspace (or a test fixture). */
export interface HostNamespaceProvider {
  listSessions(): HostSessionSummary[];
  /** `undefined` means the session id is unknown. */
  readBlocks(sessionId: string, limit: number): HostBlockSnapshot[] | undefined;
}

export const EMPTY_NAMESPACE_PROVIDER: HostNamespaceProvider = {
  listSessions: () => [],
  readBlocks: () => undefined,
};

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const INVISIBLE =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;
const INVISIBLE_KEEP_LINES =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;
const BLOCK_STATES = new Set(["prompt", "command", "running", "done"]);
const SESSION_STATES = new Set(["starting", "running", "exited", "failed"]);

function cleanLine(text: string, max: number): string {
  return text.replace(INVISIBLE, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanOutput(text: string, max: number): string {
  return text.replace(INVISIBLE_KEEP_LINES, "").slice(0, max);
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
