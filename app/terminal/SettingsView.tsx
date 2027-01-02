import { Button as BaseButton } from "nsh/base";
import {
  appInfo,
  computed,
  effect,
  horizontalSizeClass,
  keymap,
  locale,
  openUrl,
  Picker,
  platform,
  Scroll,
  signal,
  Text,
  token,
  View,
  type Accessor,
  type JSX,
} from "nsh";
import { openPath } from "nsh/desktop";
import { t, type TranslationKey } from "nsh/i18n";
import { checkForUpdate } from "nsh/updater";

import { AI_DEFAULT_ENDPOINTS, aiProviderName } from "../ai/client";
import type {
  ManagedExtensionSource,
  ManagedExtensionState,
} from "../kernel/extensionControl";
import { NSH_EXTENSION_MAX_PACKAGE_BYTES } from "../kernel/nshExtensions";
import { sanitizeInlineText } from "./safeText";
import {
  KernelError,
  localizedSettingText,
  resolveSettingValue,
  type SettingDefInfo,
  type ThemeAccent,
  type ThemeInfo,
} from "../kernel/registry";
import {
  AI_KEY_ENV_BY_PROVIDER,
  AI_PROVIDER_KINDS,
  keybarPresetFor,
  validateAiConfig,
  type AiConfig,
  type AiProviderKind,
  type AppConfig,
  type ColorSchemeSetting,
  type ConfigPatch,
  type CursorStyleSetting,
} from "../settings/config";
import { appleKeysForPlatform, configFilePath } from "../settings/runtime";
import {
  SHORTCUT_DEFS,
  isReservedKeystroke,
  normalizeKeystroke,
  resolveShortcut,
  shortcutConflict,
  shortcutTitleKey,
  validateKeystroke,
  type ShortcutActionId,
} from "../settings/shortcuts";
import { Button } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { isMobilePlatform } from "../ui/platform";
import { Segmented } from "../ui/Segmented";
import { Select, type SelectOption } from "../ui/Select";
import { ShortcutInput } from "../ui/ShortcutInput";
import { Switch } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import {
  MAX_THEME_FILE_BYTES,
  parseThemeFile,
  type ThemeImportError,
} from "./themeImport";
import {
  isCustomThemeId,
  MAX_CUSTOM_THEMES,
  type ThemeEditorSeed,
} from "./themeStorage";
import { newCustomThemeSeed } from "./ThemeEditor";
import {
  CUSTOM_THEME_OWNER,
  type SettingsGroupId,
  type TerminalWorkspace,
} from "./workspace";

/** Prototype `.samp` accent per theme (`--pv`): brand / warning / primary. */
const THEME_PREVIEW: Record<ThemeAccent, { text: string; bg: string }> = {
  brand: { text: "text-brand", bg: "bg-brand" },
  warning: { text: "text-warning", bg: "bg-warning" },
  primary: { text: "text-primary", bg: "bg-primary" },
};

function themeLabelText(info: ThemeInfo): string {
  return localizedSettingText(info.label, info.labelLocales, locale());
}

function themeHintText(info: ThemeInfo): string {
  if (info.hint === undefined) return "";
  return localizedSettingText(info.hint, info.hintLocales, locale());
}

export const SETTINGS_GROUP_TITLE: Record<SettingsGroupId, TranslationKey> = {
  appearance: "settings.groupAppearance",
  terminal: "settings.groupTerminal",
  ai: "settings.groupAi",
  plugin: "settings.groupPlugin",
  shortcuts: "settings.groupShortcuts",
  sync: "settings.groupSync",
  security: "settings.groupSecurity",
  about: "settings.groupAbout",
  config: "settings.groupConfig",
};

interface MobileGroupDef {
  id: SettingsGroupId;
  icon: IconName;
  testID: string;
}

/** Mobile group list rows (design spec §7.6, `settings-mobile.html`). */
const MOBILE_GROUPS: readonly MobileGroupDef[] = [
  { id: "appearance", icon: "palette", testID: "settings-mobile-row-appearance" },
  { id: "terminal", icon: "terminal", testID: "settings-mobile-row-terminal" },
  { id: "ai", icon: "sparkles", testID: "settings-mobile-row-ai" },
  { id: "plugin", icon: "archivebox", testID: "settings-mobile-row-plugin" },
  { id: "shortcuts", icon: "keyboard", testID: "settings-mobile-row-shortcuts" },
  { id: "sync", icon: "sync", testID: "settings-mobile-row-sync" },
  { id: "security", icon: "key", testID: "settings-mobile-row-security" },
  { id: "about", icon: "info", testID: "settings-mobile-row-about" },
  { id: "config", icon: "doc", testID: "settings-mobile-row-config" },
];

/** Desktop left group navigation (design spec §3.1, `settings.html`). */
const DESKTOP_GROUPS: readonly MobileGroupDef[] = [
  { id: "appearance", icon: "palette", testID: "settings-nav-appearance" },
  { id: "terminal", icon: "terminal", testID: "settings-nav-terminal" },
  { id: "ai", icon: "sparkles", testID: "settings-nav-ai" },
  { id: "plugin", icon: "archivebox", testID: "settings-nav-plugin" },
  { id: "shortcuts", icon: "keyboard", testID: "settings-nav-shortcuts" },
  { id: "sync", icon: "sync", testID: "settings-nav-sync" },
  { id: "security", icon: "key", testID: "settings-nav-security" },
  { id: "about", icon: "info", testID: "settings-nav-about" },
  { id: "config", icon: "doc", testID: "settings-nav-config" },
];

const FONT_SIZE_OPTIONS = [12, 13, 14, 16, 18, 20, 24, 28, 32] as const;
const LINE_HEIGHT_OPTIONS = [14, 16, 18, 20, 22, 24, 28, 32] as const;
const SCROLLBACK_OPTIONS = [1000, 5000, 10000, 50000, 100000] as const;
const AI_TIMEOUT_OPTIONS = [5000, 10000, 20000, 30000, 60000] as const;

function groupedNumber(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function shellCandidates(): readonly string[] {
  if (platform.os === "windows") return ["pwsh.exe", "powershell.exe", "cmd.exe"];
  if (platform.os === "macos") return ["/bin/zsh", "/bin/bash", "/bin/sh"];
  return ["/bin/bash", "/bin/zsh", "/bin/sh"];
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export interface SettingsViewProps {
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
  /** Opens the root-mounted theme editor overlay with a create/edit seed. */
  onOpenThemeEditor: (seed: ThemeEditorSeed) => void;
}

/**
 * Settings view (M4 activity rail, `settings.html`): grouped navigation over
 * the live `scanline.toml` values. Edits on the page write through
 * `workspace.saveConfig` (a `saveConfigPatch` patch into the file), and the
 * watcher keeps the view in sync with external edits. On mobile (§7.6 /
 * `settings-mobile.html`) the same groups become a list; tapping a group
 * pushes its content with the app bar's back button.
 */
export function SettingsView(props: SettingsViewProps) {
  const workspace = props.workspace;
  const config = props.config;
  const mobile = isMobilePlatform();
  const selected = signal<SettingsGroupId>("appearance");
  // Theme contributions come from the public themes registry; reading the
  // plugin revision keeps extension theme changes reflected live.
  const themes = computed<ThemeInfo[]>(() => {
    workspace.pluginRevision();
    return workspace.themeList();
  });
  const themeLabel = computed(() => {
    const current = themes().find((theme) => theme.id === config().theme);
    if (current !== undefined) return themeLabelText(current);
    return isCustomThemeId(config().theme)
      ? t("settings.themeCustomName")
      : config().theme;
  });
  const scanlinesLabel = computed(() =>
    config().scanlines ? t("settings.on") : t("settings.off"),
  );
  const fontFamily = computed(
    () => config().fontFamily ?? t("settings.default"),
  );
  const summaries = computed<Record<SettingsGroupId, string>>(() => {
    const ai = config().ai;
    return {
      appearance: t("settings.summaryAppearance", {
        theme: themeLabel(),
        scanlines: scanlinesLabel(),
      }),
      terminal: t("settings.summaryTerminal", {
        font: fontFamily(),
        size: t("settings.pxValue", {
          px: config().fontSize ?? token("term-font-size"),
        }),
      }),
      ai:
        ai.provider === null
          ? t("settings.summaryAiUnconfigured")
          : aiProviderName(ai.provider),
      plugin: t("settings.summaryPlugin"),
      shortcuts: t("settings.summaryShortcuts"),
      sync: t("settings.summarySync"),
      security: t("settings.summarySecurity"),
      about: t("settings.summaryAbout"),
      config: configFilePath() ?? t("settings.pathUnavailable"),
    };
  });

  return (
    <View
      class="absolute inset-0 flex-col bg-base"
      style={{ zIndex: 1 }}
      testID="settings-view"
    >
      <If when={mobile}>
        <If when={workspace.settingsGroup() === ""}>
          <Scroll
            class="flex-1 min-h-0"
            contentClass="flex-col gap-3 px-3 py-3"
            testID="settings-mobile-list"
          >
            <View
              class="flex-col overflow-hidden rounded-(--r-input) border border-sep bg-card"
            >
              <Each of={MOBILE_GROUPS} key={(group) => group.id}>
                {(group, index) => (
                  <BaseButton
                    accessibilityLabel={t(SETTINGS_GROUP_TITLE[group().id])}
                    onPress={() => workspace.openSettingsGroup(group().id)}
                    testID={group().testID}
                    class={`min-h-[56px] flex-row items-center gap-3 px-3.5 py-2.5 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none ${
                      index() === MOBILE_GROUPS.length - 1
                        ? ""
                        : "border-b border-sep-row"
                    }`}
                  >
                    <Icon name={group().icon} size={18} tone="ink-3" />
                    <View class="min-w-0 flex-1 flex-col gap-0.5">
                      <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
                        {t(SETTINGS_GROUP_TITLE[group().id])}
                      </Text>
                      <Text
                        class="truncate text-(length:--text-caption) text-ink-3"
                        testID={`${group().testID}-summary`}
                      >
                        {summaries()[group().id]}
                      </Text>
                    </View>
                    <If
                      when={
                        group().id === "ai" && config().ai.provider === null
                      }
                    >
                      <View
                        class="shrink-0 rounded-(--r-chip) border border-sep bg-elevated px-2 py-0.5"
                        testID="settings-mobile-ai-chip"
                      >
                        <Text class="text-(length:--text-micro) text-ink-3">
                          {t("settings.notConfigured")}
                        </Text>
                      </View>
                    </If>
                    <Icon name="chevron-right" size={14} tone="ink-3" />
                  </BaseButton>
                )}
              </Each>
            </View>
          </Scroll>
        </If>
        <If when={workspace.settingsGroup() !== ""}>
          <Scroll
            class="flex-1 min-h-0"
            contentClass="flex-col gap-3 px-4 py-4"
            testID="settings-mobile-detail"
          >
            <SettingsGroupDetail
              workspace={workspace}
              config={config}
              group={computed(() => {
                const current = workspace.settingsGroup();
                return current === "" ? "appearance" : current;
              })}
              onOpenThemeEditor={props.onOpenThemeEditor}
            />
          </Scroll>
        </If>
      </If>
      <If when={!mobile}>
        <View
          class="min-h-0 flex-1 flex-row"
          testID="settings-desktop"
        >
          <View
            class="w-[200px] shrink-0 flex-col border-r border-sep bg-elevated"
            testID="settings-nav-col"
          >
            <View class="flex-col gap-1 px-4 pt-4 pb-2">
              <Text
                class="text-(length:--text-callout) font-bold text-ink-title"
                testID="settings-title"
              >
                {t("settings.title")}
              </Text>
              <Text
                class="text-(length:--text-micro) text-ink-3"
                testID="settings-note"
              >
                {t("settings.note")}
              </Text>
            </View>
            <Scroll
              class="min-h-0 flex-1"
              contentClass="flex-col gap-0.5 px-2 py-1"
              testID="settings-nav"
            >
              <Each of={DESKTOP_GROUPS} key={(group) => group.id}>
                {(group) => (
                  <BaseButton
                    accessibilityLabel={t(SETTINGS_GROUP_TITLE[group().id])}
                    selected={selected() === group().id}
                    onPress={() => selected.set(group().id)}
                    testID={group().testID}
                    class={`min-h-[36px] flex-row items-center gap-2 rounded-(--r-chip) px-2.5 text-(length:--text-caption) transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none ${
                      selected() === group().id
                        ? "bg-tint font-semibold text-primary"
                        : "text-ink-2 hover:bg-tint"
                    }`}
                  >
                    <Icon
                      name={group().icon}
                      size={16}
                      tone={selected() === group().id ? "primary" : "ink-3"}
                    />
                    <Text class="min-w-0 flex-1 truncate">
                      {t(SETTINGS_GROUP_TITLE[group().id])}
                    </Text>
                  </BaseButton>
                )}
              </Each>
            </Scroll>
          </View>
          <Scroll
            class="min-h-0 flex-1"
            contentClass="flex-col gap-3 px-6 py-5"
            testID="settings-body"
          >
            <Text
              class="text-(length:--text-subhead) font-semibold text-ink-1"
              testID="settings-group-title"
            >
              {t(SETTINGS_GROUP_TITLE[selected()])}
            </Text>
            <SettingsGroupDetail
              workspace={workspace}
              config={config}
              group={selected}
              onOpenThemeEditor={props.onOpenThemeEditor}
            />
          </Scroll>
        </View>
      </If>
    </View>
  );
}

interface SettingsGroupDetailProps {
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
  group: Accessor<SettingsGroupId>;
  onOpenThemeEditor: (seed: ThemeEditorSeed) => void;
}

/** One settings group content page (shared by desktop nav and mobile push). */
function SettingsGroupDetail(props: SettingsGroupDetailProps) {
  const workspace = props.workspace;
  const config = props.config;
  const mobile = isMobilePlatform();
  const themes = computed<ThemeInfo[]>(() => {
    workspace.pluginRevision();
    return workspace.themeList();
  });

  // ---- Save feedback (shared by every editable group) ----
  const saveError = signal("");
  const saveStatus = signal<"" | "saving" | "saved">("");
  let savedTimer: ReturnType<typeof setTimeout> | null = null;
  effect(() => {
    return () => {
      if (savedTimer !== null) clearTimeout(savedTimer);
    };
  });
  const save = (patch: ConfigPatch) => {
    saveError.set("");
    saveStatus.set("saving");
    void workspace.saveConfig(patch).then((result) => {
      if (result.ok) {
        saveStatus.set("saved");
        if (savedTimer !== null) clearTimeout(savedTimer);
        savedTimer = setTimeout(() => {
          savedTimer = null;
          saveStatus.set("");
        }, 1800);
      } else {
        saveStatus.set("");
        saveError.set(
          t("settings.saveFailed", {
            error: result.error ?? "unknown error",
          }),
        );
      }
    });
  };

  return (
    <>
      <If when={props.group() === "appearance"}>
        <AppearanceGroup
          workspace={workspace}
          config={config}
          save={save}
          themes={themes}
          onOpenThemeEditor={props.onOpenThemeEditor}
        />
      </If>
      <If when={props.group() === "terminal"}>
        <TerminalGroup
          config={config}
          save={save}
          workspace={workspace}
          mobile={mobile}
        />
      </If>
      <If when={props.group() === "ai"}>
        <AiGroup config={config} save={save} />
      </If>
      <If when={props.group() === "plugin"}>
        <PluginGroup workspace={workspace} mobile={mobile} />
      </If>
      <If when={props.group() === "shortcuts"}>
        <ShortcutsGroup config={config} save={save} />
      </If>
      <If when={props.group() === "sync"}>
        <SyncGroup />
      </If>
      <If when={props.group() === "security"}>
        <SecurityGroup />
      </If>
      <If when={props.group() === "about"}>
        <AboutGroup workspace={workspace} />
      </If>
      <If when={props.group() === "config"}>
        <SettingGroup
          title={t("settings.groupConfig")}
          testID="settings-group-config"
        >
          <SettingRow
            label={t("settings.configPath")}
            value={configFilePath() ?? t("settings.pathUnavailable")}
            mono
            testID="settings-config-path"
            last
          />
        </SettingGroup>
      </If>
      <If when={saveError()}>
        {(message) => (
          <Text
            class="text-(length:--text-caption) text-danger"
            testID="settings-save-error"
          >
            {message()}
          </Text>
        )}
      </If>
      <If when={saveStatus()}>
        {(status) => (
          <Text
            class="text-(length:--text-micro) text-ink-3"
            testID="settings-save-status"
          >
            {status() === "saving" ? t("settings.saving") : t("settings.saved")}
          </Text>
        )}
      </If>
    </>
  );
}

interface GroupProps {
  config: Accessor<AppConfig>;
  save: (patch: ConfigPatch) => void;
}

interface AppearanceGroupProps extends GroupProps {
  workspace: TerminalWorkspace;
  themes: Accessor<ThemeInfo[]>;
  onOpenThemeEditor: (seed: ThemeEditorSeed) => void;
}

type ThemeFileError = ThemeImportError | "unreadable";

function AppearanceGroup(props: AppearanceGroupProps) {
  const workspace = props.workspace;
  const compact = computed(() => horizontalSizeClass() === "compact");
  const importError = signal<"" | ThemeFileError>("");
  const importBusy = signal(false);
  const editableIds = computed(() => {
    workspace.pluginRevision();
    return new Set(workspace.customThemeList().map((record) => record.id));
  });
  const errorFor = (code: "" | ThemeFileError): string => {
    switch (code) {
      case "empty":
        return t("settings.themeImportEmpty");
      case "tooLarge":
        return t("settings.themeImportTooLarge", {
          max: String(Math.round(MAX_THEME_FILE_BYTES / 1024)),
        });
      case "unsupported":
        return t("settings.themeImportUnsupported");
      case "incomplete":
        return t("settings.themeImportIncomplete");
      case "invalidColor":
        return t("settings.themeImportInvalidColor");
      case "unreadable":
        return t("settings.themeImportUnreadable");
      default:
        return "";
    }
  };
  const importErrorText = computed(() => errorFor(importError()));
  const importTheme = () => {
    if (importBusy()) return;
    importError.set("");
    importBusy.set(true);
    void (async () => {
      try {
        const picked = await Picker.pickFiles({
          multiple: false,
          filters: [
            {
              name: t("settings.themeImportFilter"),
              extensions: [
                "itermcolors",
                "xresources",
                "xrdb",
                "json",
                "txt",
                "theme",
              ],
            },
          ],
          maxSize: MAX_THEME_FILE_BYTES,
        });
        const first = picked[0];
        if (first === undefined) return;
        if (first.status !== "read" || first.file === null) {
          importError.set("tooLarge");
          return;
        }
        let content: string;
        try {
          content = await first.file.text();
        } catch {
          importError.set("unreadable");
          return;
        }
        const parsed = parseThemeFile(first.name, content);
        if (!parsed.ok) {
          importError.set(parsed.error);
          return;
        }
        // Preview the imported palette in the theme editor; it is saved and
        // applied only after explicit confirmation (design spec §3.2/§6.3).
        props.onOpenThemeEditor({
          mode: "import",
          id: "",
          label: parsed.theme.label || t("settings.themeCustomName"),
          accent: "brand",
          cursorSlot: 2,
          background: parsed.theme.palette.background,
          ansi: [...parsed.theme.palette.ansi],
        });
      } catch {
        importError.set("unreadable");
      } finally {
        importBusy.set(false);
      }
    })();
  };
  const editTheme = (id: string) => {
    const record = workspace
      .customThemeList()
      .find((entry) => entry.id === id);
    if (record === undefined) return;
    props.onOpenThemeEditor({
      mode: "edit",
      id: record.id,
      label: record.label,
      accent: record.accent,
      cursorSlot: record.cursorSlot,
      background: record.background,
      ansi: [...record.ansi],
    });
  };
  return (
    <>
      <SettingGroup
        title={t("settings.themeFamily")}
        testID="settings-group-appearance"
      >
        <Each of={props.themes()} key={(theme) => theme.id}>
          {(theme) => (
            <View
              class={`flex-row items-center border-b border-sep-row transition-colors duration-[120ms] motion-reduce:transition-none ${
                props.config().theme === theme().id
                  ? "bg-tint"
                  : "hover:bg-tint"
              }`}
            >
              <BaseButton
                accessibilityLabel={themeLabelText(theme())}
                selected={props.config().theme === theme().id}
                onPress={() =>
                  props.save({ appearance: { theme: theme().id } })
                }
                testID={`settings-theme-row-${theme().id}`}
                class={`min-h-[56px] min-w-0 flex-1 flex-row items-center gap-3 px-3 py-2 transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none ${
                  props.config().theme === theme().id
                    ? "bg-tint"
                    : "hover:bg-tint active:bg-fill-search"
                }`}
              >
                <View class="h-[30px] w-[72px] shrink-0 flex-row items-center gap-1 rounded-[8px] bg-term px-2">
                  <Text
                    class={`text-(length:--text-caption) font-bold ${THEME_PREVIEW[theme().accent].text}`}
                  >
                    ❯
                  </Text>
                  <Text class="text-(length:--text-caption) text-term-ink-2">
                    ls
                  </Text>
                  <View
                    class={`h-[10px] w-[5px] opacity-70 ${THEME_PREVIEW[theme().accent].bg}`}
                  />
                </View>
                <View class="min-w-0 flex-1 flex-col gap-0.5">
                  <Text class="text-(length:--text-caption) font-semibold text-ink-1">
                    {themeLabelText(theme())}
                  </Text>
                  <Text class="text-(length:--text-micro) text-ink-3">
                    {themeHintText(theme())}
                  </Text>
                </View>
                <If when={props.config().theme === theme().id}>
                  <View class="shrink-0 rounded-(--r-chip) border border-sep bg-elevated px-2 py-0.5">
                    <Text
                      class="text-(length:--text-micro) text-ink-2"
                      testID="settings-theme-value"
                    >
                      {themeLabelText(theme())}
                    </Text>
                  </View>
                </If>
              </BaseButton>
              <If
                when={
                  isCustomThemeId(theme().id) && editableIds().has(theme().id)
                }
              >
                <View class="shrink-0 pr-2">
                  <IconButton
                    icon="sliders"
                    label={t("settings.themeEditNamed", {
                      name: themeLabelText(theme()),
                    })}
                    size="sm"
                    variant="ghost"
                    onPress={() => editTheme(theme().id)}
                    testID={`settings-theme-edit-${theme().id}`}
                  />
                </View>
              </If>
            </View>
          )}
        </Each>
        <SettingButtonRow
          label={t("settings.themeCreate")}
          hint={t("settings.themeCreateHint")}
          icon="plus"
          touch={compact()}
          onPress={() =>
            props.onOpenThemeEditor(
              newCustomThemeSeed(workspace, props.config().theme),
            )
          }
          testID="settings-theme-create"
        />
        <SettingButtonRow
          label={t("settings.themeImport")}
          hint={t("settings.themeImportHint")}
          icon="import"
          touch={compact()}
          disabled={importBusy()}
          onPress={importTheme}
          testID="settings-theme-import"
          last
        />
      </SettingGroup>
      <If when={importError() !== ""}>
        <View
          role="alert"
          accessibilityLiveRegion="polite"
          class="rounded-(--r-input) border border-danger/35 bg-danger/10 px-3.5 py-2.5"
          testID="settings-theme-import-error"
        >
          <Text class="text-(length:--text-footnote) text-ink-1">
            {importErrorText()}
          </Text>
        </View>
      </If>
      <If when={workspace.themeStorageFailed()}>
        <View
          role="status"
          accessibilityLiveRegion="polite"
          class="rounded-(--r-input) border border-warning/35 bg-warning/10 px-3.5 py-2.5"
          testID="settings-theme-storage-warning"
        >
          <Text class="text-(length:--text-footnote) text-warning-text">
            {t("settings.themeStorageFailed")}
          </Text>
        </View>
      </If>
      <If when={workspace.themeApplyFailed()}>
        <View
          role="alert"
          accessibilityLiveRegion="polite"
          class="rounded-(--r-input) border border-warning/35 bg-warning/10 px-3.5 py-2.5"
          testID="settings-theme-apply-warning"
        >
          <Text class="text-(length:--text-footnote) text-warning-text">
            {t("settings.themeApplyFailed")}
          </Text>
        </View>
      </If>
      <SettingGroup
        title={t("settings.interfaceAppearance")}
        testID="settings-appearance-interface"
      >
        <SettingRow
          label={t("settings.colorScheme")}
          hint={t("settings.colorSchemeHint")}
          testID="settings-color-scheme"
        >
          <Segmented<ColorSchemeSetting>
            value={props.config().colorScheme}
            accessibilityLabel={t("settings.colorScheme")}
            options={[
              {
                value: "dark",
                label: t("settings.colorSchemeDark"),
                testID: "settings-color-scheme-dark",
              },
              {
                value: "light",
                label: t("settings.colorSchemeLight"),
                testID: "settings-color-scheme-light",
              },
              {
                value: "system",
                label: t("settings.colorSchemeSystem"),
                testID: "settings-color-scheme-system",
              },
            ]}
            onChange={(value) =>
              props.save({ appearance: { colorScheme: value } })
            }
          />
        </SettingRow>
        <SettingRow
          label={t("settings.scanlines")}
          hint={t("settings.scanlinesHint")}
          value={props.config().scanlines ? t("settings.on") : t("settings.off")}
          testID="settings-scanlines"
          last
        >
          <Switch
            checked={props.config().scanlines}
            accessibilityLabel={t("settings.scanlines")}
            testID="settings-scanlines-switch"
            onChange={(checked) =>
              props.save({ appearance: { scanlines: checked } })
            }
          />
        </SettingRow>
      </SettingGroup>
    </>
  );
}

interface TerminalGroupProps extends GroupProps {
  workspace: TerminalWorkspace;
  mobile: boolean;
}

function TerminalGroup(props: TerminalGroupProps) {
  const fontFamilyDraft = signal(props.config().fontFamily ?? "");
  const keybarSummary = computed(() => {
    const keys = props.config().keybar.keys;
    const preset = keybarPresetFor(keys);
    const label = t(
      preset === "default"
        ? "keybar.presetDefault"
        : preset === "vi"
          ? "keybar.presetVi"
          : "keybar.presetCustom",
    );
    return t("keybar.summary", { preset: label, count: keys.length });
  });
  const applyFontFamily = () => {
    const raw = fontFamilyDraft().trim();
    props.save({ terminal: { fontFamily: raw.length === 0 ? null : raw } });
  };
  return (
    <>
      <SettingGroup
        title={t("settings.groupTerminal")}
        testID="settings-group-terminal"
      >
        <SettingRow
          label={t("settings.fontFamily")}
          hint={t("settings.fontFamilyHint")}
          testID="settings-font-family"
        >
          <View class="w-[200px] flex-row items-center gap-2">
            <TextField
              value={fontFamilyDraft()}
              placeholder={t("settings.default")}
              accessibilityLabel={t("settings.fontFamily")}
              testID="settings-font-family-input"
              onChange={(value) => fontFamilyDraft.set(value)}
              onSubmit={applyFontFamily}
              class="min-w-0 flex-1"
            />
            <Button
              label={t("settings.apply")}
              size="sm"
              variant="secondary"
              testID="settings-font-family-apply"
              onPress={applyFontFamily}
            />
          </View>
        </SettingRow>
        <SettingRow
          label={t("settings.fontSize")}
          hint={t("settings.fontSizeHint")}
          testID="settings-font-size"
        >
          <Select
            value={
              props.config().fontSize === null
                ? "default"
                : String(props.config().fontSize)
            }
            accessibilityLabel={t("settings.fontSize")}
            testID="settings-font-size-select"
            valueTestID="settings-font-size-value"
            options={[
              { value: "default", title: t("settings.default") },
              ...FONT_SIZE_OPTIONS.map((px) => ({
                value: String(px),
                title: t("settings.pxValue", { px }),
              })),
            ]}
            onChange={(value) =>
              props.save({
                terminal: {
                  fontSize: value === "default" ? null : Number(value),
                },
              })
            }
          />
        </SettingRow>
        <SettingRow
          label={t("settings.lineHeight")}
          hint={t("settings.lineHeightHint")}
          testID="settings-line-height"
        >
          <Select
            value={
              props.config().lineHeight === null
                ? "default"
                : String(props.config().lineHeight)
            }
            accessibilityLabel={t("settings.lineHeight")}
            testID="settings-line-height-select"
            valueTestID="settings-line-height-value"
            options={[
              { value: "default", title: t("settings.default") },
              ...LINE_HEIGHT_OPTIONS.map((px) => ({
                value: String(px),
                title: t("settings.pxValue", { px }),
              })),
            ]}
            onChange={(value) =>
              props.save({
                terminal: {
                  lineHeight: value === "default" ? null : Number(value),
                },
              })
            }
          />
        </SettingRow>
        <SettingRow
          label={t("settings.scrollback")}
          hint={t("settings.scrollbackHint")}
          testID="settings-scrollback"
        >
          <Select
            value={
              props.config().scrollback === null
                ? "default"
                : String(props.config().scrollback)
            }
            accessibilityLabel={t("settings.scrollback")}
            testID="settings-scrollback-select"
            valueTestID="settings-scrollback-value"
            options={[
              { value: "default", title: t("settings.default") },
              ...SCROLLBACK_OPTIONS.map((lines) => ({
                value: String(lines),
                title: t("settings.linesValue", { lines: groupedNumber(lines) }),
              })),
            ]}
            onChange={(value) =>
              props.save({
                terminal: {
                  scrollback: value === "default" ? null : Number(value),
                },
              })
            }
          />
        </SettingRow>
        <If
          when={props.mobile}
          else={
            <SettingRow
              label={t("settings.keybar")}
              value={keybarSummary()}
              testID="settings-keybar"
              last
            />
          }
        >
          <BaseButton
            accessibilityLabel={t("settings.keybar")}
            onPress={() => props.workspace.openKeybarEditor("settings")}
            testID="settings-keybar-row"
            class="min-h-[56px] flex-row items-center gap-3 px-3 py-2 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none"
          >
            <Text
              class="shrink-0 text-(length:--text-caption) text-ink-2"
              style={{ width: 136 }}
            >
              {t("settings.keybar")}
            </Text>
            <Text
              class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-1"
              style={{ minWidth: 0 }}
              testID="settings-keybar-row-value"
            >
              {keybarSummary()}
            </Text>
            <Icon name="chevron-right" size={14} tone="ink-3" />
          </BaseButton>
        </If>
      </SettingGroup>
      <SettingGroup
        title={t("settings.cursorAndScroll")}
        testID="settings-terminal-cursor"
      >
        <SettingRow
          label={t("settings.cursorStyle")}
          hint={t("settings.cursorStyleHint")}
          testID="settings-cursor-style"
          last
        >
          <Segmented<CursorStyleSetting>
            value={props.config().cursorStyle}
            accessibilityLabel={t("settings.cursorStyle")}
            options={[
              {
                value: "block",
                label: t("settings.cursorBlock"),
                testID: "settings-cursor-style-block",
              },
              {
                value: "bar",
                label: t("settings.cursorBar"),
                testID: "settings-cursor-style-bar",
              },
              {
                value: "underline",
                label: t("settings.cursorUnderline"),
                testID: "settings-cursor-style-underline",
              },
            ]}
            onChange={(value) =>
              props.save({ terminal: { cursorStyle: value } })
            }
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title={t("settings.mouse")} testID="settings-terminal-mouse">
        <SettingRow
          label={t("settings.copyOnSelect")}
          hint={t("settings.copyOnSelectHint")}
          value={props.config().copyOnSelect ? t("settings.on") : t("settings.off")}
          testID="settings-copy-on-select"
        >
          <Switch
            checked={props.config().copyOnSelect}
            accessibilityLabel={t("settings.copyOnSelect")}
            testID="settings-copy-on-select-switch"
            onChange={(checked) =>
              props.save({ terminal: { copyOnSelect: checked } })
            }
          />
        </SettingRow>
        <SettingRow
          label={t("settings.rightClickPaste")}
          hint={t("settings.rightClickPasteHint")}
          value={
            props.config().rightClickPaste ? t("settings.on") : t("settings.off")
          }
          testID="settings-right-click-paste"
          last
        >
          <Switch
            checked={props.config().rightClickPaste}
            accessibilityLabel={t("settings.rightClickPaste")}
            testID="settings-right-click-paste-switch"
            onChange={(checked) =>
              props.save({ terminal: { rightClickPaste: checked } })
            }
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title={t("settings.groupSftp")} testID="settings-terminal-sftp">
        <SettingRow
          label={t("settings.dualPane")}
          hint={t("settings.dualPaneHint")}
          value={props.config().dualPane ? t("settings.on") : t("settings.off")}
          testID="settings-dual-pane"
          last
        >
          <Switch
            checked={props.config().dualPane}
            accessibilityLabel={t("settings.dualPane")}
            testID="settings-dual-pane-switch"
            onChange={(checked) =>
              props.save({ terminal: { dualPane: checked } })
            }
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup
        title={t("settings.sessionStart")}
        testID="settings-terminal-session"
      >
        <SettingRow
          label={t("settings.shell")}
          hint={t("settings.shellHint")}
          testID="settings-shell"
        >
          <Select
            value={props.config().shell ?? "default"}
            accessibilityLabel={t("settings.shell")}
            testID="settings-shell-select"
            valueTestID="settings-shell-value"
            options={[
              { value: "default", title: t("settings.default") },
              ...shellCandidates().map((program) => ({
                value: program,
                title: program,
              })),
            ]}
            onChange={(value) =>
              props.save({
                terminal: { shell: value === "default" ? null : value },
              })
            }
          />
        </SettingRow>
        <SettingRow
          label={t("settings.sessionNote")}
          testID="settings-session-note"
          last
        />
      </SettingGroup>
    </>
  );
}

function AiGroup(props: GroupProps) {
  const initial = props.config().ai;
  const providerDraft = signal(initial.provider ?? "none");
  const endpointDraft = signal(initial.endpoint ?? "");
  const modelDraft = signal(initial.model ?? "");
  const keyEnvDraft = signal(initial.apiKeyEnv ?? "none");
  const ghostDraft = signal(initial.ghostCompletion);
  const explainDraft = signal(initial.explain);
  const timeoutDraft = signal(String(initial.timeoutMs));
  const aiError = signal("");
  const saveAi = () => {
    aiError.set("");
    const provider: AiProviderKind | null =
      AI_PROVIDER_KINDS.find((kind) => kind === providerDraft()) ?? null;
    const endpoint = endpointDraft().trim();
    const model = modelDraft().trim();
    const env = keyEnvDraft();
    const timeout = Number(timeoutDraft());
    const ai: AiConfig = {
      provider,
      endpoint: endpoint.length === 0 ? null : endpoint,
      model: model.length === 0 ? null : model,
      apiKeyEnv: env === "none" ? null : env,
      ghostCompletion: ghostDraft(),
      explain: explainDraft(),
      timeoutMs: Number.isFinite(timeout) ? timeout : 10000,
    };
    const invalid = validateAiConfig(ai);
    if (invalid !== null) {
      aiError.set(t("settings.aiInvalid", { error: invalid }));
      return;
    }
    props.save({ ai });
  };
  return (
    <>
      <If when={props.config().ai.provider === null}>
        <GuideBanner text={t("settings.aiGuide")} testID="settings-ai-guide" />
      </If>
      <SettingGroup title={t("settings.groupAi")} testID="settings-group-ai">
        <SettingRow
          label={t("settings.aiProvider")}
          hint={t("settings.aiProviderHint")}
          testID="settings-ai-provider"
        >
          <Select
            value={providerDraft()}
            accessibilityLabel={t("settings.aiProvider")}
            testID="settings-ai-provider-select"
            valueTestID="settings-ai-provider-value"
            options={[
              { value: "none", title: t("settings.notConfigured") },
              ...AI_PROVIDER_KINDS.map((kind) => ({
                value: kind,
                title: aiProviderName(kind),
              })),
            ]}
            onChange={(value) => {
              providerDraft.set(value);
              aiError.set("");
              const kind = AI_PROVIDER_KINDS.find((entry) => entry === value);
              if (kind === undefined) {
                endpointDraft.set("");
                modelDraft.set("");
                keyEnvDraft.set("none");
              } else if (!AI_KEY_ENV_BY_PROVIDER[kind].includes(keyEnvDraft())) {
                keyEnvDraft.set("none");
              }
            }}
          />
        </SettingRow>
        <SettingRow
          label={t("settings.aiEndpoint")}
          hint={t("settings.aiEndpointHint")}
          testID="settings-ai-endpoint"
        >
          <View class="w-[240px]">
            <TextField
              value={endpointDraft()}
              placeholder={AI_DEFAULT_PLACEHOLDER(providerDraft())}
              accessibilityLabel={t("settings.aiEndpoint")}
              testID="settings-ai-endpoint-input"
              onChange={(value) => {
                endpointDraft.set(value);
                aiError.set("");
              }}
            />
          </View>
        </SettingRow>
        <SettingRow
          label={t("settings.aiModel")}
          hint={t("settings.aiModelHint")}
          testID="settings-ai-model"
        >
          <View class="w-[240px]">
            <TextField
              value={modelDraft()}
              placeholder={t("settings.default")}
              accessibilityLabel={t("settings.aiModel")}
              testID="settings-ai-model-input"
              onChange={(value) => {
                modelDraft.set(value);
                aiError.set("");
              }}
            />
          </View>
        </SettingRow>
        <SettingRow
          label={t("settings.aiKeyEnv")}
          hint={t("settings.aiKeyEnvHint")}
          testID="settings-ai-key-env"
        >
          <Select
            value={keyEnvDraft()}
            accessibilityLabel={t("settings.aiKeyEnv")}
            testID="settings-ai-key-env-select"
            valueTestID="settings-ai-key-env-value"
            options={[
              { value: "none", title: t("settings.notSet") },
              ...AI_KEY_ENV_NAMES_FOR(providerDraft()).map((name) => ({
                value: name,
                title: name,
              })),
            ]}
            onChange={(value) => {
              keyEnvDraft.set(value);
              aiError.set("");
            }}
          />
        </SettingRow>
        <SettingRow
          label={t("settings.aiGhost")}
          hint={t("settings.aiGhostHint")}
          value={ghostDraft() ? t("settings.on") : t("settings.off")}
          testID="settings-ai-ghost"
        >
          <Switch
            checked={ghostDraft()}
            accessibilityLabel={t("settings.aiGhost")}
            testID="settings-ai-ghost-switch"
            onChange={(checked) => {
              ghostDraft.set(checked);
              aiError.set("");
            }}
          />
        </SettingRow>
        <SettingRow
          label={t("settings.aiExplain")}
          hint={t("settings.aiExplainHint")}
          value={explainDraft() ? t("settings.on") : t("settings.off")}
          testID="settings-ai-explain"
        >
          <Switch
            checked={explainDraft()}
            accessibilityLabel={t("settings.aiExplain")}
            testID="settings-ai-explain-switch"
            onChange={(checked) => {
              explainDraft.set(checked);
              aiError.set("");
            }}
          />
        </SettingRow>
        <SettingRow
          label={t("settings.aiTimeout")}
          hint={t("settings.aiTimeoutHint")}
          testID="settings-ai-timeout"
          last
        >
          <Select
            value={timeoutDraft()}
            accessibilityLabel={t("settings.aiTimeout")}
            testID="settings-ai-timeout-select"
            valueTestID="settings-ai-timeout-value"
            options={AI_TIMEOUT_OPTIONS.map((ms) => ({
              value: String(ms),
              title: t("settings.msValue", { ms }),
            }))}
            onChange={(value) => {
              timeoutDraft.set(value);
              aiError.set("");
            }}
          />
        </SettingRow>
      </SettingGroup>
      <View class="flex-row items-center gap-3">
        <Button
          label={t("settings.aiSave")}
          size="sm"
          variant="primary"
          testID="settings-ai-save"
          onPress={saveAi}
        />
        <If when={aiError()}>
          {(message) => (
            <Text
              class="min-w-0 flex-1 text-(length:--text-caption) text-danger"
              testID="settings-ai-error"
            >
              {message()}
            </Text>
          )}
        </If>
      </View>
    </>
  );
}

function pluginSettingErrorKey(cause: unknown): TranslationKey {
  if (cause instanceof KernelError) {
    if (cause.code === "ERR_KERNEL_LIMIT") return "settings.pluginSettingLimit";
    if (cause.code === "ERR_KERNEL_UNKNOWN_OWNER") {
      return "settings.pluginSettingUnloaded";
    }
  }
  return "settings.pluginSettingError";
}

/**
 * One contributed plugin setting: renders the control declared by the
 * extension and reads/writes the owner's kernel settings namespace.
 */
function PluginSettingRow(props: {
  workspace: TerminalWorkspace;
  setting: Accessor<SettingDefInfo>;
  mobile: boolean;
  last?: boolean;
}) {
  const def = computed(() => props.setting());
  const stored = computed(() => {
    props.workspace.pluginRevision();
    const current = def();
    const kernel = props.workspace.plugins.kernel;
    if (!kernel.hasOwner(current.owner)) return undefined;
    return kernel.getSetting(current.owner, current.key);
  });
  const secret = computed(() => def().kind === "secret");
  const value = computed(() => resolveSettingValue(def(), stored()));
  const draft = signal(secret() ? "" : value());
  const draftFor = signal(value());
  const dirty = signal(false);
  const error = signal<TranslationKey | "">("");
  const errorAt = signal("");
  // Count stored-value changes without copying one signal into another. A
  // draft invalidated by an external write stays invalid even if the stored
  // value later returns to the same text (and for secrets, is never echoed).
  const valueEpoch = computed<{ value: string; epoch: number }>((previous) => {
    const current = value();
    if (previous === undefined) return { value: current, epoch: 0 };
    return previous.value === current
      ? previous
      : { value: current, epoch: previous.epoch + 1 };
  });
  const draftEpoch = signal(valueEpoch().epoch);
  const rowID = computed(() => {
    const current = def();
    return `settings-plugin-setting-${current.owner}-${current.key}`;
  });
  // A draft stays active only while the stored value is unchanged; external
  // writes win and errors clear once the value they described is gone.
  const editing = computed(
    () =>
      dirty() &&
      draftFor() === value() &&
      draftEpoch() === valueEpoch().epoch,
  );
  const failure = computed(() => {
    const code = error();
    return code !== "" && errorAt() === value() ? code : "";
  });
  const localized = computed(() => {
    const current = def();
    const tag = locale();
    return {
      label: localizedSettingText(current.label, current.labelLocales, tag),
      description:
        current.description === undefined
          ? undefined
          : localizedSettingText(
              current.description,
              current.descriptionLocales,
              tag,
            ),
      placeholder:
        current.placeholder === undefined
          ? ""
          : localizedSettingText(
              current.placeholder,
              current.placeholderLocales,
              tag,
            ),
      options: (current.options ?? []).map((option) => ({
        value: option.value,
        title: localizedSettingText(option.label, option.labelLocales, tag),
      })),
    };
  });
  const hint = computed(() => {
    const code = failure();
    if (code !== "") return t(code);
    const current = def();
    const description = localized().description;
    const base =
      description === undefined
        ? current.owner
        : t("settings.pluginSettingHint", {
            owner: current.owner,
            description,
          });
    return current.kind === "secret"
      ? t("settings.pluginSecretHint", { base })
      : base;
  });
  const inputValue = computed(() =>
    editing() ? draft() : secret() ? "" : value(),
  );
  const inputPlaceholder = computed(() => {
    const declared = localized().placeholder;
    if (declared !== "") return declared;
    return secret() ? t("settings.pluginSecretPlaceholder") : "";
  });
  const commit = (next: string) => {
    const current = def();
    try {
      props.workspace.plugins.kernel.setSetting(current.owner, current.key, next);
      error.set("");
      return true;
    } catch (cause) {
      errorAt.set(value());
      error.set(pluginSettingErrorKey(cause));
      return false;
    }
  };
  const applyText = () => {
    if (!editing()) return;
    if (commit(draft())) {
      dirty.set(false);
      if (secret()) draft.set("");
    }
  };
  return (
    <SettingRow
      label={localized().label}
      hint={hint()}
      error={failure() !== ""}
      testID={rowID()}
      last={props.last}
    >
      <View class="flex-row items-center justify-end gap-2">
        <If when={def().kind === "toggle"}>
          <Switch
            checked={value() === "true"}
            accessibilityLabel={localized().label}
            testID={`${rowID()}-switch`}
            onChange={(checked) => {
              commit(checked ? "true" : "false");
            }}
          />
        </If>
        <If when={def().kind === "select"}>
          <Select
            value={value()}
            options={localized().options}
            accessibilityLabel={localized().label}
            testID={`${rowID()}-select`}
            valueTestID={`${rowID()}-value`}
            onChange={(next) => {
              commit(next);
            }}
          />
        </If>
        <If when={def().kind === "text" || def().kind === "secret"}>
          <View
            class={`${props.mobile ? "w-[180px]" : "w-[200px]"} flex-row items-center gap-2`}
          >
            <TextField
              value={inputValue()}
              placeholder={inputPlaceholder()}
              accessibilityLabel={localized().label}
              masked={secret()}
              size={props.mobile ? "lg" : "sm"}
              testID={`${rowID()}-input`}
              onChange={(next) => {
                draftFor.set(value());
                draftEpoch.set(valueEpoch().epoch);
                draft.set(next);
                dirty.set(true);
                error.set("");
              }}
              onSubmit={applyText}
              class="min-w-0 flex-1"
            />
            <Button
              label={t("settings.apply")}
              accessibilityLabel={t("settings.pluginSettingApply", {
                label: localized().label,
              })}
              size="sm"
              compactTouch={props.mobile}
              variant="secondary"
              disabled={!editing()}
              testID={`${rowID()}-apply`}
              onPress={applyText}
            />
          </View>
        </If>
      </View>
    </SettingRow>
  );
}

interface PluginOwnerView {
  id: string;
  source: ManagedExtensionSource;
  version: string;
  build: number;
  trusted: boolean;
  state: ManagedExtensionState;
  managed: boolean;
  error?: string;
  commands: number;
  ui: number;
  settings: number;
  diagnostics: number;
}

const PLUGIN_STATE_KEY: Record<ManagedExtensionState, TranslationKey> = {
  running: "settings.pluginStateRunning",
  activated: "settings.pluginStateActivated",
  trial: "settings.pluginStateTrial",
  disabled: "settings.pluginStateDisabled",
  blocked: "settings.pluginStateBlocked",
  failed: "settings.pluginStateFailed",
  "activation-failed": "settings.pluginStateFailed",
  incompatible: "settings.pluginStateIncompatible",
};

const PLUGIN_STATE_DOT: Record<ManagedExtensionState, string> = {
  running: "bg-success",
  activated: "bg-success",
  trial: "bg-warning",
  disabled: "",
  blocked: "bg-warning",
  failed: "bg-danger",
  "activation-failed": "bg-danger",
  incompatible: "bg-danger",
};

function pluginIsActive(state: ManagedExtensionState): boolean {
  return state === "running" || state === "activated" || state === "trial";
}

function PluginOwnerRow(props: {
  workspace: TerminalWorkspace;
  entry: Accessor<PluginOwnerView>;
  mobile: boolean;
  last?: boolean;
  onRemoved: (id: string) => void;
}) {
  const row = computed(() => props.entry());
  const rowID = computed(() => `settings-plugin-owner-${row().id}`);
  const busyAction = signal<"" | "enable" | "disable" | "reload" | "remove">(
    "",
  );
  const busy = computed(() => busyAction() !== "");
  const actionError = signal("");
  const removeError = signal("");
  const confirmRemove = signal(false);
  const safeMode = computed(() => {
    props.workspace.pluginRevision();
    return props.workspace.extensionControl.safeMode;
  });
  const active = computed(() => pluginIsActive(row().state));
  const enableBlocked = computed(
    () =>
      safeMode() &&
      (row().source === "nsh" ||
        (!row().trusted && row().source === "host")),
  );
  const canEnable = computed(
    () =>
      row().managed &&
      !active() &&
      row().state !== "incompatible" &&
      (row().source === "host" ||
        row().state === "disabled" ||
        (row().state === "blocked" && !safeMode())),
  );
  const stateLabel = computed(() => t(PLUGIN_STATE_KEY[row().state]));
  const stateDot = computed(() => PLUGIN_STATE_DOT[row().state]);
  const meta = computed(() => {
    const entry = row();
    if (!entry.managed) return "";
    const source =
      entry.source === "nsh"
        ? t("settings.pluginSourceNsh")
        : t("settings.pluginSourceHost");
    const trust = entry.trusted
      ? t("settings.pluginTrusted")
      : t("settings.pluginThirdParty");
    return t("settings.pluginMeta", {
      source,
      version: `v${entry.version}`,
      trust,
    });
  });
  const counts = computed(() =>
    t("settings.pluginCounts", {
      commands: row().commands,
      ui: row().ui,
      settings: row().settings,
      diagnostics: row().diagnostics,
    }),
  );
  const stateHint = computed(() => {
    const entry = row();
    if (!entry.managed) return "";
    if (entry.source === "nsh") {
      if (entry.state === "incompatible") {
        return t("settings.pluginStateHintIncompatible");
      }
      if (entry.state === "failed" || entry.state === "activation-failed") {
        return t("settings.pluginStateHintFailedRestart");
      }
      if (entry.state === "blocked" && safeMode()) {
        return t("settings.pluginStateHintBlockedNsh");
      }
      if (entry.state === "disabled" || entry.state === "blocked") {
        return t("settings.pluginStateHintRestart");
      }
      return "";
    }
    if (entry.state === "blocked") {
      return t("settings.pluginStateHintBlocked");
    }
    return "";
  });
  const runAction = (action: "enable" | "disable" | "reload") => {
    if (busy()) return;
    const id = row().id;
    const control = props.workspace.extensionControl;
    busyAction.set(action);
    actionError.set("");
    removeError.set("");
    const pending =
      action === "reload"
        ? control.reload(id)
        : props.workspace.setExtensionEnabled(id, action === "enable");
    void pending
      .then((ok) => {
        if (!ok) actionError.set(t("settings.pluginActionRefused"));
      })
      .catch(() => actionError.set(t("settings.pluginActionFailed")))
      .finally(() => busyAction.set(""));
  };
  const removeRow = () => {
    if (busy()) return;
    const id = row().id;
    busyAction.set("remove");
    actionError.set("");
    removeError.set("");
    void props.workspace
      .removeExtension(id)
      .then((ok) => {
        if (ok) {
          props.onRemoved(id);
        } else {
          removeError.set(t("settings.pluginRemoveFailed"));
        }
      })
      .catch(() => removeError.set(t("settings.pluginRemoveFailed")))
      .finally(() => busyAction.set(""));
  };
  return (
    <View
      class={`flex-col gap-1.5 px-3 py-2.5 ${
        props.last ? "" : "border-b border-sep-row"
      }`}
      testID={rowID()}
    >
      <View class="flex-row flex-wrap items-center gap-2">
        <Text class="min-w-0 flex-1 truncate font-mono text-(length:--text-caption) text-ink-1">
          {row().id}
        </Text>
        <If when={row().managed}>
          <View
            role="status"
            accessibilityLiveRegion="polite"
            class="shrink-0 flex-row items-center gap-1 rounded-(--r-chip) border border-sep bg-elevated px-2 py-0.5"
          >
            <If when={row().state !== "disabled"}>
              <View
                class={`size-1.5 shrink-0 rounded-(--r-capsule) ${stateDot()}`}
              />
            </If>
            <Text
              class="text-(length:--text-micro) font-semibold text-ink-2"
              testID={`settings-plugin-state-${row().id}`}
            >
              {stateLabel()}
            </Text>
          </View>
        </If>
      </View>
      <If when={row().managed}>
        <Text
          class="text-(length:--text-micro) text-ink-3"
          testID={`settings-plugin-meta-${row().id}`}
        >
          {meta()}
        </Text>
      </If>
      <Text
        class="text-(length:--text-caption) text-ink-2"
        testID={`${rowID()}-value`}
      >
        {counts()}
      </Text>
      <If when={row().error !== undefined}>
        <Text
          class="text-(length:--text-micro) text-danger-text"
          testID={`settings-plugin-error-${row().id}`}
        >
          {row().error ?? ""}
        </Text>
      </If>
      <If when={stateHint() !== ""}>
        <Text
          class="text-(length:--text-micro) text-ink-3"
          testID={`settings-plugin-hint-${row().id}`}
        >
          {stateHint()}
        </Text>
      </If>
      <If when={actionError() !== ""}>
        <View role="alert" accessibilityLiveRegion="polite">
          <Text
            class="text-(length:--text-micro) text-danger-text"
            testID={`settings-plugin-action-error-${row().id}`}
          >
            {actionError()}
          </Text>
        </View>
      </If>
      <If
        when={
          row().managed &&
          (active() || canEnable() || row().source === "nsh")
        }
      >
        <View class="flex-row flex-wrap items-center gap-2">
          <If when={active()}>
            <View class="flex-row flex-wrap items-center gap-2">
              <Button
                label={t("settings.pluginDisable")}
                accessibilityLabel={t("settings.pluginDisableLabel", {
                  id: row().id,
                })}
                variant="secondary"
                size="sm"
                compactTouch={props.mobile}
                disabled={busy() || confirmRemove()}
                busy={busyAction() === "disable"}
                onPress={() => runAction("disable")}
                testID={`settings-plugin-disable-${row().id}`}
              />
              <If when={row().source === "host"}>
                <Button
                  label={t("settings.pluginReload")}
                  accessibilityLabel={t("settings.pluginReloadLabel", {
                    id: row().id,
                  })}
                  variant="secondary"
                  size="sm"
                  compactTouch={props.mobile}
                  disabled={busy() || confirmRemove()}
                  busy={busyAction() === "reload"}
                  onPress={() => runAction("reload")}
                  testID={`settings-plugin-reload-${row().id}`}
                />
              </If>
            </View>
          </If>
          <If when={!active() && canEnable()}>
            <Button
              label={t("settings.pluginEnable")}
              accessibilityLabel={t("settings.pluginEnableLabel", {
                id: row().id,
              })}
              variant="secondary"
              size="sm"
              compactTouch={props.mobile}
              disabled={busy() || enableBlocked() || confirmRemove()}
              busy={busyAction() === "enable"}
              onPress={() => runAction("enable")}
              testID={`settings-plugin-enable-${row().id}`}
            />
          </If>
          <If when={row().source === "nsh"}>
            <Button
              label={t("settings.pluginUninstall")}
              accessibilityLabel={t("settings.pluginUninstallLabel", {
                id: row().id,
              })}
              variant="danger"
              size="sm"
              compactTouch={props.mobile}
              disabled={busy() || confirmRemove()}
              onPress={() => {
                actionError.set("");
                removeError.set("");
                confirmRemove.set(true);
              }}
              testID={`settings-plugin-uninstall-${row().id}`}
            />
          </If>
        </View>
      </If>
      <If when={row().managed && row().source === "nsh" && confirmRemove()}>
        <View
          role="alert"
          accessibilityLiveRegion="polite"
          class="flex-col gap-2 rounded-(--r-input) border border-danger bg-card p-3"
          testID={`settings-plugin-uninstall-prompt-${row().id}`}
        >
          <Text class="text-(length:--text-caption) text-ink-1">
            {t("settings.pluginUninstallConfirm", { id: row().id })}
          </Text>
          <If when={removeError() !== ""}>
            <Text
              class="text-(length:--text-micro) text-danger-text"
              testID={`settings-plugin-remove-error-${row().id}`}
            >
              {removeError()}
            </Text>
          </If>
          <View class="flex-row items-center justify-end gap-2">
            <Button
              label={t("settings.pluginCancel")}
              accessibilityLabel={t("settings.pluginCancelLabel", {
                id: row().id,
              })}
              variant="ghost"
              size="sm"
              compactTouch={props.mobile}
              disabled={busy()}
              onPress={() => {
                confirmRemove.set(false);
                removeError.set("");
              }}
              testID={`settings-plugin-uninstall-cancel-${row().id}`}
            />
            <Button
              label={t("settings.pluginUninstall")}
              accessibilityLabel={t("settings.pluginUninstallLabel", {
                id: row().id,
              })}
              variant="danger"
              size="sm"
              compactTouch={props.mobile}
              disabled={busy()}
              busy={busyAction() === "remove"}
              onPress={removeRow}
              testID={`settings-plugin-uninstall-confirm-${row().id}`}
            />
          </View>
        </View>
      </If>
    </View>
  );
}

function PluginGroup(props: { workspace: TerminalWorkspace; mobile: boolean }) {
  const pluginRows = computed<PluginOwnerView[]>(() => {
    props.workspace.pluginRevision();
    const kernel = props.workspace.plugins.kernel;
    const snapshot = kernel.snapshot();
    const managed = props.workspace.extensionControl.list();
    const seen = new Set(managed.map((entry) => entry.id));
    const rows: PluginOwnerView[] = managed.map((entry) => ({
      id: entry.id,
      source: entry.source,
      version: entry.version,
      build: entry.build,
      trusted: entry.trusted,
      state: entry.state,
      managed: true,
      ...(entry.error === undefined ? {} : { error: entry.error }),
      commands: entry.contributions.commands,
      ui: entry.contributions.ui,
      settings: entry.contributions.settings,
      diagnostics: entry.contributions.diagnostics,
    }));
    for (const owner of snapshot.owners) {
      if (owner.id === CUSTOM_THEME_OWNER) continue;
      if (seen.has(owner.id)) continue;
      rows.push({
        id: owner.id,
        source: "host",
        version: "",
        build: 0,
        trusted: owner.trusted,
        state: "running",
        managed: false,
        commands: snapshot.commands.filter((item) => item.owner === owner.id)
          .length,
        ui: snapshot.ui.filter((item) => item.owner === owner.id).length,
        settings: kernel.listSettingDefs(owner.id).length,
        diagnostics: kernel.diagnostics(owner.id).length,
      });
    }
    return rows.sort((a, b) => a.id.localeCompare(b.id));
  });
  const safeMode = computed(() => {
    props.workspace.pluginRevision();
    return props.workspace.extensionControl.safeMode;
  });
  const safeModeBusy = signal(false);
  const safeModeError = signal("");
  const toggleSafeMode = (on: boolean) => {
    if (safeModeBusy()) return;
    safeModeBusy.set(true);
    safeModeError.set("");
    void props.workspace.extensionControl
      .setSafeMode(on)
      .catch(() => safeModeError.set(t("settings.pluginSafeModeFailed")))
      .finally(() => safeModeBusy.set(false));
  };
  const installBusy = signal(false);
  const installOutcome = signal<
    "" | "installed" | "updated" | "failed" | "tooLarge" | "unreadable"
  >("");
  const installID = signal("");
  const installDetail = signal("");
  const removedID = signal("");
  const installHint = computed(() =>
    safeMode()
      ? t("settings.pluginInstallSafeModeHint")
      : t("settings.pluginInstallHint"),
  );
  const installIsError = computed(
    () =>
      installOutcome() === "failed" ||
      installOutcome() === "tooLarge" ||
      installOutcome() === "unreadable",
  );
  const installText = computed(() => {
    switch (installOutcome()) {
      case "installed":
        return t("settings.pluginInstallDone", { id: installID() });
      case "updated":
        return t("settings.pluginInstallUpdated", { id: installID() });
      case "failed":
        return t("settings.pluginInstallFailed");
      case "tooLarge":
        return t("settings.pluginInstallTooLarge", {
          max: String(
            Math.round(NSH_EXTENSION_MAX_PACKAGE_BYTES / (1024 * 1024)),
          ),
        });
      case "unreadable":
        return t("settings.pluginInstallUnreadable");
      default:
        return "";
    }
  });
  const installPackage = () => {
    if (installBusy() || safeMode()) return;
    const control = props.workspace.extensionControl;
    installBusy.set(true);
    void (async () => {
      try {
        const picked = await Picker.pickFiles({
          multiple: false,
          filters: [
            {
              name: t("settings.pluginPackageFilter"),
              extensions: ["nshpkg"],
            },
          ],
          maxSize: NSH_EXTENSION_MAX_PACKAGE_BYTES,
        });
        const first = picked[0];
        if (first === undefined) return;
        // A new file was chosen: drop the prior outcome and uninstall notice
        // only now, so cancelling the picker leaves them visible.
        installOutcome.set("");
        installID.set("");
        installDetail.set("");
        removedID.set("");
        if (first.status !== "read" || first.file === null) {
          installOutcome.set("tooLarge");
          return;
        }
        let bytes: ArrayBuffer;
        try {
          bytes = await first.file.arrayBuffer();
        } catch {
          installOutcome.set("unreadable");
          return;
        }
        const before = new Set(control.list().map((entry) => entry.id));
        const result = await control.install(bytes);
        if (result.ok) {
          installID.set(result.id);
          installOutcome.set(before.has(result.id) ? "updated" : "installed");
        } else {
          installDetail.set(
            sanitizeInlineText(result.error ?? "").slice(0, 300),
          );
          installOutcome.set("failed");
        }
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "";
        installDetail.set(sanitizeInlineText(message).slice(0, 300));
        installOutcome.set("failed");
      } finally {
        installBusy.set(false);
      }
    })();
  };
  const markRemoved = (id: string) => {
    removedID.set(id);
    installOutcome.set("");
    installDetail.set("");
  };
  // Splits the list where the removed package sat so its confirmation stays
  // next to the row the user just acted on instead of jumping to the top.
  const listParts = computed(() => {
    const rows = pluginRows();
    const removed = removedID();
    if (removed === "" || rows.some((row) => row.id === removed)) {
      return { before: rows, after: [] as PluginOwnerView[], notice: false };
    }
    let at = rows.findIndex((row) => row.id.localeCompare(removed) > 0);
    if (at < 0) at = rows.length;
    return {
      before: rows.slice(0, at),
      after: rows.slice(at),
      notice: true,
    };
  });
  const settingDefs = computed(() => {
    props.workspace.pluginRevision();
    return props.workspace.plugins.kernel.listSettingDefs();
  });
  return (
    <>
      <GuideBanner
        text={t("settings.pluginGuide")}
        testID="settings-plugin-guide"
      />
      <If when={props.workspace.pluginSettingsStorageFailed()}>
        <View
          class="rounded-(--r-input) border border-warning/35 bg-warning/10 px-3.5 py-2.5"
          testID="settings-plugin-storage-warning"
        >
          <Text class="text-(length:--text-footnote) text-warning-text">
            {t("settings.pluginStorageWarning")}
          </Text>
        </View>
      </If>
      <If when={props.workspace.profileStorageFailed()}>
        <View
          class="rounded-(--r-input) border border-warning/35 bg-warning/10 px-3.5 py-2.5"
          testID="settings-plugin-profile-warning"
        >
          <Text class="text-(length:--text-footnote) text-warning-text">
            {t("settings.pluginProfileWarning")}
          </Text>
        </View>
      </If>
      <SettingGroup
        title={t("settings.groupPlugin")}
        testID="settings-group-plugin"
      >
        <SettingRow
          label={t("settings.pluginSafeMode")}
          hint={
            safeModeError() !== ""
              ? safeModeError()
              : t("settings.pluginSafeModeHint")
          }
          error={safeModeError() !== ""}
          testID="settings-plugin-safe-mode"
        >
          <Switch
            checked={safeMode()}
            disabled={safeModeBusy()}
            accessibilityLabel={t("settings.pluginSafeMode")}
            testID="settings-plugin-safe-mode-switch"
            onChange={toggleSafeMode}
          />
        </SettingRow>
        <SettingRow
          label={t("settings.pluginInstall")}
          hint={installHint()}
          testID="settings-plugin-install-row"
        >
          <Button
            label={t("settings.pluginInstallAction")}
            variant="secondary"
            size="sm"
            compactTouch={props.mobile}
            disabled={safeMode() || installBusy()}
            busy={installBusy()}
            onPress={installPackage}
            testID="settings-plugin-install"
          />
        </SettingRow>
        <If when={installOutcome() !== ""}>
          <View
            role={installIsError() ? "alert" : "status"}
            accessibilityLiveRegion="polite"
            class="border-b border-sep-row px-3 py-2"
            testID="settings-plugin-install-feedback"
          >
            <Text
              class={`text-(length:--text-caption) ${
                installIsError() ? "text-danger-text" : "text-ink-2"
              }`}
              testID="settings-plugin-install-status"
            >
              {installText()}
            </Text>
            <If when={installDetail() !== ""}>
              <Text
                class="text-(length:--text-micro) text-danger-text"
                testID="settings-plugin-install-detail"
              >
                {installDetail()}
              </Text>
            </If>
          </View>
        </If>
        <If when={pluginRows().length === 0 && !listParts().notice}>
          <SettingRow
            label={t("settings.pluginEmpty")}
            testID="settings-plugin-empty"
            last
          />
        </If>
        <Each of={listParts().before} key={(row) => row.id}>
          {(row, index) => (
            <PluginOwnerRow
              workspace={props.workspace}
              entry={row}
              mobile={props.mobile}
              last={
                index() === listParts().before.length - 1 &&
                !listParts().notice
              }
              onRemoved={markRemoved}
            />
          )}
        </Each>
        <If when={listParts().notice}>
          <View
            role="status"
            accessibilityLiveRegion="polite"
            class={`flex-col gap-1 px-3 py-2.5 ${
              listParts().after.length === 0 ? "" : "border-b border-sep-row"
            }`}
            testID="settings-plugin-uninstall-feedback"
          >
            <Text
              class="text-(length:--text-caption) text-ink-2"
              testID="settings-plugin-uninstall-status"
            >
              {t("settings.pluginUninstallDone", { id: removedID() })}
            </Text>
          </View>
        </If>
        <Each of={listParts().after} key={(row) => row.id}>
          {(row, index) => (
            <PluginOwnerRow
              workspace={props.workspace}
              entry={row}
              mobile={props.mobile}
              last={index() === listParts().after.length - 1}
              onRemoved={markRemoved}
            />
          )}
        </Each>
      </SettingGroup>
      <If when={settingDefs().length > 0}>
        <SettingGroup
          title={t("settings.pluginSettingsGroup")}
          testID="settings-group-plugin-settings"
        >
          <Each of={settingDefs()} key={(def) => `${def.owner}/${def.key}`}>
            {(def, index) => (
              <PluginSettingRow
                workspace={props.workspace}
                setting={def}
                mobile={props.mobile}
                last={index() === settingDefs().length - 1}
              />
            )}
          </Each>
        </SettingGroup>
      </If>
    </>
  );
}

function ShortcutsGroup(props: GroupProps) {
  const shortcutError = signal("");
  const recordShortcut = (id: ShortcutActionId, raw: string) => {
    shortcutError.set("");
    const current = props.config().shortcuts;
    if (raw === "") {
      const next = { ...current };
      delete next[id];
      props.save({ shortcuts: next });
      return;
    }
    const validation = validateKeystroke(raw);
    if (!validation.ok) {
      shortcutError.set(
        t("settings.shortcutInvalid", { error: validation.error }),
      );
      return;
    }
    const canonical = validation.value;
    const apple = appleKeysForPlatform();
    const reserved = isReservedKeystroke(canonical, apple);
    if (reserved !== null) {
      shortcutError.set(t("settings.shortcutReserved", { reason: reserved }));
      return;
    }
    const conflictId = shortcutConflict(current, id, canonical, apple);
    if (conflictId !== null) {
      shortcutError.set(
        t("settings.shortcutConflict", {
          action: t(shortcutTitleKey(conflictId) as TranslationKey),
          key: keymap.label(resolveShortcut(current, conflictId)),
        }),
      );
      return;
    }
    const def = SHORTCUT_DEFS.find((entry) => entry.id === id);
    const defNormalized = def ? normalizeKeystroke(def.defaultKey) : null;
    const next = { ...current };
    if (defNormalized !== null && canonical === defNormalized) {
      delete next[id];
    } else {
      next[id] = canonical;
    }
    props.save({ shortcuts: next });
  };
  return (
    <>
      <GuideBanner
        text={t("settings.shortcutHint")}
        testID="settings-shortcuts-guide"
      />
      <SettingGroup
        title={t("settings.shortcutsGlobal")}
        testID="settings-shortcuts-global"
      >
        <Each of={SHORTCUT_DEFS} key={(def) => def.id}>
          {(def, index) => (
            <SettingRow
              label={t(def().titleKey as TranslationKey)}
              testID={`settings-shortcut-row-${def().id}`}
              last={index() === SHORTCUT_DEFS.length - 1}
            >
              <ShortcutInput
                value={resolveShortcut(props.config().shortcuts, def().id)}
                accessibilityLabel={t(def().titleKey as TranslationKey)}
                testID={`settings-shortcut-${def().id}`}
                onChange={(value) => recordShortcut(def().id, value)}
              />
            </SettingRow>
          )}
        </Each>
      </SettingGroup>
      <If when={shortcutError()}>
        {(message) => (
          <Text
            class="text-(length:--text-caption) text-danger"
            testID="settings-shortcut-error"
          >
            {message()}
          </Text>
        )}
      </If>
      <SettingGroup
        title={t("settings.shortcutsSession")}
        testID="settings-shortcuts-session"
      >
        <SettingRow
          label={t("settings.shortcutAcceptGhost")}
          testID="settings-shortcut-accept-ghost"
        >
          <Kbd
            label={keymap.label("tab")}
            testID="settings-shortcut-accept-ghost-value"
          />
        </SettingRow>
        <SettingRow
          label={t("settings.shortcutDismissGhost")}
          testID="settings-shortcut-dismiss-ghost"
        >
          <Kbd
            label={keymap.label("escape")}
            testID="settings-shortcut-dismiss-ghost-value"
          />
        </SettingRow>
        <SettingRow
          label={t("settings.shortcutEscape")}
          testID="settings-shortcut-escape"
          last
        >
          <Kbd
            label={keymap.label("escape")}
            testID="settings-shortcut-escape-value"
          />
        </SettingRow>
      </SettingGroup>
      <Text
        class="text-(length:--text-caption) text-ink-3"
        testID="settings-shortcut-note"
      >
        {t("settings.shortcutNote")}
      </Text>
    </>
  );
}

function SyncGroup() {
  return (
    <>
      <GuideBanner text={t("settings.syncGuide")} testID="settings-sync-guide" />
      <SettingGroup
        title={t("settings.syncServer")}
        testID="settings-sync-server-group"
      >
        <SettingRow
          label={t("settings.syncServer")}
          hint={t("settings.syncServerHint")}
          value={t("settings.notConfigured")}
          icon="server"
          testID="settings-sync-endpoint"
        />
        <SettingRow
          label={t("settings.syncE2ee")}
          hint={t("settings.syncE2eeHint")}
          value={t("settings.alwaysOn")}
          icon="info"
          testID="settings-sync-e2ee"
          last
        />
      </SettingGroup>
      <SettingGroup title={t("settings.syncScope")} testID="settings-sync-scope">
        <SettingRow
          label={t("settings.syncHosts")}
          hint={t("settings.syncHostsHint")}
          value={t("settings.on")}
          testID="settings-sync-hosts"
        >
          <Switch
            checked
            disabled
            accessibilityLabel={t("settings.syncHosts")}
            testID="settings-sync-hosts-switch"
          />
        </SettingRow>
        <SettingRow
          label={t("settings.syncVault")}
          hint={t("settings.syncVaultHint")}
          value={t("settings.on")}
          testID="settings-sync-vault"
        >
          <Switch
            checked
            disabled
            accessibilityLabel={t("settings.syncVault")}
            testID="settings-sync-vault-switch"
          />
        </SettingRow>
        <SettingRow
          label={t("settings.syncSettings")}
          hint={t("settings.syncSettingsHint")}
          value={t("settings.on")}
          testID="settings-sync-settings"
        >
          <Switch
            checked
            disabled
            accessibilityLabel={t("settings.syncSettings")}
            testID="settings-sync-settings-switch"
          />
        </SettingRow>
        <SettingRow
          label={t("settings.syncSnippets")}
          hint={t("settings.syncSnippetsHint")}
          value={t("settings.on")}
          testID="settings-sync-snippets"
          last
        >
          <Switch
            checked
            disabled
            accessibilityLabel={t("settings.syncSnippets")}
            testID="settings-sync-snippets-switch"
          />
        </SettingRow>
      </SettingGroup>
      <Text
        class="text-(length:--text-caption) text-ink-3"
        testID="settings-sync-red-line"
      >
        {t("settings.syncRedLine")}
      </Text>
      <SettingGroup
        title={t("settings.syncDevices")}
        testID="settings-sync-devices-group"
      >
        <SettingButtonRow
          label={t("settings.syncDevicesRow")}
          hint={t("settings.syncDevicesHint")}
          value={t("settings.deviceCountOne")}
          valueTestID="settings-sync-devices-value"
          disabled
          chevron
          testID="settings-sync-devices-row"
        />
        <SettingRow
          label={t("settings.syncConflict")}
          hint={t("settings.syncConflictHint")}
          testID="settings-sync-conflict"
          last
        >
          <Segmented<"keep_both" | "newest">
            value="keep_both"
            disabled
            accessibilityLabel={t("settings.syncConflict")}
            options={[
              {
                value: "keep_both",
                label: t("settings.syncKeepBoth"),
                testID: "settings-sync-conflict-keep_both",
              },
              {
                value: "newest",
                label: t("settings.syncNewest"),
                testID: "settings-sync-conflict-newest",
              },
            ]}
          />
        </SettingRow>
      </SettingGroup>
    </>
  );
}

function SecurityGroup() {
  return (
    <>
      <GuideBanner
        text={t("settings.securityGuide")}
        testID="settings-security-guide"
      />
      <SettingGroup title={t("settings.appLock")} testID="settings-security-lock">
        <SettingRow
          label={t("settings.biometricLock")}
          hint={t("settings.biometricLockHint")}
          value={t("settings.off")}
          icon="key"
          testID="settings-security-biometric"
        >
          <Switch
            checked={false}
            disabled
            accessibilityLabel={t("settings.biometricLock")}
            testID="settings-security-biometric-switch"
          />
        </SettingRow>
        <SettingRow
          label={t("settings.autoLock")}
          hint={t("settings.autoLockHint")}
          icon="clock"
          testID="settings-security-auto-lock"
        >
          <Segmented<"off" | "1m" | "5m">
            value="1m"
            disabled
            accessibilityLabel={t("settings.autoLock")}
            options={[
              {
                value: "off",
                label: t("settings.off"),
                testID: "settings-security-auto-lock-off",
              },
              {
                value: "1m",
                label: t("settings.autoLock1m"),
                testID: "settings-security-auto-lock-1m",
              },
              {
                value: "5m",
                label: t("settings.autoLock5m"),
                testID: "settings-security-auto-lock-5m",
              },
            ]}
          />
        </SettingRow>
        <SettingRow
          label={t("settings.passphrase")}
          hint={t("settings.passphraseHint")}
          value={t("settings.notSet")}
          icon="key"
          testID="settings-security-passphrase"
          last
        />
      </SettingGroup>
      <SettingGroup
        title={t("settings.afterLock")}
        testID="settings-security-afterlock"
      >
        <SettingRow
          label={t("settings.hideBlocks")}
          hint={t("settings.hideBlocksHint")}
          value={t("settings.on")}
          icon="doc"
          testID="settings-security-hide-blocks"
        >
          <Switch
            checked
            disabled
            accessibilityLabel={t("settings.hideBlocks")}
            testID="settings-security-hide-blocks-switch"
          />
        </SettingRow>
        <SettingRow
          label={t("settings.redactNotifications")}
          hint={t("settings.redactNotificationsHint")}
          value={t("settings.on")}
          icon="info"
          testID="settings-security-redact-notifications"
          last
        >
          <Switch
            checked
            disabled
            accessibilityLabel={t("settings.redactNotifications")}
            testID="settings-security-redact-notifications-switch"
          />
        </SettingRow>
      </SettingGroup>
    </>
  );
}

function AboutGroup(props: { workspace: TerminalWorkspace }) {
  const info = appInfo();
  const versionText = t("settings.aboutVersionBuild", {
    version: info.version ?? "0.0.0",
    build: info.build ?? 0,
  });
  const updateStatus = signal("");
  const updateBusy = signal(false);
  const actionStatus = signal("");
  const exportComposition = () => {
    actionStatus.set(
      props.workspace.exportCompositionDiagnostics()
        ? t("settings.exportCompositionDone")
        : t("settings.exportCompositionFailed"),
    );
  };
  const checkUpdates = () => {
    updateStatus.set("");
    updateBusy.set(true);
    void checkForUpdate()
      .then((update) => {
        updateStatus.set(
          update === null
            ? t("settings.upToDate")
            : t("settings.updateAvailable", { version: update.version }),
        );
      })
      .catch((cause: unknown) => {
        updateStatus.set(
          t("settings.updateFailed", { error: errorText(cause) }),
        );
      })
      .finally(() => updateBusy.set(false));
  };
  const openRepo = () => {
    actionStatus.set("");
    void openUrl("https://github.com/scanline/scanline")
      .then((result) => {
        if (!result.opened) {
          actionStatus.set(t("settings.openFailed", { error: "no handler" }));
        }
      })
      .catch((cause: unknown) => {
        actionStatus.set(t("settings.openFailed", { error: errorText(cause) }));
      });
  };
  const openConfigDir = () => {
    actionStatus.set("");
    const dir = process.dataDir;
    if (dir === null || dir.length === 0) {
      actionStatus.set(t("settings.pathUnavailable"));
      return;
    }
    void openPath(dir).catch((cause: unknown) => {
      actionStatus.set(t("settings.openFailed", { error: errorText(cause) }));
    });
  };
  return (
    <>
      <View
        class="flex-row items-center gap-3 rounded-(--r-input) border border-sep bg-card p-4"
        testID="settings-about-brand"
      >
        <View class="h-[56px] w-[56px] shrink-0 items-center justify-center rounded-[14px] bg-brand-tint">
          <Text
            class="font-mono text-brand"
            style={{ fontSize: 26, fontWeight: 800 }}
          >
            ❯
          </Text>
        </View>
        <View class="min-w-0 flex-1 flex-col gap-1">
          <View class="flex-row items-center gap-2">
            <Text
              class="font-bold text-ink-title"
              style={{ fontSize: 20, fontWeight: 800 }}
            >
              Scanline
            </Text>
            <View class="shrink-0 rounded-(--r-chip) border border-sep bg-elevated px-2 py-0.5">
              <Text
                class="text-(length:--text-micro) text-ink-2"
                testID="settings-about-version"
              >
                {versionText}
              </Text>
            </View>
          </View>
          <Text class="text-(length:--text-caption) text-ink-3">
            {t("settings.aboutTagline")}
          </Text>
        </View>
      </View>
      <SettingGroup
        title={t("settings.aboutUpdates")}
        testID="settings-about-updates"
      >
        <SettingRow
          label={t("settings.checkUpdates")}
          hint={t("settings.checkUpdatesHint")}
          testID="settings-about-check-update"
          last
        >
          <Button
            label={t("settings.check")}
            size="sm"
            variant="secondary"
            busy={updateBusy()}
            testID="settings-about-check-update-button"
            onPress={checkUpdates}
          />
        </SettingRow>
        <If when={updateStatus()}>
          {(message) => (
            <StatusLine
              text={message()}
              testID="settings-about-update-status"
            />
          )}
        </If>
      </SettingGroup>
      <SettingGroup
        title={t("settings.aboutOpenSource")}
        testID="settings-about-open-source"
      >
        <SettingButtonRow
          label={t("settings.sourceRepo")}
          value="github.com/scanline/scanline"
          valueTestID="settings-about-repo-value"
          chevron
          testID="settings-about-repo"
          onPress={openRepo}
        />
        <SettingRow
          label={t("settings.license")}
          value="MIT"
          mono
          testID="settings-about-license"
        />
        <SettingRow
          label={t("settings.credits")}
          value="nsh · portable-pty · IronRDP · Phosphor CRT theme family"
          testID="settings-about-credits"
          last
        />
      </SettingGroup>
      <SettingGroup
        title={t("settings.diagnostics")}
        testID="settings-about-diagnostics"
      >
        <SettingButtonRow
          label={t("settings.openConfigDir")}
          hint={t("settings.openConfigDirHint")}
          value={configFilePath() ?? t("settings.pathUnavailable")}
          valueTestID="settings-about-open-config-value"
          mono
          icon="folder"
          chevron
          testID="settings-about-open-config"
          onPress={openConfigDir}
        />
        <SettingButtonRow
          label={t("settings.exportComposition")}
          hint={t("settings.exportCompositionHint")}
          icon="export"
          testID="settings-about-export-composition"
          onPress={exportComposition}
        />
        <SettingRow
          label={t("settings.exportLogsNote")}
          testID="settings-about-export-note"
          last
        />
        <If when={actionStatus()}>
          {(message) => (
            <StatusLine
              text={message()}
              testID="settings-about-action-status"
            />
          )}
        </If>
      </SettingGroup>
    </>
  );
}

/** Default endpoint for the drafted provider, or the Default label. */
function AI_DEFAULT_PLACEHOLDER(provider: string): string {
  const kind = AI_PROVIDER_KINDS.find((entry) => entry === provider);
  return kind === undefined ? t("settings.default") : AI_DEFAULT_ENDPOINTS[kind];
}

/** Key-variable candidates for the AI draft provider. */
function AI_KEY_ENV_NAMES_FOR(provider: string): readonly string[] {
  const kind = AI_PROVIDER_KINDS.find((entry) => entry === provider);
  if (kind === undefined) return [];
  return AI_KEY_ENV_BY_PROVIDER[kind];
}

interface GuideBannerProps {
  text: string;
  testID: string;
}

/** Prototype `.guide` banner: brand-tinted explanatory callout. */
function GuideBanner(props: GuideBannerProps) {
  return (
    <View
      class="rounded-(--r-input) border border-brand bg-brand-tint px-3.5 py-3"
      testID={props.testID}
    >
      <Text class="text-(length:--text-caption) text-ink-2">{props.text}</Text>
    </View>
  );
}

interface StatusLineProps {
  text: string;
  testID: string;
}

function StatusLine(props: StatusLineProps) {
  return (
    <View class="border-t border-sep-row px-3 py-2">
      <Text
        class="text-(length:--text-caption) text-ink-2"
        testID={props.testID}
      >
        {props.text}
      </Text>
    </View>
  );
}

interface KbdProps {
  label: string;
  testID: string;
}

function Kbd(props: KbdProps) {
  return (
    <View class="inline-flex h-[24px] items-center justify-center rounded-[6px] border border-sep bg-fill-input px-2">
      <Text
        class="font-mono text-(length:--text-caption) font-semibold text-ink-1"
        testID={props.testID}
      >
        {props.label}
      </Text>
    </View>
  );
}

interface SettingGroupProps {
  title: string;
  testID: string;
  children?: JSX.Element;
}

function SettingGroup(props: SettingGroupProps) {
  return (
    <View
      class="flex-col overflow-hidden rounded-(--r-input) border border-sep bg-card"
      testID={props.testID}
    >
      <View class="border-b border-sep-row bg-elevated px-3 py-1.5">
        <Text class="text-(length:--text-micro) font-semibold text-ink-3">
          {props.title}
        </Text>
      </View>
      {props.children}
    </View>
  );
}

interface SettingRowProps {
  label: string;
  hint?: string;
  /** Renders the hint as an error message. */
  error?: boolean;
  value?: string;
  testID: string;
  icon?: IconName;
  mono?: boolean;
  last?: boolean;
  children?: JSX.Element;
}

function SettingRow(props: SettingRowProps) {
  const stacked =
    props.hint !== undefined ||
    props.children !== undefined ||
    props.value === undefined;
  return (
    <View
      class={`min-h-[42px] flex-row items-center gap-3 px-3 py-2 ${
        props.last ? "" : "border-b border-sep-row"
      }`}
      testID={props.testID}
    >
      <If when={props.icon}>
        {(name) => <Icon name={name()} size={16} tone="ink-3" />}
      </If>
      <View
        class={`flex-col gap-0.5 ${
          stacked ? "min-w-0 flex-1" : "shrink-0"
        }`}
        style={stacked ? undefined : { width: 136 }}
      >
        <Text class="text-(length:--text-caption) text-ink-2">
          {props.label}
        </Text>
        <If when={props.hint}>
          {(hint) => (
            <Text
              class={`text-(length:--text-micro) ${
                props.error ? "text-danger-text" : "text-ink-3"
              }`}
              testID={`${props.testID}-hint`}
            >
              {hint()}
            </Text>
          )}
        </If>
      </View>
      <If when={props.value}>
        {(value) => (
          <Text
            class={`text-(length:--text-caption) text-ink-1 ${
              props.mono ? "font-mono" : ""
            } ${
              stacked
                ? "max-w-[55%] min-w-0 shrink-0 truncate"
                : "min-w-0 flex-1 truncate"
            }`}
            style={stacked ? undefined : { minWidth: 0 }}
            testID={`${props.testID}-value`}
          >
            {value()}
          </Text>
        )}
      </If>
      <If when={props.children !== undefined}>
        <View class="shrink-0 flex-row items-center gap-2">
          {props.children}
        </View>
      </If>
    </View>
  );
}

interface SettingButtonRowProps {
  label: string;
  hint?: string;
  value?: string;
  valueTestID?: string;
  testID: string;
  icon?: IconName;
  mono?: boolean;
  disabled?: boolean;
  touch?: boolean;
  chevron?: boolean;
  last?: boolean;
  accessibilityLabel?: string;
  onPress?: () => void;
}

/** Pressable settings row (navigation/action): label, optional value, chevron. */
function SettingButtonRow(props: SettingButtonRowProps) {
  return (
    <BaseButton
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      disabled={props.disabled}
      onPress={() => props.onPress?.()}
      testID={props.testID}
      class={`${props.touch ? "min-h-[44px]" : "min-h-[42px]"} flex-row items-center gap-3 px-3 py-2 text-left transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none disabled:opacity-40 ${
        props.disabled ? "" : "hover:bg-tint active:bg-fill-search"
      } ${props.last ? "" : "border-b border-sep-row"}`}
    >
      <If when={props.icon}>
        {(name) => <Icon name={name()} size={16} tone="ink-3" />}
      </If>
      <View class="min-w-0 flex-1 flex-col gap-0.5">
        <Text class="text-(length:--text-caption) text-ink-2">
          {props.label}
        </Text>
        <If when={props.hint}>
          {(hint) => (
            <Text class="text-(length:--text-micro) text-ink-3">{hint()}</Text>
          )}
        </If>
      </View>
      <If when={props.value}>
        {(value) => (
          <Text
            class={`max-w-[55%] min-w-0 shrink-0 truncate text-(length:--text-caption) text-ink-1 ${
              props.mono ? "font-mono" : ""
            }`}
            testID={props.valueTestID ?? `${props.testID}-value`}
          >
            {value()}
          </Text>
        )}
      </If>
      <If when={props.chevron}>
        <Icon name="chevron-right" size={14} tone="ink-3" />
      </If>
    </BaseButton>
  );
}
