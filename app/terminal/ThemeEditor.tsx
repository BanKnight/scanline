import {
  computed,
  horizontalSizeClass,
  keymap,
  Scroll,
  signal,
  Text,
  token,
  View,
  type Tokens,
} from "nsh";
import { t } from "nsh/i18n";

import { THEME_ACCENTS, type ThemeAccent } from "../kernel/registry";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Select } from "../ui/Select";
import { TextField } from "../ui/TextField";
import { scanlineOverlayGradient } from "./crt";
import { normalizeThemeHex } from "./themeImport";
import {
  MAX_CUSTOM_THEMES,
  type ThemeEditorSeed,
} from "./themeStorage";
import type {
  CustomThemeSaveError,
  TerminalWorkspace,
} from "./workspace";

/** One ANSI color slot in the editor grid (ANSI 0 is the background field). */
const ANSI_LEFT = [1, 2, 3, 4, 5, 6, 7] as const;
const ANSI_RIGHT = [8, 9, 10, 11, 12, 13, 14, 15] as const;
const ANSI_ALL = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
] as const;
const ANSI_SWATCHES = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
] as const;
const CURSOR_SLOTS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
] as const;
const BASE_ANSI_TOKENS = [
  "ansi-0",
  "ansi-1",
  "ansi-2",
  "ansi-3",
  "ansi-4",
  "ansi-5",
  "ansi-6",
  "ansi-7",
  "ansi-8",
  "ansi-9",
  "ansi-10",
  "ansi-11",
  "ansi-12",
  "ansi-13",
  "ansi-14",
  "ansi-15",
] as const;

/** Fixed terminal output colors for the 256-color / truecolor passthrough
 * sample lines: these are program output values and never theme tokens. */
const SAMPLE_256_COLORS = ["#FF5F87", "#87D787", "#5FAFFF"] as const;
const SAMPLE_TRUECOLOR = "#3BA7FF";

export interface ThemeEditorOverlayProps {
  workspace: TerminalWorkspace;
  seed: ThemeEditorSeed;
  onClose: () => void;
  /** Called after a newly created theme is saved (to apply it). */
  onSaved?: (id: string) => void;
  onDeleted: (id: string) => void;
}

/** Reads a theme token as `#RRGGBB` (tokens report `#rrggbbaa`). */
function themeTokenHex(name: keyof Tokens): string {
  const raw = String(token(name));
  const normalized = normalizeThemeHex(raw);
  if (normalized !== null) return normalized;
  if (/^#[0-9A-Fa-f]{8}$/.test(raw)) return `#${raw.slice(1, 7).toUpperCase()}`;
  return String(token("term")).slice(0, 7).toUpperCase();
}

/** Seeds a new custom theme from the active palette (base tokens fallback). */
export function newCustomThemeSeed(
  workspace: TerminalWorkspace,
  currentThemeId: string,
): ThemeEditorSeed {
  const info = workspace.themeInfo(currentThemeId);
  const palette = info?.palette;
  const background = palette?.background ?? themeTokenHex("term");
  const ansi =
    palette !== undefined
      ? [...palette.ansi]
      : BASE_ANSI_TOKENS.map((name) => themeTokenHex(name));
  // Keep ANSI 0 pinned to the background seed even if the two tokens differ
  // between the interface and terminal palettes.
  ansi[0] = background;
  return {
    mode: "create",
    id: "",
    label: t("settings.themeCustomName"),
    accent: "brand",
    cursorSlot: 2,
    background,
    ansi,
  };
}

function ColorField(props: {
  label: string;
  value: string;
  testID: string;
  size: "md" | "lg";
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const swatch = computed(
    () => normalizeThemeHex(props.value) ?? token("fill-search"),
  );
  return (
    <View class="flex-row items-center gap-2" testID={`${props.testID}-row`}>
      <Text class="w-[76px] shrink-0 truncate text-(length:--text-caption) text-ink-2">
        {props.label}
      </Text>
      <View
        class="h-[18px] w-[18px] shrink-0 rounded-[4px] border border-sep-strong"
        style={{ backgroundColor: swatch() }}
      />
      <TextField
        value={props.value}
        accessibilityLabel={props.label}
        maxLength={7}
        size={props.size}
        onChange={props.onChange}
        onSubmit={props.onSubmit}
        testID={props.testID}
        class="min-w-0 flex-1"
      />
    </View>
  );
}

/**
 * Theme editor overlay: edits a custom palette (name, 16 ANSI colors where
 * slot 0 follows the background, accent tint and cursor slot) with a live
 * terminal-style preview. Saves through the public theme registry and the
 * bounded local theme store; deletion requires an inline confirmation.
 */
export function ThemeEditorOverlay(props: ThemeEditorOverlayProps) {
  const workspace = props.workspace;
  const seed = props.seed;
  const isEdit = seed.mode === "edit";
  const isImport = seed.mode === "import";
  const compact = computed(() => horizontalSizeClass() === "compact");
  const fieldSize = computed<"md" | "lg">(() =>
    compact() ? "lg" : "md",
  );
  const label = signal(seed.label);
  const background = signal(seed.background);
  const ansi = signal<string[]>([...seed.ansi]);
  const accent = signal<ThemeAccent>(seed.accent);
  const cursorSlot = signal(seed.cursorSlot);
  const error = signal<"" | CustomThemeSaveError>("");
  const confirmDelete = workspace.themeEditorConfirmDelete;
  const title = computed(() =>
    t(
      isEdit
        ? "settings.themeEditorTitleEdit"
        : isImport
          ? "settings.themeEditorTitleImport"
          : "settings.themeEditorTitleCreate",
    ),
  );
  const errorText = computed(() => {
    switch (error()) {
      case "label":
        return t("settings.themeErrorName");
      case "palette":
        return t("settings.themeErrorColor");
      case "cursor":
        return t("settings.themeErrorCursor");
      case "accent":
        return t("settings.themeErrorAccent");
      case "limit":
        return t("settings.themeErrorLimit", { max: String(MAX_CUSTOM_THEMES) });
      case "missing":
        return t("settings.themeErrorMissing");
      case "rejected":
        return t("settings.themeErrorRejected");
      default:
        return "";
    }
  });
  const accentOptions = computed(() => [
    { value: "brand", title: t("settings.themeAccentBrand") },
    { value: "warning", title: t("settings.themeAccentWarning") },
    { value: "primary", title: t("settings.themeAccentPrimary") },
  ]);
  const cursorOptions = computed(() =>
    CURSOR_SLOTS.map((slot) => ({
      value: String(slot),
      title: t("settings.themeCursorSlotOption", { slot }),
    })),
  );
  const swatch = (index: number) =>
    normalizeThemeHex(ansi()[index] ?? "") ?? token("fill-search");
  const previewBackground = () =>
    normalizeThemeHex(background()) ?? token("term");
  const accentColor = computed(() =>
    themeTokenHex(
      accent() === "brand"
        ? "brand"
        : accent() === "warning"
          ? "warning"
          : "primary",
    ),
  );

  keymap.bind(
    "escape",
    () => {
      if (confirmDelete()) {
        confirmDelete.set(false);
        return;
      }
      props.onClose();
    },
    { when: "always", overFocused: true },
  );

  const clearError = () => {
    if (error() !== "") error.set("");
  };
  const setBackground = (value: string) => {
    background.set(value);
    ansi.update((current) => {
      const next = [...current];
      next[0] = value;
      return next;
    });
    clearError();
  };
  const setColor = (index: number, value: string) => {
    ansi.update((current) => {
      const next = [...current];
      next[index] = value;
      return next;
    });
    clearError();
  };
  const save = () => {
    const cleanLabel = label().trim();
    if (cleanLabel.length === 0) {
      error.set("label");
      return;
    }
    const backgroundHex = normalizeThemeHex(background());
    const colors: string[] = [];
    for (const raw of ansi()) {
      const color = normalizeThemeHex(raw);
      if (color === null) {
        error.set("palette");
        return;
      }
      colors.push(color);
    }
    if (backgroundHex === null) {
      error.set("palette");
      return;
    }
    // ANSI 0 always equals the terminal background (term == ansi-0).
    colors[0] = backgroundHex;
    const result = workspace.saveCustomTheme({
      ...(isEdit ? { id: seed.id } : {}),
      label: cleanLabel,
      accent: accent(),
      cursorSlot: cursorSlot(),
      background: backgroundHex,
      ansi: colors,
    });
    if (!result.ok) {
      error.set(result.error);
      return;
    }
    if (!isEdit) props.onSaved?.(result.id);
    props.onClose();
  };
  const remove = () => {
    if (!workspace.removeCustomTheme(seed.id)) {
      error.set("missing");
      return;
    }
    confirmDelete.set(false);
    props.onDeleted(seed.id);
    props.onClose();
  };

  return (
    <View
      class="absolute inset-0 items-center px-3 pt-[72px] pb-3"
      testID="theme-editor-overlay"
      style={{ zIndex: 25 }}
    >
      <View
        class="absolute inset-0"
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="dialog"
        accessibilityLabel={title()}
        class={`${compact() ? "w-full h-full" : "w-[620px] max-h-full"} max-w-full flex-col overflow-hidden rounded-(--r-btn) border border-sep bg-elevated`}
        style={{ boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5)" }}
        testID="theme-editor"
      >
        <View class="shrink-0 flex-row items-center gap-2 border-b border-sep-row px-4 py-3">
          <Icon name="palette" size={16} tone="brand" />
          <Text
            class="min-w-0 flex-1 text-(length:--text-subhead) font-semibold text-ink-1"
            testID="theme-editor-title"
          >
            {title()}
          </Text>
          <IconButton
            icon="close"
            label={t("settings.themeEditorClose")}
            size="sm"
            onPress={() => props.onClose()}
            testID="theme-editor-close"
          />
        </View>
        <Scroll
          class={compact() ? "min-h-0 flex-1" : "min-h-0 flex-initial"}
          contentClass="flex-col gap-3 p-4"
          testID="theme-editor-body"
        >
          <View class="flex-col gap-1">
            <Text class="text-(length:--text-micro) font-semibold text-ink-3">
              {t("settings.themePreview")}
            </Text>
            <View
              class="relative overflow-hidden rounded-(--r-seg) border border-sep p-3"
              style={{ backgroundColor: previewBackground() }}
              testID="theme-editor-preview"
            >
              <View class="flex-col gap-1">
                <View class="flex-row items-center gap-1">
                  <Text
                    class="font-mono text-(length:--text-caption)"
                    style={{ color: accentColor() }}
                  >
                    {"user@scanline:~$"}
                  </Text>
                  <Text class="font-mono text-(length:--text-caption) text-term-ink-2">
                    ls --color
                  </Text>
                  <View
                    class="h-[14px] w-[8px] rounded-[2px]"
                    style={{ backgroundColor: swatch(cursorSlot()) }}
                    testID="theme-editor-cursor-preview"
                  />
                </View>
                <View class="flex-row gap-3">
                  <Text
                    class="font-mono text-(length:--text-micro)"
                    style={{ color: swatch(1) }}
                  >
                    error
                  </Text>
                  <Text
                    class="font-mono text-(length:--text-micro)"
                    style={{ color: swatch(3) }}
                  >
                    warning
                  </Text>
                  <Text
                    class="font-mono text-(length:--text-micro)"
                    style={{ color: swatch(4) }}
                  >
                    info
                  </Text>
                  <Text
                    class="font-mono text-(length:--text-micro)"
                    style={{ color: swatch(6) }}
                  >
                    link
                  </Text>
                </View>
                <View class="flex-row gap-2">
                  <Text
                    class="font-mono text-(length:--text-micro)"
                    style={{ color: SAMPLE_256_COLORS[0] }}
                    testID="theme-editor-preview-256"
                  >
                    {"256: #FF5F87"}
                  </Text>
                  <Text
                    class="font-mono text-(length:--text-micro)"
                    style={{ color: SAMPLE_TRUECOLOR }}
                    testID="theme-editor-preview-truecolor"
                  >
                    {"truecolor: #3BA7FF"}
                  </Text>
                </View>
                <View class="mt-1 flex-row gap-1">
                  <Each of={ANSI_SWATCHES} key={(index) => String(index)}>
                    {(index) => (
                      <View
                        class="h-[16px] w-[16px] rounded-[4px] border border-sep-strong"
                        style={{ backgroundColor: swatch(index()) }}
                        testID={`theme-editor-swatch-${index()}`}
                      />
                    )}
                  </Each>
                </View>
              </View>
              <View
                class="absolute inset-0"
                style={{ backgroundImage: scanlineOverlayGradient(token("shadow-color")) }}
              />
            </View>
          </View>

          <View class="flex-col gap-1" testID="theme-editor-name-row">
            <Text class="text-(length:--text-micro) font-semibold text-ink-3">
              {t("settings.themeName")}
            </Text>
            <TextField
              value={label()}
              accessibilityLabel={t("settings.themeName")}
              placeholder={t("settings.themeNamePlaceholder")}
              maxLength={48}
              size={fieldSize()}
              autoFocus
              onChange={(value) => {
                label.set(value);
                clearError();
              }}
              onSubmit={save}
              testID="theme-editor-name"
            />
          </View>

          <View class="flex-col gap-2">
            <Text class="text-(length:--text-micro) font-semibold text-ink-3">
              {t("settings.themeColors")}
            </Text>
            <If when={compact()}>
              <View class="flex-col gap-2">
                <ColorField
                  label={t("settings.themeBackground")}
                  value={background()}
                  size={fieldSize()}
                  onChange={setBackground}
                  onSubmit={save}
                  testID="theme-editor-color-0"
                />
                <Each of={ANSI_ALL} key={(index) => String(index)}>
                  {(index) => (
                    <ColorField
                      label={`ANSI ${index()}`}
                      value={ansi()[index()] ?? ""}
                      size={fieldSize()}
                      onChange={(value) => setColor(index(), value)}
                      onSubmit={save}
                      testID={`theme-editor-color-${index()}`}
                    />
                  )}
                </Each>
              </View>
            </If>
            <If when={!compact()}>
              <View class="flex-row gap-3">
                <View class="min-w-0 flex-1 flex-col gap-2">
                  <ColorField
                    label={t("settings.themeBackground")}
                    value={background()}
                    size={fieldSize()}
                    onChange={setBackground}
                    onSubmit={save}
                    testID="theme-editor-color-0"
                  />
                  <Each of={ANSI_LEFT} key={(index) => String(index)}>
                    {(index) => (
                      <ColorField
                        label={`ANSI ${index()}`}
                        value={ansi()[index()] ?? ""}
                        size={fieldSize()}
                        onChange={(value) => setColor(index(), value)}
                        onSubmit={save}
                        testID={`theme-editor-color-${index()}`}
                      />
                    )}
                  </Each>
                </View>
                <View class="min-w-0 flex-1 flex-col gap-2">
                  <Each of={ANSI_RIGHT} key={(index) => String(index)}>
                    {(index) => (
                      <ColorField
                        label={`ANSI ${index()}`}
                        value={ansi()[index()] ?? ""}
                        size={fieldSize()}
                        onChange={(value) => setColor(index(), value)}
                        onSubmit={save}
                        testID={`theme-editor-color-${index()}`}
                      />
                    )}
                  </Each>
                </View>
              </View>
            </If>
          </View>

          <View class="flex-row gap-3">
            <View class="min-w-0 flex-1 flex-col gap-1">
              <Text class="text-(length:--text-micro) font-semibold text-ink-3">
                {t("settings.themeAccent")}
              </Text>
              <Select
                value={accent()}
                options={accentOptions()}
                accessibilityLabel={t("settings.themeAccent")}
                size={fieldSize()}
                onChange={(value) => {
                  if (THEME_ACCENTS.includes(value as ThemeAccent)) {
                    accent.set(value as ThemeAccent);
                    clearError();
                  }
                }}
                testID="theme-editor-accent"
              />
            </View>
            <View class="min-w-0 flex-1 flex-col gap-1">
              <Text class="text-(length:--text-micro) font-semibold text-ink-3">
                {t("settings.themeCursor")}
              </Text>
              <Select
                value={String(cursorSlot())}
                options={cursorOptions()}
                accessibilityLabel={t("settings.themeCursor")}
                size={fieldSize()}
                onChange={(value) => {
                  const slot = Number(value);
                  if (Number.isInteger(slot) && slot >= 0 && slot <= 15) {
                    cursorSlot.set(slot);
                    clearError();
                  }
                }}
                testID="theme-editor-cursor"
              />
            </View>
          </View>
        </Scroll>
        <If when={error() !== ""}>
          <View
            role="alert"
            accessibilityLiveRegion="polite"
            class="shrink-0 mx-4 mb-3 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
            testID="theme-editor-error"
          >
            <Text class="text-(length:--text-caption) text-ink-1">
              {errorText()}
            </Text>
          </View>
        </If>
        <If when={confirmDelete()}>
          <View
            role="alertdialog"
            accessibilityLiveRegion="polite"
            class="shrink-0 flex-col gap-2 border-t border-danger/40 bg-danger/10 px-4 py-3"
            testID="theme-editor-delete-confirm"
          >
            <View class="flex-row items-center gap-2">
              <Icon name="warning" size={14} tone="ink-1" />
              <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-1">
                {t("settings.themeDeleteConfirm")}
              </Text>
            </View>
            <View class="flex-row gap-2.5">
              <Button
                label={t("settings.themeDeleteCancel")}
                variant="secondary"
                size="md"
                compactTouch
                onPress={() => confirmDelete.set(false)}
                testID="theme-editor-delete-cancel"
              />
              <Button
                label={t("settings.themeDeleteAction")}
                variant="danger"
                size="md"
                compactTouch
                onPress={remove}
                testID="theme-editor-delete-confirm-button"
              />
            </View>
          </View>
        </If>
        <If when={!confirmDelete()}>
          <View class="shrink-0 flex-row items-center gap-2 border-t border-sep-row px-4 py-3">
            <If when={isEdit}>
              <Button
                label={t("settings.themeDelete")}
                variant="ghost"
                size="md"
                compactTouch
                onPress={() => confirmDelete.set(true)}
                testID="theme-editor-delete"
              />
            </If>
            <View class="flex-1" />
            <Button
              label={t("settings.themeCancel")}
              variant="secondary"
              size="md"
              compactTouch
              onPress={() => props.onClose()}
              testID="theme-editor-cancel"
            />
            <Button
              label={t("settings.themeSave")}
              variant="primary"
              size="md"
              compactTouch
              onPress={save}
              testID="theme-editor-save"
            />
          </View>
        </If>
      </View>
    </View>
  );
}
