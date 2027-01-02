import { Clipboard, platform, signal } from "nsh";
import type { TerminalRef } from "nsh/base";

import type { SessionStatus } from "../ui/StatusBar";
import {
  appendAgentStep,
  applyAgentStatus,
  clearAgentAwaiting,
  initialAgentState,
  markAgentAwaiting,
  markAgentWorking,
  programStatusQueryReply,
  ProgramStatusStore,
  switchAgentPreset,
  type AgentId,
  type AgentState,
  type BlockProgress,
  type ProgramStatus,
  type ProgramSummary,
  type ProtocolEvent,
} from "./agent";
import type {
  BlockApproval,
  BlockState,
  CommandBlock,
} from "./blocks";
import type { BlockOrigin } from "./trust";
import { INPUT_LINE_MAX_CHARS, InputLineTracker, type InputUpdate } from "./inputLine";
import { encodePaste } from "./paste";
import { OutputPipeline } from "./pump";
import { isRerunAllowed } from "./safeText";
import { prepareShell } from "./shell";
import { createTerminalTransport, type TerminalTransport } from "./transport";

const TITLE_MAX_CODE_POINTS = 256;
const TITLE_MAX_SCAN = 1024;
// Give the renderer a turn after this much output work (a fraction of a
// 60Hz frame), so a bursty child cannot starve frames via the pump loop.
const FRAME_BUDGET_MS = 4;
// Split string input into bounded encodes so a large paste never allocates
// or enqueues one unbounded chunk. 16K UTF-16 units encode to at most 48 KiB.
const SEND_CHUNK_CHARS = 16 * 1024;
// When the Rust bounded input queue is momentarily full, retry remaining
// input shortly instead of silently dropping the tail of a large paste.
const SEND_RETRY_MS = 4;
const SEND_MAX_RETRIES = 1000;
// Coalesce block-store changes while output streams so block UI re-renders
// at most once per interval, not once per PTY chunk.
const BLOCKS_REVISION_MS = 80;
const PROGRAM_SUMMARY_MS = 80;
/** Max `OSC 7501;?` replies per session per 1000 ms window. */
const QUERY_REPLY_BURST = 8;
// Most blocks a UI panel requests at once (newest first in the result).
export const RECENT_BLOCKS_LIMIT = 50;

/** C0/C1 controls, bidi overrides/isolates, zero-width marks and BOM. */
function isUnsafeTitleChar(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x2069) ||
    code === 0x061c ||
    code === 0xfeff
  );
}

/** Workspace callbacks for in-band agent protocol events. */
export interface SessionAgentHooks {
  /** An agent asked to run a command; the workspace runs it through the trust gate. */
  onAgentAsk?: (sessionId: string, command: string, inBand: boolean) => void;
  /** An agent reported token usage for the daily counter. */
  onTokens?: (count: number) => void;
  /** Captured command blocks changed (throttled revision bump). */
  onBlocksChanged?: (sessionId: string) => void;
}

/** Why closing a session would interrupt active work (close confirmation). */
export type SessionActivityReason =
  | "foreground"
  | "running"
  | "working"
  | "waiting";

/**
 * One PTY-backed terminal session, independent of the panes showing it.
 *
 * A session owns the PTY, output pipeline and observable state; panes
 * attach a `TerminalRef` and receive every output chunk (a mirrored session
 * shares this one session between panes). Input from any view goes to the
 * same PTY; the focused view's size drives the PTY and its status signals.
 */
function sameProgramSummary(
  left: ProgramSummary | null,
  right: ProgramSummary | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return (
    left.state === right.state &&
    left.status === right.status &&
    left.id === right.id &&
    left.app === right.app &&
    left.title === right.title &&
    left.message === right.message &&
    left.kind === right.kind &&
    left.progress === right.progress
  );
}

export class TerminalSession {
  readonly status = signal<SessionStatus>("starting");
  readonly pid = signal(0);
  readonly cols = signal(80);
  readonly rows = signal(24);
  readonly title = signal("");
  readonly exitCode = signal<number | null>(null);
  readonly error = signal("");
  /** Bumped (throttled) when captured command blocks change. */
  readonly blocksRevision = signal(0);
  /** Bumped when a hidden/running prompt recovers to a known empty line. */
  readonly promptRevision = signal(0);
  /** Agent status/steps reported over the Scanline protocol. */
  readonly agent = signal<AgentState>(initialAgentState());
  /** Program status reported over the scanline protocol; null when none. */
  readonly programStatus = signal<ProgramStatus | null>(null);
  /** Summary of OSC 7501 records for the activity radar; null when none. */
  readonly programSummary = signal<ProgramSummary | null>(null);
  /** Whether this session's agent pane is open. */
  readonly agentPaneOpen = signal(false);

  private readonly encoder = new TextEncoder();
  private readonly pipeline: OutputPipeline;
  /** Keyboard line/history tracker used only for local ghost completion. */
  readonly inputLine = new InputLineTracker();
  private readonly views = new Map<string, TerminalRef>();
  private readonly sizes = new Map<string, { cols: number; rows: number }>();
  private primaryPanel: string | null = null;
  private started = false;
  private stopped = false;
  /**
   * Set when input was sent while the prompt was not trackable (a child
   * owned the PTY or echo was off). The next foreground prompt clears the
   * tracker so stale/unknown lines never gate injection.
   */
  private needsPromptRecovery = false;
  private lastStagedBlockId: number | null = null;
  private blockRevisionTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSend = "";
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private sendRetries = 0;
  /** Copy the selection on release (`[terminal] copy_on_select`). */
  private copyOnSelect = true;
  /** Custom program for the next launch (`[terminal] shell`); `null` = default. */
  private shell: string | null = null;
  /** OSC 7501 record tree (untrusted display hints only). */
  private readonly programStore = new ProgramStatusStore();
  /** Which source last set `programStatus` (OSC 7501 vs protocol). */
  private programStatusOwner: "none" | "protocol" | "program" = "none";
  /** Coalesces in-band OSC 7501 summary updates to one UI revision per tick. */
  private programSummaryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Sliding window limiting `OSC 7501;?` replies per session. */
  private queryReplyWindowStart = 0;
  private queryReplyCount = 0;

  constructor(
    readonly id: string,
    private readonly hooks: SessionAgentHooks = {},
    private readonly pty: TerminalTransport = createTerminalTransport(),
  ) {
    this.pipeline = new OutputPipeline(
      undefined,
      (event) => this.handleProtocol(event, true),
      (event) => {
        if (event.kind !== "A") return;
        // A new shell prompt ends working/blocked OSC 7501 records (Nex
        // StatusStore semantics); finished/failed records remain until clear.
        if (this.programStore.dropWorkingAndBlocked()) {
          this.scheduleProgramSummarySync();
        }
      },
    );
  }

  private setProgramStatus(
    status: ProgramStatus | null,
    owner: "none" | "protocol" | "program",
  ) {
    this.programStatusOwner = owner;
    if (this.programStatus() !== status) this.programStatus.set(status);
  }

  /** Re-reads the OSC 7501 summary; only a program-owned status follows it. */
  private syncProgramSummary() {
    if (this.programSummaryTimer !== null) {
      clearTimeout(this.programSummaryTimer);
      this.programSummaryTimer = null;
    }
    const summary = this.programStore.summary();
    if (!sameProgramSummary(this.programSummary(), summary)) {
      this.programSummary.set(summary);
    }
    if (this.programStatusOwner !== "program") return;
    if (summary === null) {
      this.setProgramStatus(null, "none");
    } else if (this.programStatus() !== summary.status) {
      this.programStatus.set(summary.status);
    }
  }

  /**
   * In-band OSC 7501 reports can arrive at output speed; coalesce summary
   * and status updates to one reactive tick instead of one per sequence.
   */
  private scheduleProgramSummarySync() {
    if (this.programSummaryTimer !== null) return;
    this.programSummaryTimer = setTimeout(() => {
      this.programSummaryTimer = null;
      if (!this.stopped) this.syncProgramSummary();
    }, PROGRAM_SUMMARY_MS);
  }

  /**
   * Host hook channel for the Scanline protocol (M4 feature 21): lets a
   * trusted integration (agent hook, plugin host) report the same events the
   * in-band OSC sequences produce. It only updates display state and the
   * daily token counter; an `agent-ask` still goes through the workspace
   * trust gate (allowlist, impact analysis, user decision), never straight
   * to execution.
   */
  /** Token bucket for `OSC 7501;?` replies: burst then one second window. */
  private allowQueryReply(): boolean {
    const now = Date.now();
    if (now - this.queryReplyWindowStart >= 1000) {
      this.queryReplyWindowStart = now;
      this.queryReplyCount = 0;
    }
    if (this.queryReplyCount >= QUERY_REPLY_BURST) return false;
    this.queryReplyCount += 1;
    return true;
  }

  private updateAgent(
    next: (state: AgentState) => AgentState,
  ) {
    const previous = this.agent();
    const value = next(previous);
    if (value !== previous) this.agent.set(value);
  }

  reportProtocol(event: ProtocolEvent) {
    this.handleProtocol(event, false);
  }

  /**
   * `inBand` is true only for events produced by the OutputPipeline from PTY
   * output; host hooks always go through `reportProtocol` (false), so they
   * can never answer `OSC 7501;?` queries or mark `agent-ask` as in-band.
   */
  private handleProtocol(event: ProtocolEvent, inBand: boolean) {
    const recorded = inBand;
    if (this.stopped) return;
    // In-band events were already applied by BlockStore.feed; host-hook
    // events still need the active block metadata (progress/status) updated.
    if (
      !recorded &&
      (event.kind === "progress" ||
        event.kind === "status" ||
        event.kind === "agent-status" ||
        event.kind === "program-status")
    ) {
      this.pipeline.blocks.recordProtocol(event);
      if (event.kind === "program-status") this.scheduleBlocksRevision();
    }
    switch (event.kind) {
      case "progress":
        return;
      case "status":
        this.updateAgent((state) =>
          applyAgentStatus(state, event.status, event.action),
        );
        this.setProgramStatus(event.status, "protocol");
        return;
      case "agent-status":
        this.updateAgent((state) => {
          const base =
            state.agentId === event.agentId
              ? state
              : switchAgentPreset(state, event.agentId);
          return applyAgentStatus(base, event.status, event.action);
        });
        this.setProgramStatus(event.status, "protocol");
        return;
      case "program-status": {
        if (!this.programStore.apply(event.report)) return;
        if (event.report.state !== "clear") {
          this.programStatusOwner = "program";
        }
        // In-band reports are coalesced; host hooks apply synchronously so
        // callers observe the new summary right away.
        if (recorded) {
          this.scheduleProgramSummarySync();
        } else {
          this.syncProgramSummary();
        }
        return;
      }
      case "program-status-query": {
        // Fixed whitelist reply to `OSC 7501;?`. Only in-band queries (the
        // pipeline-recorded path; `recorded` is not settable by host hooks)
        // are answered, and only while running. The reply is bounded to
        // ~80 bytes, rate limited per session, and written straight to the
        // PTY without touching the input line tracker; the tracker is
        // invalidated instead so rerun/inject gates stay closed.
        if (
          !recorded ||
          this.stopped ||
          this.status() !== "running"
        ) {
          return;
        }
        // A query printed by the shell itself (the prompt owns the PTY
        // foreground) would feed the reply into the shell's own line editor
        // and desync the input tracker from what readline actually holds, so
        // only a foreground program is answered. Check the rate limit first
        // so a flood of queries costs no native foreground probes.
        if (!this.allowQueryReply()) return;
        if (this.shellInForegroundHint()) return;
        const reply = this.encoder.encode(programStatusQueryReply(event.bel));
        try {
          this.pty.write(reply);
        } catch {
          // Input queue momentarily full or PTY closing: drop the reply.
          return;
        }
        this.needsPromptRecovery = true;
        this.inputLine.resetLine();
        this.promptRevision.update((value) => value + 1);
        return;
      }
      case "agent-step":
        this.updateAgent((state) =>
          appendAgentStep(state, event.kindOfStep, event.text, Date.now()),
        );
        return;
      case "agent-ask":
        this.updateAgent((state) => markAgentAwaiting(state, event.command));
        this.setProgramStatus("waiting-on-user", "protocol");
        this.hooks.onAgentAsk?.(this.id, event.command, event.inBand === true);
        return;
      case "agent-tokens":
        this.hooks.onTokens?.(event.count);
        return;
    }
  }

  /** Resolves an agent ask after the trust gate allowed, denied or refused it. */
  settleAgentAsk(outcome: "allowed" | "denied" | "refused", command: string) {
    if (outcome === "allowed") {
      this.updateAgent((state) => markAgentWorking(state, command));
      this.setProgramStatus("working", "protocol");
      return;
    }
    this.updateAgent((state) => clearAgentAwaiting(state, "idle"));
    if (this.programStatusOwner === "protocol" && this.programStatus() === "waiting-on-user") {
      this.setProgramStatus("idle", "protocol");
    }
  }

  /** A person saw this session: its finished OSC 7501 records end. */
  markProgramSeen() {
    if (this.stopped) return;
    if (this.programStore.dropDone() || this.programSummaryTimer !== null) {
      this.syncProgramSummary();
    }
  }

  /** Switches the pane's CLI preset (resets that agent's reported state). */
  switchAgent(agentId: AgentId) {
    if (this.agent().agentId === agentId) return;
    this.updateAgent((state) => switchAgentPreset(state, agentId));
    if (this.programStatusOwner === "protocol" && this.programStatus() !== "idle") {
      this.setProgramStatus("idle", "protocol");
    }
  }

  /** Registers the Terminal for `panelId`; the first attach starts the shell. */
  attach(panelId: string, ref: TerminalRef) {
    if (this.stopped) return;
    this.views.set(panelId, ref);
    if (this.primaryPanel === null) this.primaryPanel = panelId;
    if (!this.started) {
      this.started = true;
      void this.start().catch((cause) => this.fail(cause));
    }
  }

  /** Unregisters a pane's Terminal; the session keeps running for other panes. */
  detach(panelId: string) {
    this.views.delete(panelId);
    this.sizes.delete(panelId);
    if (this.primaryPanel === panelId) {
      const next = this.views.keys().next();
      this.primaryPanel = next.done ? null : next.value;
      if (this.primaryPanel !== null) this.applySizeFor(this.primaryPanel);
    }
  }

  /** Focuses the pane's Terminal and makes its size drive the PTY. */
  focus(panelId: string) {
    if (this.stopped) return;
    const ref = this.views.get(panelId);
    if (ref === undefined) return;
    this.primaryPanel = panelId;
    this.applySizeFor(panelId);
    ref.focus();
  }

  resize(panelId: string, nextCols: number, nextRows: number) {
    const clamp = (value: number, fallback: number) =>
      Number.isFinite(value)
        ? Math.max(1, Math.min(65535, Math.trunc(value)))
        : fallback;
    const width = clamp(nextCols, this.cols());
    const height = clamp(nextRows, this.rows());
    this.sizes.set(panelId, { cols: width, rows: height });
    if (this.primaryPanel === null) this.primaryPanel = panelId;
    if (this.primaryPanel !== panelId) return;
    this.applySize(width, height);
  }

  private acceptsInput(): boolean {
    const status = this.status();
    return !this.stopped && status !== "exited" && status !== "failed";
  }

  send(data: string) {
    if (this.stopped || data.length === 0) return;
    if (!this.acceptsInput()) return;
    // Keep ordering: input typed while a retry is pending is appended after
    // the remaining pasted chunks, not written ahead of them.
    if (this.pendingSend.length > 0) {
      this.pendingSend += data;
      return;
    }
    this.drainSend(data);
  }

  private drainSend(data: string) {
    let offset = 0;
    while (offset < data.length) {
      if (!this.acceptsInput()) {
        this.clearSendRetry();
        return;
      }
      let end = Math.min(data.length, offset + SEND_CHUNK_CHARS);
      if (end < data.length) {
        // Never split a surrogate pair across two encoded chunks.
        const trailing = data.charCodeAt(end - 1);
        if (trailing >= 0xd800 && trailing <= 0xdbff) end -= 1;
      }
      try {
        this.pty.write(this.encoder.encode(data.slice(offset, end)));
        this.sendRetries = 0;
      } catch {
        // Input before spawn or after close is dropped; a momentarily full
        // bounded input queue retries the remaining tail with backoff rather
        // than truncating a large paste silently. Once the shell exits, stop
        // retrying instead of spinning for ~4 seconds.
        if (!this.acceptsInput()) {
          this.clearSendRetry();
          return;
        }
        const remaining = data.slice(offset);
        if (this.sendRetries >= SEND_MAX_RETRIES) {
          this.clearSendRetry();
          return;
        }
        this.sendRetries += 1;
        this.pendingSend = remaining;
        this.scheduleSendRetry();
        return;
      }
      offset = end;
    }
  }

  private scheduleSendRetry() {
    if (this.sendTimer !== null) return;
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      if (!this.acceptsInput()) {
        this.pendingSend = "";
        this.sendRetries = 0;
        return;
      }
      const data = this.pendingSend;
      this.pendingSend = "";
      if (data.length > 0) this.drainSend(data);
    }, SEND_RETRY_MS);
  }

  private clearSendRetry() {
    this.pendingSend = "";
    this.sendRetries = 0;
    if (this.sendTimer !== null) {
      clearTimeout(this.sendTimer);
      this.sendTimer = null;
    }
  }

  /** Updates whether releasing a selection copies it to the clipboard. */
  setCopyOnSelect(on: boolean) {
    this.copyOnSelect = on;
  }

  /** Sets the program new sessions launch; applies when the session starts. */
  setShell(shell: string | null) {
    if (this.started) return;
    this.shell = shell;
  }

  copySelection(event: { text: string; dragging: boolean }) {
    // Select-to-copy: once the pointer releases a non-empty selection, put it
    // on the clipboard. Clipboard.writeText refuses cleanly without capability.
    if (!this.copyOnSelect || this.stopped || event.dragging || event.text.length === 0) {
      return;
    }
    void Clipboard.writeText(event.text).catch(() => {});
  }

  /** Sends clipboard text through the same bracketed-paste encoding as the view. */
  pasteText(text: string) {
    if (this.stopped || text.length === 0) return;
    if (!this.shellInForeground()) {
      this.needsPromptRecovery = true;
      this.inputLine.resetLine();
    } else {
      if (this.needsPromptRecovery) {
        this.needsPromptRecovery = false;
        this.inputLine.clearLine();
      }
      if (
        !(
          this.inputLine.isKnown() &&
          isRerunAllowed(text) &&
          this.inputLine.appendText(text)
        )
      ) {
        // Multi-line, echoed-off, over-cap or otherwise edited paste: the
        // prompt content is no longer reconstructable, so block injection /
        // history until the shell submits.
        this.inputLine.resetLine();
      }
    }
    this.send(encodePaste(text, this.pipeline.pasteMode.active));
  }

  /**
   * Feeds keyboard input from a pane: sends the bytes and updates the local
   * line tracker. Programmatic sends (paste, rerun, injection) do not pass
   * through here, so they cannot pollute the local history. When a child
   * program owns the foreground PTY (ssh/sudo/vim) or echo is off (secret
   * prompts), nothing is tracked and callers must not suggest input.
   */
  userInput(data: string): InputUpdate {
    // Send before the native foreground hint so echo never waits on a Windows
    // process snapshot; on Unix the hint stays fresh (hidden prompts/children).
    this.send(data);
    if (this.pipeline.blocks.activeState === "running") {
      // Keys typed while a command runs may be stdin for that command (for
      // example `read`), not the shell prompt: drop the tracked line and stop
      // mirroring until the prompt is re-established.
      if (data.length > 0) {
        this.needsPromptRecovery = true;
        this.inputLine.resetLine();
      }
      return { submitted: "", changed: true, foreground: false };
    }
    if (!this.shellInForeground(false)) {
      this.needsPromptRecovery = true;
      this.inputLine.resetLine();
      return { submitted: "", changed: true, foreground: false };
    }
    if (this.needsPromptRecovery) {
      this.needsPromptRecovery = false;
      this.inputLine.clearLine();
    }
    const update = this.inputLine.feed(data);
    return { ...update, foreground: true };
  }

  /**
   * Cheap foreground hint for UI gates: Unix asks the kernel (cheap syscalls,
   * same as actions); Windows uses the 200ms native cache, invalidated on
   * PTY output. Action paths still call `shellInForeground(true)`.
   */
  shellInForegroundHint(): boolean {
    if (this.stopped || this.status() !== "running") return false;
    try {
      return this.pty.shellInForeground(platform.os !== "windows");
    } catch {
      return false;
    }
  }

  /**
   * Whether closing this session would interrupt active work, and why.
   * Local PTYs ask the kernel whether the shell owns the foreground
   * (`tcgetpgrp` / Windows child-process query); remote transports cannot
   * answer that query (`shellInForeground` is always false), so they fall
   * back to the OSC 133 running state and the reported program status. OSC
   * 133 is untrusted, so this only drives a local confirmation prompt and
   * never gates execution or approval.
   */
  closeActivity(fresh = true): SessionActivityReason | null {
    if (this.stopped || this.status() !== "running") return null;
    const remote = this.pty.startRemote !== undefined;
    // A spawned transport reports a pid (remote sessions report 0); a
    // synthetic test session without a transport is treated as idle until it
    // reports blocks or a program status.
    const synthetic = this.pid() === 0 && !remote;
    if (!synthetic && !remote && !this.shellInForeground(fresh)) {
      return "foreground";
    }
    if (this.pipeline.blocks.activeState === "running") return "running";
    // Flush any coalesced OSC 7501 summary so a just-reported working or
    // blocked program cannot slip past the close guard inside the 80ms window.
    if (this.programSummaryTimer !== null) this.syncProgramSummary();
    const status = this.programStatus();
    if (status === "working") return "working";
    if (status === "waiting-on-user") return "waiting";
    return null;
  }

  /** Current block state hint for ghost-completion eligibility. */
  blockState(): BlockState | null {
    return this.pipeline.blocks.activeState;
  }

  /**
   * Whether the spawned shell itself is the foreground process group of its
   * PTY. This is a native kernel query, not derived from untrusted OSC 133
   * output; it returns false when unavailable (e.g. unsupported platforms).
   */
  shellInForeground(fresh = true): boolean {
    if (this.stopped || this.status() !== "running") return false;
    try {
      return this.pty.shellInForeground(fresh);
    } catch {
      return false;
    }
  }

  /**
   * Appends a validated ghost suffix as keyboard input (no newline). The
   * tracked prompt must still equal `prefix` (the line the ghost was computed
   * for) and the combined line must stay within the tracked cap.
   */
  acceptCompletion(prefix: string, suffix: string): boolean {
    if (
      this.stopped ||
      suffix.length === 0 ||
      this.status() !== "running" ||
      !this.canRerun() ||
      !this.inputLine.isKnown() ||
      this.inputLine.current() !== prefix ||
      !isRerunAllowed(suffix) ||
      prefix.length + suffix.length > INPUT_LINE_MAX_CHARS
    ) {
      return false;
    }
    if (!this.inputLine.appendText(suffix)) return false;
    this.send(suffix);
    return true;
  }

  /**
   * Sends a validated single-line command into the current prompt without a
   * newline (palette inject / snippet expansion). The user still reviews and
   * submits it with Enter. Refuses unless the shell is at a known empty
   * prompt, so the executed line matches the preview exactly.
   */
  injectInput(command: string, fresh = true): boolean {
    if (
      !this.canRerun(fresh) ||
      !this.inputLine.isEmptyKnown() ||
      !isRerunAllowed(command)
    ) {
      return false;
    }
    const trimmed = command.trim();
    if (trimmed.length === 0 || trimmed.length > INPUT_LINE_MAX_CHARS) {
      return false;
    }
    // `isRerunAllowed` accepts surrounding whitespace; keep a single bounded
    // line and refuse tabs/controls by sending the trimmed value only.
    this.inputLine.setLine(trimmed);
    if (!this.inputLine.isKnown()) return false;
    this.send(trimmed);
    return true;
  }

  /** The newest captured command blocks, oldest first. */
  recentBlocks(limit = RECENT_BLOCKS_LIMIT): CommandBlock[] {
    return this.pipeline.blocks.recentBlocks(limit);
  }

  /** Running progress of the newest block without materializing text. */
  newestBlockProgress(): BlockProgress | null {
    return this.pipeline.blocks.newestProgress;
  }

  /** One captured block by id (block detail), or null when evicted/removed. */
  blockById(id: number): CommandBlock | null {
    return this.pipeline.blocks.blockById(id);
  }

  /** Updates user-owned block metadata and bumps the throttled revision. */
  updateBlock(
    id: number,
    patch: Partial<Pick<CommandBlock, "aiExplain" | "starred">>,
  ): boolean {
    if (!this.pipeline.blocks.updateBlock(id, patch)) return false;
    this.bumpBlocksRevision();
    return true;
  }

  /** Removes a finished captured block; false for missing/active blocks. */
  removeBlock(id: number): boolean {
    if (!this.pipeline.blocks.removeBlock(id)) return false;
    this.bumpBlocksRevision();
    return true;
  }

  /** Id of the active prompt block waiting for input, if any. */
  activePromptBlockId(): number | null {
    const active = this.pipeline.blocks.active;
    return active !== null && active.state === "prompt" ? active.id : null;
  }

  /** Clears staged trust metadata when a gated send was refused. */
  clearStagedCommand() {
    this.pipeline.blocks.clearStagedCommand();
    this.lastStagedBlockId = null;
  }

  /** Block that received the last staged trust metadata, if any. */
  stagedBlockId(): number | null {
    return this.lastStagedBlockId;
  }

  /** Count of captured running/done blocks (including beyond the UI cap). */
  visibleBlockCount(): number {
    return this.pipeline.blocks.visibleCount;
  }

  /**
   * Whether a captured command can be sent again: the shell is running,
   * actually owns the PTY foreground (native check, so a forged OSC 133
   * marker cannot bypass it) and is not executing another command. OSC 133
   * is still untrusted, so callers must confirm the sanitized command before
   * rerunning. Rerun also requires a known empty prompt so nothing typed at
   * the prompt is prepended to the confirmed command.
   */
  canRerun(fresh = true): boolean {
    if (this.stopped || this.status() !== "running") return false;
    if (fresh && !this.shellInForeground(true)) return false;
    return this.pipeline.blocks.activeState !== "running";
  }

  /**
   * UI hint for rerun/inject availability. Unix uses the cheap native
   * foreground query; Windows uses the output-invalidated cache. Action paths
   * still call [`canRerun`] (fresh) before sending anything.
   */
  canRerunHint(): boolean {
    if (this.stopped || this.status() !== "running") return false;
    if (!this.shellInForegroundHint()) return false;
    return this.pipeline.blocks.activeState !== "running";
  }

  /**
   * Sends a confirmed `command` to the shell as input (bracketed when the
   * program asks). Only single-line printable commands are accepted; forged
   * multi-line or control/bidi/zero-width commands are rejected, and the
   * prompt must be known empty so the executed line equals the preview.
   */
  rerun(
    command: string,
    meta?: { origin: BlockOrigin; approval: BlockApproval | null },
  ): boolean {
    if (
      !isRerunAllowed(command) ||
      !this.canRerun() ||
      !this.inputLine.isEmptyKnown()
    ) {
      return false;
    }
    const trimmed = command.trim();
    const bracketed = this.pipeline.pasteMode.active;
    if (meta !== undefined) {
      this.lastStagedBlockId = this.pipeline.blocks.stageCommand(meta);
    } else {
      this.lastStagedBlockId = null;
    }
    // A trailing Enter runs it; with bracketed paste the wrapper closes first.
    this.send(encodePaste(trimmed, bracketed) + "\r");
    this.inputLine.clearLine();
    return true;
  }

  /**
   * Snapshot of the pane's terminal text (scrollback and screen, one line per
   * line) for scrollback search. Empty when the pane is not attached or the
   * session stopped.
   */
  async text(panelId: string): Promise<string> {
    if (this.stopped) return "";
    const ref = this.views.get(panelId);
    if (ref === undefined) return "";
    try {
      return await ref.text();
    } catch {
      // A view torn down mid-read has nothing to search.
      return "";
    }
  }

  updateTitle(value: string) {
    // Drop controls, bidi overrides/isolates and zero-width marks; stop
    // scanning once 256 kept code points (or 1024 input code points) are
    // reached (keeps surrogates), and skip redundant signal writes.
    let clean = "";
    let count = 0;
    let scanned = 0;
    for (const ch of value) {
      if (count >= TITLE_MAX_CODE_POINTS || scanned >= TITLE_MAX_SCAN) break;
      scanned += 1;
      if (!isUnsafeTitleChar(ch)) {
        clean += ch;
        count += 1;
      }
    }
    if (clean !== this.title()) this.title.set(clean);
  }

  /** Stops the PTY and drops every attached view. */
  dispose() {
    this.stopped = true;
    if (this.programSummaryTimer !== null) {
      clearTimeout(this.programSummaryTimer);
      this.programSummaryTimer = null;
    }
    this.programStore.clear();
    this.programSummary.set(null);
    this.needsPromptRecovery = false;
    this.inputLine.clear();
    this.clearBlockRevisionTimer();
    this.clearSendRetry();
    this.views.clear();
    this.sizes.clear();
    this.primaryPanel = null;
    try {
      this.pty.close();
    } catch {
      // Already closed or never spawned.
    }
  }

  private applySizeFor(panelId: string) {
    const size = this.sizes.get(panelId);
    if (size !== undefined) this.applySize(size.cols, size.rows);
  }

  private applySize(width: number, height: number) {
    if (width === this.cols() && height === this.rows()) return;
    this.cols.set(width);
    this.rows.set(height);
    try {
      this.pty.resize(width, height);
    } catch {
      // The initial size is applied by spawn; a resize before spawn is kept
      // in the signals and picked up there.
    }
  }

  private write(text: string) {
    if (text.length === 0) return;
    for (const ref of this.views.values()) ref.write(text);
  }

  private fail(cause: unknown) {
    if (this.stopped) return;
    this.stopped = true;
    if (this.programSummaryTimer !== null) {
      clearTimeout(this.programSummaryTimer);
      this.programSummaryTimer = null;
    }
    this.needsPromptRecovery = false;
    this.inputLine.clear();
    this.clearBlockRevisionTimer();
    this.clearSendRetry();
    this.views.clear();
    try {
      this.pty.close();
    } catch {
      // Already closed.
    }
    this.status.set("failed");
    this.exitCode.set(null);
    this.error.set(cause instanceof Error ? cause.message : String(cause));
  }

  /**
   * Clears a hidden/running prompt back to a known empty line once the shell
   * is foreground again. Called after output is processed, so a command/Ctrl+C
   * prompt return re-enables gates without waiting for another keypress.
   */
  private recoverPromptFromOutput() {
    if (!this.needsPromptRecovery || this.stopped) return;
    if (this.pipeline.blocks.activeState === "running") return;
    if (!this.shellInForeground(false)) return;
    this.needsPromptRecovery = false;
    this.inputLine.clearLine();
    this.promptRevision.update((value) => value + 1);
  }

  private scheduleBlocksRevision() {
    if (this.blockRevisionTimer !== null) return;
    this.blockRevisionTimer = setTimeout(() => {
      this.blockRevisionTimer = null;
      this.bumpBlocksRevision();
    }, BLOCKS_REVISION_MS);
  }

  private bumpBlocksRevision() {
    if (this.stopped || this.blockRevisionTimer !== null) return;
    const revision = this.pipeline.blocks.revision;
    if (revision !== this.blocksRevision()) {
      this.blocksRevision.set(revision);
      this.hooks.onBlocksChanged?.(this.id);
    }
  }

  private clearBlockRevisionTimer() {
    if (this.blockRevisionTimer !== null) {
      clearTimeout(this.blockRevisionTimer);
      this.blockRevisionTimer = null;
    }
  }

  private async start() {
    // Remote transports already hold a connected session: opening the shell
    // channel replaces local shell preparation and spawn. Everything here
    // has its own catch and never rejects.
    try {
      let childPid: number;
      if (this.pty.startRemote !== undefined) {
        childPid = await this.pty.startRemote(this.cols(), this.rows());
        if (this.stopped) return;
      } else {
        const shell = await prepareShell(this.shell);
        if (this.stopped) return;
        childPid = this.pty.spawn(
          shell.program,
          shell.args,
          shell.env,
          this.cols(),
          this.rows(),
        );
      }
      this.pid.set(childPid);
      this.status.set("running");
    } catch (cause) {
      this.fail(cause);
      return;
    }
    this.pumpOutput().catch((cause) => {
      if (!this.stopped) this.fail(cause);
    });
    this.watchExit().catch((cause) => {
      if (!this.stopped) this.fail(cause);
    });
  }

  private async pumpOutput() {
    let frameStart = performance.now();
    while (!this.stopped) {
      const chunk = await this.pty.nextOutput();
      if (this.stopped || chunk.length === 0) break;
      this.pty.invalidateForegroundCache();
      const text = this.pipeline.push(chunk);
      if (text.length > 0) {
        this.write(text);
        this.scheduleBlocksRevision();
      }
      this.recoverPromptFromOutput();
      if (performance.now() - frameStart >= FRAME_BUDGET_MS) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        frameStart = performance.now();
      }
    }
    if (!this.stopped) {
      const tail = this.pipeline.flush();
      if (tail.length > 0) {
        this.write(tail);
        this.scheduleBlocksRevision();
      }
      this.recoverPromptFromOutput();
    }
  }

  private async watchExit() {
    const code = await this.pty.waitExit();
    if (this.stopped) return;
    this.clearSendRetry();
    this.status.set("exited");
    this.exitCode.set(code);
  }
}
