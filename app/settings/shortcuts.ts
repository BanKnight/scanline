/**
 * Rebindable global shortcuts (design spec §3.3, `settings-keys.html`).
 * `[keys]` in `scanline.toml` stores only overrides keyed by action id; the
 * defaults mirror the bindings the terminal screen has always used (`mod`
 * is Command on Apple platforms, Control elsewhere). Recording in the
 * settings page produces `nsh/keymap`'s canonical `ctrl+alt+shift+cmd+<key>`
 * text; normalization keeps every accepted spelling in that canonical order.
 */

export type ShortcutActionId =
  | "new-tab"
  | "split-right"
  | "split-down"
  | "close-pane"
  | "search"
  | "palette"
  | "agent-pane";

export interface ShortcutDef {
  id: ShortcutActionId;
  /** Keystroke as `nsh/keymap` writes it; `mod` follows the platform. */
  defaultKey: string;
  /** Translation key of the action name. */
  titleKey: string;
}

export const SHORTCUT_DEFS: readonly ShortcutDef[] = [
  { id: "new-tab", defaultKey: "mod+t", titleKey: "palette.cmd.newTab" },
  { id: "split-right", defaultKey: "mod+\\", titleKey: "palette.cmd.splitRight" },
  { id: "split-down", defaultKey: "mod+shift+\\", titleKey: "palette.cmd.splitDown" },
  { id: "close-pane", defaultKey: "mod+w", titleKey: "tabs.closePane" },
  { id: "search", defaultKey: "mod+f", titleKey: "palette.cmd.search" },
  { id: "palette", defaultKey: "mod+k", titleKey: "shortcuts.palette" },
  { id: "agent-pane", defaultKey: "mod+shift+a", titleKey: "palette.cmd.agentPane" },
];

export const SHORTCUT_ACTION_IDS: readonly ShortcutActionId[] = SHORTCUT_DEFS.map(
  (def) => def.id,
);

export function isShortcutActionId(value: string): value is ShortcutActionId {
  return (SHORTCUT_ACTION_IDS as readonly string[]).includes(value);
}

export function defaultShortcuts(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const def of SHORTCUT_DEFS) out[def.id] = def.defaultKey;
  return out;
}

export function shortcutTitleKey(id: ShortcutActionId): string {
  return SHORTCUT_DEFS.find((def) => def.id === id)?.titleKey ?? id;
}

const MODIFIER_ALIASES: Readonly<Record<string, string>> = {
  mod: "mod",
  cmdorctrl: "mod",
  cmd: "cmd",
  command: "cmd",
  meta: "cmd",
  super: "cmd",
  win: "cmd",
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  opt: "alt",
  shift: "shift",
};

const NAMED_KEYS: Readonly<Record<string, string>> = {
  plus: "=",
  minus: "-",
  space: "space",
  enter: "enter",
  escape: "escape",
  tab: "tab",
  backspace: "backspace",
  delete: "delete",
  insert: "insert",
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  home: "home",
  end: "end",
  pageup: "pageup",
  pagedown: "pagedown",
};

const MODIFIER_ORDER = ["ctrl", "alt", "shift", "cmd", "mod"] as const;

export type KeystrokeResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

function parseKey(raw: string): string | null {
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(raw)) return raw;
  const named = NAMED_KEYS[raw];
  if (named !== undefined) return named;
  if (raw.length === 1 && /^[a-z0-9`\-=\[\]\\;',./]$/.test(raw)) return raw;
  return null;
}

/**
 * Validates and canonicalizes a keystroke for a global shortcut. Requires a
 * non-Shift modifier: a bare key or Shift+key would hijack typing.
 */
export function validateKeystroke(raw: string): KeystrokeResult {
  if (typeof raw !== "string") return { ok: false, error: "expected a shortcut string" };
  const text = raw.trim();
  if (text.length === 0) return { ok: false, error: "shortcut is empty" };
  if (text.length > 64) return { ok: false, error: "shortcut is too long" };
  if (/\s/.test(text)) return { ok: false, error: "shortcut must not contain spaces" };
  const parts = text.toLowerCase().split("+");
  // A trailing `+` is the plus key itself (`mod+plus` is preferred; accept `mod++`).
  if (parts.length > 1 && parts[parts.length - 1] === "") {
    parts.pop();
    parts.push("plus");
  }
  if (parts.length < 2) {
    return { ok: false, error: "shortcut needs a modifier and a key" };
  }
  const keyRaw = parts[parts.length - 1]!;
  const key = parseKey(keyRaw);
  if (key === null) {
    return { ok: false, error: `unknown key ${JSON.stringify(keyRaw)}` };
  }
  const mods = new Set<string>();
  for (const token of parts.slice(0, -1)) {
    const mod = MODIFIER_ALIASES[token];
    if (mod === undefined) {
      return { ok: false, error: `unknown modifier ${JSON.stringify(token)}` };
    }
    if (mods.has(mod)) {
      return { ok: false, error: `duplicate modifier ${mod}` };
    }
    mods.add(mod);
  }
  if (mods.has("mod") && (mods.has("ctrl") || mods.has("cmd"))) {
    return { ok: false, error: "mod cannot be combined with ctrl or cmd" };
  }
  if (!mods.has("ctrl") && !mods.has("alt") && !mods.has("cmd") && !mods.has("mod")) {
    return { ok: false, error: "shortcut needs Ctrl, Alt, Cmd or Mod" };
  }
  const ordered = MODIFIER_ORDER.filter((mod) => mods.has(mod));
  return { ok: true, value: [...ordered, key].join("+") };
}

/** Canonical keystroke text, or `null` when the value is not valid. */
export function normalizeKeystroke(raw: string): string | null {
  const result = validateKeystroke(raw);
  return result.ok ? result.value : null;
}

/** Shortcuts the platform keeps for itself (`Keystroke::reserved`). */
export function isReservedKeystroke(canonical: string, appleKeys: boolean): string | null {
  const parts = canonical.split("+");
  const key = parts[parts.length - 1]!;
  const mods = new Set(parts.slice(0, -1));
  const only = (ctrl: boolean, alt: boolean, cmd: boolean) =>
    mods.size === (Number(ctrl) + Number(alt) + Number(cmd)) &&
    mods.has("ctrl") === ctrl &&
    mods.has("alt") === alt &&
    mods.has("cmd") === cmd;
  if (appleKeys) {
    if (key === "q" && only(false, false, true)) return "it quits the app";
    if (key === "h" && only(false, false, true)) return "it hides the app";
    if (key === "h" && only(false, true, true)) return "it hides the other apps";
    if (key === "m" && only(false, false, true)) return "it minimizes the window";
    if (key === "f" && only(true, false, true)) return "it toggles full screen";
    return null;
  }
  if (key === "q" && only(true, false, false)) return "it quits the app";
  if (key === "f4" && only(false, true, false)) return "it closes the window";
  if (key === "f11" && only(false, false, false)) return "it toggles full screen";
  return null;
}

/**
 * Comparison key: `mod` follows the platform so `mod+k` and `ctrl+k` collide
 * on Linux/Windows and `mod+k` and `cmd+k` collide on Apple platforms.
 */
export function keystrokeSignature(canonical: string, appleKeys: boolean): string {
  const parts = canonical.split("+");
  const key = parts[parts.length - 1]!;
  const mods = new Set<string>();
  for (const mod of parts.slice(0, -1)) {
    if (mod === "mod") mods.add(appleKeys ? "cmd" : "ctrl");
    else mods.add(mod);
  }
  const ordered = ["ctrl", "alt", "shift", "cmd"].filter((mod) => mods.has(mod));
  return [...ordered, key].join("+");
}

/** The keystroke an action resolves to: override when valid, else default. */
export function resolveShortcut(
  shortcuts: Readonly<Record<string, string>>,
  id: ShortcutActionId,
): string {
  const override = shortcuts[id];
  if (typeof override === "string") {
    const normalized = normalizeKeystroke(override);
    if (normalized !== null) return normalized;
  }
  return SHORTCUT_DEFS.find((def) => def.id === id)?.defaultKey ?? "";
}

/** The resolved table of every action. */
export function resolvedShortcuts(
  shortcuts: Readonly<Record<string, string>>,
): Record<ShortcutActionId, string> {
  const out = {} as Record<ShortcutActionId, string>;
  for (const def of SHORTCUT_DEFS) out[def.id] = resolveShortcut(shortcuts, def.id);
  return out;
}

/**
 * The action whose resolved shortcut collides with `keystroke` for `id`, if
 * any. `keystroke` need not be saved yet.
 */
export function shortcutConflict(
  shortcuts: Readonly<Record<string, string>>,
  id: ShortcutActionId,
  keystroke: string,
  appleKeys: boolean,
): ShortcutActionId | null {
  const canonical = normalizeKeystroke(keystroke);
  if (canonical === null) return null;
  const signature = keystrokeSignature(canonical, appleKeys);
  for (const def of SHORTCUT_DEFS) {
    if (def.id === id) continue;
    const other = resolveShortcut(shortcuts, def.id);
    const otherCanonical = normalizeKeystroke(other);
    if (otherCanonical === null) continue;
    if (keystrokeSignature(otherCanonical, appleKeys) === signature) return def.id;
  }
  return null;
}

/**
 * Finds a collision in the resolved shortcut table (overrides over defaults),
 * used by the file parser and the writer: returns the colliding action pair,
 * the later one in `SHORTCUT_DEFS` order being `second`.
 */
export function findResolvedConflict(
  shortcuts: Readonly<Record<string, string>>,
  appleKeys: boolean,
): { first: ShortcutActionId; second: ShortcutActionId } | null {
  const resolved = resolvedShortcuts(shortcuts);
  const seen = new Map<string, ShortcutActionId>();
  for (const def of SHORTCUT_DEFS) {
    const canonical = normalizeKeystroke(resolved[def.id]);
    if (canonical === null) continue;
    const signature = keystrokeSignature(canonical, appleKeys);
    const prior = seen.get(signature);
    if (prior !== undefined) return { first: prior, second: def.id };
    seen.set(signature, def.id);
  }
  return null;
}
