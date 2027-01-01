import { computed, horizontalSizeClass, keymap, Scroll, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { sanitizeInlineText } from "./safeText";
import type { TerminalWorkspace, TerminalWriteRequest } from "./workspace";

export interface TerminalWriteOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Raw terminal write request overlay (M4 feature 29): an extension asked the
 * host through `terminals.write` to write text into a live session. The
 * plugin never writes the PTY directly — only the user's approval sends the
 * validated input (audit `approval`), and deny / Esc / back record a deny
 * audit entry. Raw input is never allowlisted and the preview escapes CR/LF,
 * tab and controls so the visible bytes cannot be spoofed.
 */
export function TerminalWriteOverlay(props: TerminalWriteOverlayProps) {
  const workspace = props.workspace;
  const request = computed<TerminalWriteRequest | null>(() =>
    workspace.terminalWriteRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const title = computed(() => t("terminalWrite.title"));
  const sourceLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("terminalWrite.source", {
      actor: sanitizeInlineText(current.actor),
    });
  });
  const targetLine = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("terminalWrite.target", {
      session: sanitizeInlineText(current.sessionLabel),
    });
  });
  const taskLine = computed(() => {
    const current = request();
    if (current === null || current.task.length === 0) return "";
    return t("terminalWrite.task", {
      task: sanitizeInlineText(current.task),
    });
  });
  const previewLabel = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("terminalWrite.preview", {
      length: String(Array.from(current.data).length),
    });
  });
  const preview = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.preview);
  });
  const newlineWarning = computed(() =>
    request()?.multiline === true ? t("terminalWrite.newlineWarning") : "",
  );
  const errorMessage = computed(() =>
    request()?.error === "unavailable" ? t("terminalWrite.unavailable") : "",
  );

  keymap.bind("escape", () => workspace.dismissTerminalWrite(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class="absolute inset-0 items-center px-3 pt-[110px]"
      testID="terminal-write-overlay"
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
        testID="terminal-write-card"
      >
        <View class="flex-row items-center gap-2 bg-danger/10 px-4 py-3">
          <Icon name="warning" size={16} tone="danger-text" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-danger-text"
            testID="terminal-write-title"
          >
            {title()}
          </Text>
        </View>
        <View class="px-4 pb-2 pt-2.5">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="terminal-write-source"
          >
            {sourceLine()}
          </Text>
        </View>
        <View class="px-4 pb-2">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="terminal-write-target"
          >
            {targetLine()}
          </Text>
        </View>
        <If when={taskLine() !== ""}>
          <View class="px-4 pb-2">
            <Text
              class="text-(length:--text-footnote) text-ink-2"
              testID="terminal-write-task"
            >
              {taskLine()}
            </Text>
          </View>
        </If>
        <View class="mx-4 mb-2 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5">
          <Text
            class="text-(length:--text-caption) text-term-ink-2"
            testID="terminal-write-preview-label"
          >
            {previewLabel()}
          </Text>
          <Scroll
            class="max-h-[140px] min-h-0"
            contentClass="flex-col"
            testID="terminal-write-preview-scroll"
          >
            <Text
              class="font-mono text-(length:--text-footnote) text-term-ink"
              testID="terminal-write-preview"
            >
              {preview()}
            </Text>
          </Scroll>
        </View>
        <If when={newlineWarning() !== ""}>
          <View
            class="mx-4 mb-2 flex-row items-center gap-1.5 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
            testID="terminal-write-newline"
          >
            <Icon name="warning" size={14} tone="danger-text" />
            <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-1">
              {newlineWarning()}
            </Text>
          </View>
        </If>
        <If when={errorMessage() !== ""}>
          <View
            class="mx-4 mb-2 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2"
            testID="terminal-write-error"
          >
            <Text class="text-(length:--text-caption) text-danger-text">
              {errorMessage()}
            </Text>
          </View>
        </If>
        <View
          class="mx-4 rounded-(--r-seg) border border-warning/40 bg-warning/10 px-3 py-2.5"
          testID="terminal-write-warning"
        >
          <Text class="text-(length:--text-caption) text-ink-1">
            {t("terminalWrite.warning")}
          </Text>
        </View>
        <View class="flex-row gap-2.5 px-4 py-3.5">
          <View class="flex-1">
            <Button
              label={t("terminalWrite.approve")}
              icon="check"
              size="lg"
              variant="success"
              compactTouch
              disabled={errorMessage() !== ""}
              testID="terminal-write-approve"
              onPress={() => workspace.resolveTerminalWrite("allow")}
            />
          </View>
          <View class="flex-1">
            <Button
              label={t("approval.deny")}
              icon="close"
              size="lg"
              variant="danger"
              compactTouch
              testID="terminal-write-deny"
              onPress={() => workspace.resolveTerminalWrite("deny")}
            />
          </View>
        </View>
        <Text
          class="px-4 pb-3 text-(length:--text-micro) text-ink-3"
          testID="terminal-write-note"
        >
          {t("terminalWrite.note")}
        </Text>
      </View>
    </View>
  );
}
