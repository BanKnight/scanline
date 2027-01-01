import { expect, test } from "nsh/test";

import {
  DEFAULT_CONFIG,
  PROFILE_USER_MAX_DISABLED,
  mergeConfig,
  parseConfigToml,
  updateProfileToml,
} from "./config";
import { appConfig, saveProfileUser, type ConfigStore } from "./runtime";

test("parses [profile.user] disabled list, merges and preserves defaults", () => {
  expect(DEFAULT_CONFIG.profileUser).toEqual({ disabled: [] });
  const parsed = parseConfigToml(`
theme = "ice"

[profile.user]
disabled = ["demo.host", "com.example.nshmod"]
`);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.profileUser).toEqual({
    disabled: ["demo.host", "com.example.nshmod"],
  });
  const merged = mergeConfig(DEFAULT_CONFIG, parsed.overrides);
  expect(merged.profileUser.disabled).toEqual([
    "demo.host",
    "com.example.nshmod",
  ]);
  // Merging clones the array so defaults are never aliased or mutated.
  expect(merged.profileUser.disabled).not.toBe(
    parsed.overrides.profileUser!.disabled,
  );
  expect(mergeConfig(DEFAULT_CONFIG, {}).profileUser).toEqual({ disabled: [] });
  expect(mergeConfig(DEFAULT_CONFIG, {}).profileUser.disabled).not.toBe(
    DEFAULT_CONFIG.profileUser.disabled,
  );
  const empty = parseConfigToml(`[profile.user]\ndisabled = []\n`);
  expect(empty.errors).toEqual([]);
  expect(empty.overrides.profileUser).toEqual({ disabled: [] });
  // Unknown keys inside the table are reserved for later settings.
  const unknown = parseConfigToml(`[profile.user]\nother = true\n`);
  expect(unknown.errors).toEqual([]);
  expect(unknown.overrides.profileUser).toBeUndefined();
});

test("[profile.user] rejects malformed disabled lists with qualified errors", () => {
  const cases: Array<[string, string]> = [
    [`[profile.user]\ndisabled = "demo"\n`, "expected an array of extension ids"],
    [`[profile.user]\ndisabled = ["bad id!"]\n`, "invalid extension id"],
    [`[profile.user]\ndisabled = ["demo", "demo"]\n`, "duplicate extension id"],
    [`[profile.user]\ndisabled = [demo]\n`, "expected an extension id string"],
    [`[profile.user]\ndisabled = [1]\n`, "expected an extension id string"],
    [`[profile.user]\ndisabled = ["demo",]\n`, "trailing comma"],
    [`[profile.user]\ndisabled = [["demo"]]\n`, "nested arrays"],
  ];
  for (const [text, message] of cases) {
    const parsed = parseConfigToml(text);
    expect(parsed.errors.length).toBe(1);
    expect(parsed.errors[0]!.key).toBe("profile.user.disabled");
    expect(parsed.errors[0]!.message).toContain(message);
  }
  const many = parseConfigToml(
    `[profile.user]\ndisabled = [${Array.from(
      { length: PROFILE_USER_MAX_DISABLED + 1 },
      (_, i) => `"ext${i}"`,
    ).join(", ")}]\n`,
  );
  expect(many.errors.length).toBe(1);
  expect(many.errors[0]!.message).toContain("too many disabled extensions");
});

test("updateProfileToml rewrites only [profile.user] and round-trips", () => {
  const source = `# top
theme = "amber"

[profile.user]
disabled = ["old"]

[ai]
provider = "ollama"
model = "llama3.2"
`;
  const next = updateProfileToml(source, {
    disabled: ["demo.host", "com.example.nshmod"],
  });
  expect(next).toContain("# top\ntheme = \"amber\"");
  expect(next).toContain("[ai]\nprovider = \"ollama\"\nmodel = \"llama3.2\"");
  expect(next).toContain(
    `[profile.user]\ndisabled = ["demo.host", "com.example.nshmod"]`,
  );
  expect(next.match(/\[profile\.user\]/g)?.length).toBe(1);
  const parsed = parseConfigToml(next);
  expect(parsed.errors).toEqual([]);
  expect(parsed.overrides.profileUser).toEqual({
    disabled: ["demo.host", "com.example.nshmod"],
  });

  // An empty list is written explicitly so re-enabling survives a reload.
  const cleared = updateProfileToml(next, { disabled: [] });
  expect(cleared).toContain("[profile.user]\ndisabled = []");
  expect(parseConfigToml(cleared).overrides.profileUser).toEqual({
    disabled: [],
  });

  // CRLF, BOM and a missing trailing newline survive a rewrite.
  const crlf = "﻿theme = \"amber\"\r\n[profile.user]\r\ndisabled = [\"a\"]\r\n";
  const crlfNext = updateProfileToml(crlf, { disabled: ["b"] });
  expect(crlfNext.startsWith("﻿")).toBe(true);
  expect(crlfNext.includes("\r\n")).toBe(true);
  expect(crlfNext.replace(/\r\n/g, "")).not.toContain("\n");
  expect(parseConfigToml(crlfNext).overrides.profileUser).toEqual({
    disabled: ["b"],
  });
  const noTrailing = updateProfileToml(`theme = "ice"`, { disabled: ["a"] });
  expect(noTrailing.endsWith("\n")).toBe(true);
  expect(updateProfileToml("", { disabled: [] })).toBe(
    "[profile.user]\ndisabled = []\n",
  );

  expect(() =>
    updateProfileToml("", { disabled: "demo" as never }),
  ).toThrow("array of extension ids");
  expect(() =>
    updateProfileToml("", { disabled: ["bad id!"] }),
  ).toThrow("invalid extension id");
  expect(() =>
    updateProfileToml("", { disabled: ["a", "a"] }),
  ).toThrow("duplicate extension id");
  expect(() =>
    updateProfileToml("", {
      disabled: Array.from(
        { length: PROFILE_USER_MAX_DISABLED + 1 },
        (_, i) => `ext${i}`,
      ),
    }),
  ).toThrow(`at most ${PROFILE_USER_MAX_DISABLED} ids`);
});

test("saveProfileUser writes, applies and refuses bad stores", async () => {
  let stored: string | null = `theme = "ice"\n# keep me\n`;
  const store: ConfigStore = {
    read: async () => stored,
    write: async (_path, text) => {
      stored = text;
    },
  };
  try {
    appConfig.set({ ...DEFAULT_CONFIG });
    const saved = await saveProfileUser(
      { disabled: ["demo.host"] },
      { path: "/virtual/scanline.toml", store },
    );
    expect(saved).toEqual({ ok: true });
    expect(stored).toContain("# keep me");
    expect(stored).toContain('[profile.user]\ndisabled = ["demo.host"]');
    expect(parseConfigToml(stored).overrides.profileUser).toEqual({
      disabled: ["demo.host"],
    });
    expect(appConfig().profileUser).toEqual({ disabled: ["demo.host"] });

    const cleared = await saveProfileUser(
      { disabled: [] },
      { path: "/virtual/scanline.toml", store },
    );
    expect(cleared).toEqual({ ok: true });
    expect(appConfig().profileUser).toEqual({ disabled: [] });

    expect(await saveProfileUser({ disabled: [] }, { path: null })).toEqual({
      ok: false,
      error: "config path unavailable",
    });
    let writes = 0;
    const invalid = await saveProfileUser(
      { disabled: ["demo"] },
      {
        path: "/virtual/scanline.toml",
        store: {
          read: async () => `scrollback = "huge"\n`,
          write: async () => {
            writes += 1;
          },
        },
        apply: false,
      },
    );
    expect(invalid.ok).toBe(false);
    expect(invalid.error).toContain("errors");
    expect(writes).toBe(0);
    const failed = await saveProfileUser(
      { disabled: ["demo"] },
      {
        path: "/virtual/scanline.toml",
        store: {
          read: async () => null,
          write: async () => {
            throw new Error("disk full\u0007\nline2");
          },
        },
        apply: false,
      },
    );
    expect(failed).toEqual({ ok: false, error: "disk full line2" });
  } finally {
    appConfig.set({ ...DEFAULT_CONFIG });
  }
});
