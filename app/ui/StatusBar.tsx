import {
  computed,
  horizontalSizeClass,
  Text,
  View,
  type Accessor,
} from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import { aiProviderName } from "../ai/client";
import type { PluginStatusItem, StatusSlotTone } from "../kernel/uiSlots";
import type { CrtTheme } from "../settings/config";

export type SessionStatus = "starting" | "running" | "exited" | "failed";

/** Live scrollback-search count mirrored in the status strip. */
export interface SearchStatus {
  /** 1-based current match; 0 when there is none. */
  current: number;
  total: number;
  invalid: boolean;
  truncated: boolean;
}

/** Configured AI provider indicator; null when no provider is configured. */
export interface AiStatus {
  provider: "ollama" | "openai" | "anthropic";
  local: boolean;
}

/** Visible completion suggestion source, labeled so local history is never
 * mistaken for model output (and local vs remote models stay distinct). */
export interface CompletionStatus {
  source: "history" | "model";
  provider?: "ollama" | "openai" | "anthropic" | null;
  local?: boolean;
}

/** Agent activity mirrored in the status strip (click opens the radar). */
export interface AgentStatus {
  total: number;
  waiting: number;
  /** Name of the focused session's open agent, or "" when none. */
  activeAgent: string;
}

export interface StatusBarProps {
  /** Lifecycle state of the terminal session. */
  status: SessionStatus;
  /** Child process id, or 0 before spawn. */
  pid: number;
  /** PTY columns. */
  cols: number;
  /** PTY rows. */
  rows: number;
  /** Exit code when the child process exited; null or 0 shows no detail. */
  exitCode: number | null;
  /** Spawn or runtime error text, when the session failed. */
  error: string;
  /** Active CRT palette shown as a label in the regular layout. */
  theme: CrtTheme;
  /** Open scrollback search with a non-empty query; null hides the segment. */
  search?: SearchStatus | null;
  /** Configured AI provider shown in the regular layout; null hides it. */
  ai?: AiStatus | null;
  /** Visible ghost completion source; null hides the segment. */
  completion?: CompletionStatus | null;
  /** A gated command is waiting for the user's approval decision. */
  approvalPending?: boolean;
  /** Push view occupying the workspace (trust rules / block detail); empty hides. */
  viewLabel?: string;
  /** Agent activity summary; null hides the segment. */
  agent?: AgentStatus | null;
  /** Opens the Agent activity radar. */
  onAgentPress?: () => void;
  /** Plugin status-strip contributions from the `status.left` slot. */
  pluginLeft?: PluginStatusItem[];
  /** Plugin status-strip contributions from the `status.right` slot. */
  pluginRight?: PluginStatusItem[];
  /** Runs the command behind a clickable plugin status item. */
  onPluginItemPress?: (item: PluginStatusItem) => void;
}

const STATUS: Record<SessionStatus, { dot: string; labelKey: TranslationKey }> = {
  starting: { dot: "bg-warning", labelKey: "status.starting" },
  running: { dot: "bg-success", labelKey: "status.running" },
  exited: { dot: "bg-ink-3", labelKey: "status.exited" },
  failed: { dot: "bg-danger", labelKey: "status.failed" },
};

const THEME_LABEL: Record<CrtTheme, TranslationKey> = {
  phosphor: "theme.phosphorCrt",
  amber: "theme.amberCrt",
  ice: "theme.iceCrt",
};

const isRegular = () => horizontalSizeClass() === "regular";

const PLUGIN_TONE_CLASS: Record<StatusSlotTone, string> = {
  default: "text-ink-2",
  accent: "text-primary",
  warning: "text-warning-text",
  danger: "text-danger-text",
};

function PluginStatusPill(props: {
  item: Accessor<PluginStatusItem>;
  onPress?: (item: PluginStatusItem) => void;
}) {
  const clickable = computed(() => props.item().commandId !== undefined);
  const toneClass = computed(() => PLUGIN_TONE_CLASS[props.item().tone]);
  const tooltip = computed(() => props.item().tooltip ?? props.item().label);
  return (
    <View
      role={clickable() ? "button" : undefined}
      accessibilityLabel={tooltip()}
      testID={`status-plugin-${props.item().id}`}
      onPress={
        clickable() ? () => props.onPress?.(props.item()) : undefined
      }
      class={`shrink-0 flex-row items-center rounded-(--r-seg) ${clickable() ? "px-1.5 py-0.5 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none" : ""}`}
      style={{ minWidth: 0 }}
    >
      <Text
        class={`truncate text-(length:--text-caption) ${toneClass()}`}
        style={{ minWidth: 0 }}
      >
        {props.item().label}
      </Text>
    </View>
  );
}

/** Bottom status strip: session state at the left, PTY size at the right. */
export function StatusBar(props: StatusBarProps) {
  const pluginLeft = computed(() => {
    const items = props.pluginLeft ?? [];
    return isRegular() ? items : items.slice(0, 1);
  });
  const pluginRight = computed(() => {
    const items = props.pluginRight ?? [];
    return isRegular() ? items : items.slice(0, 1);
  });
  const completionLabel = computed(() => {
    const completion = props.completion;
    if (completion === null || completion === undefined) return "";
    if (completion.source === "history") return t("status.completionHistory");
    const provider = aiProviderName(completion.provider ?? "ollama");
    return completion.local
      ? t("status.completionModelLocal", { provider })
      : t("status.completionModelRemote", { provider });
  });
  const aiLabel = computed(() => {
    const ai = props.ai;
    if (ai === null || ai === undefined) return "";
    const provider = aiProviderName(ai.provider);
    return ai.local
      ? t("status.aiProviderLocal", { provider })
      : t("status.aiProvider", { provider });
  });
  const agentLabelText = computed(() => {
    const agent = props.agent;
    if (agent === null || agent === undefined || agent.total <= 0) return "";
    if (agent.waiting > 0) {
      return t("status.agentWaiting", { count: agent.waiting });
    }
    if (agent.activeAgent.length > 0) {
      return t("status.agentActive", { agent: agent.activeAgent });
    }
    return t("status.agentCount", { count: agent.total });
  });
  const agentWaiting = computed(() => (props.agent?.waiting ?? 0) > 0);
  return (
    <View class="h-(--statusbar-h) shrink-0 flex-row items-center justify-between gap-2 border-t border-sep bg-elevated px-3">
      <View class="flex-1 flex-row items-center gap-2" style={{ minWidth: 0 }}>
        <If when={(props.viewLabel ?? "").length > 0}>
          <Text
            class="truncate text-(length:--text-caption) text-ink-2"
            style={{ minWidth: 0 }}
            testID="status-view"
          >
            {props.viewLabel ?? ""}
          </Text>
        </If>
        <If when={(props.viewLabel ?? "").length === 0}>
        <View
          role="status"
          accessibilityLiveRegion="polite"
          class="flex-row items-center gap-2"
          style={{ minWidth: 0 }}
        >
          <View
            class={`size-2 shrink-0 rounded-(--r-capsule) transition-colors duration-[120ms] motion-reduce:transition-none ${STATUS[props.status].dot}`}
          />
          <Text class="shrink-0 text-(length:--text-caption) text-ink-2">
            {t(STATUS[props.status].labelKey)}
          </Text>
          <If when={props.exitCode}>
            {(code) => (
              <Text class="text-(length:--text-caption) text-ink-2">
                {t("status.exitCode", { code: code() })}
              </Text>
            )}
          </If>
          <If when={props.error}>
            {(message) => (
              <Text
                class="truncate text-(length:--text-caption) text-ink-2"
                style={{ minWidth: 0 }}
              >
                {message()}
              </Text>
            )}
          </If>
        </View>
        <If when={props.pid > 0 && isRegular()}>
          <Text class="shrink-0 text-(length:--text-caption) text-ink-2">
            {t("status.pid", { pid: props.pid })}
          </Text>
        </If>
        <If when={props.search}>
          {(search) => (
            <View
              role="status"
              accessibilityLiveRegion="polite"
              class="shrink-0 flex-row items-center"
              style={{ minWidth: 0 }}
            >
              <If when={search().invalid}>
                <Text class="shrink-0 text-(length:--text-caption) text-ink-2">
                  {t("search.statusInvalid")}
                </Text>
              </If>
              <If when={!search().invalid && search().total <= 0}>
                <Text class="shrink-0 text-(length:--text-caption) text-ink-2 tabular-nums">
                  {t("search.statusNone")}
                </Text>
              </If>
              <If when={!search().invalid && search().total > 0 && search().truncated}>
                <Text class="shrink-0 text-(length:--text-caption) text-ink-2 tabular-nums">
                  {t("search.statusTruncated", {
                    current: search().current,
                    total: search().total,
                  })}
                </Text>
              </If>
              <If when={!search().invalid && search().total > 0 && !search().truncated}>
                <Text class="shrink-0 text-(length:--text-caption) text-ink-2 tabular-nums">
                  {t("search.status", {
                    current: search().current,
                    total: search().total,
                  })}
                </Text>
              </If>
            </View>
          )}
        </If>
        <If when={agentLabelText().length > 0}>
          <View
            role="button"
            accessibilityLabel={agentLabelText()}
            testID="status-agent"
            onPress={() => props.onAgentPress?.()}
            class="shrink-0 flex-row items-center gap-1.5 rounded-(--r-seg) px-1.5 py-0.5 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none"
            style={{ minWidth: 0 }}
          >
            <If when={agentWaiting()}>
              <View class="size-2 shrink-0 rounded-(--r-capsule) bg-warning" />
            </If>
            <Text
              class={`truncate text-(length:--text-caption) ${agentWaiting() ? "text-warning-text" : "text-ink-2"}`}
              style={{ minWidth: 0 }}
            >
              {agentLabelText()}
            </Text>
          </View>
        </If>
        <If when={props.approvalPending === true}>
          <View
            role="status"
            accessibilityLiveRegion="polite"
            class="shrink-0 flex-row items-center gap-1.5"
            style={{ minWidth: 0 }}
          >
            <View class="size-2 shrink-0 rounded-(--r-capsule) bg-warning" />
            <Text
              class="truncate text-(length:--text-caption) text-warning-text"
              style={{ minWidth: 0 }}
              testID="status-approval"
            >
              {t("status.approvalPending")}
            </Text>
          </View>
        </If>
        <Each of={pluginLeft()} key={(item) => item.id}>
          {(item) => (
            <PluginStatusPill item={item} onPress={props.onPluginItemPress} />
          )}
        </Each>
        <If when={completionLabel().length > 0}>
          <Text
            class="truncate text-(length:--text-caption) text-ink-2"
            style={{ minWidth: 0 }}
            testID="status-completion"
          >
            {completionLabel()}
          </Text>
        </If>
        </If>
      </View>
      <View class="shrink-0 flex-row items-center gap-3">
        <Each of={pluginRight()} key={(item) => item.id}>
          {(item) => (
            <PluginStatusPill item={item} onPress={props.onPluginItemPress} />
          )}
        </Each>
        <If when={(props.viewLabel ?? "").length === 0 && isRegular() && aiLabel().length > 0}>
          <Text
            class="text-(length:--text-caption) text-ink-2"
            testID="status-ai"
          >
            {aiLabel()}
          </Text>
        </If>
        <If when={(props.viewLabel ?? "").length === 0}>
          <Text class="text-(length:--text-caption) text-ink-2">
            {props.cols} × {props.rows}
          </Text>
        </If>
        <If when={isRegular()}>
          <Text class="text-(length:--text-caption) text-ink-2">
            {t(THEME_LABEL[props.theme])}
          </Text>
        </If>
      </View>
    </View>
  );
}
