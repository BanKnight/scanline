import { expect, test } from "nsh/test";

import type { CommandBlock } from "../terminal/blocks";
import {
  EXPLAIN_COMMAND_CHARS,
  EXPLAIN_OUTPUT_CHARS,
  EXPLAIN_TASK_CHARS,
  MAX_GHOST_PREFIX_CHARS,
  buildExplainMessages,
  buildFixMessages,
  buildGhostMessages,
  buildNlCommandMessages,
  explainBlockPreview,
  explainTaskInfo,
  extractCommandCandidate,
} from "./prompts";

const BIDI = String.fromCodePoint(0x202e);
const ISOLATE = String.fromCodePoint(0x2066);
const ZERO_WIDTH = String.fromCodePoint(0x200b);
const SOFT_HYPHEN = String.fromCodePoint(0x00ad);
const VARIATION = String.fromCodePoint(0xfe0f);
const TAG = String.fromCodePoint(0xe0041);
const NBSP = String.fromCodePoint(0x00a0);
const IDEOGRAPHIC_SPACE = String.fromCodePoint(0x3000);
const BEL = String.fromCharCode(0x07);
const C1 = String.fromCharCode(0x85);
const TAB = String.fromCharCode(0x09);

function promptPayload(messages: { content: string }[]): {
  command: string;
  output: string;
  task?: string;
} {
  const text = messages[1]!.content;
  return JSON.parse(text.slice(text.indexOf("{")));
}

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
    programApp: null,
    programTitle: null,
    programMessage: null,
    programKind: null,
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

  const finished = buildExplainMessages(
    { ...block(), exitCode: 0, output: "ok" },
    "en-US",
  );
  expect(finished[0]!.content).toContain("what the terminal command block did");
  expect(finished[1]!.content).toContain('"exit_code":0');
  expect(explain[0]!.content).toContain("why the command failed");

  // An optional plugin task is sent as untrusted goal hint data.
  const tasked = buildExplainMessages(block(), "en-US", "explain failure");
  expect(tasked[0]!.content).toContain("untrusted plugin-provided data");
  const taskedPayload = JSON.parse(
    tasked[1]!.content.slice(tasked[1]!.content.indexOf("{")),
  );
  expect(taskedPayload.task).toBe("explain failure");

  // Preview matches what the prompt receives and flags clipped fields.
  const shortPreview = explainBlockPreview({ ...block(), command: "ls", output: "a\nb" });
  expect(shortPreview.command).toBe("ls");
  expect(shortPreview.output).toBe("a\nb");
  expect(shortPreview.commandTruncated).toBe(false);
  expect(shortPreview.outputTruncated).toBe(false);
  const longPreview = explainBlockPreview({
    ...block(),
    command: "a".repeat(EXPLAIN_COMMAND_CHARS + 20),
    output: "b".repeat(EXPLAIN_OUTPUT_CHARS + 20),
  });
  expect(longPreview.commandTruncated).toBe(true);
  expect(longPreview.outputTruncated).toBe(true);
  expect(longPreview.command.length).toBe(EXPLAIN_COMMAND_CHARS + 1);
  expect(longPreview.output.length).toBe(EXPLAIN_OUTPUT_CHARS + 1);

  const fix = buildFixMessages(block(), "en-US");
  expect(fix[0]!.content).toContain("single line");
  expect(fix[0]!.content).toContain("never executed automatically");
  expect(fix[1]!.content).toContain('"command":"make test"');
});

test("explain payload, preview and fix prompt share one sanitized clipped source", () => {
  const dirty = {
    ...block(),
    command:
      `echo${BIDI}${ISOLATE}${ZERO_WIDTH}${SOFT_HYPHEN}${VARIATION}${TAG}${NBSP}` +
      `safe${IDEOGRAPHIC_SPACE}${TAB}${BEL}${C1} `,
    output: `line${BIDI}1${ZERO_WIDTH}${SOFT_HYPHEN}${VARIATION}${TAG}${C1}\n` +
      `line${NBSP}2${IDEOGRAPHIC_SPACE}${BIDI}${TAB}end`,
  };
  const task = `goal${BIDI}${ISOLATE}${ZERO_WIDTH}${SOFT_HYPHEN}${VARIATION}${TAG}${BEL}` +
    `${NBSP}${IDEOGRAPHIC_SPACE}`;
  const preview = explainBlockPreview(dirty);
  const explain = buildExplainMessages(dirty, "en-US", task);
  const body = promptPayload(explain);
  const fixBody = promptPayload(buildFixMessages(dirty, "en-US"));

  // Preview, audit command and provider payload are byte-for-byte equal.
  expect(preview.command).toBe("echo safe   ");
  expect(preview.output).toBe("line1\nline 2 \tend");
  expect(body.command).toBe(preview.command);
  expect(body.output).toBe(preview.output);
  expect(fixBody.command).toBe(preview.command);
  expect(fixBody.output).toBe(preview.output);
  expect(body.task).toBe("goal  ");

  for (const value of [preview.command, preview.output, body.task ?? "", explain[0]!.content]) {
    for (const mark of [BIDI, ISOLATE, ZERO_WIDTH, SOFT_HYPHEN, VARIATION, TAG, NBSP, IDEOGRAPHIC_SPACE, BEL, C1]) {
      expect(value.includes(mark)).toBe(false);
    }
  }

  // Sanitizing happens before clipping: 30 invisible marks do not eat into
  // the visible budget, and truncation is flagged from the cleaned text.
  const padded = {
    ...block(),
    command: `${BIDI.repeat(30)}${"x".repeat(EXPLAIN_COMMAND_CHARS)}`,
    output: `${ZERO_WIDTH.repeat(30)}${"y".repeat(EXPLAIN_OUTPUT_CHARS)}`,
  };
  const paddedPreview = explainBlockPreview(padded);
  const paddedBody = promptPayload(buildExplainMessages(padded, "en-US"));
  expect(paddedPreview.commandTruncated).toBe(false);
  expect(paddedPreview.outputTruncated).toBe(false);
  expect(paddedPreview.command.length).toBe(EXPLAIN_COMMAND_CHARS);
  expect(paddedPreview.output.length).toBe(EXPLAIN_OUTPUT_CHARS);
  expect(paddedBody.command).toBe(paddedPreview.command);
  expect(paddedBody.output).toBe(paddedPreview.output);

  // Clipping never splits a surrogate pair at the limit boundary.
  const surrogate = String.fromCodePoint(0x1f600);
  const emoji = explainBlockPreview({
    ...block(),
    command: `${"a".repeat(EXPLAIN_COMMAND_CHARS - 1)}${surrogate}b`,
  });
  expect(emoji.commandTruncated).toBe(true);
  expect(emoji.command.endsWith("a…")).toBe(true);
  expect(emoji.command.length).toBe(EXPLAIN_COMMAND_CHARS);
  // Task hints are clipped after sanitizing too.
  const longTask = `${BIDI}${"t".repeat(EXPLAIN_TASK_CHARS + 20)}`;
  const longTaskBody = promptPayload(buildExplainMessages(block(), "en-US", longTask));
  expect(longTaskBody.task?.length).toBe(EXPLAIN_TASK_CHARS);
  expect(explainTaskInfo(longTask).truncated).toBe(true);
  expect(explainTaskInfo(longTask).text).toBe(longTaskBody.task);
  expect(explainTaskInfo("short task").truncated).toBe(false);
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
