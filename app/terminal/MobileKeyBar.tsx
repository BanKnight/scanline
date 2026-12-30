import { computed, signal, Text, View, type Accessor } from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import type { AppConfig, KeybarKeyId } from "../settings/config";
import { Icon, type IconName } from "../ui/Icon";
import type { TerminalWorkspace } from "./workspace";

/** One key cap in the mobile touch key bar (design spec §7.6). */
export type TouchKeyId = KeybarKeyId;

export interface TouchKeyDef {
  id: TouchKeyId;
  /** Text key cap; arrows use an SVG icon instead. */
  label?: string;
  icon?: IconName;
  labelKey: TranslationKey;
  bytes: string;
  /** Bytes sent when the sticky Ctrl modifier is armed. */
  ctrlBytes: string;
}

/**
 * Default key set (Termux-style): the modifiers, arrows and common symbols a
 * soft keyboard lacks. The bar is fixed geometry (34px, 33×26 key caps).
 */
export const TOUCH_KEYS: readonly TouchKeyDef[] = [
  { id: "esc", label: "Esc", labelKey: "keybar.esc", bytes: "\x1b", ctrlBytes: "\x1b" },
  { id: "ctrl", label: "Ctrl", labelKey: "keybar.ctrl", bytes: "", ctrlBytes: "" },
  { id: "tab", label: "Tab", labelKey: "keybar.tab", bytes: "\t", ctrlBytes: "\t" },
  {
    id: "left",
    icon: "chevron-left",
    labelKey: "keybar.left",
    bytes: "\x1b[D",
    ctrlBytes: "\x1b[1;5D",
  },
  {
    id: "up",
    icon: "chevron-up",
    labelKey: "keybar.up",
    bytes: "\x1b[A",
    ctrlBytes: "\x1b[1;5A",
  },
  {
    id: "down",
    icon: "chevron-down",
    labelKey: "keybar.down",
    bytes: "\x1b[B",
    ctrlBytes: "\x1b[1;5B",
  },
  {
    id: "right",
    icon: "chevron-right",
    labelKey: "keybar.right",
    bytes: "\x1b[C",
    ctrlBytes: "\x1b[1;5C",
  },
  { id: "minus", label: "-", labelKey: "keybar.minus", bytes: "-", ctrlBytes: "\x1f" },
  { id: "pipe", label: "|", labelKey: "keybar.pipe", bytes: "|", ctrlBytes: "\x1c" },
];

/** Extra keys outside the default set (vi preset and the editor's panel). */
export const EXTRA_TOUCH_KEYS: readonly TouchKeyDef[] = [
  { id: "h", label: "h", labelKey: "keybar.h", bytes: "h", ctrlBytes: "\x08" },
  { id: "j", label: "j", labelKey: "keybar.j", bytes: "j", ctrlBytes: "\x0a" },
  { id: "k", label: "k", labelKey: "keybar.k", bytes: "k", ctrlBytes: "\x0b" },
  { id: "l", label: "l", labelKey: "keybar.l", bytes: "l", ctrlBytes: "\x0c" },
  { id: "colon", label: ":", labelKey: "keybar.colon", bytes: ":", ctrlBytes: ":" },
  { id: "slash", label: "/", labelKey: "keybar.slash", bytes: "/", ctrlBytes: "\x1f" },
  { id: "home", label: "Home", labelKey: "keybar.home", bytes: "\x1b[H", ctrlBytes: "\x1b[1;5H" },
  { id: "end", label: "End", labelKey: "keybar.end", bytes: "\x1b[F", ctrlBytes: "\x1b[1;5F" },
  { id: "pgup", label: "PgUp", labelKey: "keybar.pgup", bytes: "\x1b[5~", ctrlBytes: "\x1b[5;5~" },
  { id: "pgdn", label: "PgDn", labelKey: "keybar.pgdn", bytes: "\x1b[6~", ctrlBytes: "\x1b[6;5~" },
];

/** Every built-in key definition, in `KEYBAR_KEY_IDS` order. */
export const TOUCH_KEY_DEFS: readonly TouchKeyDef[] = [
  ...TOUCH_KEYS,
  ...EXTRA_TOUCH_KEYS,
];

const KEY_BY_ID = new Map<TouchKeyId, TouchKeyDef>(
  TOUCH_KEY_DEFS.map((key) => [key.id, key]),
);

/**
 * Resolves configured key ids to touch key definitions in order. Unknown ids
 * are dropped; an empty result falls back to the default key set so the bar
 * never renders empty.
 */
export function touchKeysFor(ids: readonly TouchKeyId[]): readonly TouchKeyDef[] {
  const ordered: TouchKeyDef[] = [];
  const seen = new Set<TouchKeyId>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    const def = KEY_BY_ID.get(id);
    if (def === undefined) continue;
    seen.add(id);
    ordered.push(def);
  }
  return ordered.length > 0 ? ordered : TOUCH_KEYS;
}

/**
 * The bytes a key sends; `ctrl` applies the sticky Ctrl modifier (xterm
 * modifier 5 for arrows, C0 controls for symbols). The Ctrl cap itself sends
 * nothing: it only arms/disarms the modifier.
 */
export function keybarSequence(id: TouchKeyId, ctrl: boolean): string {
  const key = KEY_BY_ID.get(id);
  if (key === undefined) return "";
  return ctrl ? key.ctrlBytes : key.bytes;
}

export interface MobileKeyBarProps {
  workspace: TerminalWorkspace;
  /** Live settings; `[keybar].keys` orders and selects key caps. */
  config: Accessor<AppConfig>;
}

/**
 * 34px touch key bar above the bottom Tab Bar (design spec §7.6): Esc, Ctrl,
 * Tab, arrows and common symbols. Taps send bytes straight to the focused
 * session without stealing input focus; Ctrl is sticky (tap to arm, the next
 * key combines, Esc or tapping Ctrl again disarms) and shows armed state.
 */
export function MobileKeyBar(props: MobileKeyBarProps) {
  const ctrlArmed = signal(false);
  const press = (id: TouchKeyId) => {
    if (id === "ctrl") {
      ctrlArmed.update((armed) => !armed);
      return;
    }
    if (ctrlArmed() && id === "esc") {
      // Esc cancels an armed modifier without sending a byte.
      ctrlArmed.set(false);
      return;
    }
    const sequence = keybarSequence(id, ctrlArmed());
    ctrlArmed.set(false);
    if (sequence.length > 0) props.workspace.sendTouchKey(sequence);
  };
  // Configured keys keep their `[keybar].keys` order; unknown ids are dropped
  // and an empty selection falls back to the default key set.
  const keys = computed<readonly TouchKeyDef[]>(() =>
    touchKeysFor(props.config().keybar.keys),
  );
  return (
    <View
      role="toolbar"
      accessibilityLabel={t("keybar.label")}
      onLongPress={() => props.workspace.openKeybarEditor("terminal")}
      class="h-(--keybar-h) shrink-0 flex-row items-center gap-1 border-t border-sep bg-card px-2"
      testID="mobile-keybar"
    >
      <Each of={keys()} key={(key) => key.id}>
        {(key) => (
          <TouchKeyCap
            key={key}
            armed={ctrlArmed}
            onPress={press}
            onLongPress={() => props.workspace.openKeybarEditor("terminal")}
          />
        )}
      </Each>
    </View>
  );
}

interface TouchKeyCapProps {
  key: Accessor<TouchKeyDef>;
  armed: Accessor<boolean>;
  onPress: (id: TouchKeyId) => void;
  onLongPress: () => void;
}

function TouchKeyCap(props: TouchKeyCapProps) {
  const isCtrl = () => props.key().id === "ctrl";
  const active = () => isCtrl() && props.armed();
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={t(props.key().labelKey)}
      accessibilityState={{ selected: active() }}
      onPress={() => props.onPress(props.key().id)}
      onLongPress={props.onLongPress}
      testID={`mobile-key-${props.key().id}`}
      class={`h-(--keycap-h) w-(--keycap-w) shrink-0 flex-row items-center justify-center rounded-[7px] font-mono transition-[background-color,color,border-color,transform] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${
        active()
          ? "border border-brand/45 bg-brand-tint text-brand"
          : "border border-transparent bg-fill-input text-ink-2 hover:bg-tint"
      }`}
    >
      <If when={props.key().label !== undefined}>
        <Text
          class={`text-(length:--text-tab-label) font-semibold ${active() ? "text-brand" : "text-ink-2"}`}
        >
          {props.key().label ?? ""}
        </Text>
      </If>
      <If when={props.key().icon}>
        {(name) => (
          <Icon
            name={name()}
            size={14}
            tone={active() ? "brand" : "ink-2"}
          />
        )}
      </If>
    </View>
  );
}
