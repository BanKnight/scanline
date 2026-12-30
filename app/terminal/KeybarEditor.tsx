import { Button as BaseButton } from "nsh/base";
import { cleanup, computed, Scroll, signal, Text, View, type Accessor } from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import {
  DEFAULT_KEYBAR_CONFIG,
  KEYBAR_KEY_IDS,
  KEYBAR_MAX_KEYS,
  VI_KEYBAR_KEYS,
  keybarPresetFor,
  type AppConfig,
  type KeybarKeyId,
  type KeybarPreset,
} from "../settings/config";
import { Icon } from "../ui/Icon";
import { TOUCH_KEY_DEFS, touchKeysFor, type TouchKeyDef } from "./MobileKeyBar";
import { sanitizeInlineText } from "./safeText";
import type { TerminalWorkspace } from "./workspace";

const PRESET_TITLE: Record<KeybarPreset, TranslationKey> = {
  default: "keybar.presetDefault",
  vi: "keybar.presetVi",
  custom: "keybar.presetCustom",
};

const KEY_DESC: Record<KeybarKeyId, TranslationKey> = {
  esc: "keybar.desc.esc",
  ctrl: "keybar.desc.ctrl",
  tab: "keybar.desc.tab",
  left: "keybar.desc.left",
  up: "keybar.desc.up",
  down: "keybar.desc.down",
  right: "keybar.desc.right",
  minus: "keybar.desc.minus",
  pipe: "keybar.desc.pipe",
  h: "keybar.desc.h",
  j: "keybar.desc.j",
  k: "keybar.desc.k",
  l: "keybar.desc.l",
  colon: "keybar.desc.colon",
  slash: "keybar.desc.slash",
  home: "keybar.desc.home",
  end: "keybar.desc.end",
  pgup: "keybar.desc.pgup",
  pgdn: "keybar.desc.pgdn",
};

const PRESETS: readonly KeybarPreset[] = ["default", "vi", "custom"];

function keyDefFor(id: KeybarKeyId): TouchKeyDef {
  return TOUCH_KEY_DEFS.find((key) => key.id === id) ?? TOUCH_KEY_DEFS[0]!;
}

export interface KeybarEditorProps {
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
}

/**
 * Mobile key set editor push page (design spec §7.6,
 * `keybar-editor-mobile.html`): presets (default / vi / custom), a live
 * preview bar, the ordered key rows (remove, drag to reorder) and a symbol
 * panel for adding keys up to `KEYBAR_MAX_KEYS`. Saving writes only the
 * `[keybar]` table through `workspace.saveKeybar` (`saveKeybarConfig`).
 */
export function KeybarEditor(props: KeybarEditorProps) {
  const initial = props.config().keybar.keys;
  const initialKeys: KeybarKeyId[] =
    initial.length > 0 ? [...initial] : [...DEFAULT_KEYBAR_CONFIG.keys];
  const preset = signal<KeybarPreset>(keybarPresetFor(initialKeys));
  const keys = signal<KeybarKeyId[]>(initialKeys);
  const addOpen = signal(false);
  const saveState = signal<"idle" | "saving" | "saved">("idle");
  const saveError = signal("");
  let alive = true;
  cleanup(() => {
    alive = false;
  });

  const markEdited = () => {
    if (saveState() !== "idle") saveState.set("idle");
    if (saveError() !== "") saveError.set("");
  };

  const choosePreset = (next: KeybarPreset) => {
    if (next === "default") keys.set([...DEFAULT_KEYBAR_CONFIG.keys]);
    else if (next === "vi") keys.set([...VI_KEYBAR_KEYS]);
    // Custom keeps the current order so the user can edit it slot by slot.
    preset.set(next);
    addOpen.set(false);
    markEdited();
  };

  const removeKey = (id: KeybarKeyId) => {
    const current = keys();
    if (current.length <= 1) return;
    const next = current.filter((key) => key !== id);
    keys.set(next);
    preset.set(keybarPresetFor(next));
    markEdited();
  };

  const addKey = (id: KeybarKeyId) => {
    const current = keys();
    if (current.length >= KEYBAR_MAX_KEYS || current.includes(id)) return;
    const next = [...current, id];
    keys.set(next);
    preset.set(keybarPresetFor(next));
    addOpen.set(false);
    markEdited();
  };

  const moveKey = (from: KeybarKeyId, to: KeybarKeyId) => {
    const current = keys();
    if (from === to) return;
    const fromIndex = current.indexOf(from);
    const toIndex = current.indexOf(to);
    if (fromIndex < 0 || toIndex < 0) return;
    const next = current.filter((key) => key !== from);
    const target = next.indexOf(to);
    if (target < 0) return;
    // Dropping onto a later row places the dragged key after it (so the last
    // slot is reachable); dropping onto an earlier row places it before it.
    next.splice(fromIndex < toIndex ? target + 1 : target, 0, from);
    keys.set(next);
    preset.set(keybarPresetFor(next));
    markEdited();
  };

  const previewKeys = computed(() => touchKeysFor(keys()));
  const atLimit = computed(() => keys().length >= KEYBAR_MAX_KEYS);
  const available = computed(() =>
    KEYBAR_KEY_IDS.filter((id) => !keys().includes(id)),
  );

  const save = async () => {
    if (saveState() === "saving") return;
    saveState.set("saving");
    saveError.set("");
    const result = await props.workspace.saveKeybar({
      visible: props.config().keybar.visible,
      keys: [...keys()],
    });
    if (!alive) return;
    if (result.ok) {
      saveState.set("saved");
      return;
    }
    saveState.set("idle");
    const detail = sanitizeInlineText(result.error ?? "").trim().slice(0, 200);
    saveError.set(
      t("keybar.saveFailed", { error: detail.length > 0 ? detail : "unknown" }),
    );
  };

  return (
    <View
      class="absolute inset-0 flex-col bg-base"
      style={{ zIndex: 2 }}
      testID="keybar-editor"
    >
      <Scroll
        class="flex-1 min-h-0"
        contentClass="flex-col gap-2.5 px-3.5 py-3"
        testID="keybar-editor-body"
      >
        <Text
          class="text-(length:--text-callout) font-semibold text-ink-title"
          testID="keybar-preset-label"
        >
          {t("keybar.preset")}
        </Text>
        <View
          class="flex-row rounded-(--r-seg) border border-sep bg-card p-0.5"
          role="tablist"
          accessibilityLabel={t("keybar.preset")}
          testID="keybar-presets"
        >
          <Each of={PRESETS} key={(item) => item}>
            {(item) => (
              <BaseButton
                role="tab"
                selected={preset() === item()}
                accessibilityLabel={t(PRESET_TITLE[item()])}
                onPress={() => choosePreset(item())}
                testID={`keybar-preset-${item()}`}
                class={`min-h-[44px] flex-1 flex-row items-center justify-center rounded-[8px] text-(length:--text-caption) font-semibold transition-[background-color,color] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none ${
                  preset() === item()
                    ? "bg-brand-tint text-brand"
                    : "text-ink-2 hover:bg-tint"
                }`}
              >
                <Text
                  class={`text-(length:--text-caption) font-semibold ${
                    preset() === item() ? "text-brand" : "text-ink-2"
                  }`}
                >
                  {t(PRESET_TITLE[item()])}
                </Text>
              </BaseButton>
            )}
          </Each>
        </View>

        <Text
          class="text-(length:--text-callout) font-semibold text-ink-title"
          testID="keybar-preview-label"
        >
          {t("keybar.preview")}
        </Text>
        <Scroll
          horizontal
          class="h-(--keybar-h) shrink-0 rounded-[9px] border border-sep bg-card"
          contentClass="flex-row items-center gap-1 px-2"
          scrollbar={false}
          testID="keybar-preview-scroll"
        >
          <View
            class="flex-row items-center gap-1"
            testID="keybar-preview"
            accessibilityLabel={t("keybar.preview")}
          >
            <Each of={previewKeys()} key={(key) => key.id}>
              {(key) => (
                <PreviewCap keyRef={key} />
              )}
            </Each>
          </View>
        </Scroll>

        <Text
          class="text-(length:--text-callout) font-semibold text-ink-title"
          testID="keybar-keys-label"
        >
          {t("keybar.keys")}
        </Text>
        <View class="flex-col gap-2" testID="keybar-rows">
          <Each of={keys()} key={(id) => id}>
            {(id) => (
              <KeybarRow
                id={id}
                canRemove={keys().length > 1}
                onRemove={removeKey}
                onDropKey={moveKey}
              />
            )}
          </Each>
          <BaseButton
            disabled={atLimit()}
            onPress={() => addOpen.update((open) => !open)}
            testID="keybar-add"
            accessibilityLabel={
              atLimit()
                ? t("keybar.addLimit", { max: KEYBAR_MAX_KEYS })
                : t("keybar.add")
            }
            class={`min-h-[44px] flex-row items-center gap-2 rounded-(--r-seg) border border-dashed px-2.5 py-2 text-left transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 motion-reduce:transition-none ${
              atLimit()
                ? "border-sep bg-transparent"
                : "border-sep-strong bg-transparent hover:bg-tint active:bg-fill-search"
            }`}
          >
            <Icon name="plus" size={16} tone={atLimit() ? "ink-3" : "primary"} />
            <View class="min-w-0 flex-1 flex-col gap-0.5">
              <Text
                class={`text-(length:--text-caption) font-semibold ${
                  atLimit() ? "text-ink-3" : "text-primary"
                }`}
              >
                {atLimit()
                  ? t("keybar.addLimit", { max: KEYBAR_MAX_KEYS })
                  : t("keybar.add")}
              </Text>
              <Text class="text-(length:--text-caption) text-ink-3">
                {t("keybar.addHint", { max: KEYBAR_MAX_KEYS })}
              </Text>
            </View>
          </BaseButton>
          <If when={addOpen() && !atLimit()}>
            <View
              class="flex-col gap-1.5 rounded-(--r-seg) border border-sep bg-card p-2"
              testID="keybar-add-panel"
            >
              <Text class="text-(length:--text-micro) font-semibold text-ink-3">
                {t("keybar.addPanel")}
              </Text>
              <View class="flex-row flex-wrap gap-1.5">
                <Each of={available()} key={(id) => id}>
                  {(id) => (
                    <BaseButton
                      accessibilityLabel={t(keyDefFor(id()).labelKey)}
                      onPress={() => addKey(id())}
                      testID={`keybar-add-${id()}`}
                      class="min-h-[44px] min-w-[44px] flex-row items-center justify-center rounded-[7px] border border-sep bg-fill-input px-2.5 font-mono hover:bg-tint active:bg-fill-search focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-[120ms] motion-reduce:transition-none"
                    >
                      <Text class="font-mono text-(length:--text-caption) font-semibold text-ink-1">
                        {t(keyDefFor(id()).labelKey)}
                      </Text>
                    </BaseButton>
                  )}
                </Each>
              </View>
            </View>
          </If>
        </View>
      </Scroll>
      <View class="shrink-0 flex-col gap-1.5 border-t border-sep bg-elevated px-3.5 py-3">
        <If when={saveError() !== ""}>
          <Text
            class="text-(length:--text-caption) text-danger-text"
            testID="keybar-save-error"
          >
            {saveError()}
          </Text>
        </If>
        <If when={saveState() === "saved"}>
          <View class="flex-row items-center gap-1.5" testID="keybar-save-status">
            <Icon name="check" size={14} tone="success" />
            <Text class="text-(length:--text-caption) font-semibold text-success-text">
              {t("keybar.saved")}
            </Text>
          </View>
        </If>
        <BaseButton
          disabled={saveState() === "saving"}
          busy={saveState() === "saving"}
          accessibilityLabel={t("keybar.save")}
          onPress={() => {
            void save();
          }}
          testID="keybar-save"
          class="min-h-[44px] flex-row items-center justify-center gap-2 rounded-(--r-seg) bg-primary px-3 hover:opacity-90 active:opacity-80 focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 transition-opacity duration-[120ms] motion-reduce:transition-none"
        >
          <Icon name="check" size={16} tone="on-accent" />
          <Text class="text-(length:--text-subhead) font-semibold text-on-accent">
            {saveState() === "saving" ? t("keybar.saving") : t("keybar.save")}
          </Text>
        </BaseButton>
      </View>
    </View>
  );
}

interface PreviewCapProps {
  keyRef: Accessor<TouchKeyDef>;
}

function PreviewCap(props: PreviewCapProps) {
  const active = () => props.keyRef().id === "ctrl";
  return (
    <View
      testID={`keybar-preview-${props.keyRef().id}`}
      accessibilityElementsHidden
      class={`h-(--keycap-h) w-(--keycap-w) shrink-0 flex-row items-center justify-center rounded-[7px] font-mono ${
        active() ? "bg-brand-tint text-brand" : "bg-fill-input text-ink-2"
      }`}
    >
      <If when={props.keyRef().label !== undefined}>
        <Text
          class={`text-(length:--text-tab-label) font-semibold ${
            active() ? "text-brand" : "text-ink-2"
          }`}
        >
          {props.keyRef().label ?? ""}
        </Text>
      </If>
      <If when={props.keyRef().icon}>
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

interface KeybarRowProps {
  id: Accessor<KeybarKeyId>;
  canRemove: boolean;
  onRemove: (id: KeybarKeyId) => void;
  onDropKey: (from: KeybarKeyId, to: KeybarKeyId) => void;
}

function KeybarRow(props: KeybarRowProps) {
  const def = computed(() => keyDefFor(props.id()));
  return (
    <View
      testID={`keybar-row-${props.id()}`}
      dragValue={props.id()}
      canDrop={(value) =>
        typeof value === "string" &&
        value !== props.id() &&
        KEYBAR_KEY_IDS.includes(value as KeybarKeyId)
      }
      onDrop={(event) => {
        if (typeof event.value === "string") {
          props.onDropKey(event.value as KeybarKeyId, props.id());
        }
      }}
      class="flex-row items-center gap-2.5 rounded-[10px] border border-sep bg-card px-2.5 py-2"
    >
      <View class="w-[52px] shrink-0 flex-row items-center">
        <If when={def().label !== undefined}>
          <Text class="font-mono text-(length:--text-caption) font-semibold text-ink-1">
            {def().label ?? ""}
          </Text>
        </If>
        <If when={def().icon}>
          {(name) => <Icon name={name()} size={14} tone="ink-1" />}
        </If>
      </View>
      <Text
        class="min-w-0 flex-1 text-(length:--text-caption) text-ink-3"
        testID={`keybar-desc-${props.id()}`}
      >
        {t(KEY_DESC[props.id()])}
      </Text>
      <BaseButton
        disabled={!props.canRemove}
        accessibilityLabel={t("keybar.removeKey", {
          key: t(def().labelKey),
        })}
        onPress={() => props.onRemove(props.id())}
        testID={`keybar-remove-${props.id()}`}
        class="size-11 shrink-0 flex-row items-center justify-center rounded-(--r-seg) hover:bg-tint active:bg-fill-search disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-[120ms] motion-reduce:transition-none"
      >
        <Icon name="close" size={14} tone="ink-3" />
      </BaseButton>
    </View>
  );
}
