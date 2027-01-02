import { expect, test } from "nsh/test";

import { open } from "./testSupport";

const DESKTOP = { width: 1240, height: 710, platform: "linux" as const };
const ANDROID_ZH = {
  width: 390,
  height: 844,
  platform: "android" as const,
  locale: "zh-CN",
  localeSettings: { languages: ["zh-CN"] },
};
const BG = "#101820";
const ANSI = [
  "#000000",
  "#AA0000",
  "#00AA00",
  "#AA5500",
  "#0000AA",
  "#AA00AA",
  "#00AAAA",
  "#AAAAAA",
  "#555555",
  "#FF5555",
  "#55FF55",
  "#FFFF55",
  "#5555FF",
  "#FF55FF",
  "#55FFFF",
  "#FFFFFF",
];

const saved = (app: Awaited<ReturnType<typeof open>>) =>
  app.texts("id:fixture-saved").join("");
const store = (app: Awaited<ReturnType<typeof open>>) =>
  app.texts("id:fixture-theme-store").join("");

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function openSettings(
  entry = "./ThemeEditorFixture.tsx",
  options: Record<string, unknown> = DESKTOP,
) {
  const app = await open(entry, options);
  await app.waitUntil(() => app.shows("id:rail-settings"), { timeout: 15000 });
  await app.press("id:rail-settings");
  await app.waitUntil(() => app.shows("id:settings-view"), { timeout: 5000 });
  return app;
}

test("theme editor creates, validates, edits and deletes a custom theme", async () => {
  const app = await openSettings();

  await app.press("id:settings-theme-create");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  expect(app.texts("id:theme-editor-title").join("")).toBe("New theme");
  expect(app.shows("id:theme-editor-preview")).toBe(true);
  expect(app.shows("id:theme-editor-swatch-15")).toBe(true);
  expect(app.shows("id:theme-editor-delete")).toBe(false);

  await app.clear("id:theme-editor-name");
  await app.type("id:theme-editor-name", "Ocean Night");
  await app.clear("id:theme-editor-color-0");
  await app.type("id:theme-editor-color-0", "#101820");
  await app.clear("id:theme-editor-color-1");
  await app.type("id:theme-editor-color-1", "#123456");

  await app.press("id:theme-editor-accent");
  await app.press("label:Amber");
  await app.waitUntil(
    () => app.texts("id:theme-editor-accent").join("") === "Amber",
    { timeout: 5000 },
  );
  await app.press("id:theme-editor-cursor");
  await app.press("label:ANSI 4");
  await app.waitUntil(
    () => app.texts("id:theme-editor-cursor").join("") === "ANSI 4",
    { timeout: 5000 },
  );

  await app.press("id:theme-editor-save");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  await app.waitUntil(
    () => app.shows("id:settings-theme-row-custom-ocean-night"),
    { timeout: 5000 },
  );
  await app.waitUntil(
    () => saved(app).includes('"theme":"custom-ocean-night"'),
    { timeout: 5000 },
  );
  const created = store(app);
  expect(created).toContain('"label":"Ocean Night"');
  expect(created).toContain('"background":"#101820"');
  expect(created).toContain('"#123456"');
  expect(created).toContain('"accent":"warning"');
  expect(created).toContain('"cursorSlot":4');
  expect(app.shows("id:settings-theme-edit-custom-ocean-night")).toBe(true);
  expect(app.texts("id:settings-theme-value").join("")).toBe("Ocean Night");

  // Validation: empty name, then invalid color; Escape dismisses.
  await app.press("id:settings-theme-create");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  await app.clear("id:theme-editor-name");
  await app.press("id:theme-editor-save");
  await app.waitUntil(() => app.shows("id:theme-editor-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:theme-editor-error").join("")).toBe(
    "Enter a theme name.",
  );
  await app.type("id:theme-editor-name", "Bad Color");
  await app.clear("id:theme-editor-color-1");
  await app.type("id:theme-editor-color-1", "nope");
  await app.press("id:theme-editor-save");
  await app.waitUntil(
    () =>
      app
        .texts("id:theme-editor-error")
        .join("")
        .includes("Enter a valid #RRGGBB color"),
    { timeout: 5000 },
  );
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });

  // Edit the existing theme: prefilled values, rename and save.
  await app.press("id:settings-theme-edit-custom-ocean-night");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  expect(app.texts("id:theme-editor-title").join("")).toBe("Edit theme");
  expect(app.value("id:theme-editor-name")).toBe("Ocean Night");
  expect(app.value("id:theme-editor-color-0")).toBe("#101820");
  expect(app.texts("id:theme-editor-accent").join("")).toBe("Amber");
  expect(app.texts("id:theme-editor-cursor").join("")).toBe("ANSI 4");
  await app.clear("id:theme-editor-name");
  await app.type("id:theme-editor-name", "Ocean Dawn");
  await app.press("id:theme-editor-save");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  await app.waitUntil(
    () =>
      app
        .texts("id:settings-theme-row-custom-ocean-night")
        .join("")
        .includes("Ocean Dawn"),
    { timeout: 5000 },
  );
  expect(store(app)).toContain('"label":"Ocean Dawn"');
  expect(store(app)).not.toContain('"label":"Ocean Night"');

  // Delete: inline confirmation can be cancelled, then confirmed; deleting
  // the active theme falls back to phosphor.
  await app.press("id:settings-theme-edit-custom-ocean-night");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  await app.press("id:theme-editor-delete");
  await app.waitUntil(() => app.shows("id:theme-editor-delete-confirm"), {
    timeout: 5000,
  });
  // Escape cancels the confirmation without closing the editor.
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:theme-editor-delete-confirm"), {
    timeout: 5000,
  });
  expect(app.shows("id:theme-editor")).toBe(true);
  await app.press("id:theme-editor-delete");
  await app.waitUntil(() => app.shows("id:theme-editor-delete-confirm"), {
    timeout: 5000,
  });
  await app.press("id:theme-editor-delete-cancel");
  await app.waitUntil(() => !app.shows("id:theme-editor-delete-confirm"), {
    timeout: 5000,
  });
  expect(app.shows("id:theme-editor-delete")).toBe(true);
  await app.press("id:theme-editor-delete");
  await app.waitUntil(() => app.shows("id:theme-editor-delete-confirm"), {
    timeout: 5000,
  });
  await app.press("id:theme-editor-delete-confirm-button");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  await app.waitUntil(
    () => !app.shows("id:settings-theme-row-custom-ocean-night"),
    { timeout: 5000 },
  );
  await app.waitUntil(() => saved(app).includes('"theme":"phosphor"'), {
    timeout: 5000,
  });
  expect(store(app)).not.toContain("custom-ocean-night");
});

test("theme import accepts JSON, itermcolors and Xresources and reports errors", async () => {
  const app = await openSettings();

  app.onPick(() => [
    {
      name: "ocean.json",
      data: utf8(JSON.stringify({ name: "Ocean Night", background: BG, ansi: ANSI })),
    },
  ]);
  await app.press("id:settings-theme-import");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  // Import previews first; nothing is stored or applied until Save.
  expect(app.texts("id:theme-editor-title").join("")).toBe("Import theme");
  expect(app.value("id:theme-editor-name")).toBe("Ocean Night");
  expect(app.value("id:theme-editor-color-0")).toBe(BG);
  expect(store(app)).toBe("");
  expect(saved(app)).toBe("");
  expect(app.picks().length).toBe(1);
  expect(app.picks()[0]!.kind).toBe("files");
  expect(app.picks()[0]!.multiple).toBe(false);
  expect(app.picks()[0]!.maxSize).toBe(64 * 1024);
  expect(app.picks()[0]!.filters[0]!.extensions).toEqual([
    "itermcolors",
    "xresources",
    "xrdb",
    "json",
    "txt",
    "theme",
  ]);
  await app.press("id:theme-editor-save");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  await app.waitUntil(
    () => app.shows("id:settings-theme-row-custom-ocean-night"),
    { timeout: 5000 },
  );
  await app.waitUntil(
    () => saved(app).includes('"theme":"custom-ocean-night"'),
    { timeout: 5000 },
  );
  expect(store(app)).toContain('"label":"Ocean Night"');

  const dict = (key: string, r: number, g: number, b: number) =>
    `<key>${key}</key><dict><key>Red Component</key><real>${r}</real><key>Green Component</key><real>${g}</real><key>Blue Component</key><real>${b}</real></dict>`;
  let plist = '<?xml version="1.0"?><plist version="1.0"><dict>';
  plist += dict("Background Color", 0.0625, 0.125, 0.25);
  for (let index = 0; index < 16; index += 1) {
    plist += dict(`Ansi ${index} Color`, index / 16, 0.5, 1);
  }
  plist += "</dict></plist>";
  app.onPick(() => [{ name: "Forest.itermcolors", data: utf8(plist) }]);
  await app.press("id:settings-theme-import");
  await app.waitUntil(() => app.shows("id:theme-editor-title"), { timeout: 5000 });
  expect(app.texts("id:theme-editor-title").join("")).toBe("Import theme");
  await app.press("id:theme-editor-save");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  await app.waitUntil(
    () => app.shows("id:settings-theme-row-custom-forest"),
    { timeout: 5000 },
  );
  await app.waitUntil(() => store(app).includes('"label":"Forest"'), {
    timeout: 5000,
  });

  const xLines = ["! palette", "*.background: rgb:10/18/20"];
  for (let index = 0; index < 16; index += 1) {
    xLines.push(`*color${index}: ${index === 0 ? "#000000" : ANSI[index]}`);
  }
  app.onPick(() => [
    { name: ".Xresources", data: utf8(xLines.join("\n")) },
  ]);
  await app.press("id:settings-theme-import");
  await app.waitUntil(() => app.shows("id:theme-editor-title"), { timeout: 5000 });
  expect(app.texts("id:theme-editor-title").join("")).toBe("Import theme");
  await app.press("id:theme-editor-save");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  await app.waitUntil(
    () => app.shows("id:settings-theme-row-custom-xresources"),
    { timeout: 5000 },
  );
  await app.waitUntil(() => store(app).includes('"label":"Xresources"'), {
    timeout: 5000,
  });
  await app.waitUntil(
    () => saved(app).includes('"theme":"custom-xresources"'),
    { timeout: 5000 },
  );
  expect(store(app)).toContain('"background":"#101820"');

  app.onPick(() => [{ name: "notes.txt", data: utf8("not a palette") }]);
  await app.press("id:settings-theme-import");
  await app.waitUntil(() => app.shows("id:settings-theme-import-error"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-theme-import-error").join("")).toBe(
    "Unsupported palette file. Use .itermcolors, Xresources or JSON.",
  );

  app.onPick(() => [{ name: "empty.json", data: utf8("   ") }]);
  await app.press("id:settings-theme-import");
  await app.waitUntil(
    () =>
      app.texts("id:settings-theme-import-error").join("") ===
      "The selected file is empty.",
    { timeout: 5000 },
  );

  app.onPick(() => null);
  await app.press("id:settings-theme-import");
  await app.waitUntil(() => !app.shows("id:settings-theme-import-error"), {
    timeout: 5000,
  });
});

test("compact Chinese theme editor fits the screen and saves localized options", async () => {
  const app = await openSettings("./ThemeEditorFixture.tsx", ANDROID_ZH);
  await app.waitUntil(() => app.shows("id:settings-mobile-list"), {
    timeout: 5000,
  });
  await app.press("id:settings-mobile-row-appearance");
  await app.waitUntil(() => app.shows("id:settings-group-appearance"), {
    timeout: 5000,
  });
  expect(app.texts("id:settings-theme-import").join("")).toContain(
    ".itermcolors",
  );
  expect(app.layout("id:settings-theme-create")!.height).toBeGreaterThanOrEqual(
    44,
  );
  expect(app.layout("id:settings-theme-import")!.height).toBeGreaterThanOrEqual(
    44,
  );
  await app.press("id:settings-theme-create");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  expect(app.texts("id:theme-editor-title").join("")).toBe("新建主题");
  const card = app.layout("id:theme-editor")!;
  expect(card.width).toBeLessThanOrEqual(390);
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(390);
  expect(app.shows("id:theme-editor-preview")).toBe(true);
  expect(app.shows("id:theme-editor-cursor-preview")).toBe(true);
  expect(app.shows("id:theme-editor-preview-256")).toBe(true);
  expect(app.shows("id:theme-editor-preview-truecolor")).toBe(true);
  expect(app.shows("id:theme-editor-color-15")).toBe(true);
  expect(
    app.layout("id:theme-editor-name-row")!.height,
  ).toBeGreaterThanOrEqual(44);
  expect(
    app.layout("id:theme-editor-color-0-row")!.height,
  ).toBeGreaterThanOrEqual(44);
  expect(
    app.layout("id:theme-editor-color-15-row")!.height,
  ).toBeGreaterThanOrEqual(44);
  expect(app.layout("id:theme-editor-accent")!.height).toBeGreaterThanOrEqual(
    44,
  );
  expect(app.layout("id:theme-editor-save")!.height).toBeGreaterThanOrEqual(44);

  // System back closes the editor and keeps the appearance page underneath.
  await app.back();
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  expect(app.shows("id:settings-group-appearance")).toBe(true);

  await app.press("id:settings-theme-create");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  await app.clear("id:theme-editor-name");
  await app.type("id:theme-editor-name", "深海夜色");
  await app.press("id:theme-editor-accent");
  await app.press("label:琥珀色");
  await app.press("id:theme-editor-cursor");
  await app.press("label:ANSI 5");
  await app.press("id:theme-editor-save");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  await app.waitUntil(
    () => app.shows("id:settings-theme-row-custom-theme"),
    { timeout: 5000 },
  );
  await app.waitUntil(() => saved(app).includes('"theme":"custom-theme"'), {
    timeout: 5000,
  });
  const persisted = store(app);
  expect(persisted).toContain('"label":"深海夜色"');
  expect(persisted).toContain('"accent":"warning"');
  expect(persisted).toContain('"cursorSlot":5');

  // System back cancels the delete confirmation first, then closes the editor.
  await app.press("id:settings-theme-edit-custom-theme");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  await app.press("id:theme-editor-delete");
  await app.waitUntil(() => app.shows("id:theme-editor-delete-confirm"), {
    timeout: 5000,
  });
  await app.back();
  await app.waitUntil(() => !app.shows("id:theme-editor-delete-confirm"), {
    timeout: 5000,
  });
  expect(app.shows("id:theme-editor")).toBe(true);
  await app.back();
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  expect(app.shows("id:settings-group-appearance")).toBe(true);
});

test("theme storage failures surface a warning on the appearance page", async () => {
  const app = await openSettings("./ThemeStoreErrorFixture.tsx");
  await app.waitUntil(() => app.shows("id:settings-theme-storage-warning"), {
    timeout: 5000,
  });
  expect(
    app.texts("id:settings-theme-storage-warning").join(""),
  ).toContain("could not be saved locally");
});

test("failing to apply a saved theme shows a warning on the appearance page", async () => {
  const app = await openSettings("./ThemeApplyErrorFixture.tsx");
  await app.press("id:settings-theme-create");
  await app.waitUntil(() => app.shows("id:theme-editor"), { timeout: 5000 });
  await app.clear("id:theme-editor-name");
  await app.type("id:theme-editor-name", "Unsaved Apply");
  await app.press("id:theme-editor-save");
  await app.waitUntil(() => !app.shows("id:theme-editor"), { timeout: 5000 });
  await app.waitUntil(() => app.shows("id:settings-theme-apply-warning"), {
    timeout: 5000,
  });
  expect(
    app.texts("id:settings-theme-apply-warning").join(""),
  ).toContain("could not be applied");
  // The custom theme itself was still stored.
  expect(store(app)).toContain('"label":"Unsaved Apply"');
});

test("plugin page hides the internal custom-theme owner", async () => {
  const app = await openSettings();
  await app.press("id:settings-nav-plugin");
  await app.waitUntil(() => app.shows("id:settings-group-plugin"), {
    timeout: 5000,
  });
  expect(app.shows("id:settings-plugin-owner-core")).toBe(true);
  expect(app.shows("id:settings-plugin-owner-scanline.themes")).toBe(false);
});
