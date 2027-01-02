import {
  computed,
  effect,
  horizontalSizeClass,
  keymap,
  Scroll,
  signal,
  Text,
  View,
  type ScrollRef,
} from "nsh";
import { t } from "nsh/i18n";

import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import { TextField } from "../ui/TextField";
import { agentLabel } from "./agent";
import { sanitizeInlineText } from "./safeText";
import type { TerminalWorkspace } from "./workspace";

export interface AgentPaneProps {
  workspace: TerminalWorkspace;
  sessionId: string;
}

/**
 * Agent pane (M4 feature 21, `agent-pane.html` / `agent-pane-mobile.html`):
 * hosts a third-party CLI agent (Claude Code / Codex CLI) beside its
 * terminal session. Regular: 380px right split; compact: full-workspace
 * cover with a one-step back. The step stream and inline approval card come
 * from the Scanline protocol on the session; a dangerous request escalates
 * to the global approval overlay and every decision still goes through the
 * workspace trust gate and audit log.
 */
export function AgentPane(props: AgentPaneProps) {
  const workspace = props.workspace;
  const compact = computed(() => horizontalSizeClass() === "compact");
  const session = computed(() => workspace.sessionById(props.sessionId));
  const agent = computed(() => session()?.agent() ?? null);
  const agentName = computed(() => {
    const current = agent();
    return current === null ? "" : agentLabel(current.agentId);
  });
  const agentId = computed(() => agent()?.agentId ?? "claude-code");
  const pending = computed(() => workspace.agentPendingFor(props.sessionId));
  const inlinePending = computed(() => {
    const request = pending();
    return request !== null && request.surface === "inline" ? request : null;
  });
  const steps = computed(() => agent()?.steps ?? []);
  const pendingCommand = computed(() => {
    const request = inlinePending();
    if (request !== null) return sanitizeInlineText(request.command);
    return sanitizeInlineText(agent()?.awaiting ?? "");
  });
  const title = computed(() => t("agent.title", { agent: agentName() }));

  keymap.bind(
    "escape",
    () => {
      // Only the compact cover owns Esc; a global approval overlay sits above
      // it and keeps Esc for its own dismiss.
      if (!compact()) return;
      if (workspace.view() !== "terminal") return;
      if (
        workspace.hasGlobalApproval() ||
        workspace.closeConfirmRequest() !== null
      ) {
        return;
      }
      workspace.closeAgentPane(props.sessionId);
    },
    { when: "always", overFocused: true },
  );

  const draft = signal("");
  let stepsScroll: ScrollRef | null = null;
  let lastStepCount = -1;

  // A session switch starts with an empty message box.
  let lastSessionId = props.sessionId;
  effect(() => {
    const current = props.sessionId;
    if (current !== lastSessionId) {
      lastSessionId = current;
      draft.set("");
    }
  });

  // Follow the newest step or pending row as the agent reports progress.
  effect(() => {
    const count = steps().length + (pendingCommand().length > 0 ? 1 : 0);
    if (count === lastStepCount) return;
    lastStepCount = count;
    if (count <= 0) return;
    const timer = setTimeout(() => {
      try {
        stepsScroll?.scrollToEnd({ animated: false });
      } catch {
        // A view without a laid-out frame ignores scroll calls.
      }
    }, 0);
    return () => clearTimeout(timer);
  });

  const submit = () => {
    const text = draft();
    if (text.trim().length === 0) return;
    const outcome = workspace.requestAgentInstruction(props.sessionId, text);
    if (outcome !== "refused") draft.set("");
  };

  const agentMenu = (
    <Menu
      trigger={
        <MenuIconTrigger
          icon="ellipsis"
          label={t("agent.menu")}
          controlSize="md"
          testID="agent-menu"
        />
      }
      placement="bottom"
      align="end"
    >
      <MenuItem
        icon="sparkles"
        label={agentLabel("claude-code")}
        disabled={pending() !== null}
        testID="agent-switch-claude-code"
        onSelect={() => workspace.switchAgent(props.sessionId, "claude-code")}
      >
        <If when={agentId() === "claude-code"}>
          <Icon name="check" size={14} tone="primary" />
        </If>
      </MenuItem>
      <MenuItem
        icon="sparkles"
        label={agentLabel("codex-cli")}
        disabled={pending() !== null}
        testID="agent-switch-codex-cli"
        onSelect={() => workspace.switchAgent(props.sessionId, "codex-cli")}
      >
        <If when={agentId() === "codex-cli"}>
          <Icon name="check" size={14} tone="primary" />
        </If>
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        icon="close"
        label={t("agent.menuClose")}
        testID="agent-menu-close"
        onSelect={() => workspace.closeAgentPane(props.sessionId)}
      />
    </Menu>
  );

  return (
    <View
      class={
        compact()
          ? "absolute inset-0 flex-col bg-base"
          : "w-[380px] shrink-0 flex-col min-h-0 border-l border-sep bg-card"
      }
      style={compact() ? { zIndex: 10 } : undefined}
      testID="agent-pane"
    >
      <If
        when={compact()}
        else={
          <View class="shrink-0 flex-row items-center gap-2 border-b border-sep px-3 py-2.5">
            <Icon name="sparkles" size={14} tone="brand" />
            <Text
              class="min-w-0 flex-1 truncate text-(length:--text-caption) font-semibold text-ink-1"
              testID="agent-title"
            >
              {title()}
            </Text>
            {agentMenu}
            <IconButton
              icon="close"
              size="sm"
              label={t("agent.close")}
              testID="agent-close"
              onPress={() => workspace.closeAgentPane(props.sessionId)}
            />
          </View>
        }
      >
        <View class="h-[56px] shrink-0 flex-row items-center gap-2 border-b border-sep px-3">
          <View
            role="button"
            accessibilityLabel={t("agent.close")}
            class="min-h-[44px] flex-row items-center gap-1 rounded-(--r-seg) py-1 pr-2 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none"
            testID="agent-back"
            onPress={() => workspace.closeAgentPane(props.sessionId)}
          >
            <Icon name="chevron-left" size={16} tone="primary" />
            <Text class="text-(length:--text-caption) font-semibold text-primary">
              {t("agent.close")}
            </Text>
          </View>
          <Text
            class="min-w-0 flex-1 truncate text-center text-(length:--text-caption) font-semibold text-ink-1"
            testID="agent-title"
          >
            {title()}
          </Text>
          {agentMenu}
        </View>
      </If>

      <Scroll
        class="flex-1 min-h-0"
        contentClass="flex-col gap-2 px-3 py-2.5"
        ref={(ref) => {
          stepsScroll = ref;
        }}
        testID="agent-steps"
      >
        <If
          when={steps().length === 0 && pendingCommand().length === 0 && inlinePending() === null}
        >
          <Text
            class="text-(length:--text-caption) text-ink-3"
            testID="agent-empty"
          >
            {t("agent.empty")}
          </Text>
        </If>
        <Each of={steps()} key={(step) => step.id}>
          {(step) => (
            <View
              class="flex-row items-start gap-2"
              testID={`agent-step-${step().id}`}
            >
              <View style={{ marginTop: 2 }}>
                <Icon
                  name={step().kind === "done" ? "play" : "clock"}
                  size={14}
                  tone={step().kind === "done" ? "success" : "warning"}
                />
              </View>
              <Text class="flex-1 min-w-0 text-(length:--text-caption) text-ink-1">
                {step().text}
              </Text>
            </View>
          )}
        </Each>
        <If when={pendingCommand().length > 0}>
          <View
            class="flex-row items-start gap-2"
            testID="agent-step-pending"
          >
            <View style={{ marginTop: 2 }}>
              <Icon name="clock" size={14} tone="warning" />
            </View>
            <View class="flex-1 min-w-0 flex-row flex-wrap items-center gap-1">
              <Text class="text-(length:--text-caption) text-ink-1">
                {t("agent.requestRun")}
              </Text>
              <Text
                class="font-mono text-(length:--text-caption) font-semibold text-ink-1"
                testID="agent-pending-command"
              >
                {pendingCommand()}
              </Text>
              <Text class="text-(length:--text-caption) text-ink-2">
                {t("agent.pending")}
              </Text>
            </View>
          </View>
        </If>
        <If when={inlinePending()}>
          {(request) => (
            <View
              class="flex-col overflow-hidden rounded-(--r-block) border border-term-sep bg-term-card"
              testID="agent-approval-card"
            >
              <View class="flex-row items-center gap-2 border-b border-term-sep-row bg-term-elev px-2.5 py-1.5">
                <View class="size-2 shrink-0 rounded-full bg-warning" />
                <Text
                  class="min-w-0 flex-1 truncate text-(length:--text-caption) font-semibold text-term-ink"
                  testID="agent-approval-title"
                >
                  {t("agent.approvalTitle")}
                </Text>
              </View>
              <If when={request().channel === "in-band"}>
                <View class="flex-row items-center gap-1.5 px-2.5 pt-1.5">
                  <Icon name="warning" size={14} tone="warning" />
                  <Text
                    class="min-w-0 flex-1 text-(length:--text-micro) text-warning-text"
                    testID="agent-approval-self-reported"
                  >
                    {t("approval.selfReported")}
                  </Text>
                </View>
              </If>
              <Text
                class="px-2.5 py-1.5 font-mono text-(length:--text-caption) text-term-ink"
                testID="agent-approval-command"
              >
                {sanitizeInlineText(request().command)}
              </Text>
              <View class="flex-row items-center gap-1.5 px-2.5 pb-2">
                <View
                  role="button"
                  accessibilityLabel={t("agent.allow")}
                  class={`flex-row items-center gap-1 rounded-(--r-chip) bg-success/15 px-2.5 hover:opacity-90 active:opacity-80 transition-opacity duration-[120ms] motion-reduce:transition-none ${compact() ? "min-h-[44px]" : "min-h-[28px]"}`}
                  testID="agent-allow"
                  onPress={() => workspace.resolveApproval("allow")}
                >
                  <Icon name="check" size={14} tone="success-text" />
                  <Text class="text-(length:--text-caption) font-semibold text-success-text">
                    {t("agent.allow")}
                  </Text>
                </View>
                <View
                  role="button"
                  accessibilityLabel={t("agent.deny")}
                  class={`flex-row items-center rounded-(--r-chip) border border-term-sep bg-term-elev px-2.5 hover:bg-term-card active:opacity-80 transition-colors duration-[120ms] motion-reduce:transition-none ${compact() ? "min-h-[44px]" : "min-h-[28px]"}`}
                  testID="agent-deny"
                  onPress={() => workspace.resolveApproval("deny")}
                >
                  <Text class="text-(length:--text-caption) font-semibold text-term-ink-2">
                    {t("agent.deny")}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </If>
      </Scroll>

      <View class="shrink-0 border-t border-sep p-2.5">
        <TextField
          size="md"
          value={draft()}
          placeholder={t("agent.inputPlaceholder")}
          accessibilityLabel={t("agent.inputLabel")}
          testID="agent-input"
          autoFocus={compact()}
          onChange={(value) => draft.set(value)}
          onSubmit={submit}
        />
      </View>
    </View>
  );
}
