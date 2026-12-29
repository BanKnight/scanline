import { computed, horizontalSizeClass, keymap, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { sanitizeInlineText } from "./safeText";
import { impactPreview } from "./trustText";
import type { ApprovalRequest, TerminalWorkspace } from "./workspace";

export interface ApprovalOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Global execution approval overlay (M4 feature 20, `trust-approval.html`):
 * blocks the gated command while the terminal output behind stays visible.
 * Shows the request source, the exact command, a local impact preview and
 * the three-way choice (allow once / add to allowlist / deny); every choice
 * is recorded in the block audit trail. Esc denies.
 */
export function ApprovalOverlay(props: ApprovalOverlayProps) {
  const workspace = props.workspace;
  const request = computed<ApprovalRequest | null>(() => workspace.approvalRequest());
  const compact = computed(() => horizontalSizeClass() === "compact");
  const command = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.command);
  });
  const title = computed(() => {
    const current = request();
    if (current === null) return "";
    if (current.source === "plugin") return t("approval.titlePlugin");
    if (current.source === "ai") return t("approval.titleAi");
    return t("approval.title");
  });
  const sourceLine = computed(() => {
    const current = request();
    if (current === null) return "";
    const actor = sanitizeInlineText(current.actor);
    const session = sanitizeInlineText(current.session);
    const task = sanitizeInlineText(current.task);
    return task.length > 0
      ? t("approval.sourceTask", { actor, session, task })
      : t("approval.source", { actor, session });
  });
  const impact = computed(() => {
    const current = request();
    if (current === null) return "";
    return impactPreview(current.facts, current.irreversible, t);
  });

  keymap.bind("escape", () => workspace.dismissApproval(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class="absolute inset-0 items-center px-3 pt-[110px]"
      testID="approval-overlay"
      style={{ zIndex: 20 }}
    >
      <View
        class="absolute inset-0"
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="alertdialog"
        accessibilityLabel={title()}
        class={`${compact() ? "w-full" : "w-[560px]"} max-w-full flex-col overflow-hidden rounded-(--r-btn) border border-sep bg-elevated`}
        style={{
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5)",
        }}
        testID="approval-card"
      >
        <View class="flex-row items-center gap-2 bg-danger/10 px-4 py-3">
          <Icon name="warning" size={16} tone="danger-text" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-danger-text"
            testID="approval-title"
          >
            {title()}
          </Text>
        </View>
        <View class="px-4 pt-2.5">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="approval-source"
          >
            {sourceLine()}
          </Text>
        </View>
        <If when={request()?.channel === "in-band"}>
          <View
            class="mx-4 mt-2 flex-row items-center gap-1.5 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2"
            testID="approval-self-reported"
          >
            <Icon name="warning" size={14} tone="warning-text" />
            <Text class="min-w-0 flex-1 text-(length:--text-caption) text-warning-text">
              {t("approval.selfReported")}
            </Text>
          </View>
        </If>
        <View class="mx-4 my-2 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5">
          <Text
            class="font-mono text-(length:--text-footnote) text-term-ink"
            testID="approval-command"
          >
            {command()}
          </Text>
        </View>
        <View
          class="mx-4 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2.5"
          testID="approval-impact"
        >
          <Text class="text-(length:--text-caption) text-ink-1">
            {t("approval.impact", { facts: impact() })}
          </Text>
        </View>
        <View class="flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={t("approval.allowOnce")}
              icon="check"
              size="lg"
              variant="success"
              compactTouch
              testID="approval-allow"
              onPress={() => workspace.resolveApproval("allow")}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("approval.allowlist")}
              size="lg"
              variant="secondary"
              compactTouch
              testID="approval-allowlist"
              onPress={() => workspace.resolveApproval("allowlist")}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("approval.deny")}
              icon="close"
              size="lg"
              variant="danger"
              compactTouch
              testID="approval-deny"
              onPress={() => workspace.resolveApproval("deny")}
            />
          </View>
        </View>
        <Text
          class="px-4 pb-3 text-(length:--text-micro) text-ink-3"
          testID="approval-note"
        >
          {t("approval.note")}
        </Text>
      </View>
    </View>
  );
}
