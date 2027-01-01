import { computed, horizontalSizeClass, keymap, Scroll, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { sanitizeInlineText } from "./safeText";
import type { BlockDeleteRequest, TerminalWorkspace } from "./workspace";

export interface BlockDeleteOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Block delete request overlay (M4 feature 29): an extension asked the host
 * through `blocks.delete` to delete a finished captured block. The plugin
 * never deletes the block directly — only the user's approval deletes it
 * (audit `approval`), and deny / Esc / back record a deny audit entry.
 * Block deletion is never allowlisted.
 */
export function BlockDeleteOverlay(props: BlockDeleteOverlayProps) {
  const workspace = props.workspace;
  const request = computed<BlockDeleteRequest | null>(() =>
    workspace.blockDeleteRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const title = computed(() => t("blockDelete.title"));
  const sourceLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("blockDelete.source", {
      actor: sanitizeInlineText(current.actor),
    });
  });
  const targetLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("blockDelete.target", {
      session: sanitizeInlineText(current.sessionLabel),
      block: String(current.blockId),
    });
  });
  const command = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.command);
  });
  const taskLine = computed(() => {
    const current = request();
    if (current === null || current.task.length === 0) return "";
    return t("blockDelete.task", {
      task: sanitizeInlineText(current.task),
    });
  });
  const errorMessage = computed(() =>
    request()?.error === "unavailable" ? t("blockDelete.unavailable") : "",
  );

  keymap.bind("escape", () => workspace.dismissBlockDelete(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class="absolute inset-0 items-center px-3 pt-[110px]"
      testID="block-delete-overlay"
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
        testID="block-delete-card"
      >
        <View class="flex-row items-center gap-2 bg-danger/10 px-4 py-3">
          <Icon name="warning" size={16} tone="danger-text" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-danger-text"
            testID="block-delete-title"
          >
            {title()}
          </Text>
        </View>
        <View class="px-4 pb-2 pt-2.5">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="block-delete-source"
          >
            {sourceLine()}
          </Text>
        </View>
        <View class="px-4 pb-2">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="block-delete-target"
          >
            {targetLine()}
          </Text>
        </View>
        <If when={taskLine() !== ""}>
          <View class="px-4 pb-2">
            <Text
              class="text-(length:--text-footnote) text-ink-2"
              testID="block-delete-task"
            >
              {taskLine()}
            </Text>
          </View>
        </If>
        <View
          class="mx-4 mb-2 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5"
          testID="block-delete-command-box"
        >
          <Text
            class="text-(length:--text-micro) text-term-ink-2"
            testID="block-delete-command-label"
          >
            {t("blockDelete.command")}
          </Text>
          <Scroll
            class="max-h-[140px] min-h-0"
            contentClass="flex-col"
            testID="block-delete-command-scroll"
          >
            <Text
              class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
              testID="block-delete-command"
            >
              {command()}
            </Text>
          </Scroll>
        </View>
        <If when={errorMessage() !== ""}>
          <View
            class="mx-4 mb-2 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
            testID="block-delete-error"
          >
            <Text class="text-(length:--text-caption) text-danger-text">
              {errorMessage()}
            </Text>
          </View>
        </If>
        <View
          class="mx-4 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2.5"
          testID="block-delete-warning"
        >
          <Text class="text-(length:--text-caption) text-ink-1">
            {t("blockDelete.warning")}
          </Text>
        </View>
        <View class="flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={t("blockDelete.approve")}
              icon="close"
              size="lg"
              variant="danger"
              compactTouch
              disabled={errorMessage() !== ""}
              testID="block-delete-approve"
              onPress={() => workspace.resolveBlockDelete("allow")}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("approval.deny")}
              icon="check"
              size="lg"
              variant="secondary"
              compactTouch
              testID="block-delete-deny"
              onPress={() => workspace.resolveBlockDelete("deny")}
            />
          </View>
        </View>
        <Text
          class="px-4 pb-3 text-(length:--text-micro) text-ink-3"
          testID="block-delete-note"
        >
          {t("blockDelete.note")}
        </Text>
      </View>
    </View>
  );
}
