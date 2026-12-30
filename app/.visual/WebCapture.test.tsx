import { expect, open, test } from "nsh/test";

// Web target capture (hidden like Capture.test.tsx; run explicitly):
//   . "$HOME/.cargo/env" && nsh test --target web .visual/WebCapture.test.tsx --browser <chromium>
// Proves the browser build renders the desktop rail and degrades local PTY
// sessions with a localized message instead of crashing.
test(
  "captures the web target's local-terminal guidance state",
  async () => {
    const app = await open("../App.tsx", {
      width: 1240,
      height: 710,
      colorScheme: "light",
      locale: "en-US",
      localeSettings: { languages: ["en-US"] },
    });
    await app.waitUntil(
      () =>
        app
          .texts()
          .some((text) => text.includes("Local terminals are not available")),
      { timeout: 15000 },
    );
    await app.wait(300);
    await app.screenshot("../docs/screenshots/current-web.png");

    // Destinations still work in the browser without a local PTY.
    await app.press("id:rail-history");
    await app.waitUntil(() => app.shows("id:history-view"), { timeout: 5000 });
    await app.press("id:rail-settings");
    await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
    expect(app.texts("id:settings-title").join("")).toBe("Settings");
    await app.press("id:rail-hosts");
    await app.waitUntil(() => app.shows("id:hosts-view"), { timeout: 5000 });
  },
  120_000,
);
