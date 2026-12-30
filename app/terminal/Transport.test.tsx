import { expect, test } from "nsh/test";
import { t } from "nsh/i18n";

import { terminalTransportFor, WebTerminalTransport } from "./transport";

test("web transport degrades local terminals with a localized error", async () => {
  const web = new WebTerminalTransport();
  const message = t("terminal.webUnavailable");
  expect(message.length).toBeGreaterThan(0);
  expect(() => web.spawn("bash", [], {}, 80, 24)).toThrow(message);
  expect(() => web.write(new Uint8Array([97]))).toThrow(message);
  expect((await web.nextOutput()).length).toBe(0);
  expect(await web.waitExit()).toBe(null);
  expect(web.shellInForeground(true)).toBe(false);
  web.resize(80, 24);
  web.invalidateForegroundCache();
  web.close();
});

test("the web target selects the web transport", () => {
  // The native branch constructs the Pty class in the app's engine, so it is
  // covered by the native session tests; here we check the web mapping
  // without touching the native module in the host test engine.
  expect(terminalTransportFor("web") instanceof WebTerminalTransport).toBe(true);
});
