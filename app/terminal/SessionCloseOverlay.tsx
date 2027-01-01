import { computed, horizontalSizeClass, keymap, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { sanitizeInlineText } from "./safeText";
import type { SessionCloseRequest, TerminalWorkspace } from "./workspace";

export interface SessionCloseOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Session close request overlay (M4 feature 29): an extension asked the host
 * through `sessions.close` to close a session. The plugin never closes the
 * panel directly — only the user's approval closes it (audit `approval`), and
 * deny / Esc / back record a deny audit entry. Session close is never
 * allowlisted.
 */
export function SessionCloseOverlay(props: SessionCloseOverlayProps) {
  const workspace = props.workspace;
  const request = computed<SessionCloseRequest | null>(() =>
    workspace.sessionCloseRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const title = computed(() => t("sessionClose.title"));
  const sourceLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("sessionClose.source", {
      actor: sanitizeInlineText(current.actor),
    });
  });
  const targetLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("sessionClose.target", {
      session: sanitizeInlineText(current.sessionLabel),
    });
  });
  const taskLine = computed(() => {
    const current = request();
    if (current === null || current.task.length === 0) return "";
    return t("sessionClose.task", {
      task: sanitizeInlineText(current.task),
    });
  });
  const errorMessage = computed(() =>
    request()?.error === "unavailable" ? t("sessionClose.unavailable") : "",
  );

  keymap.bind("escape", () => workspace.dismissSessionClose(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class="absolute inset-0 items-center px-3 pt-[110px]"
      testID="session-close-overlay"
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
        testID="session-close-card"
      >
        <View class="flex-row items-center gap-2 bg-danger/10 px-4 py-3">
          <Icon name="warning" size={16} tone="danger-text" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-danger-text"
            testID="session-close-title"
          >
            {title()}
          </Text>
        </View>
        <View class="px-4 pb-2 pt-2.5">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="session-close-source"
          >
            {sourceLine()}
          </Text>
        </View>
        <View class="px-4 pb-2">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="session-close-target"
          >
            {targetLine()}
          </Text>
        </View>
        <If when={taskLine() !== ""}>
          <View class="px-4 pb-2">
            <Text
              class="text-(length:--text-footnote) text-ink-2"
              testID="session-close-task"
            >
              {taskLine()}
            </Text>
          </View>
        </If>
        <If when={errorMessage() !== ""}>
          <View
            class="mx-4 mb-2 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
            testID="session-close-error"
          >
            <Text class="text-(length:--text-caption) text-danger-text">
              {errorMessage()}
            </Text>
          </View>
        </If>
        <View
          class="mx-4 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2.5"
          testID="session-close-warning"
        >
          <Text class="text-(length:--text-caption) text-ink-1">
            {t("sessionClose.warning")}
          </Text>
        </View>
        <View class="flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={t("sessionClose.approve")}
              icon="close"
              size="lg"
              variant="danger"
              compactTouch
              disabled={errorMessage() !== ""}
              testID="session-close-approve"
              onPress={() => workspace.resolveSessionClose("allow")}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("approval.deny")}
              icon="check"
              size="lg"
              variant="secondary"
              compactTouch
              testID="session-close-deny"
              onPress={() => workspace.resolveSessionClose("deny")}
            />
          </View>
        </View>
        <Text
          class="px-4 pb-3 text-(length:--text-micro) text-ink-3"
          testID="session-close-note"
        >
          {t("sessionClose.note")}
        </Text>
      </View>
    </View>
  );
}
