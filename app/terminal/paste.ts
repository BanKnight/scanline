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
    for (let i = 0; i < chunk.length; i += 1) {
      const ch = chunk[i];
      const code = chunk.charCodeAt(i);
      if (code === 0x18 || code === 0x1a) {
        // CAN/SUB abort any escape sequence or string from anywhere.
        this.state = "ground";
        this.resetCsi();
        continue;
      }
      if (code === 0x1b) {
        // ESC also ends OSC/DCS strings and starts a new escape sequence.
        this.resetCsi();
        this.state = "escape";
        continue;
      }
      switch (this.state) {
        case "ground":
          break;
        case "escape":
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
          break;
        case "csi":
          this.feedCsi(ch, code);
          break;
        case "osc":
          if (code === 0x07) this.state = "ground";
          break;
        case "string":
          // DCS/SOS/PM/APC payloads are consumed until ESC/CAN/SUB.
          break;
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

/** C0/C1 controls other than tab, LF and CR: dropped from pasted text. */
// eslint-disable-next-line no-control-regex
const PASTE_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/**
 * Encodes clipboard text as program input, matching NSH Terminal's own
 * paste path: line breaks become Enter (`\r`), pasted bracketed-paste
 * markers are dropped so clipboard content cannot end the paste early,
 * and stray control characters (ESC, Ctrl-C, DEL, C1) are dropped too so
 * an unbracketed paste cannot execute hidden keys.
 */
export function encodePaste(text: string, bracketed: boolean): string {
  // Strip pasted markers as each one completes, so one that dropping
  // another joins up (`ESC[20` + marker + `0~`) goes too.
  let body = "";
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (ch === "\r") {
      if (chars[i + 1] === "\n") i += 1;
      body += "\r";
    } else if (ch === "\n") {
      body += "\r";
    } else {
      body += ch;
    }
    if (
      body.length >= PASTE_END.length &&
      (body.endsWith(PASTE_START) || body.endsWith(PASTE_END))
    ) {
      body = body.slice(0, -PASTE_END.length);
    }
  }

  let out = bracketed ? PASTE_START : "";
  const sanitized = Array.from(body);
  for (let i = 0; i < sanitized.length; i += 1) {
    const ch = sanitized[i];
    if (ch === "\r") {
      if (sanitized[i + 1] === "\n") i += 1;
      out += "\r";
    } else if (ch === "\n") {
      out += "\r";
    } else if (ch === "\t" || !PASTE_CONTROL.test(ch)) {
      out += ch;
    }
  }
  return bracketed ? out + PASTE_END : out;
}
