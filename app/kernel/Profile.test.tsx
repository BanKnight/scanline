import { expect, test } from "nsh/test";

import type { CompositionSnapshot } from "./composition";
import {
  buildCompositionReport,
  COMPOSITION_REPORT_LIMITS,
  COMPOSITION_REPORT_VERSION,
  PROFILE_LIMITS,
  resolveProfile,
  serializeCompositionReport,
  type CompositionReportInput,
  type ProfileLayer,
} from "./profile";
import { KernelError, type KernelSnapshot } from "./registry";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

function emptyKernel(): KernelSnapshot {
  return {
    owners: [],
    commands: [],
    ui: [],
    events: [],
    settings: [],
    settingDefs: [],
    themes: [],
  };
}

function emptyComposition(): CompositionSnapshot {
  return { owners: [], effects: [], services: [], listeners: [] };
}

test("profile layers apply base → user → workspace and merge overrides per field", () => {
  const layers: ProfileLayer[] = [
    {
      id: "ws",
      kind: "workspace",
      label: "Workspace override",
      extensions: [
        { id: "demo", enabled: false, settings: { mirror: "/ws", mode: "strict" } },
      ],
    },
    {
      id: "base",
      kind: "base",
      label: "Base bundle",
      extensions: [
        { id: "core", enabled: true },
        { id: "demo", enabled: true, settings: { mirror: "/srv", extra: "1" } },
      ],
    },
    {
      id: "user",
      kind: "user",
      extensions: [{ id: "demo", settings: { mirror: "/home/user", userOnly: "x" } }],
    },
  ];
  const resolved = resolveProfile(layers);
  expect(resolved.layers.map((layer) => `${layer.kind}:${layer.id}`)).toEqual([
    "base:base",
    "user:user",
    "workspace:ws",
  ]);
  expect(resolved.conflicts).toEqual([]);

  const demo = resolved.extensions.find((entry) => entry.id === "demo");
  expect(demo).toBeDefined();
  expect(demo?.enabled).toBe(false);
  expect(demo?.enabledBy).toBe("ws");
  expect(demo?.lastLayer).toBe("ws");
  expect(demo?.layers).toEqual(["base", "user", "ws"]);
  expect(demo?.settings).toEqual({
    extra: "1",
    mirror: "/ws",
    mode: "strict",
    userOnly: "x",
  });
  expect(demo?.settingKeys).toEqual(["extra", "mirror", "mode", "userOnly"]);

  // Omitted enabled keeps the previous value; no layer setting it stays default-on.
  const core = resolved.extensions.find((entry) => entry.id === "core");
  expect(core?.enabled).toBe(true);
  expect(core?.enabledBy).toBe("base");
  expect(core?.settings).toEqual({});
  expect(core?.settingKeys).toEqual([]);

  // The exported layer view never carries setting values.
  expect(JSON.stringify(resolved.layers)).not.toContain("/ws");
  expect(resolved.layers[0]?.label).toBe("Base bundle");
  expect(resolved.layers[0]?.extensions).toEqual([
    { id: "core", enabled: true, settingKeys: [] },
    { id: "demo", enabled: true, settingKeys: ["extra", "mirror"] },
  ]);
});

test("profile layers record duplicate and undeclared extension conflicts", () => {
  const resolved = resolveProfile([
    {
      id: "base",
      kind: "base",
      extensions: [{ id: "core", enabled: true }],
    },
    {
      id: "user",
      kind: "user",
      extensions: [
        { id: "core", enabled: false },
        { id: "core", enabled: true },
        { id: "ghost", enabled: true },
      ],
    },
    {
      id: "ws",
      kind: "workspace",
      extensions: [{ id: "extra", enabled: false }],
    },
  ]);
  // First declaration inside one layer wins.
  const core = resolved.extensions.find((entry) => entry.id === "core");
  expect(core?.enabled).toBe(false);
  expect(core?.enabledBy).toBe("user");
  expect(resolved.conflicts).toEqual([
    {
      layerId: "user",
      extensionId: "core",
      kind: "duplicate-extension",
      message:
        "extension core is declared more than once in layer user; the first entry is kept",
    },
    {
      layerId: "user",
      extensionId: "ghost",
      kind: "undeclared-extension",
      message: "extension ghost is not declared by any base bundle (layer user)",
    },
    {
      layerId: "ws",
      extensionId: "extra",
      kind: "undeclared-extension",
      message: "extension extra is not declared by any base bundle (layer ws)",
    },
  ]);
  // Undeclared extensions still apply so diagnostics never hide the attempt.
  expect(resolved.extensions.map((entry) => [entry.id, entry.enabled])).toEqual([
    ["core", false],
    ["extra", false],
    ["ghost", true],
  ]);
});

test("profile validation rejects invalid shapes, ids, limits and duplicates", () => {
  expect(codeOf(() => resolveProfile(null as never))).toBe("ERR_KERNEL_INVALID");
  expect(codeOf(() => resolveProfile([null as never]))).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([{ id: "bad id", kind: "base", extensions: [] }]),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([{ id: "a", kind: "other" as never, extensions: [] }]),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([
        { id: "a", kind: "base", extensions: [] },
        { id: "a", kind: "user", extensions: [] },
      ]),
    ),
  ).toBe("ERR_KERNEL_CONFLICT");
  expect(
    codeOf(() =>
      resolveProfile(
        Array.from({ length: PROFILE_LIMITS.layers + 1 }, (_, index) => ({
          id: `l${index}`,
          kind: "user" as const,
          extensions: [],
        })),
      ),
    ),
  ).toBe("ERR_KERNEL_LIMIT");
  expect(
    codeOf(() =>
      resolveProfile([{ id: "a", kind: "base", extensions: "no" as never }]),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([
        { id: "a", kind: "base", extensions: [{ id: "bad id" }] },
      ]),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([
        { id: "a", kind: "base", extensions: [{ id: "x", enabled: "yes" as never }] },
      ]),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([
        { id: "a", kind: "base", extensions: [{ id: "x", settings: [] as never }] },
      ]),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([
        {
          id: "a",
          kind: "base",
          extensions: [{ id: "x", settings: { "bad key": "v" } }],
        },
      ]),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([
        { id: "a", kind: "base", extensions: [{ id: "x", settings: { k: 1 as never } }] },
      ]),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() =>
      resolveProfile([
        {
          id: "a",
          kind: "base",
          extensions: [
            {
              id: "x",
              settings: { k: "v".repeat(PROFILE_LIMITS.settingValueChars + 1) },
            },
          ],
        },
      ]),
    ),
  ).toBe("ERR_KERNEL_LIMIT");
  expect(
    codeOf(() =>
      resolveProfile([
        {
          id: "a",
          kind: "base",
          extensions: Array.from(
            { length: PROFILE_LIMITS.extensionsPerLayer + 1 },
            (_, index) => ({ id: `e${index}` }),
          ),
        },
      ]),
    ),
  ).toBe("ERR_KERNEL_LIMIT");
  expect(
    codeOf(() =>
      resolveProfile([
        {
          id: "a",
          kind: "base",
          extensions: [
            {
              id: "x",
              settings: Object.fromEntries(
                Array.from(
                  { length: PROFILE_LIMITS.settingOverridesPerExtension + 1 },
                  (_, index) => [`k${index}`, "v"],
                ),
              ),
            },
          ],
        },
      ]),
    ),
  ).toBe("ERR_KERNEL_LIMIT");
  // A label that cleans to empty falls back to the layer id.
  const resolved = resolveProfile([
    { id: "base", kind: "base", label: "\u0007  ", extensions: [] },
  ]);
  expect(resolved.layers[0]?.label).toBe("base");
});

test("composition report exports profile, services, subscribers and errors without values", () => {
  const layers: ProfileLayer[] = [
    {
      id: "base",
      kind: "base",
      label: "base",
      extensions: [
        { id: "demo", enabled: true, settings: { token: "SECRET_SETTING_VALUE" } },
      ],
    },
    {
      id: "user",
      kind: "user",
      extensions: [{ id: "demo", enabled: false }],
    },
  ];
  const kernel: KernelSnapshot = {
    owners: [{ id: "core", trusted: true }, { id: "demo", trusted: false }],
    commands: [
      { id: "new-tab", owner: "core", title: "New tab" },
      { id: "demo-cmd", owner: "demo", title: "Demo" },
    ],
    ui: [{ slot: "status.left", id: "demo-badge", owner: "demo", order: 0 }],
    events: [{ event: "block/finish", owner: "demo" }],
    settings: [{ owner: "demo", key: "token" }],
    settingDefs: [],
    themes: [],
  };
  const composition: CompositionSnapshot = {
    owners: ["demo"],
    effects: [{ owner: "demo" }],
    services: [
      { name: "blocks", owner: "core", state: "active", inject: ["sessions"] },
      { name: "ai", owner: "demo", state: "pending", inject: [] },
    ],
    listeners: [{ event: "block/finish", owner: "demo" }],
  };
  const diagnostics = Array.from({ length: COMPOSITION_REPORT_LIMITS.diagnostics + 5 }, (_, index) => ({
    at: index,
    level: index % 2 === 0 ? ("error" as const) : ("warn" as const),
    owner: "demo",
    code: "ERR_KERNEL_ACTIVATE_FAILED",
    message: `failure ${index}\nsecond line ${"x".repeat(400)}`,
  }));
  const input: CompositionReportInput = {
    generatedAt: 1_700_000_000_123.7,
    layers,
    kernel,
    composition,
    diagnostics,
    extensions: [
      {
        id: "demo",
        source: "nsh",
        version: "1.0.0",
        trusted: false,
        state: "failed",
        error: "boom\u0000 at line 1\nstack",
      },
      {
        id: "core",
        source: "host",
        version: "",
        trusted: true,
        state: "running",
      },
    ],
  };
  const report = buildCompositionReport(input);
  expect(report.kind).toBe("scanline-composition-report");
  expect(report.version).toBe(COMPOSITION_REPORT_VERSION);
  expect(report.generatedAt).toBe(1_700_000_000_123);

  expect(report.profile.layers.map((layer) => [layer.id, layer.kind])).toEqual([
    ["base", "base"],
    ["user", "user"],
  ]);
  expect(report.profile.layers[0]?.extensions).toEqual([
    { id: "demo", enabled: true, settingKeys: ["token"] },
  ]);
  expect(report.profile.extensions).toEqual([
    {
      id: "demo",
      enabled: false,
      enabledBy: "user",
      lastLayer: "user",
      layers: ["base", "user"],
      settingKeys: ["token"],
    },
  ]);
  expect(report.profile.conflicts).toEqual([]);

  expect(report.services.map((entry) => entry.name)).toEqual(["ai", "blocks"]);
  expect(report.services[1]).toEqual({
    name: "blocks",
    owner: "core",
    state: "active",
    inject: ["sessions"],
  });
  // Kernel events and composition listeners dedupe to one subscriber row.
  expect(report.events).toEqual([{ event: "block/finish", owner: "demo" }]);
  expect(report.commands).toEqual([
    { id: "demo-cmd", owner: "demo" },
    { id: "new-tab", owner: "core" },
  ]);
  expect(report.ui).toEqual([{ slot: "status.left", id: "demo-badge", owner: "demo" }]);
  expect(report.settings).toEqual([{ owner: "demo", key: "token" }]);

  expect(report.extensions.map((entry) => entry.id)).toEqual(["core", "demo"]);
  expect(report.extensions[1]).toEqual({
    id: "demo",
    source: "nsh",
    version: "1.0.0",
    trusted: false,
    state: "failed",
    error: "boom at line 1 stack",
  });

  // Diagnostics keep the newest bounded slice and are cleaned/truncated.
  expect(report.diagnostics.length).toBe(COMPOSITION_REPORT_LIMITS.diagnostics);
  expect(report.diagnostics[0]?.at).toBe(5);
  expect(report.diagnostics[0]?.message.startsWith("failure 5 second line ")).toBe(true);
  expect(report.diagnostics[0]?.message.length).toBe(
    COMPOSITION_REPORT_LIMITS.messageChars,
  );
  expect(report.diagnostics[0]?.message.includes("\n")).toBe(false);

  const json = serializeCompositionReport(report);
  expect(JSON.parse(json)).toEqual(report);
  expect(json.includes("SECRET_SETTING_VALUE")).toBe(false);
  expect(json.includes("\u0000")).toBe(false);
  // Deterministic output for the same input.
  expect(serializeCompositionReport(buildCompositionReport(input))).toBe(json);
});

test("composition report caps large lists and defaults invalid timestamps", () => {
  const kernel: KernelSnapshot = {
    owners: [],
    commands: Array.from({ length: 200 }, (_, index) => ({
      id: `cmd-${index}`,
      owner: "core",
      title: "x",
    })),
    ui: Array.from({ length: 200 }, (_, index) => ({
      slot: "status.left",
      id: `ui-${index}`,
      owner: "core",
      order: 0,
    })),
    events: Array.from({ length: 200 }, (_, index) => ({
      event: `event/${index}`,
      owner: "core",
    })),
    settings: Array.from({ length: 200 }, (_, index) => ({
      owner: "core",
      key: `k${index}`,
    })),
    settingDefs: [],
    themes: [],
  };
  const report = buildCompositionReport({
    generatedAt: Number.NaN,
    layers: [],
    kernel,
    composition: emptyComposition(),
    diagnostics: [],
    extensions: Array.from({ length: 200 }, (_, index) => ({
      id: `ext-${index}`,
      source: "host",
      version: "",
      trusted: true,
      state: "running",
    })),
  });
  expect(report.generatedAt).toBe(0);
  expect(report.commands.length).toBe(COMPOSITION_REPORT_LIMITS.commands);
  expect(report.ui.length).toBe(COMPOSITION_REPORT_LIMITS.ui);
  expect(report.events.length).toBe(COMPOSITION_REPORT_LIMITS.events);
  expect(report.settings.length).toBe(COMPOSITION_REPORT_LIMITS.settings);
  expect(report.extensions.length).toBe(COMPOSITION_REPORT_LIMITS.extensions);
  expect(report.profile.layers).toEqual([]);
  expect(report.profile.conflicts).toEqual([]);
  expect(report.diagnostics).toEqual([]);
  // Empty report still carries the marker fields.
  const empty = buildCompositionReport({
    generatedAt: 1,
    layers: [],
    kernel: emptyKernel(),
    composition: emptyComposition(),
    diagnostics: [],
    extensions: [],
  });
  expect(empty.profile).toEqual({ layers: [], extensions: [], conflicts: [] });
});
