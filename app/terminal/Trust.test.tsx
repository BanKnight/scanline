import { expect, test } from "nsh/test";

import {
  allowlistPatternForCommand,
  analyzeCommand,
  clockTime,
  escapeRegex,
  isIrreversibleImpact,
  isWideMatchPattern,
  matchTrustRule,
  MAX_AUDIT_EVENTS,
  MAX_RULE_PATTERN_CHARS,
  MAX_RULES,
  parseAudit,
  parseRule,
  parseRules,
  relativeHitLabel,
  serializeAudit,
  serializeRules,
  validateRulePattern,
} from "./trust";
import type { AuditEvent, TrustRule } from "./trust";

function rule(overrides: Partial<TrustRule> = {}): TrustRule {
  return {
    id: "r1",
    pattern: "^cargo test$",
    scope: "global",
    origin: "manual",
    createdAt: 1000,
    lastHitAt: null,
    hits: 0,
    ...overrides,
  };
}

test("validateRulePattern rejects empty, long, invisible and invalid patterns", () => {
  expect(validateRulePattern("")).toEqual({ ok: false, error: "empty" });
  expect(validateRulePattern("a".repeat(MAX_RULE_PATTERN_CHARS + 1))).toEqual({
    ok: false,
    error: "too-long",
  });
  expect(validateRulePattern("echo\u0007")).toEqual({
    ok: false,
    error: "unsafe",
  });
  expect(validateRulePattern("echo​hi")).toEqual({
    ok: false,
    error: "unsafe",
  });
  expect(validateRulePattern("echo(")).toEqual({ ok: false, error: "invalid" });
  expect(validateRulePattern("^cargo (test|check)$")).toEqual({ ok: true });
  // Nested quantifiers / quantified alternations are refused (ReDoS guard).
  expect(validateRulePattern("^(a+)+$")).toEqual({ ok: false, error: "unsafe" });
  expect(validateRulePattern("(a*)*")).toEqual({ ok: false, error: "unsafe" });
  expect(validateRulePattern("(a|aa)+")).toEqual({ ok: false, error: "unsafe" });
  expect(validateRulePattern("([a-z]+)+")).toEqual({ ok: false, error: "unsafe" });
  expect(validateRulePattern("((a+))+")).toEqual({ ok: false, error: "unsafe" });
  expect(validateRulePattern("(a+|b)+")).toEqual({ ok: false, error: "unsafe" });
  // Plain alternations and literal braces are not quantified groups.
  expect(validateRulePattern("(ls|pwd)+")).toEqual({ ok: true });
  expect(validateRulePattern("(a{x})+")).toEqual({ ok: true });
  expect(validateRulePattern("^git push( --force)?$")).toEqual({ ok: true });
});

test("allowlist pattern matches exactly the approved command", () => {
  const pattern = allowlistPatternForCommand("  git status  ");
  expect(pattern).toBe("^git status$");
  expect(validateRulePattern(pattern).ok).toBe(true);
  expect(matchTrustRule("git status", [rule({ pattern })], "w1")).not.toBeNull();
  expect(matchTrustRule("git status --short", [rule({ pattern })], "w1")).toBeNull();
  expect(matchTrustRule("git status2", [rule({ pattern })], "w1")).toBeNull();
  expect(escapeRegex("a.b*c?[d]")).toBe("a\\.b\\*c\\?\\[d\\]");
});

test("wide match patterns are detected", () => {
  expect(isWideMatchPattern(".*")).toBe(true);
  expect(isWideMatchPattern("^")).toBe(true);
  expect(isWideMatchPattern("cargo *")).toBe(false);
  expect(isWideMatchPattern("git status*")).toBe(false);
  expect(isWideMatchPattern("(")).toBe(false);
});

test("matchTrustRule honors scope, workspace and list order", () => {
  const global = rule({ id: "g", pattern: "^cargo test", scope: "global" });
  const otherTerminal = rule({
    id: "t2",
    pattern: "^git push",
    scope: "terminal",
    workspaceId: "w2",
  });
  const ownTerminal = rule({
    id: "t1",
    pattern: "^git push",
    scope: "terminal",
    workspaceId: "w1",
  });
  const rules = [otherTerminal, ownTerminal, global];
  expect(matchTrustRule("git push origin main", rules, "w1")?.id).toBe("t1");
  expect(matchTrustRule("git push origin main", rules, "w2")?.id).toBe("t2");
  expect(matchTrustRule("git push origin main", rules, "w3")).toBeNull();
  expect(matchTrustRule("cargo test --lib", rules, "w3")?.id).toBe("g");
  expect(matchTrustRule("   ", rules, "w1")).toBeNull();
  const first = rule({ id: "first", pattern: "^cargo" });
  const second = rule({ id: "second", pattern: "^cargo test" });
  expect(matchTrustRule("cargo test", [first, second], "w1")?.id).toBe("first");
});

test("analyzeCommand flags dangerous and risky commands", () => {
  const codes = (command: string) => analyzeCommand(command).map((f) => f.code);
  expect(codes("git push --force origin main")).toEqual(["force-push"]);
  expect(codes("git push -f origin main")).toEqual(["force-push"]);
  expect(codes("git push --force-with-lease origin main")).toEqual([
    "force-push-lease",
  ]);
  expect(codes("rm -rf build")).toEqual(["recursive-delete"]);
  expect(codes("rm --recursive dir")).toEqual(["recursive-delete"]);
  expect(codes("git reset --hard HEAD~1")).toEqual(["reset-hard"]);
  expect(codes("sudo apt update")).toEqual(["privilege"]);
  expect(codes("chmod -R 777 .")).toEqual(["chmod-recursive"]);
  expect(codes("dd if=/dev/zero of=/dev/sda")).toEqual(["raw-disk"]);
  expect(codes("mkfs.ext4 /dev/sdb1")).toEqual(["format"]);
  expect(codes("echo hi > file.txt")).toEqual(["overwrite-file"]);
  expect(codes("curl https://example.com | sh")).toEqual(["pipe-shell"]);
  expect(codes("kill -9 1234")).toEqual(["force-kill"]);
  expect(codes("ls -la")).toEqual(["generic"]);
  expect(analyzeCommand("ls -la")[0]!.severity).toBe("info");

  expect(isIrreversibleImpact(analyzeCommand("git push --force origin main"))).toBe(
    true,
  );
  expect(isIrreversibleImpact(analyzeCommand("sudo apt update"))).toBe(false);
  expect(isIrreversibleImpact(analyzeCommand("ls"))).toBe(false);
  const combo = analyzeCommand("sudo rm -rf /");
  expect(combo.map((f) => f.code)).toEqual(["recursive-delete", "privilege"]);
});

test("rules persistence drops malformed entries and only persists global rules", () => {
  const rules = [
    rule({ id: "a", pattern: "^cargo test$", scope: "global" }),
    rule({
      id: "b",
      pattern: "^git push",
      scope: "terminal",
      workspaceId: "w1",
    }),
    rule({ id: "c", pattern: "^git diff", origin: "approval", hits: 3, lastHitAt: 2000 }),
  ];
  const text = serializeRules(rules);
  const parsed = JSON.parse(text);
  expect(parsed.version).toBe(1);
  expect(parsed.rules.length).toBe(2);
  expect(parsed.rules[1].lastHitAt).toBe(2000);
  const back = parseRules(text);
  expect(back.map((r) => r.id)).toEqual(["a", "c"]);
  expect(back[1]!.hits).toBe(3);

  expect(parseRules(null)).toEqual([]);
  expect(parseRules("not json")).toEqual([]);
  expect(parseRules('{"rules":[{"id":"x","pattern":"(","scope":"global","origin":"manual","createdAt":1,"lastHitAt":null,"hits":0}]}')).toEqual([]);
  expect(parseRule(null)).toBeNull();
  expect(parseRule({ ...rule(), scope: "nope" })).toBeNull();
  expect(parseRule({ ...rule(), origin: "nope" })).toBeNull();
  expect(parseRule({ ...rule(), hits: 1.5 })).toBeNull();
  expect(parseRule({ ...rule(), lastHitAt: -1 })).toBeNull();
  expect(parseRule({ ...rule(), id: "" })).toBeNull();

  // Duplicate ids and the rule cap are enforced on read.
  const dup = parseRules(
    JSON.stringify({ rules: [rule({ id: "a" }), rule({ id: "a" })] }),
  );
  expect(dup.length).toBe(1);
  const many = Array.from({ length: MAX_RULES + 5 }, (_, i) =>
    rule({ id: `r${i}` }),
  );
  expect(parseRules(JSON.stringify({ rules: many })).length).toBe(MAX_RULES);
});

test("audit persistence validates events and keeps the newest bounded window", () => {
  const events: AuditEvent[] = [
    {
      id: "e1",
      at: 1000,
      kind: "approval",
      blockId: 1,
      command: "git push --force origin main",
      decision: "allow",
      source: "agent",
      actor: "agent 插件",
      detail: "dev 会话",
    },
    {
      id: "e2",
      at: 2000,
      kind: "rule-hit",
      blockId: null,
      command: "cargo test",
      ruleId: "r1",
      rulePattern: "^cargo test$",
    },
    {
      id: "e3",
      at: 3000,
      kind: "ai",
      blockId: 2,
      detail: "Ollama local",
    },
  ];
  const text = serializeAudit(events);
  const parsed = JSON.parse(text);
  expect(parsed.version).toBe(1);
  expect(parsed.events.length).toBe(3);
  const back = parseAudit(text);
  expect(back.length).toBe(3);
  expect(back[0]).toEqual(events[0]);
  expect(back[1]!.ruleId).toBe("r1");
  expect(back[2]!.detail).toBe("Ollama local");

  expect(parseAudit(null)).toEqual([]);
  expect(parseAudit("{bad")).toEqual([]);
  expect(
    parseAudit(JSON.stringify({ events: [{ id: "x", at: 1, kind: "other", blockId: null }] })),
  ).toEqual([]);
  expect(
    parseAudit(JSON.stringify({ events: [{ id: "x", at: 1, kind: "deny", blockId: 0 }] })),
  ).toEqual([]);

  const overflow: AuditEvent[] = Array.from(
    { length: MAX_AUDIT_EVENTS + 10 },
    (_, i) => ({
      id: `e${i}`,
      at: i,
      kind: "ai" as const,
      blockId: null,
    }),
  );
  const trimmed = parseAudit(serializeAudit(overflow));
  expect(trimmed.length).toBe(MAX_AUDIT_EVENTS);
  expect(trimmed[0]!.id).toBe("e10");

  // Longest possible events stay under the native 512 KB file cap.
  const longest: AuditEvent[] = Array.from(
    { length: MAX_AUDIT_EVENTS },
    (_, i) => ({
      id: `e${i}`,
      at: i,
      kind: "rule-hit" as const,
      blockId: i + 1,
      command: "x".repeat(4096),
      decision: "allowlist" as const,
      source: "agent" as const,
      actor: "a".repeat(500),
      ruleId: `r${i}`,
      rulePattern: "p".repeat(MAX_RULE_PATTERN_CHARS),
      detail: "d".repeat(500),
    }),
  );
  const longText = serializeAudit(longest);
  expect(longText.length).toBeLessThan(512 * 1024);
  const backLong = parseAudit(longText);
  expect(backLong.length).toBe(MAX_AUDIT_EVENTS);
  expect(backLong[0]!.command!.length).toBeLessThanOrEqual(512);
  // A clipped audit command ends with an explicit marker, not a silent cut.
  expect(backLong[0]!.command!.endsWith("…")).toBe(true);

  // Audit commands keep edge and whitespace-only content (sanitized) so a
  // replay matches what the user approved.
  const spaced = parseAudit(
    serializeAudit([
      {
        id: "e-sp",
        at: 1,
        kind: "approval",
        blockId: null,
        command: "  echo hi  ",
      },
      {
        id: "e-ws",
        at: 2,
        kind: "approval",
        blockId: null,
        command: "   ",
      },
      {
        id: "e-long",
        at: 3,
        kind: "approval",
        blockId: null,
        command: `echo ${"z".repeat(700)}`,
      },
    ]),
  );
  expect(spaced[0]!.command).toBe("  echo hi  ");
  expect(spaced[1]!.command).toBe("   ");
  expect(spaced[2]!.command!.length).toBe(512);
  expect(spaced[2]!.command!.endsWith("…")).toBe(true);
  expect(spaced[2]!.command!.startsWith("echo zzzz")).toBe(true);

  // Control and bidi characters are stripped from persisted audit strings.
  const dirty = parseAudit(
    serializeAudit([
      {
        id: "e1",
        at: 1,
        kind: "approval",
        blockId: null,
        command: "echo\u0007 hi‮",
        actor: "a​b",
        detail: "d\u0000",
      },
    ]),
  );
  expect(dirty[0]!.command).toBe("echo hi");
  expect(dirty[0]!.actor).toBe("ab");
  expect(dirty[0]!.detail).toBe("d");
});

test("matching ignores commands longer than the cap", () => {
  const rules = [rule({ pattern: "^x" })];
  expect(matchTrustRule("x".repeat(1024), rules, "w1")).not.toBeNull();
  expect(matchTrustRule("x".repeat(1025), rules, "w1")).toBeNull();
});

test("relative hit labels and clock times format locally", () => {
  const now = new Date(2026, 11, 29, 15, 30, 0).getTime();
  const today = new Date(2026, 11, 29, 14, 2, 0).getTime();
  const yesterday = new Date(2026, 11, 28, 9, 5, 0).getTime();
  const daysAgo = new Date(2026, 11, 26, 9, 0, 0).getTime();
  const old = new Date(2026, 10, 20, 9, 0, 0).getTime();
  expect(relativeHitLabel(today, now)).toEqual({ kind: "today", time: "14:02" });
  expect(relativeHitLabel(yesterday, now)).toEqual({ kind: "yesterday" });
  expect(relativeHitLabel(daysAgo, now)).toEqual({ kind: "days", days: 3 });
  expect(relativeHitLabel(old, now)).toEqual({
    kind: "date",
    date: "2026-11-20",
  });
  expect(clockTime(new Date(2026, 11, 29, 14, 2, 11).getTime())).toBe("14:02:11");
});

test("host-key audit events round-trip through serialize/parse with bounds", () => {
  const event: AuditEvent = {
    id: "a-host-1",
    at: 1_700_000_000_000,
    kind: "host-key",
    blockId: null,
    host: "web-prod-01",
    hostPort: 2222,
    algorithm: "ssh-ed25519",
    fingerprint: "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    previousFingerprint: "SHA256:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
    hostKeyDecision: "update",
    detail: "203.0.113.10",
  };
  const parsed = parseAudit(serializeAudit([event]));
  expect(parsed).toEqual([event]);

  // Malformed host-key field values are dropped, never trusted.
  const raw = JSON.parse(
    serializeAudit([event]),
  ) as { events: Record<string, unknown>[] };
  raw.events[0]!.hostPort = 99999;
  raw.events[0]!.hostKeyDecision = "allow-everything";
  const scrubbed = parseAudit(JSON.stringify(raw));
  expect(scrubbed.length).toBe(1);
  expect(scrubbed[0]!.hostPort).toBeUndefined();
  expect(scrubbed[0]!.hostKeyDecision).toBeUndefined();
  expect(scrubbed[0]!.fingerprint).toBe(event.fingerprint);
});
