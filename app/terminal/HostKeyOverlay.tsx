import { computed, horizontalSizeClass, keymap, Text, token, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import type { HostKeyRequest } from "./hostKey";
import { sanitizeInlineText } from "./safeText";
import type { TerminalWorkspace } from "./workspace";

export interface HostKeyOverlayProps {
  workspace: TerminalWorkspace;
}

/**
 * Global host-key trust overlay (feature 26, design spec §6.2). A first
 * connection shows the server's SHA256 fingerprint with three choices
 * (accept once / accept and remember in the local vault / reject); a changed
 * key shows a red warning and only allows an explicit fingerprint update or
 * reject. Esc and Android back reject; every choice is audited.
 */
export function HostKeyOverlay(props: HostKeyOverlayProps) {
  const workspace = props.workspace;
  const request = computed<HostKeyRequest | null>(() =>
    workspace.hostKeyRequest(),
  );
  const compact = computed(() => horizontalSizeClass() === "compact");
  const changed = computed(() => request()?.status === "changed");
  const title = computed(() =>
    changed() ? t("hostKey.titleChanged") : t("hostKey.titleNew"),
  );
  const source = computed(() => {
    const current = request();
    if (current === null) return "";
    return t("hostKey.source", {
      host: sanitizeInlineText(current.hostName),
      address: sanitizeInlineText(current.address),
      port: String(current.port),
    });
  });
  const algorithm = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.algorithm);
  });
  const fingerprint = computed(() => {
    const current = request();
    return current === null ? "" : sanitizeInlineText(current.fingerprint);
  });
  const previous = computed(() => {
    const current = request();
    return current === null
      ? ""
      : sanitizeInlineText(current.previousFingerprint);
  });

  keymap.bind("escape", () => workspace.dismissHostKey(), {
    when: "always",
    overFocused: true,
  });

  return (
    <View
      class="absolute inset-0 items-center px-3 pt-[110px]"
      testID="host-key-overlay"
      style={{ zIndex: 21 }}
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
        testID="host-key-card"
      >
        <View
          class={`flex-row items-center gap-2 px-4 py-3 ${changed() ? "bg-danger/10" : "bg-warning/10"}`}
        >
          <Icon
            name={changed() ? "shield" : "warning"}
            size={16}
            tone={changed() ? "danger-text" : "warning-text"}
          />
          <Text
            class={`flex-1 text-(length:--text-subhead) font-semibold ${changed() ? "text-danger-text" : "text-warning-text"}`}
            testID="host-key-title"
          >
            {title()}
          </Text>
        </View>
        <View class="px-4 pt-2.5">
          <Text
            class="text-(length:--text-footnote) text-ink-2"
            testID="host-key-source"
          >
            {source()}
          </Text>
        </View>
        <View
          class={`mx-4 mt-2 rounded-(--r-seg) border px-3 py-2 ${changed() ? "border-danger/40 bg-danger/10" : "border-warning/40 bg-warning/10"}`}
        >
          <Text
            class="text-(length:--text-caption) text-ink-1"
            testID="host-key-message"
          >
            {changed()
              ? t("hostKey.changedWarning")
              : t("hostKey.newNote")}
          </Text>
        </View>
        <View class="mx-4 my-2 rounded-(--r-seg) border border-sep bg-term px-3 py-2.5">
          <Text
            class="text-(length:--text-micro) text-ink-3"
            testID="host-key-algorithm"
          >
            {t("hostKey.algorithm", { algorithm: algorithm() })}
          </Text>
          <Text
            class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
            testID="host-key-fingerprint"
          >
            {fingerprint()}
          </Text>
        </View>
        <If when={changed()}>
          <View
            class="mx-4 mb-2 rounded-(--r-seg) border border-danger/40 bg-danger/10 px-3 py-2.5"
            testID="host-key-previous-box"
          >
            <Text class="text-(length:--text-micro) text-danger-text">
              {t("hostKey.previousLabel")}
            </Text>
            <Text
              class="mt-1 font-mono text-(length:--text-footnote) text-term-ink"
              testID="host-key-previous"
            >
              {previous()}
            </Text>
          </View>
        </If>
        <View class="flex-row gap-2.5 px-4 py-3.5">
          <If when={!changed()}>
            <View class="flex-1">
              <Button
                label={t("hostKey.acceptOnce")}
                icon="check"
                size="lg"
                variant="success"
                compactTouch
                testID="host-key-accept"
                onPress={() => workspace.resolveHostKey("accept")}
              />
            </View>
            <View class="flex-1">
              <Button
                label={t("hostKey.remember")}
                size="lg"
                variant="secondary"
                compactTouch
                testID="host-key-remember"
                onPress={() => workspace.resolveHostKey("remember")}
              />
            </View>
          </If>
          <If when={changed()}>
            <View class="flex-1">
              <Button
                label={t("hostKey.update")}
                icon="check"
                size="lg"
                variant="danger"
                compactTouch
                testID="host-key-update"
                onPress={() => workspace.resolveHostKey("update")}
              />
            </View>
          </If>
          <View class="flex-1">
            <Button
              label={t("hostKey.reject")}
              icon="close"
              size="lg"
              variant="danger"
              compactTouch
              testID="host-key-reject"
              onPress={() => workspace.resolveHostKey("reject")}
            />
          </View>
        </View>
        <Text
          class="px-4 pb-3 text-(length:--text-micro) text-ink-3"
          testID="host-key-note"
        >
          {changed() ? t("hostKey.noteChanged") : t("hostKey.noteNew")}
        </Text>
      </View>
    </View>
  );
}
