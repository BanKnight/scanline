import {
  computed,
  horizontalSizeClass,
  keymap,
  Scroll,
  signal,
  Text,
  token,
  View,
  type Accessor,
} from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import {
  TUNNEL_RULE_KINDS,
  type TunnelRuleKind,
  type VaultErrorCode,
} from "../vault/model";
import { Button } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import { isMobilePlatform } from "../ui/platform";
import { Segmented, type SegmentedOption } from "../ui/Segmented";
import { TextField } from "../ui/TextField";
import { hostErrorKey, HostsChip } from "./HostsShared";
import { sanitizeInlineText } from "./safeText";
import {
  formatDuration,
  formatTraffic,
  type TunnelRuleRuntime,
  type TunnelRuleState,
  type TunnelSession,
} from "./tunnel";
import { clockTime } from "./trust";
import type { TerminalWorkspace } from "./workspace";

const KIND_LABEL: Record<TunnelRuleKind, TranslationKey> = {
  local: "tunnel.kindLocal",
  remote: "tunnel.kindRemote",
  dynamic: "tunnel.kindDynamic",
};

const STATE_LABEL: Record<TunnelRuleState, TranslationKey> = {
  starting: "tunnel.stateStarting",
  active: "tunnel.stateActive",
  paused: "tunnel.statePaused",
  stopped: "tunnel.stateStopped",
  error: "tunnel.stateError",
};

const STATE_CHIP: Record<TunnelRuleState, { bg: string; text: string; dot: string }> = {
  starting: { bg: "bg-warning/15", text: "text-warning-text", dot: "" },
  active: { bg: "bg-success/15", text: "text-success-text", dot: "bg-success-text" },
  paused: { bg: "bg-warning/15", text: "text-warning-text", dot: "" },
  stopped: { bg: "bg-elevated-2", text: "text-ink-2", dot: "" },
  error: { bg: "bg-danger/15", text: "text-danger-text", dot: "bg-danger-text" },
};

type RuleScope = "host" | "global";

/**
 * Listen hosts that bind every interface (wildcard warning + confirm). An
 * empty listen host binds loopback (or the server's own name for remote
 * rules), so it is not a wildcard.
 */
function isWildcardHost(host: string): boolean {
  const value = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return value === "0.0.0.0" || value === "::" || value === "::0" || value === "*";
}

function rulePathLabel(row: TunnelRuleRuntime): string {
  const target =
    row.rule.kind === "dynamic"
      ? t("tunnel.targetDynamic")
      : `${sanitizeInlineText(row.rule.targetHost)}:${row.rule.targetPort}`;
  return t("tunnel.rulePath", {
    bind: sanitizeInlineText(row.bind),
    target,
  });
}

function StateChip(props: { state: TunnelRuleState; testID?: string }) {
  const chip = computed(() => STATE_CHIP[props.state]);
  const showDot = computed(
    () => props.state === "active" || props.state === "error",
  );
  return (
    <View
      class={`shrink-0 flex-row items-center gap-1 rounded-(--r-chip) px-2 py-0.5 ${chip().bg}`}
      testID={props.testID}
    >
      <If when={showDot()}>
        <View class={`size-1.5 shrink-0 rounded-(--r-capsule) ${chip().dot}`} />
      </If>
      <Text class={`text-(length:--text-micro) ${chip().text}`}>
        {t(STATE_LABEL[props.state])}
      </Text>
    </View>
  );
}

function ConnectionChip(props: { connected: boolean }) {
  return (
    <View
      class={`shrink-0 flex-row items-center gap-1 rounded-(--r-chip) px-2 py-0.5 ${
        props.connected ? "bg-success/15" : "bg-elevated-2"
      }`}
      testID="tunnel-status-chip"
    >
      <Text
        class={`text-(length:--text-micro) ${
          props.connected ? "text-success-text" : "text-ink-2"
        }`}
      >
        {t(props.connected ? "tunnel.connected" : "tunnel.disconnected")}
      </Text>
    </View>
  );
}

function RuleActions(props: {
  tunnel: TunnelSession;
  row: Accessor<TunnelRuleRuntime>;
  onRequestDelete: (ruleId: string) => void;
}) {
  const ruleId = computed(() => props.row().rule.id);
  const state = computed(() => props.row().state);
  const connected = computed(() => props.tunnel.status() === "connected");
  const showPause = computed(
    () => state() === "active" || state() === "starting",
  );
  const busy = signal(false);
  const toggle = () => {
    if (busy() || state() === "starting") return;
    busy.set(true);
    const action = showPause()
      ? props.tunnel.pauseRule(ruleId())
      : props.tunnel.resumeRule(ruleId());
    void action.finally(() => busy.set(false));
  };
  return (
    <View class="shrink-0 flex-row items-center gap-1">
      <IconButton
        icon={showPause() ? "pause" : "play"}
        size="sm"
        label={showPause() ? t("tunnel.pause") : t("tunnel.resume")}
        testID={showPause() ? `tunnel-pause-${ruleId()}` : `tunnel-resume-${ruleId()}`}
        disabled={!connected() || state() === "starting" || busy()}
        onPress={toggle}
      />
      <Menu
        trigger={
          <MenuIconTrigger
            icon="ellipsis"
            label={t("tunnel.ruleMenu")}
            controlSize="sm"
            testID={`tunnel-rule-menu-${ruleId()}`}
          />
        }
        placement="bottom"
        align="end"
      >
        <MenuItem
          icon="copy"
          label={t("tunnel.copySsh")}
          testID={`tunnel-copy-ssh-${ruleId()}`}
          onSelect={() => props.tunnel.copySsh(ruleId())}
        />
        <MenuSeparator />
        <MenuItem
          icon="close"
          label={t("tunnel.deleteRule")}
          destructive
          testID={`tunnel-delete-rule-${ruleId()}`}
          onSelect={() => props.onRequestDelete(ruleId())}
        />
      </Menu>
    </View>
  );
}

function RuleError(props: { row: TunnelRuleRuntime; testID: string; class?: string }) {
  return (
    <Text
      class={`truncate text-(length:--text-micro) text-danger-text ${props.class ?? ""}`}
      style={{ minWidth: 0 }}
      testID={props.testID}
    >
      {sanitizeInlineText(props.row.error)}
    </Text>
  );
}

function DeleteConfirmBar(props: {
  name: string;
  ruleId: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <View
      class="flex-row items-center gap-2 rounded-(--r-card) border border-danger bg-elevated px-3 py-2"
      testID={`tunnel-delete-confirm-row-${props.ruleId}`}
    >
      <Text
        class="min-w-0 flex-1 text-(length:--text-caption) text-ink-1"
        style={{ minWidth: 0 }}
        testID={`tunnel-delete-confirm-text-${props.ruleId}`}
      >
        {t("tunnel.deleteConfirm", { name: sanitizeInlineText(props.name) })}
      </Text>
      <Button
        label={t("tunnel.cancel")}
        variant="ghost"
        size="sm"
        compactTouch
        testID={`tunnel-delete-cancel-${props.ruleId}`}
        onPress={props.onCancel}
      />
      <Button
        label={t("tunnel.deleteRule")}
        icon="close"
        variant="danger"
        size="sm"
        compactTouch
        testID={`tunnel-delete-confirm-${props.ruleId}`}
        onPress={props.onConfirm}
      />
    </View>
  );
}

interface TunnelEventLogProps {
  events: Accessor<Array<{ at: number; text: string }>>;
  mobile: boolean;
}

function TunnelEventLog(props: TunnelEventLogProps) {
  const rows = (
    <Each
      of={props.events()}
      key={(event, index) => `${index}-${event.at}-${event.text}`}
    >
      {(event) => (
        <View class="flex-row gap-2" style={{ minWidth: 0 }}>
          <Text class="shrink-0 font-mono text-(length:--text-caption) text-term-ink-2 tabular-nums">
            {clockTime(event().at)}
          </Text>
          <Text
            class="min-w-0 flex-1 font-mono text-(length:--text-caption) text-term-ink-2"
            style={{ minWidth: 0 }}
          >
            {event().text}
          </Text>
        </View>
      )}
    </Each>
  );
  if (props.mobile) {
    return (
      <View
        class="flex-col gap-1 rounded-(--r-card) border border-sep bg-term px-3.5 py-2.5"
        testID="tunnel-events"
      >
        <Text class="text-(length:--text-caption) font-semibold text-term-ink-2">
          {t("tunnel.events")}
        </Text>
        <If when={props.events().length === 0}>
          <Text
            class="text-(length:--text-caption) text-term-ink-2"
            testID="tunnel-events-empty"
          >
            {t("tunnel.eventsEmpty")}
          </Text>
        </If>
        <View class="flex-col" testID="tunnel-events-rows">
          {rows}
        </View>
      </View>
    );
  }
  return (
    <View
      class="h-[172px] shrink-0 flex-col border-t border-sep bg-term px-3.5 py-2"
      testID="tunnel-events"
    >
      <Text class="mb-1 shrink-0 text-(length:--text-caption) font-semibold text-term-ink-2">
        {t("tunnel.events")}
      </Text>
      <If when={props.events().length === 0}>
        <Text
          class="text-(length:--text-caption) text-term-ink-2"
          testID="tunnel-events-empty"
        >
          {t("tunnel.eventsEmpty")}
        </Text>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col"
        testID="tunnel-events-scroll"
      >
        {rows}
      </Scroll>
    </View>
  );
}

function ruleErrorMessage(error: VaultErrorCode): string {
  if (error === "storage") {
    return t("tunnel.ruleDraftSaveFailed", { error: t(hostErrorKey(error)) });
  }
  return t(hostErrorKey(error));
}

export interface TunnelRuleFormProps {
  tunnel: TunnelSession;
  onClose: () => void;
}

/**
 * Modal form for a new tunnel rule (design spec §6.1: + New rule). Mounted
 * at the app root (TerminalScreen) so the scrim covers the whole window
 * chrome, matching the other modal overlays. Wildcard listen addresses and
 * dynamic SOCKS5 raise an explicit warning; wildcard saves need a second
 * confirming press.
 */
export function TunnelRuleForm(props: TunnelRuleFormProps) {
  const name = signal("");
  const kind = signal<TunnelRuleKind>("local");
  const bindHost = signal("");
  const bindPort = signal("");
  const targetHost = signal("");
  const targetPort = signal("");
  const scope = signal<RuleScope>("host");
  const error = signal("");
  const saving = signal(false);
  const wildcardConfirm = signal(false);
  const compact = computed(() => horizontalSizeClass() === "compact");
  const dynamic = computed(() => kind() === "dynamic");
  const wildcard = computed(() => isWildcardHost(bindHost()));
  const bindPortPlaceholder = computed(() =>
    kind() === "remote" ? t("tunnel.bindPortAuto") : "",
  );
  const fieldSize = computed<"md" | "lg">(() => (compact() ? "lg" : "md"));

  keymap.bind(
    "escape",
    () => {
      if (!saving()) props.onClose();
    },
    { when: "always", overFocused: true },
  );

  const kindOptions = computed<SegmentedOption<TunnelRuleKind>[]>(() =>
    TUNNEL_RULE_KINDS.map((value) => ({
      value,
      label: t(KIND_LABEL[value]),
      testID: `tunnel-kind-${value}`,
    })),
  );
  const scopeOptions = computed<SegmentedOption<RuleScope>[]>(() => [
    { value: "host", label: t("tunnel.scopeHost"), testID: "tunnel-scope-host" },
    {
      value: "global",
      label: t("tunnel.scopeGlobal"),
      testID: "tunnel-scope-global",
    },
  ]);

  const save = () => {
    if (saving()) return;
    // Validate before the wildcard confirmation so a bad draft reports its
    // field error first instead of asking to confirm a rule it cannot save.
    const invalid = props.tunnel.validateDraft(scope(), {
      name: name(),
      kind: kind(),
      bindHost: bindHost(),
      bindPort: bindPort(),
      targetHost: targetHost(),
      targetPort: targetPort(),
      paused: false,
    });
    if (invalid !== null) {
      wildcardConfirm.set(false);
      error.set(ruleErrorMessage(invalid));
      return;
    }
    if (wildcard() && !wildcardConfirm()) {
      // First press on a wildcard listen address warns and asks again.
      error.set("");
      wildcardConfirm.set(true);
      return;
    }
    error.set("");
    saving.set(true);
    // Read the fields synchronously: the inputs may change while the vault
    // write is in flight, and the confirmed draft is the one the user saw.
    void props.tunnel
      .saveRule(null, scope(), {
        name: name(),
        kind: kind(),
        bindHost: bindHost(),
        bindPort: bindPort(),
        targetHost: targetHost(),
        targetPort: targetPort(),
        paused: false,
      })
      .then((result) => {
        saving.set(false);
        if (result.ok) {
          props.onClose();
          return;
        }
        wildcardConfirm.set(false);
        error.set(ruleErrorMessage(result.error));
      })
      .catch(() => {
        saving.set(false);
        wildcardConfirm.set(false);
        error.set(
          t("tunnel.ruleDraftSaveFailed", { error: t("hosts.errorInvalid") }),
        );
      });
  };

  const submitOnEnter = () => {
    if (!saving()) save();
  };

  const fieldLabel = "pb-1 text-(length:--text-caption) text-ink-2";

  const fields = (
    <View class="flex-col gap-3 px-4 pb-1">
      <View class="flex-col">
        <Text class={fieldLabel}>{t("tunnel.ruleNameLabel")}</Text>
        <TextField
          value={name()}
          placeholder={t("tunnel.ruleNamePlaceholder")}
          accessibilityLabel={t("tunnel.ruleNameLabel")}
          maxLength={64}
          autoFocus
          size={fieldSize()}
          onChange={(value) => name.set(value)}
          onSubmit={submitOnEnter}
          testID="tunnel-form-name"
        />
      </View>
      <View class="flex-col">
        <Text class={fieldLabel}>{t("tunnel.ruleKind")}</Text>
        <Segmented<TunnelRuleKind>
          value={kind()}
          options={kindOptions()}
          accessibilityLabel={t("tunnel.ruleKind")}
          touch={compact()}
          testID="tunnel-form-kind"
          onChange={(value) => {
            wildcardConfirm.set(false);
            kind.set(value);
          }}
        />
      </View>
      <View class="flex-row gap-2.5" style={{ minWidth: 0 }}>
        <View class="min-w-0 flex-1 flex-col">
          <Text class={fieldLabel}>{t("tunnel.bindHost")}</Text>
          <TextField
            value={bindHost()}
            placeholder="localhost"
            accessibilityLabel={t("tunnel.bindHost")}
            maxLength={253}
            size={fieldSize()}
            onChange={(value) => {
              wildcardConfirm.set(false);
              bindHost.set(value);
            }}
            onSubmit={submitOnEnter}
            testID="tunnel-form-bind-host"
          />
        </View>
        <View class="w-[110px] shrink-0 flex-col">
          <Text class={fieldLabel}>{t("tunnel.bindPort")}</Text>
          <TextField
            value={bindPort()}
            placeholder={bindPortPlaceholder()}
            accessibilityLabel={t("tunnel.bindPort")}
            maxLength={5}
            size={fieldSize()}
            onChange={(value) => bindPort.set(value.replace(/[^\d]/g, ""))}
            onSubmit={submitOnEnter}
            testID="tunnel-form-bind-port"
          />
        </View>
      </View>
      <If when={dynamic()}>
        <Text
          class="text-(length:--text-micro) text-ink-3"
          testID="tunnel-form-socks-note"
        >
          {t("tunnel.socksUnauthNote")}
        </Text>
      </If>
      <If when={wildcard() && bindHost().trim().length > 0}>
        <Text
          class="text-(length:--text-micro) text-warning-text"
          testID="tunnel-form-wildcard-note"
        >
          {t("tunnel.wildcardWarning")}
        </Text>
      </If>
      <If when={!dynamic()}>
        <View class="flex-row gap-2.5" style={{ minWidth: 0 }}>
          <View class="min-w-0 flex-1 flex-col">
            <Text class={fieldLabel}>{t("tunnel.targetHost")}</Text>
            <TextField
              value={targetHost()}
              placeholder={t("tunnel.targetHostPlaceholder")}
              accessibilityLabel={t("tunnel.targetHost")}
              maxLength={253}
              size={fieldSize()}
              onChange={(value) => targetHost.set(value)}
              onSubmit={submitOnEnter}
              testID="tunnel-form-target-host"
            />
          </View>
          <View class="w-[110px] shrink-0 flex-col">
            <Text class={fieldLabel}>{t("tunnel.targetPort")}</Text>
            <TextField
              value={targetPort()}
              placeholder="80"
              accessibilityLabel={t("tunnel.targetPort")}
              maxLength={5}
              size={fieldSize()}
              onChange={(value) => targetPort.set(value.replace(/[^\d]/g, ""))}
              onSubmit={submitOnEnter}
              testID="tunnel-form-target-port"
            />
          </View>
        </View>
      </If>
      <View class="flex-col">
        <Text class={fieldLabel}>{t("tunnel.scope")}</Text>
        <Segmented<RuleScope>
          value={scope()}
          options={scopeOptions()}
          accessibilityLabel={t("tunnel.scope")}
          touch={compact()}
          testID="tunnel-form-scope"
          onChange={(value) => scope.set(value)}
        />
        <Text class="pt-1.5 text-(length:--text-micro) text-ink-3">
          {t("tunnel.newRuleHint")}
        </Text>
      </View>
    </View>
  );

  return (
    <View
      class={`absolute inset-0 items-center px-3 ${compact() ? "pt-[72px] pb-3" : "pt-[110px]"}`}
      testID="tunnel-rule-form"
      style={{ zIndex: 22 }}
    >
      <View
        class="absolute inset-0"
        testID="tunnel-form-scrim"
        onPress={() => {
          if (!saving()) props.onClose();
        }}
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="alertdialog"
        accessibilityLabel={t("tunnel.newRuleTitle")}
        class={`${compact() ? "w-full max-h-full" : "w-[480px]"} max-w-full flex-col overflow-hidden rounded-(--r-btn) border border-sep bg-elevated`}
        style={{
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5)",
        }}
        testID="tunnel-form-card"
      >
        <View class="shrink-0 flex-row items-center gap-2 px-4 py-3">
          <Icon name="tunnel" size={16} tone="brand" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-ink-1"
            testID="tunnel-form-title"
          >
            {t("tunnel.newRuleTitle")}
          </Text>
          <IconButton
            icon="close"
            size="sm"
            label={t("tabs.close")}
            disabled={saving()}
            testID="tunnel-form-close"
            onPress={() => props.onClose()}
          />
        </View>
        <If when={compact()}>
          <Scroll
            class="min-h-0 flex-1"
            contentClass="flex-col"
            testID="tunnel-form-scroll"
          >
            {fields}
          </Scroll>
        </If>
        <If when={!compact()}>{fields}</If>
        <If when={wildcardConfirm()}>
          <View
            role="alert"
            accessibilityLiveRegion="polite"
            class="shrink-0 px-4 pt-2"
            testID="tunnel-form-wildcard-confirm"
          >
            <Text class="text-(length:--text-caption) text-warning-text">
              {t("tunnel.wildcardWarning")}
            </Text>
          </View>
        </If>
        <If when={error().length > 0}>
          <View
            role="alert"
            accessibilityLiveRegion="polite"
            class="shrink-0 px-4 pt-2"
          >
            <Text
              class="text-(length:--text-caption) text-danger-text"
              testID="tunnel-form-error"
            >
              {error()}
            </Text>
          </View>
        </If>
        <View class="shrink-0 flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={t("tunnel.cancel")}
              size="lg"
              variant="secondary"
              compactTouch
              disabled={saving()}
              testID="tunnel-form-cancel"
              onPress={() => props.onClose()}
            />
          </View>
          <View class="flex-1">
            <Button
              label={
                wildcard() && wildcardConfirm()
                  ? t("tunnel.wildcardConfirm")
                  : t("tunnel.save")
              }
              icon="check"
              size="lg"
              variant={wildcard() && wildcardConfirm() ? "danger" : "primary"}
              compactTouch
              busy={saving()}
              testID="tunnel-form-save"
              onPress={save}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

export interface TunnelPanelProps {
  panelId: string;
  workspace: TerminalWorkspace;
}

/**
 * Tunnel session surface (feature 26; design spec §6.1): banner with the
 * live connection state, elapsed time and traffic; the rule table (or card
 * stack on mobile) with pause/resume and per-rule menu; the recent-event log.
 * The new-rule form is mounted at the app root (`TunnelRuleForm`). Desktop
 * follows `sessions-tunnel.html`, mobile `sessions-tunnel-mobile.html`.
 */
export function TunnelPanel(props: TunnelPanelProps) {
  const mobile = isMobilePlatform();
  const tunnel = computed<TunnelSession | null>(
    () => props.workspace.tunnelForPanel(props.panelId) ?? null,
  );
  const status = computed(() => tunnel()?.status() ?? "disconnected");
  const connected = computed(() => status() === "connected");
  const title = computed(() => tunnel()?.title() ?? t("tunnel.title"));
  const elapsed = computed(() =>
    formatDuration(tunnel()?.elapsedMs() ?? 0),
  );
  const rules = computed<TunnelRuleRuntime[]>(() => tunnel()?.rules() ?? []);
  const events = computed(() => tunnel()?.events() ?? []);
  const pendingDelete = signal<string | null>(null);
  const expandedRule = signal<string | null>(null);
  const up = computed(() =>
    rules().reduce((sum, row) => sum + row.up, 0),
  );
  const down = computed(() =>
    rules().reduce((sum, row) => sum + row.down, 0),
  );
  const trafficText = computed(() =>
    t("tunnel.trafficSummary", {
      up: formatTraffic(up()),
      down: formatTraffic(down()),
    }),
  );
  const runningText = computed(() =>
    t("tunnel.running", { duration: elapsed() }),
  );
  const viaText = computed(() =>
    t("tunnel.viaHost", { host: sanitizeInlineText(title()) }),
  );
  const openForm = () => tunnel()?.openRuleForm();
  const disconnect = () => {
    const current = tunnel();
    if (current !== null) void current.disconnect();
  };
  const toggleExpanded = (ruleId: string) => {
    expandedRule.update((current) => (current === ruleId ? null : ruleId));
  };

  return (
    <View
      class="relative min-h-0 min-w-0 flex-1 flex-col bg-base"
      testID={`tunnel-panel-${props.panelId}`}
    >
      <If when={tunnel() !== null}>
        <If when={mobile}>
          <Scroll
            class="min-h-0 flex-1"
            contentClass="flex-col gap-2.5 px-3.5 py-3"
            testID="tunnel-mobile-body"
          >
            <View
              class="flex-col gap-2 rounded-(--r-card) border border-sep bg-card px-3.5 py-3"
              testID="tunnel-banner"
            >
              <View
                class="flex-row items-center gap-2"
                style={{ minWidth: 0 }}
              >
                <ConnectionChip connected={connected()} />
                <Text
                  class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-2"
                  style={{ minWidth: 0 }}
                  testID="tunnel-via"
                >
                  {viaText()}
                </Text>
              </View>
              <View
                class="flex-row items-center gap-2"
                style={{ minWidth: 0 }}
              >
                <Text class="shrink-0 text-(length:--text-caption) text-ink-3 tabular-nums">
                  {runningText()}
                </Text>
                <Text
                  class="shrink-0 text-(length:--text-caption) text-ink-3 tabular-nums"
                  testID="tunnel-traffic"
                >
                  {trafficText()}
                </Text>
                <View class="flex-1" />
                <Button
                  icon="plus"
                  label={t("tunnel.newRuleShort")}
                  variant="primary"
                  size="sm"
                  compactTouch
                  disabled={!connected()}
                  testID="tunnel-mobile-new-rule"
                  onPress={openForm}
                />
                <Button
                  label={t("tunnel.disconnectShort")}
                  variant="secondary"
                  size="sm"
                  compactTouch
                  disabled={!connected()}
                  testID="tunnel-mobile-disconnect"
                  onPress={disconnect}
                />
              </View>
            </View>
            <If when={!connected()}>
              <View
                class="flex-row items-center gap-2 rounded-(--r-card) border border-sep bg-elevated px-3.5 py-2.5"
                testID="tunnel-disconnected-note"
              >
                <Icon name="info" size={14} tone="ink-3" />
                <Text
                  class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2"
                  style={{ minWidth: 0 }}
                >
                  {t("tunnel.disconnectedHint")}
                </Text>
                <Button
                  label={t("tunnel.closeSession")}
                  variant="secondary"
                  size="sm"
                  compactTouch
                  testID="tunnel-close"
                  onPress={() => props.workspace.closePanel(props.panelId)}
                />
              </View>
            </If>
            <If when={rules().length > 0}>
              <Text
                class="px-1 text-(length:--text-micro) text-ink-3"
                testID="tunnel-expand-hint"
              >
                {t("tunnel.ruleExpandHint")}
              </Text>
            </If>
            <If when={rules().length === 0}>
              <View
                class="flex-col items-center gap-1.5 rounded-(--r-card) border border-sep bg-card px-5 py-6"
                testID="tunnel-empty"
              >
                <Icon name="tunnel" size={22} tone="ink-3" />
                <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
                  {t("tunnel.emptyTitle")}
                </Text>
                <Text class="text-center text-(length:--text-caption) text-ink-3">
                  {t("tunnel.emptyDesc")}
                </Text>
              </View>
            </If>
            <Each of={rules()} key={(row) => row.rule.id}>
              {(row) => (
                <View
                  class="flex-col gap-1.5 rounded-(--r-card) border border-sep bg-card px-3.5 py-2.5"
                  testID={`tunnel-rule-card-${row().rule.id}`}
                >
                  <View
                    class="flex-row items-center gap-2"
                    style={{ minWidth: 0 }}
                  >
                    <Text
                      class="min-w-0 flex-1 truncate text-(length:--text-subhead) font-semibold text-ink-title"
                      style={{ minWidth: 0 }}
                      testID={`tunnel-rule-name-${row().rule.id}`}
                    >
                      {sanitizeInlineText(row().rule.name)}
                    </Text>
                    <HostsChip
                      label={t(KIND_LABEL[row().rule.kind])}
                      testID={`tunnel-rule-kind-${row().rule.id}`}
                    />
                    <If when={tunnel()}>
                      {(current) => (
                        <RuleActions
                          tunnel={current()}
                          row={row}
                          onRequestDelete={(id) => pendingDelete.set(id)}
                        />
                      )}
                    </If>
                  </View>
                  <View
                    role="button"
                    accessibilityLabel={t("tunnel.ruleExpandLabel", {
                      name: sanitizeInlineText(row().rule.name),
                    })}
                    class="flex-col gap-1.5 rounded-(--r-seg) focus-visible:ring-2 focus-visible:ring-primary"
                    testID={`tunnel-rule-toggle-${row().rule.id}`}
                    onPress={() => toggleExpanded(row().rule.id)}
                  >
                    <Text
                      class="truncate font-mono text-(length:--text-caption) text-ink-2"
                      style={{ minWidth: 0 }}
                      testID={`tunnel-rule-path-${row().rule.id}`}
                    >
                      {rulePathLabel(row())}
                    </Text>
                    <If when={row().state === "error" && row().error.length > 0}>
                      <RuleError
                        row={row()}
                        testID={`tunnel-rule-error-${row().rule.id}`}
                      />
                    </If>
                    <View class="flex-row items-center gap-2">
                      <StateChip
                        state={row().state}
                        testID={`tunnel-rule-state-${row().rule.id}`}
                      />
                      <View class="flex-1" />
                      <Text
                        class="shrink-0 text-(length:--text-micro) text-ink-3 tabular-nums"
                        testID={`tunnel-rule-traffic-${row().rule.id}`}
                      >
                        {t("tunnel.mobileRuleTraffic", {
                          up: formatTraffic(row().up),
                          down: formatTraffic(row().down),
                        })}
                      </Text>
                    </View>
                  </View>
                  <If when={expandedRule() === row().rule.id}>
                    <View
                      class="flex-row items-center gap-3 rounded-(--r-seg) bg-elevated px-2.5 py-1.5"
                      testID={`tunnel-rule-traffic-detail-${row().rule.id}`}
                    >
                      <Text
                        class="text-(length:--text-caption) text-ink-2 tabular-nums"
                        testID={`tunnel-rule-traffic-up-${row().rule.id}`}
                      >
                        {t("tunnel.trafficUp", { value: formatTraffic(row().up) })}
                      </Text>
                      <Text
                        class="text-(length:--text-caption) text-ink-2 tabular-nums"
                        testID={`tunnel-rule-traffic-down-${row().rule.id}`}
                      >
                        {t("tunnel.trafficDown", {
                          value: formatTraffic(row().down),
                        })}
                      </Text>
                    </View>
                  </If>
                  <If when={pendingDelete() === row().rule.id}>
                    <DeleteConfirmBar
                      name={row().rule.name}
                      ruleId={row().rule.id}
                      onCancel={() => pendingDelete.set(null)}
                      onConfirm={() => {
                        pendingDelete.set(null);
                        const current = tunnel();
                        if (current !== null) {
                          void current.deleteRule(row().rule.id);
                        }
                      }}
                    />
                  </If>
                </View>
              )}
            </Each>
            <TunnelEventLog events={events} mobile />
          </Scroll>
        </If>
        <If when={!mobile}>
          <View
            class="h-11 shrink-0 flex-row items-center gap-2.5 border-b border-sep px-4"
            testID="tunnel-banner"
          >
            <ConnectionChip connected={connected()} />
            <Text
              class="shrink-0 text-(length:--text-caption) text-ink-2"
              testID="tunnel-via"
            >
              {viaText()}
            </Text>
            <Text
              class="shrink-0 text-(length:--text-caption) text-ink-3 tabular-nums"
              testID="tunnel-elapsed"
            >
              {runningText()}
            </Text>
            <Text
              class="shrink-0 text-(length:--text-caption) text-ink-3 tabular-nums"
              testID="tunnel-traffic"
            >
              {trafficText()}
            </Text>
            <View class="flex-1" />
            <Button
              icon="plus"
              label={t("tunnel.newRule")}
              variant="primary"
              size="sm"
              compactTouch
              disabled={!connected()}
              testID="tunnel-new-rule"
              onPress={openForm}
            />
            <Button
              label={t("tunnel.disconnect")}
              variant="secondary"
              size="sm"
              compactTouch
              disabled={!connected()}
              testID="tunnel-disconnect"
              onPress={disconnect}
            />
          </View>
          <If when={!connected()}>
            <View
              class="shrink-0 flex-row items-center gap-2 border-b border-sep bg-elevated px-4 py-2"
              testID="tunnel-disconnected-note"
            >
              <Icon name="info" size={14} tone="ink-3" />
              <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2">
                {t("tunnel.disconnectedHint")}
              </Text>
              <Button
                label={t("tunnel.closeSession")}
                variant="secondary"
                size="sm"
                compactTouch
                testID="tunnel-close"
                onPress={() => props.workspace.closePanel(props.panelId)}
              />
            </View>
          </If>
          <If when={rules().length > 0}>
            <View
              class="h-9 shrink-0 flex-row items-center gap-2.5 border-b border-sep px-3.5"
              testID="tunnel-table-head"
            >
              <Text class="w-[130px] shrink-0 text-(length:--text-micro) text-ink-3">
                {t("tunnel.colName")}
              </Text>
              <Text class="w-[120px] shrink-0 text-(length:--text-micro) text-ink-3">
                {t("tunnel.colType")}
              </Text>
              <Text
                class="min-w-0 flex-1 text-(length:--text-micro) text-ink-3"
                style={{ minWidth: 0 }}
              >
                {t("tunnel.colPath")}
              </Text>
              <Text class="w-[90px] shrink-0 text-(length:--text-micro) text-ink-3">
                {t("tunnel.colStatus")}
              </Text>
              <Text class="w-[64px] shrink-0 text-right text-(length:--text-micro) text-ink-3">
                {t("tunnel.colActions")}
              </Text>
            </View>
          </If>
          <Scroll
            class="min-h-0 flex-1"
            contentClass="flex-col"
            testID="tunnel-rules"
          >
            <If when={rules().length === 0}>
              <View
                class="flex-col items-center gap-1.5 px-6 py-10"
                testID="tunnel-empty"
              >
                <Icon name="tunnel" size={22} tone="ink-3" />
                <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
                  {t("tunnel.emptyTitle")}
                </Text>
                <Text class="text-center text-(length:--text-caption) text-ink-3">
                  {t("tunnel.emptyDesc")}
                </Text>
              </View>
            </If>
            <Each of={rules()} key={(row) => row.rule.id}>
              {(row) => (
                <View
                  class="shrink-0 flex-col border-b border-sep-row"
                  testID={`tunnel-rule-row-${row().rule.id}`}
                >
                  <View class="min-h-[36px] flex-row items-center gap-2.5 px-3.5 py-1">
                    <Text
                      class="w-[130px] shrink-0 truncate text-(length:--text-footnote) font-semibold text-ink-1"
                      style={{ minWidth: 0 }}
                      testID={`tunnel-rule-name-${row().rule.id}`}
                    >
                      {sanitizeInlineText(row().rule.name)}
                    </Text>
                    <View class="w-[120px] shrink-0 flex-row items-center">
                      <HostsChip
                        label={t(KIND_LABEL[row().rule.kind])}
                        testID={`tunnel-rule-kind-${row().rule.id}`}
                      />
                    </View>
                    <View class="min-w-0 flex-1 flex-col">
                      <Text
                        class="truncate font-mono text-(length:--text-caption) text-ink-2"
                        style={{ minWidth: 0 }}
                        testID={`tunnel-rule-path-${row().rule.id}`}
                      >
                        {rulePathLabel(row())}
                      </Text>
                      <If when={row().state === "error" && row().error.length > 0}>
                        <RuleError
                          row={row()}
                          testID={`tunnel-rule-error-${row().rule.id}`}
                        />
                      </If>
                    </View>
                    <View class="w-[90px] shrink-0 flex-row items-center">
                      <StateChip
                        state={row().state}
                        testID={`tunnel-rule-state-${row().rule.id}`}
                      />
                    </View>
                    <View class="w-[64px] shrink-0 flex-row items-center justify-end gap-1">
                      <If when={tunnel()}>
                        {(current) => (
                          <RuleActions
                            tunnel={current()}
                            row={row}
                            onRequestDelete={(id) => pendingDelete.set(id)}
                          />
                        )}
                      </If>
                    </View>
                  </View>
                  <If when={pendingDelete() === row().rule.id}>
                    <View class="px-3.5 pb-2">
                      <DeleteConfirmBar
                        name={row().rule.name}
                        ruleId={row().rule.id}
                        onCancel={() => pendingDelete.set(null)}
                        onConfirm={() => {
                          pendingDelete.set(null);
                          const current = tunnel();
                          if (current !== null) {
                            void current.deleteRule(row().rule.id);
                          }
                        }}
                      />
                    </View>
                  </If>
                </View>
              )}
            </Each>
          </Scroll>
          <TunnelEventLog events={events} mobile={false} />
        </If>
      </If>
    </View>
  );
}

export interface SessionPlaceholderProps {
  panelId: string;
  type: "sftp" | "rdp";
  workspace: TerminalWorkspace;
}

/**
 * Honest placeholder panel for the reserved SFTP and RDP session types
 * (feature 26): states what the tab is and that it is not wired up yet,
 * instead of pretending to own a live client.
 */
export function SessionPlaceholder(props: SessionPlaceholderProps) {
  const icon: IconName = props.type === "sftp" ? "folder" : "monitor";
  const compact = computed(() => horizontalSizeClass() === "compact");
  const title = computed(() =>
    props.type === "sftp"
      ? t("sftp.unavailableTitle")
      : t("rdp.unavailableTitle"),
  );
  const desc = computed(() =>
    props.type === "sftp" ? t("sftp.unavailableDesc") : t("rdp.unavailableDesc"),
  );
  return (
    <View
      class="relative min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2.5 bg-base px-6"
      testID={`${props.type}-placeholder`}
    >
      <View class="size-12 items-center justify-center rounded-(--r-card) border border-sep bg-card">
        <Icon name={icon} size={22} tone="ink-3" />
      </View>
      <Text
        class="text-center text-(length:--text-subhead) font-semibold text-ink-title"
        testID={`${props.type}-placeholder-title`}
      >
        {title()}
      </Text>
      <Text class="max-w-[420px] text-center text-(length:--text-caption) text-ink-2">
        {desc()}
      </Text>
      <If when={!compact()}>
        <Button
          label={t("tabs.close")}
          variant="secondary"
          size="sm"
          compactTouch
          testID={`${props.type}-placeholder-close`}
          onPress={() => props.workspace.closePanel(props.panelId)}
        />
      </If>
    </View>
  );
}
