// Command blocks: streaming OSC 133 parser and this session's block store.
//
// The terminal screen decodes each PTY chunk once and hands the text stream
// to this parser, so a marker split across reads is reassembled. Escape
// sequences other than OSC 133 (SGR colors, bracketed paste, titles) are
// dropped from the captured block text while the Terminal still receives the
// original text verbatim through its own path.
//
// SECURITY: OSC 133 is an in-band protocol, so anything a command prints can
// emit markers too. Blocks are untrusted display hints for the UI and for
// user-triggered AI context; they are never authoritative evidence for
// approval, audit or execution decisions.

import {
  normalizeProgramReport,
  parseOsc94,
  parseOsc7501,
  parseScanlineProtocol,
  programStatusFromState,
  type BlockProgress,
  type ProgramStatus,
  type ProtocolEvent,
  type StatusKind,
} from "./agent";
import type { ApprovalDecision, BlockOrigin } from "./trust";
import { clipTextEnd } from "./safeText";

/** Approval recorded for a block created through the trust gate. */
export interface BlockApproval {
  decision: ApprovalDecision;
  actor: string;
  at: number;
}

/** AI explanation persisted on a block (M4 block detail / audit replay). */
export interface BlockAiExplain {
  provider: string;
  model: string;
  text: string;
  createdAt: number;
  local?: boolean;
}

export type Osc133Kind = "A" | "B" | "C" | "D";

export interface Osc133Event {
  kind: Osc133Kind;
  /** Parameters after the kind, e.g. `["0"]` for `133;D;0` or `["aid=1"]`. */
  params: string[];
}

export type Osc133Item =
  | { type: "text"; text: string }
  | { type: "event"; event: Osc133Event }
  | { type: "protocol"; event: ProtocolEvent };

const ESC = 0x1b;
const BEL = 0x07;
const CAN = 0x18;
const SUB = 0x1a;
const MAX_OSC = 4096;

// Hot-path scanners: skip plain runs in one native regex pass instead of
// running the state machine per UTF-16 code unit.
// Normal state keeps tab/LF/CR, printable ASCII and everything >= U+00A0;
// every other code unit (ESC, CAN/SUB, other C0/C1, DEL) needs attention.
const NORMAL_SPECIAL = /[^\t\n\r\x20-\x7e\xa0-\uffff]/g;
const OSC_END = /[\x07\x18\x1a\x1b]/g;
const STRING_END = /[\x18\x1a\x1b]/g;

type ParserState = "normal" | "escape" | "esc2" | "csi" | "osc" | "string";

function isEscIntermediate(code: number): boolean {
  // Charset designation and other three-byte escapes: ESC ( B, ESC # 8, ...
  return code >= 0x20 && code <= 0x2f;
}

function parseOsc133(payload: string): Osc133Event | null {
  if (!payload.startsWith("133;")) return null;
  const parts = payload.split(";");
  const kind = parts[1];
  if (kind !== "A" && kind !== "B" && kind !== "C" && kind !== "D") {
    return null;
  }
  return { kind, params: parts.slice(2) };
}

/**
 * Streaming parser for OSC 133 shell integration marks (`A` prompt start,
 * `B` command input start, `C` command execution start, `D` command done with
 * its exit code). Text between markers is returned with other escape
 * sequences stripped; non-133 OSC payloads are dropped instead of leaking
 * into command output.
 */
export class Osc133Parser {
  private state: ParserState = "normal";
  private oscParts: string[] = [];
  private oscLength = 0;
  private oscOverflow = false;
  /** Whether the current/last OSC ended with BEL rather than ST. */
  private oscBel = true;

  feed(chunk: string): Osc133Item[] {
    const items: Osc133Item[] = [];
    const parts: string[] = [];
    const flush = () => {
      if (parts.length === 0) return;
      const text = parts.length === 1 ? parts[0]! : parts.join("");
      parts.length = 0;
      if (text.length > 0) items.push({ type: "text", text });
    };

    const length = chunk.length;
    let i = 0;
    while (i < length) {
      if (this.state === "normal") {
        NORMAL_SPECIAL.lastIndex = i;
        const match = NORMAL_SPECIAL.exec(chunk);
        const end = match === null ? length : match.index;
        if (end > i) {
          parts.push(chunk.slice(i, end));
          i = end;
          if (i >= length) break;
        }
        // ESC starts a sequence; CAN/SUB and other controls are dropped.
        if (chunk.charCodeAt(i) === ESC) this.state = "escape";
        i += 1;
        continue;
      }

      if (this.state === "osc") {
        OSC_END.lastIndex = i;
        const match = OSC_END.exec(chunk);
        const end = match === null ? length : match.index;
        if (end > i) {
          if (!this.oscOverflow) {
            const segment = end - i;
            if (this.oscLength + segment > MAX_OSC) {
              this.oscOverflow = true;
              this.oscParts.length = 0;
              this.oscLength = 0;
            } else {
              this.oscParts.push(chunk.slice(i, end));
              this.oscLength += segment;
            }
          }
          i = end;
          if (i >= length) break;
        }
        const code = chunk.charCodeAt(i);
        if (code === BEL) {
          i += 1;
          this.oscBel = true;
          this.finishOsc(items, flush);
        } else if (code === ESC) {
          i += 1;
          this.oscBel = false;
          this.finishOsc(items, flush);
          this.state = "escape";
        } else {
          // CAN/SUB abort the OSC string without dispatching it.
          i += 1;
          this.resetOsc();
          this.state = "normal";
        }
        continue;
      }

      if (this.state === "string") {
        // DCS/SOS/PM/APC payloads are consumed until ESC/CAN/SUB.
        STRING_END.lastIndex = i;
        const match = STRING_END.exec(chunk);
        i = match === null ? length : match.index;
        if (i >= length) break;
        this.state = chunk.charCodeAt(i) === ESC ? "escape" : "normal";
        i += 1;
        continue;
      }

      const code = chunk.charCodeAt(i);
      if (code === CAN || code === SUB) {
        // Any control string or sequence is aborted by CAN/SUB.
        this.state = "normal";
        i += 1;
        continue;
      }
      if (code === ESC) {
        // ESC also ends an escape sequence and starts a new one.
        this.state = "escape";
        i += 1;
        continue;
      }

      switch (this.state) {
        case "escape": {
          const ch = chunk[i];
          if (ch === "[") {
            this.state = "csi";
          } else if (ch === "]") {
            this.state = "osc";
            this.resetOsc();
          } else if (ch === "P" || ch === "X" || ch === "^" || ch === "_") {
            this.state = "string";
          } else if (isEscIntermediate(code)) {
            this.state = "esc2";
          } else {
            this.state = "normal";
          }
          break;
        }
        case "esc2":
          this.state = "normal";
          break;
        case "csi":
          // CSI payloads are dropped; skip to the final byte.
          if (code >= 0x40 && code <= 0x7e) this.state = "normal";
          break;
        default:
          this.state = "normal";
          break;
      }
      i += 1;
    }
    flush();
    return items;
  }

  private resetOsc(): void {
    this.oscParts.length = 0;
    this.oscLength = 0;
    this.oscOverflow = false;
  }

  private finishOsc(items: Osc133Item[], flush: () => void): void {
    const overflow = this.oscOverflow;
    const payload =
      overflow || this.oscParts.length === 0
        ? ""
        : this.oscParts.length === 1
          ? this.oscParts[0]!
          : this.oscParts.join("");
    this.resetOsc();
    this.state = "normal";
    if (overflow) return;
    // Constant-time prefix dispatch: most OSC payloads (titles, hyperlinks,
    // color queries) match none of these and skip the protocol parsers.
    let protocol: ProtocolEvent | null = null;
    if (payload.startsWith("9;4;")) protocol = parseOsc94(payload);
    else if (payload.startsWith("1337;Scanline;")) {
      protocol = parseScanlineProtocol(payload);
    } else if (payload.startsWith("7501;")) {
      protocol = parseOsc7501(payload, this.oscBel);
    }
    if (protocol !== null) {
      flush();
      items.push({ type: "protocol", event: protocol });
      return;
    }
    if (!payload.startsWith("133;")) return;
    const event = parseOsc133(payload);
    if (event !== null) {
      flush();
      items.push({ type: "event", event });
    }
  }
}

export type BlockState = "prompt" | "command" | "running" | "done";

export interface CommandBlock {
  id: number;
  prompt: string;
  command: string;
  output: string;
  exitCode: number | null;
  state: BlockState;
  /** Epoch milliseconds when OSC 133 `A` was seen. */
  startedAt: number;
  /** Epoch milliseconds when OSC 133 `C` (execution start) was seen. */
  executedAt: number | null;
  /** Epoch milliseconds when OSC 133 `D` was seen. */
  endedAt: number | null;
  /** Output text hit the per-block capture limit. */
  outputTruncated: boolean;
  /** Who originated the command; user typing unless sent through the trust gate. */
  origin: BlockOrigin;
  /** Trust decision attached to a gated command; null for direct user input. */
  approval: BlockApproval | null;
  /** Persisted explanation (local model or remote provider). */
  aiExplain: BlockAiExplain | null;
  /** User starred the block in the detail view. */
  starred: boolean;
  /** OSC 9;4 progress reported while the block runs; null when none. */
  progress: BlockProgress | null;
  /** Five-state program status reported for this block; null when none. */
  programStatus: ProgramStatus | null;
  /** OSC 7501 program metadata reported while the block ran; null when none. */
  programApp: string | null;
  programTitle: string | null;
  programMessage: string | null;
  programKind: StatusKind | null;
}

/** Stored cap for a persisted AI explanation (matches the display cap). */
export const MAX_AI_EXPLAIN_CHARS = 6000;
export const DEFAULT_MAX_BLOCKS = 1000;
export const DEFAULT_MAX_BLOCK_TEXT = 256 * 1024;
/**
 * Session-wide captured text budget, counted in UTF-16 code units (so the
 * worst-case memory is roughly 2–4× this value in bytes depending on the
 * engine's string representation). The constructor raises it to at least
 * `maxTextChars * 3` so one full block always fits.
 */
export const DEFAULT_MAX_TOTAL_CHARS = 4 * 1024 * 1024;
/**
 * A staged command whose OSC 133 `A` never arrives must not leak its
 * origin/approval onto a much later block (for example after the shell died
 * or dropped the input); it expires after this many milliseconds.
 */
export const STAGED_COMMAND_TTL_MS = 10_000;

export interface BlockStoreOptions {
  maxBlocks?: number;
  /** Per-field text cap (prompt, command, output), in UTF-16 code units. */
  maxTextChars?: number;
  /** Total captured text across all blocks and fields, in UTF-16 code units. */
  maxTotalChars?: number;
  now?: () => number;
}

function normalizeText(text: string): string {
  // Single pass: CRLF/CR -> LF, then drop trailing newlines. Most chunks do
  // not contain a CR or a trailing newline, so that common case returns the
  // input unchanged without allocating.
  if (!text.includes("\r") && !text.endsWith("\n")) return text;
  return text.replace(/\r\n?/g, "\n").replace(/\n+$/u, "");
}

function parseExitCode(params: string[]): number {
  const first = params[0] ?? "";
  if (!/^\d{1,3}$/.test(first)) return 0;
  const value = Number(first);
  return value >= 0 && value <= 255 ? value : 0;
}

/**
 * Append-only text field that stores chunks until the field is finalized;
 * append is O(addition) instead of copying the whole field on every PTY
 * chunk, and once the limit is reached further text is dropped without
 * allocating.
 */
class TextField {
  private parts: string[] = [];
  private bufferLength = 0;
  private normalized = true;

  private pushPart(piece: string): void {
    if (piece.length === 0) return;
    const last = this.parts.length - 1;
    // Coalesce small PTY chunks into a bounded tail so a line-at-a-time
    // stream does not create thousands of tiny array entries; cap the part
    // count as a final bound for adversarial 1-char chunks.
    if (
      last >= 0 &&
      (this.parts[last]!.length + piece.length <= FIELD_MERGE_CHARS ||
        this.parts.length >= FIELD_MAX_PARTS)
    ) {
      this.parts[last] = this.parts[last]! + piece;
    } else {
      this.parts.push(piece);
    }
  }

  get length(): number {
    return this.bufferLength;
  }

  /** Appends up to `limit` code units; returns true if any text was dropped. */
  append(text: string, limit: number): boolean {
    if (text.length === 0) return false;
    if (this.bufferLength >= limit) return true;
    const room = limit - this.bufferLength;
    if (text.length <= room) {
      this.pushPart(text);
      this.bufferLength += text.length;
      this.normalized = false;
      return false;
    }
    if (room > 0) {
      this.pushPart(text.slice(0, room));
      this.bufferLength += room;
    }
    this.normalized = false;
    return true;
  }

  /** Normalizes line endings once and returns the length delta. */
  finalize(): number {
    if (this.normalized) return 0;
    const joined = this.parts.length === 1 ? this.parts[0]! : this.parts.join("");
    const next = normalizeText(joined);
    const delta = next.length - this.bufferLength;
    this.parts = next.length === 0 ? [] : [next];
    this.bufferLength = next.length;
    this.normalized = true;
    return delta;
  }

  /** Current buffered text without mutating the normalization state. */
  raw(): string {
    if (this.parts.length === 0) return "";
    return this.parts.length === 1 ? this.parts[0]! : this.parts.join("");
  }
}

interface BlockSlot {
  id: number;
  prompt: TextField;
  command: TextField;
  output: TextField;
  exitCode: number | null;
  state: BlockState;
  startedAt: number;
  executedAt: number | null;
  endedAt: number | null;
  outputTruncated: boolean;
  origin: BlockOrigin;
  approval: BlockApproval | null;
  aiExplain: BlockAiExplain | null;
  starred: boolean;
  progress: BlockProgress | null;
  programStatus: ProgramStatus | null;
  programApp: string | null;
  programTitle: string | null;
  programMessage: string | null;
  programKind: StatusKind | null;
  /** Cached materialized view; cleared whenever this slot changes. */
  cache: CommandBlock | null;
}

const FIELD_MERGE_CHARS = 8 * 1024;
const FIELD_MAX_PARTS = 64;

function slotChars(slot: BlockSlot): number {
  return (
    slot.prompt.length +
    slot.command.length +
    slot.output.length +
    (slot.aiExplain === null ? 0 : slot.aiExplain.text.length)
  );
}

function invalidateSlot(slot: BlockSlot): void {
  slot.cache = null;
}

function materialize(slot: BlockSlot): CommandBlock {
  if (slot.cache !== null) return slot.cache;
  slot.cache = {
    id: slot.id,
    prompt: slot.prompt.raw(),
    command: slot.command.raw(),
    output: slot.output.raw(),
    exitCode: slot.exitCode,
    state: slot.state,
    startedAt: slot.startedAt,
    executedAt: slot.executedAt,
    endedAt: slot.endedAt,
    outputTruncated: slot.outputTruncated,
    origin: slot.origin,
    approval: slot.approval,
    aiExplain: slot.aiExplain,
    starred: slot.starred,
    progress: slot.progress,
    programStatus: slot.programStatus,
    programApp: slot.programApp,
    programTitle: slot.programTitle,
    programMessage: slot.programMessage,
    programKind: slot.programKind,
  };
  return slot.cache;
}

/**
 * Captures this session's command blocks from the parsed OSC 133 stream.
 * Text outside a block (startup banner, text after `D`) is ignored. The
 * store keeps the newest `maxBlocks` blocks and caps each text field.
 */
export class BlockStore {
  private readonly parser = new Osc133Parser();
  private readonly maxBlocks: number;
  private readonly maxTextChars: number;
  private readonly maxTotalChars: number;
  private readonly now: () => number;
  private nextId = 1;
  private current: BlockSlot | null = null;
  private phase: "prompt" | "command" | "output" = "prompt";
  private totalChars = 0;
  private pendingOrigin: BlockOrigin | null = null;
  private pendingApproval: BlockApproval | null = null;
  private pendingAt = 0;
  /** Prompt slot that received staged metadata, so a refused send restores it. */
  private stagedSlot: BlockSlot | null = null;
  private stagedOrigin: BlockOrigin = "user";
  private stagedApproval: BlockApproval | null = null;
  private slots: BlockSlot[] = [];
  private head = 0;
  private cachedBlocks: CommandBlock[] | null = null;
  private rev = 0;

  constructor(options: BlockStoreOptions = {}) {
    this.maxBlocks = Math.max(1, options.maxBlocks ?? DEFAULT_MAX_BLOCKS);
    this.maxTextChars = Math.max(1, options.maxTextChars ?? DEFAULT_MAX_BLOCK_TEXT);
    // At least one full block must fit under the session-wide budget.
    this.maxTotalChars = Math.max(
      options.maxTotalChars ?? DEFAULT_MAX_TOTAL_CHARS,
      this.maxTextChars * 3,
    );
    this.now = options.now ?? Date.now;
  }

  private get count(): number {
    return this.slots.length - this.head;
  }

  /** The block receiving text right now, or `null` between commands. */
  get active(): CommandBlock | null {
    return this.current === null ? null : materialize(this.current);
  }

  /** Cheap state of the active block without materializing its text. */
  get activeState(): BlockState | null {
    return this.current === null ? null : this.current.state;
  }

  /** A materialized view of the captured blocks, newest last. */
  get blocks(): CommandBlock[] {
    if (this.cachedBlocks === null) {
      const result: CommandBlock[] = [];
      for (let index = this.head; index < this.slots.length; index += 1) {
        result.push(materialize(this.slots[index]!));
      }
      this.cachedBlocks = result;
    }
    return this.cachedBlocks;
  }

  /**
   * Bumped on every change to the captured blocks (text, state or eviction).
   * UI reads the revision signal instead of polling `blocks`.
   */
  get revision(): number {
    return this.rev;
  }

  /** Progress of the newest block while it is running (metadata only). */
  get newestProgress(): BlockProgress | null {
    const count = this.count;
    if (count === 0) return null;
    const slot = this.slots[this.slots.length - 1]!;
    if (slot.state !== "running") return null;
    if (slot.progress !== null) return slot.progress;
    if (slot.programStatus === "working") {
      return { state: "indeterminate", value: null };
    }
    return null;
  }

  /**
   * Materializes only the newest `limit` blocks without building the full
   * cached list, so a block UI with a large session history stays cheap.
   */
  recentBlocks(limit: number): CommandBlock[] {
    const count = this.count;
    if (count === 0 || limit <= 0) return [];
    const take = Math.min(Math.trunc(limit), count);
    const start = this.slots.length - take;
    const result: CommandBlock[] = [];
    for (let index = start; index < this.slots.length; index += 1) {
      result.push(materialize(this.slots[index]!));
    }
    return result;
  }

  private invalidate(): void {
    this.cachedBlocks = null;
    this.rev += 1;
  }

  /** Count of captured blocks in the UI-visible states (running/done). */
  get visibleCount(): number {
    let total = 0;
    for (let index = this.head; index < this.slots.length; index += 1) {
      const state = this.slots[index]!.state;
      if (state === "running" || state === "done") total += 1;
    }
    return total;
  }

  /** Feeds one decoded output chunk and returns the parser items. */
  feed(chunk: string): Osc133Item[] {
    const items = this.parser.feed(chunk);
    for (const item of items) {
      if (item.type === "text") this.appendText(item.text);
      else if (item.type === "event") this.applyEvent(item.event);
      else this.recordProtocol(item.event);
    }
    return items;
  }

  /** A detached copy of the captured blocks (session log / UI reads). */
  snapshot(): CommandBlock[] {
    return this.blocks.map((block) => ({ ...block }));
  }

  /** The captured block with `id`, or null when it is gone. */
  blockById(id: number): CommandBlock | null {
    for (let index = this.slots.length - 1; index >= this.head; index -= 1) {
      const slot = this.slots[index]!;
      if (slot.id === id) return materialize(slot);
    }
    return null;
  }

  /**
   * Records the origin/approval for the command about to be sent by the
   * trust gate. It attaches to the active prompt block when one is waiting
   * for input, otherwise to the next block created by OSC 133 `A`.
   * Returns the attached block id, or null when it is staged for a future A.
   */
  stageCommand(meta: {
    origin: BlockOrigin;
    approval: BlockApproval | null;
  }): number | null {
    this.stagedSlot = null;
    this.clearPendingCommand();
    const current = this.current;
    if (current !== null && current.state === "prompt") {
      this.stagedSlot = current;
      this.stagedOrigin = current.origin;
      this.stagedApproval = current.approval;
      current.origin = meta.origin;
      current.approval = meta.approval;
      invalidateSlot(current);
      this.invalidate();
      return current.id;
    }
    this.pendingOrigin = meta.origin;
    this.pendingApproval = meta.approval;
    this.pendingAt = this.now();
    this.stagedSlot = null;
    return null;
  }

  /** Clears a staged command meta when the send was refused (restores a prompt slot). */
  clearStagedCommand() {
    if (this.stagedSlot !== null) {
      this.stagedSlot.origin = this.stagedOrigin;
      this.stagedSlot.approval = this.stagedApproval;
      invalidateSlot(this.stagedSlot);
      this.stagedSlot = null;
      this.invalidate();
    }
    this.pendingOrigin = null;
    this.pendingApproval = null;
  }

  /** Drops only metadata waiting for a future `A` (user input / command ran). */
  clearPendingCommand() {
    this.pendingOrigin = null;
    this.pendingApproval = null;
  }

  /** Updates user-owned metadata (star, persisted AI explanation). */
  updateBlock(
    id: number,
    patch: Partial<Pick<CommandBlock, "aiExplain" | "starred">>,
  ): boolean {
    for (let index = this.slots.length - 1; index >= this.head; index -= 1) {
      const slot = this.slots[index]!;
      if (slot.id !== id) continue;
      if (patch.aiExplain !== undefined && patch.aiExplain !== null) {
        const next = patch.aiExplain;
        const previous = slot.aiExplain === null ? 0 : slot.aiExplain.text.length;
        const text =
          next.text.length > MAX_AI_EXPLAIN_CHARS
            ? clipTextEnd(next.text, MAX_AI_EXPLAIN_CHARS)
            : next.text;
        slot.aiExplain = { ...next, text };
        this.totalChars += text.length - previous;
        this.enforceBudget();
        // The added text can push the store over budget and evict this very
        // block when it is the oldest non-active one; report that honestly.
        if (this.slotById(id) === null) {
          if (this.stagedSlot === slot) this.stagedSlot = null;
          return false;
        }
      }
      if (patch.starred !== undefined) slot.starred = patch.starred;
      invalidateSlot(slot);
      this.invalidate();
      return true;
    }
    return false;
  }

  private slotById(id: number): BlockSlot | null {
    for (let index = this.slots.length - 1; index >= this.head; index -= 1) {
      const slot = this.slots[index]!;
      if (slot.id === id) return slot;
    }
    return null;
  }

  /** Removes a captured block (block detail object menu); false when not found. */
  removeBlock(id: number): boolean {
    for (let index = this.head; index < this.slots.length; index += 1) {
      const slot = this.slots[index]!;
      if (slot.id !== id) continue;
      if (slot === this.current) return false;
      if (slot === this.stagedSlot) this.stagedSlot = null;
      this.slots.splice(index, 1);
      this.totalChars -= slotChars(slot);
      this.invalidate();
      return true;
    }
    return false;
  }

  private dropOldest(): boolean {
    if (this.head >= this.slots.length) return false;
    const oldest = this.slots[this.head]!;
    if (oldest === this.current) return false;
    if (oldest === this.stagedSlot) this.stagedSlot = null;
    this.head += 1;
    // Compact the backing array once the dropped prefix grows large so the
    // store does not retain evicted slots or shift on every block.
    if (this.head > 1024 && this.head * 2 >= this.slots.length) {
      this.slots = this.slots.slice(this.head);
      this.head = 0;
    }
    this.totalChars -= slotChars(oldest);
    this.invalidate();
    return true;
  }

  private enforceBudget() {
    while (this.totalChars > this.maxTotalChars && this.dropOldest()) {
      // Keep evicting the oldest blocks until the session fits its budget.
    }
  }

  private finalizeField(slot: BlockSlot, field: "prompt" | "command" | "output") {
    const delta = slot[field].finalize();
    if (delta !== 0) {
      this.totalChars += delta;
      invalidateSlot(slot);
      this.invalidate();
    }
  }

  private appendText(text: string) {
    const block = this.current;
    if (block === null || text.length === 0) return;
    const field =
      this.phase === "prompt"
        ? block.prompt
        : this.phase === "command"
          ? block.command
          : block.output;
    const before = field.length;
    const truncated = field.append(text, this.maxTextChars);
    this.totalChars += field.length - before;
    if (this.phase === "output" && truncated) block.outputTruncated = true;
    invalidateSlot(block);
    this.invalidate();
    this.enforceBudget();
  }

  private applyEvent(event: Osc133Event) {
    if (event.kind === "A") {
      if (this.current !== null) this.finish(null);
      if (
        this.pendingOrigin !== null &&
        this.now() - this.pendingAt > STAGED_COMMAND_TTL_MS
      ) {
        this.clearPendingCommand();
      }
      const block: BlockSlot = {
        id: this.nextId,
        prompt: new TextField(),
        command: new TextField(),
        output: new TextField(),
        exitCode: null,
        state: "prompt",
        startedAt: this.now(),
        executedAt: null,
        endedAt: null,
        outputTruncated: false,
        origin: this.pendingOrigin ?? "user",
        approval: this.pendingApproval,
        aiExplain: null,
        starred: false,
        progress: null,
        programStatus: null,
        programApp: null,
        programTitle: null,
        programMessage: null,
        programKind: null,
        cache: null,
      };
      this.pendingOrigin = null;
      this.pendingApproval = null;
      this.nextId += 1;
      this.slots.push(block);
      while (this.count > this.maxBlocks && this.dropOldest()) {
        // Drop the oldest captured blocks first.
      }
      this.current = block;
      this.phase = "prompt";
      this.invalidate();
      return;
    }
    const block = this.current;
    if (block === null) return;
    if (event.kind === "B") {
      // A new prompt's command input has started: a staged meta from before
      // this prompt no longer describes the command being typed.
      this.clearPendingCommand();
      this.stagedSlot = null;
      if (this.phase === "prompt") {
        this.finalizeField(block, "prompt");
        block.state = "command";
        this.phase = "command";
        invalidateSlot(block);
        this.invalidate();
      }
    } else if (event.kind === "C") {
      this.stagedSlot = null;
      this.clearPendingCommand();
      if (block.state === "running") return;
      this.finalizeField(block, "prompt");
      this.finalizeField(block, "command");
      block.state = "running";
      block.executedAt = this.now();
      this.phase = "output";
      invalidateSlot(block);
      this.invalidate();
    } else {
      // A D mark before the prompt has even ended is not a command result.
      if (this.phase === "prompt") return;
      this.finish(parseExitCode(event.params));
    }
  }

  /** Applies a protocol event to the active block (also used by host hooks). */
  recordProtocol(event: ProtocolEvent) {
    const block = this.current;
    if (block === null) return;
    if (event.kind === "progress") {
      if (block.state !== "running") return;
      const prev = block.progress;
      const next = event.progress;
      if (prev === next) return;
      if (
        prev !== null &&
        next !== null &&
        prev.state === next.state &&
        prev.value === next.value
      ) {
        return;
      }
      block.progress = next;
    } else if (event.kind === "status" || event.kind === "agent-status") {
      if (block.programStatus === event.status) return;
      block.programStatus = event.status;
    } else if (event.kind === "program-status") {
      // Block metadata belongs to the command being executed, not the idle
      // prompt block a background program may report against.
      if (block.state !== "running") return;
      // Host-hook events bypass the OSC parser; normalize here so every
      // channel stores bounded, sanitized metadata.
      const report = normalizeProgramReport(event.report);
      if (report === null) return;
      if (report.state === "clear") {
        if (
          block.programStatus === null &&
          block.programApp === null &&
          block.programTitle === null &&
          block.programMessage === null &&
          block.programKind === null &&
          block.progress === null
        ) {
          return;
        }
        block.programStatus = null;
        block.programApp = null;
        block.programTitle = null;
        block.programMessage = null;
        block.programKind = null;
        block.progress = null;
      } else {
        const status = programStatusFromState(report.state);
        let changed = false;
        if (status !== block.programStatus) {
          block.programStatus = status;
          changed = true;
        }
        if (report.app !== block.programApp) {
          block.programApp = report.app;
          changed = true;
        }
        if (report.title !== block.programTitle) {
          block.programTitle = report.title;
          changed = true;
        }
        if (report.message !== block.programMessage) {
          block.programMessage = report.message;
          changed = true;
        }
        if (report.kind !== block.programKind) {
          block.programKind = report.kind;
          changed = true;
        }
        // Progress is only meaningful while working or blocked; any other
        // state clears a previously reported bar instead of leaving it stale.
        let nextProgress: BlockProgress | null = null;
        if (report.state === "working" && report.progress !== null) {
          nextProgress = { state: "normal", value: report.progress };
        } else if (report.state === "blocked") {
          nextProgress = { state: "warning", value: report.progress };
        }
        const prev = block.progress;
        if (nextProgress === null) {
          if (prev !== null) {
            block.progress = null;
            changed = true;
          }
        } else if (
          prev === null ||
          prev.state !== nextProgress.state ||
          prev.value !== nextProgress.value
        ) {
          block.progress = nextProgress;
          changed = true;
        }
        if (!changed) return;
      }
    } else {
      return;
    }
    invalidateSlot(block);
    this.invalidate();
  }

  private finish(exitCode: number | null) {
    const block = this.current;
    if (block === null) return;
    this.finalizeField(block, "prompt");
    this.finalizeField(block, "command");
    this.finalizeField(block, "output");
    block.exitCode = exitCode;
    block.state = "done";
    block.endedAt = this.now();
    invalidateSlot(block);
    this.current = null;
    this.invalidate();
  }
}

export interface BlockContextOptions {
  /** The block the AI request is about; it is returned first. */
  currentId?: number | null;
  /** How many other recent blocks to include (default 3). */
  recent?: number;
  /** Maximum output characters per block (default 2000). */
  maxOutputChars?: number;
  /** Maximum command characters per block (default 2000). */
  maxCommandChars?: number;
}

export interface BlockContextEntry {
  id: number;
  command: string;
  output: string;
  exitCode: number | null;
  state: BlockState;
  /** Always true: OSC 133 content is untrusted display text, not audit evidence. */
  untrusted: true;
}

function clipText(text: string, limit: number): string {
  return text.length > limit ? `${clipTextEnd(text, limit)}…` : text;
}

/**
 * Builds the explicit AI context for a request: the current block first, then
 * the recent blocks of this session. There is no implicit global context;
 * commands and output are clipped per block so a huge command or build log
 * cannot blow up a prompt. Every entry is marked untrusted: callers must show
 * the user what will be sent and must not treat it as trusted evidence.
 */
export function buildBlockContext(
  blocks: readonly CommandBlock[],
  options: BlockContextOptions = {},
): BlockContextEntry[] {
  const currentId = options.currentId ?? null;
  const recent = Math.max(0, options.recent ?? 3);
  const maxOutput = Math.max(0, options.maxOutputChars ?? 2000);
  const maxCommand = Math.max(0, options.maxCommandChars ?? 2000);
  const current =
    currentId === null ? undefined : blocks.find((block) => block.id === currentId);
  const others = blocks.filter((block) => block !== current);
  const selected =
    recent === 0 ? [] : others.slice(Math.max(0, others.length - recent));
  const ordered = current === undefined ? selected : [current, ...selected];
  return ordered.map((block) => ({
    id: block.id,
    command: clipText(block.command, maxCommand),
    output: clipText(block.output, maxOutput),
    exitCode: block.exitCode,
    state: block.state,
    untrusted: true,
  }));
}
