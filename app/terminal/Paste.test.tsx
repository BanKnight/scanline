import { expect, test } from "nsh/test";

import { encodePaste, PasteModeTracker } from "./paste";

const ch = (code: number) => String.fromCharCode(code);
const ESC = ch(0x1b);
const BEL = ch(0x07);
const CAN = ch(0x18);
const SUB = ch(0x1a);
const LF = ch(0x0a);
const CR = ch(0x0d);
const TAB = ch(0x09);
const START = `${ESC}[200~`;
const END = `${ESC}[201~`;

test("encodePaste turns every line break into Enter", () => {
  expect(encodePaste(`one${LF}two${CR}${LF}three${CR}four`, false)).toBe(
    `one${CR}two${CR}three${CR}four`,
  );
  expect(encodePaste("plain", false)).toBe("plain");
});

test("encodePaste wraps bracketed pastes and strips pasted markers", () => {
  expect(encodePaste(`echo hi${LF}`, true)).toBe(`${START}echo hi${CR}${END}`);
  expect(encodePaste(`a${START}b${END}c`, false)).toBe("abc");
  expect(encodePaste(`a${START}b${END}c`, true)).toBe(`${START}abc${END}`);
  // Markers that only form while assembling the body are dropped too.
  expect(encodePaste(`keep${END}`, true)).toBe(`${START}keep${END}`);
  expect(encodePaste(`keep${START}`, true)).toBe(`${START}keep${END}`);
});

test("encodePaste keeps Unicode text intact", () => {
  expect(encodePaste(`终端 ✓${LF}下一行`, true)).toBe(
    `${START}终端 ✓${CR}下一行${END}`,
  );
});

test("PasteModeTracker follows DECSET 2004 across chunk boundaries", () => {
  const tracker = new PasteModeTracker();
  expect(tracker.active).toBe(false);

  tracker.feed(`${ESC}[?20`);
  expect(tracker.active).toBe(false);
  tracker.feed("04h");
  expect(tracker.active).toBe(true);

  tracker.feed(`${ESC}[?2004l`);
  expect(tracker.active).toBe(false);

  tracker.feed(`text ${ESC}[?2004h more ${ESC}[?2004l`);
  expect(tracker.active).toBe(false);
});

test("PasteModeTracker resets on RIS and ignores unrelated sequences", () => {
  const tracker = new PasteModeTracker();
  tracker.feed(`${ESC}[?2004h`);
  expect(tracker.active).toBe(true);
  tracker.feed(`${ESC}[?25l${ESC}[?1h`);
  expect(tracker.active).toBe(true);
  tracker.feed(`${ESC}c`);
  expect(tracker.active).toBe(false);

  tracker.feed(`${ESC}[?20040h`);
  expect(tracker.active).toBe(false);
});

test("PasteModeTracker follows multi-parameter DECSET 2004 sequences", () => {
  const tracker = new PasteModeTracker();
  tracker.feed(`${ESC}[?2004;1h`);
  expect(tracker.active).toBe(true);
  tracker.feed(`${ESC}[?25;2004l`);
  expect(tracker.active).toBe(false);
  tracker.feed(`${ESC}[?1;2004;1004h`);
  expect(tracker.active).toBe(true);
  tracker.feed(`${ESC}[?2004;25l`);
  expect(tracker.active).toBe(false);
});

test("PasteModeTracker matches vte on strings, leading zeros and intermediates", () => {
  // vte ends an OSC/DCS string on any ESC and starts a new escape sequence
  // there, so a CSI immediately after it is live.
  let tracker = new PasteModeTracker();
  tracker.feed(`${ESC}]0;title ${ESC}[?2004h${BEL}`);
  expect(tracker.active).toBe(true);

  tracker = new PasteModeTracker();
  tracker.feed(`${ESC}Pdata ${ESC}[?2004h${ESC}\\`);
  expect(tracker.active).toBe(true);

  // ST (`ESC \`) ends the string without touching modes.
  tracker.feed(`${ESC}]2;title${ESC}\\`);
  expect(tracker.active).toBe(true);

  // ESC c inside an OSC ends the string and is then RIS.
  tracker = new PasteModeTracker();
  tracker.feed(`${ESC}[?2004h${ESC}]0;x${ESC}c`);
  expect(tracker.active).toBe(false);

  // CSI parameters are numeric: leading zeros are allowed, extra
  // intermediates/private markers are not.
  tracker = new PasteModeTracker();
  tracker.feed(`${ESC}[?02004h`);
  expect(tracker.active).toBe(true);
  tracker.feed(`${ESC}[?02004l`);
  expect(tracker.active).toBe(false);
  tracker.feed(`${ESC}[?2004 h`);
  expect(tracker.active).toBe(false);
  tracker.feed(`${ESC}[?>2004h`);
  expect(tracker.active).toBe(false);
});

test("PasteModeTracker lets CAN and SUB cancel sequences from any state", () => {
  const tracker = new PasteModeTracker();
  tracker.feed(`${ESC}[?2004${CAN}h`);
  expect(tracker.active).toBe(false);
  tracker.feed(`${ESC}[?02004${SUB}h`);
  expect(tracker.active).toBe(false);

  // CAN inside an OSC returns to ground; the following CSI is live.
  tracker.feed(`${ESC}]0;title${CAN}${ESC}[?2004h`);
  expect(tracker.active).toBe(true);
});

test("encodePaste drops control characters except tab, CR and LF", () => {
  const text = `a${ch(0x03)}b${ESC}[31mc${ch(0x7f)}d${ch(0x85)}e${TAB}f`;
  expect(encodePaste(text, false)).toBe(`ab[31mcde${TAB}f`);
  expect(encodePaste(`a${ESC}[31mb${LF}c`, true)).toBe(
    `${START}a[31mb${CR}c${END}`,
  );
});
