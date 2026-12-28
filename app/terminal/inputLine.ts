// Tracks what the user has typed at the current shell line from terminal
// keyboard input, for local ghost-completion history. This is a heuristic:
// cursor movement, history recall, tab completion and pasted text can make
// the tracked text diverge from the shell line, so callers reset it on those
// inputs and only use it as a suggestion hint.

export const INPUT_HISTORY_LIMIT = 50;
export const INPUT_LINE_MAX_CHARS = 4096;

export interface InputUpdate {
  /** Non-empty submitted command when Enter was pressed, else "". */
  submitted: string;
  /** Whether the tracked line or history changed. */
  changed: boolean;
  /**
   * Set by the session: false when the prompt was not trackable (a child
   * owns the PTY or terminal echo is off), so callers must not suggest or
   * inject input on this update.
   */
  foreground?: boolean;
}

function isPrintableCode(code: number): boolean {
  return code >= 0x20 && code !== 0x7f;
}

/** Removes unsafe controls/bidi/zero-width marks from history candidates. */
function isAllowedHistoryText(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x061c ||
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x2028 && code <= 0x202e) ||
      (code >= 0x2060 && code <= 0x2064) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0xfeff
    ) {
      return false;
    }
  }
  return true;
}

function removeLastCodePoint(line: string): string {
  if (line.length === 0) return line;
  const last = line.charCodeAt(line.length - 1);
  if (last >= 0xdc00 && last <= 0xdfff && line.length >= 2) {
    const prev = line.charCodeAt(line.length - 2);
    if (prev >= 0xd800 && prev <= 0xdbff) return line.slice(0, -2);
  }
  return line.slice(0, -1);
}

export class InputLineTracker {
  private line = "";
  /**
   * Whether `line` is known to match the shell's current prompt input.
   * Tab completion, history recall, cursor movement and other line editors
   * make the line unknown; callers must not inject or record history until
   * the shell submits or clears it.
   */
  private known = true;
  private commands: string[] = [];

  current(): string {
    return this.line;
  }

  /** Whether the tracked line is known to match the shell prompt. */
  isKnown(): boolean {
    return this.known;
  }

  /** True only when the prompt is known to be empty. */
  isEmptyKnown(): boolean {
    return this.known && this.line.length === 0;
  }

  history(): readonly string[] {
    return this.commands;
  }

  setLine(line: string): void {
    if (line.length > INPUT_LINE_MAX_CHARS) {
      this.resetLine();
      return;
    }
    this.line = line;
    this.known = true;
  }

  /** Sets the prompt to a known empty line (submit, Ctrl+C, fresh session). */
  clearLine(): void {
    this.line = "";
    this.known = true;
  }

  /**
   * Appends text to a known line. Returns false (and marks the line unknown)
   * when the result would exceed the line cap, so callers never send bytes
   * that the tracker could not account for.
   */
  appendText(text: string): boolean {
    if (!this.known || text.length === 0) return false;
    if (this.line.length + text.length > INPUT_LINE_MAX_CHARS) {
      this.resetLine();
      return false;
    }
    this.line += text;
    return true;
  }

  /**
   * Drops the tracked line and marks it unknown: the shell may still hold
   * text we cannot see (paste, programmatic writes, unsupported editor keys).
   */
  resetLine(): void {
    this.line = "";
    this.known = false;
  }

  /** Clears history (used when a session is disposed). */
  clear(): void {
    this.line = "";
    this.known = true;
    this.commands = [];
  }

  /**
   * Feeds keyboard input from the terminal. Escape sequences (arrows, paste
   * markers, function keys) reset line tracking because the resulting line
   * position is unknown; Enter submits and records a history entry.
   */
  feed(data: string): InputUpdate {
    if (data.length === 0) return { submitted: "", changed: false };
    let changed = false;
    let submitted = "";
    const unknown = () => {
      if (this.known || this.line.length > 0) changed = true;
      this.line = "";
      this.known = false;
      return { submitted, changed };
    };
    let i = 0;
    while (i < data.length) {
      const code = data.charCodeAt(i);
      if (code === 0x1b) {
        // Escape sequence: arrow/history recall/cursor movement or bracketed
        // paste markers leave a line we cannot reconstruct.
        return unknown();
      }
      if (code === 0x0d || code === 0x0a) {
        const entry = this.known ? this.line.trim() : "";
        this.line = "";
        this.known = true;
        changed = true;
        if (
          entry.length > 0 &&
          entry.length <= INPUT_LINE_MAX_CHARS &&
          isAllowedHistoryText(entry)
        ) {
          submitted = entry;
          this.pushHistory(entry);
        }
        i += 1;
        continue;
      }
      if (code === 0x09) {
        // Tab completion changes the shell line in a way we do not see.
        return unknown();
      }
      if (code === 0x03) {
        // Ctrl+C aborts/clears the shell line.
        if (this.line.length > 0 || !this.known) changed = true;
        this.line = "";
        this.known = true;
        i += 1;
        continue;
      }
      if (code === 0x7f || code === 0x08) {
        if (this.known) {
          const next = removeLastCodePoint(this.line);
          if (next !== this.line) {
            this.line = next;
            changed = true;
          }
        }
        i += 1;
        continue;
      }
      if (code === 0x15) {
        // Ctrl+U clears the readline input when the line is known.
        if (this.known) {
          if (this.line.length > 0) {
            this.line = "";
            changed = true;
          }
        } else {
          return unknown();
        }
        i += 1;
        continue;
      }
      if (code === 0x17) {
        // Ctrl+W deletes the trailing word.
        if (this.known) {
          const trimmed = this.line.replace(/\s+$/u, "");
          const cut = trimmed.search(/\S+$/u);
          if (cut >= 0) {
            this.line = trimmed.slice(0, cut);
            changed = true;
          }
        }
        i += 1;
        continue;
      }
      if (!isPrintableCode(code)) {
        // Other editing/history control keys (Ctrl+A/E/K/R/D, ...) move or
        // replace the line in shell-specific ways.
        return unknown();
      }
      if (this.known) {
        if (this.line.length >= INPUT_LINE_MAX_CHARS) {
          // Past the cap we can no longer mirror the shell line; never keep
          // a truncated prefix that would look like a known empty/partial line.
          return unknown();
        }
        this.line += data[i]!;
        changed = true;
      }
      i += 1;
    }
    return { submitted, changed };
  }

  private pushHistory(entry: string): void {
    const last = this.commands[this.commands.length - 1];
    if (last !== entry) {
      this.commands.push(entry);
      if (this.commands.length > INPUT_HISTORY_LIMIT) {
        this.commands.splice(0, this.commands.length - INPUT_HISTORY_LIMIT);
      }
    }
  }
}

/** Most recent history entry that extends `prefix` (strictly longer). */
export function historyCompletion(
  history: readonly string[],
  prefix: string,
): string | null {
  if (prefix.length === 0) return null;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const candidate = history[i]!;
    if (candidate.length > prefix.length && candidate.startsWith(prefix)) {
      return candidate.slice(prefix.length);
    }
  }
  return null;
}
