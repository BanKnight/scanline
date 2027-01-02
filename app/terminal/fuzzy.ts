// Pure fuzzy matcher for the command palette (and any other type-to-filter
// list). Kept free of signals and NSH imports so it can be unit tested
// directly.
//
// Strategy: every whitespace-separated token must match as a sequence of
// characters (case-insensitive, possibly non-contiguous: "nwtb" matches
// "New terminal tab"). Matching prefers a contiguous substring, then word
// starts, then consecutive characters; ties break by earlier and shorter
// matches, and the final order is stable (input order for equal scores, and
// the untouched input order for an empty query).

export interface FuzzyResult {
  /** Higher is better; ties keep input order. May be non-positive for very long fields. */
  score: number;
  /** 0-based indices into the matched text that the query hit. */
  indices: number[];
}

interface TokenMatch {
  indices: number[];
  /** Match quality contribution; can be negative for matches far into the text. */
  bonus: number;
}

interface LoweredText {
  /** Lowercased text matched against.
   *  When lowercasing preserves UTF-16 length (the ASCII fast path), `map` is
   *  empty and lower indices equal original indices. */
  lower: string;
  /** Original UTF-16 index for each code unit of `lower` (non-ASCII only). */
  map: number[];
}

/**
 * Lowercases `text` while keeping a map back to original UTF-16 indices.
 * Lowercasing can change length (e.g. "İ" -> "i̇"), so highlight indices must
 * be translated back to the original string instead of being used directly.
 */
function lowerWithMap(text: string): LoweredText {
  let ascii = true;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) >= 0x80) {
      ascii = false;
      break;
    }
  }
  if (ascii) return { lower: text.toLowerCase(), map: [] };
  let lower = "";
  const map: number[] = [];
  let offset = 0;
  for (const ch of text) {
    const lowered = ch.toLowerCase();
    lower += lowered;
    for (let i = 0; i < lowered.length; i += 1) map.push(offset);
    offset += ch.length;
  }
  return { lower, map };
}

function originalIndex(lowered: LoweredText, index: number): number {
  if (lowered.map.length === 0) return index;
  const original = lowered.map[index];
  return original === undefined ? index : original;
}

function isWordBoundary(text: string, index: number): boolean {
  if (index === 0) return true;
  const prev = text.charCodeAt(index - 1);
  // Space, tab, newline, or punctuation/separator.
  if (prev <= 0x20) return true;
  if (prev === 0x2f /* / */ || prev === 0x5c /* \ */) return true;
  if (prev === 0x2d /* - */ || prev === 0x5f /* _ */ || prev === 0x2e /* . */)
    return true;
  if (prev === 0x3a /* : */ || prev === 0x2c /* , */) return true;
  // camelCase transition: "newTab" -> boundary before T.
  const cur = text.charCodeAt(index);
  if (prev >= 0x61 && prev <= 0x7a && cur >= 0x41 && cur <= 0x5a) return true;
  return false;
}

/**
 * Best match for a single token within `lowered.lower` (lowercased text paired
 * with a map back to original indices). Returned indices are original UTF-16
 * indices into `text`.
 */
function matchToken(
  text: string,
  lowered: LoweredText,
  token: string,
): TokenMatch | null {
  if (token.length === 0) return null;
  const lower = lowered.lower;
  const toOriginal = (index: number) => originalIndex(lowered, index);
  const boundaryAt = (index: number) =>
    isWordBoundary(text, toOriginal(index));

  // Fast path: contiguous substring wins, preferring a word-start, then the
  // earliest occurrence.
  let bestSubstring = -1;
  let searchFrom = 0;
  while (searchFrom <= lower.length - token.length) {
    const at = lower.indexOf(token, searchFrom);
    if (at < 0) break;
    if (bestSubstring < 0) bestSubstring = at;
    if (boundaryAt(at)) {
      bestSubstring = at;
      break;
    }
    searchFrom = at + 1;
  }
  if (bestSubstring >= 0) {
    const indices: number[] = [];
    for (let i = 0; i < token.length; i += 1) {
      indices.push(toOriginal(bestSubstring + i));
    }
    const boundaryBonus = boundaryAt(bestSubstring) ? 40 : 0;
    // Shorter text with a match late is less valuable than an early match;
    // text length itself is applied once by `fuzzy`.
    const bonus = 80 + boundaryBonus - toOriginal(bestSubstring);
    return { indices, bonus };
  }

  // Subsequence fallback: greedy left-to-right scan, then a small local
  // improvement that pulls characters toward earlier word boundaries.
  const indices: number[] = [];
  let cursor = 0;
  for (let t = 0; t < token.length; t += 1) {
    const ch = token[t]!;
    const found = lower.indexOf(ch, cursor);
    if (found < 0) return null;
    indices.push(found);
    cursor = found + 1;
  }

  let bonus = 0;
  let boundaries = 0;
  let consecutivePairs = 0;
  if (boundaryAt(indices[0]!)) boundaries += 1;
  for (let i = 1; i < indices.length; i += 1) {
    const prev = indices[i - 1]!;
    const cur = indices[i]!;
    if (cur === prev + 1) consecutivePairs += 1;
    if (boundaryAt(cur)) boundaries += 1;
  }
  // Reject scattered mid-word coincidences ("greet", "tail" inside a long
  // unrelated label): initials-style acronyms need at least two word starts;
  // short tokens (1-2 chars) may rely on one adjacent pair, longer tokens
  // (>=3 chars) need at least one run of 3 consecutive characters (2 pairs).
  const requiredPairs = token.length <= 2 ? 1 : 2;
  if (boundaries < 2 && consecutivePairs < requiredPairs) return null;
  for (let i = 1; i < indices.length; i += 1) {
    const prev = indices[i - 1]!;
    const cur = indices[i]!;
    if (cur === prev + 1) bonus += 12;
    if (boundaryAt(cur)) bonus += 20;
  }
  if (boundaryAt(indices[0]!)) bonus += 20;
  bonus -= toOriginal(indices[0]!);
  return { indices: indices.map(toOriginal), bonus };
}

/** Best match for `token` within any single field (never across fields). */
function matchFields(
  fields: readonly string[],
  token: string,
): TokenMatch | null {
  let best: TokenMatch | null = null;
  let offset = 0;
  for (const field of fields) {
    if (field.length > 0) {
      const match = matchToken(field, lowerWithMap(field), token);
      if (match !== null && (best === null || match.bonus > best.bonus)) {
        best = {
          indices: match.indices.map((index) => index + offset),
          bonus: match.bonus,
        };
      }
    }
    offset += field.length + 1;
  }
  return best;
}

/**
 * Scores `fields` joined with single spaces against `query`; each query token
 * must match within one field (a token never spans two fields). Returned
 * indices are offsets into the joined string.
 */
function fuzzyFields(
  fields: readonly string[],
  query: string,
): FuzzyResult | null {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter((t) => t.length > 0);
  if (tokens.length === 0) return { score: 0, indices: [] };
  const hit = new Set<number>();
  let score = 0;
  for (const token of tokens) {
    const match = matchFields(fields, token);
    if (match === null) return null;
    for (const index of match.indices) hit.add(index);
    score += match.bonus;
  }
  score /= tokens.length;
  // Prefer shorter labels when the match quality is equal.
  const totalLength = fields.reduce((sum, field) => sum + field.length, 0);
  score -= totalLength * 0.25;
  const indices = Array.from(hit).sort((a, b) => a - b);
  return { score, indices };
}

/**
 * Scores `text` against `query`. Returns null when any query token does not
 * match; an empty (or whitespace-only) query returns `{ score: 0, indices: [] }`.
 */
export function fuzzy(text: string, query: string): FuzzyResult | null {
  return fuzzyFields([text], query);
}

export interface FuzzyFiltered<T> {
  item: T;
  score: number;
  indices: number[];
}

/**
 * Filters and orders `items` by their fuzzy match against several candidate
 * fields joined with single spaces. Tokens may match across fields (e.g. a
 * title token plus an owner token). Returned `indices` are offsets into the
 * first (primary) field only, for highlighting the visible label; matches
 * that only touch secondary fields return no indices.
 */
export function fuzzyFilter<T>(
  query: string,
  items: readonly T[],
  fields: (item: T) => readonly string[],
): FuzzyFiltered<T>[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return items.map((item) => ({ item, score: 0, indices: [] }));
  }
  const out: Array<FuzzyFiltered<T> & { order: number }> = [];
  for (let order = 0; order < items.length; order += 1) {
    const item = items[order]!;
    const parts = fields(item);
    const primary = parts[0] ?? "";
    const primaryLength = primary.length;
    const firstNonEmpty = parts.find((part) => part.trim().length > 0);
    if (firstNonEmpty === undefined) continue;
    const result = fuzzyFields(parts, trimmed);
    if (result === null) continue;
    const indices = result.indices.filter((index) => index < primaryLength);
    out.push({ item, score: result.score, indices, order });
  }
  out.sort((a, b) => b.score - a.score || a.order - b.order);
  return out.map(({ item, score, indices }) => ({ item, score, indices }));
}

export interface HighlightSegment {
  text: string;
  hit: boolean;
}

/**
 * Splits `text` into alternating plain/highlighted runs at the matched
 * UTF-16 `indices` (out-of-range, negative and non-integer indices are
 * ignored). Adjacent characters of the same kind merge into one run.
 */
export function highlightSegments(
  text: string,
  indices: readonly number[],
): HighlightSegment[] {
  if (text.length === 0) return [];
  const hits = new Set<number>();
  for (const index of indices) {
    if (Number.isInteger(index) && index >= 0 && index < text.length) {
      hits.add(index);
    }
  }
  if (hits.size === 0) return [{ text, hit: false }];
  const out: HighlightSegment[] = [];
  let start = 0;
  let hit = hits.has(0);
  for (let i = 1; i <= text.length; i += 1) {
    const nextHit = i < text.length ? hits.has(i) : !hit;
    if (nextHit !== hit) {
      out.push({ text: text.slice(start, i), hit });
      start = i;
      hit = nextHit;
    }
  }
  return out;
}
