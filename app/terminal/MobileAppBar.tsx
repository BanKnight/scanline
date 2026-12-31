import { Button as BaseButton } from "nsh/base";
import { computed, Text, View } from "nsh";
import { t } from "nsh/i18n";

import { Icon } from "../ui/Icon";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import { SETTINGS_GROUP_TITLE } from "./SettingsView";
import { MAX_PANES, type TerminalWorkspace } from "./workspace";

export interface MobileAppBarProps {
  workspace: TerminalWorkspace;
  /** Reveals the newly focused pane in the DockArea's compact presentation. */
  onFocusChanged: () => void;
}

/**
 * Android app bar (design spec §7.6): 56px, leading back for pushed settings
 * groups, left-aligned title (current session name on the terminal view,
 * otherwise the destination), and trailing actions. The desktop session tab
 * strip collapses into the current session title: switching sessions and
 * starting a new one live in the `⋯` sessions drawer; the pane split actions
 * live in the split menu.
 */
export function MobileAppBar(props: MobileAppBarProps) {
  const workspace = props.workspace;
  const hostsPush = computed(
    () =>
      workspace.view() === "hosts" &&
      (workspace.hostEdit() !== null ||
        workspace.keygenOpen() ||
        workspace.importKeyOpen() ||
        workspace.keyDetail() !== "" ||
        workspace.hostImportOpen() ||
        workspace.identityEdit() !== null ||
        workspace.agentKeysOpen()),
  );
  const title = computed(() => {
    if (workspace.keybarEditorOpen()) return t("keybar.editorTitle");
    const group = workspace.settingsGroup();
    if (group !== "") return t(SETTINGS_GROUP_TITLE[group]);
    const view = workspace.view();
    if (view === "hosts") {
      if (workspace.hostImportOpen()) return t("hosts.importTitle");
      if (workspace.agentKeysOpen()) return t("hosts.agentKeysTitle");
      const identityTarget = workspace.identityEdit();
      if (identityTarget !== null) {
        const identity =
          identityTarget.identityId === null
            ? undefined
            : workspace
                .vault.data()
                .identities.find(
                  (item) => item.id === identityTarget.identityId,
                );
        return identity === undefined
          ? t("hosts.newIdentityTitle")
          : t("hosts.identityTitle", { name: identity.name });
      }
      if (workspace.keygenOpen()) return t("hosts.keygenTitle");
      if (workspace.importKeyOpen()) return t("hosts.importKeyTitle");
      const keyDetail = workspace.keyDetail();
      if (keyDetail !== "") {
        const key = workspace
          .vault.data()
          .keys.find((item) => item.id === keyDetail);
        return t("hosts.keyDetailTitle", { name: key?.name ?? "" });
      }
      const edit = workspace.hostEdit();
      if (edit !== null) {
        const host =
          edit.hostId === null
            ? undefined
            : workspace
                .vault.data()
                .hosts.find((item) => item.id === edit.hostId);
        return host === undefined
          ? t("hosts.newHostTitle")
          : t("hosts.editTitle", { name: host.name });
      }
      return t("hosts.title");
    }
    if (view === "history") return t("history.title");
    if (view === "settings") return t("settings.title");
    const current = workspace.activeSession();
    const sessionTitle = current?.title() ?? "";
    return sessionTitle.length > 0 ? sessionTitle : t("terminal.label");
  });
  const sessions = computed(() => workspace.sessionEntries());
  const atLimit = computed(() => workspace.paneCount() >= MAX_PANES);
  const terminalView = computed(
    () => workspace.view() === "terminal" && !workspace.keybarEditorOpen(),
  );
  const back = computed(
    () =>
      workspace.keybarEditorOpen() ||
      workspace.settingsGroup() !== "" ||
      hostsPush(),
  );
  const backLabel = computed(() => {
    if (hostsPush()) {
      return workspace.keygenOpen() ||
        workspace.importKeyOpen() ||
        workspace.keyDetail() !== "" ||
        workspace.identityEdit() !== null ||
        workspace.agentKeysOpen()
        ? t("hosts.backKeys")
        : t("hosts.back");
    }
    return workspace.keybarEditorOpen() &&
      workspace.keybarEditorOrigin() === "terminal"
      ? t("terminal.label")
      : t("settings.title");
  });

  return (
    <View
      role="group"
      accessibilityLabel={t("appbar.label")}
      class="h-(--appbar-h) shrink-0 flex-row items-center gap-1 border-b border-sep bg-elevated px-2"
      testID="mobile-appbar"
    >
      <If when={back()}>
        <BaseButton
          accessibilityLabel={t("appbar.back")}
          onPress={() => {
            if (workspace.keybarEditorOpen()) workspace.closeKeybarEditor();
            else if (workspace.settingsGroup() !== "") {
              workspace.closeSettingsGroup();
            } else {
              workspace.closeHostsPush();
            }
          }}
          testID="mobile-appbar-back"
          class="min-h-[44px] shrink-0 flex-row items-center gap-0.5 rounded-(--r-seg) pl-1 pr-2 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none"
        >
          <Icon name="chevron-left" size={18} tone="primary" />
          <Text class="text-(length:--text-subhead) font-semibold text-primary">
            {backLabel()}
          </Text>
        </BaseButton>
      </If>
      <Text
        class="min-w-0 flex-1 truncate px-2 text-(length:--text-body) font-bold text-ink-title"
        testID="mobile-appbar-title"
      >
        {title()}
      </Text>
      <If when={terminalView()}>
        <View class="shrink-0 flex-row items-center gap-0.5">
          <Menu
            trigger={
              <MenuIconTrigger
                icon="split"
                label={t("tabs.paneMenu")}
                controlSize="md"
                touch
                testID="mobile-pane-menu"
              />
            }
            placement="bottom"
            align="end"
          >
            <MenuItem
              icon="split"
              label={t("tabs.splitRight")}
              disabled={atLimit()}
              testID="mobile-split-right"
              onSelect={() => {
                workspace.split(undefined, "right", false);
                props.onFocusChanged();
              }}
            />
            <MenuItem
              icon="split"
              label={t("tabs.splitDown")}
              disabled={atLimit()}
              testID="mobile-split-down"
              onSelect={() => {
                workspace.split(undefined, "down", false);
                props.onFocusChanged();
              }}
            />
            <MenuSeparator />
            <MenuItem
              icon="split"
              label={t("tabs.mirrorRight")}
              disabled={atLimit()}
              testID="mobile-mirror-right"
              onSelect={() => {
                workspace.split(undefined, "right", true);
                props.onFocusChanged();
              }}
            />
            <MenuItem
              icon="split"
              label={t("tabs.mirrorDown")}
              disabled={atLimit()}
              testID="mobile-mirror-down"
              onSelect={() => {
                workspace.split(undefined, "down", true);
                props.onFocusChanged();
              }}
            />
            <MenuSeparator />
            <MenuItem
              icon="close"
              label={t("tabs.closePane")}
              testID="mobile-close-pane"
              onSelect={() => {
                workspace.closePane(workspace.focusedPanel());
                props.onFocusChanged();
              }}
            />
          </Menu>
          <Menu
            trigger={
              <MenuIconTrigger
                icon="ellipsis"
                label={t("appbar.sessions")}
                controlSize="md"
                touch
                testID="mobile-sessions-menu"
              />
            }
            placement="bottom"
            align="end"
          >
            <Each of={sessions()} key={(entry) => entry.panelId}>
              {(entry) => (
                <MenuItem
                  icon="terminal"
                  label={
                    entry().title.length > 0
                      ? entry().title
                      : t("terminal.label")
                  }
                  testID={`mobile-session-${entry().panelId}`}
                  onSelect={() => {
                    workspace.selectPanel(entry().panelId);
                    props.onFocusChanged();
                  }}
                >
                  <If when={entry().active}>
                    <Icon name="check" size={14} tone="primary" />
                  </If>
                </MenuItem>
              )}
            </Each>
            <MenuSeparator />
            <MenuItem
              icon="plus"
              label={t("appbar.newSession")}
              testID="mobile-new-session"
              onSelect={() => {
                workspace.newTab();
                props.onFocusChanged();
              }}
            />
          </Menu>
        </View>
      </If>
    </View>
  );
}
