import { computed, horizontalSizeClass, keymap, Scroll, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { sanitizeInlineText } from "./safeText";
import type { CloseConfirmRequest, TerminalWorkspace } from "./workspace";

export interface CloseConfirmOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Local close confirmation (M4 Nex suggestion 2): closing a terminal that
 * still has foreground work, a running command block or a reported working
 * program waits for the user. Unlike the extension-request overlays this is
 * not a trust decision: no audit entry or allowlist is involved — confirming
 * simply closes the panel, cancelling keeps the session and refocuses it.
 */
export function CloseConfirmOverlay(props: CloseConfirmOverlayProps) {
  const workspace = props.workspace;
  const request = computed<CloseConfirmRequest | null>(() =>
    workspace.closeConfirmRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const title = computed(() => t("closeConfirm.title"));
  const targetLine = computed(() => {
    const current = request();
    if (current === null) return "";
    const label = sanitizeInlineText(current.sessionLabel).trim();
    if (label.length === 0) return t("closeConfirm.targetUntitled");
    return t("closeConfirm.target", { session: label });
  });
  const warning = computed(() => {
    const reason = request()?.reason;
    if (reason === "foreground") return t("closeConfirm.warningForeground");
    if (reason === "running") return t("closeConfirm.warningRunning");
    if (reason === "working") return t("closeConfirm.warningWorking");
    if (reason === "waiting") return t("closeConfirm.warningWaiting");
    return "";
  });
  const command = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.command);
  });
  // Truncated commands carry an explicit ellipsis so the clipped preview is
  // never mistaken for the full command line.
  const commandLabel = computed(() => {
    const current = request();
    if (current === null || current.command === "") return "";
    return current.commandTruncated === true ? `${command()}…` : command();
  });

  keymap.bind("escape", () => workspace.dismissCloseConfirm(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class={`absolute inset-0 items-center px-3 ${compact() ? "pt-[72px] pb-3" : "pt-[110px]"}`}
      testID="close-confirm-overlay"
      style={{ zIndex: 20 }}
    >
      <View
        class="absolute inset-0"
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="alertdialog"
        accessibilityLabel={title()}
        accessibilityDescription={warning()}
        class={`${compact() ? "w-full h-full" : "w-[560px] max-h-full"} max-w-full flex-col overflow-hidden rounded-(--r-btn) border border-sep bg-elevated`}
        style={{
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5)",
        }}
        testID="close-confirm-card"
      >
        <View class="shrink-0 flex-row items-center gap-2 bg-danger/10 px-4 py-3">
          <Icon name="warning" size={16} tone="ink-1" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-ink-title"
            testID="close-confirm-title"
          >
            {title()}
          </Text>
        </View>
        <Scroll
          class={compact() ? "min-h-0 flex-1" : "min-h-0 flex-initial"}
          contentClass="flex-col"
          testID="close-confirm-body-scroll"
        >
          <View class="shrink-0 px-4 pb-2 pt-2.5">
            <Text
              class="text-(length:--text-footnote) text-ink-2"
              testID="close-confirm-target"
            >
              {targetLine()}
            </Text>
          </View>
          <If when={command() !== ""}>
            <View
              class="mx-4 mb-2 shrink-0 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5"
              testID="close-confirm-command-box"
            >
              <Text
                class="text-(length:--text-micro) text-term-ink-2"
                testID="close-confirm-command-label"
              >
                {t("closeConfirm.command")}
              </Text>
              <Scroll
                class="max-h-[140px] min-h-0"
                contentClass="flex-col"
                testID="close-confirm-command-scroll"
              >
                <Text
                  class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
                  testID="close-confirm-command"
                >
                  {commandLabel()}
                </Text>
              </Scroll>
            </View>
          </If>
          <View
            class="mx-4 shrink-0 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2.5"
            testID="close-confirm-warning"
          >
            <Text class="text-(length:--text-caption) text-ink-1">
              {warning()}
            </Text>
          </View>
        </Scroll>
        <View class="shrink-0 flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={t("closeConfirm.approve")}
              icon="close"
              size="lg"
              variant="danger"
              compactTouch
              testID="close-confirm-approve"
              onPress={() => workspace.resolveCloseConfirm("allow")}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("closeConfirm.deny")}
              icon="check"
              size="lg"
              variant="secondary"
              compactTouch
              testID="close-confirm-deny"
              onPress={() => workspace.resolveCloseConfirm("deny")}
            />
          </View>
        </View>
        <Text
          class="shrink-0 px-4 pb-3 text-(length:--text-micro) text-ink-2"
          testID="close-confirm-note"
        >
          {t("closeConfirm.note")}
        </Text>
      </View>
    </View>
  );
}
