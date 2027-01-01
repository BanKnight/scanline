// Pure presentation helpers for command block cards (design spec §4
// `.block` / `.blk-h` / `.blk-cmd` / `.blk-out`). Kept free of signals and
// NSH imports so they can be unit tested directly.

import {
  isInvisibleCodePoint,
  isUnicodeSpaceCodePoint,
} from "../kernel/safeChars";
import type { CommandBlock, BlockState } from "./blocks";
import {
  clipTextEnd,
  sanitizeInlineText,
  sanitizeMultilineText,
} from "./safeText";

export type BlockDot = "ok" | "err" | "run" | "idle";

export const MAX_BLOCK_TITLE_CHARS = 32;
export const BLOCK_PREVIEW_LINES = 2;
export const BLOCK_PREVIEW_CHARS = 240;
/** Bounded display cap for the full command line on a card. */
export const MAX_BLOCK_COMMAND_CHARS = 4096;
/** Raw look-ahead when sanitizing a title (first line only). */
const TITLE_SCAN_CHARS = 4096;
/** Raw look-ahead cap for an output preview (unsafe-heavy output). */
const PREVIEW_SCAN_CHARS = 64 * 1024;

function isUnsafeMultilineCode(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    isInvisibleCodePoint(code)
  );
}

function isSpaceCode(code: number): boolean {
  return (
    code === 0x20 ||
    (code >= 0x09 && code <= 0x0d) ||
    isUnicodeSpaceCodePoint(code) ||
    isInvisibleCodePoint(code)
  );
}

function dotFor(state: BlockState, exitCode: number | null): BlockDot {
  if (state === "running") return "run";
  if (state !== "done") return "idle";
  if (exitCode === null) return "idle";
  return exitCode === 0 ? "ok" : "err";
}

/** Status dot role of a block: green ok, red failed, yellow running, neutral otherwise. */
export function blockDot(block: CommandBlock): BlockDot {
  return dotFor(block.state, block.exitCode);
}

/** Semantic color class for a block dot (matches `.dot.ok/.err/.run` tokens). */
export function blockDotClass(dot: BlockDot): string {
  switch (dot) {
    case "ok":
      return "bg-success";
    case "err":
      return "bg-danger";
    case "run":
      return "bg-warning";
    default:
      return "bg-ink-3";
  }
}

/**
 * Short card header title derived from the command: the first non-empty
 * line's first two words (`docker logs -f x` -> `docker logs`), clipped to
 * `MAX_BLOCK_TITLE_CHARS`. Falls back to `fallback` (localized "Command").
 */
export function blockTitle(
  command: string,
  fallback: string,
  maxChars = MAX_BLOCK_TITLE_CHARS,
): string {
  const scan = clipTextEnd(command, TITLE_SCAN_CHARS);
  const clean = sanitizeMultilineText(scan);
  let first = "";
  let pos = 0;
  while (pos <= clean.length) {
    const nl = clean.indexOf("\n", pos);
    const end = nl === -1 ? clean.length : nl;
    const trimmed = sanitizeInlineText(clean.slice(pos, end)).trim();
    if (trimmed.length > 0) {
      first = trimmed;
      break;
    }
    if (nl === -1) break;
    pos = nl + 1;
  }
  if (first.length === 0) return fallback;
  // First two whitespace-separated words, scanned without splitting the whole
  // line into tokens (bounded by the title scan window above).
  let words = "";
  let wordCount = 0;
  let i = 0;
  while (i < first.length && wordCount < 2) {
    while (i < first.length && isSpaceCode(first.charCodeAt(i))) i += 1;
    if (i >= first.length) break;
    const start = i;
    while (i < first.length && !isSpaceCode(first.charCodeAt(i))) i += 1;
    if (wordCount > 0) words += " ";
    words += first.slice(start, i);
    wordCount += 1;
  }
  return words.length > maxChars
    ? `${clipTextEnd(words, Math.max(1, maxChars - 1))}…`
    : words;
}

/**
 * Full command text for a card, sanitized with a bounded scan/display cap so
 * a forged 256 KiB command cannot force unbounded regex work or layout.
 */
export function blockCommandDisplay(
  command: string,
  maxChars = MAX_BLOCK_COMMAND_CHARS,
): string {
  const scanLimit = Math.max(4096, maxChars * 8 + 64);
  const scan = clipTextEnd(command, scanLimit);
  const clean = sanitizeMultilineText(scan);
  if (clean.length > maxChars) {
    return maxChars > 1
      ? `${clipTextEnd(clean, maxChars - 1)}…`
      : clipTextEnd(clean, maxChars);
  }
  return command.length > scan.length ? `${clean}…` : clean;
}

/**
 * Two-line / 240-char output preview; appends `…` when lines or characters
 * were cut. Empty output returns an empty string (no preview row). Scans at
 * most `PREVIEW_SCAN_CHARS` raw code units and stops as soon as the display
 * cap is exceeded, so a large running output is never sanitized in full.
 */
export function blockOutputPreview(
  output: string,
  maxLines = BLOCK_PREVIEW_LINES,
  maxChars = BLOCK_PREVIEW_CHARS,
): string {
  if (output.length === 0 || maxLines <= 0 || maxChars <= 0) return "";
  const limit = Math.min(output.length, PREVIEW_SCAN_CHARS);
  const parts: string[] = [];
  let used = 0;
  let lines = 1;
  let i = 0;
  while (i < limit) {
    const code = output.codePointAt(i) ?? 0;
    const charLength = code > 0xffff ? 2 : 1;
    // A surrogate pair straddling the scan boundary is skipped rather than
    // sliced into an orphaned high surrogate.
    if (charLength === 2 && i + charLength > limit) break;
    if (code === 0x0d && i + 1 < limit && output.charCodeAt(i + 1) === 0x0a) {
      // CRLF -> one line break.
      i += 1;
    }
    const isBreak = code === 0x0a || code === 0x0d;
    if (isBreak) {
      if (lines >= maxLines) return `${parts.join("")}…`;
      if (used + 1 > maxChars) {
        const out = parts.join("");
        return maxChars > 1
          ? `${clipTextEnd(out, maxChars - 1)}…`
          : clipTextEnd(out, maxChars);
      }
      parts.push("\n");
      used += 1;
      lines += 1;
      i += 1;
      continue;
    }
    // Tabs stay for alignment; lookalike blanks become ASCII spaces (same as
    // `sanitizeMultilineText`) and controls/invisible marks are dropped.
    const shown =
      code === 0x09
        ? "\t"
        : isUnicodeSpaceCodePoint(code)
          ? " "
          : isUnsafeMultilineCode(code)
            ? ""
            : output.slice(i, i + charLength);
    if (shown.length > 0) {
      if (used + shown.length > maxChars) {
        const out = parts.join("");
        return maxChars > 1
          ? `${clipTextEnd(out, maxChars - 1)}…`
          : clipTextEnd(out, maxChars);
      }
      parts.push(shown);
      used += shown.length;
    }
    i += charLength;
  }
  const text = parts.join("");
  return output.length > limit ? `${clipTextEnd(text, text.length)}…` : text;
}

/** Human duration `340ms` / `1.2s` / `1m 5s`; empty when unknown. */
export function formatBlockDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return "";
  }
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}m ${rest}s`;
}

/** Duration between OSC 133 `A` and `D`; null while the block runs. */
export function blockDuration(block: CommandBlock): string {
  if (block.endedAt === null || block.startedAt === null) return "";
  return formatBlockDuration(block.endedAt - block.startedAt);
}

/** Failed block: done with a non-zero exit code (offers "Explain failure"). */
export function isBlockFailure(block: CommandBlock): boolean {
  return block.state === "done" && block.exitCode !== null && block.exitCode !== 0;
}
