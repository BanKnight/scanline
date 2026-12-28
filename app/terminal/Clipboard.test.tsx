import { expect, open, test } from "nsh/test";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const NL = String.fromCharCode(10);

test("bracketed paste waits for Enter and selection copy reaches the clipboard", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    clipboard: `echo FROM_CLIPBOARD${NL}echo SECOND_LINE${NL}`,
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("label:Terminal");

  // Right-click on a multi-line clipboard asks for confirmation first (paste
  // protection). Confirming pastes into the prompt; bash has bracketed paste
  // on, so both newlines are text until Enter runs them.
  await app.rightClick("id:terminal");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  expect(app.texts("id:paste-confirm-lines-terminal").join("")).toContain("3 lines");
  expect(app.texts("id:paste-confirm-first-terminal").join("")).toBe(
    "echo FROM_CLIPBOARD",
  );
  await app.press("id:paste-confirm-ok-terminal");
  await app.waitUntil(
    () => app.texts().some((text) => text.endsWith("echo SECOND_LINE")),
    { timeout: 5000 },
  );
  await app.wait(300);
  expect(
    app.texts().some((text) => text.includes("SECOND_LINE") && !text.includes("echo")),
  ).toBe(false);
  await app.keyboard.press("enter");
  await app.waitUntil(
    () =>
      app.texts().some((text) => text.includes("FROM_CLIPBOARD") && !text.includes("echo")) &&
      app.texts().some((text) => text.includes("SECOND_LINE") && !text.includes("echo")),
    { timeout: 5000 },
  );

  // A pasted newline must not run the command before Enter.
  await app.paste("label:Terminal", { text: `echo BRACKETED_$((10+1))${NL}` });
  await app.wait(400);
  expect(
    app.texts().some((text) => text.includes("BRACKETED_11") && !text.includes("echo")),
  ).toBe(false);
  await app.keyboard.press("enter");
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("BRACKETED_11") && !text.includes("echo")),
    { timeout: 5000 },
  );

  // Drag-selecting releases text into the clipboard (select-to-copy).
  const beforeCopy = app.clipboard();
  await app.drag("text:BRACKETED_11", { x: 80, y: 0 });
  await app.waitUntil(() => app.clipboard() !== beforeCopy, { timeout: 5000 });
  const copied = app.clipboard() ?? "";
  expect(copied.length).toBeGreaterThan(0);
  expect("BRACKETED_11".includes(copied)).toBe(true);
});

test("right-click paste stops wrapping once the program disables bracketed mode", async () => {
  const app = await open("./../App.tsx", {
    ...DESKTOP,
    clipboard: `echo UNBRACKETED${NL}`,
  });
  await app.waitUntil(() => app.texts().includes("Running"), { timeout: 10000 });
  await app.press("label:Terminal");
  await app.type(
    "label:Terminal",
    `bind 'set enable-bracketed-paste off'${NL}`,
  );
  // Wait for bash's readline to leave bracketed paste (DECRST 2004).
  await app.wait(500);

  // With bracketed paste off, the pasted newline is Enter: it runs without
  // another Enter keypress. The trailing newline still triggers the multi-line
  // confirmation first.
  await app.rightClick("id:terminal");
  await app.waitUntil(() => app.shows("id:paste-confirm-terminal"), {
    timeout: 5000,
  });
  await app.press("id:paste-confirm-ok-terminal");
  await app.waitUntil(
    () => app.texts().some((text) => text.includes("UNBRACKETED") && !text.includes("echo")),
    { timeout: 5000 },
  );
});
