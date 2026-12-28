import { expect, test } from "nsh/test";

import {
  escapeLiteral,
  findMatches,
  matchPreview,
  MAX_MATCHES,
  MAX_QUERY_CHARS,
  MAX_SEARCH_LINE_CHARS,
  stepMatch,
} from "./search";

test("finds literal matches case-insensitively and case-sensitively", () => {
  const text = "Hello world\nsay hello again\nHELLO";
  const loose = findMatches(text, "hello", { caseSensitive: false, regex: false });
  expect(loose.invalid).toBe(false);
  expect(loose.truncated).toBe(false);
  expect(loose.matches).toEqual([
    { line: 0, start: 0, end: 5 },
    { line: 1, start: 4, end: 9 },
    { line: 2, start: 0, end: 5 },
  ]);

  const exact = findMatches(text, "hello", { caseSensitive: true, regex: false });
  expect(exact.matches).toEqual([{ line: 1, start: 4, end: 9 }]);
});

test("treats regex metacharacters as literal text in plain mode", () => {
  const text = "a.b axb\n(a+b)";
  const result = findMatches(text, "a.b", { caseSensitive: true, regex: false });
  expect(result.matches).toEqual([{ line: 0, start: 0, end: 3 }]);
  expect(escapeLiteral("(a+b)")).toBe("\\(a\\+b\\)");
  const parens = findMatches(text, "(a+b)", {
    caseSensitive: true,
    regex: false,
  });
  expect(parens.matches).toEqual([{ line: 1, start: 0, end: 5 }]);
});

test("runs regex queries and reports invalid patterns", () => {
  const text = "error 42\nERROR 7\nok";
  const result = findMatches(text, "error \\d+", {
    caseSensitive: false,
    regex: true,
  });
  expect(result.matches).toEqual([
    { line: 0, start: 0, end: 8 },
    { line: 1, start: 0, end: 7 },
  ]);

  const bad = findMatches(text, "(error", { caseSensitive: true, regex: true });
  expect(bad.invalid).toBe(true);
  expect(bad.matches).toEqual([]);
  // The same text is fine as a literal.
  const literal = findMatches("(error", "(error", {
    caseSensitive: true,
    regex: false,
  });
  expect(literal.invalid).toBe(false);
  expect(literal.matches.length).toBe(1);
});

test("ignores empty queries, skips zero-width regex matches and caps query length", () => {
  const empty = findMatches("abc", "", { caseSensitive: false, regex: false });
  expect(empty).toEqual({ matches: [], invalid: false, truncated: false });

  const zero = findMatches("abc", "a*", { caseSensitive: true, regex: true });
  expect(zero.matches).toEqual([{ line: 0, start: 0, end: 1 }]);

  const long = "x".repeat(MAX_QUERY_CHARS + 1);
  expect(
    findMatches("x", long, { caseSensitive: false, regex: false }).invalid,
  ).toBe(true);
});

test("caps matches and long lines instead of scanning unbounded input", () => {
  const many = "x ".repeat(MAX_MATCHES + 10);
  const capped = findMatches(many, "x", { caseSensitive: true, regex: false });
  expect(capped.matches.length).toBe(MAX_MATCHES);
  expect(capped.truncated).toBe(true);

  const longLine = "a".repeat(MAX_SEARCH_LINE_CHARS) + "NEEDLE";
  const clipped = findMatches(longLine, "NEEDLE", {
    caseSensitive: true,
    regex: false,
  });
  expect(clipped.matches.length).toBe(0);
  expect(clipped.truncated).toBe(true);
});

test("steps matches with wrap-around", () => {
  expect(stepMatch(0, 1, 3)).toBe(1);
  expect(stepMatch(2, 1, 3)).toBe(0);
  expect(stepMatch(0, -1, 3)).toBe(2);
  expect(stepMatch(0, 1, 0)).toBe(0);
  expect(stepMatch(5, -1, 3)).toBe(1);
});

test("previews the matched line around the hit", () => {
  const short = "hello world\nneedle here";
  expect(matchPreview(short, { line: 1, start: 0, end: 6 })).toBe("needle here");

  const longLine = "0123456789".repeat(30) + "NEEDLE" + "abcdefghij".repeat(30);
  const hit = longLine.indexOf("NEEDLE");
  const preview = matchPreview(longLine, {
    line: 0,
    start: hit,
    end: hit + 6,
  });
  expect(preview.startsWith("…")).toBe(true);
  expect(preview.endsWith("…")).toBe(true);
  expect(preview.includes("NEEDLE")).toBe(true);

  const controlled = "\x1b[31mRED\x1b[0m";
  expect(matchPreview(controlled, { line: 0, start: 5, end: 8 })).toBe(
    "[31mRED [0m",
  );
});
