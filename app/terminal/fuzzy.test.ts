import { expect, test } from "nsh/test";

import { fuzzy, fuzzyFilter, highlightSegments } from "./fuzzy";

test("fuzzy matches acronyms, substrings, words and rejects mismatches", () => {
  const acronym = fuzzy("New terminal tab", "nwtb");
  expect(acronym).not.toBe(null);
  expect(acronym!.indices).toEqual([0, 2, 4, 15]);

  const substring = fuzzy("New terminal tab", "term");
  expect(substring).not.toBe(null);
  expect(substring!.indices).toEqual([4, 5, 6, 7]);

  const multi = fuzzy("Split right", "sp ri");
  expect(multi).not.toBe(null);
  expect(multi!.indices).toEqual([0, 1, 6, 7]);

  expect(fuzzy("New terminal tab", "zzz")).toBe(null);
  expect(fuzzy("New terminal tab", "new z")).toBe(null);
  // Scattered mid-word letters are not a match: "Greet" must not hit a long
  // split-right label through stray letters in its keywords.
  expect(
    fuzzy("Split right split-right pane vertical columns", "greet"),
  ).toBe(null);
  // One adjacent pair plus scattered letters ("t"+"a" in "assistant") is not
  // enough for a four-letter token.
  expect(fuzzy("ai assistant side panel", "tail")).toBe(null);
  expect(fuzzy("New terminal tab", "")).toEqual({ score: 0, indices: [] });
  expect(fuzzy("anything", "   ")).toEqual({ score: 0, indices: [] });

  // Lowercasing can change UTF-16 length ("İ" -> "i̇"); highlight
  // indices must still point into the original text.
  expect(fuzzy("İstanbul", "stan")!.indices).toEqual([1, 2, 3, 4]);
  expect(fuzzy("İstanbul", "i")!.indices).toEqual([0]);
  expect(fuzzy("İSTANBUL", "stan")!.indices).toEqual([1, 2, 3, 4]);
});

test("fuzzy prefers contiguous and word-start matches and ignores case", () => {
  const exact = fuzzy("Search terminal", "search")!;
  const scattered = fuzzy("Search terminal", "s e a")!;
  expect(exact.score).toBeGreaterThan(scattered.score);
  expect(fuzzy("Search terminal", "SEARCH")!.indices).toEqual([0, 1, 2, 3, 4, 5]);

  const wordStart = fuzzy("New terminal tab", "t")!;
  expect(wordStart.indices).toEqual([4]);
  const camel = fuzzy("openTrustRules", "tr")!;
  expect(camel.indices).toEqual([4, 5]);
});

test("fuzzyFilter keeps input order for empty queries and ranks best matches first", () => {
  const items = [
    { id: "search", label: "Search terminal" },
    { id: "trust", label: "Trust rules" },
    { id: "new-tab", label: "New terminal tab" },
    { id: "demo-hello", label: "Plugin hello" },
  ];
  const fields = (item: { id: string; label: string }) => [item.label, item.id];

  expect(fuzzyFilter("", items, fields).map((entry) => entry.item.id)).toEqual([
    "search",
    "trust",
    "new-tab",
    "demo-hello",
  ]);
  expect(fuzzyFilter("  ", items, fields).map((entry) => entry.item.id)).toEqual([
    "search",
    "trust",
    "new-tab",
    "demo-hello",
  ]);

  const ranked = fuzzyFilter("nwtb", items, fields);
  expect(ranked.map((entry) => entry.item.id)).toEqual(["new-tab"]);
  expect(ranked[0]!.indices).toEqual([0, 2, 4, 15]);

  // A query that only matches a secondary field filters, but does not
  // highlight characters in the primary label.
  const secondary = fuzzyFilter("demo-hello", items, fields);
  expect(secondary.map((entry) => entry.item.id)).toEqual(["demo-hello"]);
  expect(secondary[0]!.indices).toEqual([]);

  // A token never spans two fields: "alp" matches the title "alpha" but not
  // an item whose separate alias fields only contain a, l and p apart.
  const split = [
    { label: "Trust rules", aliases: ["allow rules", "approval"] },
    { label: "alpha", aliases: [] },
  ];
  const splitFields = (item: { label: string; aliases: string[] }) => [
    item.label,
    ...item.aliases,
  ];
  expect(
    fuzzyFilter("alp", split, splitFields).map((entry) => entry.item.label),
  ).toEqual(["alpha"]);
  // Separate tokens may still match different fields.
  expect(
    fuzzyFilter("trust approval", split, splitFields).map(
      (entry) => entry.item.label,
    ),
  ).toEqual(["Trust rules"]);
});

test("highlightSegments splits runs at matched indices and ignores invalid ones", () => {
  expect(highlightSegments("New terminal tab", [0, 2, 4, 15])).toEqual([
    { text: "N", hit: true },
    { text: "e", hit: false },
    { text: "w", hit: true },
    { text: " ", hit: false },
    { text: "t", hit: true },
    { text: "erminal ta", hit: false },
    { text: "b", hit: true },
  ]);
  expect(highlightSegments("abc", [])).toEqual([{ text: "abc", hit: false }]);
  expect(highlightSegments("abc", [0, 1, 2])).toEqual([
    { text: "abc", hit: true },
  ]);
  expect(highlightSegments("abc", [-1, 99, 1.5, 1])).toEqual([
    { text: "a", hit: false },
    { text: "b", hit: true },
    { text: "c", hit: false },
  ]);
  expect(highlightSegments("", [0])).toEqual([]);
});
