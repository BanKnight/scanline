import {
  clipTextEnd,
  normalizeLookalikeSpaces,
  sanitizeInlineText,
  stripInvisibleMarks,
} from "./safeText";

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
// Past CSI parameter strings longer than this are ignored rather than
// kept unbounded in memory. vte additionally marks a CSI with too many
// parameters (NSH then ignores it) or intermediates as ignored.
const MAX_CSI_LENGTH = 256;
const MAX_CSI_PARAMS = 32;
const MAX_CSI_INTERMEDIATES = 2;

type TrackerState = "ground" | "escape" | "csi" | "osc" | "string";
type CsiPhase = "entry" | "param" | "intermediate" | "ignore";

// Bytes that matter in the ground/string states. Plain output is skipped in
// one native regex pass instead of running the state machine per code unit.
const GROUND_SPECIAL = /[\x18\x1a\x1b]/g;
const OSC_SPECIAL = /[\x07\x18\x1a\x1b]/g;
const STRING_SPECIAL = /[\x18\x1a\x1b]/g;
// C0/C1 controls other than tab, LF and CR: dropped from pasted text.
const DROPPED_CONTROLS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;
const HAS_DROPPED_CONTROLS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;

/**
 * Whether the program turned on bracketed paste (DECSET 2004). Follows the
 * state transitions of NSH's vte parser — CSI parameter lists (numeric,
 * so leading zeros count and `?` is the private intermediate), OSC/DCS/
 * SOS/PM/APC strings ended by ESC or CAN/SUB, and RIS — across output
 * chunk boundaries.
 */
export class PasteModeTracker {
  private state: TrackerState = "ground";
  private csiPhase: CsiPhase = "entry";
  private csiIntermediates = "";
  private csiParams: number[][] = [];
  private csiCurrent: number[] = [0];
  private csiLength = 0;
  private bracketed = false;

  get active(): boolean {
    return this.bracketed;
  }

  /** Watches program output for bracketed paste mode changes. */
  feed(chunk: string): void {
    let i = 0;
    const length = chunk.length;
    while (i < length) {
      const code = chunk.charCodeAt(i);
      if (code === 0x18 || code === 0x1a) {
        // CAN/SUB abort any escape sequence or string from anywhere.
        this.state = "ground";
        this.resetCsi();
        i += 1;
        continue;
      }
      if (code === 0x1b) {
        // ESC also ends OSC/DCS strings and starts a new escape sequence.
        this.resetCsi();
        this.state = "escape";
        i += 1;
        continue;
      }
      switch (this.state) {
        case "ground": {
          // Plain output cannot change modes: jump to the next byte that can.
          GROUND_SPECIAL.lastIndex = i + 1;
          const next = GROUND_SPECIAL.exec(chunk);
          i = next === null ? length : next.index;
          break;
        }
        case "escape": {
          const ch = chunk[i];
          if (ch === "c") {
            // RIS resets terminal modes, including bracketed paste.
            this.bracketed = false;
            this.state = "ground";
          } else if (ch === "[") {
            this.resetCsi();
            this.state = "csi";
          } else if (ch === "]") {
            this.state = "osc";
          } else if (ch === "P" || ch === "X" || ch === "^" || ch === "_") {
            this.state = "string";
          } else {
            this.state = "ground";
          }
          i += 1;
          break;
        }
        case "csi":
          this.feedCsi(chunk[i], code);
          i += 1;
          break;
        case "osc": {
          OSC_SPECIAL.lastIndex = i;
          const next = OSC_SPECIAL.exec(chunk);
          if (next === null) {
            i = length;
            break;
          }
          const index = next.index;
          if (chunk.charCodeAt(index) === 0x07) {
            this.state = "ground";
            i = index + 1;
          } else {
            // ESC/CAN/SUB: let the loop head handle the state change.
            i = index;
          }
          break;
        }
        case "string": {
          // DCS/SOS/PM/APC payloads are consumed until ESC/CAN/SUB.
          STRING_SPECIAL.lastIndex = i;
          const next = STRING_SPECIAL.exec(chunk);
          i = next === null ? length : next.index;
          break;
        }
      }
    }
  }

  private resetCsi(): void {
    this.csiPhase = "entry";
    this.csiIntermediates = "";
    this.csiParams = [];
    this.csiCurrent = [0];
    this.csiLength = 0;
  }

  private csiCommittedCount(): number {
    let count = this.csiCurrent.length - 1;
    for (const param of this.csiParams) count += param.length;
    return count;
  }

  private collectCsiIntermediate(ch: string): boolean {
    if (this.csiIntermediates.length >= MAX_CSI_INTERMEDIATES) {
      this.csiPhase = "ignore";
      return false;
    }
    this.csiIntermediates += ch;
    return true;
  }

  private feedCsi(ch: string, code: number): void {
    if (this.csiLength >= MAX_CSI_LENGTH) this.csiPhase = "ignore";
    else this.csiLength += 1;

    // C0 controls (other than CAN/SUB/ESC handled above) and DEL do not
    // terminate a CSI sequence.
    if (code < 0x20 || code === 0x7f) return;

    if (this.csiPhase === "ignore") {
      if (code >= 0x40 && code <= 0x7e) this.state = "ground";
      return;
    }
    if (code >= 0x40 && code <= 0x7e) {
      this.dispatchCsi(ch);
      return;
    }
    if (this.csiPhase === "entry") {
      if (code >= 0x20 && code <= 0x2f) {
        if (this.collectCsiIntermediate(ch)) this.csiPhase = "intermediate";
      } else if (code >= 0x30 && code <= 0x39) {
        this.csiCurrent = [code - 0x30];
        this.csiPhase = "param";
      } else if (ch === ":") {
        this.csiCurrent = [0, 0];
        this.csiPhase = "param";
      } else if (ch === ";") {
        this.csiParams.push(this.csiCurrent);
        this.csiCurrent = [0];
        this.csiPhase = "param";
      } else if (code >= 0x3c && code <= 0x3f) {
        if (this.collectCsiIntermediate(ch)) this.csiPhase = "param";
      }
      return;
    }
    if (this.csiPhase === "intermediate") {
      if (code >= 0x20 && code <= 0x2f) {
        this.collectCsiIntermediate(ch);
      } else if (code >= 0x30 && code <= 0x3f) {
        this.csiPhase = "ignore";
      }
      return;
    }
    // "param": digits, subparameters and further parameters.
    if (code >= 0x30 && code <= 0x39) {
      if (this.csiCommittedCount() >= MAX_CSI_PARAMS) {
        this.csiPhase = "ignore";
        return;
      }
      const last = this.csiCurrent.length - 1;
      this.csiCurrent[last] = Math.min(
        0xffff,
        this.csiCurrent[last] * 10 + (code - 0x30),
      );
    } else if (ch === ":") {
      if (this.csiCommittedCount() >= MAX_CSI_PARAMS) {
        this.csiPhase = "ignore";
        return;
      }
      this.csiCurrent.push(0);
    } else if (ch === ";") {
      if (this.csiCommittedCount() >= MAX_CSI_PARAMS) {
        this.csiPhase = "ignore";
        return;
      }
      this.csiParams.push(this.csiCurrent);
      this.csiCurrent = [0];
    } else if (code >= 0x20 && code <= 0x2f) {
      if (this.collectCsiIntermediate(ch)) this.csiPhase = "intermediate";
    } else if (code >= 0x3c && code <= 0x3f) {
      this.csiPhase = "ignore";
    }
  }

  private dispatchCsi(final: string): void {
    if (this.csiCommittedCount() < MAX_CSI_PARAMS) {
      this.csiParams.push(this.csiCurrent);
      if (
        this.csiIntermediates === "?" &&
        (final === "h" || final === "l") &&
        this.csiParams.some((param) => param[0] === 2004)
      ) {
        this.bracketed = final === "h";
      }
    }
    this.state = "ground";
    this.resetCsi();
  }
}

/**
 * Removes bracketed-paste markers with the same completion-order semantics
 * as appending one code unit at a time: a marker is dropped whenever it
 * completes (including one formed after an earlier marker was dropped). The
 * input is already newline-normalized; only `~` can complete a marker, so
 * long runs between tildes are sliced in one operation instead of scanned
 * per code unit.
 */
function stripPasteMarkers(body: string): string {
  if (!body.includes("~")) return body;
  const chunks: string[] = [];
  let pending = "";
  let position = 0;
  while (true) {
    const tilde = body.indexOf("~", position);
    const end = tilde === -1 ? body.length : tilde + 1;
    const segment = body.slice(position, end);
    if (segment.length > 0) {
      if (pending.length > 0 && segment.length >= 6) {
        // The last 6 chars all lie inside this segment, so pending cannot
        // take part in a marker spanning the boundary.
        chunks.push(pending);
        pending = "";
      }
      let combined = pending.length === 0 ? segment : pending + segment;
      if (combined.endsWith(PASTE_START) || combined.endsWith(PASTE_END)) {
        combined = combined.slice(0, -6);
      }
      if (combined.length > 5) {
        chunks.push(combined.slice(0, combined.length - 5));
        pending = combined.slice(combined.length - 5);
      } else {
        pending = combined;
      }
    }
    if (tilde === -1) break;
    position = end;
  }
  if (pending.length > 0) chunks.push(pending);
  return chunks.join("");
}

/**
 * Encodes clipboard text as program input, matching NSH Terminal's own
 * paste path: line breaks become Enter (`\r`), pasted bracketed-paste
 * markers are dropped so clipboard content cannot end the paste early,
 * stray control characters (ESC, Ctrl-C, DEL, C1) are dropped so an
 * unbracketed paste cannot execute hidden keys, invisible bidi/zero-width
 * marks are dropped and lookalike blanks normalize to spaces so the sent
 * bytes match the sanitized confirmation preview.
 */
export function encodePaste(text: string, bracketed: boolean): string {
  // Match the original sequential behavior: line breaks are normalized
  // before markers are stripped, then dropped controls and invisible marks
  // are filtered out. Each step is skipped when its trigger character is
  // absent so a typical printable paste only pays for the checks it needs.
  const normalized =
    text.includes("\r") || text.includes("\n")
      ? text.replace(/\r\n|\n/g, "\r")
      : text;
  const body = normalized.includes("~")
    ? stripPasteMarkers(normalized)
    : normalized;
  const filtered = HAS_DROPPED_CONTROLS.test(body)
    ? body.replace(DROPPED_CONTROLS, "")
    : body;
  const clean = normalizeLookalikeSpaces(stripInvisibleMarks(filtered));
  return bracketed ? PASTE_START + clean + PASTE_END : clean;
}

const LINE_BREAK = /[\r\n]/;
/** Longest first-line preview shown in the paste confirmation overlay. */
export const MAX_PASTE_PREVIEW_CHARS = 120;
/** Line counting stops after this many input code units (huge pastes). */
const MAX_PASTE_SCAN_CHARS = 1024 * 1024;

export interface PasteSummary {
  /** Number of lines (a trailing line break counts as an empty last line). */
  lines: number;
  /** First line, clipped to `MAX_PASTE_PREVIEW_CHARS`. */
  firstLine: string;
}

/**
 * Design spec §4 paste protection: any line break in pasted content asks
 * for confirmation, so a multi-line paste cannot run or bury the prompt
 * without the user seeing what it holds.
 */
export function needsPasteConfirmation(text: string): boolean {
  return LINE_BREAK.test(text);
}

/**
 * Line count and first-line preview for the paste confirmation overlay.
 * Scans at most the first MiB so a huge clipboard cannot stall the UI;
 * `lines` is a lower bound for text past the scan window.
 */
export function pasteSummary(text: string): PasteSummary {
  if (text.length === 0) return { lines: 0, firstLine: "" };
  const breakIndex = text.search(LINE_BREAK);
  const rawFirst = breakIndex === -1 ? text : text.slice(0, breakIndex);
  // Bound the sanitizer work on a huge first line, then strip controls/bidi/
  // zero-width marks so the preview matches what paste will actually run.
  const scanLength = MAX_PASTE_PREVIEW_CHARS * 8;
  const scan = clipTextEnd(rawFirst, scanLength);
  const cleanFirst = sanitizeInlineText(scan);
  const clippedFirst = clipTextEnd(cleanFirst, MAX_PASTE_PREVIEW_CHARS);
  const firstLine =
    cleanFirst.length > clippedFirst.length
      ? `${clippedFirst}…`
      : cleanFirst.length > 0 && rawFirst.length > scan.length
        ? `${cleanFirst}…`
        : cleanFirst;
  const limit = Math.min(text.length, MAX_PASTE_SCAN_CHARS);
  const lineScan = text.length > limit ? text.slice(0, limit) : text;
  let lines = 1;
  let i = 0;
  while (i < lineScan.length) {
    const cr = lineScan.indexOf("\r", i);
    const nl = lineScan.indexOf("\n", i);
    if (cr === -1 && nl === -1) break;
    if (cr !== -1 && (nl === -1 || cr < nl)) {
      lines += 1;
      i = cr + 1;
      if (i < lineScan.length && lineScan.charCodeAt(i) === 0x0a) i += 1;
    } else {
      lines += 1;
      i = nl + 1;
    }
  }
  return { lines, firstLine };
}
