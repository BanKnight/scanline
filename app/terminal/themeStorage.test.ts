import { expect, test } from "nsh/test";

import {
  customThemeIdFor,
  isValidCustomThemeId,
  MAX_CUSTOM_THEMES,
  normalizeCustomPalette,
  parseCustomThemes,
  serializeCustomThemes,
  type CustomThemeRecord,
  type ThemePersistence,
} from "./themeStorage";
import { CUSTOM_THEME_OWNER, TerminalWorkspace } from "./workspace";

const BG = "#101820";
const ANSI = [
  BG,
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

function record(overrides: Partial<CustomThemeRecord> = {}): CustomThemeRecord {
  return {
    id: "custom-ocean",
    label: "Ocean",
    accent: "brand",
    cursorSlot: 2,
    background: BG,
    ansi: [...ANSI],
    ...overrides,
  };
}

function memoryPersistence(initial: string | null = null): {
  persistence: ThemePersistence;
  read: () => string | null;
  writes: () => string[];
} {
  let stored = initial;
  const writes: string[] = [];
  return {
    persistence: {
      read: () => stored,
      write: (content) => {
        stored = content;
        writes.push(content);
      },
    },
    read: () => stored,
    writes: () => writes,
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > 2000) throw new Error("waitFor timed out");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

function workspaceWith(persistence: ThemePersistence | null) {
  return new TerminalWorkspace({
    trustPersistence: null,
    historyPersistence: null,
    themePersistence: persistence,
  });
}

test("validates and normalizes custom palettes", () => {
  expect(normalizeCustomPalette(BG.toLowerCase(), ANSI)).toEqual({
    background: BG,
    ansi: ANSI,
  });
  expect(normalizeCustomPalette(BG, ANSI.slice(0, 15))).toBe(null);
  expect(normalizeCustomPalette(BG, ["#000000", ...ANSI.slice(1)])).toBe(null);
  expect(normalizeCustomPalette("#FFF", ANSI)).toBe(null);
  expect(normalizeCustomPalette(BG, ["#abc", ...ANSI.slice(1)])).toBe(null);
  expect(normalizeCustomPalette(42, ANSI)).toBe(null);
});

test("derives safe unique custom theme ids", () => {
  expect(customThemeIdFor("Ocean Night", new Set())).toBe("custom-ocean-night");
  expect(customThemeIdFor("我的主题", new Set())).toBe("custom-theme");
  expect(customThemeIdFor("Ocean!", new Set(["custom-ocean"]))).toBe(
    "custom-ocean-2",
  );
  const long = customThemeIdFor("A".repeat(80), new Set());
  expect(long.length).toBeLessThanOrEqual(32);
  expect(isValidCustomThemeId(long)).toBe(true);
  expect(isValidCustomThemeId(customThemeIdFor("", new Set()))).toBe(true);
});

test("validates custom theme ids strictly", () => {
  expect(isValidCustomThemeId("custom-ocean")).toBe(true);
  expect(isValidCustomThemeId("custom-a-b-2")).toBe(true);
  expect(isValidCustomThemeId("ocean")).toBe(false);
  expect(isValidCustomThemeId("phosphor")).toBe(false);
  expect(isValidCustomThemeId("custom-")).toBe(false);
  expect(isValidCustomThemeId("custom-Ocean")).toBe(false);
  expect(isValidCustomThemeId("custom-" + "a".repeat(26))).toBe(false);
  expect(isValidCustomThemeId(7)).toBe(false);
});

test("parses stored themes strictly and bounds the list", () => {
  const valid = record();
  const serialized = serializeCustomThemes([valid]);
  expect(parseCustomThemes(serialized)).toEqual([valid]);

  // Accepts a legacy bare array and drops invalid / duplicate records.
  const parsed = parseCustomThemes(
    JSON.stringify([
      valid,
      { ...valid },
      { ...valid, id: "custom-bad-color", background: "red" },
      { ...valid, id: "custom-foreign", label: "  " },
      { ...valid, id: "core-theme" },
      { ...valid, id: "custom-defaults", accent: "weird", cursorSlot: 99 },
    ]),
  );
  expect(parsed.length).toBe(2);
  expect(parsed[1]!.id).toBe("custom-defaults");
  expect(parsed[1]!.accent).toBe("brand");
  expect(parsed[1]!.cursorSlot).toBe(2);

  const many = Array.from({ length: MAX_CUSTOM_THEMES + 3 }, (_, index) =>
    record({ id: `custom-${index}`, label: `Theme ${index}` }),
  );
  expect(parseCustomThemes(serializeCustomThemes(many)).length).toBe(
    MAX_CUSTOM_THEMES,
  );
  expect(parseCustomThemes("{")).toEqual([]);
  expect(parseCustomThemes(null)).toEqual([]);
});

test("workspace loads persisted themes and survives save, edit and remove", async () => {
  const stored = memoryPersistence(
    serializeCustomThemes([record({ label: "Loaded" })]),
  );
  const workspace = workspaceWith(stored.persistence);
  try {
    const loaded = workspace.customThemeList();
    expect(loaded.length).toBe(1);
    expect(loaded[0]!.id).toBe("custom-ocean");
    const info = workspace.themeInfo("custom-ocean");
    expect(info?.owner).toBe(CUSTOM_THEME_OWNER);
    expect(info?.label).toBe("Loaded");
    expect(info?.palette?.background).toBe(BG);

    const created = workspace.saveCustomTheme({
      label: "Sunset",
      accent: "warning",
      cursorSlot: 4,
      background: "#201008",
      ansi: ANSI.map((_, index) => (index === 0 ? "#201008" : ANSI[index]!)),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.id).toBe("custom-sunset");
    expect(workspace.customThemeList().length).toBe(2);
    expect(workspace.themeInfo(created.id)?.cursorSlot).toBe(4);
    await waitFor(() => (stored.read() ?? "").includes("custom-sunset"));
    expect(parseCustomThemes(stored.read()).length).toBe(2);

    const edited = workspace.saveCustomTheme({
      id: created.id,
      label: "Sunset Warm",
      accent: "primary",
      cursorSlot: 6,
      background: "#301008",
      ansi: ANSI.map((_, index) => (index === 0 ? "#301008" : ANSI[index]!)),
    });
    expect(edited).toEqual({ ok: true, id: "custom-sunset" });
    expect(workspace.customThemeList().length).toBe(2);
    expect(workspace.themeInfo("custom-sunset")?.label).toBe("Sunset Warm");
    expect(workspace.themeInfo("custom-sunset")?.palette?.background).toBe(
      "#301008",
    );
    await waitFor(() => (stored.read() ?? "").includes("Sunset Warm"));

    expect(workspace.removeCustomTheme("custom-sunset")).toBe(true);
    expect(workspace.removeCustomTheme("custom-sunset")).toBe(false);
    expect(workspace.themeInfo("custom-sunset")).toBe(undefined);
    expect(workspace.customThemeList().length).toBe(1);
    await waitFor(() => !(stored.read() ?? "").includes("custom-sunset"));

    // A fresh workspace reads the same persisted list back.
    const reloaded = workspaceWith(stored.persistence);
    try {
      expect(reloaded.customThemeList().map((entry) => entry.id)).toEqual([
        "custom-ocean",
      ]);
    } finally {
      reloaded.dispose();
    }
  } finally {
    workspace.dispose();
  }
});

test("workspace reports validation errors and enforces the custom theme limit", () => {
  const stored = memoryPersistence();
  const workspace = workspaceWith(stored.persistence);
  try {
    expect(
      workspace.saveCustomTheme({
        label: "   ",
        accent: "brand",
        cursorSlot: 2,
        background: BG,
        ansi: ANSI,
      }),
    ).toEqual({ ok: false, error: "label" });
    expect(
      workspace.saveCustomTheme({
        label: "Bad",
        accent: "brand",
        cursorSlot: 2,
        background: BG,
        ansi: ["#000000", ...ANSI.slice(1)],
      }),
    ).toEqual({ ok: false, error: "palette" });
    expect(
      workspace.saveCustomTheme({
        label: "Bad",
        accent: "brand",
        cursorSlot: 20,
        background: BG,
        ansi: ANSI,
      }),
    ).toEqual({ ok: false, error: "cursor" });
    expect(
      workspace.saveCustomTheme({
        label: "Bad",
        accent: "neon" as never,
        cursorSlot: 2,
        background: BG,
        ansi: ANSI,
      }),
    ).toEqual({ ok: false, error: "accent" });
    expect(
      workspace.saveCustomTheme({
        id: "custom-missing",
        label: "Missing",
        accent: "brand",
        cursorSlot: 2,
        background: BG,
        ansi: ANSI,
      }),
    ).toEqual({ ok: false, error: "missing" });

    for (let index = 0; index < MAX_CUSTOM_THEMES; index += 1) {
      const result = workspace.saveCustomTheme({
        label: `Theme ${index}`,
        accent: "brand",
        cursorSlot: 2,
        background: BG,
        ansi: ANSI,
      });
      expect(result.ok).toBe(true);
    }
    expect(
      workspace.saveCustomTheme({
        label: "One too many",
        accent: "brand",
        cursorSlot: 2,
        background: BG,
        ansi: ANSI,
      }),
    ).toEqual({ ok: false, error: "limit" });
    expect(workspace.customThemeList().length).toBe(MAX_CUSTOM_THEMES);
  } finally {
    workspace.dispose();
  }
});

test("workspace flags storage read and write failures without losing live themes", async () => {
  const readFailure = workspaceWith({
    read: () => Promise.reject(new Error("denied")),
    write: () => undefined,
  });
  try {
    await waitFor(() => readFailure.themeStorageFailed());
    const result = readFailure.saveCustomTheme({
      label: "Kept in memory",
      accent: "brand",
      cursorSlot: 2,
      background: BG,
      ansi: ANSI,
    });
    expect(result.ok).toBe(true);
    await waitFor(() => readFailure.themeStorageFailed());
    expect(readFailure.customThemeList().length).toBe(1);
  } finally {
    readFailure.dispose();
  }

  let writes = 0;
  const writeFailure = workspaceWith({
    read: () => null,
    write: () => {
      writes += 1;
      throw new Error("disk full");
    },
  });
  try {
    const result = writeFailure.saveCustomTheme({
      label: "Kept in memory",
      accent: "brand",
      cursorSlot: 2,
      background: BG,
      ansi: ANSI,
    });
    expect(result.ok).toBe(true);
    await waitFor(() => writeFailure.themeStorageFailed());
    expect(writes).toBe(1);
    expect(writeFailure.customThemeList().length).toBe(1);
  } finally {
    writeFailure.dispose();
  }
});

test("async theme reads merge with edits made before the read resolves", async () => {
  // Scenario A: delete before the stale read resolves; the persisted theme
  // must survive and the storage must not be left stale.
  let resolveA!: (value: string | null) => void;
  const pendingA = new Promise<string | null>((resolve) => {
    resolveA = resolve;
  });
  let storedA: string | null = serializeCustomThemes([record({ label: "A" })]);
  const writesA: string[] = [];
  const workspaceA = workspaceWith({
    read: () => pendingA,
    write: (content) => {
      storedA = content;
      writesA.push(content);
    },
  });
  try {
    const created = workspaceA.saveCustomTheme({
      label: "B",
      accent: "brand",
      cursorSlot: 2,
      background: BG,
      ansi: ANSI,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(writesA.length).toBe(0);
    expect(workspaceA.removeCustomTheme(created.id)).toBe(true);
    resolveA(serializeCustomThemes([record({ label: "A" })]));
    await waitFor(() => workspaceA.customThemeList().length === 1);
    expect(workspaceA.customThemeList()[0]!.label).toBe("A");
    await waitFor(() => parseCustomThemes(storedA).length === 1);
    expect(parseCustomThemes(storedA)[0]!.label).toBe("A");
  } finally {
    workspaceA.dispose();
  }

  // Scenario B: create a theme whose generated id collides with a theme
  // loaded by the stale read; both palettes stay, one under a fresh id.
  let resolveB!: (value: string | null) => void;
  const pendingB = new Promise<string | null>((resolve) => {
    resolveB = resolve;
  });
  let storedB: string | null = serializeCustomThemes([
    record({ id: "custom-ocean", label: "Stored Ocean" }),
  ]);
  const workspaceB = workspaceWith({
    read: () => pendingB,
    write: (content) => {
      storedB = content;
    },
  });
  try {
    const created = workspaceB.saveCustomTheme({
      label: "Ocean",
      accent: "brand",
      cursorSlot: 2,
      background: BG,
      ansi: ANSI,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.id).toBe("custom-ocean");
    resolveB(serializeCustomThemes([record({ id: "custom-ocean", label: "Stored Ocean" })]));
    await waitFor(() => workspaceB.customThemeList().length === 2);
    const labels = workspaceB
      .customThemeList()
      .map((entry) => entry.label)
      .sort();
    expect(labels).toEqual(["Ocean", "Stored Ocean"]);
    expect(workspaceB.customThemeList()[0]!.id).toBe("custom-ocean");
    expect(workspaceB.customThemeList()[1]!.id).toBe("custom-stored-ocean");
    expect(isValidCustomThemeId(workspaceB.customThemeList()[1]!.id)).toBe(true);
    await waitFor(() => parseCustomThemes(storedB).length === 2);
  } finally {
    workspaceB.dispose();
  }
});
