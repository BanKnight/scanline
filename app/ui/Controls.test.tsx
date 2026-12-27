import { expect, open, test } from "nsh/test";

test("ui controls render labels and report presses", async () => {
  const app = await open("./ControlsFixture.tsx");
  expect(app.texts()).toContain("Run");
  await app.press("id:run-button");
  expect(app.texts("id:pressed")).toEqual(["button"]);
  await app.press("label:New session");
  expect(app.texts("id:pressed")).toEqual(["icon"]);
});
