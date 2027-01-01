import { computed, horizontalSizeClass, keymap, Scroll, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { sanitizeInlineText } from "./safeText";
import type { AiExplainRequest, TerminalWorkspace } from "./workspace";

export interface AiExplainOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * AI explain request overlay (M4 feature 29): an extension asked the host
 * through `ai.explain` to explain a finished block with the configured AI
 * provider. The extension never sees the endpoint, key variable or response
 * body — only the user's approval starts the host-side request (audit
 * `approval`), deny / Esc / back record `deny`, and the result is stored on
 * the block (`kind: "ai"` audit). AI explanation is never allowlisted.
 */
export function AiExplainOverlay(props: AiExplainOverlayProps) {
  const workspace = props.workspace;
  const request = computed<AiExplainRequest | null>(() =>
    workspace.aiExplainRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const title = computed(() => t("aiExplain.title"));
  const sourceLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("aiExplain.source", {
      actor: sanitizeInlineText(current.actor),
    });
  });
  const targetLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("aiExplain.target", {
      session: sanitizeInlineText(current.sessionLabel),
      block: String(current.blockId),
    });
  });
  // `request.command` / `request.output` are already sanitized and clipped by
  // the shared prompt payload (`explainBlockPreview`) exactly as they will be
  // sent to the provider; keep them verbatim so the preview equals the body.
  const command = computed(() => {
    const current = request();
    if (current === null) return "";
    return current.command || `#${current.blockId}`;
  });
  const output = computed(() => {
    const current = request();
    if (current === null) return "";
    return current.output;
  });
  const truncated = computed(() => {
    const current = request();
    return (
      current !== null &&
      (current.commandTruncated || current.outputTruncated)
    );
  });
  const taskTruncated = computed(() => request()?.taskTruncated === true);
  const taskLine = computed(() => {
    const current = request();
    if (current === null || current.task.length === 0) return "";
    return t("aiExplain.task", {
      task: sanitizeInlineText(current.task),
    });
  });
  const providerLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return current.local
      ? t("aiExplain.providerLocal", {
          provider: sanitizeInlineText(current.provider),
        })
      : t("aiExplain.providerRemote", {
          provider: sanitizeInlineText(current.provider),
        });
  });
  const loading = computed(() => request()?.loading === true);
  const unavailable = computed(() => request()?.error === "unavailable");
  const retryable = computed(() => request()?.retryable === true);
  const errorMessage = computed(() => {
    const current = request();
    if (current === null) return "";
    if (current.error === "unavailable") return t("aiExplain.unavailable");
    return current.errorText ?? "";
  });
  // Non-retryable failures (block gone, AI explain disabled, provider
  // configuration invalid) cannot succeed by approving again, so keep the
  // button disabled; retryable provider errors stay enabled and say Retry.
  const approveDisabled = computed(
    () => unavailable() || (errorMessage() !== "" && !retryable()),
  );

  keymap.bind("escape", () => workspace.dismissAiExplain(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class={`absolute inset-0 items-center px-3 ${compact() ? "pt-[72px] pb-3" : "pt-[110px]"}`}
      testID="ai-explain-overlay"
      style={{ zIndex: 20 }}
    >
      <View
        class="absolute inset-0"
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="alertdialog"
        accessibilityLabel={title()}
        accessibilityDescription={t("aiExplain.warning")}
        class={`${compact() ? "w-full h-full" : "w-[560px]"} max-w-full flex-col overflow-hidden rounded-(--r-btn) border border-sep bg-elevated`}
        style={{
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5)",
        }}
        testID="ai-explain-card"
      >
        <View class="shrink-0 flex-row items-center gap-2 bg-brand-tint px-4 py-3">
          <Icon name="sparkles" size={16} tone="ink-1" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-ink-title"
            testID="ai-explain-title"
          >
            {title()}
          </Text>
        </View>
        <Scroll
          class={compact() ? "min-h-0 flex-1" : "flex-col"}
          contentClass="flex-col"
          testID="ai-explain-body-scroll"
        >
        <View class="px-4 pb-2 pt-2.5">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="ai-explain-source"
          >
            {sourceLine()}
          </Text>
        </View>
        <View class="px-4 pb-2">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="ai-explain-target"
          >
            {targetLine()}
          </Text>
        </View>
        <If when={taskLine() !== ""}>
          <View class="px-4 pb-2">
            <Text
              class="text-(length:--text-footnote) text-ink-2"
              testID="ai-explain-task"
            >
              {taskLine()}
            </Text>
          </View>
        </If>
        <View class="px-4 pb-2">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="ai-explain-provider"
          >
            {providerLine()}
          </Text>
        </View>
        <View
          class="mx-4 mb-2 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5"
          testID="ai-explain-command-box"
        >
          <Text
            class="text-(length:--text-micro) text-term-ink-2"
            testID="ai-explain-command-label"
          >
            {t("aiExplain.command")}
          </Text>
          <Scroll
            class="max-h-[140px] min-h-0"
            contentClass="flex-col"
            testID="ai-explain-command-scroll"
          >
            <Text
              class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
              testID="ai-explain-command"
            >
              {command()}
            </Text>
          </Scroll>
        </View>
        <View
          class="mx-4 mb-2 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5"
          testID="ai-explain-output-box"
        >
          <Text
            class="text-(length:--text-micro) text-term-ink-2"
            testID="ai-explain-output-label"
          >
            {t("aiExplain.output")}
          </Text>
          <Scroll
            class="max-h-[120px] min-h-0"
            contentClass="flex-col"
            testID="ai-explain-output-scroll"
          >
            <Text
              class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
              testID="ai-explain-output"
            >
              {output() === "" ? t("aiExplain.outputEmpty") : output()}
            </Text>
          </Scroll>
        </View>
        <If when={truncated()}>
          <View class="px-4 pb-2" testID="ai-explain-truncated">
            <Text class="text-(length:--text-caption) text-ink-2">
              {t("aiExplain.truncated")}
            </Text>
          </View>
        </If>
        <If when={taskTruncated()}>
          <View class="px-4 pb-2" testID="ai-explain-task-truncated">
            <Text class="text-(length:--text-caption) text-ink-2">
              {t("aiExplain.taskTruncated")}
            </Text>
          </View>
        </If>
        <If when={loading()}>
          <View
            role="status"
            accessibilityLiveRegion="polite"
            class="mx-4 mb-2 rounded-(--r-seg) border border-brand/35 bg-brand-tint px-3 py-2"
            testID="ai-explain-working"
          >
            <Text class="text-(length:--text-caption) text-ink-1">
              {t("aiExplain.working")}
            </Text>
          </View>
        </If>
        <If when={errorMessage() !== ""}>
          <View
            role="alert"
            accessibilityLiveRegion="polite"
            class="mx-4 mb-2 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
            testID="ai-explain-error"
          >
            <Text class="text-(length:--text-caption) text-ink-1">
              {errorMessage()}
            </Text>
          </View>
        </If>
        </Scroll>
        <View
          class="shrink-0 mx-4 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2.5"
          testID="ai-explain-warning"
        >
          <Text class="text-(length:--text-caption) text-ink-1">
            {t("aiExplain.warning")}
          </Text>
        </View>
        <View class="shrink-0 flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={retryable() ? t("aiExplain.retry") : t("aiExplain.approve")}
              icon="sparkles"
              size="lg"
              variant="success"
              compactTouch
              busy={loading()}
              disabled={approveDisabled()}
              testID="ai-explain-approve"
              onPress={() => workspace.resolveAiExplain("allow")}
            />
          </View>
          <View class="flex-1">
            <Button
              label={loading() ? t("aiExplain.cancel") : t("approval.deny")}
              icon={loading() ? "close" : "check"}
              size="lg"
              variant="secondary"
              compactTouch
              testID="ai-explain-deny"
              onPress={() => workspace.resolveAiExplain("deny")}
            />
          </View>
        </View>
        <Text
          class="shrink-0 px-4 pb-3 text-(length:--text-micro) text-ink-2"
          testID="ai-explain-note"
        >
          {t("aiExplain.note")}
        </Text>
      </View>
    </View>
  );
}
