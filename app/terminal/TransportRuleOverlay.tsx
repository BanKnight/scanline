import {
  computed,
  horizontalSizeClass,
  keymap,
  Scroll,
  signal,
  Text,
  token,
  View,
} from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { ruleErrorMessage } from "./errors";
import { sanitizeInlineText } from "./safeText";
import { TUNNEL_KIND_LABEL } from "./tunnel";
import type { TransportRuleRequest, TerminalWorkspace } from "./workspace";

export interface TransportRuleOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Tunnel rule request overlay (M4 feature 29): an extension asked the host
 * through `transports.requestRule` to save a tunnel rule. The plugin never
 * writes the vault directly — only the user's approval saves the rule
 * (updating a connected tunnel tab and starting the forward when present)
 * and records an `approval` audit entry with the new rule id; deny / Esc /
 * back record `deny`. Wildcard listen addresses need a second confirming
 * press (matching the manual rule form); retryable failures (vault storage,
 * unavailable vault, renamed host) keep approval enabled as Retry. Tunnel
 * rules are never allowlisted.
 */
export function TransportRuleOverlay(props: TransportRuleOverlayProps) {
  const workspace = props.workspace;
  const request = computed<TransportRuleRequest | null>(() =>
    workspace.transportRuleRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const title = computed(() => t("transportRule.title"));
  const sourceLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("transportRule.source", {
      actor: sanitizeInlineText(current.actor),
    });
  });
  const targetLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("transportRule.target", {
      target: sanitizeInlineText(current.hostLabel),
    });
  });
  const affectedLine = computed(() => {
    const current = request();
    if (current === null || current.scope !== "global") return "";
    if (current.affectedHosts.length === 0) {
      return t("transportRule.affectedHostsNone");
    }
    const hosts = current.affectedHosts
      .map((entry) =>
        t(
          entry.connected
            ? "transportRule.affectedHostConnected"
            : "transportRule.affectedHostDisconnected",
          { host: sanitizeInlineText(entry.label) },
        ),
      )
      .join(", ");
    return t("transportRule.affectedHosts", { hosts });
  });
  const taskLine = computed(() => {
    const current = request();
    if (current === null || current.task.length === 0) return "";
    return t("transportRule.task", {
      task: sanitizeInlineText(current.task),
    });
  });
  const taskTruncated = computed(() => request()?.taskTruncated === true);
  const name = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.name);
  });
  const kindLabel = computed(() => {
    const current = request();
    return current === null ? "" : t(TUNNEL_KIND_LABEL[current.kind]);
  });
  const pathLabel = computed(() => {
    const current = request();
    if (current === null) return "";
    // An empty listen host binds loopback in the native forward engine for
    // every kind, so the preview shows the same address the engine uses.
    const bindHost = current.bindHost.length > 0
      ? current.bindHost
      : "127.0.0.1";
    const bindPort = current.kind === "remote" &&
        (current.bindPort === "0" || current.bindPort.length === 0)
      ? t("transportRule.portAuto")
      : current.bindPort;
    const target = current.dynamic
      ? t("tunnel.targetDynamic")
      : `${sanitizeInlineText(current.targetHost)}:${current.targetPort}`;
    return t("tunnel.rulePath", {
      bind: sanitizeInlineText(`${bindHost}:${bindPort}`),
      target,
    });
  });
  const wildcard = computed(() => request()?.wildcard === true);
  const dynamic = computed(() => request()?.dynamic === true);
  const saving = computed(() => request()?.saving === true);
  const retryable = computed(
    () => request()?.error !== undefined && request()?.retryable === true,
  );
  const errorMessage = computed(() => {
    const current = request();
    if (current === null || current.error === undefined) return "";
    if (current.error === "unavailable") return t("transportRule.unavailable");
    if (current.error === "unavailableStore") {
      return t("transportRule.unavailableStore");
    }
    if (current.error === "revoked") return t("transportRule.revoked");
    if (current.error === "hostChanged") return t("transportRule.hostChanged");
    return ruleErrorMessage(current.error);
  });
  // Permanent failures cannot succeed by approving again, so keep the
  // button disabled; retryable failures stay enabled and say Retry.
  const approveDisabled = computed(
    () => saving() || (errorMessage() !== "" && !retryable()),
  );
  // Wildcard listen addresses require a second confirming press: the first
  // press turns the primary action into a danger confirmation. The
  // confirmation is bound to the request state (id + error/retryable), so a
  // new request or a failed save requires confirming again.
  const confirmState = signal("");
  const requestStateKey = computed(() => {
    const current = request();
    if (current === null) return "";
    return `${current.requestedAt}:${current.error ?? ""}:${current.retryable === true ? "1" : "0"}`;
  });
  const dangerConfirm = computed(
    () => wildcard() && confirmState() === requestStateKey(),
  );
  const approveLabel = computed(() => {
    if (dangerConfirm()) return t("tunnel.wildcardConfirm");
    if (retryable()) return t("transportRule.retry");
    return t("transportRule.approve");
  });
  const approve = () => {
    if (saving() || approveDisabled()) return;
    if (wildcard() && confirmState() !== requestStateKey()) {
      confirmState.set(requestStateKey());
      return;
    }
    workspace.resolveTransportRule("allow");
  };

  keymap.bind("escape", () => workspace.dismissTransportRule(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class={`absolute inset-0 items-center px-3 pb-3 ${compact() ? "pt-[72px]" : "pt-[110px]"}`}
      testID="transport-rule-overlay"
      style={{ zIndex: 20 }}
    >
      <View
        class="absolute inset-0"
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="alertdialog"
        accessibilityLabel={title()}
        accessibilityDescription={t(
          request()?.scope === "global"
            ? "transportRule.warningGlobal"
            : "transportRule.warning",
        )}
        class={`${compact() ? "w-full h-full" : "w-[560px] max-h-full"} max-w-full flex-col overflow-hidden rounded-(--r-btn) border border-sep bg-elevated`}
        style={{
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5)",
        }}
        testID="transport-rule-card"
      >
        <View class="shrink-0 flex-row items-center gap-2 bg-danger/10 px-4 py-3">
          <Icon name="warning" size={16} tone="ink-1" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-ink-title"
            testID="transport-rule-title"
          >
            {title()}
          </Text>
        </View>
        <Scroll
          class={compact() ? "min-h-0 flex-1" : "min-h-0 flex-initial"}
          contentClass="flex-col"
          testID="transport-rule-body-scroll"
        >
          <View class="px-4 pb-2 pt-2.5">
            <Text
              class="text-(length:--text-footnote) text-ink-2"
              testID="transport-rule-source"
            >
              {sourceLine()}
            </Text>
          </View>
          <View class="px-4 pb-2">
            <Text
              class="text-(length:--text-footnote) text-ink-2"
              testID="transport-rule-target"
            >
              {targetLine()}
            </Text>
          </View>
          <If when={affectedLine() !== ""}>
            <View class="px-4 pb-2" testID="transport-rule-affected">
              <Text class="text-(length:--text-footnote) text-ink-2">
                {affectedLine()}
              </Text>
            </View>
          </If>
          <If when={taskLine() !== ""}>
            <View class="px-4 pb-2">
              <Text
                class="text-(length:--text-footnote) text-ink-2"
                testID="transport-rule-task"
              >
                {taskLine()}
              </Text>
            </View>
          </If>
          <If when={taskTruncated()}>
            <View class="px-4 pb-2" testID="transport-rule-task-truncated">
              <Text class="text-(length:--text-caption) text-ink-2">
                {t("transportRule.taskTruncated")}
              </Text>
            </View>
          </If>
          <View
            class="mx-4 mb-2 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5"
            testID="transport-rule-box"
          >
            <Text
              class="text-(length:--text-micro) text-term-ink-2"
              testID="transport-rule-name-label"
            >
              {t("tunnel.ruleNameLabel")}
            </Text>
            <Text
              class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
              testID="transport-rule-name"
            >
              {name()}
            </Text>
            <Text
              class="mt-2 text-(length:--text-micro) text-term-ink-2"
              testID="transport-rule-kind-label"
            >
              {t("tunnel.ruleKind")}
            </Text>
            <Text
              class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
              testID="transport-rule-kind"
            >
              {kindLabel()}
            </Text>
            <Text
              class="mt-2 text-(length:--text-micro) text-term-ink-2"
              testID="transport-rule-path-label"
            >
              {t("tunnel.colPath")}
            </Text>
            <Text
              class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
              testID="transport-rule-path"
            >
              {pathLabel()}
            </Text>
          </View>
          <If when={wildcard()}>
            <View
              class="mx-4 mb-2 flex-row items-center gap-1.5 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2"
              testID="transport-rule-wildcard"
            >
              <Icon name="warning" size={14} tone="ink-1" />
              <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-1">
                {t("tunnel.wildcardWarning")}
              </Text>
            </View>
          </If>
          <If when={dynamic()}>
            <View class="px-4 pb-2" testID="transport-rule-dynamic">
              <Text class="text-(length:--text-caption) text-ink-2">
                {t("tunnel.socksUnauthNote")}
              </Text>
            </View>
          </If>
        </Scroll>
        <If when={errorMessage() !== ""}>
          <View
            role="alert"
            class="shrink-0 mx-4 mb-2 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
            testID="transport-rule-error"
          >
            <Text class="text-(length:--text-caption) text-ink-1">
              {errorMessage()}
            </Text>
          </View>
        </If>
        <View
          class="shrink-0 mx-4 mb-3 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2.5"
          testID="transport-rule-warning"
        >
          <Text class="text-(length:--text-caption) text-ink-1">
            {t(
              request()?.scope === "global"
                ? "transportRule.warningGlobal"
                : "transportRule.warning",
            )}
          </Text>
        </View>
        <View class="shrink-0 flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={approveLabel()}
              icon="check"
              size="lg"
              variant={dangerConfirm() ? "danger" : "success"}
              compactTouch
              busy={saving()}
              disabled={approveDisabled()}
              testID="transport-rule-approve"
              onPress={approve}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("approval.deny")}
              icon="close"
              size="lg"
              variant="secondary"
              compactTouch
              disabled={saving()}
              testID="transport-rule-deny"
              onPress={() => {
                void workspace.resolveTransportRule("deny");
              }}
            />
          </View>
        </View>
        <Text
          class="shrink-0 px-4 pb-3 text-(length:--text-micro) text-ink-2"
          testID="transport-rule-note"
        >
          {t("transportRule.note")}
        </Text>
      </View>
    </View>
  );
}
