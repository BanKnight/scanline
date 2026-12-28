import { computed, keymap, Scroll, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import type { TerminalWorkspace } from "./workspace";

export interface PasteConfirmProps {
  panelId: string;
  workspace: TerminalWorkspace;
}

/**
 * Confirmation overlay for the two untrusted input paths (design spec §4
 * paste protection, approval layer visual): multi-line clipboard pastes show
 * the line count and sanitized first-line preview; reruns of captured OSC 133
 * commands show the full sanitized command. The pane's Terminal stays focused
 * but read-only, so Enter confirms and Esc cancels by keyboard.
 */
export function PasteConfirm(props: PasteConfirmProps) {
  const workspace = props.workspace;
  const isPaste = computed(() => workspace.confirmKind() === "paste");
  const isRerun = computed(() => workspace.confirmKind() === "rerun");
  const isAi = computed(() => workspace.confirmKind() === "ai-command");
  const title = computed(() =>
    isAi()
      ? t("ai.confirmCommandTitle")
      : isRerun()
        ? t("blocks.rerunConfirmTitle")
        : t("paste.confirmTitle"),
  );
  keymap.bind("escape", () => workspace.cancelPaste(), {
    when: "always",
    overFocused: true,
  });
  keymap.bind("enter", () => workspace.confirmPaste(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class="absolute inset-0 items-center justify-center p-3"
      testID={`paste-confirm-${props.panelId}`}
    >
      <View
        class="absolute inset-0"
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="alertdialog"
        accessibilityLabel={title()}
        class="w-[420px] max-w-full flex-col gap-2 rounded-(--r-btn) border border-sep-strong bg-elevated p-3"
        testID={`paste-confirm-card-${props.panelId}`}
      >
        <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
          {title()}
        </Text>
        <If when={isRerun()}>
          <Text class="text-(length:--text-caption) text-ink-2">
            {t("blocks.rerunConfirmHint")}
          </Text>
        </If>
        <If when={isAi()}>
          <Text class="text-(length:--text-caption) text-ink-2">
            {t("ai.confirmCommandHint")}
          </Text>
        </If>
        <If when={isPaste()}>
          <Text
            class="text-(length:--text-caption) text-ink-2"
            testID={`paste-confirm-lines-${props.panelId}`}
          >
            {t("paste.confirmLines", { count: workspace.pasteConfirmLines() })}
          </Text>
        </If>
        <View class="flex-col gap-1 rounded-(--r-seg) border border-sep bg-term px-2.5 py-2">
          <Text class="text-(length:--text-micro) text-ink-3">
            {isAi()
              ? t("ai.generatedCommand")
              : isRerun()
                ? t("blocks.rerunConfirmCommand")
                : t("paste.firstLine")}
          </Text>
          <Scroll
            class="max-h-[140px] min-h-0"
            contentClass="flex-col"
            testID={`paste-confirm-scroll-${props.panelId}`}
          >
            <Text
              class={`font-mono text-(length:--text-caption) text-term-ink ${isPaste() ? "truncate" : ""}`}
              style={{ minWidth: 0 }}
              testID={`paste-confirm-first-${props.panelId}`}
            >
              {isPaste()
                ? workspace.pasteConfirmFirstLine()
                : workspace.rerunConfirmCommand()}
            </Text>
          </Scroll>
        </View>
        <View class="flex-row justify-end gap-2 pt-1">
          <Button
            label={t("paste.cancel")}
            size="sm"
            variant="secondary"
            testID={`paste-cancel-${props.panelId}`}
            onPress={() => workspace.cancelPaste()}
          />
          <Button
            label={isPaste() ? t("paste.confirm") : t("blocks.rerunConfirm")}
            size="sm"
            variant="primary"
            testID={`paste-confirm-ok-${props.panelId}`}
            onPress={() => workspace.confirmPaste()}
          />
        </View>
      </View>
    </View>
  );
}
