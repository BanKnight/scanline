import { computed, Scroll, Text, View, type Accessor, type JSX } from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import { aiProviderName } from "../ai/client";
import type { AppConfig, CrtTheme } from "../settings/config";
import { configFilePath } from "../settings/runtime";

const THEME_KEYS: Record<CrtTheme, TranslationKey> = {
  phosphor: "theme.phosphorCrt",
  amber: "theme.amberCrt",
  ice: "theme.iceCrt",
};

export interface SettingsViewProps {
  config: Accessor<AppConfig>;
}

/**
 * Settings view (M4 activity rail, `settings.html`): a read-only live
 * summary of the current `scanline.toml` values. Editing stays in the file
 * for now — the watcher applies saved changes live without a restart — so
 * this view never diverges from the running configuration.
 */
export function SettingsView(props: SettingsViewProps) {
  const config = props.config;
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

  return (
    <View
      class="absolute inset-0 flex-col bg-base"
      style={{ zIndex: 1 }}
      testID="settings-view"
    >
      <Scroll
        class="flex-1 min-h-0"
        contentClass="flex-col gap-3 px-4 py-4"
        testID="settings-body"
      >
        <View class="flex-col gap-1">
          <Text
            class="text-(length:--text-callout) font-bold text-ink-title"
            testID="settings-title"
          >
            {t("settings.title")}
          </Text>
          <Text
            class="text-(length:--text-caption) text-ink-3"
            testID="settings-note"
          >
            {t("settings.note")}
          </Text>
        </View>
        <SettingGroup title={t("settings.groupAppearance")} testID="settings-group-appearance">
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
        <SettingGroup title={t("settings.groupTerminal")} testID="settings-group-terminal">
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
            last
          />
        </SettingGroup>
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
        <SettingGroup title={t("settings.groupConfig")} testID="settings-group-config">
          <SettingRow
            label={t("settings.configPath")}
            value={configPath()}
            mono
            testID="settings-config-path"
            last
          />
        </SettingGroup>
      </Scroll>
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
