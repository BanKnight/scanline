import { expect, test } from "nsh/test";

import { PluginHost } from "./hostApi";
import {
  KERNEL_LIMITS,
  KernelError,
  PluginKernel,
  localizedSettingText,
  resolveSettingValue,
  type OwnerSpec,
} from "./registry";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return error instanceof KernelError ? error.code : `non-kernel:${String(error)}`;
  }
  return "NO_THROW";
}

function owners(count: number, trusted = false): OwnerSpec[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `owner-${index}`,
    trusted,
  }));
}

test("setting contributions validate, order, resolve defaults and roll back", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);
  const disposeToggle = kernel.registerSetting("demo", {
    key: "autoSync",
    label: " Auto\u0007 sync ",
    description: " Sync after save ",
    kind: "toggle",
    order: 2,
  });
  kernel.registerSetting("demo", {
    key: "mode",
    label: "Mode",
    kind: "select",
    order: 1,
    options: [
      { label: "Fast", value: "fast" },
      { label: "Strict", value: "strict" },
    ],
  });
  kernel.registerSetting("demo", {
    key: "mirror",
    label: "Mirror path",
    kind: "text",
    defaultValue: "/srv/mirror",
    placeholder: "Path",
  });
  kernel.registerSetting("core", {
    key: "mode",
    label: "Core mode",
    kind: "text",
  });

  const defs = kernel.listSettingDefs("demo");
  expect(defs.map((def) => def.key)).toEqual(["mirror", "mode", "autoSync"]);
  expect(defs[1]).toMatchObject({
    owner: "demo",
    kind: "select",
    defaultValue: "fast",
    options: [
      { label: "Fast", value: "fast" },
      { label: "Strict", value: "strict" },
    ],
  });
  expect(defs[2]).toMatchObject({
    label: "Auto sync",
    description: "Sync after save",
    defaultValue: "false",
  });
  expect(defs[0].placeholder).toBe("Path");
  expect(kernel.snapshot().settingDefs.length).toBe(4);

  const toggle = defs[2];
  const mode = defs[1];
  const mirror = defs[0];
  expect(resolveSettingValue(toggle, undefined)).toBe("false");
  expect(resolveSettingValue(toggle, "true")).toBe("true");
  expect(resolveSettingValue(toggle, "bogus")).toBe("false");
  expect(resolveSettingValue(mode, "strict")).toBe("strict");
  expect(resolveSettingValue(mode, "bogus")).toBe("fast");
  expect(resolveSettingValue(mirror, undefined)).toBe("/srv/mirror");
  expect(
    resolveSettingValue(mirror, "x".repeat(KERNEL_LIMITS.settingValueChars + 1)),
  ).toBe("/srv/mirror");
  expect(resolveSettingValue(mirror, "a\u0000b")).toBe("/srv/mirror");
  // Repeated calls must keep rejecting stored control/bidi text (no regex
  // lastIndex state leaking between validations).
  for (let i = 0; i < 3; i += 1) {
    expect(resolveSettingValue(mirror, "a\u0000b")).toBe("/srv/mirror");
    expect(resolveSettingValue(mirror, "a\u061cb")).toBe("/srv/mirror");
    expect(resolveSettingValue(mirror, "a\u2066b")).toBe("/srv/mirror");
    expect(resolveSettingValue(mirror, "\ud83d")).toBe("/srv/mirror");
  }
  expect(
    codeOf(() => kernel.setSetting("demo", "enabled", "a\u0000b")),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() => kernel.setSetting("demo", "enabled", "a\u2066b")),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    codeOf(() => kernel.setSetting("demo", "enabled", "\ud83d")),
  ).toBe("ERR_KERNEL_INVALID");

  // Conflict is per owner: a different owner may reuse the same key.
  expect(
    codeOf(() =>
      kernel.registerSetting("demo", {
        key: "mode",
        label: "Duplicate",
        kind: "text",
      }),
    ),
  ).toBe("ERR_KERNEL_CONFLICT");
  expect(
    codeOf(() =>
      kernel.registerSetting(
        "demo",
        { key: "mode", label: "Replaced", kind: "text" },
        { replace: true },
      ),
    ),
  ).toBe("ERR_KERNEL_UNTRUSTED_REPLACE");

  // Trusted owner replaces its own contribution; disposing restores the old one.
  const disposeCore = kernel.registerSetting("core", {
    key: "mode",
    label: "Core mode v2",
    kind: "text",
    defaultValue: "v2",
  }, { replace: true });
  expect(kernel.listSettingDefs("core")[0].label).toBe("Core mode v2");
  disposeCore();
  expect(kernel.listSettingDefs("core")[0].label).toBe("Core mode");

  disposeToggle();
  expect(kernel.listSettingDefs("demo").map((def) => def.key)).toEqual([
    "mirror",
    "mode",
  ]);
  disposeToggle();
  expect(kernel.listSettingDefs("demo").length).toBe(2);

  // Owner disposal rolls contribution definitions back and clears values.
  kernel.setSetting("demo", "mode", "strict");
  kernel.disposeOwner("demo");
  expect(kernel.listSettingDefs("demo")).toEqual([]);
  expect(kernel.getSetting("demo", "mode")).toBe(undefined);
  expect(kernel.listSettingDefs().map((def) => `${def.owner}/${def.key}`)).toEqual([
    "core/mode",
  ]);
});

test("setting contributions reject malformed definitions and enforce caps", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners(owners(5));
  const invalid = (def: Parameters<PluginKernel["registerSetting"]>[1]) =>
    codeOf(() => kernel.registerSetting("owner-0", def));

  expect(invalid({ key: "bad key", label: "X", kind: "toggle" })).toBe(
    "ERR_KERNEL_INVALID",
  );
  const badKind: Parameters<PluginKernel["registerSetting"]>[1] = JSON.parse(
    '{"key":"k","label":"X","kind":"slider"}',
  );
  expect(invalid(badKind)).toBe("ERR_KERNEL_INVALID");
  expect(invalid({ key: "k", label: " \u0007 ", kind: "text" })).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    invalid({
      key: "k",
      label: "X",
      kind: "toggle",
      defaultValue: "yes",
    }),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    invalid({
      key: "k",
      label: "X",
      kind: "select",
      options: [{ label: "Only", value: "one" }],
    }),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    invalid({
      key: "k",
      label: "X",
      kind: "select",
      options: [
        { label: "A", value: "a" },
        { label: "B", value: "a" },
      ],
    }),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    invalid({
      key: "k",
      label: "X",
      kind: "select",
      options: [
        { label: "A", value: "a" },
        { label: "B", value: "b" },
      ],
      defaultValue: "c",
    }),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    invalid({
      key: "k",
      label: "X",
      kind: "text",
      options: [
        { label: "A", value: "a" },
        { label: "B", value: "b" },
      ],
    }),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    invalid({ key: "k", label: "X", kind: "select" }),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    invalid({ key: "k", label: "X", kind: "toggle", placeholder: "p" }),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    invalid({
      key: "k",
      label: "X",
      kind: "text",
      defaultValue: "a\u0000b",
    }),
  ).toBe("ERR_KERNEL_INVALID");

  expect(kernel.listSettingDefs()).toEqual([]);

  for (let i = 0; i < KERNEL_LIMITS.settingDefsPerOwner; i += 1) {
    kernel.registerSetting("owner-0", {
      key: `k${i}`,
      label: `Setting ${i}`,
      kind: "text",
    });
  }
  expect(
    codeOf(() =>
      kernel.registerSetting("owner-0", {
        key: "overflow",
        label: "Overflow",
        kind: "text",
      }),
    ),
  ).toBe("ERR_KERNEL_LIMIT");

  // Total cap across owners.
  for (let owner = 1; owner < 4; owner += 1) {
    for (let i = 0; i < KERNEL_LIMITS.settingDefsPerOwner; i += 1) {
      kernel.registerSetting(`owner-${owner}`, {
        key: `k${i}`,
        label: `Setting ${i}`,
        kind: "text",
      });
    }
  }
  expect(kernel.listSettingDefs().length).toBe(KERNEL_LIMITS.totalSettingDefs);
  expect(
    codeOf(() =>
      kernel.registerSetting("owner-4", {
        key: "k0",
        label: "Overflow",
        kind: "text",
      }),
    ),
  ).toBe("ERR_KERNEL_LIMIT");

  // Disposing one frees both the owner and total quota.
  kernel.disposeOwner("owner-3");
  expect(
    codeOf(() =>
      kernel.registerSetting("owner-4", {
        key: "k0",
        label: "Fits",
        kind: "text",
      }),
    ),
  ).toBe("NO_THROW");

  // Replacing an own contribution at the owner cap does not consume a slot.
  kernel.syncOwners([
    { id: "owner-0", trusted: true },
    { id: "owner-1" },
    { id: "owner-2" },
    { id: "owner-4" },
  ]);
  const disposeReplaced = kernel.registerSetting(
    "owner-0",
    { key: "k0", label: "Replaced", kind: "text" },
    { replace: true },
  );
  expect(
    kernel.listSettingDefs("owner-0").find((def) => def.key === "k0")?.label,
  ).toBe("Replaced");
  disposeReplaced();
  expect(
    kernel.listSettingDefs("owner-0").find((def) => def.key === "k0")?.label,
  ).toBe("Setting 0");
});

test("host API settings.register follows the extension lifecycle", async () => {
  const host = new PluginHost();
  expect(
    codeOf(() =>
      host.api.settings.register("ext-a", {
        key: "enabled",
        label: "Enabled",
        kind: "toggle",
      }),
    ),
  ).toBe("ERR_KERNEL_UNKNOWN_OWNER");

  const activated = await host.activate({ id: "ext-a" }, () => {
    host.api.settings.register("ext-a", {
      key: "enabled",
      label: "Enabled",
      kind: "toggle",
    });
    host.api.settings.set("ext-a", "enabled", "true");
  });
  expect(activated).toBe(true);
  expect(host.api.settings.get("ext-a", "enabled")).toBe("true");
  expect(host.kernel.listSettingDefs("ext-a").map((def) => def.label)).toEqual([
    "Enabled",
  ]);

  const failed = await host.activate({ id: "ext-bad" }, () => {
    host.api.settings.register("ext-bad", {
      key: "draft",
      label: "Draft",
      kind: "text",
    });
    host.api.settings.set("ext-bad", "draft", "dirty");
    throw new Error("boom");
  });
  expect(failed).toBe(false);
  expect(host.kernel.listSettingDefs("ext-bad")).toEqual([]);
  expect(
    host.kernel.snapshot().settingDefs.some((def) => def.owner === "ext-bad"),
  ).toBe(false);
  expect(
    host.kernel.snapshot().settings.some((entry) => entry.owner === "ext-bad"),
  ).toBe(false);

  expect(await host.uninstall("ext-a")).toBe(true);
  expect(host.kernel.listSettingDefs("ext-a")).toEqual([]);
  expect(
    host.kernel.snapshot().settings.some((entry) => entry.owner === "ext-a"),
  ).toBe(false);
});

test("keepSettings keeps values but rolls contribution definitions back", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);
  kernel.registerSetting("demo", {
    key: "enabled",
    label: "Enabled",
    kind: "toggle",
  });
  kernel.setSetting("demo", "enabled", "true");
  kernel.disposeOwner("demo", { keepSettings: true });
  expect(kernel.listSettingDefs("demo")).toEqual([]);
  expect(kernel.getSetting("demo", "enabled")).toBe("true");
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);
  kernel.disposeOwner("demo");
  expect(kernel.getSetting("demo", "enabled")).toBe(undefined);
});

test("setting text accepts locale maps and resolves by locale", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);
  kernel.registerSetting("demo", {
    key: "mode",
    label: { "zh-CN": "模式", en: "Mode" },
    description: { en: "Mode desc", "zh-CN": "模式说明" },
    kind: "select",
    order: 1,
    options: [
      { label: { en: "Fast", "zh-CN": "快速" }, value: "fast" },
      { label: { "zh-CN": "严格", en: "Strict" }, value: "strict" },
    ],
  });
  kernel.registerSetting("demo", {
    key: "mirror",
    label: { "zh-CN": "镜像路径" },
    kind: "text",
    placeholder: { en: "Path", "zh-CN": "路径" },
  });
  const [mirror, mode] = kernel.listSettingDefs("demo");
  expect(mode).toMatchObject({
    label: "Mode",
    description: "Mode desc",
    labelLocales: { "zh-CN": "模式", en: "Mode" },
  });
  expect(mode.options).toEqual([
    {
      label: "Fast",
      labelLocales: { en: "Fast", "zh-CN": "快速" },
      value: "fast",
    },
    {
      label: "Strict",
      labelLocales: { "zh-CN": "严格", en: "Strict" },
      value: "strict",
    },
  ]);
  expect(
    localizedSettingText(mode.label, mode.labelLocales, "en-US"),
  ).toBe("Mode");
  expect(localizedSettingText(mode.label, mode.labelLocales, "zh-CN")).toBe(
    "模式",
  );
  expect(localizedSettingText(mode.label, mode.labelLocales, "zh")).toBe(
    "模式",
  );
  expect(localizedSettingText(mode.label, mode.labelLocales, "fr-FR")).toBe(
    "Mode",
  );
  // A map without `en` falls back to its alphabetically first tag.
  expect(mirror!.label).toBe("镜像路径");
  expect(localizedSettingText(mirror!.label, mirror!.labelLocales, "en")).toBe(
    "镜像路径",
  );
  expect(
    localizedSettingText(
      mirror!.placeholder!,
      mirror!.placeholderLocales,
      "zh-CN",
    ),
  ).toBe("路径");

  const bad = (def: Parameters<PluginKernel["registerSetting"]>[1]) =>
    codeOf(() => kernel.registerSetting("demo", def));
  expect(bad({ key: "bad1", label: {}, kind: "text" })).toBe(
    "ERR_KERNEL_INVALID",
  );
  expect(
    bad({ key: "bad2", label: { "bad tag!": "x" }, kind: "text" }),
  ).toBe("ERR_KERNEL_INVALID");
  expect(
    bad({
      key: "bad3",
      label: {
        en: "a",
        zh: "b",
        fr: "c",
        de: "d",
        es: "e",
        it: "f",
        pt: "g",
        ja: "h",
        ko: "i",
      },
      kind: "text",
    }),
  ).toBe("ERR_KERNEL_INVALID");
  const badType: Parameters<PluginKernel["registerSetting"]>[1] = JSON.parse(
    '{"key":"bad4","label":{"en":1},"kind":"text"}',
  );
  expect(bad(badType)).toBe("ERR_KERNEL_INVALID");

  // Over-long localized text is clamped to the same per-field caps as strings.
  kernel.registerSetting("demo", {
    key: "clamped",
    label: { en: "x".repeat(120) },
    kind: "select",
    options: [
      { label: { en: "z".repeat(90), "zh-CN": "w".repeat(90) }, value: "a" },
      { label: "B", value: "b" },
    ],
  });
  kernel.registerSetting("demo", {
    key: "clampedText",
    label: "T",
    kind: "text",
    placeholder: { "zh-CN": "y".repeat(120) },
  });
  const defs = kernel.listSettingDefs("demo");
  const clamped = defs.find((def) => def.key === "clamped")!;
  const clampedText = defs.find((def) => def.key === "clampedText")!;
  expect(clamped.label.length).toBe(KERNEL_LIMITS.settingLabelChars);
  expect(clamped.labelLocales!.en!.length).toBe(KERNEL_LIMITS.settingLabelChars);
  expect(clampedText.placeholder!.length).toBe(
    KERNEL_LIMITS.settingPlaceholderChars,
  );
  expect(clamped.options![0]!.label.length).toBe(
    KERNEL_LIMITS.settingOptionLabelChars,
  );
  expect(clamped.options![0]!.labelLocales!["zh-CN"]!.length).toBe(
    KERNEL_LIMITS.settingOptionLabelChars,
  );
});

test("setting change hook reports explicit writes and removals only", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);
  kernel.registerSetting("demo", {
    key: "enabled",
    label: "Enabled",
    kind: "toggle",
  });
  const changes: { owner: string; key: string; value: string | null }[] = [];
  const off = kernel.onSettingChange((change) => changes.push(change));
  const offThrowing = kernel.onSettingChange(() => {
    throw new Error("listener bug");
  });
  kernel.setSetting("demo", "enabled", "true");
  kernel.setSetting("demo", "enabled", "true");
  expect(changes).toEqual([
    { owner: "demo", key: "enabled", value: "true" },
  ]);
  kernel.setSetting("demo", "enabled", "false");
  expect(changes.length).toBe(2);
  expect(kernel.removeSetting("demo", "enabled")).toBe(true);
  expect(changes[2]).toEqual({
    owner: "demo",
    key: "enabled",
    value: null,
  });
  expect(kernel.removeSetting("demo", "enabled")).toBe(false);
  expect(changes.length).toBe(3);

  // Bulk owner disposal clears settings without emitting per-key removals.
  kernel.setSetting("demo", "enabled", "true");
  const beforeDispose = changes.length;
  kernel.disposeOwner("demo");
  expect(changes.length).toBe(beforeDispose);

  // Disposing a listener stops delivery.
  offThrowing();
  off();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);
  kernel.setSetting("demo", "enabled", "true");
  expect(changes.length).toBe(beforeDispose);
  expect(
    codeOf(() => kernel.onSettingChange("nope" as unknown as () => void)),
  ).toBe("ERR_KERNEL_INVALID");
});

test("secret settings accept text metadata and are flagged memory-only", () => {
  const kernel = new PluginKernel();
  kernel.syncOwners([{ id: "core", trusted: true }, { id: "demo" }]);
  const dispose = kernel.registerSetting("demo", {
    key: "token",
    label: "Access token",
    description: "Optional API token.",
    kind: "secret",
    placeholder: "Enter a token",
    order: 3,
  });
  kernel.registerSetting("demo", {
    key: "mirror",
    label: "Mirror",
    kind: "text",
  });
  const defs = kernel.listSettingDefs("demo");
  const secret = defs.find((def) => def.key === "token")!;
  expect(secret).toMatchObject({
    kind: "secret",
    defaultValue: "",
    placeholder: "Enter a token",
  });
  expect(kernel.isSecretSetting("demo", "token")).toBe(true);
  expect(kernel.isSecretSetting("demo", "mirror")).toBe(false);
  expect(kernel.isSecretSetting("demo", "missing")).toBe(false);
  expect(kernel.isSecretSetting("bad owner", "token")).toBe(false);
  expect(resolveSettingValue(secret, "s3cret")).toBe("s3cret");
  expect(resolveSettingValue(secret, "a\u0000b")).toBe("");

  // Placeholder is limited to text/secret kinds.
  expect(
    codeOf(() =>
      kernel.registerSetting("demo", {
        key: "flag",
        label: "Flag",
        kind: "toggle",
        placeholder: "nope",
      }),
    ),
  ).toBe("ERR_KERNEL_INVALID");
  dispose();
  expect(kernel.isSecretSetting("demo", "token")).toBe(false);
  kernel.dispose();
});
