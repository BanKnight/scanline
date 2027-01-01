// Shared character-safety predicate for raw terminal writes (feature 29).
// The same set gates the kernel namespace and drives the visible preview
// escaping so the confirmed payload and the audit entry stay aligned.
// Allows ASCII space, tab, LF and CR; rejects other C0/C1/DEL controls,
// non-ASCII space separators (lookalike blanks), Unicode format/invisible
// code points that can spoof or hide the written bytes: soft hyphen, Arabic
// number signs/isolate, Syriac abbreviation mark, NKo combining marks,
// Arabic sign, Mongolian vowel separator/free variation selectors, Hangul
// and Khmer fillers, bidi controls/isolators/separators, zero-width marks,
// interlinear annotation controls, variation selectors, BOM, shorthand and
// musical format controls, Egyptian hieroglyph format controls, tag
// characters and variation selectors supplement.
export const WRITE_UNSAFE_CHAR =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00a0\u00ad\u034f\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u115f-\u1160\u1680\u17b4-\u17b5\u180b-\u180f\u2000-\u200a\u200b-\u200f\u2028-\u202e\u202f\u205f\u2060-\u206f\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\u{110bd}\u{110cd}\u{13430}-\u{1343f}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/u;

/** Whether `text` contains a control or invisible code point unsafe to write. */
export function hasWriteUnsafe(text: string): boolean {
  return WRITE_UNSAFE_CHAR.test(text);
}
