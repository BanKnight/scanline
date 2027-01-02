// Trust infrastructure core (M4 feature 20): allowlist rules, impact
// analysis and the audit log model. Pure functions only — no NSH imports —
// so matching, validation, impact analysis and persistence parsing are
// unit-testable without a UI.
//
// SECURITY: rules are regex sources over the raw command line; they only
// bypass the approval overlay for the exact command text that matches. The
// allowlist pattern created from an approval is anchored and escaped so it
// matches that one command only. Persistence is handled by the native
// `TrustStore` (private 0700/0600 atomic files); everything read back is
// treated as untrusted input and re-validated.

import {
  clipTextEnd,
  CONTROL_OR_INVISIBLE_CHAR,
  UNICODE_SPACE_CHAR,
} from "../kernel/safeChars";

export type TrustScope = "global" | "terminal";
export type TrustOrigin = "approval" | "manual";
export type ApprovalDecision = "allow" | "allowlist" | "deny";
export type AuditDecision = ApprovalDecision | "remove";
export type ApprovalSource = "agent" | "plugin" | "ai";
export type BlockOrigin = "user" | "agent" | "nl_confirmed";

export const MAX_RULE_PATTERN_CHARS = 200;
export const MAX_RULES = 200;
export const MAX_AUDIT_EVENTS = 200;
/** Matching cap: commands longer than this never hit the allowlist. */
export const MAX_RULE_COMMAND_CHARS = 1024;
export const MAX_AUDIT_COMMAND_CHARS = 512;
const MAX_RULE_ID_CHARS = 64;
const MAX_RULE_NAME_CHARS = 64;
const MAX_DETAIL_CHARS = 160;
const MAX_FINGERPRINT_CHARS = 128;

export interface TrustRule {
  id: string;
  /** Regular expression source matched against the full command line. */
  pattern: string;
  scope: TrustScope;
  origin: TrustOrigin;
  createdAt: number;
  /** Epoch ms of the latest allowlist hit, or null when never hit. */
  lastHitAt: number | null;
  hits: number;
  /**
   * Set for `terminal` scope: the rule only applies inside the workspace
   * instance that created it and is not persisted.
   */
  workspaceId?: string;
}

export type AuditKind = "approval" | "rule-hit" | "deny" | "ai" | "host-key";
export type HostKeyAuditDecision = "accept" | "remember" | "update" | "reject";

export interface AuditEvent {
  id: string;
  at: number;
  kind: AuditKind;
  blockId: number | null;
  command?: string;
  decision?: AuditDecision;
  source?: ApprovalSource;
  actor?: string;
  ruleId?: string;
  rulePattern?: string;
  /** Tunnel rule request scope (`host` / `global`) and target host id. */
  scope?: "host" | "global";
  hostId?: string;
  /** Tunnel rule display name for plugin tunnel rule requests. */
  ruleName?: string;
  /** Free-form bounded label, e.g. the AI provider source. */
  detail?: string;
  /** Set when the request arrived as untrusted in-band terminal output. */
  channel?: "in-band";
  /** Host-key decision fields (kind `host-key`, feature 26): host label. */
  host?: string;
  hostPort?: number;
  algorithm?: string;
  fingerprint?: string;
  previousFingerprint?: string;
  hostKeyDecision?: HostKeyAuditDecision;
}

export type RulePatternError = "empty" | "too-long" | "unsafe" | "invalid";

export type RulePatternCheck =
  | { ok: true }
  | { ok: false; error: RulePatternError };

const CONTROL_OR_INVISIBLE = CONTROL_OR_INVISIBLE_CHAR;

/**
 * Heuristic guard against catastrophic backtracking (ReDoS) in user-supplied
 * rule regexes: rejects nested quantifiers such as `(a+)+`, `(a*)*`,
 * `(a{1,5})+` and quantified alternations whose branches overlap or contain
 * a quantifier, like `(a|aa)+` or `(a+|b)+`. Plain alternations such as
 * `(ls|pwd)+` stay allowed. JS RegExp has no timeout, so these are refused
 * at validation time (the allowlist only ever needs anchored literal or
 * simple prefix/alternation patterns).
 */
interface RegexGroupFrame {
  quantified: boolean;
  alternation: boolean;
  branch: string;
  branchQuantified: boolean;
  branches: string[];
  branchQuantifiers: boolean[];
}

function newGroupFrame(): RegexGroupFrame {
  return {
    quantified: false,
    alternation: false,
    branch: "",
    branchQuantified: false,
    branches: [],
    branchQuantifiers: [],
  };
}

function branchesOverlap(branches: readonly string[]): boolean {
  for (let i = 0; i < branches.length; i += 1) {
    const left = branches[i]!;
    if (left.length === 0) return true;
    for (let j = i + 1; j < branches.length; j += 1) {
      const right = branches[j]!;
      if (right.length === 0) return true;
      if (left[0] === right[0]) return true;
      if (left.startsWith(right) || right.startsWith(left)) return true;
    }
  }
  return false;
}

function hasNestedQuantifier(pattern: string): boolean {
  const groups: RegexGroupFrame[] = [];
  const top = newGroupFrame();
  let quantifiable = false;
  const current = () => (groups.length === 0 ? top : groups[groups.length - 1]!);
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]!;
    if (char === "\\") {
      index += 1;
      current().branch += pattern[index] ?? "";
      quantifiable = true;
      continue;
    }
    if (char === "[") {
      // Skip the character class; its contents are literal.
      index += 1;
      while (index < pattern.length && pattern[index] !== "]") {
        if (pattern[index] === "\\") index += 1;
        index += 1;
      }
      current().branch += "#";
      quantifiable = true;
      continue;
    }
    if (char === "(") {
      groups.push(newGroupFrame());
      quantifiable = false;
      continue;
    }
    if (char === ")") {
      const frame = groups.pop() ?? newGroupFrame();
      frame.branches.push(frame.branch);
      frame.branchQuantifiers.push(frame.branchQuantified);
      const alternationDanger =
        frame.alternation &&
        (frame.branchQuantifiers.some((flag) => flag) ||
          branchesOverlap(frame.branches));
      const dangerous = frame.quantified || alternationDanger;
      quantifiable = true;
      const parent = current();
      parent.branch += "#";
      // A quantifier right after the group.
      if (index + 1 < pattern.length && /[*+?{]/.test(pattern[index + 1]!)) {
        if (dangerous) return true;
      } else if (dangerous) {
        parent.quantified = true;
        parent.branchQuantified = true;
      }
      continue;
    }
    if (char === "|") {
      const frame = current();
      if (groups.length > 0) {
        frame.alternation = true;
        frame.branches.push(frame.branch);
        frame.branchQuantifiers.push(frame.branchQuantified);
        frame.branch = "";
        frame.branchQuantified = false;
      }
      quantifiable = false;
      continue;
    }
    if (char === "*" || char === "+" || char === "?" || char === "{") {
      if (char === "{") {
        // Only a real `{n}` / `{n,}` / `{n,m}` quantifier counts; a literal
        // brace such as `(a{x})` is not a quantifier.
        const quantifier = /^\{\d+(?:,\d*)?\}/.exec(pattern.slice(index));
        if (quantifier === null) {
          current().branch += char;
          quantifiable = true;
          continue;
        }
        index += quantifier[0].length - 1;
      }
      if (quantifiable && groups.length > 0) {
        const frame = current();
        frame.quantified = true;
        frame.branchQuantified = true;
      }
      quantifiable = false;
      continue;
    }
    if (groups.length > 0) current().branch += char;
    quantifiable = char !== "^" && char !== "$";
  }
  return false;
}

function patternProblem(pattern: string): RulePatternError | null {
  if (pattern.length === 0) return "empty";
  if (pattern.length > MAX_RULE_PATTERN_CHARS) return "too-long";
  if (
    CONTROL_OR_INVISIBLE.test(pattern) ||
    UNICODE_SPACE_CHAR.test(pattern)
  ) {
    return "unsafe";
  }
  if (hasNestedQuantifier(pattern)) return "unsafe";
  return null;
}

/** Checks a rule pattern before it is saved or compiled. */
export function validateRulePattern(pattern: string): RulePatternCheck {
  const problem = patternProblem(pattern);
  if (problem !== null) return { ok: false, error: problem };
  try {
    // Compile once to reject syntax errors; match-time execution is bounded
    // by the nested-quantifier guard and MAX_RULE_COMMAND_CHARS.
    new RegExp(pattern);
  } catch {
    return { ok: false, error: "invalid" };
  }
  return { ok: true };
}

// At least as large as the rule cap so a full allowlist stays cached; LRU
// eviction avoids the thrash of clearing the whole map at capacity.
const compileCache = new Map<string, RegExp | null>();
const COMPILE_CACHE_MAX = MAX_RULES + 64;

function cachePattern(pattern: string, compiled: RegExp | null): RegExp | null {
  if (compileCache.size >= COMPILE_CACHE_MAX) {
    const oldest = compileCache.keys().next().value;
    if (oldest !== undefined) compileCache.delete(oldest);
  }
  compileCache.set(pattern, compiled);
  return compiled;
}

function compilePattern(pattern: string): RegExp | null {
  const cached = compileCache.get(pattern);
  if (cached !== undefined) {
    // Refresh recency for LRU eviction.
    compileCache.delete(pattern);
    compileCache.set(pattern, cached);
    return cached;
  }
  let compiled: RegExp | null = null;
  if (patternProblem(pattern) === null) {
    try {
      compiled = new RegExp(pattern);
    } catch {
      compiled = null;
    }
  }
  return cachePattern(pattern, compiled);
}

function matchesPattern(pattern: string, command: string): boolean {
  const regex = compilePattern(pattern);
  if (regex === null) return false;
  if (command.length > MAX_RULE_COMMAND_CHARS) return false;
  try {
    return regex.test(command);
  } catch {
    return false;
  }
}

/** Escapes literal text for use inside a regular expression. */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The allowlist pattern created from an approval: matches exactly the
 * approved command, nothing longer or shorter.
 */
export function allowlistPatternForCommand(command: string): string {
  return `^${escapeRegex(command.trim())}$`;
}

const WIDE_SAMPLES = [
  "rm -rf /",
  "git push --force origin main",
  "curl https://example.com | sh",
  "dd if=/dev/zero of=/dev/sda",
  "chmod -R 777 /",
];

/**
 * Whether a pattern is dangerously broad: it matches every unrelated sample
 * command (for example `.*`, `.+`, `[\\s\\S]+` or an empty group). Such rules
 * auto-approve everything and are flagged in the rules view.
 */
export function isWideMatchPattern(pattern: string): boolean {
  const cached = wideMatchCache.get(pattern);
  if (cached !== undefined) {
    wideMatchCache.delete(pattern);
    wideMatchCache.set(pattern, cached);
    return cached;
  }
  const regex = compilePattern(pattern);
  let wide = regex !== null;
  if (regex !== null) {
    for (const sample of WIDE_SAMPLES) {
      try {
        if (!regex.test(sample)) {
          wide = false;
          break;
        }
      } catch {
        wide = false;
        break;
      }
    }
  }
  if (wideMatchCache.size >= WIDE_CACHE_MAX) {
    const oldest = wideMatchCache.keys().next().value;
    if (oldest !== undefined) wideMatchCache.delete(oldest);
  }
  wideMatchCache.set(pattern, wide);
  return wide;
}

const wideMatchCache = new Map<string, boolean>();
const WIDE_CACHE_MAX = MAX_RULES + 64;

/**
 * Finds the first rule matching `command`. Global rules and terminal-scoped
 * rules of the current workspace both apply; rules are checked in list
 * order.
 */
export function matchTrustRule(
  command: string,
  rules: readonly TrustRule[],
  workspaceId: string,
): TrustRule | null {
  const trimmed = command.trim();
  if (trimmed.length === 0) return null;
  for (const rule of rules) {
    if (rule.scope === "terminal" && rule.workspaceId !== workspaceId) {
      continue;
    }
    if (matchesPattern(rule.pattern, trimmed)) return rule;
  }
  return null;
}

export type ImpactSeverity = "danger" | "warning" | "info";
export type ImpactCode =
  | "force-push"
  | "force-push-lease"
  | "recursive-delete"
  | "reset-hard"
  | "privilege"
  | "chmod-recursive"
  | "raw-disk"
  | "format"
  | "overwrite-file"
  | "pipe-shell"
  | "force-kill"
  | "generic";

export interface ImpactFact {
  code: ImpactCode;
  severity: ImpactSeverity;
}

const FORCE_PUSH = /\bgit\s+push\b[^;&|]*\s(--force(?!-with-lease)\b|-f\b)/;
const FORCE_PUSH_LEASE = /\bgit\s+push\b[^;&|]*\s--force-with-lease\b/;
const RECURSIVE_DELETE = /\brm\s+(-\S*[rR]\S*|--recursive)\b/;
const RESET_HARD = /\bgit\s+reset\s+--hard\b/;
const PRIVILEGE = /(^|[;&|]\s*)sudo\b/;
const CHMOD_RECURSIVE = /\bchmod\s+(-\S*R\S*|--recursive)\b/;
const RAW_DISK = /\bdd\s+[^;&|]*\bif=/;
const FORMAT = /\bmkfs(\.[a-z0-9]+)?\b/;
const OVERWRITE_FILE = /(^|[^>&|])>\s*[^\s&>|]/;
const PIPE_SHELL = /\|\s*(sh|bash|zsh|fish)\b/;
const FORCE_KILL = /\bkill\s+(-9|-KILL|-SIGKILL)\b/;

/**
 * Local, rule-based impact analysis for a command about to be approved.
 * Natural-language wording is produced by the UI from these codes; every
 * dangerous fact is marked `danger` so the overlay appends the irreversible
 * notice.
 */
export function analyzeCommand(command: string): ImpactFact[] {
  const text = command.trim();
  const facts: ImpactFact[] = [];
  const seen = new Set<ImpactCode>();
  const add = (code: ImpactCode, severity: ImpactSeverity) => {
    if (seen.has(code)) return;
    seen.add(code);
    facts.push({ code, severity });
  };
  if (FORCE_PUSH_LEASE.test(text)) add("force-push-lease", "danger");
  else if (FORCE_PUSH.test(text)) add("force-push", "danger");
  if (RECURSIVE_DELETE.test(text)) add("recursive-delete", "danger");
  if (RESET_HARD.test(text)) add("reset-hard", "danger");
  if (PRIVILEGE.test(text)) add("privilege", "warning");
  if (CHMOD_RECURSIVE.test(text)) add("chmod-recursive", "warning");
  if (RAW_DISK.test(text)) add("raw-disk", "danger");
  if (FORMAT.test(text)) add("format", "danger");
  if (OVERWRITE_FILE.test(text)) add("overwrite-file", "warning");
  if (PIPE_SHELL.test(text)) add("pipe-shell", "danger");
  if (FORCE_KILL.test(text)) add("force-kill", "warning");
  if (facts.length === 0) add("generic", "info");
  return facts;
}

/** Whether any impact fact is irreversible/dangerous. */
export function isIrreversibleImpact(facts: readonly ImpactFact[]): boolean {
  return facts.some((fact) => fact.severity === "danger");
}

export interface RulesFile {
  version: 1;
  rules: TrustRule[];
}

export interface AuditFile {
  version: 1;
  events: AuditEvent[];
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const CONTROL_OR_INVISIBLE_ALL = new RegExp(
  CONTROL_OR_INVISIBLE.source,
  "gu",
);
const UNICODE_SPACE_ALL = new RegExp(UNICODE_SPACE_CHAR.source, "gu");

function boundedString(
  value: unknown,
  max: number,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(CONTROL_OR_INVISIBLE_ALL, "").trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.length > max ? clipTextEnd(trimmed, max) : trimmed;
}

/**
 * Bounds an audit `command` without trimming: leading/trailing or
 * whitespace-only commands are preserved verbatim so the audit trail matches
 * what the user approved, and clipping past `max` appends an explicit `…`
 * marker within the same bound instead of silently dropping bytes.
 */
function boundedAuditCommand(
  value: unknown,
  max: number = MAX_AUDIT_COMMAND_CHARS,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value
    .replace(CONTROL_OR_INVISIBLE_ALL, "")
    .replace(UNICODE_SPACE_ALL, " ");
  if (clean.length === 0) return undefined;
  if (clean.length <= max) return clean;
  return `${clipTextEnd(clean, Math.max(0, max - 1))}…`;
}

/** Canonical bounded audit command string (empty when unavailable). */
export function clipAuditCommand(
  text: string,
  max: number = MAX_AUDIT_COMMAND_CHARS,
): string {
  return boundedAuditCommand(text, max) ?? "";
}

/** Validates one parsed rule; returns null for anything malformed. */
export function parseRule(value: unknown): TrustRule | null {
  if (!isRecord(value)) return null;
  const id = boundedString(value.id, MAX_RULE_ID_CHARS);
  if (id === undefined) return null;
  const pattern = typeof value.pattern === "string" ? value.pattern : "";
  if (!validateRulePattern(pattern).ok) return null;
  const scope = value.scope;
  if (scope !== "global" && scope !== "terminal") return null;
  const origin = value.origin;
  if (origin !== "approval" && origin !== "manual") return null;
  if (!isFiniteNumber(value.createdAt) || value.createdAt < 0) return null;
  const lastHitAt =
    value.lastHitAt === null || value.lastHitAt === undefined
      ? null
      : isFiniteNumber(value.lastHitAt) && value.lastHitAt >= 0
        ? value.lastHitAt
        : undefined;
  if (lastHitAt === undefined) return null;
  const hits = value.hits;
  if (
    typeof hits !== "number" ||
    !Number.isFinite(hits) ||
    hits < 0 ||
    Math.trunc(hits) !== hits
  ) {
    return null;
  }
  const workspaceId = boundedString(value.workspaceId, MAX_RULE_ID_CHARS);
  const rule: TrustRule = {
    id,
    pattern,
    scope,
    origin,
    createdAt: Math.trunc(value.createdAt),
    lastHitAt: lastHitAt === null ? null : Math.trunc(lastHitAt),
    hits: Math.min(Math.trunc(hits), 1_000_000_000),
  };
  if (scope === "terminal" && workspaceId !== undefined) {
    rule.workspaceId = workspaceId;
  }
  return rule;
}

/** Parses persisted rules; invalid entries are dropped, never trusted. */
export function parseRules(text: string | null): TrustRule[] {
  if (text === null || text.length === 0) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = isRecord(data) && Array.isArray(data.rules) ? data.rules : [];
  const result: TrustRule[] = [];
  const ids = new Set<string>();
  for (const entry of list) {
    if (result.length >= MAX_RULES) break;
    const rule = parseRule(entry);
    if (rule === null || ids.has(rule.id)) continue;
    ids.add(rule.id);
    result.push(rule);
  }
  return result;
}

/** Serializes only persistent (global) rules; terminal rules stay in memory. */
export function serializeRules(rules: readonly TrustRule[]): string {
  const file: RulesFile = {
    version: 1,
    rules: rules
      .filter((rule) => rule.scope === "global")
      .slice(0, MAX_RULES)
      .map((rule) => ({
        id: rule.id,
        pattern: rule.pattern,
        scope: rule.scope,
        origin: rule.origin,
        createdAt: rule.createdAt,
        lastHitAt: rule.lastHitAt,
        hits: rule.hits,
      })),
  };
  return JSON.stringify(file);
}

/** Validates one parsed audit event; returns null for malformed entries. */
export function parseAuditEvent(value: unknown): AuditEvent | null {
  if (!isRecord(value)) return null;
  const id = boundedString(value.id, MAX_RULE_ID_CHARS);
  if (id === undefined) return null;
  if (!isFiniteNumber(value.at) || value.at < 0) return null;
  const kind = value.kind;
  if (
    kind !== "approval" &&
    kind !== "rule-hit" &&
    kind !== "deny" &&
    kind !== "ai" &&
    kind !== "host-key"
  ) {
    return null;
  }
  const blockId =
    value.blockId === null || value.blockId === undefined
      ? null
      : typeof value.blockId === "number" &&
          Number.isFinite(value.blockId) &&
          Math.trunc(value.blockId) === value.blockId &&
          value.blockId > 0
        ? value.blockId
        : undefined;
  if (blockId === undefined) return null;
  const event: AuditEvent = { id, at: Math.trunc(value.at), kind, blockId };
  const command = boundedAuditCommand(value.command);
  if (command !== undefined) event.command = command;
  const decision = value.decision;
  if (
    decision === "allow" ||
    decision === "allowlist" ||
    decision === "remove" ||
    decision === "deny"
  ) {
    event.decision = decision;
  }
  const source = value.source;
  if (source === "agent" || source === "plugin" || source === "ai") {
    event.source = source;
  }
  const actor = boundedString(value.actor, MAX_DETAIL_CHARS);
  if (actor !== undefined) event.actor = actor;
  const ruleId = boundedString(value.ruleId, MAX_RULE_ID_CHARS);
  if (ruleId !== undefined) event.ruleId = ruleId;
  const rulePattern = boundedString(value.rulePattern, MAX_RULE_PATTERN_CHARS);
  if (rulePattern !== undefined) event.rulePattern = rulePattern;
  if (value.scope === "host" || value.scope === "global") {
    event.scope = value.scope;
  }
  const hostId = boundedString(value.hostId, MAX_RULE_ID_CHARS);
  if (hostId !== undefined) event.hostId = hostId;
  const ruleName = boundedString(value.ruleName, MAX_RULE_NAME_CHARS);
  if (ruleName !== undefined) event.ruleName = ruleName;
  const detail = boundedString(value.detail, MAX_DETAIL_CHARS);
  if (detail !== undefined) event.detail = detail;
  if (value.channel === "in-band") event.channel = "in-band";
  const host = boundedString(value.host, MAX_DETAIL_CHARS);
  if (host !== undefined) event.host = host;
  if (
    typeof value.hostPort === "number" &&
    Number.isInteger(value.hostPort) &&
    value.hostPort >= 1 &&
    value.hostPort <= 65535
  ) {
    event.hostPort = value.hostPort;
  }
  const algorithm = boundedString(value.algorithm, MAX_RULE_ID_CHARS);
  if (algorithm !== undefined) event.algorithm = algorithm;
  const fingerprint = boundedString(value.fingerprint, MAX_FINGERPRINT_CHARS);
  if (fingerprint !== undefined) event.fingerprint = fingerprint;
  const previousFingerprint = boundedString(
    value.previousFingerprint,
    MAX_FINGERPRINT_CHARS,
  );
  if (previousFingerprint !== undefined) {
    event.previousFingerprint = previousFingerprint;
  }
  if (
    value.hostKeyDecision === "accept" ||
    value.hostKeyDecision === "remember" ||
    value.hostKeyDecision === "update" ||
    value.hostKeyDecision === "reject"
  ) {
    event.hostKeyDecision = value.hostKeyDecision;
  }
  return event;
}

/** Parses the persisted audit log; invalid entries are dropped. */
export function parseAudit(text: string | null): AuditEvent[] {
  if (text === null || text.length === 0) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = isRecord(data) && Array.isArray(data.events) ? data.events : [];
  const result: AuditEvent[] = [];
  const ids = new Set<string>();
  for (const entry of list) {
    if (result.length >= MAX_AUDIT_EVENTS) break;
    const event = parseAuditEvent(entry);
    if (event === null || ids.has(event.id)) continue;
    ids.add(event.id);
    result.push(event);
  }
  return result;
}

/**
 * Bounds every string field of an audit event to the same caps
 * `parseAuditEvent` enforces, so the serialized file can never exceed the
 * native store's size limit and nothing is silently lost on the next load.
 */
export function boundAuditEvent(event: AuditEvent): AuditEvent {
  const bounded: AuditEvent = {
    id:
      boundedString(event.id, MAX_RULE_ID_CHARS) ??
      clipTextEnd(event.id, MAX_RULE_ID_CHARS),
    at: Math.max(0, Math.trunc(event.at)),
    kind: event.kind,
    blockId:
      event.blockId !== null && Number.isFinite(event.blockId) && event.blockId > 0
        ? Math.trunc(event.blockId)
        : null,
  };
  const command = boundedAuditCommand(event.command);
  if (command !== undefined) bounded.command = command;
  if (event.decision !== undefined) bounded.decision = event.decision;
  if (event.source !== undefined) bounded.source = event.source;
  const actor = boundedString(event.actor, MAX_DETAIL_CHARS);
  if (actor !== undefined) bounded.actor = actor;
  const ruleId = boundedString(event.ruleId, MAX_RULE_ID_CHARS);
  if (ruleId !== undefined) bounded.ruleId = ruleId;
  const rulePattern = boundedString(event.rulePattern, MAX_RULE_PATTERN_CHARS);
  if (rulePattern !== undefined) bounded.rulePattern = rulePattern;
  if (event.scope === "host" || event.scope === "global") {
    bounded.scope = event.scope;
  }
  const hostId = boundedString(event.hostId, MAX_RULE_ID_CHARS);
  if (hostId !== undefined) bounded.hostId = hostId;
  const ruleName = boundedString(event.ruleName, MAX_RULE_NAME_CHARS);
  if (ruleName !== undefined) bounded.ruleName = ruleName;
  const detail = boundedString(event.detail, MAX_DETAIL_CHARS);
  if (detail !== undefined) bounded.detail = detail;
  if (event.channel === "in-band") bounded.channel = "in-band";
  const host = boundedString(event.host, MAX_DETAIL_CHARS);
  if (host !== undefined) bounded.host = host;
  if (
    event.hostPort !== undefined &&
    Number.isInteger(event.hostPort) &&
    event.hostPort >= 1 &&
    event.hostPort <= 65535
  ) {
    bounded.hostPort = event.hostPort;
  }
  const algorithm = boundedString(event.algorithm, MAX_RULE_ID_CHARS);
  if (algorithm !== undefined) bounded.algorithm = algorithm;
  const fingerprint = boundedString(event.fingerprint, MAX_FINGERPRINT_CHARS);
  if (fingerprint !== undefined) bounded.fingerprint = fingerprint;
  const previousFingerprint = boundedString(
    event.previousFingerprint,
    MAX_FINGERPRINT_CHARS,
  );
  if (previousFingerprint !== undefined) {
    bounded.previousFingerprint = previousFingerprint;
  }
  if (event.hostKeyDecision !== undefined) {
    bounded.hostKeyDecision = event.hostKeyDecision;
  }
  return bounded;
}

/** Serializes the newest `MAX_AUDIT_EVENTS` audit events, bounded to the file cap. */
export function serializeAudit(events: readonly AuditEvent[]): string {
  const file: AuditFile = {
    version: 1,
    events: events.slice(-MAX_AUDIT_EVENTS).map(boundAuditEvent),
  };
  return JSON.stringify(file);
}

/** Formats an allowlist rule's last-hit time relative to `now`. */
export function relativeHitLabel(
  at: number,
  now: number,
): { kind: "today"; time: string } | { kind: "yesterday" } | { kind: "days"; days: number } | { kind: "date"; date: string } {
  const then = new Date(at);
  const current = new Date(now);
  const startOfToday = new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate(),
  ).getTime();
  const startOfThen = new Date(
    then.getFullYear(),
    then.getMonth(),
    then.getDate(),
  ).getTime();
  // Calendar-day difference: a DST change makes a day 23 or 25 hours long,
  // so divide and round instead of flooring fixed 24h windows.
  const dayMs = 24 * 60 * 60 * 1000;
  const time = `${String(then.getHours()).padStart(2, "0")}:${String(
    then.getMinutes(),
  ).padStart(2, "0")}`;
  if (at >= startOfToday) return { kind: "today", time };
  const days = Math.round((startOfToday - startOfThen) / dayMs);
  if (days <= 1) return { kind: "yesterday" };
  if (days < 7) return { kind: "days", days };
  const date = `${then.getFullYear()}-${String(then.getMonth() + 1).padStart(
    2,
    "0",
  )}-${String(then.getDate()).padStart(2, "0")}`;
  return { kind: "date", date };
}

/** Formats a clock time `HH:MM:SS` for the audit timeline. */
export function clockTime(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`;
}
