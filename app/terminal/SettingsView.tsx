import { Button as BaseButton } from "nsh/base";
import {
  computed,
  Scroll,
  signal,
  Text,
  token,
  View,
  type Accessor,
  type JSX,
} from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import { aiProviderName } from "../ai/client";
import { keybarPresetFor, type AppConfig, type CrtTheme } from "../settings/config";
import { configFilePath } from "../settings/runtime";
import { Icon, type IconName } from "../ui/Icon";
import { isMobilePlatform } from "../ui/platform";
import type { SettingsGroupId, TerminalWorkspace } from "./workspace";

const THEME_KEYS: Record<CrtTheme, TranslationKey> = {
  phosphor: "theme.phosphorCrt",
  amber: "theme.amberCrt",
  ice: "theme.iceCrt",
};

export const SETTINGS_GROUP_TITLE: Record<SettingsGroupId, TranslationKey> = {
  appearance: "settings.groupAppearance",
  terminal: "settings.groupTerminal",
  ai: "settings.groupAi",
  config: "settings.groupConfig",
};

interface MobileGroupDef {
  id: SettingsGroupId;
  icon: IconName;
  testID: string;
}

/** Mobile group list rows (design spec §7.6): the desktop left nav, listified. */
const MOBILE_GROUPS: readonly MobileGroupDef[] = [
  { id: "appearance", icon: "sliders", testID: "settings-mobile-row-appearance" },
  { id: "terminal", icon: "terminal", testID: "settings-mobile-row-terminal" },
  { id: "ai", icon: "sparkles", testID: "settings-mobile-row-ai" },
  { id: "config", icon: "doc", testID: "settings-mobile-row-config" },
];

/** Desktop left group navigation (design spec §3.1, `settings.html`). */
const DESKTOP_GROUPS: readonly MobileGroupDef[] = [
  { id: "appearance", icon: "sliders", testID: "settings-nav-appearance" },
  { id: "terminal", icon: "terminal", testID: "settings-nav-terminal" },
  { id: "ai", icon: "sparkles", testID: "settings-nav-ai" },
  { id: "config", icon: "doc", testID: "settings-nav-config" },
];

export interface SettingsViewProps {
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
}

/**
 * Settings view (M4 activity rail, `settings.html`): a read-only live
 * summary of the current `scanline.toml` values. Editing stays in the file
 * for now — the watcher applies saved changes live without a restart — so
 * this view never diverges from the running configuration. On mobile
 * (§7.6 / `settings-mobile.html`) the same groups become a list; tapping a
 * group pushes its content with the app bar's back button.
 */
export function SettingsView(props: SettingsViewProps) {
  const workspace = props.workspace;
  const config = props.config;
  const mobile = isMobilePlatform();
  const selected = signal<SettingsGroupId>("appearance");
  const themeLabel = computed(() => t(THEME_KEYS[config().theme]));
  const scanlinesLabel = computed(() =>
    config().scanlines ? t("settings.on") : t("settings.off"),
  );
  const fontFamily = computed(
    () => config().fontFamily ?? t("settings.default"),
  );
  const fontSize = computed(() =>
    config().fontSize === null
      ? t("settings.default")
      : t("settings.pxValue", { px: config().fontSize ?? 0 }),
  );
  const lineHeight = computed(() =>
    config().lineHeight === null
      ? t("settings.default")
      : t("settings.pxValue", { px: config().lineHeight ?? 0 }),
  );
  const scrollback = computed(() =>
    config().scrollback === null
      ? t("settings.default")
      : String(config().scrollback ?? ""),
  );
  const aiProvider = computed(() => {
    const provider = config().ai.provider;
    return provider === null
      ? t("settings.notConfigured")
      : aiProviderName(provider);
  });
  const aiEndpoint = computed(
    () => config().ai.endpoint ?? t("settings.default"),
  );
  const aiModel = computed(() => config().ai.model ?? t("settings.default"));
  const aiGhost = computed(() =>
    config().ai.ghostCompletion ? t("settings.on") : t("settings.off"),
  );
  const aiExplain = computed(() =>
    config().ai.explain ? t("settings.on") : t("settings.off"),
  );
  const aiTimeout = computed(() =>
    t("settings.msValue", { ms: config().ai.timeoutMs }),
  );
  const configPath = computed(
    () => configFilePath() ?? t("settings.pathUnavailable"),
  );
  const keybarSummary = computed(() => {
    const keys = config().keybar.keys;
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
      config: configPath(),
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
}

/** One settings group content page (shared by desktop nav and mobile push). */
function SettingsGroupDetail(props: SettingsGroupDetailProps) {
  const workspace = props.workspace;
  const config = props.config;
  const mobile = isMobilePlatform();
  const themeLabel = computed(() => t(THEME_KEYS[config().theme]));
  const scanlinesLabel = computed(() =>
    config().scanlines ? t("settings.on") : t("settings.off"),
  );
  const fontFamily = computed(
    () => config().fontFamily ?? t("settings.default"),
  );
  const fontSize = computed(() =>
    config().fontSize === null
      ? t("settings.default")
      : t("settings.pxValue", { px: config().fontSize ?? 0 }),
  );
  const lineHeight = computed(() =>
    config().lineHeight === null
      ? t("settings.default")
      : t("settings.pxValue", { px: config().lineHeight ?? 0 }),
  );
  const scrollback = computed(() =>
    config().scrollback === null
      ? t("settings.default")
      : String(config().scrollback ?? ""),
  );
  const aiProvider = computed(() => {
    const provider = config().ai.provider;
    return provider === null
      ? t("settings.notConfigured")
      : aiProviderName(provider);
  });
  const aiEndpoint = computed(
    () => config().ai.endpoint ?? t("settings.default"),
  );
  const aiModel = computed(() => config().ai.model ?? t("settings.default"));
  const aiGhost = computed(() =>
    config().ai.ghostCompletion ? t("settings.on") : t("settings.off"),
  );
  const aiExplain = computed(() =>
    config().ai.explain ? t("settings.on") : t("settings.off"),
  );
  const aiTimeout = computed(() =>
    t("settings.msValue", { ms: config().ai.timeoutMs }),
  );
  const configPath = computed(
    () => configFilePath() ?? t("settings.pathUnavailable"),
  );
  const keybarSummary = computed(() => {
    const keys = config().keybar.keys;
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

  return (
    <>
      <If when={props.group() === "appearance"}>
        <SettingGroup
          title={t("settings.groupAppearance")}
          testID="settings-group-appearance"
        >
          <SettingRow
            label={t("settings.theme")}
            value={themeLabel()}
            testID="settings-theme"
          />
          <SettingRow
            label={t("settings.scanlines")}
            value={scanlinesLabel()}
            testID="settings-scanlines"
            last
          />
        </SettingGroup>
      </If>
      <If when={props.group() === "terminal"}>
        <SettingGroup
          title={t("settings.groupTerminal")}
          testID="settings-group-terminal"
        >
          <SettingRow
            label={t("settings.fontFamily")}
            value={fontFamily()}
            mono
            testID="settings-font-family"
          />
          <SettingRow
            label={t("settings.fontSize")}
            value={fontSize()}
            testID="settings-font-size"
          />
          <SettingRow
            label={t("settings.lineHeight")}
            value={lineHeight()}
            testID="settings-line-height"
          />
          <SettingRow
            label={t("settings.scrollback")}
            value={scrollback()}
            testID="settings-scrollback"
          />
          <If
            when={mobile}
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
              onPress={() => workspace.openKeybarEditor("settings")}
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
      </If>
      <If when={props.group() === "ai"}>
        <SettingGroup title={t("settings.groupAi")} testID="settings-group-ai">
          <SettingRow
            label={t("settings.aiProvider")}
            value={aiProvider()}
            testID="settings-ai-provider"
          />
          <SettingRow
            label={t("settings.aiEndpoint")}
            value={aiEndpoint()}
            mono
            testID="settings-ai-endpoint"
          />
          <SettingRow
            label={t("settings.aiModel")}
            value={aiModel()}
            mono
            testID="settings-ai-model"
          />
          <SettingRow
            label={t("settings.aiGhost")}
            value={aiGhost()}
            testID="settings-ai-ghost"
          />
          <SettingRow
            label={t("settings.aiExplain")}
            value={aiExplain()}
            testID="settings-ai-explain"
          />
          <SettingRow
            label={t("settings.aiTimeout")}
            value={aiTimeout()}
            testID="settings-ai-timeout"
            last
          />
        </SettingGroup>
      </If>
      <If when={props.group() === "config"}>
        <SettingGroup
          title={t("settings.groupConfig")}
          testID="settings-group-config"
        >
          <SettingRow
            label={t("settings.configPath")}
            value={configPath()}
            mono
            testID="settings-config-path"
            last
          />
        </SettingGroup>
      </If>
    </>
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
  value: string;
  testID: string;
  mono?: boolean;
  last?: boolean;
}

function SettingRow(props: SettingRowProps) {
  return (
    <View
      class={`flex-row items-center gap-3 px-3 py-2 ${props.last ? "" : "border-b border-sep-row"}`}
      testID={props.testID}
    >
      <Text
        class="shrink-0 text-(length:--text-caption) text-ink-2"
        style={{ width: 136 }}
      >
        {props.label}
      </Text>
      <Text
        class={`min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-1 ${props.mono ? "font-mono" : ""}`}
        style={{ minWidth: 0 }}
        testID={`${props.testID}-value`}
      >
        {props.value}
      </Text>
    </View>
  );
}
