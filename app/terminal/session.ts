import { Clipboard, signal } from "nsh";
import type { TerminalRef } from "nsh/base";
import { Pty } from "scanline-native";

import type { SessionStatus } from "../ui/StatusBar";
import type { CommandBlock } from "./blocks";
import { encodePaste } from "./paste";
import { OutputPipeline } from "./pump";
import { isRerunAllowed } from "./safeText";
import { prepareShell } from "./shell";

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
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff
  );
}

/**
 * One PTY-backed terminal session, independent of the panes showing it.
 *
 * A session owns the PTY, output pipeline and observable state; panes
 * attach a `TerminalRef` and receive every output chunk (a mirrored session
 * shares this one session between panes). Input from any view goes to the
 * same PTY; the focused view's size drives the PTY and its status signals.
 */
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

  private readonly pty = new Pty();
  private readonly encoder = new TextEncoder();
  private readonly pipeline = new OutputPipeline();
  private readonly views = new Map<string, TerminalRef>();
  private readonly sizes = new Map<string, { cols: number; rows: number }>();
  private primaryPanel: string | null = null;
  private started = false;
  private stopped = false;
  private blockRevisionTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSend = "";
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private sendRetries = 0;

  constructor(readonly id: string) {}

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

  copySelection(event: { text: string; dragging: boolean }) {
    // Select-to-copy: once the pointer releases a non-empty selection, put it
    // on the clipboard. Clipboard.writeText refuses cleanly without capability.
    if (this.stopped || event.dragging || event.text.length === 0) return;
    void Clipboard.writeText(event.text).catch(() => {});
  }

  /** Sends clipboard text through the same bracketed-paste encoding as the view. */
  pasteText(text: string) {
    if (this.stopped || text.length === 0) return;
    this.send(encodePaste(text, this.pipeline.pasteMode.active));
  }

  /** The newest captured command blocks, oldest first. */
  recentBlocks(limit = RECENT_BLOCKS_LIMIT): CommandBlock[] {
    return this.pipeline.blocks.recentBlocks(limit);
  }

  /** Count of captured running/done blocks (including beyond the UI cap). */
  visibleBlockCount(): number {
    return this.pipeline.blocks.visibleCount;
  }

  /**
   * Whether a captured command can be sent again: the shell is running and
   * not executing another command. OSC 133 is untrusted in-band text, so this
   * is only a UI enable hint — callers must still confirm the sanitized
   * command before rerunning. Rerun sends the command as keyboard input, so
   * text already typed at the prompt would be kept in front of it.
   */
  canRerun(): boolean {
    if (this.stopped || this.status() !== "running") return false;
    return this.pipeline.blocks.activeState !== "running";
  }

  /**
   * Sends a confirmed `command` to the shell as input (bracketed when the
   * program asks). Only single-line printable commands are accepted; forged
   * multi-line or control/bidi/zero-width commands are rejected.
   */
  rerun(command: string): boolean {
    if (!isRerunAllowed(command) || !this.canRerun()) return false;
    const trimmed = command.trim();
    const bracketed = this.pipeline.pasteMode.active;
    // A trailing Enter runs it; with bracketed paste the wrapper closes first.
    this.send(encodePaste(trimmed, bracketed) + "\r");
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
    if (revision !== this.blocksRevision()) this.blocksRevision.set(revision);
  }

  private clearBlockRevisionTimer() {
    if (this.blockRevisionTimer !== null) {
      clearTimeout(this.blockRevisionTimer);
      this.blockRevisionTimer = null;
    }
  }

  private async start() {
    const shell = await prepareShell();
    if (this.stopped) return;
    // `prepareShell` rejections reach the caller's `.catch`; everything below
    // has its own catch and never rejects.
    try {
      const childPid = this.pty.spawn(
        shell.program,
        shell.args,
        shell.env,
        this.cols(),
        this.rows(),
      );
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
      const text = this.pipeline.push(chunk);
      if (text.length > 0) {
        this.write(text);
        this.scheduleBlocksRevision();
      }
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
