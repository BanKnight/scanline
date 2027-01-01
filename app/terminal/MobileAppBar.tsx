import { Button as BaseButton } from "nsh/base";
import { computed, Text, View } from "nsh";
import { t } from "nsh/i18n";

import { Icon, type IconName } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import { sanitizeInlineText } from "./safeText";
import { SETTINGS_GROUP_TITLE } from "./SettingsView";
import {
  MAX_PANES,
  type SessionEntry,
  type SessionType,
  type TerminalWorkspace,
} from "./workspace";

const SESSION_ICON: Record<SessionType, IconName> = {
  terminal: "terminal",
  sftp: "folder",
  tunnel: "tunnel",
  rdp: "monitor",
};

function sessionEntryLabel(entry: SessionEntry): string {
  if (entry.type === "tunnel") {
    const title = sanitizeInlineText(entry.title).trim();
    return title.length > 0 ? title : t("tunnel.title");
  }
  if (entry.type === "sftp") {
    const title = sanitizeInlineText(entry.title).trim();
    return title.length > 0 ? title : t("session.typeSftp");
  }
  if (entry.type === "rdp") return t("session.typeRdp");
  const title = sanitizeInlineText(entry.title).trim();
  return title.length > 0 ? title : t("terminal.label");
}

/** Session switcher rows shared by the terminal, tunnel and placeholder drawers. */
function SessionMenuItems(props: {
  sessions: readonly SessionEntry[];
  onPick: (panelId: string) => void;
}) {
  return (
    <Each of={props.sessions} key={(entry) => entry.panelId}>
      {(entry) => (
        <MenuItem
          icon={SESSION_ICON[entry().type]}
          label={sessionEntryLabel(entry())}
          testID={`mobile-session-${entry().panelId}`}
          onSelect={() => props.onPick(entry().panelId)}
        >
          <If when={entry().active}>
            <Icon name="check" size={14} tone="primary" />
          </If>
        </MenuItem>
      )}
    </Each>
  );
}

/** New-session entries filtered by the session types enabled on some host. */
function NewSessionItems(props: {
  workspace: TerminalWorkspace;
  hasSftp: boolean;
  hasTunnel: boolean;
  hasRdp: boolean;
  onFocusChanged: () => void;
}) {
  return (
    <>
      <MenuItem
        icon="plus"
        label={t("appbar.newSession")}
        testID="mobile-new-session"
        onSelect={() => {
          props.workspace.newTab();
          props.onFocusChanged();
        }}
      />
      <If when={props.hasSftp}>
        <MenuItem
          icon="folder"
          label={t("session.typeSftp")}
          testID="mobile-new-sftp"
          onSelect={() => {
            props.workspace.newSession("sftp", props.workspace.focusedPanel());
            props.onFocusChanged();
          }}
        />
      </If>
      <If when={props.hasTunnel}>
        <MenuItem
          icon="tunnel"
          label={t("session.typeTunnel")}
          disabled
          testID="mobile-new-tunnel"
        />
        <View class="px-2 pb-1 pt-0.5">
          <Text class="text-(length:--text-micro) text-ink-3">
            {t("session.typeTunnelHint")}
          </Text>
        </View>
      </If>
      <If when={props.hasRdp}>
        <MenuItem
          icon="monitor"
          label={t("session.typeRdp")}
          testID="mobile-new-rdp"
          onSelect={() => {
            props.workspace.newSession("rdp", props.workspace.focusedPanel());
            props.onFocusChanged();
          }}
        />
      </If>
    </>
  );
}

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
    const focusedType = workspace.panelSessionType(workspace.focusedPanel());
    if (focusedType === "tunnel") {
      const tunnelTitle = sanitizeInlineText(
        workspace.activeTunnel()?.title() ?? "",
      ).trim();
      return tunnelTitle.length > 0 ? tunnelTitle : t("tunnel.title");
    }
    if (focusedType === "sftp") {
      const sftpTitle = sanitizeInlineText(
        workspace.activeSftp()?.title() ?? "",
      ).trim();
      return sftpTitle.length > 0 ? sftpTitle : t("session.typeSftp");
    }
    if (focusedType === "rdp") return t("session.typeRdp");
    const current = workspace.activeSession();
    const sessionTitle = sanitizeInlineText(current?.title() ?? "").trim();
    return sessionTitle.length > 0 ? sessionTitle : t("terminal.label");
  });
  const sessions = computed(() => workspace.sessionEntries());
  const atLimit = computed(() => workspace.paneCount() >= MAX_PANES);
  const terminalView = computed(
    () => workspace.view() === "terminal" && !workspace.keybarEditorOpen(),
  );
  const focusedType = computed<SessionType>(() =>
    workspace.panelSessionType(workspace.focusedPanel()),
  );
  const tunnelView = computed(
    () => workspace.view() === "terminal" && focusedType() === "tunnel",
  );
  const sftpView = computed(
    () =>
      workspace.view() === "terminal" &&
      focusedType() === "sftp" &&
      !workspace.keybarEditorOpen(),
  );
  const placeholderView = computed(
    () =>
      workspace.view() === "terminal" &&
      !workspace.keybarEditorOpen() &&
      focusedType() === "rdp",
  );
  const activeTunnel = computed(() => workspace.activeTunnel());
  const tunnelConnected = computed(
    () => activeTunnel()?.status() === "connected",
  );
  const activeSftp = computed(() => workspace.activeSftp());
  const sftpConnected = computed(
    () => activeSftp()?.status() === "connected",
  );
  // Session-type entries follow the host services flag (same as desktop menu).
  const services = computed(() => workspace.hostServices());
  const hasSftp = computed(() => services().includes("sftp"));
  const hasTunnel = computed(() => services().includes("tunnel"));
  const hasRdp = computed(() => services().includes("rdp"));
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

  const pickSession = (panelId: string) => {
    workspace.selectPanel(panelId);
    props.onFocusChanged();
  };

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
      <If when={terminalView() && focusedType() === "terminal"}>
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
            <SessionMenuItems sessions={sessions()} onPick={pickSession} />
            <MenuSeparator />
            <NewSessionItems
              workspace={workspace}
              hasSftp={hasSftp()}
              hasTunnel={hasTunnel()}
              hasRdp={hasRdp()}
              onFocusChanged={props.onFocusChanged}
            />
          </Menu>
        </View>
      </If>
      <If when={tunnelView()}>
        <View class="shrink-0 flex-row items-center gap-0.5">
          <IconButton
            icon="plus"
            label={t("tunnel.newRuleMobile")}
            size="md"
            touch
            disabled={!tunnelConnected()}
            testID="mobile-tunnel-new-rule"
            onPress={() => activeTunnel()?.openRuleForm()}
          />
          <Menu
            trigger={
              <MenuIconTrigger
                icon="ellipsis"
                label={t("tunnel.sessionMenu")}
                controlSize="md"
                touch
                testID="mobile-tunnel-menu"
              />
            }
            placement="bottom"
            align="end"
          >
            <SessionMenuItems sessions={sessions()} onPick={pickSession} />
            <MenuSeparator />
            <MenuItem
              icon="close"
              label={t("tunnel.disconnectAction")}
              disabled={!tunnelConnected()}
              testID="mobile-tunnel-disconnect"
              onSelect={() => {
                const current = activeTunnel();
                if (current !== null) void current.disconnect();
              }}
            />
            <MenuItem
              icon="close"
              label={t("tunnel.closeSession")}
              testID="mobile-tunnel-close"
              onSelect={() => {
                workspace.closePanel(workspace.focusedPanel());
                props.onFocusChanged();
              }}
            />
          </Menu>
        </View>
      </If>
      <If when={sftpView()}>
        <View class="shrink-0 flex-row items-center gap-0.5">
          <IconButton
            icon="upload"
            label={t("sftp.mobileUpload")}
            size="md"
            touch
            disabled={!sftpConnected()}
            testID="mobile-sftp-upload"
            onPress={() => {
              const current = activeSftp();
              if (current !== null) void current.pickAndUpload();
            }}
          />
          <Menu
            trigger={
              <MenuIconTrigger
                icon="ellipsis"
                label={t("sftp.sessionMenu")}
                controlSize="md"
                touch
                testID="mobile-sftp-menu"
              />
            }
            placement="bottom"
            align="end"
          >
            <SessionMenuItems sessions={sessions()} onPick={pickSession} />
            <MenuSeparator />
            <NewSessionItems
              workspace={workspace}
              hasSftp={hasSftp()}
              hasTunnel={hasTunnel()}
              hasRdp={hasRdp()}
              onFocusChanged={props.onFocusChanged}
            />
            <MenuSeparator />
            <MenuItem
              icon="close"
              label={t("sftp.disconnectAction")}
              disabled={!sftpConnected()}
              testID="mobile-sftp-disconnect"
              onSelect={() => {
                const current = activeSftp();
                if (current !== null) void current.disconnect();
              }}
            />
            <MenuItem
              icon="close"
              label={t("sftp.closeSession")}
              testID="mobile-sftp-close"
              onSelect={() => {
                workspace.closePanel(workspace.focusedPanel());
                props.onFocusChanged();
              }}
            />
          </Menu>
        </View>
      </If>
      <If when={placeholderView()}>
        <View class="shrink-0 flex-row items-center gap-0.5">
          <Menu
            trigger={
              <MenuIconTrigger
                icon="ellipsis"
                label={t("appbar.sessions")}
                controlSize="md"
                touch
                testID="mobile-placeholder-menu"
              />
            }
            placement="bottom"
            align="end"
          >
            <SessionMenuItems sessions={sessions()} onPick={pickSession} />
            <MenuSeparator />
            <NewSessionItems
              workspace={workspace}
              hasSftp={hasSftp()}
              hasTunnel={hasTunnel()}
              hasRdp={hasRdp()}
              onFocusChanged={props.onFocusChanged}
            />
            <MenuSeparator />
            <MenuItem
              icon="close"
              label={t("tabs.close")}
              testID="mobile-placeholder-close"
              onSelect={() => {
                workspace.closePanel(workspace.focusedPanel());
                props.onFocusChanged();
              }}
            />
          </Menu>
        </View>
      </If>
    </View>
  );
}
