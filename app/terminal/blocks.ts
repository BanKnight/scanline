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

export type Osc133Kind = "A" | "B" | "C" | "D";

export interface Osc133Event {
  kind: Osc133Kind;
  /** Parameters after the kind, e.g. `["0"]` for `133;D;0` or `["aid=1"]`. */
  params: string[];
}

export type Osc133Item =
  | { type: "text"; text: string }
  | { type: "event"; event: Osc133Event };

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
          this.finishOsc(items, flush);
        } else if (code === ESC) {
          i += 1;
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
  /** Epoch milliseconds when OSC 133 `D` was seen. */
  endedAt: number | null;
  /** Output text hit the per-block capture limit. */
  outputTruncated: boolean;
}

export const DEFAULT_MAX_BLOCKS = 1000;
export const DEFAULT_MAX_BLOCK_TEXT = 256 * 1024;
/**
 * Session-wide captured text budget, counted in UTF-16 code units (so the
 * worst-case memory is roughly 2–4× this value in bytes depending on the
 * engine's string representation). The constructor raises it to at least
 * `maxTextChars * 3` so one full block always fits.
 */
export const DEFAULT_MAX_TOTAL_CHARS = 4 * 1024 * 1024;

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
  endedAt: number | null;
  outputTruncated: boolean;
  /** Cached materialized view; cleared whenever this slot changes. */
  cache: CommandBlock | null;
}

const FIELD_MERGE_CHARS = 8 * 1024;
const FIELD_MAX_PARTS = 64;

function slotChars(slot: BlockSlot): number {
  return slot.prompt.length + slot.command.length + slot.output.length;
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
    endedAt: slot.endedAt,
    outputTruncated: slot.outputTruncated,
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
      else this.applyEvent(item.event);
    }
    return items;
  }

  /** A detached copy of the captured blocks (session log / UI reads). */
  snapshot(): CommandBlock[] {
    return this.blocks.map((block) => ({ ...block }));
  }

  private dropOldest(): boolean {
    if (this.head >= this.slots.length) return false;
    const oldest = this.slots[this.head]!;
    if (oldest === this.current) return false;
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
      const block: BlockSlot = {
        id: this.nextId,
        prompt: new TextField(),
        command: new TextField(),
        output: new TextField(),
        exitCode: null,
        state: "prompt",
        startedAt: this.now(),
        endedAt: null,
        outputTruncated: false,
        cache: null,
      };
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
      if (this.phase === "prompt") {
        this.finalizeField(block, "prompt");
        block.state = "command";
        this.phase = "command";
        invalidateSlot(block);
        this.invalidate();
      }
    } else if (event.kind === "C") {
      if (block.state === "running") return;
      this.finalizeField(block, "prompt");
      this.finalizeField(block, "command");
      block.state = "running";
      this.phase = "output";
      invalidateSlot(block);
      this.invalidate();
    } else {
      // A D mark before the prompt has even ended is not a command result.
      if (this.phase === "prompt") return;
      this.finish(parseExitCode(event.params));
    }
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
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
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
