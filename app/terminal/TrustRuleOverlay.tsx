import { computed, horizontalSizeClass, keymap, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { sanitizeInlineText } from "./safeText";
import type {
  RuleApprovalRequest,
  TerminalWorkspace,
  TrustRuleError,
} from "./workspace";

function errorKey(error: TrustRuleError) {
  switch (error) {
    case "empty":
      return "rules.errorEmpty" as const;
    case "too-long":
      return "rules.errorTooLong" as const;
    case "unsafe":
      return "rules.errorUnsafe" as const;
    case "invalid":
      return "rules.errorInvalid" as const;
    case "limit":
      return "rules.errorLimit" as const;
    case "duplicate":
      return "rules.errorDuplicate" as const;
    case "changed":
      return "rules.errorChanged" as const;
    default:
      return "rules.errorMissing" as const;
  }
}

export interface TrustRuleOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Allowlist rule request overlay (M4 feature 20): an extension asked the
 * host to add or remove an allowlist rule through `trust.requestRule` /
 * `trust.requestRuleRemoval`. The plugin never writes the allowlist directly
 * — only the user's approval adds (origin `approval`) or removes the rule,
 * and deny / Esc / back record a deny audit entry. Wide-match patterns are
 * allowed but prominently warned about.
 */
export function TrustRuleOverlay(props: TrustRuleOverlayProps) {
  const workspace = props.workspace;
  const request = computed<RuleApprovalRequest | null>(() =>
    workspace.ruleApprovalRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const removing = computed(() => request()?.action === "remove");
  const title = computed(() =>
    t(removing() ? "ruleApproval.removeTitle" : "ruleApproval.title"),
  );
  const pattern = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.pattern);
  });
  const sourceLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("ruleApproval.source", {
      actor: sanitizeInlineText(current.actor),
    });
  });
  const scopeLine = computed(() => {
    const current = request();
    if (current === null) return "";
    const scope = t(
      current.scope === "global" ? "rules.scopeGlobal" : "rules.scopeTerminal",
    );
    return t("ruleApproval.scope", { scope });
  });
  const errorMessage = computed(() => {
    const current = request();
    return current?.error === undefined ? "" : t(errorKey(current.error));
  });

  keymap.bind("escape", () => workspace.dismissRuleApproval(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class="absolute inset-0 items-center px-3 pt-[110px]"
      testID="rule-approval-overlay"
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
        testID="rule-approval-card"
      >
        <View class="flex-row items-center gap-2 bg-danger/10 px-4 py-3">
          <Icon name="warning" size={16} tone="danger-text" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-danger-text"
            testID="rule-approval-title"
          >
            {title()}
          </Text>
        </View>
        <View class="px-4 pb-2 pt-2.5">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="rule-approval-source"
          >
            {sourceLine()}
          </Text>
        </View>
        <View class="mx-4 mb-2 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5">
          <Text
            class="font-mono text-(length:--text-footnote) text-term-ink"
            testID="rule-approval-pattern"
          >
            {pattern()}
          </Text>
        </View>
        <View class="px-4 pb-2">
          <Text
            class="text-(length:--text-caption) text-ink-2"
            testID="rule-approval-scope"
          >
            {scopeLine()}
          </Text>
        </View>
        <If when={request()?.wide === true}>
          <View
            class="mx-4 mb-2 flex-row items-center gap-1.5 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2"
            testID="rule-approval-wide"
          >
            <Icon name="warning" size={14} tone="warning-text" />
            <Text class="min-w-0 flex-1 text-(length:--text-caption) text-warning-text">
              {t("rules.wideMatch")}
            </Text>
          </View>
        </If>
        <If when={errorMessage() !== ""}>
          <View
            class="mx-4 mb-2 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
            testID="rule-approval-error"
          >
            <Text class="text-(length:--text-caption) text-danger-text">
              {errorMessage()}
            </Text>
          </View>
        </If>
        <View
          class="mx-4 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2.5"
          testID="rule-approval-impact"
        >
          <Text class="text-(length:--text-caption) text-ink-1">
            {removing()
              ? t("ruleApproval.removeExplanation")
              : t("ruleApproval.explanation")}
          </Text>
        </View>
        <View class="flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={t(
                removing()
                  ? "ruleApproval.removeApprove"
                  : "ruleApproval.approve",
              )}
              icon="check"
              size="lg"
              variant={removing() ? "danger" : "success"}
              compactTouch
              testID="rule-approval-approve"
              onPress={() => workspace.resolveRuleApproval("allow")}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("approval.deny")}
              icon="close"
              size="lg"
              variant={removing() ? "secondary" : "danger"}
              compactTouch
              testID="rule-approval-deny"
              onPress={() => workspace.resolveRuleApproval("deny")}
            />
          </View>
        </View>
        <Text
          class="px-4 pb-3 text-(length:--text-micro) text-ink-3"
          testID="rule-approval-note"
        >
          {removing()
            ? t("ruleApproval.removeNote")
            : t("ruleApproval.note")}
        </Text>
      </View>
    </View>
  );
}
