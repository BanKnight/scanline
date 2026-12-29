import { expect, test } from "nsh/test";

import type { CommandBlock } from "../terminal/blocks";
import {
  MAX_GHOST_PREFIX_CHARS,
  buildExplainMessages,
  buildFixMessages,
  buildGhostMessages,
  buildNlCommandMessages,
  extractCommandCandidate,
} from "./prompts";

function block(): CommandBlock {
  return {
    id: 7,
    prompt: "",
    command: "make test",
    output: "assertion failed",
    outputTruncated: false,
    executedAt: null,
    origin: "user",
    approval: null,
    aiExplain: null,
    starred: false,
    state: "done",
    startedAt: 1000,
    endedAt: 1200,
    exitCode: 2,
    progress: null,
    programStatus: null,
  };
}

test("explain and fix prompts wrap only this block as untrusted JSON", () => {
  const explain = buildExplainMessages(block(), "zh-CN");
  expect(explain.length).toBe(2);
  expect(explain[0]!.content).toContain("untrusted");
  expect(explain[0]!.content).toContain("Simplified Chinese");
  const payload = explain[1]!.content.slice(explain[1]!.content.indexOf("{"));
  const data = JSON.parse(payload);
  expect(data.untrusted).toBe(true);
  expect(data.command).toBe("make test");
  expect(data.output).toBe("assertion failed");
  expect(data.exit_code).toBe(2);

  const fix = buildFixMessages(block(), "en-US");
  expect(fix[0]!.content).toContain("single line");
  expect(fix[0]!.content).toContain("never executed automatically");
  expect(fix[1]!.content).toContain('"command":"make test"');
});

test("ghost and NL prompts clip user input and encode it as data", () => {
  const ghost = buildGhostMessages("x".repeat(MAX_GHOST_PREFIX_CHARS + 30));
  const ghostPayload = JSON.parse(ghost[1]!.content) as { partial_input: string };
  expect(ghostPayload.partial_input.length).toBe(MAX_GHOST_PREFIX_CHARS);
  const nl = buildNlCommandMessages('show "quotes"', "en-US");
  expect(nl[0]!.content).toContain("must be confirmed");
  expect(nl[1]!.content).toBe(JSON.stringify({ request: 'show "quotes"' }));
});

test("extractCommandCandidate accepts one command and rejects ambiguity", () => {
  expect(extractCommandCandidate("echo hi")).toBe("echo hi");
  expect(extractCommandCandidate("$ echo hi")).toBe("echo hi");
  expect(extractCommandCandidate("```bash\necho hi\n```")).toBe("echo hi");
  expect(extractCommandCandidate("```bash\r\necho hi\r\n```")).toBe("echo hi");
  expect(extractCommandCandidate("  echo hi  \n")).toBe("echo hi");
  expect(extractCommandCandidate("echo one\necho two")).toBe("");
  expect(extractCommandCandidate("")).toBe("");
  expect(extractCommandCandidate("$ ")).toBe("");
  expect(extractCommandCandidate("x".repeat(4097))).toBe("");
  expect(extractCommandCandidate("```\necho hi")).toBe("");
});
