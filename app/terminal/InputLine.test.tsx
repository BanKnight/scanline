import { expect, test } from "nsh/test";

import {
  INPUT_HISTORY_LIMIT,
  InputLineTracker,
  historyCompletion,
} from "./inputLine";

test("InputLineTracker tracks typing, editing and submissions", () => {
  const tracker = new InputLineTracker();
  expect(tracker.feed("ec")).toEqual({ submitted: "", changed: true });
  expect(tracker.feed("ho hi")).toEqual({ submitted: "", changed: true });
  expect(tracker.current()).toBe("echo hi");
  tracker.feed("\x7f\x7f");
  expect(tracker.current()).toBe("echo ");
  const submit = tracker.feed("\r");
  expect(submit).toEqual({ submitted: "echo", changed: true });
  expect(tracker.current()).toBe("");
  expect(tracker.history()).toEqual(["echo"]);
  // Duplicate consecutive commands are recorded once.
  tracker.feed("echo\r");
  expect(tracker.history()).toEqual(["echo"]);
  tracker.feed("   \r");
  expect(tracker.current()).toBe("");
  expect(tracker.history()).toEqual(["echo"]);
});

test("InputLineTracker handles surrogate backspace, Ctrl shortcuts and escape input", () => {
  const tracker = new InputLineTracker();
  tracker.feed("a😀");
  tracker.feed("\x7f");
  expect(tracker.current()).toBe("a");
  tracker.feed("\x15");
  expect(tracker.current()).toBe("");
  tracker.feed("git status now");
  tracker.feed("\x17");
  expect(tracker.current()).toBe("git status ");
  tracker.feed("\x03");
  expect(tracker.current()).toBe("");
  tracker.feed("echo partial");
  expect(tracker.feed("\x1b[D")).toEqual({ submitted: "", changed: true });
  expect(tracker.current()).toBe("");
  expect(tracker.isKnown()).toBe(false);
  // Typing after an unknown editor/history action cannot be reconstructed.
  tracker.feed("abc");
  expect(tracker.current()).toBe("");
  expect(tracker.feed("\n")).toEqual({ submitted: "", changed: true });
  expect(tracker.isKnown()).toBe(true);
  expect(tracker.isEmptyKnown()).toBe(true);
  tracker.feed("echo ok");
  expect(tracker.feed("\n")).toEqual({ submitted: "echo ok", changed: true });
});

test("InputLineTracker marks tab and other editor keys unknown until submit or Ctrl+C", () => {
  const tracker = new InputLineTracker();
  tracker.feed("ech");
  // Tab completion changes the shell line; nothing is recorded or trusted.
  expect(tracker.feed("\t")).toEqual({ submitted: "", changed: true });
  expect(tracker.isKnown()).toBe(false);
  expect(tracker.isEmptyKnown()).toBe(false);
  tracker.feed("X");
  tracker.feed("\r");
  expect(tracker.history()).toEqual([]);
  expect(tracker.isEmptyKnown()).toBe(true);

  tracker.feed("git status");
  expect(tracker.feed("\x01")).toEqual({ submitted: "", changed: true });
  expect(tracker.isKnown()).toBe(false);
  tracker.feed("\x03");
  expect(tracker.isEmptyKnown()).toBe(true);
  tracker.setLine("pasted");
  expect(tracker.isEmptyKnown()).toBe(false);
  tracker.feed("\r");
  expect(tracker.history()).toEqual(["pasted"]);
});

test("InputLineTracker marks overflowed lines unknown and caps history length", () => {
  const tracker = new InputLineTracker();
  tracker.feed("x".repeat(5000));
  expect(tracker.isKnown()).toBe(false);
  expect(tracker.isEmptyKnown()).toBe(false);
  expect(tracker.current()).toBe("");
  // Backspace can make the visible shell line empty while our tracking stays
  // unknown, so submitting records nothing and never becomes injectable.
  tracker.feed("\x7f".repeat(10));
  expect(tracker.isKnown()).toBe(false);
  expect(tracker.isEmptyKnown()).toBe(false);
  tracker.feed("\r");
  expect(tracker.history()).toEqual([]);
  expect(tracker.isEmptyKnown()).toBe(true);

  tracker.setLine("y".repeat(4097));
  expect(tracker.isEmptyKnown()).toBe(false);
  tracker.clearLine();
  expect(tracker.appendText("z".repeat(4096))).toBe(true);
  expect(tracker.appendText("!")).toBe(false);
  expect(tracker.isKnown()).toBe(false);
  tracker.clearLine();

  for (let i = 0; i < INPUT_HISTORY_LIMIT + 5; i += 1) {
    tracker.feed(`cmd${i}\r`);
  }
  expect(tracker.history().length).toBe(INPUT_HISTORY_LIMIT);
  expect(tracker.history()[0]).toBe("cmd5");
});

test("historyCompletion returns the newest strictly longer prefix match", () => {
  expect(historyCompletion(["git status", "git status -s"], "git st")).toBe(
    "atus -s",
  );
  expect(historyCompletion(["echo hi"], "echo hi")).toBe(null);
  expect(historyCompletion(["echo hi"], "ls")).toBe(null);
  expect(historyCompletion(["echo hi"], "")).toBe(null);
});
