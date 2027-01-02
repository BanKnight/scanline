/**
 * Scanline business authorization and audit layer (M4 feature 29, ADR 0002 §3).
 *
 * NSH extensions share the host VM and `Access` (ADR 0001/0002), so declared
 * capabilities are an install-time ceiling, not a runtime sandbox. Every
 * sensitive host API call must therefore pass an explicit check keyed by
 * `owner + capability + resource` against a user/host policy, and every
 * decision is recorded to a bounded in-memory audit ring. Default is deny.
 *
 * Owner ids remain self-reported attribution (same-VM trust model), so the
 * audit trail records declared owners without treating them as proof of
 * identity. Policies are host/user-owned and never writable by extensions.
 */

import { KernelError } from "./registry";

/** Operational bounds for the authorization layer. */
export const AUTHORIZATION_LIMITS = {
  maxPolicies: 128,
  policiesPerOwner: 32,
  audit: 200,
  capabilityChars: 96,
  resourceChars: 160,
  contextChars: 120,
} as const;

/** Sensitive service namespaces from ADR 0002 §1/§3. */
export const AUTHORIZATION_NAMESPACES = [
  "sessions",
  "terminals",
  "transports",
  "blocks",
  "ai",
  "trust",
  "audit",
  "plugins",
] as const;

export type AuthorizationNamespace = (typeof AUTHORIZATION_NAMESPACES)[number];
export type AuthorizationDecision = "allow" | "deny";
export type AuthorizationReason =
  | "policy-allow"
  | "policy-deny"
  | "default-deny"
  | "unknown-owner"
  | "invalid";

export interface AuthorizationResult {
  allowed: boolean;
  decision: AuthorizationDecision;
  reason: AuthorizationReason;
}

export interface AuthorizationContext {
  /** Owning terminal session id, when the operation targets one. */
  session?: string;
  /** Command block id, when the operation targets one. */
  block?: string;
}

export interface AuthorizationAuditEvent {
  id: number;
  at: number;
  /** Declared owner; attribution only (same-VM extensions can forge it). */
  owner: string;
  capability: string;
  resource?: string;
  decision: AuthorizationDecision;
  reason: AuthorizationReason;
  session?: string;
  block?: string;
}

export interface AuthorizationPolicy {
  owner: string;
  capability: string;
  /** Omitted means all resources for this capability. */
  resource?: string;
  decision: AuthorizationDecision;
}

export interface AuthorizationOptions {
  /** Host hook: whether an owner is currently loaded. Defaults to true. */
  ownerExists?: (owner: string) => boolean;
  /** Optional diagnostic sink for policy mutations / denied checks. */
  report?: (
    owner: string,
    level: "info" | "warn" | "error",
    message: string,
    code?: string,
  ) => void;
}

const OWNER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CAPABILITY =
  /^(sessions|terminals|transports|blocks|ai|trust|audit|plugins)\.[a-z][a-z0-9_-]{0,31}$/;
const INVISIBLE =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;

const INVISIBLE_TEST = new RegExp(INVISIBLE.source);

function cleanText(text: string, max: number): string {
  return text.replace(INVISIBLE, "").slice(0, max);
}

function isValidResource(resource: string): boolean {
  if (resource.length === 0 || resource.length > AUTHORIZATION_LIMITS.resourceChars) {
    return false;
  }
  return !INVISIBLE_TEST.test(resource);
}

interface PolicyEntry extends AuthorizationPolicy {
  key: string;
}

function policyKey(owner: string, capability: string, resource?: string): string {
  return `${owner}\u0000${capability}\u0000${resource ?? "*"}`;
}

export class AuthorizationKernel {
  private readonly policies = new Map<string, PolicyEntry>();
  private readonly auditList: AuthorizationAuditEvent[] = [];
  private readonly ownerExists: (owner: string) => boolean;
  private readonly reportSink?: AuthorizationOptions["report"];
  private auditSeq = 0;

  constructor(options: AuthorizationOptions = {}) {
    this.ownerExists = options.ownerExists ?? (() => true);
    this.reportSink = options.report;
  }

  // ---- Host/user policy management (not exposed to extensions) ----

  /** Sets an explicit allow/deny rule for owner + capability + resource. */
  setPolicy(
    owner: string,
    capability: string,
    decision: AuthorizationDecision,
    resource?: string,
  ): void {
    this.requireOwnerId(owner);
    this.requireCapability(capability);
    if (decision !== "allow" && decision !== "deny") {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid authorization decision: ${String(decision)}`,
      );
    }
    if (resource !== undefined) {
      if (typeof resource !== "string" || !isValidResource(resource)) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `invalid authorization resource: ${String(resource)}`,
        );
      }
    }
    const key = policyKey(owner, capability, resource);
    const existing = this.policies.get(key);
    if (existing !== undefined) {
      existing.decision = decision;
    } else {
      let ownCount = 0;
      for (const policy of this.policies.values()) {
        if (policy.owner === owner) ownCount += 1;
      }
      if (ownCount >= AUTHORIZATION_LIMITS.policiesPerOwner) {
        throw new KernelError(
          "ERR_KERNEL_LIMIT",
          `authorization policy limit exceeded for owner ${owner}: ${AUTHORIZATION_LIMITS.policiesPerOwner}`,
        );
      }
      if (this.policies.size >= AUTHORIZATION_LIMITS.maxPolicies) {
        throw new KernelError(
          "ERR_KERNEL_LIMIT",
          `total authorization policy limit exceeded: ${AUTHORIZATION_LIMITS.maxPolicies}`,
        );
      }
      this.policies.set(key, {
        key,
        owner,
        capability,
        ...(resource === undefined ? {} : { resource }),
        decision,
      });
    }
    this.report(
      owner,
      "info",
      `authorization ${decision}: ${capability}${resource === undefined ? " (any resource)" : ` on ${resource}`}`,
      "ERR_KERNEL_AUTHORIZATION_POLICY",
    );
  }

  allow(owner: string, capability: string, resource?: string): void {
    this.setPolicy(owner, capability, "allow", resource);
  }

  deny(owner: string, capability: string, resource?: string): void {
    this.setPolicy(owner, capability, "deny", resource);
  }

  /** Removes one explicit policy; returns whether it existed. */
  clearPolicy(owner: string, capability: string, resource?: string): boolean {
    this.requireOwnerId(owner);
    this.requireCapability(capability);
    if (resource !== undefined) {
      if (typeof resource !== "string" || !isValidResource(resource)) {
        throw new KernelError(
          "ERR_KERNEL_INVALID",
          `invalid authorization resource: ${String(resource)}`,
        );
      }
    }
    return this.policies.delete(policyKey(owner, capability, resource));
  }

  /** Removes every explicit policy of one owner (uninstall / owner removal). */
  clearOwner(owner: string): number {
    let removed = 0;
    for (const [key, policy] of [...this.policies.entries()]) {
      if (policy.owner === owner) {
        this.policies.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  policiesList(owner?: string): AuthorizationPolicy[] {
    const list: AuthorizationPolicy[] = [];
    for (const policy of this.policies.values()) {
      if (owner !== undefined && policy.owner !== owner) continue;
      list.push({
        owner: policy.owner,
        capability: policy.capability,
        ...(policy.resource === undefined ? {} : { resource: policy.resource }),
        decision: policy.decision,
      });
    }
    list.sort(
      (a, b) =>
        a.owner.localeCompare(b.owner) ||
        a.capability.localeCompare(b.capability) ||
        (a.resource ?? "").localeCompare(b.resource ?? ""),
    );
    return list;
  }

  // ---- Runtime check ----

  /**
   * Checks owner + capability + resource against explicit policies and
   * records the decision in the audit ring. Never throws: malformed input
   * yields a deny with reason `invalid`. Explicit deny overrides allow on the
   * same or wildcard resource.
   */
  check(
    owner: string,
    capability: string,
    resource?: string,
    context?: AuthorizationContext,
  ): AuthorizationResult {
    const result = this.evaluate(owner, capability, resource);
    this.recordAudit(owner, capability, resource, context, result);
    return result;
  }

  /**
   * Evaluates the same policy decision without writing to the audit ring.
   * Host-side re-checks (for example when an approval overlay settles) use
   * this so an unrelated pending request does not add a second audit row.
   */
  evaluate(
    owner: string,
    capability: string,
    resource?: string,
  ): AuthorizationResult {
    const validOwner = typeof owner === "string" && OWNER_ID.test(owner);
    const validCapability = typeof capability === "string" && CAPABILITY.test(capability);
    const validResource =
      resource === undefined ||
      (typeof resource === "string" && isValidResource(resource));
    if (!validOwner || !validCapability || !validResource) {
      return { allowed: false, decision: "deny", reason: "invalid" };
    }
    if (!this.ownerExists(owner)) {
      return { allowed: false, decision: "deny", reason: "unknown-owner" };
    }
    const wildcard = this.policies.get(policyKey(owner, capability));
    const exact =
      resource === undefined
        ? undefined
        : this.policies.get(policyKey(owner, capability, resource));
    const decisions = [wildcard?.decision, exact?.decision].filter(
      (entry): entry is AuthorizationDecision => entry !== undefined,
    );
    if (decisions.includes("deny")) {
      return { allowed: false, decision: "deny", reason: "policy-deny" };
    }
    if (decisions.includes("allow")) {
      return { allowed: true, decision: "allow", reason: "policy-allow" };
    }
    return { allowed: false, decision: "deny", reason: "default-deny" };
  }

  /** Whether an owner is currently loaded according to the host hook. */
  hasOwner(owner: string): boolean {
    return typeof owner === "string" && OWNER_ID.test(owner) && this.ownerExists(owner);
  }

  // ---- Audit ----

  /** Bounded decision audit, oldest first; optional filter by declared owner. */
  audit(owner?: string): AuthorizationAuditEvent[] {
    const list =
      owner === undefined
        ? this.auditList
        : this.auditList.filter((event) => event.owner === owner);
    return list.map((event) => ({ ...event }));
  }

  clearAudit(owner?: string): number {
    if (owner === undefined) {
      const count = this.auditList.length;
      this.auditList.length = 0;
      return count;
    }
    let removed = 0;
    for (let index = this.auditList.length - 1; index >= 0; index -= 1) {
      if (this.auditList[index].owner === owner) {
        this.auditList.splice(index, 1);
        removed += 1;
      }
    }
    return removed;
  }

  dispose(): void {
    this.policies.clear();
    this.auditList.length = 0;
  }

  // ---- Internals ----

  private recordAudit(
    owner: string,
    capability: string,
    resource: string | undefined,
    context: AuthorizationContext | undefined,
    result: AuthorizationResult,
  ): void {
    const event: AuthorizationAuditEvent = {
      id: ++this.auditSeq,
      at: Date.now(),
      owner: typeof owner === "string" ? cleanText(owner, 64) : "",
      capability: typeof capability === "string" ? cleanText(capability, 96) : "",
      ...(typeof resource === "string"
        ? { resource: cleanText(resource, AUTHORIZATION_LIMITS.resourceChars) }
        : {}),
      decision: result.decision,
      reason: result.reason,
    };
    if (context !== undefined) {
      if (typeof context.session === "string" && context.session.length > 0) {
        event.session = cleanText(context.session, AUTHORIZATION_LIMITS.contextChars);
      }
      if (typeof context.block === "string" && context.block.length > 0) {
        event.block = cleanText(context.block, AUTHORIZATION_LIMITS.contextChars);
      }
    }
    this.auditList.push(event);
    if (this.auditList.length > AUTHORIZATION_LIMITS.audit) {
      this.auditList.splice(0, this.auditList.length - AUTHORIZATION_LIMITS.audit);
    }
  }

  private requireOwnerId(owner: string): void {
    if (typeof owner !== "string" || !OWNER_ID.test(owner)) {
      throw new KernelError("ERR_KERNEL_INVALID", `invalid owner id: ${String(owner)}`);
    }
  }

  private requireCapability(capability: string): void {
    if (typeof capability !== "string" || !CAPABILITY.test(capability)) {
      throw new KernelError(
        "ERR_KERNEL_INVALID",
        `invalid authorization capability: ${String(capability)}`,
      );
    }
  }

  private report(
    owner: string,
    level: "info" | "warn" | "error",
    message: string,
    code?: string,
  ): void {
    if (this.reportSink === undefined) return;
    try {
      this.reportSink(owner, level, message, code);
    } catch {
      // Diagnostics must never break authorization decisions.
    }
  }
}
