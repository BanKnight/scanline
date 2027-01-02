import {
  computed,
  horizontalSizeClass,
  keymap,
  Text,
  View,
  type Accessor,
} from "nsh";
import { t } from "nsh/i18n";

import { Icon } from "../ui/Icon";
import { chromeInsets } from "../ui/platform";
import {
  agentStatusKey,
  formatTokens,
  programKindKey,
  type ProgramStatus,
} from "./agent";
import { sanitizeInlineText } from "./safeText";
import type { AgentSummary, TerminalWorkspace } from "./workspace";

export interface AgentRadarProps {
  workspace: TerminalWorkspace;
  /** Brings the newly selected session's pane group into view (compact). */
  onFocusChanged?: () => void;
}

const STATUS_DOT: Record<ProgramStatus, string> = {
  idle: "bg-ink-3",
  working: "bg-primary",
  "waiting-on-user": "bg-warning",
  finished: "bg-success",
  failed: "bg-danger",
};

const STATUS_CHIP: Record<ProgramStatus, string> = {
  idle: "bg-fill-search text-ink-2",
  working: "bg-primary/15 text-primary",
  "waiting-on-user": "bg-warning/15 text-warning-text",
  finished: "bg-success/15 text-success-text",
  failed: "bg-danger/15 text-danger-text",
};

/**
 * Agent activity radar (M4 feature 21, `agent-radar.html`): a non-modal
 * cross-session overview opened from the status bar's Agent segment. Rows
 * list each active agent with its session, latest action and five-state
 * status (waiting first); pressing a row jumps to that session's pane,
 * where an approval still has to clear the trust gate. The footer shows
 * today's reported tokens and opens the trust rules view.
 */
export function AgentRadar(props: AgentRadarProps) {
  const workspace = props.workspace;
  const compact = computed(() => horizontalSizeClass() === "compact");
  const rows = computed(() => workspace.agentSummaries());
  const tokens = computed(() => formatTokens(workspace.tokensToday()));

  keymap.bind(
    "escape",
    () => {
      // A global approval overlay or local close confirmation sits above the
      // radar and owns Esc.
      if (
        workspace.hasGlobalApproval() ||
        workspace.closeConfirmRequest() !== null
      ) {
        return;
      }
      workspace.closeAgentRadar();
    },
    { when: "always", overFocused: true },
  );

  const select = (sessionId: string, openPane: boolean) => {
    workspace.jumpToAgent(sessionId, openPane);
    props.onFocusChanged?.();
  };

  return (
    <View
      class={`absolute ${compact() ? "left-3 right-3" : "right-3.5 w-[340px]"} flex-col rounded-(--r-input) border border-brand/40 bg-elevated px-3.5 py-2.5`}
      style={{
        zIndex: 18,
        bottom: chromeInsets().bottom + 40,
        boxShadow: "0 12px 40px rgba(0, 0, 0, 0.45)",
      }}
      testID="agent-radar"
    >
      <View class="flex-row items-center gap-2 pb-1">
        <Icon name="sparkles" size={14} tone="brand" />
        <Text
          class="text-(length:--text-caption) font-semibold text-brand"
          testID="agent-radar-title"
        >
          {t("agent.radarTitle")}
        </Text>
        <View class="flex-1" />
        <Text
          class="text-(length:--text-micro) text-ink-3"
          testID="agent-radar-meta"
        >
          {t("agent.radarMeta", {
            sessions: rows().length,
            agents: new Set(
              rows().map((row) =>
                row.source === "program"
                  ? `program:${row.programApp || row.sessionId}`
                  : row.agentId,
              ),
            ).size,
          })}
        </Text>
      </View>
      <If
        when={rows().length > 0}
        else={
          <Text
            class="py-2 text-(length:--text-caption) text-ink-3"
            testID="agent-radar-empty"
          >
            {t("agent.radarEmpty")}
          </Text>
        }
      >
        <View class="flex-col">
          <Each of={rows()} key={(row) => row.sessionId}>
            {(row) => (
              <RadarRow row={row} onSelect={select} />
            )}
          </Each>
        </View>
      </If>
      <View class="flex-row items-center gap-2.5 pt-2">
        <Text
          class="text-(length:--text-micro) text-ink-3 tabular-nums"
          testID="agent-radar-tokens"
        >
          {t("agent.tokensToday", { tokens: tokens() })}
        </Text>
        <View class="flex-1" />
        <View
          role="button"
          accessibilityLabel={t("agent.manageRules")}
          class={`flex-row items-center gap-0.5 rounded-(--r-seg) px-1 py-0.5 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none ${compact() ? "min-h-[44px]" : ""}`}
          testID="agent-radar-rules"
          onPress={() => {
            workspace.closeAgentRadar(false);
            workspace.openTrustRules();
          }}
        >
          <Text class="text-(length:--text-micro) text-ink-2">
            {t("agent.manageRules")}
          </Text>
          <Icon name="chevron-right" size={14} tone="ink-2" />
        </View>
      </View>
    </View>
  );
}

interface RadarRowProps {
  row: Accessor<AgentSummary>;
  onSelect: (sessionId: string, openPane: boolean) => void;
}

function RadarRow(props: RadarRowProps) {
  const row = props.row;
  const sessionLabel = computed(() => {
    const label = row().sessionLabel;
    return label.length > 0 ? label : t("terminal.label");
  });
  const actionText = computed(() => {
    const current = row();
    if (current.source === "program") {
      const detail = sanitizeInlineText(current.action);
      const progress =
        current.status === "working" && current.programProgress !== null
          ? ` · ${current.programProgress}%`
          : "";
      if (current.waiting) {
        const kind = current.programKind;
        if (kind !== null) {
          const label = t(programKindKey(kind));
          return `${label}${detail.length > 0 ? `: ${detail}` : ""}`;
        }
        if (detail.length > 0) return detail;
        return t(agentStatusKey(current.status));
      }
      if (detail.length > 0) return `${detail}${progress}`;
      if (progress.length > 0) return t(agentStatusKey(current.status)) + progress;
      return t(agentStatusKey(current.status));
    }
    if (current.waiting && current.awaitingCommand.length > 0) {
      return t("agent.waitingCommand", {
        command: sanitizeInlineText(current.awaitingCommand),
      });
    }
    if (current.action.length > 0) return sanitizeInlineText(current.action);
    return t(agentStatusKey(current.status));
  });
  const dot = computed(() => STATUS_DOT[row().status]);
  const chip = computed(() => STATUS_CHIP[row().status]);
  const label = computed(
    () => `${row().agentName} · ${sessionLabel()} — ${actionText()}`,
  );
  return (
    <View
      role="button"
      accessibilityLabel={label()}
      testID={`agent-radar-row-${row().sessionId}`}
      onPress={() =>
        props.onSelect(row().sessionId, row().source === "agent")
      }
      class="flex-row items-center gap-2 border-b border-sep-row py-[7px] hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none"
      style={{ minWidth: 0 }}
    >
      <View class={`size-2 shrink-0 rounded-(--r-capsule) ${dot()}`} />
      <View class="flex-1 flex-col" style={{ minWidth: 0 }}>
        <View class="flex-row items-center" style={{ minWidth: 0 }}>
          <Text
            class="shrink-0 text-(length:--text-caption) font-semibold text-ink-1"
            testID={`agent-radar-name-${row().sessionId}`}
          >
            {row().agentName}
          </Text>
          <Text
            class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-2"
            testID={`agent-radar-session-${row().sessionId}`}
          >
            {` · ${sessionLabel()}`}
          </Text>
        </View>
        <Text
          class="truncate text-(length:--text-micro) text-ink-3"
          testID={`agent-radar-action-${row().sessionId}`}
        >
          {actionText()}
        </Text>
      </View>
      <View
        class={`shrink-0 rounded-(--r-chip) px-1.5 py-0.5 ${chip()}`}
        testID={`agent-radar-status-${row().sessionId}`}
      >
        <Text class={`text-(length:--text-micro) ${chip()}`}>
          {t(agentStatusKey(row().status))}
        </Text>
      </View>
    </View>
  );
}
