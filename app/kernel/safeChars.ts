// Shared character-safety predicates (feature 29). The same invisible-character
// set gates raw terminal writes (`WRITE_UNSAFE_CHAR`), display/prompt
// sanitizers (`INVISIBLE_BODY_SOURCE`) and namespace validators so the
// confirmed payload, preview and audit entry stay aligned.
// Allows ASCII space, tab, LF and CR; rejects other C0/C1/DEL controls,
// non-ASCII space separators (lookalike blanks), Unicode format/invisible
// code points that can spoof or hide bytes: soft hyphen, Arabic number
// signs/isolate, Syriac abbreviation mark, NKo combining marks, Arabic sign,
// Mongolian vowel separator/free variation selectors, Hangul and Khmer
// fillers, bidi controls/isolators/separators, zero-width marks, interlinear
// annotation controls, variation selectors, BOM, shorthand and musical format
// controls, Egyptian hieroglyph format controls, tag characters and variation
// selectors supplement.

type CodePointRange = readonly [number, number];

/** Invisible/format code points (no C0/C1 controls or space separators). */
export const INVISIBLE_RANGES: readonly CodePointRange[] = [
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x0600, 0x0605],
  [0x061c, 0x061c],
  [0x06dd, 0x06dd],
  [0x070f, 0x070f],
  [0x0890, 0x0891],
  [0x08e2, 0x08e2],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x206f],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffb],
  [0x110bd, 0x110bd],
  [0x110cd, 0x110cd],
  [0x13430, 0x1343f],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe007f],
  [0xe0100, 0xe01ef],
];

/** Non-ASCII space separator code points (lookalike blanks). */
export const UNICODE_SPACE_RANGES: readonly CodePointRange[] = [
  [0x00a0, 0x00a0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
];

function escapeCodePoint(codePoint: number): string {
  return codePoint <= 0xffff
    ? `\\u${codePoint.toString(16).padStart(4, "0")}`
    : `\\u{${codePoint.toString(16)}}`;
}

function rangesToSource(ranges: readonly CodePointRange[]): string {
  return ranges
    .map(([start, end]) =>
      start === end
        ? escapeCodePoint(start)
        : `${escapeCodePoint(start)}-${escapeCodePoint(end)}`,
    )
    .join("");
}

/** Invisible/format code point regex source (no C0/C1 controls or spaces). */
export const INVISIBLE_BODY_SOURCE = rangesToSource(INVISIBLE_RANGES);

/** Non-ASCII space separator regex source. */
export const UNICODE_SPACE_BODY_SOURCE = rangesToSource(UNICODE_SPACE_RANGES);

export const INVISIBLE_CHAR = new RegExp(`[${INVISIBLE_BODY_SOURCE}]`, "u");

export const UNICODE_SPACE_CHAR = new RegExp(
  `[${UNICODE_SPACE_BODY_SOURCE}]`,
  "u",
);

export const WRITE_UNSAFE_CHAR = new RegExp(
  `[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f-\\u009f${UNICODE_SPACE_BODY_SOURCE}${INVISIBLE_BODY_SOURCE}]`,
  "u",
);

/** C0/C1 controls plus invisible/format code points (no space separators). */
export const CONTROL_OR_INVISIBLE_BODY_SOURCE =
  `\\u0000-\\u001f\\u007f-\\u009f${INVISIBLE_BODY_SOURCE}`;

export const CONTROL_OR_INVISIBLE_CHAR = new RegExp(
  `[${CONTROL_OR_INVISIBLE_BODY_SOURCE}]`,
  "u",
);

/**
 * Truncates text to at most `end` UTF-16 code units without leaving a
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

function inRanges(ranges: readonly CodePointRange[], codePoint: number): boolean {
  // Ranges are sorted and non-overlapping; binary search keeps per-code-point
  // checks O(log n) for large previews and prompt sanitization.
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const [start, end] = ranges[mid]!;
    if (codePoint < start) high = mid - 1;
    else if (codePoint > end) low = mid + 1;
    else return true;
  }
  return false;
}

/** Whether `codePoint` is an invisible format/placeholder code point. */
export function isInvisibleCodePoint(codePoint: number): boolean {
  return inRanges(INVISIBLE_RANGES, codePoint);
}

/** Whether `codePoint` is a non-ASCII space separator (lookalike blank). */
export function isUnicodeSpaceCodePoint(codePoint: number): boolean {
  return inRanges(UNICODE_SPACE_RANGES, codePoint);
}

/** Whether `codePoint` is unsafe in raw terminal writes (except tab/LF/CR/space). */
export function isWriteUnsafeCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x00 && codePoint <= 0x08) ||
    codePoint === 0x0b ||
    codePoint === 0x0c ||
    (codePoint >= 0x0e && codePoint <= 0x1f) ||
    (codePoint >= 0x7f && codePoint <= 0x9f) ||
    isUnicodeSpaceCodePoint(codePoint) ||
    isInvisibleCodePoint(codePoint)
  );
}

/** Whether `text` contains a control or invisible code point unsafe to write. */
export function hasWriteUnsafe(text: string): boolean {
  return WRITE_UNSAFE_CHAR.test(text);
}

/**
 * Whether `text` contains a C0/C1 control or invisible/format code point.
 * Used where single-line printable text is required (exec commands, rule
 * patterns, ids) so tab/newline/CR are rejected too.
 */
export function hasControlOrInvisible(text: string): boolean {
  return CONTROL_OR_INVISIBLE_CHAR.test(text);
}
