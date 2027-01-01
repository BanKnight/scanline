// Display and input sanitizers for untrusted terminal/block text. Block
// commands and output come from in-band OSC 133 markers, so a program can
// forge commands containing controls, bidi overrides or zero-width marks
// that reorder or hide what the card/paste overlay appears to show.
import { WRITE_UNSAFE_CHAR } from "../kernel/safeChars";

function range(start: number, end: number): string {
  return `${String.fromCodePoint(start)}-${String.fromCodePoint(end)}`;
}

// Arabic Letter Mark, bidi controls/isolates, line/paragraph separators,
// zero-width marks, invisible operators/word joiner and BOM.
const INVISIBLE_BODY =
  String.fromCodePoint(0x061c) +
  range(0x200b, 0x200f) +
  range(0x2028, 0x202e) +
  range(0x2060, 0x2064) +
  range(0x2066, 0x2069) +
  String.fromCodePoint(0xfeff);

function charset(keepTabAndLf: boolean): string {
  const ascii = keepTabAndLf
    ? `${range(0x00, 0x08)}${range(0x0b, 0x1f)}`
    : range(0x00, 0x1f);
  return "[" + ascii + range(0x7f, 0x9f) + INVISIBLE_BODY + "]";
}

const TAB = new RegExp(String.fromCodePoint(0x09), "g");
// Multi-line display keeps tab (0x09) and LF (0x0a); everything else in these
// ranges is a control, bidi override/isolate/line separator, zero-width mark
// or BOM.
const UNSAFE_MULTILINE = new RegExp(charset(true), "g");
// One display line: strip tab too (callers replace it with a space first).
const UNSAFE_INLINE = new RegExp(charset(false), "g");
// Everything unsafe for a single-line rerun, including tab and line breaks.
const UNSAFE_RERUN = new RegExp(charset(false));
// Invisible formatting marks only (no C0/C1 controls), for paste encoding:
// preview strips them, so the bytes sent must not keep them either.
const INVISIBLE_SOURCE = `[${INVISIBLE_BODY}]`;
const INVISIBLE = new RegExp(INVISIBLE_SOURCE, "g");
const HAS_INVISIBLE = new RegExp(INVISIBLE_SOURCE);

/** Removes bidi overrides/isolates/separators, zero-width marks and BOM. */
export function stripInvisibleMarks(text: string): string {
  return HAS_INVISIBLE.test(text) ? text.replace(INVISIBLE, "") : text;
}

/**
 * Truncates display text to at most `end` UTF-16 code units without leaving a
 * dangling high surrogate (which would render as a replacement glyph).
 */
export function clipTextEnd(text: string, end: number): string {
  let limit = Math.max(0, Math.min(Math.trunc(end), text.length));
  if (limit > 0) {
    const code = text.charCodeAt(limit - 1);
    if (code >= 0xd800 && code <= 0xdbff) limit -= 1;
  }
  return text.slice(0, limit);
}

/** Clips a display slice without cutting a surrogate pair at either edge. */
export function clipTextRange(text: string, start: number, end: number): string {
  let from = Math.max(0, Math.min(Math.trunc(start), text.length));
  let to = Math.max(from, Math.min(Math.trunc(end), text.length));
  if (from > 0 && from < text.length) {
    const code = text.charCodeAt(from);
    if (code >= 0xdc00 && code <= 0xdfff) from -= 1;
  }
  if (to > from) {
    const code = text.charCodeAt(to - 1);
    if (code >= 0xd800 && code <= 0xdbff) to -= 1;
  }
  return text.slice(from, to);
}

/** Sanitizes one display line: tabs become spaces, unsafe controls/marks are dropped. */
export function sanitizeInlineText(text: string): string {
  return text.replace(TAB, " ").replace(UNSAFE_INLINE, "");
}

/**
 * Sanitizes block text shown on multiple lines: normalizes CRLF/CR to LF,
 * keeps LF and tab, and strips C0/C1 (other than tab/LF), bidi and
 * zero-width controls plus BOM.
 */
export function sanitizeMultilineText(text: string): string {
  return text
    .replace(/\r\n|\r/g, "\n")
    .replace(UNSAFE_MULTILINE, "");
}

/**
 * Whether a captured command may be rerun: non-empty, single-line printable
 * text with no control, bidi, zero-width or BOM characters. Rejecting these
 * avoids sending a visually spoofed or multi-line forged command to the
 * shell; the UI confirms the sanitized command before sending.
 */
export function isRerunAllowed(command: string): boolean {
  const trimmed = command.trim();
  if (trimmed.length === 0) return false;
  UNSAFE_RERUN.lastIndex = 0;
  return !UNSAFE_RERUN.test(trimmed);
}

/**
 * Escapes raw terminal input into a single-line display/audit preview:
 * leading/trailing spaces, CR/LF/TAB, literal backslashes and any
 * control/invisible code point become visible escapes, so the preview is
 * injective and reversible. Escaping edge spaces keeps the audit trail from
 * trimming or dropping whitespace-only payloads. The default `max` matches
 * NAMESPACE_LIMITS.writeChars: every allowed character expands to at most 2
 * chars, so the whole approved payload is always shown in the confirmation
 * overlay and recorded in the 512-char audit command field.
 */
export function terminalWritePreview(text: string, max = 256): string {
  const chars = Array.from(text);
  let firstNonSpace = 0;
  while (firstNonSpace < chars.length && chars[firstNonSpace] === " ") {
    firstNonSpace += 1;
  }
  let lastNonSpace = chars.length - 1;
  while (lastNonSpace >= 0 && chars[lastNonSpace] === " ") {
    lastNonSpace -= 1;
  }
  let out = "";
  let count = 0;
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index]!;
    if (count >= max) {
      out += "...";
      break;
    }
    const code = char.codePointAt(0) ?? 0;
    if (char === "\\") out += "\\\\";
    else if (char === "\r") out += "\\r";
    else if (char === "\n") out += "\\n";
    else if (char === "\t") out += "\\t";
    else if (
      char === " " &&
      (index < firstNonSpace || index > lastNonSpace)
    ) {
      out += "\\s";
    } else if (WRITE_UNSAFE_CHAR.test(char)) {
      out +=
        code > 0xffff
          ? `\\u{${code.toString(16)}}`
          : `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      out += char;
    }
    count += 1;
  }
  return out;
}
