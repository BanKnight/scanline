import { computed, Text, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { chromeInsets } from "../ui/platform";
import type { TerminalWorkspace } from "./workspace";

export interface TrustToastViewProps {
  workspace: TerminalWorkspace;
}

/**
 * Trust toast (bottom-right): confirms allowlist/export/restore actions.
 * An allowlist toast carries a "Manage rules" action that opens the trust
 * rules push view (the toast is the second entry point named in the spec).
 */
export function TrustToastView(props: TrustToastViewProps) {
  const workspace = props.workspace;
  const toast = computed(() => workspace.trustToast());
  const message = computed(() => {
    const current = toast();
    if (current === null) return "";
    if (current.kind === "allowlist") return t("trust.toastAllowlist");
    if (current.kind === "removed") return t("trust.toastRemoved");
    if (current.kind === "exported") return t("trust.toastExported");
    return t("trust.toastRestored");
  });
  const allowlist = computed(() => toast()?.kind === "allowlist");

  return (
    <View
      class="absolute right-3 items-end"
      style={{ zIndex: 30, bottom: chromeInsets().bottom + 12 }}
      testID="trust-toast"
    >
      <View
        role="status"
        accessibilityLiveRegion="polite"
        class="flex-row items-center gap-2 rounded-(--r-input) border border-sep-strong bg-elevated px-3 py-2"
        style={{ boxShadow: "0 12px 32px rgba(0, 0, 0, 0.35)" }}
      >
        <Text
          class="text-(length:--text-caption) text-ink-1"
          testID="trust-toast-text"
        >
          {message()}
        </Text>
        <If when={allowlist()}>
          <Button
            label={t("trust.toastManage")}
            size="sm"
            variant="ghost"
            testID="trust-toast-manage"
            onPress={() => {
              workspace.dismissTrustToast();
              workspace.openTrustRules();
            }}
          />
        </If>
        <IconButton
          icon="close"
          size="xs"
          label={t("trust.toastDismiss")}
          testID="trust-toast-close"
          onPress={() => workspace.dismissTrustToast()}
        />
      </View>
    </View>
  );
}
