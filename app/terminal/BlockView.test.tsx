import { expect, test } from "nsh/test";

import {
  blockCommandDisplay,
  blockDot,
  blockDotClass,
  blockDuration,
  blockOutputPreview,
  blockTitle,
  formatBlockDuration,
  isBlockFailure,
} from "./blockView";
import type { CommandBlock } from "./blocks";
import {
  encodePaste,
  MAX_PASTE_PREVIEW_CHARS,
  needsPasteConfirmation,
  pasteSummary,
} from "./paste";
import {
  isRerunAllowed,
  sanitizeInlineText,
  sanitizeMultilineText,
} from "./safeText";

function block(overrides: Partial<CommandBlock> = {}): CommandBlock {
  return {
    id: 1,
    prompt: "$ ",
    command: "echo hi",
    output: "hi",
    exitCode: 0,
    state: "done",
    startedAt: 1000,
    endedAt: 1500,
    outputTruncated: false,
    executedAt: null,
    origin: "user",
    approval: null,
    aiExplain: null,
    starred: false,
    progress: null,
    programStatus: null,
    programApp: null,
    programTitle: null,
    programMessage: null,
    programKind: null,
    ...overrides,
  };
}

test("blockTitle keeps the first two words of the first non-empty line", () => {
  expect(blockTitle("docker logs -f scanline-dev", "Command")).toBe("docker logs");
  expect(blockTitle("cargo test --release", "Command")).toBe("cargo test");
  expect(blockTitle("\n  git pull --rebase\nsecond", "Command")).toBe("git pull");
  expect(blockTitle("   ", "Command")).toBe("Command");
  expect(blockTitle("averyveryverylongcommandnamewithouthspaces", "Command", 10)).toBe(
    "averyvery…",
  );
});

test("blockOutputPreview clamps to two lines and clips long text", () => {
  expect(blockOutputPreview("")).toBe("");
  expect(blockOutputPreview("one\ntwo")).toBe("one\ntwo");
  expect(blockOutputPreview("one\ntwo\nthree")).toBe("one\ntwo…");
  expect(blockOutputPreview("one\n\ntwo")).toBe("one\n…");
  const long = "x".repeat(300);
  const clipped = blockOutputPreview(long);
  expect(clipped.length).toBeLessThanOrEqual(240);
  expect(clipped.endsWith("…")).toBe(true);
  expect(blockOutputPreview("one\ntwo\nthree", 1, 100)).toBe("one…");
});

test("block display helpers bound huge untrusted text", () => {
  const bidi = String.fromCharCode(0x202e);
  expect(blockCommandDisplay(`echo ${bidi}hi`)).toBe("echo hi");
  const huge = "x".repeat(100_000);
  const display = blockCommandDisplay(huge);
  expect(display.length).toBeLessThanOrEqual(4096);
  expect(display.endsWith("…")).toBe(true);
  expect(blockOutputPreview(`ok${"y".repeat(50_000)}`).length).toBeLessThanOrEqual(
    240,
  );
  // Many unsafe characters must not make the preview scan unbounded.
  const hidden = `${bidi.repeat(70_000)}tail`;
  expect(blockOutputPreview(hidden).length).toBeLessThanOrEqual(240);
  expect(blockTitle(`${" ".repeat(100_000)}git status`, "Command")).toBe(
    "Command",
  );
  // Truncation never leaves a dangling surrogate half.
  const emoji = String.fromCodePoint(0x1f600);
  const clipped = blockCommandDisplay(`echo ${emoji}`, 6);
  expect(clipped).toBe("echo …");
  expect(clipped.length).toBe(6);
  const preview = blockOutputPreview(emoji, 1, 1);
  expect(preview.includes(String.fromCharCode(0xd83d))).toBe(false);
  // A surrogate pair straddling the 64KiB scan boundary is skipped instead of
  // leaving an orphaned high surrogate in the preview.
  const boundary = blockOutputPreview(
    `${"a".repeat(64 * 1024 - 1)}${emoji}b`,
    2,
    240,
  );
  const high = String.fromCharCode(0xd83d);
  expect(boundary.includes(high)).toBe(false);
  expect(boundary.endsWith("…")).toBe(true);
  // Lookalike spaces and CR normalize the same way as sanitizeMultilineText.
  expect(blockOutputPreview(`a\u00a0b\u3000c\r\nd`)).toBe("a b c\nd");
});

test("block dot, duration and failure helpers follow block state", () => {
  expect(blockDot(block())).toBe("ok");
  expect(blockDot(block({ exitCode: 1 }))).toBe("err");
  expect(blockDot(block({ state: "running", exitCode: null, endedAt: null }))).toBe("run");
  expect(blockDot(block({ state: "prompt", exitCode: null, endedAt: null }))).toBe("idle");
  expect(blockDot(block({ state: "done", exitCode: null }))).toBe("idle");
  expect(blockDotClass("ok")).toBe("bg-success");
  expect(blockDotClass("err")).toBe("bg-danger");
  expect(blockDotClass("run")).toBe("bg-warning");
  expect(blockDotClass("idle")).toBe("bg-ink-3");

  expect(formatBlockDuration(340)).toBe("340ms");
  expect(formatBlockDuration(1234)).toBe("1.2s");
  expect(formatBlockDuration(65_000)).toBe("1m 5s");
  expect(formatBlockDuration(null)).toBe("");
  expect(formatBlockDuration(-1)).toBe("");
  expect(blockDuration(block())).toBe("500ms");
  expect(blockDuration(block({ endedAt: null }))).toBe("");

  expect(isBlockFailure(block({ exitCode: 1 }))).toBe(true);
  expect(isBlockFailure(block())).toBe(false);
  expect(isBlockFailure(block({ state: "running", exitCode: 1 }))).toBe(false);
});

test("untrusted text sanitizers drop controls/bidi/zero-width marks and gate reruns", () => {
  const bidi = String.fromCharCode(0x202e);
  const zeroWidth = String.fromCharCode(0x200b);
  const alm = String.fromCharCode(0x061c);
  const wordJoiner = String.fromCharCode(0x2060);
  const invisibleTimes = String.fromCharCode(0x2062);
  const bom = String.fromCharCode(0xfeff);
  const esc = String.fromCharCode(0x1b);
  const tab = String.fromCharCode(9);
  expect(
    sanitizeInlineText(
      `a${bidi}b${zeroWidth}c${alm}${wordJoiner}${invisibleTimes}${bom}${esc}${tab}d`,
    ),
  ).toBe("abc d");
  expect(sanitizeMultilineText(`a${bidi}b\r\nc${esc}d${tab}e`)).toBe(
    `ab\ncd${tab}e`,
  );
  expect(blockTitle(`echo ${bidi}hi`, "Command")).toBe("echo hi");
  expect(blockOutputPreview(`ok${bidi}${zeroWidth}\nline2`)).toBe("ok\nline2");

  expect(isRerunAllowed("echo hi")).toBe(true);
  expect(isRerunAllowed("   ")).toBe(false);
  expect(isRerunAllowed(`echo${tab}hi`)).toBe(false);
  expect(isRerunAllowed(`echo ${bidi}hi`)).toBe(false);
  expect(isRerunAllowed("echo a\necho b")).toBe(false);
  expect(isRerunAllowed(`echo ${zeroWidth}hi`)).toBe(false);
  expect(isRerunAllowed(`echo ${alm}hi`)).toBe(false);
  expect(isRerunAllowed(`echo ${wordJoiner}hi`)).toBe(false);
});

test("paste summary strips invisible characters from the first-line preview", () => {
  const bidi = String.fromCharCode(0x202e);
  const zeroWidth = String.fromCharCode(0x200b);
  const alm = String.fromCharCode(0x061c);
  const invisibleTimes = String.fromCharCode(0x2062);
  expect(
    pasteSummary(`echo ${bidi}SAFE${alm}${invisibleTimes}${zeroWidth}\necho next`),
  ).toEqual({
    lines: 2,
    firstLine: "echo SAFE",
  });
  // The encoded bytes sent to the PTY drop the same marks as the preview.
  expect(
    encodePaste(
      `echo ${bidi}SAFE${alm}${invisibleTimes}${zeroWidth}\nnext${String.fromCharCode(0x1b)}`,
      false,
    ),
  ).toBe("echo SAFE\rnext");
  expect(encodePaste(`echo ${bidi}SAFE${zeroWidth}`, true)).toBe(
    "\x1b[200~echo SAFE\x1b[201~",
  );
});

test("paste protection asks for confirmation on any line break", () => {
  expect(needsPasteConfirmation("echo hi")).toBe(false);
  expect(needsPasteConfirmation("echo a\necho b")).toBe(true);
  expect(needsPasteConfirmation("echo a\r\necho b")).toBe(true);
  expect(needsPasteConfirmation("echo a\r")).toBe(true);

  expect(pasteSummary("")).toEqual({ lines: 0, firstLine: "" });
  expect(pasteSummary("echo one")).toEqual({ lines: 1, firstLine: "echo one" });
  expect(pasteSummary("echo one\necho two\necho three")).toEqual({
    lines: 3,
    firstLine: "echo one",
  });
  expect(pasteSummary("a\r\nb\rc\nd")).toEqual({ lines: 4, firstLine: "a" });
  expect(pasteSummary("trailing\n")).toEqual({ lines: 2, firstLine: "trailing" });
  const longFirst = pasteSummary(`${"y".repeat(200)}\nsecond`);
  expect(longFirst.firstLine.length).toBe(MAX_PASTE_PREVIEW_CHARS + 1);
  expect(longFirst.firstLine.endsWith("…")).toBe(true);
  expect(longFirst.lines).toBe(2);
});
