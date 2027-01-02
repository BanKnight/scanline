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
  parseOsc7501,
  parseProgramStatus,
  parseScanlineProtocol,
  programStatusFromState,
  programStatusQueryReply,
  ProgramStatusStore,
  switchAgentPreset,
  type ProgramStatusReport,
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

function b64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function reportInfo(overrides: Partial<ProgramStatusReport> = {}): ProgramStatusReport {
  return {
    state: "working",
    id: "",
    kind: null,
    progress: null,
    app: null,
    title: null,
    message: null,
    ...overrides,
  };
}

test("parses OSC 7501 program status reports with strict validation", () => {
  const msg = b64("Deploying v2.4.1");
  expect(
    parseOsc7501(`7501;state=working:app=deploy:progress=40:msg=${msg}`),
  ).toEqual({
    kind: "program-status",
    report: {
      state: "working",
      id: "",
      kind: null,
      progress: 40,
      app: "deploy",
      title: null,
      message: "Deploying v2.4.1",
    },
  });
  // blocked keeps kind/progress; other states clear them.
  expect(
    parseOsc7501(
      "7501;state=blocked:kind=permission:progress=80:app=terraform:title=" +
        b64("Terraform") +
        ":msg=" +
        b64("Apply 3 to add?"),
    ),
  ).toEqual({
    kind: "program-status",
    report: {
      state: "blocked",
      id: "",
      kind: "permission",
      progress: 80,
      app: "terraform",
      title: "Terraform",
      message: "Apply 3 to add?",
    },
  });
  const done = parseOsc7501(
    "7501;state=done:kind=permission:progress=20:id=build/test:app=x",
  );
  expect(done?.kind).toBe("program-status");
  if (done?.kind === "program-status") {
    expect(done.report.state).toBe("done");
    expect(done.report.id).toBe("build/test");
    expect(done.report.kind).toBe(null);
    expect(done.report.progress).toBe(null);
  }
  // Unknown keys, malformed pairs and out-of-range progress are ignored
  // without dropping the rest of the report.
  const messy = parseOsc7501(
    "7501;state=working:oops:future=yes:kind=question:progress=200:app=bad app:x=1",
  );
  expect(messy?.kind).toBe("program-status");
  if (messy?.kind === "program-status") {
    expect(messy.report.state).toBe("working");
    expect(messy.report.kind).toBe(null);
    expect(messy.report.progress).toBe(null);
    expect(messy.report.app).toBe(null);
  }
  // Unknown state, bad base64, control characters and bad ids reject the report.
  expect(parseOsc7501("7501;state=busy")).toBe(null);
  expect(parseOsc7501("7501;app=deploy")).toBe(null);
  expect(parseOsc7501("7501;state=working:msg=Q")).toBe(null);
  expect(parseOsc7501(`7501;state=working:msg=${b64("a\nb")}`)).toBe(null);
  expect(
    parseOsc7501("7501;state=working:id=a/b/c/d/e/f/g/h/i"),
  ).toBe(null);
  expect(parseOsc7501("7501;state=working:id=a//b")).toBe(null);
  // A pair with characters outside the value set is skipped, not rejected.
  const badApp = parseOsc7501("7501;state=working:app=bad unit");
  expect(badApp?.kind).toBe("program-status");
  if (badApp?.kind === "program-status") expect(badApp.report.app).toBe(null);
  expect(parseOsc7501(`7501;state=working:title=${"A".repeat(260)}`)).toBe(null);
  expect(parseOsc7501(`7501;state=working:${"k".repeat(17)}=x`)).toBe(null);
  expect(
    parseOsc7501(`7501;state=working:msg=${"A".repeat(3000)}`),
  ).toBe(null);
  // Invisible format marks are stripped after decoding (bidi override,
  // soft hyphen, isolate, variation selector supplement, tag characters).
  const bidi = parseOsc7501(
    `7501;state=working:title=${b64("‮o­⁦k󠄀🏴󠁡󠄀")}`,
  );
  expect(bidi?.kind).toBe("program-status");
  if (bidi?.kind === "program-status") expect(bidi.report.title).toBe("ok🏴");
  // Lookalike blank separators normalize to ASCII spaces; tabs reject.
  const blanks = parseOsc7501(
    `7501;state=working:title=${b64("a b　c")}`,
  );
  expect(blanks?.kind).toBe("program-status");
  if (blanks?.kind === "program-status") {
    expect(blanks.report.title).toBe("a b c");
  }
  expect(parseOsc7501(`7501;state=working:title=${b64("a\tb")}`)).toBe(null);
  // The sequence cap counts UTF-8 bytes, not UTF-16 code units: 1500
  // four-byte characters pass the unit count but exceed 4096 bytes.
  expect(
    parseOsc7501(`7501;state=working:app=${"\u{1F600}".repeat(1500)}`),
  ).toBe(null);
  // A query over the byte cap is rejected before query detection.
  expect(parseOsc7501(`7501;?${" ".repeat(4100)}`)).toBe(null);
  // Query detection keeps the terminator for the reply.
  expect(parseOsc7501("7501;?", true)).toEqual({
    kind: "program-status-query",
    bel: true,
  });
  expect(parseOsc7501("7501; ? ", false)).toEqual({
    kind: "program-status-query",
    bel: false,
  });
  expect(programStatusQueryReply(true)).toBe(
    "\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\x07",
  );
  expect(programStatusQueryReply(false).endsWith("\x1b\\")).toBe(true);
  expect(programStatusFromState("done")).toBe("finished");
  expect(programStatusFromState("blocked")).toBe("waiting-on-user");
  expect(programStatusFromState("clear")).toBe(null);
});

test("program status store keeps a record tree, clears subtrees and ranks summaries", () => {
  const store = new ProgramStatusStore();
  expect(store.summary()).toBe(null);
  store.apply(reportInfo({ state: "idle", app: "deploy", title: "Ready" }));
  expect(store.summary()).toEqual({
    state: "idle",
    status: "idle",
    id: "",
    app: "deploy",
    title: "Ready",
    message: null,
    kind: null,
    progress: null,
  });
  store.apply(reportInfo({ state: "clear" }));
  expect(store.summary()).toBe(null);
  store.apply(reportInfo({ state: "working", app: "deploy", message: "Deploying" }));
  expect(store.summary()?.status).toBe("working");
  expect(store.summary()?.message).toBe("Deploying");
  store.apply(
    reportInfo({ state: "working", id: "us-east", title: "US East", message: "Pushing" }),
  );
  expect(store.summary()?.id).toBe("us-east");
  expect(store.summary()?.app).toBe("deploy");
  store.apply(
    reportInfo({ state: "blocked", kind: "question", id: "eu-west", message: "Approve?" }),
  );
  expect(store.summary()?.status).toBe("waiting-on-user");
  expect(store.summary()?.message).toBe("Approve?");
  expect(store.summary()?.kind).toBe("question");
  // Updating a record without fields drops the missing ones.
  store.apply(reportInfo({ state: "done", id: "us-east", title: "US East" }));
  expect(store.summary()?.status).toBe("waiting-on-user");
  store.apply(reportInfo({ state: "clear", id: "eu-west" }));
  // Clearing a child id removes that record and its subtree only: the root
  // working record wins over the done child again.
  expect(store.summary()?.id).toBe("");
  expect(store.summary()?.message).toBe("Deploying");
  expect(store.summary()?.status).toBe("working");
  store.apply(reportInfo({ state: "clear", id: "missing" }));
  expect(store.size).toBe(2);

  // Subtree clear removes the record and its children, not siblings.
  const tree = new ProgramStatusStore();
  tree.apply(reportInfo({ state: "working", app: "deploy" }));
  tree.apply(reportInfo({ state: "working", id: "build" }));
  tree.apply(reportInfo({ state: "working", id: "build/test" }));
  tree.apply(reportInfo({ state: "working", id: "lint" }));
  expect(tree.size).toBe(4);
  expect(tree.apply(reportInfo({ state: "clear", id: "build" }))).toBe(true);
  expect(tree.size).toBe(2);
  expect(tree.summary()?.id).toBe("lint");
  expect(tree.apply(reportInfo({ state: "clear", id: "build" }))).toBe(false);
  expect(tree.effectiveApp("lint")).toBe("deploy");

  // Seen drops done records; prompt drops working/blocked records.
  store.apply(reportInfo({ state: "done", id: "build" }));
  expect(store.dropDone()).toBe(true);
  expect(store.summary()?.status).toBe("working");
  expect(store.size).toBe(1);
  expect(store.dropWorkingAndBlocked()).toBe(true);
  expect(store.summary()).toBe(null);
  expect(store.size).toBe(0);
  // Cap at MAX_PROGRAM_RECORDS evicting the oldest update.
  const big = new ProgramStatusStore();
  big.apply(reportInfo({ state: "working", app: "root", message: "root" }));
  big.apply(reportInfo({ state: "working", id: "child" }));
  for (let i = 0; i < 300; i += 1) {
    big.apply(reportInfo({ state: "working", id: `task/${i}` }));
  }
  expect(big.size).toBe(256);
  expect(big.effectiveApp("child")).toBe(null);
  expect(big.apply(reportInfo({ state: "clear" }))).toBe(true);
  expect(big.size).toBe(0);
});

test("block store records OSC 7501 metadata, progress and clear", () => {
  const store = new BlockStore({ now: () => 1000 });
  const transcript =
    `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}terraform apply\r\n${ESC}]133;C${BEL}` +
    `${ESC}]7501;state=working:app=terraform:progress=40:title=${b64("Terraform")}:msg=${b64("Applying")}${BEL}out\r\n` +
    `${ESC}]7501;state=blocked:kind=permission:app=terraform:progress=0:title=${b64("Terraform")}:msg=${b64("Approve?")}${ST}` +
    `${ESC}]7501;?${BEL}` +
    `${ESC}]133;D;0${BEL}`;
  const items = store.feed(transcript);
  const protocols = items.filter((item) => item.type === "protocol");
  expect(protocols.length).toBe(3);
  expect(protocols[2]!.event.kind).toBe("program-status-query");
  const block = store.blocks[0]!;
  expect(block.state).toBe("done");
  expect(block.output).toBe("out");
  expect(block.programStatus).toBe("waiting-on-user");
  expect(block.programApp).toBe("terraform");
  expect(block.programTitle).toBe("Terraform");
  expect(block.programMessage).toBe("Approve?");
  expect(block.programKind).toBe("permission");
  expect(block.progress).toEqual({ state: "warning", value: 0 });

  // A clear while running resets the active block's program metadata.
  const store2 = new BlockStore({ now: () => 1000 });
  store2.feed(
    `${ESC}]133;A${BEL}$${ESC}]133;B${BEL}make${ESC}]133;C${BEL}` +
      `${ESC}]7501;state=working:app=make:progress=50${BEL}` +
      `${ESC}]7501;state=clear${BEL}`,
  );
  const running = store2.blocks[0]!;
  expect(running.state).toBe("running");
  expect(running.programStatus).toBe(null);
  expect(running.programApp).toBe(null);
  expect(running.progress).toBe(null);
});
