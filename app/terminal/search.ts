// Scrollback search over `TerminalRef.text()` snapshots (feature 11).
//
// NSH `Terminal` exposes only a full text snapshot (`TerminalRef.text()`):
// there is no per-cell style, no selection setter, no scroll-to-line and no
// search-match highlight API. Search therefore counts and navigates matches
// in the snapshot (and shows the current hit's line in the overlay); it cannot
// paint hits inside the terminal grid. See `DESIGN.md` / `README.md`.

import { clipTextEnd, clipTextRange } from "./safeText";

export interface SearchOptions {
  caseSensitive: boolean;
  regex: boolean;
}

export interface SearchMatch {
  /** 0-based line in the snapshot. */
  line: number;
  /** UTF-16 offsets inside the line. */
  start: number;
  end: number;
}

export interface SearchResult {
  matches: SearchMatch[];
  /** The regex query did not compile. */
  invalid: boolean;
  /** More matches exist than `MAX_MATCHES`; the list stops at the cap. */
  truncated: boolean;
}

/** Longest accepted query, in UTF-16 units. */
export const MAX_QUERY_CHARS = 128;
/** Match cap per snapshot; keeps counts and rendering bounded. */
export const MAX_MATCHES = 1000;
/** Per-line scan cap; bounds regex work on a huge single line. */
export const MAX_SEARCH_LINE_CHARS = 16 * 1024;
/** Tighter per-line cap for user-supplied regular expressions. */
export const MAX_SEARCH_REGEX_LINE_CHARS = 2 * 1024;
/** Total snapshot scan cap, in UTF-16 units. */
export const MAX_SEARCH_TEXT_CHARS = 2 * 1024 * 1024;
/** Wall-clock budget between line scans (a single `exec` can still backtrack). */
const SEARCH_TIME_BUDGET_MS = 50;
/** Context characters shown around the current hit in the overlay. */
export const PREVIEW_CONTEXT = 48;

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** Escapes a literal query so plain mode searches it as text. */
export function escapeLiteral(query: string): string {
  return query.replace(REGEX_SPECIAL, "\\$&");
}

/**
 * Finds non-overlapping matches of `query` in `text`, line by line. An empty
 * query has no matches (and is not invalid). Plain mode matches literally;
 * regex mode compiles `query` as a JavaScript RegExp. Zero-width matches are
 * skipped.
 */
export function findMatches(
  text: string,
  query: string,
  options: SearchOptions,
): SearchResult {
  if (query.length === 0) {
    return { matches: [], invalid: false, truncated: false };
  }
  if (query.length > MAX_QUERY_CHARS) {
    return { matches: [], invalid: true, truncated: false };
  }
  const flags = options.caseSensitive ? "g" : "gi";
  let pattern: RegExp;
  try {
    pattern = new RegExp(options.regex ? query : escapeLiteral(query), flags);
  } catch {
    return { matches: [], invalid: true, truncated: false };
  }

  const matches: SearchMatch[] = [];
  let truncated = false;
  let scanned = 0;
  let offset = 0;
  let lineIndex = 0;
  const length = text.length;
  const lineCap = options.regex
    ? MAX_SEARCH_REGEX_LINE_CHARS
    : MAX_SEARCH_LINE_CHARS;
  const deadline = Date.now() + SEARCH_TIME_BUDGET_MS;
  while (offset <= length) {
    if (scanned > MAX_SEARCH_TEXT_CHARS) {
      truncated = true;
      break;
    }
    if ((lineIndex & 0xff) === 0 && Date.now() > deadline) {
      truncated = true;
      break;
    }
    const nl = text.indexOf("\n", offset);
    const lineEnd = nl === -1 ? length : nl;
    const lineLength = lineEnd - offset;
    scanned += lineLength + (nl === -1 ? 0 : 1);
    // Long lines are scanned only up to the cap; matches past it are not
    // reported (keeps a pathological regex from freezing the UI). Slicing
    // only this bounded window avoids splitting the whole snapshot up front.
    const subjectLength = Math.min(lineLength, lineCap);
    const subject = clipTextEnd(
      text.slice(offset, offset + subjectLength),
      subjectLength,
    );
    if (lineLength > lineCap) truncated = true;
    pattern.lastIndex = 0;
    for (;;) {
      const match = pattern.exec(subject);
      if (match === null) break;
      const start = match.index;
      const end = start + match[0].length;
      if (end > start) {
        matches.push({ line: lineIndex, start, end });
        if (matches.length >= MAX_MATCHES) {
          truncated = true;
          return { matches, invalid: false, truncated };
        }
      }
      if (match[0].length === 0) {
        // Zero-width match: step past it so `exec` makes progress.
        pattern.lastIndex = start + 1;
        if (pattern.lastIndex > subject.length) break;
      }
    }
    if (nl === -1) break;
    offset = nl + 1;
    lineIndex += 1;
  }
  return { matches, invalid: false, truncated };
}

/** Next match index when stepping by `delta` (+1 next, -1 previous), wrapping. */
export function stepMatch(
  current: number,
  delta: 1 | -1,
  total: number,
): number {
  if (total <= 0) return 0;
  const base = ((current % total) + total) % total;
  return (base + delta + total) % total;
}

/**
 * Splits only the searchable window of a snapshot into lines, so preview
 * lookups do not allocate lines for text beyond the scan cap. Callers that
 * navigate matches use this once per refresh and pass the lines to
 * `matchPreviewFromLines`.
 */
export function splitSearchLines(text: string): string[] {
  const limit = Math.min(
    text.length,
    MAX_SEARCH_TEXT_CHARS + MAX_SEARCH_LINE_CHARS,
  );
  const scan = text.length > limit ? text.slice(0, limit) : text;
  return scan.split("\n");
}

/** One-line preview from an already split snapshot. */
export function matchPreviewFromLines(
  lines: readonly string[],
  match: SearchMatch,
  context = PREVIEW_CONTEXT,
): string {
  const raw = lines[match.line] ?? "";
  // Flatten every control (including CR) to one space in place so match
  // offsets stay aligned with the snapshot.
  const line = raw.replace(/[\x00-\x1f\x7f]/g, " ");
  const start = Math.max(0, Math.min(match.start, line.length));
  const end = Math.max(start, Math.min(match.end, line.length));
  if (line.length <= context * 2) return line.trim();
  const from = Math.max(0, start - context);
  const to = Math.min(line.length, end + context);
  return `${from > 0 ? "…" : ""}${clipTextRange(line, from, to).trim()}${to < line.length ? "…" : ""}`;
}

/**
 * One-line preview of a match's line: the text around the hit, with an
 * ellipsis where the line was clipped. Control characters are flattened so
 * the preview stays one line.
 */
export function matchPreview(
  text: string,
  match: SearchMatch,
  context = PREVIEW_CONTEXT,
): string {
  return matchPreviewFromLines(splitSearchLines(text), match, context);
}
