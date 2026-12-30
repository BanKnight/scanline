import { Text, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { isMobilePlatform } from "../ui/platform";
import type { TerminalWorkspace } from "./workspace";

export interface HostsViewProps {
  workspace: TerminalWorkspace;
}

/**
 * Host library view (design spec §3): the connection address book arrives
 * with the v1.0 host/key vault. Until then this destination is an honest
 * guidance state rather than dead controls, with a one-step return to the
 * terminal view.
 */
export function HostsView(props: HostsViewProps) {
  const mobile = isMobilePlatform();
  return (
    <View
      class="absolute inset-0 flex-col bg-base"
      style={{ zIndex: 1 }}
      testID="hosts-view"
    >
      <If when={!mobile}>
        <View class="shrink-0 flex-col gap-1 border-b border-sep px-4 pt-3.5 pb-3">
        <Text
          class="text-(length:--text-callout) font-bold text-ink-title"
          testID="hosts-title"
        >
          {t("hosts.title")}
        </Text>
        <Text class="text-(length:--text-caption) text-ink-3">
          {t("hosts.subtitle")}
        </Text>
        </View>
      </If>
      <View
        class="flex-1 items-center justify-center gap-2 px-6"
        testID="hosts-empty"
      >
        <View class="size-10 items-center justify-center rounded-(--r-card) border border-sep bg-elevated">
          <Icon name="server" size={20} tone="ink-3" />
        </View>
        <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
          {t("hosts.emptyTitle")}
        </Text>
        <Text
          class="max-w-[360px] text-center text-(length:--text-caption) text-ink-3"
        >
          {t("hosts.emptyBody")}
        </Text>
        <View class="pt-1">
          <Button
            label={t("hosts.openTerminal")}
            variant="primary"
            size="sm"
            compactTouch
            testID="hosts-open-terminal"
            onPress={() => props.workspace.setView("terminal")}
          />
        </View>
      </View>
    </View>
  );
}
