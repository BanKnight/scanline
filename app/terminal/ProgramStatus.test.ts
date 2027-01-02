import { expect, test } from "nsh/test";
import type { TerminalRef } from "nsh/base";

import { TerminalSession } from "./session";
import type { TerminalTransport } from "./transport";

const ESC = "\x1b";
const BEL = "\x07";
const ST = `${ESC}\\`;

function fakeRef(): TerminalRef {
  return {
    node: {
      focus() {},
      blur() {},
      clearSelection() {},
      selectAll() {},
      measure: () => Promise.resolve(null),
      reveal() {},
      animateLayout() {},
    },
    write() {},
    reset() {},
    text: () => Promise.resolve(""),
    focus() {},
    clearInput() {},
  };
}

class FakePty implements TerminalTransport {
  private readonly pending: Uint8Array[] = [];
  private readonly waiters: ((chunk: Uint8Array) => void)[] = [];
  readonly writes: Uint8Array[] = [];
  closed = false;
  /** Mirrors the native foreground query; tests flip it to model a child. */
  foregroundShell = false;
  startRemote?: (cols: number, rows: number) => Promise<number>;

  spawn(): number {
    return 4321;
  }

  nextOutput(): Promise<Uint8Array> {
    const next = this.pending.shift();
    if (next !== undefined) return Promise.resolve(next);
    return new Promise<Uint8Array>((resolve) => this.waiters.push(resolve));
  }

  waitExit(): Promise<number | null> {
    return new Promise<number | null>(() => {});
  }

  write(data: Uint8Array) {
    this.writes.push(data);
  }

  resize() {}
  close() {
    this.closed = true;
  }
  invalidateForegroundCache() {}
  shellInForeground() {
    return this.foregroundShell;
  }

  feed(text: string) {
    const bytes = new TextEncoder().encode(text);
    const waiter = this.waiters.shift();
    if (waiter !== undefined) waiter(bytes);
    else this.pending.push(bytes);
  }

  writtenText(): string {
    const decoder = new TextDecoder();
    return this.writes.map((chunk) => decoder.decode(chunk)).join("");
  }
}

async function waitFor(
  predicate: () => boolean,
  label: string,
  timeout = 4000,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) {
      throw new Error(`condition not reached: ${label}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
}

async function runningSession(): Promise<{
  session: TerminalSession;
  pty: FakePty;
}> {
  const pty = new FakePty();
  const session = new TerminalSession("p1", {}, pty);
  session.attach("p1", fakeRef());
  await waitFor(() => session.status() === "running", "session running");
  return { session, pty };
}

test("in-band OSC 7501 queries get one bounded reply; host hooks never write", async () => {
  const { session, pty } = await runningSession();
  try {
    // A query printed while the shell itself owns the foreground prompt is
    // not answered: the reply would desync the shell's line editor.
    pty.foregroundShell = true;
    pty.feed(`${ESC}]7501;?${BEL}`);
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    expect(pty.writtenText()).toBe("");
    expect(session.inputLine.isKnown()).toBe(true);

    // A foreground child program asking gets BEL-terminated reply BEL.
    pty.foregroundShell = false;
    pty.feed(`${ESC}]7501;?${BEL}`);
    await waitFor(
      () => pty.writtenText().length > 0,
      "reply to BEL query",
    );
    expect(pty.writtenText()).toBe(
      `${ESC}]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth${BEL}`,
    );
    expect(session.inputLine.current()).toBe("");

    // ST-terminated query replies with ST.
    pty.writes.length = 0;
    pty.feed(`${ESC}]7501; ? ${ST}`);
    await waitFor(() => pty.writtenText().length > 0, "reply to ST query");
    expect(pty.writtenText()).toBe(
      `${ESC}]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth${ST}`,
    );

    // A host-hook query never writes to the PTY, even with a forged extra
    // `inBand` property on the event object.
    pty.writes.length = 0;
    session.reportProtocol({ kind: "program-status-query", bel: true });
    session.reportProtocol(
      Object.assign({ kind: "program-status-query" as const, bel: true }, {
        inBand: true,
      }),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    expect(pty.writtenText()).toBe("");

    // A malformed query is ignored, never echoed back.
    pty.feed(`${ESC}]7501;?junk${BEL}`);
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    expect(pty.writtenText()).toBe("");

    // Answering a query invalidates the tracked prompt line so rerun and
    // inject stay closed until the shell re-establishes the prompt.
    expect(session.inputLine.isKnown()).toBe(false);
    expect(session.injectInput("echo hi")).toBe(false);
    expect(session.rerun("echo hi")).toBe(false);

    // Replies are rate limited per session: a burst of queries gets at most
    // QUERY_REPLY_BURST replies within one window.
    pty.writes.length = 0;
    let replies = 0;
    for (let i = 0; i < 24; i += 1) {
      pty.feed(`${ESC}]7501;?${BEL}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    replies = pty.writtenText().split(`${ESC}]7501;?`).length - 1;
    expect(replies > 0 && replies <= 8).toBe(true);
  } finally {
    session.dispose();
  }

  // A query on a session that has not started never writes.
  const idlePty = new FakePty();
  const idle = new TerminalSession("p2", {}, idlePty);
  try {
    idle.reportProtocol({ kind: "program-status-query", bel: true });
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    expect(idlePty.writtenText()).toBe("");
  } finally {
    idle.dispose();
  }
});

test("OSC 7501 records drive programStatus, prompts drop work and seen drops done", async () => {
  const { session, pty } = await runningSession();
  try {
    pty.feed(
      `${ESC}]7501;state=working:app=deploy:progress=40:msg=${btoa("Deploying")}${BEL}`,
    );
    await waitFor(() => session.programStatus() === "working", "program working");
    expect(session.programSummary()?.app).toBe("deploy");
    expect(session.programSummary()?.progress).toBe(40);

    // A child record inheriting the root app outranks it.
    pty.feed(
      `${ESC}]7501;state=blocked:id=us:kind=permission:msg=${btoa("Approve?")}${BEL}`,
    );
    await waitFor(
      () => session.programStatus() === "waiting-on-user",
      "program blocked",
    );
    expect(session.programSummary()?.id).toBe("us");
    expect(session.programSummary()?.app).toBe("deploy");

    // A new shell prompt (OSC 133 A) drops working and blocked records.
    pty.feed(`${ESC}]133;A${BEL}`);
    await waitFor(() => session.programSummary() === null, "prompt drop");
    expect(session.programStatus()).toBe(null);

    // Finished records stay until someone sees the session.
    pty.feed(`${ESC}]7501;state=done:app=make:title=${btoa("make")}${BEL}`);
    await waitFor(
      () => session.programStatus() === "finished",
      "program done",
    );
    session.markProgramSeen();
    expect(session.programSummary()).toBe(null);
    expect(session.programStatus()).toBe(null);
  } finally {
    session.dispose();
  }
});

test("protocol-owned status wins over a later OSC 7501 clear until a program reports", async () => {
  const { session, pty } = await runningSession();
  try {
    session.reportProtocol({
      kind: "status",
      status: "failed",
      action: "benchmark crashed",
    });
    expect(session.programStatus()).toBe("failed");

    // A clear from a program that never claimed ownership updates only the
    // record summary, leaving the protocol status in charge.
    pty.feed(`${ESC}]7501;state=working:app=deploy${BEL}`);
    await waitFor(() => session.programSummary() !== null, "program summary");
    expect(session.programStatus()).toBe("working");
    session.reportProtocol({ kind: "status", status: "failed", action: "x" });
    expect(session.programStatus()).toBe("failed");
    pty.feed(`${ESC}]7501;state=clear${BEL}`);
    await waitFor(() => session.programSummary() === null, "program cleared");
    expect(session.programStatus()).toBe("failed");
  } finally {
    session.dispose();
  }
});

test("host-hook program reports are normalized and never request approval", async () => {
  const asks: string[] = [];
  const pty = new FakePty();
  const session = new TerminalSession(
    "p-hook",
    { onAgentAsk: (_id, command) => asks.push(command) },
    pty,
  );
  session.attach("p-hook", fakeRef());
  await waitFor(() => session.status() === "running", "session running");
  try {
    session.reportProtocol({
      kind: "program-status",
      report: {
        state: "blocked",
        id: "bad id!",
        kind: "permission",
        progress: 150,
        app: "bad app",
        title: "\u202Ehi",
        message: "x".repeat(5000),
      },
    });
    // Host-hook reports are normalized like in-band ones: invalid id falls
    // back to the root record, out-of-range progress/app drop, bidi strips
    // and an oversized message is clipped instead of trusted verbatim.
    const summary = session.programSummary();
    expect(summary?.id).toBe("");
    expect(summary?.status).toBe("waiting-on-user");
    expect(summary?.kind).toBe("permission");
    expect(summary?.progress).toBe(null);
    expect(summary?.app).toBe(null);
    expect(summary?.title).toBe("hi");
    expect(summary?.message?.length).toBe(2048);
    // A program asking for permission is a display hint only: it never
    // raises an agent ask or the trust gate.
    expect(asks.length).toBe(0);
    expect(session.agent().awaiting).toBe("");

    // A clear naming an id outside the grammar is a no-op, never the
    // empty-id "clear everything" form.
    session.reportProtocol({
      kind: "program-status",
      report: {
        state: "clear",
        id: "bad id!",
        kind: null,
        progress: null,
        app: null,
        title: null,
        message: null,
      },
    });
    expect(session.programSummary()?.status).toBe("waiting-on-user");

    // Only an empty-id clear wipes every record.
    session.reportProtocol({
      kind: "program-status",
      report: {
        state: "clear",
        id: "",
        kind: null,
        progress: null,
        app: null,
        title: null,
        message: null,
      },
    });
    expect(session.programSummary()).toBe(null);
  } finally {
    session.dispose();
  }
});

test("closeActivity flushes a coalesced OSC 7501 working report", async () => {
  // A remote transport skips the local foreground probe, so the reported
  // program status is the only reason closeActivity can stop on.
  const pty = new FakePty();
  pty.startRemote = () => Promise.resolve(0);
  const session = new TerminalSession("p-remote", {}, pty);
  session.attach("p-remote", fakeRef());
  await waitFor(() => session.status() === "running", "session running");
  try {
    // The working report and a query share one chunk: the query reply proves
    // the pipeline applied the report while the 80ms summary sync is still
    // pending, so the close guard must flush it before reading programStatus.
    pty.feed(`${ESC}]7501;state=working:app=deploy${BEL}${ESC}]7501;?${BEL}`);
    await waitFor(() => pty.writes.length > 0, "query reply");
    expect(session.closeActivity()).toBe("working");
    expect(session.programSummary()?.app).toBe("deploy");
    expect(session.programStatus()).toBe("working");
  } finally {
    session.dispose();
  }
});

test("OSC 7501 metadata attaches to the running block and clear removes it", async () => {
  const { session, pty } = await runningSession();
  try {
    pty.feed(
      `${ESC}]133;A${BEL}$ ${ESC}]133;B${BEL}terraform plan\r\n${ESC}]133;C${BEL}` +
        `${ESC}]7501;state=working:app=terraform:progress=40:title=${btoa("Terraform")}${BEL}` +
        `${ESC}]7501;state=blocked:kind=permission:app=terraform:progress=0:title=${btoa("Terraform")}:msg=${btoa("Approve?")}${BEL}`,
    );
    await waitFor(
      () => session.recentBlocks()[0]?.programKind === "permission",
      "block metadata",
    );
    let block = session.recentBlocks()[0]!;
    expect(block.state).toBe("running");
    expect(block.programStatus).toBe("waiting-on-user");
    expect(block.programApp).toBe("terraform");
    expect(block.programTitle).toBe("Terraform");
    expect(block.programMessage).toBe("Approve?");
    expect(block.progress).toEqual({ state: "warning", value: 0 });

    // A report without progress clears the running block's old progress bar
    // instead of leaving a stale percentage on it.
    pty.feed(
      `${ESC}]7501;state=working:app=terraform:title=${btoa("Terraform")}${BEL}`,
    );
    await waitFor(
      () => session.recentBlocks()[0]?.programStatus === "working",
      "block progress cleared",
    );
    expect(session.recentBlocks()[0]!.progress).toBe(null);

    // A clear resets the block's program metadata and progress.
    pty.feed(`${ESC}]7501;state=clear${BEL}`);
    await waitFor(
      () => session.recentBlocks()[0]?.programStatus === null,
      "block cleared",
    );
    block = session.recentBlocks()[0]!;
    expect(block.state).toBe("running");
    expect(block.programApp).toBe(null);
    expect(block.programTitle).toBe(null);
    expect(block.programMessage).toBe(null);
    expect(block.programKind).toBe(null);
    expect(block.progress).toBe(null);

    // A report arriving after the block finished never mutates it.
    pty.feed(`${ESC}]133;D;0${BEL}`);
    await waitFor(
      () => session.recentBlocks()[0]?.state === "done",
      "block done",
    );
    pty.feed(`${ESC}]7501;state=working:app=late${BEL}`);
    await waitFor(
      () => session.programSummary()?.app === "late",
      "late program report",
    );
    expect(session.recentBlocks()[0]!.programApp).toBe(null);
    expect(session.recentBlocks()[0]!.programStatus).toBe(null);
  } finally {
    session.dispose();
  }
});
