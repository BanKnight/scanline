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
import type { SessionType } from "../terminal/workspace";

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

/** Tunnel session status mirrored in the status strip (design spec §6.1). */
export interface TunnelStatusInfo {
  title: string;
  status: "connected" | "disconnected";
  summary: string;
  /** Active dynamic (SOCKS5) listen port; null hides the SOCKS5 segment. */
  socksPort: number | null;
}

/** SFTP session status mirrored in the status strip (design spec §6.1). */
export interface SftpStatusInfo {
  /** `user@host` shown at the left. */
  userHost: string;
  /** Dual-pane layout active (desktop only). */
  dual: boolean;
  /** Round-trip latency of the last listing (ms); null hides the segment. */
  latencyMs: number | null;
  /** Transfers still queued or active. */
  queueCount: number;
  connected: boolean;
}

/** Agent activity mirrored in the status strip (click opens the radar). */
export interface AgentStatus {
  total: number;
  waiting: number;
  /** Waiting rows that belong to a hosted agent vs an OSC 7501 program. */
  waitingAgents?: number;
  waitingPrograms?: number;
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
  /** Active theme id shown as a label in the regular layout. */
  theme: string;
  /** Localized label resolved from the theme registry; falls back to core ids. */
  themeLabel?: string;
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
  /** Focused panel's session type; defaults to `terminal`. */
  panelType?: SessionType;
  /** Tunnel tab occupying the workspace; null hides the tunnel segment. */
  tunnel?: TunnelStatusInfo | null;
  /** SFTP tab occupying the workspace; null hides the SFTP segment. */
  sftp?: SftpStatusInfo | null;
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

const THEME_LABEL: Readonly<Record<string, TranslationKey>> = {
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
  const themeLabel = computed(() => {
    const provided = props.themeLabel ?? "";
    if (provided.length > 0) return provided;
    const key = THEME_LABEL[props.theme];
    return key === undefined ? props.theme : t(key);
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
      const agents = agent.waitingAgents ?? 0;
      const programs = agent.waitingPrograms ?? 0;
      if (agents > 0 && programs > 0) {
        return t("status.waitingMixed", { agents, programs });
      }
      if (agents === 0 && programs > 0) {
        return t("status.programWaiting", { count: programs });
      }
      return t("status.agentWaiting", {
        count: agents > 0 ? agents : agent.waiting,
      });
    }
    if (agent.activeAgent.length > 0) {
      return t("status.agentActive", { agent: agent.activeAgent });
    }
    return t("status.agentCount", { count: agent.total });
  });
  const agentWaiting = computed(() => (props.agent?.waiting ?? 0) > 0);
  const tunnel = computed(() => props.tunnel ?? null);
  const sftp = computed(() => props.sftp ?? null);
  const panelType = computed<SessionType>(() => props.panelType ?? "terminal");
  // Only a terminal panel owns a PTY status/size/theme strip; tunnel, SFTP
  // and the RDP placeholder show their own honest segments instead.
  const terminalStrip = computed(
    () =>
      (props.viewLabel ?? "").length === 0 &&
      tunnel() === null &&
      sftp() === null &&
      panelType() === "terminal",
  );
  const placeholderType = computed(() =>
    panelType() === "rdp" ? panelType() : null,
  );
  const sftpVisible = computed(
    () => (props.viewLabel ?? "").length === 0 && sftp() !== null,
  );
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
        <If when={terminalStrip()}>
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
        <If when={(props.viewLabel ?? "").length === 0 ? placeholderType() : null}>
          {(type) => (
            <View
              role="status"
              accessibilityLiveRegion="polite"
              class="min-w-0 flex-1 flex-row items-center gap-2"
              style={{ minWidth: 0 }}
              testID="status-placeholder"
            >
              <Text
                class="shrink-0 text-(length:--text-caption) text-ink-2"
                testID="status-placeholder-type"
              >
                {t("session.typeRdp")}
              </Text>
              <Each of={pluginLeft()} key={(item) => item.id}>
                {(item) => (
                  <PluginStatusPill item={item} onPress={props.onPluginItemPress} />
                )}
              </Each>
            </View>
          )}
        </If>
        <If when={sftpVisible() ? sftp() : null}>
          {(current) => (
            <View
              role="status"
              accessibilityLiveRegion="polite"
              class="min-w-0 flex-1 flex-row items-center gap-2"
              style={{ minWidth: 0 }}
              testID="status-sftp"
            >
              <View
                class={`size-2 shrink-0 rounded-(--r-capsule) transition-colors duration-[120ms] motion-reduce:transition-none ${
                  current().connected ? "bg-success" : "bg-ink-3"
                }`}
              />
              <Text
                class="truncate text-(length:--text-caption) text-ink-2"
                style={{ minWidth: 0 }}
                testID="status-sftp-host"
              >
                {current().userHost}
              </Text>
              <Text
                class="shrink-0 text-(length:--text-caption) text-ink-3"
                testID="status-sftp-type"
              >
                {t(current().dual ? "sftp.statusDual" : "sftp.statusLabel")}
              </Text>
              <If when={current().latencyMs !== null}>
                <Text
                  class="shrink-0 text-(length:--text-caption) text-ink-3 tabular-nums"
                  testID="status-sftp-latency"
                >
                  {t("sftp.latency", {
                    ms: current().latencyMs ?? 0,
                  })}
                </Text>
              </If>
              <Each of={pluginLeft()} key={(item) => item.id}>
                {(item) => (
                  <PluginStatusPill item={item} onPress={props.onPluginItemPress} />
                )}
              </Each>
            </View>
          )}
        </If>
        <If when={(props.viewLabel ?? "").length === 0 ? tunnel() : null}>
          {(current) => (
            <View
              role="status"
              accessibilityLiveRegion="polite"
              class="min-w-0 flex-1 flex-row items-center gap-2"
              style={{ minWidth: 0 }}
              testID="status-tunnel"
            >
              <View
                class={`size-2 shrink-0 rounded-(--r-capsule) transition-colors duration-[120ms] motion-reduce:transition-none ${
                  current().status === "connected" ? "bg-success" : "bg-ink-3"
                }`}
              />
              <Text
                class="shrink-0 text-(length:--text-caption) text-ink-2"
                testID="status-tunnel-title"
              >
                {current().title}
              </Text>
              <Text class="shrink-0 text-(length:--text-caption) text-ink-3">
                {t("tunnel.statusLabel")}
              </Text>
              <Text
                class="truncate text-(length:--text-caption) text-ink-2"
                style={{ minWidth: 0 }}
                testID="status-tunnel-summary"
              >
                {current().summary}
              </Text>
              <Each of={pluginLeft()} key={(item) => item.id}>
                {(item) => (
                  <PluginStatusPill item={item} onPress={props.onPluginItemPress} />
                )}
              </Each>
            </View>
          )}
        </If>
      </View>
      <View class="shrink-0 flex-row items-center gap-3">
        <If
          when={
            terminalStrip() ||
            tunnel() !== null ||
            sftp() !== null ||
            placeholderType() !== null
          }
        >
          <Each of={pluginRight()} key={(item) => item.id}>
            {(item) => (
              <PluginStatusPill item={item} onPress={props.onPluginItemPress} />
            )}
          </Each>
        </If>
        <If when={sftpVisible() ? sftp() : null}>
          {(current) => (
            <If when={current().connected}>
              <Text
                class="shrink-0 text-(length:--text-caption) text-ink-2 tabular-nums"
                testID="status-sftp-queue"
              >
                {t("sftp.queueCount", { count: current().queueCount })}
              </Text>
            </If>
          )}
        </If>
        <If when={(props.viewLabel ?? "").length === 0 ? tunnel() : null}>
          {(current) => (
            <If when={current().socksPort !== null}>
              <Text
                class="text-(length:--text-caption) text-ink-2 tabular-nums"
                testID="status-tunnel-socks"
              >
                {t("tunnel.socksStatus", { port: current().socksPort ?? 0 })}
              </Text>
            </If>
          )}
        </If>
        <If when={terminalStrip() && isRegular() && aiLabel().length > 0}>
          <Text
            class="text-(length:--text-caption) text-ink-2"
            testID="status-ai"
          >
            {aiLabel()}
          </Text>
        </If>
        <If when={terminalStrip()}>
          <Text class="text-(length:--text-caption) text-ink-2">
            {props.cols} × {props.rows}
          </Text>
        </If>
        <If when={isRegular()}>
          <Text class="text-(length:--text-caption) text-ink-2">
            {themeLabel()}
          </Text>
        </If>
      </View>
    </View>
  );
}
