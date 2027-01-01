import { expect, test } from "nsh/test";

import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const ANDROID = {
  platform: "android" as const,
  locale: "en-US",
  localeSettings: { languages: ["en-US"] },
};

const saved = (app: Awaited<ReturnType<typeof open>>) =>
  app.texts("id:fixture-saved").join("");

async function openSettings(entry: string, options: Record<string, unknown>) {
  const app = await open(entry, options);
  await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  return app;
}

test("appearance and terminal settings edit in place and save patches", async () => {
  const app = await openSettings("./SettingsEditFixture.tsx", DESKTOP);

  // Appearance: theme family rows, scanlines switch and color scheme segment.
  await app.press("id:settings-theme-row-amber");
  await app.waitUntil(() => saved(app).includes('"theme":"amber"'), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-theme-value").join("")).toBe("Amber CRT");
  await app.press("id:settings-scanlines-switch");
  await app.waitUntil(
    () => app.texts("id:settings-scanlines-value").join("") === "Off",
    { timeout: 5000 },
  );
  expect(saved(app)).toContain('"scanlines":false');
  await app.press("id:settings-color-scheme-dark");
  await app.waitUntil(() => saved(app).includes('"colorScheme":"dark"'), {
    timeout: 5000,
  });
  expect(app.accessibility("id:settings-color-scheme-dark")?.checked).toBe("true");

  // Terminal: font family, size select, cursor segment, copy switch, shell.
  await app.press("id:settings-nav-terminal");
  await app.waitUntil(() => app.shows("id:settings-group-terminal"), {
    timeout: 5000,
  });
  await app.type("id:settings-font-family-input", "Fira Code");
  await app.press("id:settings-font-family-apply");
  await app.waitUntil(() => saved(app).includes('"fontFamily":"Fira Code"'), {
    timeout: 5000,
  });

  await app.press("id:settings-font-size-select");
  await app.press("label:18 px");
  await app.waitUntil(
    () => app.texts("id:settings-font-size-value").join("") === "18 px",
    { timeout: 5000 },
  );
  expect(saved(app)).toContain('"fontSize":18');

  await app.press("id:settings-scrollback-select");
  await app.press("label:10,000 lines");
  await app.waitUntil(
    () => app.texts("id:settings-scrollback-value").join("") === "10,000 lines",
    { timeout: 5000 },
  );
  expect(saved(app)).toContain('"scrollback":10000');

  await app.press("id:settings-cursor-style-bar");
  await app.waitUntil(() => saved(app).includes('"cursorStyle":"bar"'), {
    timeout: 5000,
  });

  await app.press("id:settings-copy-on-select-switch");
  await app.waitUntil(
    () => app.texts("id:settings-copy-on-select-value").join("") === "Off",
    { timeout: 5000 },
  );
  expect(saved(app)).toContain('"copyOnSelect":false');

  // SFTP group: dual-pane switch saves the terminal.dualPane patch.
  expect(app.shows("id:settings-terminal-sftp")).toBe(true);
  expect(app.texts("id:settings-dual-pane").join("\n")).toContain("Off");
  await app.press("id:settings-dual-pane-switch");
  await app.waitUntil(() => saved(app).includes('"dualPane":true'), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => app.texts("id:settings-dual-pane").join("\n").includes("On"),
    { timeout: 5000 },
  );

  await app.press("id:settings-shell-select");
  await app.press("label:/\\/bin\\/zsh/");
  await app.waitUntil(() => saved(app).includes('"shell":"/bin/zsh"'), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-shell-value").join("")).toBe("/bin/zsh");
});

test("AI settings validate before saving and update the live summary", async () => {
  const app = await openSettings("./SettingsEditFixture.tsx", DESKTOP);
  await app.press("id:settings-nav-ai");
  await app.waitUntil(() => app.shows("id:settings-group-ai"), {
    timeout: 5000,
  });
  expect(app.shows("id:settings-ai-guide")).toBe(true);

  await app.press("id:settings-ai-provider-select");
  await app.press("label:Ollama");
  await app.waitUntil(
    () => app.texts("id:settings-ai-provider-value").join("") === "Ollama",
    { timeout: 5000 },
  );
  await app.press("id:settings-ai-save");
  await app.waitUntil(() => app.shows("id:settings-ai-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-ai-error").join("")).toContain(
    "model is required",
  );

  await app.type("id:settings-ai-model-input", "llama3");
  await app.press("id:settings-ai-timeout-select");
  await app.press("label:10000 ms");
  await app.press("id:settings-ai-explain-switch");
  await app.press("id:settings-ai-save");
  await app.waitUntil(() => saved(app).includes('"provider":"ollama"'), {
    timeout: 5000,
  });
  expect(saved(app)).toContain('"model":"llama3"');
  expect(saved(app)).toContain('"timeoutMs":10000');
  expect(saved(app)).toContain('"explain":false');
  await app.waitUntil(() => !app.shows("id:settings-ai-guide"), {
    timeout: 5000,
  });
  expect(app.accessibility("id:settings-ai-provider-value")).not.toBe(null);
});

test("shortcuts record chords, report conflicts and reject reserved keys", async () => {
  const app = await openSettings("./SettingsEditFixture.tsx", DESKTOP);
  await app.press("id:settings-nav-shortcuts");
  await app.waitUntil(() => app.shows("id:settings-shortcuts-global"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-shortcut-escape-value").join("")).toBe("Esc");

  await app.press("id:settings-shortcut-new-tab");
  await app.keyboard.press("ctrl+shift+n");
  await app.waitUntil(() => saved(app).includes('"new-tab":"ctrl+shift+n"'), {
    timeout: 5000,
  });

  // A chord already bound to another action is refused with the conflict.
  await app.press("id:settings-shortcut-split-right");
  await app.keyboard.press("ctrl+shift+n");
  await app.waitUntil(() => app.shows("id:settings-shortcut-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-shortcut-error").join("")).toContain(
    "Conflicts with New terminal tab",
  );

  // Reserved platform chords are refused too.
  await app.press("id:settings-shortcut-palette");
  await app.keyboard.press("ctrl+q");
  await app.waitUntil(
    () =>
      app.texts("id:settings-shortcut-error").join("").includes("Reserved"),
    { timeout: 5000 },
  );

  // Clearing a recorded chord removes the override (empty map removes [keys]).
  await app.press("id:settings-shortcut-new-tab");
  await app.keyboard.press("ctrl+shift+n");
  await app.press("id:settings-shortcut-new-tab");
  await app.keyboard.press("backspace");
  await app.waitUntil(() => saved(app).includes('"shortcuts":{}'), {
    timeout: 5000,
  });
});

test("plugin, sync, security and about groups show honest states and actions", async () => {
  const app = await openSettings("./SettingsEditFixture.tsx", DESKTOP);

  await app.press("id:settings-nav-plugin");
  await app.waitUntil(() => app.shows("id:settings-group-plugin"), {
    timeout: 5000,
  });
  expect(app.shows("id:settings-plugin-guide")).toBe(true);
  expect(app.shows("id:settings-plugin-owner-core")).toBe(true);
  expect(
    app.texts("id:settings-plugin-owner-core-value").join(""),
  ).toContain("commands");

  await app.press("id:settings-nav-sync");
  await app.waitUntil(() => app.shows("id:settings-sync-guide"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-sync-endpoint-value").join("")).toBe(
    "Not configured",
  );
  expect(app.texts("id:settings-sync-e2ee-value").join("")).toBe("Always on");
  expect(app.accessibility("id:settings-sync-hosts-switch")?.disabled).toBe(
    true,
  );
  expect(app.accessibility("id:settings-sync-conflict-newest")?.disabled).toBe(
    true,
  );
  expect(app.texts("id:settings-sync-devices-value").join("")).toBe(
    "1 device",
  );

  await app.press("id:settings-nav-security");
  await app.waitUntil(() => app.shows("id:settings-security-guide"), {
    timeout: 5000,
  });
  expect(
    app.texts("id:settings-security-biometric-value").join(""),
  ).toBe("Off");
  expect(
    app.accessibility("id:settings-security-auto-lock-1m")?.disabled,
  ).toBe(true);
  expect(
    app.accessibility("id:settings-security-auto-lock-1m")?.checked,
  ).toBe("true");
  expect(
    app.texts("id:settings-security-passphrase-value").join(""),
  ).toBe("Not set");

  await app.press("id:settings-nav-about");
  await app.waitUntil(() => app.shows("id:settings-about-brand"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-about-version").join("")).toBe(
    "v1.0.0 (build 1)",
  );
  await app.press("id:settings-about-check-update-button");
  await app.waitUntil(() => app.shows("id:settings-about-update-status"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-about-update-status").join("")).toBe(
    "You are on the latest nightly build",
  );
  await app.press("id:settings-about-repo");
  await app.waitUntil(
    () =>
      app
        .openedUrls()
        .some((url) => url === "https://github.com/scanline/scanline"),
    { timeout: 5000 },
  );
  expect(app.shows("id:settings-about-open-config")).toBe(true);
  expect(app.texts("id:settings-about-open-config-value").join("")).toContain(
    "scanline.toml",
  );

  // The diagnostics group copies a bounded composition report to the clipboard.
  await app.press("id:settings-about-export-composition");
  await app.waitUntil(
    () => (app.clipboard() ?? "").includes("scanline-composition-report"),
    { timeout: 5000 },
  );
  expect(app.texts("id:settings-about-action-status").join("")).toBe(
    "Composition report copied to clipboard",
  );
  const report = JSON.parse(app.clipboard() ?? "") as {
    kind: string;
    profile: {
      layers: { id: string; kind: string; extensions: { id: string; enabled?: boolean }[] }[];
    };
    commands: { id: string; owner: string }[];
    extensions: { id: string; source: string; state: string }[];
  };
  expect(report.kind).toBe("scanline-composition-report");
  expect(report.profile.layers.map((layer) => layer.kind)).toEqual([
    "base",
    "user",
    "workspace",
  ]);
  expect(
    report.profile.layers[0]!.extensions.some(
      (entry) => entry.id === "core" && entry.enabled === true,
    ),
  ).toBe(true);
  expect(report.commands).toContainEqual({ id: "new-tab", owner: "core" });
  expect(
    report.extensions.some(
      (entry) => entry.id === "core" && entry.state === "running",
    ),
  ).toBe(true);
});

test("mobile settings lists every group and edits through pushed details", async () => {
  const app = await openSettings("./SettingsEditMobileFixture.tsx", ANDROID);
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  for (const id of ["plugin", "shortcuts", "sync", "security", "about"]) {
    expect(app.shows(`id:settings-mobile-row-${id}`)).toBe(true);
    expect(app.shows(`id:settings-mobile-row-${id}-summary`)).toBe(true);
  }
  expect(
    app.texts("id:settings-mobile-row-shortcuts-summary").join(""),
  ).toBe("Global and session groups, click a row to rebind");

  await app.press("id:settings-mobile-row-shortcuts");
  await app.waitUntil(() => app.shows("id:settings-shortcuts-global"), {
    timeout: 5000,
  });
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });

  await app.press("id:settings-mobile-row-terminal");
  await app.waitUntil(() => app.shows("id:settings-group-terminal"), {
    timeout: 5000,
  });
  await app.press("id:settings-font-size-select");
  await app.press("label:16 px");
  await app.waitUntil(() => saved(app).includes('"fontSize":16'), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-font-size-value").join("")).toBe("16 px");
  await app.press("id:mobile-appbar-back");
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });

  await app.press("id:settings-mobile-row-appearance");
  await app.waitUntil(() => app.shows("id:settings-group-appearance"), {
    timeout: 5000,
  });
  await app.press("id:settings-theme-row-ice");
  await app.waitUntil(() => saved(app).includes('"theme":"ice"'), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-theme-value").join("")).toBe("Ice CRT");
});
