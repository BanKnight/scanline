import { expect, test } from "nsh/test";

import {
  agentIdForName,
  agentLabel,
  agentStatusKey,
  appendAgentStep,
  applyAgentStatus,
  clearAgentAwaiting,
  DEFAULT_AGENT_ID,
  effectiveAgentStatus,
  formatTokens,
  hasAgentActivity,
  initialAgentState,
  localDayKey,
  markAgentAwaiting,
  markAgentWorking,
  MAX_AGENT_STEP_CHARS,
  MAX_AGENT_STEPS,
  parseOsc94,
  parseProgramStatus,
  parseScanlineProtocol,
  switchAgentPreset,
} from "./agent";
import { BlockStore, Osc133Parser } from "./blocks";

const ESC = "\x1b";
const BEL = "\x07";
const ST = `${ESC}\\`;

test("parses OSC 9;4 progress states, clamping and clearing", () => {
  expect(parseOsc94("9;4;0")).toEqual({ kind: "progress", progress: null });
  expect(parseOsc94("9;4;1;42")).toEqual({
    kind: "progress",
    progress: { state: "normal", value: 42 },
  });
  expect(parseOsc94("9;4;2;150")).toEqual({
    kind: "progress",
    progress: { state: "error", value: 100 },
  });
  expect(parseOsc94("9;4;4;0")).toEqual({
    kind: "progress",
    progress: { state: "warning", value: 0 },
  });
  expect(parseOsc94("9;4;3")).toEqual({
    kind: "progress",
    progress: { state: "indeterminate", value: null },
  });
  // Missing or malformed percentages stay indeterminate rather than guessing.
  expect(parseOsc94("9;4;1")).toEqual({
    kind: "progress",
    progress: { state: "normal", value: null },
  });
  expect(parseOsc94("9;4;1;abc")).toEqual({
    kind: "progress",
    progress: { state: "normal", value: null },
  });
  expect(parseOsc94("9;4;9;5")).toBe(null);
  expect(parseOsc94("9;3;1")).toBe(null);
  expect(parseOsc94("133;A")).toBe(null);
});

test("parses Scanline protocol verbs and drops unknown or unsafe input", () => {
  expect(parseScanlineProtocol("1337;Scanline;status;working;building")).toEqual({
    kind: "status",
    status: "working",
    action: "building",
  });
  expect(
    parseScanlineProtocol("1337;Scanline;agent;claude-code;waiting-on-user;run tests"),
  ).toEqual({
    kind: "agent-status",
    agentId: "claude-code",
    status: "waiting-on-user",
    action: "run tests",
  });
  expect(parseScanlineProtocol("1337;Scanline;agent;codex;failed")).toEqual({
    kind: "agent-status",
    agentId: "codex-cli",
    status: "failed",
    action: "",
  });
  expect(parseScanlineProtocol("1337;Scanline;step;done;read grid.rs")).toEqual({
    kind: "agent-step",
    kindOfStep: "done",
    text: "read grid.rs",
  });
  expect(parseScanlineProtocol("1337;Scanline;step;note;waiting")).toEqual({
    kind: "agent-step",
    kindOfStep: "note",
    text: "waiting",
  });
  expect(parseScanlineProtocol("1337;Scanline;ask;cargo bench;a;b")).toEqual({
    kind: "agent-ask",
    command: "cargo bench;a;b",
  });
  expect(parseScanlineProtocol("1337;Scanline;tokens;41200")).toEqual({
    kind: "agent-tokens",
    count: 41200,
  });
  expect(parseScanlineProtocol("1337;Scanline;tokens;999999999999")).toBe(null);
  expect(parseScanlineProtocol("1337;Scanline;tokens;0")).toBe(null);

  expect(parseScanlineProtocol("1337;Scanline;agent;cursor;working")).toBe(null);
  expect(parseScanlineProtocol("1337;Scanline;status;napping")).toBe(null);
  expect(parseScanlineProtocol("1337;Scanline;step;done")).toBe(null);
  expect(parseScanlineProtocol("1337;Scanline;ask;   ")).toBe(null);
  expect(parseScanlineProtocol("1337;Scanline;unknown;x")).toBe(null);
  expect(parseScanlineProtocol("1337;Other;status;working")).toBe(null);

  // Control characters and bidi marks are stripped; long text is clipped.
  const dirty = parseScanlineProtocol(
    `1337;Scanline;step;done;‮${"x".repeat(MAX_AGENT_STEP_CHARS + 40)}`,
  );
  expect(dirty?.kind).toBe("agent-step");
  if (dirty?.kind === "agent-step") {
    expect(dirty.text.length).toBe(MAX_AGENT_STEP_CHARS);
    expect(dirty.text.includes("‮")).toBe(false);
  }
});

test("agent state helpers cover steps, status, ask settling and presets", () => {
  expect(parseProgramStatus("waiting-on-user")).toBe("waiting-on-user");
  expect(parseProgramStatus("busy")).toBe(null);
  expect(agentIdForName("Claude_Code")).toBe("claude-code");
  expect(agentIdForName(" codex ")).toBe("codex-cli");
  expect(agentIdForName("vim")).toBe(null);
  expect(agentLabel(DEFAULT_AGENT_ID)).toBe("Claude Code");
  expect(agentStatusKey("waiting-on-user")).toBe("agent.status.waiting");

  let state = initialAgentState();
  expect(hasAgentActivity(state)).toBe(false);
  expect(effectiveAgentStatus(state)).toBe("idle");

  state = appendAgentStep(state, "done", "read grid.rs", 10);
  state = appendAgentStep(state, "note", "  ", 11);
  expect(state.steps.length).toBe(1);
  expect(hasAgentActivity(state)).toBe(true);

  state = applyAgentStatus(state, "working", "refactor tests");
  expect(state.status).toBe("working");
  expect(state.action).toBe("refactor tests");

  state = markAgentAwaiting(state, "cargo bench");
  expect(state.status).toBe("waiting-on-user");
  expect(state.awaiting).toBe("cargo bench");
  expect(effectiveAgentStatus(state)).toBe("waiting-on-user");

  const denied = clearAgentAwaiting(state, "idle");
  expect(denied.awaiting).toBe("");
  expect(denied.status).toBe("idle");

  const allowed = markAgentWorking(state, "cargo bench");
  expect(allowed.status).toBe("working");
  expect(allowed.awaiting).toBe("");

  let pruned = initialAgentState();
  for (let index = 0; index < MAX_AGENT_STEPS + 5; index += 1) {
    pruned = appendAgentStep(pruned, "done", `step ${index}`, index);
  }
  expect(pruned.steps.length).toBe(MAX_AGENT_STEPS);
  expect(pruned.steps[0]!.text).toBe("step 5");

  const switched = switchAgentPreset(pruned, "codex-cli");
  expect(switched.agentId).toBe("codex-cli");
  expect(switched.steps.length).toBe(0);
  expect(switchAgentPreset(switched, "codex-cli")).toBe(switched);
});

test("formats tokens compactly and keys the local day", () => {
  expect(formatTokens(0)).toBe("0");
  expect(formatTokens(850)).toBe("850");
  expect(formatTokens(41200)).toBe("41.2k");
  expect(formatTokens(1_250_000)).toBe("1.3M");
  expect(formatTokens(Number.NaN)).toBe("0");

  const at = new Date(2026, 11, 30, 23, 59).getTime();
  expect(localDayKey(at)).toBe("2026-12-30");
});

test("block store records progress and program status metadata without leaking text", () => {
  const store = new BlockStore({ now: () => 1000 });
  const transcript =
    `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}cargo bench\r\n${ESC}]133;C${BEL}` +
    `${ESC}]9;4;1;40${BEL}out\r\n` +
    `${ESC}]9;4;4;70${ST}` +
    `${ESC}]1337;Scanline;agent;codex;waiting-on-user;ask\r\n${BEL}` +
    `${ESC}]9;4;0${BEL}` +
    `${ESC}]133;D;0${BEL}`;
  const items = store.feed(transcript);
  expect(items.some((item) => item.type === "protocol")).toBe(true);
  const block = store.blocks[0]!;
  expect(block.state).toBe("done");
  expect(block.command).toBe("cargo bench");
  expect(block.output).toBe("out");
  // The last progress event cleared the bar; the program status remains.
  expect(block.progress).toBe(null);
  expect(block.programStatus).toBe("waiting-on-user");

  // Non-protocol OSC payloads never become protocol items.
  const parser = new Osc133Parser();
  const plain = parser.feed(`${ESC}]1337;Other;x${BEL}hello`);
  expect(plain.some((item) => item.type === "protocol")).toBe(false);
});
