import {
  cleanup,
  computed,
  effect,
  horizontalSizeClass,
  inputModality,
  keyboardFrame,
  keymap,
  locale,
  reduceMotion,
  Text,
  token,
  View,
  type Accessor,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
  type ResponderGestureState,
  type TouchPoint,
} from "nsh";
import { BackHandler } from "nsh/mobile";
import {
  Button as BaseButton,
  DockArea,
  Progress,
  Terminal,
  type DockAreaRef,
  type DockTab,
  type TerminalPalette,
} from "nsh/base";
import { t } from "nsh/i18n";

import { isLocalAiConfig } from "../ai/client";
import type { AppConfig, CrtTheme } from "../settings/config";
import { appConfig, configReady, startSettings } from "../settings/runtime";
import {
  SHORTCUT_DEFS,
  normalizeKeystroke,
  resolveShortcut,
  type ShortcutActionId,
} from "../settings/shortcuts";
import { Icon } from "../ui/Icon";
import { isMobilePlatform } from "../ui/platform";
import { IconButton } from "../ui/IconButton";
import { Menu, MenuIconTrigger, MenuItem, MenuSeparator } from "../ui/Menu";
import {
  StatusBar,
  type AgentStatus,
  type AiStatus,
  type CompletionStatus,
  type SearchStatus,
  type SftpStatusInfo,
  type TunnelStatusInfo,
} from "../ui/StatusBar";
import { Surface } from "../ui/Surface";
import { TitleBar } from "../ui/TitleBar";
import { agentLabel, type BlockProgress, type ProgramStatus } from "./agent";
import { ActivityRail, MobileTabBar } from "./ActivityRail";
import { AgentPane } from "./AgentPane";
import { AgentRadar } from "./AgentRadar";
import type { PaneDirection } from "./layout";
import { ApprovalOverlay } from "./ApprovalOverlay";
import { TerminalWriteOverlay } from "./TerminalWriteOverlay";
import { SessionCloseOverlay } from "./SessionCloseOverlay";
import { CloseConfirmOverlay } from "./CloseConfirmOverlay";
import { BlockDeleteOverlay } from "./BlockDeleteOverlay";
import { AiExplainOverlay } from "./AiExplainOverlay";
import { TransportRuleOverlay } from "./TransportRuleOverlay";
import { TrustRuleOverlay } from "./TrustRuleOverlay";
import { HostKeyOverlay } from "./HostKeyOverlay";
import { HostCredentialOverlay } from "./HostCredentialOverlay";
import { BlockDetail } from "./BlockDetail";
import { BlocksPanel } from "./BlocksPanel";
import { HistoryView } from "./HistoryView";
import { HostsView } from "./HostsView";
import { MobileAppBar } from "./MobileAppBar";
import { KeybarEditor } from "./KeybarEditor";
import { MobileKeyBar } from "./MobileKeyBar";
import { SettingsView } from "./SettingsView";
import { ThemeEditorOverlay } from "./ThemeEditor";
import type { ThemeEditorSeed } from "./themeStorage";
import {
  applyThemeInfo,
  cursorStyleOverrides,
  scanlineOverlayGradient,
  themeCursorSpec,
  type CrtCursorSpec,
} from "./crt";
import { Palette } from "./Palette";
import { PasteConfirm } from "./PasteConfirm";
import { SearchOverlay } from "./SearchOverlay";
import { clipTextEnd, sanitizeInlineText } from "./safeText";
import { TrustRules } from "./TrustRules";
import { TrustToastView } from "./TrustToast";
import { SftpConflictOverlay, SftpPanel } from "./SftpPanel";
import { SessionPlaceholder, TunnelPanel, TunnelRuleForm } from "./TunnelPanel";
import { SESSION_ICON } from "./sessionEntry";
import { MAX_PANES, TerminalWorkspace, type SessionType } from "./workspace";

const ANSI_TOKENS = [
  "ansi-0",
  "ansi-1",
  "ansi-2",
  "ansi-3",
  "ansi-4",
  "ansi-5",
  "ansi-6",
  "ansi-7",
  "ansi-8",
  "ansi-9",
  "ansi-10",
  "ansi-11",
  "ansi-12",
  "ansi-13",
  "ansi-14",
  "ansi-15",
] as const;

const PANE_KEYS: ReadonlyArray<readonly [string, PaneDirection]> = [
  ["alt+left", "left"],
  ["alt+right", "right"],
  ["alt+up", "up"],
  ["alt+down", "down"],
];

/** Android §7.6 gestures: left-edge back swipe and two-finger pinch zoom. */
const EDGE_BACK_ZONE = 24;
const EDGE_BACK_DISTANCE = 64;
const TERMINAL_FONT_MIN = 6;
const TERMINAL_FONT_MAX = 72;

function touchDistance(touches: readonly TouchPoint[]): number {
  if (touches.length < 2) return 0;
  const first = touches[0];
  const second = touches[1];
  return Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY);
}

export interface TerminalScreenProps {
  /** Injects settings (tests/previews); defaults to the live `scanline.toml`. */
  config?: Accessor<AppConfig>;
  /** Injects the workspace (tests drive trust/approval flows directly). */
  workspace?: TerminalWorkspace;
}

/** The terminal shell: caption bar, tab/pane workspace, status strip. */
export function TerminalScreen(props: TerminalScreenProps = {}) {
  const workspace = props.workspace ?? new TerminalWorkspace();
  // Mobile containers (Android/iOS) swap the 48px rail for the bottom Tab Bar
  // (design spec §7.6). Desktop and web keep the rail.
  const mobile = isMobilePlatform();
  const config = computed(() => (props.config ?? appConfig)());
  const fontSize = computed(() => {
    const base = config().fontSize ?? token("term-font-size");
    return Math.max(
      TERMINAL_FONT_MIN,
      Math.min(TERMINAL_FONT_MAX, base + workspace.terminalFontStep()),
    );
  });
  const lineHeight = computed(() => {
    const configured = config().lineHeight ?? token("term-line-height");
    // Never let a row be shorter than its glyphs if only font_size is set.
    return Math.max(configured, fontSize());
  });
  // NSH Terminal reads `scrollback` once when creating its emulator
  // (`props.scrollback.get_untracked()`), so an edit applies to the next
  // mount; live config edits keep the current session and its capacity.
  const scrollback = computed(() => config().scrollback ?? token("scrollback-default"));
  const fontFamily = computed(() => config().fontFamily ?? token("font-mono"));
  const theme = computed<CrtTheme>(() => config().theme);
  // Themes are host registry contributions: core registers the built-in CRT
  // palettes through the public API and extensions may add more. Reading the
  // revision signal keeps palette/label updates live while plugins change.
  const themeInfo = computed(() => {
    workspace.pluginRevision();
    return workspace.themeInfo(theme()) ?? workspace.themeInfo("phosphor");
  });
  const palette = computed<TerminalPalette>(() => ({
    foreground: token("term-ink"),
    background: token("term"),
    ansi: ANSI_TOKENS.map((name) => token(name)),
  }));
  // Cursor style follows the theme family: identity-slot color (phosphor
  // ansi-2, amber ansi-3, ice ansi-6 by default) and native blink.
  const cursorSpec = computed(() => themeCursorSpec(themeInfo()));
  const cursorStyle = computed(() => cursorStyleOverrides(config().cursorStyle));

  effect(() => {
    if (props.config !== undefined) return;
    return startSettings();
  });

  // Follow live settings for ghost completion (provider/model/feature flag).
  effect(() => {
    workspace.configure(config(), locale());
  });

  // Apply the selected registered theme as global token overrides; an
  // unknown/unloaded theme falls back to the base `theme.json` palette.
  // Deferred out of the effect run because setTheme writes the theme signal.
  effect(() => {
    const info = themeInfo();
    const timer = setTimeout(() => applyThemeInfo(info), 0);
    return () => clearTimeout(timer);
  });

  // Activate installed signed NSH extension packages once host registries
  // exist and the first settings read has been applied, so `[profile.user]`
  // can skip disabled packages before their code runs.
  effect(() => {
    let cancelled = false;
    void configReady().then(() => {
      if (cancelled) return;
      workspace.configure(config(), locale());
      void workspace.startNshExtensions();
    });
    return () => {
      cancelled = true;
    };
  });

  // Android system back: close the topmost overlay/push view, else exit.
  effect(() => {
    if (!mobile) return;
    return BackHandler.on("press", () => workspace.handleBack());
  });

  // §7.6: hide the touch key bar while a hardware keyboard is the active
  // input (a positive software-keyboard height keeps the bar visible so its
  // modifier/arrow keys still complement the on-screen keyboard).
  const keybarAutoHidden = computed(
    () =>
      mobile &&
      inputModality() === "keyboard" &&
      keyboardFrame().height === 0,
  );

  // §7.6 gestures on the mobile shell: a horizontal swipe starting in the
  // left edge (24px) goes back; a two-finger pinch changes the terminal
  // font step. Normal taps and scrolls are never claimed.
  let edgeStartX = 0;
  let edgeStartY = 0;
  let edgeActive = false;
  let pinchStart = 0;
  let pinchLast = 0;
  const resetGesture = () => {
    edgeActive = false;
    pinchStart = 0;
    pinchLast = 0;
  };
  const shouldStart = (event: GestureResponderEvent): boolean =>
    mobile && event.touches.length >= 2;
  const shouldMove = (
    event: GestureResponderEvent,
    gesture: ResponderGestureState,
  ): boolean => {
    if (!mobile) return false;
    if (event.touches.length >= 2) return touchDistance(event.touches) > 0;
    if (
      gesture.x0 <= EDGE_BACK_ZONE &&
      gesture.dx >= 12 &&
      Math.abs(gesture.dx) > Math.abs(gesture.dy)
    ) {
      edgeStartX = gesture.x0;
      edgeStartY = gesture.y0;
      edgeActive = true;
      return true;
    }
    return false;
  };
  const grant = (event: GestureResponderEvent): boolean => {
    if (event.touches.length >= 2) {
      pinchStart = touchDistance(event.touches);
      pinchLast = pinchStart;
      edgeActive = false;
    }
    return true;
  };
  const move = (event: GestureResponderEvent) => {
    if (event.touches.length >= 2) {
      const distance = touchDistance(event.touches);
      if (distance > 0) {
        if (pinchStart <= 0) pinchStart = distance;
        pinchLast = distance;
      }
    }
  };
  const release = (event: GestureResponderEvent) => {
    if (pinchStart > 0 && pinchLast > 0) {
      workspace.pinchTerminal(pinchLast / pinchStart);
    } else if (edgeActive) {
      const dx = event.pageX - edgeStartX;
      const dy = event.pageY - edgeStartY;
      if (
        dx >= EDGE_BACK_DISTANCE &&
        Math.abs(dy) <= Math.max(48, dx * 0.75)
      ) {
        workspace.handleBack();
      }
    }
    resetGesture();
  };

  let dock: DockAreaRef | null = null;
  let mounted = true;
  cleanup(() => {
    mounted = false;
    if (props.workspace === undefined) workspace.dispose();
  });

  // Keeps the compact presentation on the focused pane's group. Called after
  // a layout change commits: a ref call before that would edit the previous
  // controlled layout.
  const revealFocusedSoon = () => {
    setTimeout(() => {
      if (!mounted || dock === null) return;
      const panelId = workspace.focusedPanel();
      if (panelId.length > 0) dock.selectPanel(panelId);
    }, 0);
  };

  // App-level shortcuts. `overFocused` takes them before the focused
  // Terminal's own key handling. The rebindable actions read `[keys]` from
  // the live config, so a settings-page edit takes effect without a restart;
  // bindings made in an effect are removed when its dependencies change.
  const runShortcutAction = (id: ShortcutActionId): void => {
    if (workspace.view() !== "terminal") return;
    switch (id) {
      case "new-tab":
        workspace.newTab();
        revealFocusedSoon();
        break;
      case "split-right":
        workspace.split(undefined, "right", false);
        revealFocusedSoon();
        break;
      case "split-down":
        workspace.split(undefined, "down", false);
        revealFocusedSoon();
        break;
      case "close-pane":
        workspace.closeFocusedPane();
        revealFocusedSoon();
        break;
      case "search":
        workspace.openSearch();
        break;
      case "palette":
        workspace.togglePalette();
        break;
      case "agent-pane":
        workspace.toggleAgentPane();
        break;
    }
  };
  effect(() => {
    const shortcuts = config().shortcuts;
    const off: Array<() => void> = [];
    for (const def of SHORTCUT_DEFS) {
      const key = resolveShortcut(shortcuts, def.id);
      if (normalizeKeystroke(key) === null) continue;
      off.push(
        keymap.bind(key, () => runShortcutAction(def.id), {
          when: "always",
          overFocused: true,
        }),
      );
    }
    return () => {
      for (const remove of off) remove();
    };
  });
  keymap.bind(
    "ctrl+tab",
    () => {
      if (workspace.view() !== "terminal") return;
      workspace.cycleTab(1);
    },
    { when: "always", overFocused: true },
  );
  keymap.bind(
    "ctrl+shift+tab",
    () => {
      if (workspace.view() !== "terminal") return;
      workspace.cycleTab(-1);
    },
    { when: "always", overFocused: true },
  );

  // Ctrl+V/Cmd+V goes through paste protection (confirm before multi-line
  // paste). While an overlay input owns paste, the binding is not installed.
  effect(() => {
    if (
      workspace.view() !== "terminal" ||
      workspace.searchPanel() !== "" ||
      workspace.paletteOpen() ||
      workspace.hasGlobalApproval() ||
      workspace.closeConfirmRequest() !== null ||
      workspace.trustRulesOpen() ||
      workspace.blockDetail() !== null ||
      workspace.keybarEditorOpen() ||
      covered()
    ) {
      return;
    }
    return keymap.bind(
      "mod+v",
      () => {
        void workspace.requestPaste();
      },
      { when: "always", overFocused: true },
    );
  });

  // Pane and tab navigation only bind while they have a target, so a lone
  // pane never swallows Alt+arrow or Alt+digit from the terminal.
  effect(() => {
    if (workspace.view() !== "terminal") return;
    const layout = workspace.layout();
    if (layout === null) return;
    const off: Array<() => void> = [];
    if (workspace.paneCount() > 1) {
      for (const [key, direction] of PANE_KEYS) {
        off.push(
          keymap.bind(
            key,
            () => {
              workspace.focusPane(direction);
              revealFocusedSoon();
            },
            { when: "always", overFocused: true },
          ),
        );
      }
    }
    const tabCount = workspace.focusedTabCount();
    if (tabCount > 1) {
      for (let index = 0; index < Math.min(9, tabCount); index += 1) {
        off.push(
          keymap.bind(
            `alt+${index + 1}`,
            () => workspace.selectTabIndex(index),
            { when: "always", overFocused: true },
          ),
        );
      }
    }
    return () => {
      for (const remove of off) remove();
    };
  });

  // Esc from a rail view returns to the terminal, unless a push view,
  // approval or confirmation overlay owns the Escape key.
  effect(() => {
    if (workspace.view() === "terminal") return;
    if (
      workspace.blockDetail() !== null ||
      workspace.trustRulesOpen() ||
      workspace.hasGlobalApproval() ||
      workspace.closeConfirmRequest() !== null ||
      workspace.pasteConfirmPanel() !== "" ||
      workspace.hostEdit() !== null ||
      workspace.keygenOpen() ||
      workspace.importKeyOpen() ||
      workspace.keyDetail() !== "" ||
      workspace.hostImportOpen() ||
      workspace.identityEdit() !== null ||
      workspace.agentKeysOpen() ||
      workspace.themeEditorSeed() !== null
    ) {
      return;
    }
    return keymap.bind(
      "escape",
      () => {
        if (workspace.keybarEditorOpen()) {
          workspace.closeKeybarEditor();
          return;
        }
        workspace.setView("terminal");
      },
      { when: "always", overFocused: true },
    );
  });

  const session = computed(() => workspace.activeSession());
  const agentPaneSessionId = computed(() => {
    const current = session();
    return current !== null && current.agentPaneOpen() ? current.id : "";
  });
  const covered = computed(
    () => horizontalSizeClass() === "compact" && agentPaneSessionId().length > 0,
  );
  // Mobile push views and the agent cover take over the app bar's 56px
  // header (their own header starts at the top edge, spec §7.6).
  const mobileCover = computed(
    () =>
      workspace.trustRulesOpen() ||
      workspace.blockDetail() !== null ||
      agentPaneSessionId().length > 0,
  );
  const agentStatus = computed<AgentStatus | null>(() => {
    const counts = workspace.agentStatusCounts();
    if (counts.total === 0) return null;
    const current = session();
    const activeAgent =
      current !== null && current.agentPaneOpen()
        ? agentLabel(current.agent().agentId)
        : "";
    return {
      total: counts.total,
      waiting: counts.waiting,
      waitingAgents: counts.waitingAgents,
      waitingPrograms: counts.waitingPrograms,
      activeAgent,
    };
  });
  const searchStatus = computed<SearchStatus | null>(() => {
    if (workspace.searchPanel() === "" || workspace.searchQuery().length === 0) {
      return null;
    }
    const total = workspace.searchTotal();
    return {
      current:
        total > 0
          ? Math.min(Math.max(workspace.searchIndex(), 0), total - 1) + 1
          : 0,
      total,
      invalid: workspace.searchInvalid(),
      truncated: workspace.searchTruncated(),
    };
  });
  const viewLabel = computed(() => {
    if (workspace.trustRulesOpen()) return t("rules.title");
    if (workspace.blockDetail() !== null) return t("blockDetail.statusView");
    if (workspace.view() === "history") return t("history.statusView");
    if (workspace.view() === "hosts") return t("hosts.statusView");
    if (workspace.view() === "settings") return t("settings.statusView");
    return "";
  });
  const activeTunnel = computed(() => workspace.activeTunnel());
  const activeSftp = computed(() => workspace.activeSftp());
  const focusedSessionType = computed<SessionType>(() =>
    workspace.panelSessionType(workspace.focusedPanel()),
  );
  const sftpStatus = computed<SftpStatusInfo | null>(() => {
    if (viewLabel().length > 0) return null;
    const current = activeSftp();
    if (current === null) return null;
    const user =
      current.host.username.trim().length > 0
        ? current.host.username.trim()
        : current.host.name;
    const hostLabel = `${sanitizeInlineText(user)}@${sanitizeInlineText(current.host.name)}`;
    const latency = current.latencyMs();
    const queue = current.transfers().length;
    return {
      userHost: hostLabel,
      dual: !isMobilePlatform() && config().dualPane,
      latencyMs: latency > 0 ? latency : null,
      queueCount: queue,
      connected: current.status() === "connected",
    };
  });
  const tunnelStatus = computed<TunnelStatusInfo | null>(() => {
    if (viewLabel().length > 0) return null;
    const current = activeTunnel();
    if (current === null) return null;
    const rows = current.rules();
    const active = rows.filter((row) => row.state === "active").length;
    const paused = rows.filter((row) => row.state === "paused").length;
    const failed = rows.filter((row) => row.state === "error").length;
    const summary =
      rows.length === 0
        ? t("tunnel.noRules")
        : failed > 0
          ? t("tunnel.rulesSummaryFailed", {
              count: rows.length,
              failed,
            })
          : active === rows.length
            ? t("tunnel.rulesSummaryAll", { count: rows.length })
            : paused > 0
              ? t("tunnel.rulesSummaryPaused", {
                  count: rows.length,
                  paused,
                })
              : t("tunnel.rulesSummaryNone", { count: rows.length });
    const socks = rows.find(
      (row) => row.rule.kind === "dynamic" && row.state === "active",
    );
    const socksPort =
      socks === undefined
        ? null
        : socks.actualPort > 0
          ? socks.actualPort
          : socks.rule.bindPort;
    return {
      title: current.title(),
      status: current.status(),
      summary,
      socksPort,
    };
  });
  const aiStatus = computed<AiStatus | null>(() => {
    const ai = config().ai;
    if (ai.provider === null) return null;
    return { provider: ai.provider, local: isLocalAiConfig(ai) };
  });
  // Title-bar subtitle: the focused tab's title (terminal, tunnel or the
  // honest SFTP/RDP placeholder label).
  const subtitle = computed(() => {
    const type = focusedSessionType();
    if (type === "tunnel") {
      return activeTunnel()?.title() ?? t("session.typeTunnel");
    }
    if (type === "sftp") {
      return activeSftp()?.title() ?? t("session.typeSftp");
    }
    if (type === "rdp") return t("session.typeRdp");
    return session()?.title() ?? "";
  });
  // The open tunnel-rule form is owned by the focused tunnel session and
  // mounted at the root so its scrim covers the whole window chrome.
  const formTunnel = computed(() => {
    if (workspace.view() !== "terminal") return null;
    const current = workspace.activeTunnel();
    return current !== null && current.formOpen() ? current : null;
  });
  const pluginStatusLeft = computed(() => workspace.pluginStatusLeft());
  const pluginStatusRight = computed(() => workspace.pluginStatusRight());
  // Applying a custom theme writes scanline.toml; surface a failed write on
  // the appearance page instead of silently keeping the old selection.
  const applyThemeChoice = (id: string) => {
    void workspace.saveConfig({ appearance: { theme: id } }).then(
      (result) => {
        workspace.themeApplyFailed.set(!result.ok);
      },
      () => workspace.themeApplyFailed.set(true),
    );
  };
  const completionStatus = computed<CompletionStatus | null>(() => {
    if (
      workspace.ghostPanel() !== workspace.focusedPanel() ||
      workspace.paletteOpen() ||
      workspace.searchPanel() !== "" ||
      workspace.blocksPanel() !== "" ||
      workspace.hasGlobalApproval() ||
      workspace.closeConfirmRequest() !== null ||
      workspace.trustRulesOpen() ||
      workspace.blockDetail() !== null ||
      workspace.agentRadarOpen() ||
      workspace.keybarEditorOpen() ||
      workspace.themeEditorSeed() !== null ||
      covered()
    ) {
      return null;
    }
    const source = workspace.ghostSource();
    if (source === "") return null;
    if (source === "history") return { source: "history" };
    const ai = config().ai;
    return {
      source: "model",
      provider: ai.provider,
      local: isLocalAiConfig(ai),
    };
  });

  return (
    <View
      class="relative flex-1 flex-col bg-base text-ink-1"
      testID="terminal-shell"
      onStartShouldSetResponder={shouldStart}
      onMoveShouldSetResponder={shouldMove}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={resetGesture}
      onResponderTerminationRequest={() => false}
    >
      <If when={mobile && !mobileCover()}>
        <MobileAppBar workspace={workspace} onFocusChanged={revealFocusedSoon} />
      </If>
      <If when={!mobile}>
        <TitleBar title="Scanline" subtitle={subtitle()} />
      </If>
      <View class="relative flex-1 min-h-0 flex-row">
        <If when={!mobile}>
          <ActivityRail workspace={workspace} />
        </If>
        <View class="relative flex-1 min-w-0 min-h-0">
          <View
            class="absolute inset-0 flex-col"
            style={{
              visibility: workspace.view() === "terminal" ? "visible" : "hidden",
            }}
          >
            <View class="relative flex-1 min-w-0 min-h-0 flex-row">
              <DockArea
                class="flex-1 min-w-0 min-h-0"
                ref={(ref) => {
                  dock = ref;
                }}
                layout={workspace.layout()}
                renderPanel={(panel) => {
                  const type = workspace.panelSessionType(panel.id);
                  if (type === "tunnel") {
                    return <TunnelPanel panelId={panel.id} workspace={workspace} />;
                  }
                  if (type === "sftp") {
                    return (
                      <SftpPanel
                        panelId={panel.id}
                        workspace={workspace}
                        config={config}
                      />
                    );
                  }
                  if (type === "rdp") {
                    return (
                      <SessionPlaceholder
                        panelId={panel.id}
                        type="rdp"
                        workspace={workspace}
                      />
                    );
                  }
                  return (
                    <TerminalPane
                      panelId={panel.id}
                      workspace={workspace}
                      config={config}
                      fontSize={fontSize}
                      lineHeight={lineHeight}
                      scrollback={scrollback}
                      fontFamily={fontFamily}
                      palette={palette}
                      cursorSpec={cursorSpec}
                      cursorStyle={cursorStyle}
                    />
                  );
                }}
                renderTab={(tab) => <SessionTab tab={tab} workspace={workspace} />}
                renderToolbar={
                  mobile
                    ? undefined
                    : (tab) => (
                        <PaneToolbar
                          tab={tab}
                          workspace={workspace}
                          config={config}
                          onFocusChanged={revealFocusedSoon}
                        />
                      )
                }
                onLayoutChange={(event) =>
                  workspace.handleLayoutChange(event.layout)
                }
                onPanelActiveChange={(event) =>
                  workspace.handlePanelActive(event.panel, event.active)
                }
                onPanelRemove={(event) => workspace.handlePanelRemove(event.panel)}
                handleAccessibilityLabel={t("tabs.splitter")}
                groupClass="bg-base"
                tabBarClass={
                  mobile
                    ? "hidden"
                    : "h-(--tabstrip-h) shrink-0 flex-row items-center gap-1 border-b border-sep bg-base px-2"
                }
                tabBarStyle={mobile ? { display: "none" } : undefined}
                tabClass="h-[27px] shrink-0 flex-row items-center gap-[6px] rounded-(--r-seg) border border-transparent px-[11px] text-(length:--text-caption) text-ink-2 hover:bg-tint selected:border-sep selected:bg-card selected:text-ink-1 transition-[background-color,color,border-color] duration-[120ms] motion-reduce:transition-none"
                contentClass="bg-term"
                handleClass="bg-sep"
                handleThumbClass="h-[38px] w-[3px] rounded-[2px] bg-chevron opacity-0 group-hover:opacity-100 group-active:opacity-100 transition-opacity duration-[120ms] motion-reduce:transition-none"
                dropIndicatorClass="border border-brand bg-brand-tint"
              />
              <If when={agentPaneSessionId()}>
                {(id) => <AgentPane workspace={workspace} sessionId={id()} />}
              </If>
              <If
                when={
                  mobile &&
                  agentPaneSessionId() === "" &&
                  !workspace.keybarEditorOpen() &&
                  focusedSessionType() === "terminal"
                }
              >
                <MobileFabs
                  workspace={workspace}
                  onFocusChanged={revealFocusedSoon}
                />
              </If>
            </View>
            <If
              when={
                mobile &&
                agentPaneSessionId() === "" &&
                focusedSessionType() === "terminal" &&
                config().keybar.visible &&
                !workspace.keybarEditorOpen() &&
                !keybarAutoHidden()
              }
            >
              <MobileKeyBar workspace={workspace} config={config} />
            </If>
          </View>
          <If when={workspace.view() === "history"}>
            <HistoryView workspace={workspace} />
          </If>
          <If when={workspace.view() === "hosts"}>
            <HostsView workspace={workspace} />
          </If>
          <If when={workspace.view() === "settings"}>
            <SettingsView
              workspace={workspace}
              config={config}
              onOpenThemeEditor={(seed: ThemeEditorSeed) =>
                workspace.openThemeEditor(seed)
              }
            />
          </If>
          <If when={workspace.keybarEditorOpen()}>
            <KeybarEditor workspace={workspace} config={config} />
          </If>
        </View>
      </View>
      <StatusBar
        status={session()?.status() ?? "starting"}
        pid={session()?.pid() ?? 0}
        cols={session()?.cols() ?? 80}
        rows={session()?.rows() ?? 24}
        exitCode={session()?.exitCode() ?? null}
        error={session()?.error() ?? ""}
        theme={theme()}
        themeLabel={themeInfo()?.label ?? ""}
        search={searchStatus()}
        ai={aiStatus()}
        completion={completionStatus()}
        approvalPending={workspace.hasGlobalApproval()}
        viewLabel={viewLabel()}
        panelType={focusedSessionType()}
        tunnel={tunnelStatus()}
        sftp={sftpStatus()}
        agent={agentStatus()}
        onAgentPress={() => workspace.toggleAgentRadar()}
        pluginLeft={pluginStatusLeft()}
        pluginRight={pluginStatusRight()}
        onPluginItemPress={(item) => {
          void workspace.runPluginStatusItem(item);
        }}
      />
      <If when={mobile}>
        <MobileTabBar workspace={workspace} />
      </If>
      <If when={workspace.paletteOpen()}>
        <Palette
          workspace={workspace}
          config={config}
          onFocusChanged={revealFocusedSoon}
        />
      </If>
      <If when={workspace.agentRadarOpen()}>
        <AgentRadar workspace={workspace} onFocusChanged={revealFocusedSoon} />
      </If>
      <If when={workspace.hasGlobalApproval() && workspace.approvalRequest() !== null}>
        <ApprovalOverlay workspace={workspace} />
      </If>
      <If when={workspace.ruleApprovalRequest() !== null}>
        <TrustRuleOverlay workspace={workspace} />
      </If>
      <If when={workspace.terminalWriteRequest() !== null}>
        <TerminalWriteOverlay workspace={workspace} />
      </If>
      <If when={workspace.sessionCloseRequest() !== null}>
        <SessionCloseOverlay workspace={workspace} />
      </If>
      <If when={workspace.closeConfirmRequest() !== null}>
        <CloseConfirmOverlay workspace={workspace} />
      </If>
      <If when={workspace.blockDeleteRequest() !== null}>
        <BlockDeleteOverlay workspace={workspace} />
      </If>
      <If when={workspace.aiExplainRequest() !== null}>
        <AiExplainOverlay workspace={workspace} />
      </If>
      <If when={workspace.transportRuleRequest() !== null}>
        <TransportRuleOverlay workspace={workspace} />
      </If>
      <If when={workspace.hostKeyRequest() !== null}>
        <HostKeyOverlay workspace={workspace} />
      </If>
      <If when={workspace.hostCredentialRequest() !== null}>
        <HostCredentialOverlay workspace={workspace} />
      </If>
      <If when={workspace.trustRulesOpen()}>
        <TrustRules workspace={workspace} />
      </If>
      <If when={workspace.blockDetail() !== null}>
        <BlockDetail workspace={workspace} config={config} />
      </If>
      <If when={workspace.trustToast() !== null}>
        <TrustToastView workspace={workspace} />
      </If>
      <If when={formTunnel()}>
        {(current) => (
          <TunnelRuleForm
            tunnel={current()}
            onClose={() => current().closeRuleForm()}
          />
        )}
      </If>
      <If when={workspace.themeEditorSeed()}>
        {(seed) => (
          <ThemeEditorOverlay
            workspace={workspace}
            seed={seed()}
            onClose={() => workspace.closeThemeEditor()}
            onSaved={applyThemeChoice}
            onDeleted={(id) => {
              if (config().theme === id) {
                applyThemeChoice("phosphor");
              } else {
                workspace.themeApplyFailed.set(false);
              }
            }}
          />
        )}
      </If>
      <SftpConflictOverlay workspace={workspace} />
    </View>
  );
}

interface TerminalPaneProps {
  panelId: string;
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
  fontSize: Accessor<number>;
  lineHeight: Accessor<number>;
  scrollback: Accessor<number>;
  fontFamily: Accessor<string>;
  palette: Accessor<TerminalPalette>;
  cursorSpec: Accessor<CrtCursorSpec>;
  cursorStyle: Accessor<StyleProp<ViewStyle>>;
}

/** One pane: a full terminal bound to the session behind `panelId`. */
function TerminalPane(props: TerminalPaneProps) {
  const session = props.workspace.sessionFor(props.panelId);
  const focused = computed(() => props.workspace.focusedPanel() === props.panelId);
  const covered = computed(
    () =>
      horizontalSizeClass() === "compact" &&
      props.workspace.sessionFor(props.panelId)?.agentPaneOpen() === true,
  );
  const cursorClass = computed(
    () => `${props.cursorSpec().className} ${focused() ? "" : "opacity-35"}`,
  );
  const scanlines = computed(() => props.config().scanlines);
  const scanlineImage = computed(() =>
    scanlineOverlayGradient(token("shadow-color")),
  );
  const ghostVisible = computed(
    () =>
      focused() &&
      props.workspace.ghostPanel() === props.panelId &&
      props.workspace.ghostSuffix().length > 0 &&
      !props.workspace.paletteOpen() &&
      props.workspace.searchPanel() === "" &&
      props.workspace.blocksPanel() === "" &&
      props.workspace.pasteConfirmPanel() === "" &&
      !props.workspace.hasGlobalApproval() &&
      props.workspace.closeConfirmRequest() === null &&
      !props.workspace.trustRulesOpen() &&
      props.workspace.blockDetail() === null &&
      !props.workspace.agentRadarOpen() &&
      props.workspace.view() === "terminal" &&
      !covered(),
  );
  const ghostPrefix = computed(() =>
    clipTextEnd(props.workspace.ghostPrefix(), 200),
  );
  const ghostSuffix = computed(() =>
    clipTextEnd(props.workspace.ghostSuffix(), 24),
  );
  const ghostIsModel = computed(() => props.workspace.ghostSource() === "model");
  cleanup(() => {
    session?.detach(props.panelId);
  });

  // Tab accepts and Esc ignores only while a suggestion is visible, so the
  // terminal keeps its normal Tab/Esc keys otherwise.
  effect(() => {
    if (!ghostVisible()) return;
    const offTab = keymap.bind(
      "tab",
      () => props.workspace.acceptGhost(),
      { when: "always", overFocused: true },
    );
    const offEsc = keymap.bind(
      "escape",
      () => props.workspace.dismissGhost(),
      { when: "always", overFocused: true },
    );
    return () => {
      offTab();
      offEsc();
    };
  });

  return (
    <View
      class="relative min-w-0 min-h-0"
      onFocusIn={() => {
        if (!focused()) props.workspace.focusPanel(props.panelId);
      }}
    >
      <Surface
        variant="terminal"
        testID={`${props.panelId}-surface`}
        class="absolute inset-0 min-w-0 min-h-0 px-3 py-2"
      >
        <View
          class="flex-1 flex-col min-h-0"
          selectable
          onSelectionChange={(event) => session?.copySelection(event)}
        >
          <Terminal
            class="flex-1"
            testID={props.panelId}
            accessibilityLabel={t("terminal.label")}
            fontFamily={props.fontFamily()}
            scrollback={props.scrollback()}
            fontSize={props.fontSize()}
            lineHeight={props.lineHeight()}
            cursorBlink={props.cursorSpec().blink}
            readOnly={
              props.workspace.view() !== "terminal" ||
              props.workspace.pasteConfirmPanel() === props.panelId ||
              props.workspace.paletteOpen() ||
              props.workspace.hasGlobalApproval() ||
              props.workspace.closeConfirmRequest() !== null ||
              props.workspace.trustRulesOpen() ||
              props.workspace.blockDetail() !== null ||
              covered()
            }
            cursorClass={cursorClass()}
            cursorStyle={props.cursorStyle()}
            palette={props.palette()}
            ref={(ref) => {
              session?.attach(props.panelId, ref);
            }}
            onLayout={(event) => {
              // `focus()` is only honored once the input has a real frame;
              // a hidden tab (or a compact presentation's other group) lays
              // out at zero.
              if (!focused()) return;
              if (props.workspace.view() !== "terminal") return;
              if (props.workspace.searchPanel() === props.panelId) return;
              if (props.workspace.paletteOpen()) return;
              if (props.workspace.hasGlobalApproval()) return;
              if (props.workspace.closeConfirmRequest() !== null) return;
              if (props.workspace.trustRulesOpen()) return;
              if (props.workspace.blockDetail() !== null) return;
              if (covered()) return;
              if (event.bounds.size.width <= 0 || event.bounds.size.height <= 0) {
                return;
              }
              session?.focus(props.panelId);
            }}
            onData={(event) => {
              const update = session?.userInput(event.data);
              if (update !== undefined) {
                props.workspace.noteInput(props.panelId, update);
              }
            }}
            onResize={(event) =>
              session?.resize(props.panelId, event.cols, event.rows)
            }
            onTitleChange={(event) => session?.updateTitle(event.title)}
            onContextMenu={() => {
              props.workspace.focusPanel(props.panelId);
              if (props.config().rightClickPaste) {
                void props.workspace.requestPaste(props.panelId);
              }
            }}
          />
        </View>
      </Surface>
      <If when={scanlines()}>
        <View
          class="absolute inset-0"
          style={{
            pointerEvents: "none",
            backgroundImage: scanlineImage(),
          }}
          testID={`scanlines-${props.panelId}`}
        />
      </If>
      <If when={focused()}>
        <View
          class="absolute inset-0"
          style={{
            borderWidth: 1.5,
            borderColor: token("brand"),
            opacity: 0.55,
            pointerEvents: "none",
          }}
        />
      </If>
      <If when={ghostVisible()}>
        <View
          role="status"
          accessibilityLabel={`${t("ghost.label")}: ${props.workspace.ghostPrefix()}${props.workspace.ghostSuffix()}`}
          class="absolute bottom-0 left-0 right-0 flex-row items-center gap-2 border-t border-term-sep bg-term-card px-3 py-1.5"
          style={{ pointerEvents: "none" }}
          testID={`ghost-${props.panelId}`}
        >
          <If when={ghostIsModel()}>
            <Icon name="sparkles" size={12} tone="term-ink-2" />
          </If>
          <View class="flex-1 flex-row items-center" style={{ minWidth: 0 }}>
            <Text
              class="truncate font-mono text-(length:--text-caption) text-term-ink"
              testID={`ghost-prefix-${props.panelId}`}
            >
              {ghostPrefix()}
            </Text>
            <Text
              class="shrink-0 font-mono text-(length:--text-caption) text-term-ink-2"
              testID={`ghost-suffix-${props.panelId}`}
            >
              {ghostSuffix()}
            </Text>
          </View>
          <Text class="shrink-0 text-(length:--text-micro) text-term-ink-2">
            {t("ghost.acceptHint")}
          </Text>
        </View>
      </If>
      <If when={props.workspace.searchPanel() === props.panelId}>
        <SearchOverlay panelId={props.panelId} workspace={props.workspace} />
      </If>
      <If when={props.workspace.blocksPanel() === props.panelId}>
        <BlocksPanel
          panelId={props.panelId}
          workspace={props.workspace}
          config={props.config}
        />
      </If>
      <If when={props.workspace.pasteConfirmPanel() === props.panelId}>
        <PasteConfirm panelId={props.panelId} workspace={props.workspace} />
      </If>
    </View>
  );
}

interface SessionTabProps {
  tab: DockTab;
  workspace: TerminalWorkspace;
}

/** A tab's content: terminal icon, title, number badge and mirror chip. */
function SessionTab(props: SessionTabProps) {
  const tabType = props.workspace.panelSessionType(props.tab.panel);
  const session = computed(() => props.workspace.sessionFor(props.tab.panel));
  const tunnel = computed(() =>
    props.workspace.tunnelForPanel(props.tab.panel),
  );
  const sftp = computed(() =>
    props.workspace.sftpForPanel(props.tab.panel),
  );
  const label = computed(() => {
    if (tabType === "tunnel") {
      const tunnelTitle = tunnel()?.title() ?? "";
      return tunnelTitle.length > 0 ? tunnelTitle : t("tunnel.title");
    }
    if (tabType === "sftp") {
      const sftpTitle = sftp()?.title() ?? "";
      return sftpTitle.length > 0 ? sftpTitle : t("session.typeSftp");
    }
    if (tabType === "rdp") return t("session.typeRdp");
    const title = session()?.title() ?? "";
    return title.length > 0 ? title : t("terminal.label");
  });
  const mirrored = computed(
    () =>
      props.workspace.sessionPaneCount(props.tab.panel) > 1 &&
      (tabType === "terminal" || tabType === "tunnel" || tabType === "sftp"),
  );
  const number = computed(() => props.tab.index + 1);
  const badgeStatus = computed<ProgramStatus | null>(() => {
    const current = session();
    if (current === undefined) return null;
    const agent = current.agent();
    const pending = props.workspace.agentPendingFor(current.id);
    const status: ProgramStatus =
      pending !== null || agent.awaiting.length > 0
        ? "waiting-on-user"
        : (current.programStatus() ?? "idle");
    return status === "waiting-on-user" || status === "failed" ? status : null;
  });
  const tabProgress = computed<BlockProgress | null>(() => {
    const current = session();
    if (current === undefined) return null;
    current.blocksRevision();
    const block = current.newestBlockProgress();
    if (block !== null) return block;
    // OSC 7501 working/blocked reports drive the tab bar even with no
    // running OSC 133 block (for example an editor or a TUI program).
    const summary = current.programSummary();
    if (summary === null) return null;
    if (summary.state === "working") {
      return summary.progress !== null
        ? { state: "normal", value: summary.progress }
        : { state: "indeterminate", value: null };
    }
    if (summary.state === "blocked") {
      return { state: "warning", value: summary.progress };
    }
    return null;
  });
  const tabProgressClass = computed(() => {
    const progress = tabProgress();
    if (progress === null) return "";
    if (progress.state === "error") return "bg-danger";
    if (progress.state === "warning") return "bg-warning";
    return "bg-primary";
  });
  return (
    <View
      class="relative self-stretch flex-row items-center gap-[6px]"
      style={{ minWidth: 0 }}
      testID={`session-tab-${props.tab.panel}`}
    >
      <Icon name={SESSION_ICON[tabType]} size={14} tone="ink-2" />
      <Text
        class="truncate text-(length:--text-caption)"
        style={{ minWidth: 0, maxWidth: 180 }}
      >
        {label()}
      </Text>
      <If when={number() <= 9}>
        <Text class="text-(length:--text-micro) text-ink-3 tabular-nums">
          {number()}
        </Text>
      </If>
      <If when={mirrored()}>
        <Text class="rounded-(--r-chip) bg-brand-tint px-1.5 py-0.5 text-(length:--text-micro) text-brand">
          {t("tabs.mirrored")}
        </Text>
      </If>
      <If when={badgeStatus() !== null}>
        <View
          class={`size-2 shrink-0 rounded-(--r-capsule) ${badgeStatus() === "failed" ? "bg-danger" : "bg-brand"}`}
          style={
            badgeStatus() === "waiting-on-user"
              ? {
                  animationName: reduceMotion() ? "none" : "pulse",
                  animationDuration: "1.4s",
                  animationIterationCount: "infinite",
                }
              : undefined
          }
          testID={`tab-badge-${props.tab.panel}`}
        />
      </If>
      <If when={tabProgress() !== null}>
        <Progress
          value={tabProgress()?.value ?? undefined}
          indeterminate={tabProgress()?.value === null}
          accessibilityLabel={t("blocks.progress")}
          class="absolute bottom-0 left-1 right-1"
          testID={`tab-progress-${props.tab.panel}`}
          trackClass="h-[2px] overflow-hidden rounded-(--r-capsule) bg-sep"
          indicatorClass={`h-full rounded-(--r-capsule) ${tabProgressClass()} ${tabProgress()?.value === null ? "w-1/2" : ""}`}
          indicatorStyle={
            tabProgress()?.value === null
              ? {
                  animationName: reduceMotion() ? "none" : "pulse",
                  animationDuration: "1.2s",
                  animationIterationCount: "infinite",
                }
              : undefined
          }
        />
      </If>
    </View>
  );
}

interface MobileFabsProps {
  workspace: TerminalWorkspace;
  /** Reveals the newly focused pane in the DockArea's compact presentation. */
  onFocusChanged: () => void;
}

/**
 * Mobile floating actions (design spec §7.6): the tab-bar `＋` becomes a FAB
 * for a new terminal session, with the command palette's floating ball above
 * it (the touch equivalent of Ctrl+K). Both stay clear of the key bar and
 * bottom Tab Bar.
 */
function MobileFabs(props: MobileFabsProps) {
  return (
    <>
      <BaseButton
        accessibilityLabel={t("palette.open")}
        onPress={() => props.workspace.openPalette()}
        testID="mobile-palette-fab"
        class="absolute right-4 bottom-[76px] size-(--fab-size) items-center justify-center rounded-(--r-capsule) bg-brand/35 hover:bg-brand/50 active:scale-95 transition-[background-color,transform] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        <Icon name="command" size={20} tone="on-accent" />
      </BaseButton>
      <BaseButton
        accessibilityLabel={t("tabs.new")}
        onPress={() => {
          props.workspace.newTab();
          props.onFocusChanged();
        }}
        testID="mobile-fab"
        class="absolute right-4 bottom-4 size-(--fab-size) items-center justify-center rounded-(--r-capsule) bg-primary hover:opacity-90 active:scale-95 transition-[opacity,transform] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        <Icon name="plus" size={20} tone="on-accent" />
      </BaseButton>
    </>
  );
}

interface PaneToolbarProps {
  tab: DockTab;
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
  /** Reveals the newly focused pane's group in the compact presentation. */
  onFocusChanged: () => void;
}

/** The tab bar's trailing actions: new tab, type menu, then the pane menu. */
function PaneToolbar(props: PaneToolbarProps) {
  const shortcutLabel = (id: ShortcutActionId) =>
    keymap.label(resolveShortcut(props.config().shortcuts, id));
  const splitRightShortcut = computed(() => shortcutLabel("split-right"));
  const splitDownShortcut = computed(() => shortcutLabel("split-down"));
  const closePaneShortcut = computed(() => shortcutLabel("close-pane"));
  const atLimit = computed(() => props.workspace.paneCount() >= MAX_PANES);
  const panelType = props.workspace.panelSessionType(props.tab.panel);
  // Follows host edits: the type menu lists only types enabled on some host.
  const services = computed(() => props.workspace.hostServices());
  const hasSftp = computed(() => services().includes("sftp"));
  const hasTunnel = computed(() => services().includes("tunnel"));
  const hasRdp = computed(() => services().includes("rdp"));
  return (
    <View class="flex-1 flex-row items-center gap-1">
      <IconButton
        icon="plus"
        size="md"
        label={t("tabs.new")}
        testID={`new-tab-${props.tab.panel}`}
        onPress={() => {
          props.workspace.newTab(props.tab.panel);
          props.onFocusChanged();
        }}
      />
      <Menu
        trigger={
          <MenuIconTrigger
            icon="chevron-down"
            label={t("session.typeMenu")}
            controlSize="md"
            testID={`session-type-menu-${props.tab.panel}`}
          />
        }
        placement="bottom"
        align="start"
      >
        <MenuItem
          icon="terminal"
          label={t("session.typeNewTerminal")}
          testID="session-type-terminal"
          onSelect={() => {
            props.workspace.newSession("terminal", props.tab.panel);
            props.onFocusChanged();
          }}
        />
        <If when={hasSftp()}>
          <MenuItem
            icon="folder"
            label={t("session.typeNewSftp")}
            testID="session-type-sftp"
            onSelect={() => {
              props.workspace.newSession("sftp", props.tab.panel);
              props.onFocusChanged();
            }}
          />
        </If>
        <If when={hasTunnel()}>
          <MenuItem
            icon="tunnel"
            label={t("session.typeNewTunnel")}
            disabled
            testID="session-type-tunnel"
          />
          <View class="px-2 pb-1 pt-0.5">
            <Text class="text-(length:--text-micro) text-ink-3">
              {t("session.typeTunnelHint")}
            </Text>
          </View>
        </If>
        <If when={hasRdp()}>
          <MenuItem
            icon="monitor"
            label={t("session.typeNewRdp")}
            testID="session-type-rdp"
            onSelect={() => {
              props.workspace.newSession("rdp", props.tab.panel);
              props.onFocusChanged();
            }}
          />
        </If>
        <MenuSeparator />
        <MenuItem
          icon="sparkles"
          label={t("session.typeNewAgentPane")}
          disabled={panelType !== "terminal"}
          testID="session-type-agent-pane"
          onSelect={() => {
            props.workspace.toggleAgentPane(props.tab.panel);
            props.onFocusChanged();
          }}
        />
      </Menu>
      <View class="flex-1" />
      <If when={panelType === "terminal"}>
        <IconButton
          icon="sparkles"
          size="md"
          label={
            props.workspace.sessionFor(props.tab.panel)?.agentPaneOpen()
              ? t("agent.menuClose")
              : t("palette.cmd.agentPane")
          }
          selected={props.workspace.sessionFor(props.tab.panel)?.agentPaneOpen() ?? false}
          variant={
            props.workspace.sessionFor(props.tab.panel)?.agentPaneOpen()
              ? "secondary"
              : "ghost"
          }
          testID={`agent-toggle-${props.tab.panel}`}
          onPress={() => {
            props.workspace.toggleAgentPane(props.tab.panel);
            props.onFocusChanged();
          }}
        />
      </If>
      <IconButton
        icon="command"
        size="md"
        label={t("palette.open")}
        testID={`palette-toggle-${props.tab.panel}`}
        onPress={() => props.workspace.openPalette()}
      />
      <If when={panelType === "terminal"}>
        <IconButton
          icon="blocks"
          size="md"
          label={
            props.workspace.blocksPanel() === props.tab.panel
              ? t("blocks.close")
              : t("blocks.toggle")
          }
          selected={props.workspace.blocksPanel() === props.tab.panel}
          variant={
            props.workspace.blocksPanel() === props.tab.panel ? "secondary" : "ghost"
          }
          testID={`blocks-toggle-${props.tab.panel}`}
          onPress={() => props.workspace.toggleBlocksPanel(props.tab.panel)}
        />
      </If>
      <Menu
        trigger={
          <MenuIconTrigger
            icon="split"
            label={t("tabs.paneMenu")}
            controlSize="md"
            testID={`pane-menu-${props.tab.panel}`}
          />
        }
        placement="bottom"
        align="end"
      >
        <MenuItem
          icon="split"
          label={t("tabs.splitRight")}
          shortcut={splitRightShortcut()}
          disabled={atLimit()}
          onSelect={() => {
            props.workspace.split(props.tab.panel, "right", false);
            props.onFocusChanged();
          }}
        />
        <MenuItem
          icon="split"
          label={t("tabs.splitDown")}
          shortcut={splitDownShortcut()}
          disabled={atLimit()}
          onSelect={() => {
            props.workspace.split(props.tab.panel, "down", false);
            props.onFocusChanged();
          }}
        />
        <MenuSeparator />
        <MenuItem
          icon="split"
          label={t("tabs.mirrorRight")}
          disabled={atLimit()}
          onSelect={() => {
            props.workspace.split(props.tab.panel, "right", true);
            props.onFocusChanged();
          }}
        />
        <MenuItem
          icon="split"
          label={t("tabs.mirrorDown")}
          disabled={atLimit()}
          onSelect={() => {
            props.workspace.split(props.tab.panel, "down", true);
            props.onFocusChanged();
          }}
        />
        <MenuSeparator />
        <MenuItem
          icon="close"
          label={t("tabs.closePane")}
          shortcut={closePaneShortcut()}
          onSelect={() => {
            props.workspace.closePane(props.tab.panel);
            props.onFocusChanged();
          }}
        />
      </Menu>
    </View>
  );
}
