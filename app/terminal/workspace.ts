import { Clipboard, platform, signal } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import { t } from "nsh/i18n";

import {
  aiProviderName,
  chatComplete,
  isLocalAiConfig,
  resolveAi,
  type AiEnv,
  type AiResolved,
} from "../ai/client";
import {
  buildExplainMessages,
  buildGhostMessages,
  explainBlockPreview,
  explainTaskInfo,
  extractCommandCandidate,
  MAX_GHOST_PREFIX_CHARS,
} from "../ai/prompts";
import {
  DEFAULT_CONFIG,
  clonePluginSettings,
  type AiProviderKind,
  type AppConfig,
  type ConfigPatch,
  type KeybarConfig,
  type ProfileUserConfig,
} from "../settings/config";
import {
  saveConfigPatch,
  saveKeybarConfig,
  savePluginSetting,
  saveProfileUser,
  type ConfigSaveResult,
} from "../settings/runtime";
import {
  allPanels,
  findGroup,
  firstPanel,
  focusDirection,
  groupCount,
  insertTab,
  mergeGroupIntoNeighbor,
  nextActiveAfterRemoval,
  removePanel,
  selectPanel as selectPanelInLayout,
  splitPanel,
  type PaneDirection,
  type SplitDirection,
} from "./layout";
import {
  agentLabel,
  effectiveAgentStatus,
  hasAgentActivity,
  localDayKey,
  MAX_AGENT_TOKENS,
  type AgentId,
  type ProgramStatus,
  type ProgramSummary,
  type StatusKind,
} from "./agent";
import {
  MAX_AI_EXPLAIN_CHARS,
  type BlockAiExplain,
  type BlockApproval,
  type CommandBlock,
} from "./blocks";
import { BUILTIN_COMMANDS } from "./commands";
import { CORE_CRT_THEME_DEFS } from "./crt";
import {
  customThemeIdFor,
  defaultThemePersistence,
  MAX_CUSTOM_THEMES,
  normalizeCustomPalette,
  parseCustomThemes,
  serializeCustomThemes,
  type CustomThemeRecord,
  type ThemeEditorSeed,
  type ThemePersistence,
} from "./themeStorage";
import { sanitizeThemeLabel } from "./themeImport";
import {
  boundHistoryRecords,
  defaultHistoryPersistence,
  historyKeyFromPanelId,
  historyPanelId,
  historyRecordBlock,
  MAX_PERSISTED_HISTORY,
  parseHistory,
  recordFromBlock,
  serializeHistory,
  type HistoryPersistence,
  type PersistedHistoryRecord,
} from "./historyStore";
import { historyCompletion, type InputUpdate } from "./inputLine";
import {
  VaultController,
  type VaultPersistence,
  type VaultTunnelRuleResult,
} from "../vault/store";
import type {
  AuthMethod,
  HostProtocol,
  HostService,
  TunnelRuleKind,
  VaultErrorCode,
} from "../vault/model";
import {
  HOST_SERVICES,
  hostServiceLabels,
  validateTunnelRuleDraft,
} from "../vault/model";
import {
  canConnectNative,
  createNativeHostConnector,
  type HostConnector,
  type HostConnectorFactory,
  type HostCredentialRequest,
} from "./hostConnect";
import type { TerminalTransport } from "./transport";
import { checkKnownHost, isHostKeyFingerprint } from "../vault/knownHosts";
import {
  NATIVE_AGENT_KEY_SOURCE,
  type AgentKeySource,
} from "../vault/agentKeys";
import { NATIVE_SSH_SOURCE, type SshSource } from "../vault/sshImport";
import type {
  HostKeyDecision,
  HostKeyObservation,
  HostKeyOutcome,
  HostKeyRequest,
} from "./hostKey";
import { needsPasteConfirmation, pasteSummary } from "./paste";
import { aiErrorDetails, aiErrorMessage } from "./aiErrorText";
import {
  clipTextEnd,
  isRerunAllowed,
  sanitizeInlineText,
  sanitizeMultilineText,
  terminalWritePreview,
} from "./safeText";
import {
  findMatches,
  matchPreviewFromLines,
  MAX_QUERY_CHARS,
  splitSearchLines,
  stepMatch,
  type SearchMatch,
} from "./search";
import { TerminalSession, type SessionActivityReason } from "./session";
import { SftpSession, type SftpHostInfo, type SftpLocalFs } from "./sftp";
import { isWildcardHost, TunnelSession, type TunnelHostInfo } from "./tunnel";
import { PluginHost } from "../kernel/hostApi";
import type { ThemeAccent, ThemeInfo } from "../kernel/registry";
import { ExtensionControl } from "../kernel/extensionControl";
import { ExtensionManager } from "../kernel/manager";
import {
  DEFAULT_NSH_EXTENSIONS_BACKEND,
  NshExtensionLoader,
  type NshExtensionsBackend,
} from "../kernel/nshExtensions";
import type {
  HostAiExplainOutcome,
  HostAiExplainRequest,
  HostAiStatus,
  HostBlockDeleteOutcome,
  HostBlockDeleteRequest,
  HostBlockRerunRequest,
  HostBlockSnapshot,
  HostExecOutcome,
  HostExecRequest,
  HostPluginInfo,
  HostSessionCloseOutcome,
  HostSessionCloseRequest,
  HostSessionSummary,
  HostTerminalStatus,
  HostTransportRuleOutcome,
  HostTransportRuleRequest,
  HostTransportStatus,
  HostTrustRuleOutcome,
  HostTrustRuleRemovalRequest,
  HostTrustRuleRequest,
  HostTerminalWriteOutcome,
  HostTerminalWriteRequest,
} from "../kernel/namespaces";
import {
  buildCompositionReport,
  serializeCompositionReport,
  type CompositionReportExtension,
  type ProfileLayer,
} from "../kernel/profile";
import {
  readStatusSlots,
  runStatusItem,
  type PluginStatusItem,
} from "../kernel/uiSlots";
import { defaultTrustPersistence } from "./trustStorage";
import {
  allowlistPatternForCommand,
  analyzeCommand,
  boundAuditEvent,
  clipAuditCommand,
  isIrreversibleImpact,
  isWideMatchPattern,
  matchTrustRule,
  MAX_AUDIT_EVENTS,
  MAX_RULES,
  parseAudit,
  parseRules,
  serializeAudit,
  serializeRules,
  validateRulePattern,
  type ApprovalDecision,
  type ApprovalSource,
  type AuditEvent,
  type BlockOrigin,
  type ImpactFact,
  type RulePatternError,
  type TrustOrigin,
  type TrustRule,
  type TrustScope,
} from "./trust";

/** Wait this long after a query edit before snapshotting the terminal text. */
const SEARCH_DEBOUNCE_MS = 60;
/** Display cap for the rerun confirmation preview (full command is sent). */
const MAX_RERUN_CONFIRM_CHARS = 4096;
/** Wait after the last keystroke before asking the configured model for ghost text. */
const GHOST_DEBOUNCE_MS = 350;
/**
 * Suffix cap stays well inside the strip's displayed suffix width (~24
 * cells) so Tab never accepts text the user cannot see. The prefix is capped
 * by the same `MAX_GHOST_PREFIX_CHARS` used for model prompts.
 */
const GHOST_SUFFIX_MAX_CHARS = 24;
const GHOST_PREFIX_MAX_CHARS = MAX_GHOST_PREFIX_CHARS;
const GHOST_CANDIDATE_MAX_CHARS = 1024;

export type GhostSource = "history" | "model" | "";
/** App-level destinations from the 48px activity rail (design spec §3). */
export type AppView = "terminal" | "hosts" | "history" | "settings";

/** Settings groups pushed from the mobile group list (design spec §7.6). */
export type SettingsGroupId =
  | "appearance"
  | "terminal"
  | "ai"
  | "plugin"
  | "shortcuts"
  | "sync"
  | "security"
  | "about"
  | "config";

/**
 * Session types of the session strip (design spec §4: terminal, files/SFTP,
 * tunnel, remote desktop). RDP keeps an honest placeholder panel until its
 * slice is scheduled; SFTP opens an empty guide tab until a host connects.
 */
export type SessionType = "terminal" | "sftp" | "tunnel" | "rdp";

/** Maps a session type to the host service that enables it in the type menu. */
export function sessionTypeService(type: SessionType): HostService {
  return type;
}

/** One row of the mobile sessions drawer (current session highlighted). */
export interface SessionEntry {
  panelId: string;
  title: string;
  active: boolean;
  type: SessionType;
}

/** One block in the cross-session block history view. */
export interface HistoryEntry {
  panelId: string;
  sessionTitle: string;
  block: CommandBlock;
}
export type CommandGate = "ok" | "prompt" | "busy";
export type ConfirmKind = "paste" | "rerun" | "ai-command";

/** How long the trust toast (allowlist added / exported / restored) stays. */
const TRUST_TOAST_MS = 6000;
/** Coalesce trust file writes so bursts of rule hits do not fsync per event. */
const TRUST_PERSIST_DEBOUNCE_MS = 300;
/** Coalesce history snapshots so streaming output does not rewrite per block. */
const HISTORY_PERSIST_DEBOUNCE_MS = 300;

let workspaceSeq = 0;

/** Bounded audit actor label for extension-originated requests. */
function pluginActor(owner: string): string {
  return `plugin:${owner}`.slice(0, 160);
}

/** Key for the workspace's hydrated plugin-setting provenance map. */
function pluginSettingStorageKey(owner: string, key: string): string {
  return `${owner}\u0000${key}`;
}

export type ApprovalSurface = "global" | "inline";

export interface ApprovalRequest {
  panelId: string;
  /** Prompt block waiting for input when the request opened; null if none. */
  blockId: number | null;
  command: string;
  source: ApprovalSource;
  actor: string;
  session: string;
  task: string;
  origin: BlockOrigin;
  facts: ImpactFact[];
  irreversible: boolean;
  requestedAt: number;
  /** Where the decision UI renders: global overlay or the agent pane card. */
  surface: ApprovalSurface;
  /** Session whose agent asked for this command (protocol ask/instruction). */
  agentSessionId: string | null;
  /** Untrusted in-band OSC protocol request (never auto-runs allowlisted). */
  channel?: "in-band";
}

export interface ApprovalRequestInput {
  command: string;
  source?: ApprovalSource;
  actor?: string;
  task?: string;
  origin?: BlockOrigin;
  /** Show an inline card in the agent pane when the impact is safe. */
  inline?: boolean;
  /** Session whose agent requested the command (links the inline card). */
  agentSessionId?: string;
  /** Untrusted in-band OSC protocol request (never auto-runs allowlisted). */
  channel?: "in-band";
}

/** Pending extension request to add or remove an allowlist rule (never written before consent). */
export interface RuleApprovalRequest {
  /** `add` asks to write a new rule; `remove` asks to revoke an existing one. */
  action: "add" | "remove";
  /** Existing rule id for `remove` requests. */
  ruleId?: string;
  pattern: string;
  scope: TrustScope;
  actor: string;
  wide: boolean;
  requestedAt: number;
  /** Set when approving failed (e.g. rule changed meanwhile); overlay stays open. */
  error?: TrustRuleError;
}

/** Pending extension request to write raw text into a running session. */
export interface TerminalWriteRequest {
  sessionId: string;
  panelId: string;
  sessionLabel: string;
  /** Validated input, written only after the user approves. */
  data: string;
  /** Escaped single-line preview shown in the overlay and audit log. */
  preview: string;
  /** Whether the input contains CR/LF and may submit or run a command. */
  multiline: boolean;
  actor: string;
  task: string;
  requestedAt: number;
  /** Set when approving failed (e.g. session stopped meanwhile); overlay stays open. */
  error?: "unavailable";
}

/** Pending extension request to close one session after user confirmation. */
export interface SessionCloseRequest {
  sessionId: string;
  panelId: string;
  sessionLabel: string;
  actor: string;
  task: string;
  requestedAt: number;
  /** Set when approving failed (e.g. panel closed meanwhile); overlay stays open. */
  error?: "unavailable";
}

/** Pending local confirmation before closing a terminal with active work. */
export interface CloseConfirmRequest {
  panelId: string;
  sessionId: string;
  /** Sanitized session title; empty until the shell/OSC sets one. */
  sessionLabel: string;
  /** Why the session is considered busy; chooses the warning copy. */
  reason: SessionActivityReason;
  /** Sanitized command running in the newest running block, if any. */
  command: string;
  /** The command was clipped to the display cap (overlay appends an ellipsis). */
  commandTruncated: boolean;
  requestedAt: number;
}

/** Error shown on the tunnel rule request overlay. */
export type TransportRuleError =
  | VaultErrorCode
  | "unavailable"
  | "unavailableStore"
  | "revoked"
  | "hostChanged";

/** One open tunnel tab affected by a global-library rule request. */
export interface TransportRuleAffectedHost {
  hostId: string;
  /** Sanitized host name (falls back to the address). */
  label: string;
  connected: boolean;
}

/** Pending extension request to save one tunnel rule after confirmation. */
export interface TransportRuleRequest {
  /** Target host id; empty string = the global tunnel rule library. */
  hostId: string;
  scope: "host" | "global";
  /** Declared owner id used to re-check authorization at approval time. */
  owner: string;
  /** Authorization resource: `scope:global` or `host:<hostId>`. */
  resource: string;
  /** Sanitized host name or the localized global library label. */
  hostLabel: string;
  /** Open tunnel tabs that would adopt a global-library rule. */
  affectedHosts: TransportRuleAffectedHost[];
  name: string;
  kind: TunnelRuleKind;
  bindHost: string;
  bindPort: string;
  targetHost: string;
  targetPort: string;
  wildcard: boolean;
  dynamic: boolean;
  actor: string;
  task: string;
  taskTruncated: boolean;
  requestedAt: number;
  /** True while the approved vault write is in flight. */
  saving?: boolean;
  /** Set when approving failed (host/rule conflict or vault write); overlay stays open. */
  error?: TransportRuleError;
  /** True when approving again can succeed (storage/vault/host-change errors). */
  retryable?: boolean;
}

/** Pending extension request to delete one finished block after confirmation. */
export interface BlockDeleteRequest {
  sessionId: string;
  panelId: string;
  blockId: number;
  sessionLabel: string;
  /** Sanitized single-line command the user reviewed before approving. */
  command: string;
  actor: string;
  task: string;
  requestedAt: number;
  /** Set when approving failed (e.g. block/session left); overlay stays open. */
  error?: "unavailable";
}

/** Pending extension request to explain one finished block with the configured AI provider. */
export interface AiExplainRequest {
  sessionId: string;
  panelId: string;
  blockId: number;
  sessionLabel: string;
  /** Sanitized single-line command the user reviewed before approving. */
  command: string;
  actor: string;
  task: string;
  requestedAt: number;
  /** Provider display name and local/remote scope shown before approval. */
  provider: string;
  local: boolean;
  /** Sanitized output preview that will be sent (exact prompt slice). */
  output: string;
  /** True when the command or output preview was clipped for the prompt. */
  commandTruncated: boolean;
  outputTruncated: boolean;
  /** True when the task hint was clipped to the 160-char bound. */
  taskTruncated: boolean;
  /** Set when approving failed (block/session left or AI request failed). */
  error?: "unavailable";
  /** Localized AI error message (code-mapped, never raw provider text). */
  errorText?: string;
  /** True when a provider error may succeed on a retry. */
  retryable?: boolean;
  /** True while the approved provider request is in flight. */
  loading?: boolean;
}

/** One row of the cross-session Agent activity radar. */
export interface AgentSummary {
  sessionId: string;
  panelId: string;
  /** Agent row (hosted CLI) or program row (OSC 7501 report). */
  source: "agent" | "program";
  agentId: AgentId;
  agentName: string;
  /** Program app reported through OSC 7501; "" when none. */
  programApp: string;
  programKind: StatusKind | null;
  programProgress: number | null;
  /** Session title; empty falls back to the terminal label in the UI. */
  sessionLabel: string;
  status: ProgramStatus;
  /** Latest action or the command waiting for approval. */
  action: string;
  awaitingCommand: string;
  waiting: boolean;
  agentPaneOpen: boolean;
}

export type ApprovalOutcome = "pending" | "allowed" | "refused";

export type TrustRuleError =
  | RulePatternError
  | "limit"
  | "duplicate"
  | "missing"
  | "changed";

export type TrustRuleResult =
  | { ok: true; rule: TrustRule }
  | { ok: false; error: TrustRuleError };

export type TrustToast =
  | { kind: "allowlist"; ruleId: string }
  | { kind: "removed" }
  | { kind: "exported" }
  | { kind: "restored" };

export interface BlockDetailTarget {
  panelId: string;
  blockId: number;
}

/**
 * Storage seam for trust rules and the audit log (tests inject memory).
 * Reads may be async (NSH Storage on web); the workspace applies them when
 * they resolve and merges them with changes made meanwhile. A backend that
 * can observe changes from another tab (web Storage) also implements
 * `subscribe`, so a revoked rule is applied instead of being revived by a
 * stale tab's next flush.
 */
export interface TrustPersistence {
  read(name: string): string | null | Promise<string | null>;
  write(name: string, content: string): string | null | Promise<string | null>;
  subscribe?(
    listener: (name: string, content: string | null) => void,
  ): () => void;
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as PromiseLike<T>).then === "function"
  );
}

/**
 * Whether a session's radar row and status-bar waiting count should come from
 * its OSC 7501 program rather than the agent pane: only when no agent step or
 * approval competes, regardless of whether the pane happens to be open.
 */
function programRowOwns(
  agent: { awaiting: string },
  agentHasActivity: boolean,
  program: ProgramSummary | null,
  hasPendingApproval: boolean,
): program is ProgramSummary {
  return (
    program !== null &&
    program.state !== "idle" &&
    !hasPendingApproval &&
    agent.awaiting.length === 0 &&
    !agentHasActivity
  );
}

function sameStatusItems(
  a: readonly PluginStatusItem[],
  b: readonly PluginStatusItem[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i]!;
    const right = b[i]!;
    if (
      left.slot !== right.slot ||
      left.id !== right.id ||
      left.owner !== right.owner ||
      left.order !== right.order ||
      left.label !== right.label ||
      left.tone !== right.tone ||
      left.commandId !== right.commandId ||
      left.tooltip !== right.tooltip
    ) {
      return false;
    }
  }
  return true;
}

/** Host owner id for locally imported/edited themes (not a plugin). */
export const CUSTOM_THEME_OWNER = "scanline.themes";

export type CustomThemeSaveError =
  | "label"
  | "palette"
  | "cursor"
  | "accent"
  | "limit"
  | "missing"
  | "rejected";

export type CustomThemeSaveResult =
  | { ok: true; id: string }
  | { ok: false; error: CustomThemeSaveError };

export interface TerminalWorkspaceOptions {
  /** Overrides the native TrustStore (tests); `null` disables persistence. */
  trustPersistence?: TrustPersistence | null;
  /** Overrides NSH Storage history persistence (tests); `null` disables it. */
  historyPersistence?: HistoryPersistence | null;
  /** Overrides NSH Storage custom-theme persistence (tests); `null` disables it. */
  themePersistence?: ThemePersistence | null;
  /** Overrides the settings writer for the key set editor (tests). */
  keybarSave?: (keybar: KeybarConfig) => Promise<ConfigSaveResult>;
  /** Overrides the settings writer for field edits (tests). */
  configSave?: (patch: ConfigPatch) => Promise<ConfigSaveResult>;
  /** Overrides the plugin setting writer (tests); `null` disables persistence. */
  pluginSettingSave?:
    | ((owner: string, key: string, value: string | null) => Promise<ConfigSaveResult>)
    | null;
  /** Overrides the user profile writer (tests); `null` disables persistence. */
  profileSave?:
    | ((profile: ProfileUserConfig) => Promise<ConfigSaveResult>)
    | null;
  /** Overrides the host/key vault controller (tests). */
  vault?: VaultController;
  /** Overrides the vault persistence (tests); `null` keeps it in memory. */
  vaultPersistence?: VaultPersistence | null;
  /** Overrides the local `~/.ssh` scan source (tests). */
  sshSource?: SshSource;
  /** Overrides the local ssh-agent key listing source (tests). */
  agentKeySource?: AgentKeySource;
  /**
   * Overrides the SSH connection seam (tests); `null` reports Connect as
   * unavailable (e.g. web) and disables the host Connect buttons.
   */
  hostConnector?: HostConnectorFactory | null;
  /** Overrides the SFTP local filesystem seam (tests). */
  sftpLocal?: SftpLocalFs;
  /**
   * Overrides installed NSH extension package loading (tests); `null` disables
   * extension package activation (workspaces that only use host-registered
   * modules).
   */
  nshExtensions?: NshExtensionsBackend | null;
  /** Overrides the AI fetch transport (tests); defaults to global `fetch`. */
  aiFetch?: typeof fetch;
  /** Overrides the AI key environment (tests); defaults to `process.env`. */
  aiEnv?: AiEnv;
}

/** The two scopes of the host library destination (design spec §6.2). */
export type HostsTab = "hosts" | "keys";

/** Serializable host-edit form draft kept across the key-library jump. */
export interface HostEditDraft {
  name: string;
  group: string;
  protocol: HostProtocol;
  address: string;
  port: string;
  username: string;
  auth: AuthMethod;
  keyId: string;
  identityId: string;
  services: HostService[];
}

/** Host edit push target: `hostId: null` opens an empty new-host form. */
export interface HostEditTarget {
  hostId: string | null;
  /** Restored form draft when returning from the key-library jump. */
  draft?: HostEditDraft | null;
}

/** Identity edit push target: `identityId: null` opens a new identity. */
export interface IdentityEditTarget {
  identityId: string | null;
}

/** The workspace holds at most this many panes (design spec §4.4). */
export const MAX_PANES = 4;
/** Pinch zoom steps applied on top of the configured terminal font size. */
export const TERMINAL_FONT_STEP_MIN = -4;
export const TERMINAL_FONT_STEP_MAX = 8;

/**
 * The tab + pane workspace: owns `DockArea`'s layout value, the sessions
 * behind each panel key, and focus. Panels are keyed by a stable id, so a
 * session survives tab moves, pane splits, pane closes that merge tabs, and
 * mirrored panes; a session's PTY only closes when no panel refers to it.
 */
export class TerminalWorkspace {
  readonly layout = signal<DockAreaLayout | null>(null);
  readonly focusedPanel = signal("");
  /** Active app-level destination; the terminal stays mounted in the background. */
  readonly view = signal<AppView>("terminal");

  /** Panel whose scrollback search overlay is open; "" when closed. */
  readonly searchPanel = signal("");
  readonly searchQuery = signal("");
  readonly searchCaseSensitive = signal(false);
  readonly searchRegex = signal(false);
  /** 0-based current match; displayed as `index + 1 / total`. */
  readonly searchIndex = signal(0);
  readonly searchTotal = signal(0);
  readonly searchInvalid = signal(false);
  readonly searchTruncated = signal(false);
  /** Current match's line text (flattened, windowed) for the overlay preview. */
  readonly searchPreview = signal("");
  /** 1-based line number of the current match; 0 when there is none. */
  readonly searchLineNumber = signal(0);
  /** Incremented to re-focus and select the query (Ctrl+F while open). */
  readonly searchFocusTick = signal(0);

  /** Panel whose command-block drawer is open; "" when closed. */
  readonly blocksPanel = signal("");
  /** Panel waiting for a confirmation overlay (paste/rerun/AI command); "" when closed. */
  readonly pasteConfirmPanel = signal("");
  /** Which confirmation overlay is pending on `pasteConfirmPanel`. */
  readonly confirmKind = signal<ConfirmKind>("paste");
  /** Clipboard line count shown in the paste confirmation overlay. */
  readonly pasteConfirmLines = signal(0);
  /** First clipboard line preview shown in the paste confirmation overlay. */
  readonly pasteConfirmFirstLine = signal("");
  /** Bounded sanitized command shown in the rerun confirmation overlay. */
  readonly rerunConfirmCommand = signal("");

  /** Whether the global Ctrl+K command palette overlay is open. */
  readonly paletteOpen = signal(false);
  /** Incremented to focus/select the palette query when opened or re-invoked. */
  readonly paletteFocusTick = signal(0);

  /** Pending approval request for a gated command; null when none. */
  readonly approvalRequest = signal<ApprovalRequest | null>(null);
  readonly ruleApprovalRequest = signal<RuleApprovalRequest | null>(null);
  readonly terminalWriteRequest = signal<TerminalWriteRequest | null>(null);
  readonly sessionCloseRequest = signal<SessionCloseRequest | null>(null);
  /** Local confirmation before closing a terminal with foreground/running work. */
  readonly closeConfirmRequest = signal<CloseConfirmRequest | null>(null);
  readonly blockDeleteRequest = signal<BlockDeleteRequest | null>(null);
  readonly aiExplainRequest = signal<AiExplainRequest | null>(null);
  readonly transportRuleRequest = signal<TransportRuleRequest | null>(null);
  /** Pending first-connection / changed host-key prompt; null when none. */
  readonly hostKeyRequest = signal<HostKeyRequest | null>(null);
  /** Pending password/passphrase prompt for a host connection; null when none. */
  readonly hostCredentialRequest = signal<HostCredentialRequest | null>(null);
  /** Whether a host connection attempt is in progress (incl. prompts). */
  readonly hostConnectPending = signal(false);
  /** Localized error from the last host connection attempt; "" when none. */
  readonly hostConnectError = signal("");
  /** Trust rules (global persisted + terminal-scoped in memory). */
  readonly trustRules = signal<TrustRule[]>([]);
  /** Newest audit events (bounded). */
  readonly auditEvents = signal<AuditEvent[]>([]);
  /** Whether the trust rules push view is open. */
  readonly trustRulesOpen = signal(false);
  /** Block detail push view target; null when closed. */
  readonly blockDetail = signal<BlockDetailTarget | null>(null);
  /** Settings group pushed inside the mobile settings view; "" at the list. */
  readonly settingsGroup = signal<SettingsGroupId | "">("");
  /** Root-mounted theme editor seed; null when the overlay is closed. */
  readonly themeEditorSeed = signal<ThemeEditorSeed | null>(null);
  /** Inline delete confirmation inside the theme editor. */
  readonly themeEditorConfirmDelete = signal(false);
  /** Host library scope tab: hosts or keys (design spec §6.2). */
  readonly hostsTab = signal<HostsTab>("hosts");
  /** Host edit push page inside the host library; null when closed. */
  readonly hostEdit = signal<HostEditTarget | null>(null);
  /** Saved host-edit draft while browsing the key library; null otherwise. */
  readonly keyLibraryReturn = signal<{
    hostId: string | null;
    draft: HostEditDraft;
    /** `keys` returns to the restored draft; `agents` opens AgentKeysPage. */
    target: "keys" | "agents";
  } | null>(null);
  /** Key generation push page inside the key library. */
  readonly keygenOpen = signal(false);
  /** Single key-file import push page inside the key library. */
  readonly importKeyOpen = signal(false);
  /** ssh-agent key reference push page inside the key library. */
  readonly agentKeysOpen = signal(false);
  /** Key detail push page id; "" when closed. */
  readonly keyDetail = signal("");
  /** Host import preview push page inside the host library. */
  readonly hostImportOpen = signal(false);
  /** Identity edit push page (null = new identity); closed when null. */
  readonly identityEdit = signal<IdentityEditTarget | null>(null);
  /** Local host/key vault (feature 26). */
  readonly vault: VaultController;
  /** Local `~/.ssh` scan source for the import preview. */
  readonly sshSource: SshSource;
  readonly agentKeySource: AgentKeySource;
  /** Font size offset from the configured size (mobile pinch zoom). */
  readonly terminalFontStep = signal(0);
  /** Key set editor push page (design spec §7.6); false when closed. */
  readonly keybarEditorOpen = signal(false);
  /** Where the key set editor was pushed from, for the back label. */
  readonly keybarEditorOrigin = signal<"terminal" | "settings">("terminal");
  /** Trust toast shown after allowlist/export/restore. */
  readonly trustToast = signal<TrustToast | null>(null);
  /** True when trust persistence failed; changes stay in memory only. */
  readonly trustStorageFailed = signal(false);
  /** True when history persistence failed; history stays in memory only. */
  readonly historyStorageFailed = signal(false);
  /** True when custom-theme persistence failed; themes stay in memory only. */
  readonly themeStorageFailed = signal(false);
  /** True when applying a custom theme to scanline.toml failed. */
  readonly themeApplyFailed = signal(false);
  /** True when a plugin setting could not be saved; the session value stays live. */
  readonly pluginSettingsStorageFailed = signal(false);
  /** True when `[profile.user]` could not be saved; the toggle stays live until restart. */
  readonly profileStorageFailed = signal(false);
  /** Whether the cross-session Agent activity radar overlay is open. */
  readonly agentRadarOpen = signal(false);
  /** Today's reported agent token usage (resets on the local calendar day). */
  readonly tokensToday = signal(0);

  /** Pane showing the ghost completion strip; "" when none. */
  readonly ghostPanel = signal("");
  readonly ghostPrefix = signal("");
  readonly ghostSuffix = signal("");
  readonly ghostSource = signal<GhostSource>("");
  /**
   * Bumped whenever a session's prompt line may have become non-empty/empty
   * in a way signal subscribers (blocks panel) need to observe.
   */
  readonly inputRevision = signal(0);
  private readonly inputGateKeys = new Map<string, string>();
  private readonly workspaceId = `ws${++workspaceSeq}`;
  /** Host-owned plugin kernel (M4 feature 29); the built-in core owner is preloaded. */
  readonly plugins: PluginHost;
  /** NSH extension package loader; null when disabled by workspace options. */
  readonly nshExtensions: NshExtensionLoader | null;
  /** Host-registered TSX extension catalog sharing `plugins`. */
  readonly extensionManager: ExtensionManager;
  /** Unified status/control facade over host modules and NSH packages. */
  readonly extensionControl: ExtensionControl;
  /** Declarative status-strip contributions read from the plugin registry. */
  readonly pluginStatusLeft = signal<PluginStatusItem[]>([]);
  readonly pluginStatusRight = signal<PluginStatusItem[]>([]);
  /** Bumped on every plugin registry mutation so host views re-read contributions. */
  readonly pluginRevision = signal(0);
  private unsubscribePluginUi: (() => void) | null = null;
  private unsubscribePluginSettings: (() => void) | null = null;
  private readonly trustPersistence: TrustPersistence | null;
  private readonly historyPersistence: HistoryPersistence | null;
  private readonly themePersistence: ThemePersistence | null;
  private readonly customThemeRecords = signal<CustomThemeRecord[]>([]);
  private readonly customThemeDisposers = new Map<string, () => void>();
  private themeWriteTail: Promise<void> = Promise.resolve();
  private themeLoadDone = false;
  private themeModified = false;
  private themeReadFailed = false;
  private themeWriteQueued = false;
  private readonly keybarSave: (keybar: KeybarConfig) => Promise<ConfigSaveResult>;
  private readonly configSave: (patch: ConfigPatch) => Promise<ConfigSaveResult>;
  private readonly pluginSettingSave:
    | ((owner: string, key: string, value: string | null) => Promise<ConfigSaveResult>)
    | null;
  private readonly profileSave:
    | ((profile: ProfileUserConfig) => Promise<ConfigSaveResult>)
    | null;
  /** Extensions currently disabled by the user profile layer. */
  private userDisabled = new Set<string>();
  private profileReconcileRunning = false;
  private profileReconcilePending = false;
  private nshStartPending: Promise<void> | null = null;
  private persistedPluginSettings: Record<string, Record<string, string>> = {};
  /**
   * Values this workspace copied from scanline.toml into the kernel, keyed
   * `owner\0key`. Scrubbing a secret definition only drops values still equal
   * to this provenance record, never a value a plugin or user wrote later.
   */
  private hydratedPluginSettings = new Map<string, string>();
  private pluginSettingsHydrating = false;
  private pluginSettingsSaveTail: Promise<void> = Promise.resolve();
  private readonly hostConnectorFactory: HostConnectorFactory | null;
  private readonly sftpLocal: SftpLocalFs | undefined;
  private readonly aiFetch: typeof fetch | undefined;
  private readonly aiEnv: AiEnv | undefined;
  private hostCredentialResolver: ((value: string | null) => void) | null = null;
  private readonly sessionHistoryKeys = new Map<string, string>();
  private readonly historyRecords = signal<PersistedHistoryRecord[]>([]);
  private historyPersistTimer: ReturnType<typeof setTimeout> | null = null;
  private historyDirty = false;
  private historyModified = false;
  private historyIdSeq = 0;
  private historyKeySeq = 0;
  private auditSeq = 0;
  private hostKeyResolver: ((outcome: HostKeyOutcome) => void) | null = null;
  private ruleSeq = 0;
  private trustToastTimer: ReturnType<typeof setTimeout> | null = null;
  private trustPersistTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeTrust: (() => void) | null = null;
  private rulesDirty = false;
  private auditDirty = false;
  private rulesModified = false;
  private auditModified = false;
  private tokensDay = localDayKey(Date.now());

  private readonly sessions = new Map<string, TerminalSession>();
  private readonly tunnels = new Map<string, TunnelSession>();
  private readonly sftps = new Map<string, SftpSession>();
  private readonly panelSessions = new Map<string, string>();
  private readonly panelKinds = new Map<string, SessionType>();
  private panelSeq = 0;
  private sessionSeq = 0;
  private hostServicesKey = "";
  private hostServicesCache: HostService[] = [];
  private disposed = false;
  private searchMatches: SearchMatch[] = [];
  private searchLines: string[] = [];
  private searchSeq = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPaste = "";
  private pendingRerun = "";
  private pendingAiCommand = "";
  private config: AppConfig = {
    ...DEFAULT_CONFIG,
    ai: { ...DEFAULT_CONFIG.ai },
    snippets: [],
  };
  private ghostTimer: ReturnType<typeof setTimeout> | null = null;
  private ghostAbort: AbortController | null = null;
  private ghostSeq = 0;
  private dismissedGhostLine = "";
  /** Cached: local model ghost config is valid (updated on configure). */
  private modelGhostReady = false;
  /** Locale used for AI prompts (updated from the screen/reactive env). */
  private aiLocale = "en";
  /**
   * In-flight provider call started by an approved AI explanation request.
   * While it runs, `aiExplainRequest` stays non-null (in a `pending` state)
   * so the overlay remains modal and further requests are refused.
   */
  private aiCall: AbortController | null = null;
  private aiExplainPhase: "idle" | "pending" = "idle";
  /** Bumped whenever the pending tunnel rule request is cleared so an
   * in-flight approved save never writes UI state back after dismissal or
   * dispose. A save that already persisted a rule always records its
   * approval audit, even when disposed (a written rule must stay audited). */
  private transportRuleSeq = 0;

  constructor(options: TerminalWorkspaceOptions = {}) {
    this.themePersistence =
      options.themePersistence === undefined
        ? defaultThemePersistence()
        : options.themePersistence;
    this.pluginSettingSave =
      options.pluginSettingSave === undefined
        ? savePluginSetting
        : options.pluginSettingSave;
    this.profileSave =
      options.profileSave === undefined ? saveProfileUser : options.profileSave;
    this.persistedPluginSettings = clonePluginSettings(
      this.config.pluginSettings,
    );
    this.plugins = new PluginHost(undefined, undefined, undefined, {
      listSessions: () => this.hostSessionSummaries(),
      readBlocks: (sessionId, limit) => this.hostSessionBlocks(sessionId, limit),
      listTrustRules: () => this.trustRules(),
      readTrustAudit: (limit) => this.auditEvents().slice(-limit).reverse(),
      readAiStatus: () => this.hostAiStatus(),
      readTransportStatus: () => this.hostTransportStatus(),
      readTerminalStatus: () => this.hostTerminalStatus(),
      listPlugins: () => this.hostPluginList(),
      openSession: () => this.hostOpenSession(),
      requestSessionClose: (request) => this.hostRequestSessionClose(request),
      requestExec: (request) => this.hostRequestExec(request),
      requestBlockRerun: (request) => this.hostRequestBlockRerun(request),
      requestBlockDelete: (request) => this.hostRequestBlockDelete(request),
      requestAiExplain: (request) => this.hostRequestAiExplain(request),
      requestTransportRule: (request) => this.hostRequestTransportRule(request),
      requestTrustRule: (request) => this.hostRequestTrustRule(request),
      requestTrustRuleRemoval: (request) =>
        this.hostRequestTrustRuleRemoval(request),
      requestTerminalWrite: (request) => this.hostRequestTerminalWrite(request),
    });
    this.plugins.syncOwners([
      { id: "core", trusted: true },
      // Custom themes never replace core registrations; keep the internal
      // owner untrusted so its only capability is its own namespace.
      { id: CUSTOM_THEME_OWNER, trusted: false },
    ]);
    this.registerCoreCommands();
    this.registerCoreThemes();
    this.loadThemes();
    this.nshExtensions =
      options.nshExtensions === null
        ? null
        : new NshExtensionLoader(
            this.plugins,
            options.nshExtensions ?? DEFAULT_NSH_EXTENSIONS_BACKEND,
          );
    this.extensionManager = new ExtensionManager(this.plugins);
    this.extensionControl = new ExtensionControl({
      host: this.plugins,
      manager: this.extensionManager,
      loader: this.nshExtensions,
      onChange: () => {
        if (!this.disposed) {
          this.clearTransportRuleForRemovedOwner();
          this.pluginRevision.update((revision) => revision + 1);
        }
      },
    });
    this.unsubscribePluginUi = this.plugins.kernel.subscribe(() => {
      this.hydratePluginSettings();
      this.refreshPluginStatus();
      if (!this.disposed) {
        this.clearTransportRuleForRemovedOwner();
        this.pluginRevision.update((revision) => revision + 1);
      }
    });
    this.unsubscribePluginSettings = this.plugins.kernel.onSettingChange(
      (change) => {
        if (this.disposed || this.pluginSettingsHydrating) return;
        this.hydratedPluginSettings.delete(
          pluginSettingStorageKey(change.owner, change.key),
        );
        this.queuePluginSettingSave(change.owner, change.key, change.value);
      },
    );
    this.refreshPluginStatus();
    this.trustPersistence =
      options.trustPersistence === undefined
        ? defaultTrustPersistence()
        : options.trustPersistence;
    this.historyPersistence =
      options.historyPersistence === undefined
        ? defaultHistoryPersistence()
        : options.historyPersistence;
    this.keybarSave = options.keybarSave ?? saveKeybarConfig;
    this.configSave = options.configSave ?? saveConfigPatch;
    this.sshSource = options.sshSource ?? NATIVE_SSH_SOURCE;
    this.agentKeySource = options.agentKeySource ?? NATIVE_AGENT_KEY_SOURCE;
    this.hostConnectorFactory =
      options.hostConnector === undefined
        ? canConnectNative()
          ? createNativeHostConnector
          : null
        : options.hostConnector;
    this.sftpLocal = options.sftpLocal;
    this.aiFetch = options.aiFetch;
    this.aiEnv = options.aiEnv;
    this.vault =
      options.vault ??
      new VaultController(
        options.vaultPersistence === undefined
          ? {}
          : { persistence: options.vaultPersistence },
      );
    void this.vault.start();
    const sessionId = this.createSession();
    const panelId = this.mintPanelId();
    this.panelSessions.set(panelId, sessionId);
    this.panelKinds.set(panelId, "terminal");
    this.layout.set({
      center: { type: "tabs", panels: [panelId], activeIndex: 0 },
    });
    this.focusedPanel.set(panelId);
    this.loadTrust();
    this.subscribeTrust();
    this.loadHistory();
  }

  sessionFor(panelId: string): TerminalSession | undefined {
    const sessionId = this.panelSessions.get(panelId);
    return sessionId === undefined ? undefined : this.sessions.get(sessionId);
  }

  /** Session type behind one panel (design spec §4: type is a first-class tab attribute). */
  panelSessionType(panelId: string): SessionType {
    return this.panelKinds.get(panelId) ?? "terminal";
  }

  /** Tunnel session shown by `panelId`, if the panel is a tunnel tab. */
  tunnelForPanel(panelId: string): TunnelSession | undefined {
    const sessionId = this.panelSessions.get(panelId);
    return sessionId === undefined ? undefined : this.tunnels.get(sessionId);
  }

  /** Tunnel session of the focused pane (null when it is a terminal/placeholder). */
  activeTunnel(): TunnelSession | null {
    return this.tunnelForPanel(this.focusedPanel()) ?? null;
  }

  /** SFTP session shown by `panelId`, if the panel is a connected SFTP tab. */
  sftpForPanel(panelId: string): SftpSession | undefined {
    const sessionId = this.panelSessions.get(panelId);
    return sessionId === undefined ? undefined : this.sftps.get(sessionId);
  }

  /** SFTP session of the focused pane (null when it is another type). */
  activeSftp(): SftpSession | null {
    return this.sftpForPanel(this.focusedPanel()) ?? null;
  }

  /** Session-type services enabled on at least one stored host (type menu filter). */
  hostServices(): HostService[] {
    const hosts = this.vault.data().hosts;
    let key = "";
    for (const host of hosts) key += `${host.services.join(",")};`;
    if (key === this.hostServicesKey) return this.hostServicesCache;
    const enabled = new Set<HostService>();
    for (const host of hosts) {
      for (const service of host.services) enabled.add(service);
    }
    this.hostServicesKey = key;
    this.hostServicesCache = HOST_SERVICES.filter((service) =>
      enabled.has(service),
    );
    return this.hostServicesCache;
  }

  /** Whether a session type is enabled by at least one host (terminal always is). */
  sessionTypeAvailable(type: SessionType): boolean {
    if (type === "terminal") return true;
    return this.hostServices().includes(sessionTypeService(type));
  }

  /**
   * Switches the app-level destination (activity rail). Switching away closes
   * transient terminal overlays and refuses while a global approval or paste
   * confirmation owns the screen; the terminal workspace stays mounted so PTY
   * sessions keep running and keep their output.
   */
  setView(view: AppView): boolean {
    if (this.disposed) return false;
    if (this.view() === view) {
      // Pressing the active rail item returns from a push view to that
      // view's root, matching the mobile tab bar's pop-to-root behavior.
      const hadPush =
        this.trustRulesOpen() ||
        this.blockDetail() !== null ||
        this.settingsGroup() !== "" ||
        this.themeEditorSeed() !== null ||
        this.keybarEditorOpen() ||
        this.hostEdit() !== null ||
        this.keygenOpen() ||
        this.importKeyOpen() ||
        this.agentKeysOpen() ||
        this.keyDetail() !== "" ||
        this.hostImportOpen() ||
        this.identityEdit() !== null;
      this.closePushViews();
      if (view === "terminal" && hadPush) {
        this.scheduleRefocus(this.focusedPanel());
      }
      return true;
    }
    if (view !== "terminal") {
      if (this.modalOpen() || this.pasteConfirmPanel() !== "") {
        return false;
      }
      if (this.paletteOpen()) this.closePalette(false);
      if (this.searchPanel() !== "") this.closeSearch(false);
      if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
      if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
      this.resetGhost();
    }
    this.closePushViews();
    this.view.set(view);
    if (view === "terminal") this.scheduleRefocus(this.focusedPanel());
    return true;
  }

  /**
   * Captured blocks across every session, newest first, for the block history
   * view. Mirrored panes share one session entry; the newest `limit` blocks
   * per session are bounded and then sorted globally.
   */
  historyEntries(limit = 100): HistoryEntry[] {
    const cap = Math.max(0, Math.trunc(limit));
    if (cap === 0) return [];
    // Track layout changes so newly added or closed sessions re-evaluate.
    this.layout();
    const entries: HistoryEntry[] = [];
    const seen = new Set<string>();
    const liveKeys = new Set<string>();
    for (const [panelId, sessionId] of this.panelSessions) {
      if (seen.has(sessionId)) continue;
      seen.add(sessionId);
      const session = this.sessions.get(sessionId);
      if (session === undefined) continue;
      const historyKey = this.sessionHistoryKeys.get(sessionId);
      if (historyKey !== undefined) liveKeys.add(historyKey);
      session.blocksRevision();
      const sessionTitle = session.title();
      for (const block of session.recentBlocks(cap)) {
        if (block.state !== "running" && block.state !== "done") continue;
        entries.push({ panelId, sessionTitle, block });
      }
    }
    // Persisted snapshots from earlier runs (live sessions are represented by
    // their current blocks above, so their persisted copies are skipped).
    for (const record of this.historyRecords()) {
      if (liveKeys.has(record.historyKey)) continue;
      entries.push({
        panelId: historyPanelId(record.historyKey),
        sessionTitle: record.sessionTitle,
        block: historyRecordBlock(record),
      });
    }
    entries.sort(
      (left, right) =>
        (right.block.executedAt ?? right.block.startedAt) -
        (left.block.executedAt ?? left.block.startedAt),
    );
    return entries.slice(0, cap);
  }

  /**
   * Resolves one block detail target from a live session or persisted history.
   * Persisted blocks use synthetic negative ids and `history-<key>` panels.
   */
  blockDetailEntry(
    panelId: string,
    blockId: number,
  ): { block: CommandBlock; sessionTitle: string } | null {
    const session = this.sessionFor(panelId);
    if (session !== undefined) {
      // Reading the revision re-runs dependent snapshots on metadata changes.
      session.blocksRevision();
      const block = session.blockById(blockId);
      return block === null
        ? null
        : { block, sessionTitle: session.title() };
    }
    const record = this.findPersistedRecord(panelId, blockId);
    return record === undefined
      ? null
      : { block: historyRecordBlock(record), sessionTitle: record.sessionTitle };
  }

  activeSession(): TerminalSession | null {
    return this.sessionFor(this.focusedPanel()) ?? null;
  }

  /** Distinct sessions (any type) in layout order for the mobile sessions drawer. */
  sessionEntries(): SessionEntry[] {
    const layout = this.layout();
    if (layout === null) return [];
    const activeId = this.panelSessions.get(this.focusedPanel());
    const seen = new Set<string>();
    const rows: SessionEntry[] = [];
    for (const panelId of allPanels(layout)) {
      const sessionId = this.panelSessions.get(panelId);
      if (sessionId === undefined || seen.has(sessionId)) continue;
      seen.add(sessionId);
      const type = this.panelSessionType(panelId);
      let title = "";
      if (type === "terminal") {
        title = this.sessions.get(sessionId)?.title() ?? "";
      } else if (type === "tunnel") {
        title = this.tunnels.get(sessionId)?.title() ?? "";
      } else if (type === "sftp") {
        title = this.sftps.get(sessionId)?.title() ?? "";
      }
      if (type === "terminal" && this.sessions.get(sessionId) === undefined) continue;
      if (type === "tunnel" && this.tunnels.get(sessionId) === undefined) continue;
      if (type === "sftp" && this.sftps.get(sessionId) === undefined) continue;
      rows.push({
        panelId,
        title,
        active: sessionId === activeId,
        type,
      });
    }
    return rows;
  }

  /** Pushes a settings group inside the mobile settings view. */
  openSettingsGroup(group: SettingsGroupId) {
    if (this.disposed || this.view() !== "settings") return;
    if (this.settingsGroup() === group) return;
    this.settingsGroup.set(group);
  }

  /** Opens the root theme editor overlay with a create/edit/import seed. */
  openThemeEditor(seed: ThemeEditorSeed) {
    if (this.disposed) return;
    this.themeApplyFailed.set(false);
    this.themeEditorConfirmDelete.set(false);
    this.themeEditorSeed.set(seed);
  }

  /** Closes the theme editor and cancels any pending delete confirmation. */
  closeThemeEditor() {
    if (this.themeEditorSeed() === null && !this.themeEditorConfirmDelete()) {
      return;
    }
    this.themeEditorConfirmDelete.set(false);
    this.themeEditorSeed.set(null);
  }

  /** Pops the mobile settings detail back to the group list. */
  closeSettingsGroup() {
    if (this.settingsGroup() === "") return;
    this.settingsGroup.set("");
  }

  /** Switches the host library between its host and key scopes. */
  setHostsTab(tab: HostsTab) {
    if (this.disposed || this.view() !== "hosts") return;
    if (this.hostsTab() === tab) return;
    this.closeHostsPush();
    if (this.keyLibraryReturn() !== null) this.keyLibraryReturn.set(null);
    this.hostsTab.set(tab);
  }

  /** Pushes the host edit page (null = new host) inside the host library. */
  openHostEdit(hostId: string | null, draft: HostEditDraft | null = null) {
    if (this.disposed || this.view() !== "hosts") return;
    this.keygenOpen.set(false);
    this.importKeyOpen.set(false);
    this.agentKeysOpen.set(false);
    this.keyDetail.set("");
    this.hostImportOpen.set(false);
    this.identityEdit.set(null);
    if (this.keyLibraryReturn() !== null) this.keyLibraryReturn.set(null);
    if (
      this.hostEdit()?.hostId === hostId &&
      this.hostEdit()?.draft === undefined &&
      draft === null
    ) {
      return;
    }
    this.hostEdit.set(
      draft === null ? { hostId } : { hostId, draft: { ...draft } },
    );
  }

  /** Pops the host edit page. */
  closeHostEdit() {
    if (this.hostEdit() === null) return;
    this.hostEdit.set(null);
  }

  /**
   * Jumps from the host edit page to the key library while keeping the
   * form draft. `keys` returns to the restored draft; `agents` opens the
   * ssh-agent key reference page.
   */
  openKeyLibraryFromHostEdit(
    hostId: string | null,
    draft: HostEditDraft,
    target: "keys" | "agents",
  ) {
    if (this.disposed || this.view() !== "hosts") return;
    this.hostEdit.set(null);
    this.hostImportOpen.set(false);
    this.identityEdit.set(null);
    this.keyDetail.set("");
    this.keygenOpen.set(false);
    this.importKeyOpen.set(false);
    this.agentKeysOpen.set(false);
    this.keyLibraryReturn.set({ hostId, draft: { ...draft }, target });
    if (target === "agents") {
      this.agentKeysOpen.set(true);
      return;
    }
    this.hostsTab.set("keys");
  }

  /** Returns from the key-library jump to the host edit page with its draft. */
  returnToHostEdit() {
    const saved = this.keyLibraryReturn();
    if (saved === null) return;
    this.keyLibraryReturn.set(null);
    this.keygenOpen.set(false);
    this.importKeyOpen.set(false);
    this.agentKeysOpen.set(false);
    this.keyDetail.set("");
    this.hostImportOpen.set(false);
    this.identityEdit.set(null);
    this.hostsTab.set("hosts");
    this.hostEdit.set({ hostId: saved.hostId, draft: { ...saved.draft } });
  }

  /** Pushes the key generation page inside the key library. */
  openKeygen() {
    if (this.disposed || this.view() !== "hosts") return;
    this.importKeyOpen.set(false);
    this.agentKeysOpen.set(false);
    this.keyDetail.set("");
    this.hostEdit.set(null);
    this.hostImportOpen.set(false);
    this.identityEdit.set(null);
    if (!this.keygenOpen()) this.keygenOpen.set(true);
  }

  /** Pops the key generation page. */
  closeKeygen() {
    if (!this.keygenOpen()) return;
    this.keygenOpen.set(false);
  }

  /** Pushes the ssh-agent key reference page inside the key library. */
  openAgentKeys() {
    if (this.disposed || this.view() !== "hosts") return;
    this.keygenOpen.set(false);
    this.importKeyOpen.set(false);
    this.keyDetail.set("");
    this.hostEdit.set(null);
    this.hostImportOpen.set(false);
    this.identityEdit.set(null);
    if (!this.agentKeysOpen()) this.agentKeysOpen.set(true);
  }

  /** Pops the ssh-agent key reference page. */
  closeAgentKeys() {
    if (!this.agentKeysOpen()) return;
    this.agentKeysOpen.set(false);
  }

  /** Pushes the single key-file import page inside the key library. */
  openImportKey() {
    if (this.disposed || this.view() !== "hosts") return;
    this.keygenOpen.set(false);
    this.agentKeysOpen.set(false);
    this.keyDetail.set("");
    this.hostEdit.set(null);
    this.hostImportOpen.set(false);
    this.identityEdit.set(null);
    if (!this.importKeyOpen()) this.importKeyOpen.set(true);
  }

  /** Pops the key-file import page. */
  closeImportKey() {
    if (!this.importKeyOpen()) return;
    this.importKeyOpen.set(false);
  }

  /** Pushes the key detail page for `keyId`. */
  openKeyDetail(keyId: string) {
    if (this.disposed || this.view() !== "hosts") return;
    this.keygenOpen.set(false);
    this.importKeyOpen.set(false);
    this.agentKeysOpen.set(false);
    this.hostEdit.set(null);
    this.hostImportOpen.set(false);
    this.identityEdit.set(null);
    if (this.keyDetail() === keyId) return;
    this.keyDetail.set(keyId);
  }

  /** Pops the key detail page. */
  closeKeyDetail() {
    if (this.keyDetail() === "") return;
    this.keyDetail.set("");
  }

  /** Pushes the host import preview page inside the host library. */
  openHostImport() {
    if (this.disposed || this.view() !== "hosts") return;
    this.keygenOpen.set(false);
    this.importKeyOpen.set(false);
    this.agentKeysOpen.set(false);
    this.keyDetail.set("");
    this.hostEdit.set(null);
    this.identityEdit.set(null);
    if (!this.hostImportOpen()) this.hostImportOpen.set(true);
  }

  /** Pops the host import preview page. */
  closeHostImport() {
    if (!this.hostImportOpen()) return;
    this.hostImportOpen.set(false);
  }

  /** Pushes the identity edit page (null = new identity) in the key library. */
  openIdentityEdit(identityId: string | null) {
    if (this.disposed || this.view() !== "hosts") return;
    this.keygenOpen.set(false);
    this.importKeyOpen.set(false);
    this.agentKeysOpen.set(false);
    this.keyDetail.set("");
    this.hostEdit.set(null);
    this.hostImportOpen.set(false);
    if (this.identityEdit()?.identityId === identityId) return;
    this.identityEdit.set({ identityId });
  }

  /** Pops the identity edit page. */
  closeIdentityEdit() {
    if (this.identityEdit() === null) return;
    this.identityEdit.set(null);
  }

  /** Pops the topmost host library push page; false at the library root. */
  closeHostsPush(): boolean {
    if (this.identityEdit() !== null) {
      this.identityEdit.set(null);
      return true;
    }
    if (this.hostImportOpen()) {
      this.hostImportOpen.set(false);
      return true;
    }
    if (this.keygenOpen()) {
      this.keygenOpen.set(false);
      return true;
    }
    if (this.importKeyOpen()) {
      this.importKeyOpen.set(false);
      return true;
    }
    if (this.agentKeysOpen()) {
      this.agentKeysOpen.set(false);
      return true;
    }
    if (this.keyDetail() !== "") {
      this.keyDetail.set("");
      return true;
    }
    if (this.hostEdit() !== null) {
      this.hostEdit.set(null);
      return true;
    }
    return false;
  }

  /**
   * Pushes the mobile key set editor (design spec §7.6): from the touch key
   * bar's long press (`terminal`) or the settings › terminal › key set row.
   */
  openKeybarEditor(origin: "terminal" | "settings" = "terminal"): boolean {
    if (this.disposed) return false;
    if (
      this.modalOpen() ||
      this.pasteConfirmPanel() !== ""
    ) {
      return false;
    }
    if (origin === "terminal" && this.view() !== "terminal") return false;
    if (origin === "settings" && this.view() !== "settings") return false;
    this.keybarEditorOrigin.set(origin);
    if (!this.keybarEditorOpen()) this.keybarEditorOpen.set(true);
    return true;
  }

  /** Pops the key set editor back to its origin view. */
  closeKeybarEditor() {
    if (!this.keybarEditorOpen()) return;
    this.keybarEditorOpen.set(false);
  }

  /**
   * Mobile Tab Bar press (design spec §7.6): switching destinations works on
   * a single tap; double-tapping the active destination pops its push stack
   * by one level. Keyboard/AT activation (clickCount 0) pops to its root.
   */
  handleTabPress(view: AppView, clickCount = 1): boolean {
    if (this.disposed) return false;
    if (this.view() !== view) return this.setView(view);
    if (clickCount >= 2) return this.popPushView();
    if (clickCount === 0) return this.setView(view);
    return true;
  }

  /**
   * Pops the topmost mobile push view (Android back / edge swipe / double
   * Tab). Returns false when no push view is open so the platform can exit.
   */
  popPushView(): boolean {
    if (this.disposed) return false;
    if (this.themeEditorSeed() !== null) {
      if (this.themeEditorConfirmDelete()) {
        this.themeEditorConfirmDelete.set(false);
      } else {
        this.closeThemeEditor();
      }
      return true;
    }
    if (this.keybarEditorOpen()) {
      this.keybarEditorOpen.set(false);
      return true;
    }
    if (this.blockDetail() !== null) {
      this.blockDetail.set(null);
      return true;
    }
    if (this.trustRulesOpen()) {
      this.trustRulesOpen.set(false);
      return true;
    }
    if (this.settingsGroup() !== "") {
      this.settingsGroup.set("");
      return true;
    }
    if (this.closeHostsPush()) return true;
    return false;
  }

  /**
   * Mobile system back: closes the topmost transient UI in the order a user
   * sees it (confirmations and overlays first, then push views). Returns
   * false at the root so Android exits the app.
   */
  handleBack(): boolean {
    if (this.disposed) return false;
    if (this.hostCredentialRequest() !== null) {
      // Android back on a credential prompt cancels the connection.
      this.dismissHostCredential();
      return true;
    }
    if (this.hostKeyRequest() !== null) {
      // Android back on a host-key prompt rejects it (never connects).
      this.dismissHostKey();
      return true;
    }
    if (this.ruleApprovalRequest() !== null) {
      // Android back on a rule request denies it (never writes the allowlist).
      this.dismissRuleApproval();
      return true;
    }
    if (this.terminalWriteRequest() !== null) {
      // Android back on a terminal write request denies it (never writes input).
      this.dismissTerminalWrite();
      return true;
    }
    if (this.sessionCloseRequest() !== null) {
      // Android back on a session close request denies it (never closes).
      this.dismissSessionClose();
      return true;
    }
    if (this.blockDeleteRequest() !== null) {
      // Android back on a block delete request denies it (never deletes).
      this.dismissBlockDelete();
      return true;
    }
    if (this.aiExplainRequest() !== null) {
      // Android back on an AI explanation request denies it or cancels any in-flight call.
      this.dismissAiExplain();
      return true;
    }
    if (this.transportRuleRequest() !== null) {
      // Android back on a tunnel rule request denies it (never saves the rule).
      this.dismissTransportRule();
      return true;
    }
    if (this.hasGlobalApproval()) {
      // Android back on a pending approval denies it (never executes).
      this.dismissApproval();
      return true;
    }
    if (this.themeEditorSeed() !== null) {
      // Android back closes the theme editor (cancelling an inline delete
      // confirmation first) without popping the settings push view.
      if (this.themeEditorConfirmDelete()) {
        this.themeEditorConfirmDelete.set(false);
      } else {
        this.closeThemeEditor();
      }
      return true;
    }
    if (this.pasteConfirmPanel() !== "") {
      this.cancelPaste();
      return true;
    }
    // Tunnel rule forms and SFTP conflicts sit above the local close
    // confirmation (zIndex 22 vs 20), so back dismisses them first.
    const tunnel = this.activeTunnel();
    if (tunnel !== null && tunnel.formOpen()) {
      tunnel.closeRuleForm();
      return true;
    }
    const sftp = this.activeSftp();
    if (sftp !== null && sftp.conflict() !== null) {
      void sftp.skipConflict();
      return true;
    }
    if (this.closeConfirmRequest() !== null) {
      // Android back on the close confirmation keeps the session open.
      this.dismissCloseConfirm();
      return true;
    }
    if (this.paletteOpen()) {
      this.closePalette();
      return true;
    }
    if (this.searchPanel() !== "") {
      this.closeSearch();
      return true;
    }
    if (this.blocksPanel() !== "") {
      this.closeBlocksPanel();
      return true;
    }
    if (this.agentRadarOpen()) {
      this.agentRadarOpen.set(false);
      return true;
    }
    if (this.popPushView()) {
      if (this.view() === "terminal") this.scheduleRefocus(this.focusedPanel());
      return true;
    }
    return false;
  }

  /** Steps the terminal font size by `delta` pixels for pinch zoom. */
  stepTerminalFont(delta: number): boolean {
    if (this.disposed || !Number.isInteger(delta) || delta === 0) return false;
    const next = Math.max(
      TERMINAL_FONT_STEP_MIN,
      Math.min(TERMINAL_FONT_STEP_MAX, this.terminalFontStep() + delta),
    );
    if (next === this.terminalFontStep()) return false;
    this.terminalFontStep.set(next);
    return true;
  }

  /**
   * Applies a two-finger pinch: one font step per gesture when the scale
   * leaves the dead zone (1.15 up, 0.85 down).
   */
  pinchTerminal(scale: number): boolean {
    if (!Number.isFinite(scale)) return false;
    if (scale >= 1.15) return this.stepTerminalFont(1);
    if (scale <= 0.85) return this.stepTerminalFont(-1);
    return false;
  }

  /** Persists the edited key set through the configured settings writer. */
  saveKeybar(keybar: KeybarConfig): Promise<ConfigSaveResult> {
    if (this.disposed) {
      return Promise.resolve({ ok: false, error: "workspace disposed" });
    }
    return this.keybarSave(keybar);
  }

  /** Persists a settings-page field edit through the configured writer. */
  saveConfig(patch: ConfigPatch): Promise<ConfigSaveResult> {
    if (this.disposed) {
      return Promise.resolve({ ok: false, error: "workspace disposed" });
    }
    return this.configSave(patch);
  }

  paneCount(): number {
    const layout = this.layout();
    return layout === null ? 0 : groupCount(layout);
  }

  /** Panels showing the same session as `panelId`, including its own. */
  sessionPaneCount(panelId: string): number {
    const layout = this.layout();
    const sessionId = this.panelSessions.get(panelId);
    if (layout === null || sessionId === undefined) return 1;
    let count = 0;
    for (const panel of allPanels(layout)) {
      if (this.panelSessions.get(panel) === sessionId) count += 1;
    }
    return count;
  }

  /** Tabs in the focused panel's group (for Alt+1..9 and Ctrl+Tab). */
  focusedTabCount(): number {
    const layout = this.layout();
    if (layout === null) return 0;
    const group = findGroup(layout.center, this.focusedPanel());
    return group === null ? 0 : group.panels.length;
  }

  /**
   * Opens a new terminal session as a tab in `anchorPanel`'s group. Returns
   * the new session id, or null when the workspace is busy/disposed.
   */
  newTab(anchorPanel?: string): string | null {
    if (this.disposed || this.modalOpen()) {
      return null;
    }
    const sessionId = this.createSession();
    if (!this.addTab(sessionId, "terminal", anchorPanel, false)) {
      const session = this.sessions.get(sessionId);
      if (session !== undefined) {
        this.sessions.delete(sessionId);
        this.sessionHistoryKeys.delete(sessionId);
        session.dispose();
        this.plugins.kernel.emit("session.disconnect", { session: sessionId });
      }
      return null;
    }
    return sessionId;
  }

  /**
   * Inserts a tab for an already-created session and its panel mapping,
   * clears transient overlays, focuses the new panel and (optionally)
   * returns to the terminal view. A failed layout edit forgets the panel so
   * nothing leaks; returns false in that case.
   */
  private addTab(
    sessionId: string,
    kind: SessionType,
    anchorPanel: string | undefined,
    switchToTerminal: boolean,
  ): boolean {
    if (this.disposed || this.modalOpen()) {
      return false;
    }
    const layout = this.layout();
    if (layout === null) return false;
    const focused = this.focusedPanel();
    const target =
      anchorPanel !== undefined && findGroup(layout.center, anchorPanel) !== null
        ? anchorPanel
        : findGroup(layout.center, focused) !== null
          ? focused
          : firstPanel(layout);
    if (target === null) return false;
    const panelId = this.mintPanelId();
    this.panelSessions.set(panelId, sessionId);
    this.panelKinds.set(panelId, kind);
    const next = insertTab(layout, target, panelId);
    if (next === layout) {
      this.forgetPanel(panelId);
      return false;
    }
    this.layout.set(next);
    if (this.searchPanel() !== "" && this.searchPanel() !== panelId) {
      this.closeSearch(false);
    }
    if (this.blocksPanel() !== "" && this.blocksPanel() !== panelId) {
      this.closeBlocksPanel(false);
    }
    if (this.pasteConfirmPanel() !== "" && this.pasteConfirmPanel() !== panelId) {
      this.cancelPaste(false);
    }
    if (this.paletteOpen()) this.closePalette(false);
    this.closePushViews();
    this.resetGhost();
    this.focusedPanel.set(panelId);
    if (switchToTerminal) this.view.set("terminal");
    return true;
  }

  /** Drops one panel from the layout and disposes it when nothing else uses it. */
  private removePanelNow(panelId: string): void {
    const layout = this.layout();
    if (layout === null) return;
    if (this.panelSessions.get(panelId) === undefined) return;
    const focusedWasClosed = this.focusedPanel() === panelId;
    const nextActive = nextActiveAfterRemoval(layout, panelId);
    const next = removePanel(layout, panelId);
    this.forgetPanel(panelId);
    if (next === null || allPanels(next).length === 0) {
      const sessionId = this.createSession();
      const freshPanel = this.mintPanelId();
      this.panelSessions.set(freshPanel, sessionId);
      this.panelKinds.set(freshPanel, "terminal");
      this.layout.set({
        center: { type: "tabs", panels: [freshPanel], activeIndex: 0 },
      });
      if (this.searchPanel() !== "" && this.searchPanel() !== freshPanel) {
        this.closeSearch(false);
      }
      if (this.blocksPanel() !== "" && this.blocksPanel() !== freshPanel) {
        this.closeBlocksPanel(false);
      }
      if (this.pasteConfirmPanel() !== "" && this.pasteConfirmPanel() !== freshPanel) {
        this.cancelPaste(false);
      }
      this.closePushViews();
      this.focusedPanel.set(freshPanel);
      return;
    }
    this.layout.set(next);
    const currentFocus = this.focusedPanel();
    if (focusedWasClosed || !allPanels(next).includes(currentFocus)) {
      const fallback =
        nextActive !== null && this.panelSessions.has(nextActive)
          ? nextActive
          : firstPanel(next);
      if (fallback !== null) this.focusPanel(fallback);
    }
  }

  /**
   * Disconnects and closes every tunnel tab opened for `hostId` (used when
   * the host is deleted so its live forwards do not keep running). Bypasses
   * the global-approval guard like `dispose` does: a deleted host must not
   * keep forwarding; a pending approval is left untouched.
   */
  closeTunnelsForHost(hostId: string): void {
    if (this.disposed) return;
    const panelIds: string[] = [];
    for (const [panelId, sessionId] of this.panelSessions) {
      if (this.panelKinds.get(panelId) !== "tunnel") continue;
      const tunnel = this.tunnels.get(sessionId);
      if (tunnel !== undefined && tunnel.hostId === hostId) {
        panelIds.push(panelId);
      }
    }
    for (const panelId of panelIds) {
      const tunnel = this.tunnelForPanel(panelId);
      if (tunnel !== undefined) void tunnel.disconnect();
      this.removePanelNow(panelId);
    }
  }

  /** Disconnects and closes every SFTP tab opened for `hostId`. */
  closeSftsForHost(hostId: string): void {
    if (this.disposed) return;
    const panelIds: string[] = [];
    for (const [panelId, sessionId] of this.panelSessions) {
      if (this.panelKinds.get(panelId) !== "sftp") continue;
      const sftp = this.sftps.get(sessionId);
      if (sftp !== undefined && sftp.hostId === hostId) {
        panelIds.push(panelId);
      }
    }
    for (const panelId of panelIds) {
      const sftp = this.sftpForPanel(panelId);
      if (sftp !== undefined) void sftp.disconnect();
      this.removePanelNow(panelId);
    }
  }

  /**
   * Opens a new tab of `type` (design spec §4 type menu): terminal creates a
   * session, SFTP opens an empty guide tab (connect from the host library),
   * RDP opens an honest placeholder panel, and tunnel needs an active
   * connection (use `connectHostTunnel` from the host library). Returns true
   * when a tab was added.
   */
  newSession(type: SessionType, anchorPanel?: string): boolean {
    if (type === "terminal") {
      const before = this.layout();
      this.newTab(anchorPanel);
      return this.layout() !== before;
    }
    if (type === "tunnel") return false;
    if (this.disposed || this.modalOpen()) {
      return false;
    }
    if (type === "sftp") {
      // The SFTP tab shows a connect guide until a host session is opened.
      return this.addTab(`p${++this.sessionSeq}`, "sftp", anchorPanel, false);
    }
    if (!this.sessionTypeAvailable(type)) return false;
    return this.openPlaceholderTab("rdp", anchorPanel);
  }

  /** Opens an RDP placeholder tab; the panel is honest that it is not wired. */
  private openPlaceholderTab(type: "rdp", anchorPanel?: string): boolean {
    return this.addTab(`p${++this.sessionSeq}`, type, anchorPanel, false);
  }

  /**
   * Splits `anchorPanel`'s group, putting a new pane on its right or below.
   * With `mirror`, the new pane shows the same session; otherwise a new
   * session starts. At the pane limit this is a no-op.
   */
  split(
    anchorPanel: string | undefined,
    direction: SplitDirection,
    mirror: boolean,
  ) {
    if (this.disposed || this.modalOpen()) {
      return;
    }
    const layout = this.layout();
    if (layout === null) return;
    const anchor =
      anchorPanel !== undefined && findGroup(layout.center, anchorPanel) !== null
        ? anchorPanel
        : this.focusedPanel();
    const anchorSession = this.panelSessions.get(anchor);
    if (anchorSession === undefined || findGroup(layout.center, anchor) === null) {
      return;
    }
    if (groupCount(layout) >= MAX_PANES) return;
    let sessionId: string;
    if (mirror) {
      sessionId = anchorSession;
    } else {
      // A new pane with its own session; check the layout edit first so a
      // failed edit cannot leak an unstarted session.
      sessionId = this.createSession();
    }
    const panelId = this.mintPanelId();
    this.panelSessions.set(panelId, sessionId);
    this.panelKinds.set(
      panelId,
      mirror ? this.panelSessionType(anchor) : "terminal",
    );
    const next = splitPanel(layout, anchor, panelId, direction);
    if (next === layout) {
      this.forgetPanel(panelId);
      return;
    }
    this.layout.set(next);
    if (this.searchPanel() !== "" && this.searchPanel() !== panelId) {
      this.closeSearch(false);
    }
    if (this.blocksPanel() !== "" && this.blocksPanel() !== panelId) {
      this.closeBlocksPanel(false);
    }
    if (this.pasteConfirmPanel() !== "" && this.pasteConfirmPanel() !== panelId) {
      this.cancelPaste(false);
    }
    if (this.paletteOpen()) this.closePalette(false);
    this.closePushViews();
    this.resetGhost();
    this.focusedPanel.set(panelId);
  }

  /** Closes one tab; the last panel spawns a fresh session so the app stays usable. */
  closePanel(panelId: string) {
    if (this.disposed || this.modalOpen()) {
      return;
    }
    if (this.requestTerminalClose(panelId)) return;
    this.removePanelNow(panelId);
  }

  /**
   * Opens the local close confirmation when `panelId` is the last panel of a
   * running terminal session with active work (foreground child, running
   * block or a working program status). Returns true when the confirmation
   * was opened instead of closing; non-terminal panels, shared sessions with
   * other panels still showing them, and idle sessions close immediately.
   */
  private requestTerminalClose(panelId: string): boolean {
    const session = this.sessionFor(panelId);
    if (session === undefined || this.panelSessionType(panelId) !== "terminal") {
      return false;
    }
    if (this.sessionPaneCount(panelId) > 1) return false;
    const reason = session.closeActivity();
    if (reason === null) return false;
    const label = sanitizeInlineText(session.title().trim());
    const newest =
      session.blockState() === "running" ? session.recentBlocks(1)[0] : undefined;
    const cleanCommand =
      newest === undefined ? "" : sanitizeInlineText(newest.command);
    const command = clipTextEnd(cleanCommand, 120);
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
    if (this.pasteConfirmPanel() !== "") this.cancelPaste(false);
    // Tunnel rule forms and SFTP conflicts sit above the confirmation
    // (zIndex 22); dismiss them so two modal surfaces never stack.
    const tunnel = this.activeTunnel();
    if (tunnel !== null && tunnel.formOpen()) tunnel.closeRuleForm();
    const sftp = this.activeSftp();
    if (sftp !== null && sftp.conflict() !== null) void sftp.skipConflict();
    if (this.paletteOpen()) this.closePalette(false);
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.closePushViews();
    this.resetGhost();
    this.closeConfirmRequest.set({
      panelId,
      sessionId: session.id,
      sessionLabel: label,
      reason,
      command,
      commandTruncated: cleanCommand.length > command.length,
      requestedAt: Date.now(),
    });
    return true;
  }

  /**
   * Records the user's choice for the close confirmation overlay. Deny / Esc
   * / back only closes the overlay; allow closes the panel directly without
   * asking again (the user just confirmed).
   */
  resolveCloseConfirm(decision: "allow" | "deny"): boolean {
    const request = this.closeConfirmRequest();
    if (request === null) return false;
    this.closeConfirmRequest.set(null);
    if (this.disposed) return false;
    if (this.panelSessions.get(request.panelId) === undefined) return false;
    if (decision === "allow") {
      const layout = this.layout();
      const available =
        this.sessions.has(request.sessionId) &&
        this.panelSessions.get(request.panelId) === request.sessionId &&
        layout !== null &&
        allPanels(layout).includes(request.panelId);
      if (!available) return false;
      this.removePanelNow(request.panelId);
      return true;
    }
    this.scheduleRefocus(request.panelId);
    return true;
  }

  /** Esc / back / dismiss of the close confirmation keeps the session. */
  dismissCloseConfirm() {
    this.resolveCloseConfirm("deny");
  }

  /**
   * Ctrl+W: closes the focused pane by merging its tabs into the neighbor;
   * with one pane it closes the focused tab instead (session-tab close).
   */
  closeFocusedPane() {
    this.closePane(this.focusedPanel());
  }

  /**
   * Closes the pane holding `panelId`: with several panes its tabs merge
   * into the neighbor (sessions survive); with one pane it closes that tab.
   */
  closePane(panelId: string) {
    if (this.disposed || this.modalOpen()) {
      return;
    }
    const layout = this.layout();
    if (layout === null) return;
    const closingGroup = findGroup(layout.center, panelId);
    if (closingGroup === null) return;
    if (groupCount(layout) <= 1) {
      this.closePanel(panelId);
      return;
    }
    const merged = mergeGroupIntoNeighbor(layout, panelId);
    if (merged === null) return;
    const currentFocus = this.focusedPanel();
    const focusInClosed = closingGroup.panels.includes(currentFocus);
    if (focusInClosed || !allPanels(merged.layout).includes(currentFocus)) {
      this.layout.set(merged.layout);
      const fallback =
        merged.activePanel !== null && this.panelSessions.has(merged.activePanel)
          ? merged.activePanel
          : firstPanel(merged.layout);
      if (fallback !== null) this.focusPanel(fallback);
      return;
    }
    // Closing a non-focused pane keeps focus on its pane: make the focused
    // tab active again in the merged group (the merge activates the closed
    // pane's tab for the focused-close case).
    const preserved = selectPanelInLayout(merged.layout, currentFocus);
    this.layout.set(preserved);
  }

  /** Makes `panelId` its group's active tab and the focused pane. */
  selectPanel(panelId: string) {
    if (this.disposed || this.modalOpen()) {
      return;
    }
    const layout = this.layout();
    if (layout === null || findGroup(layout.center, panelId) === null) return;
    const next = selectPanelInLayout(layout, panelId);
    if (next !== layout) this.layout.set(next);
    this.focusPanel(panelId);
  }

  /** Alt+1..9: switches to 0-based tab `index` in the focused pane. */
  selectTabIndex(index: number) {
    if (this.disposed || this.modalOpen()) {
      return;
    }
    const layout = this.layout();
    if (layout === null) return;
    const group = findGroup(layout.center, this.focusedPanel());
    if (group === null) return;
    const panelId = group.panels[index];
    if (panelId === undefined) return;
    this.selectPanel(panelId);
  }

  /** Ctrl+Tab: cycles the focused pane's tabs. */
  cycleTab(delta: 1 | -1) {
    if (this.disposed || this.modalOpen()) {
      return;
    }
    const layout = this.layout();
    if (layout === null) return;
    const group = findGroup(layout.center, this.focusedPanel());
    if (group === null || group.panels.length < 2) return;
    const active = Math.min(
      Math.max(group.activeIndex ?? 0, 0),
      group.panels.length - 1,
    );
    const next = (active + delta + group.panels.length) % group.panels.length;
    const panelId = group.panels[next];
    if (panelId !== undefined) this.selectPanel(panelId);
  }

  /** Alt+arrows: moves focus to the active panel of the pane in `direction`. */
  focusPane(direction: PaneDirection) {
    if (this.disposed || this.modalOpen()) {
      return;
    }
    const layout = this.layout();
    if (layout === null || groupCount(layout) <= 1) return;
    const target = focusDirection(layout, this.focusedPanel(), direction);
    if (target === null) return;
    this.focusPanel(target);
  }

  /** Focuses a pane's active panel without changing the tab layout. */
  focusPanel(panelId: string) {
    if (this.disposed || this.modalOpen()) {
      return;
    }
    if (!this.panelSessions.has(panelId)) return;
    if (this.searchPanel() !== "" && this.searchPanel() !== panelId) {
      this.closeSearch(false);
    }
    if (this.blocksPanel() !== "" && this.blocksPanel() !== panelId) {
      this.closeBlocksPanel(false);
    }
    if (this.pasteConfirmPanel() !== "" && this.pasteConfirmPanel() !== panelId) {
      this.cancelPaste(false);
    }
    if (this.blockDetail() !== null && this.blockDetail()?.panelId !== panelId) {
      this.blockDetail.set(null);
    }
    if (this.focusedPanel() !== panelId) {
      this.focusedPanel.set(panelId);
      this.resetGhost();
      this.sessionFor(panelId)?.markProgramSeen();
    }
    // While search is open on this pane its input owns the keyboard focus.
    if (this.searchPanel() === panelId) return;
    this.sessionFor(panelId)?.focus(panelId);
  }

  /** Ctrl+F: opens scrollback search on the focused pane. */
  openSearch() {
    if (this.disposed) return;
    if (this.modalOpen()) return;
    const panel = this.focusedPanel();
    if (!this.panelSessions.has(panel)) return;
    if (this.sessionFor(panel) === undefined) return;
    if (this.searchPanel() === panel) {
      this.searchFocusTick.update((tick) => tick + 1);
      this.refreshSearch();
      return;
    }
    if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
    if (this.pasteConfirmPanel() !== "") this.cancelPaste(false);
    if (this.paletteOpen()) this.closePalette(false);
    this.closePushViews();
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.searchPanel.set(panel);
    this.searchQuery.set("");
    this.searchCaseSensitive.set(false);
    this.searchRegex.set(false);
    this.clearSearchResults();
    this.searchFocusTick.update((tick) => tick + 1);
  }

  /** Toggles the command-block drawer on `panelId` (default: focused pane). */
  toggleBlocksPanel(panelId?: string) {
    if (this.disposed) return;
    if (this.modalOpen()) return;
    const panel = panelId ?? this.focusedPanel();
    if (!this.panelSessions.has(panel)) return;
    if (this.sessionFor(panel) === undefined) return;
    if (this.blocksPanel() === panel) {
      this.closeBlocksPanel();
      return;
    }
    if (this.focusedPanel() !== panel) this.focusPanel(panel);
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.pasteConfirmPanel() !== "") this.cancelPaste(false);
    if (this.paletteOpen()) this.closePalette(false);
    this.closePushViews();
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.blocksPanel.set(panel);
  }

  /** Closes the block drawer; Esc/close returns keyboard focus to the terminal. */
  closeBlocksPanel(returnFocus = true) {
    if (this.blocksPanel() === "") return;
    const panel = this.blocksPanel();
    this.blocksPanel.set("");
    if (
      returnFocus &&
      !this.disposed &&
      this.searchPanel() !== panel &&
      this.pasteConfirmPanel() !== panel
    ) {
      this.sessionFor(panel)?.focus(panel);
    }
  }

  /** Copies text to the clipboard (block actions); failures are ignored. */
  copyText(text: string) {
    if (text.length === 0) return;
    void Clipboard.writeText(text).catch(() => {});
  }

  // ---- Agent pane and activity radar (M4 feature 21) ----

  sessionById(sessionId: string): TerminalSession | undefined {
    return this.sessions.get(sessionId);
  }

  /**
   * Whether a global approval overlay is pending. It blocks workspace
   * navigation and terminal input; an inline agent-pane approval does not
   * (the pane card is local and non-modal).
   */
  hasGlobalApproval(): boolean {
    const request = this.approvalRequest();
    return (
      (request !== null && request.surface === "global") ||
      this.ruleApprovalRequest() !== null ||
      this.terminalWriteRequest() !== null ||
      this.sessionCloseRequest() !== null ||
      this.blockDeleteRequest() !== null ||
      this.aiExplainRequest() !== null ||
      this.transportRuleRequest() !== null ||
      this.hostKeyRequest() !== null ||
      this.hostCredentialRequest() !== null
    );
  }

  /** Whether a modal confirmation (global approval or local close prompt) owns the screen. */
  private modalOpen(): boolean {
    return (
      this.hasGlobalApproval() ||
      this.closeConfirmRequest() !== null ||
      this.themeEditorSeed() !== null
    );
  }

  /** Any modal/push surface that a global trust prompt must not stack over. */
  private transientHostOverlayOpen(): boolean {
    return (
      this.modalOpen() ||
      this.themeEditorSeed() !== null ||
      this.approvalRequest() !== null ||
      this.pasteConfirmPanel() !== "" ||
      this.searchPanel() !== "" ||
      this.paletteOpen() ||
      this.trustRulesOpen() ||
      this.blockDetail() !== null ||
      this.keybarEditorOpen() ||
      this.activeTunnel()?.formOpen() === true ||
      (this.activeSftp()?.conflict() ?? null) !== null
    );
  }

  /** Pending approval tied to `sessionId`'s agent, if any. */
  agentPendingFor(sessionId: string): ApprovalRequest | null {
    const request = this.approvalRequest();
    return request !== null && request.agentSessionId === sessionId
      ? request
      : null;
  }

  private panelForSession(sessionId: string): string | null {
    const focused = this.focusedPanel();
    if (this.panelSessions.get(focused) === sessionId) return focused;
    const layout = this.layout();
    if (layout !== null) {
      for (const panel of allPanels(layout)) {
        if (this.panelSessions.get(panel) === sessionId) return panel;
      }
    }
    for (const [panel, sid] of this.panelSessions) {
      if (sid === sessionId) return panel;
    }
    return null;
  }

  /** Opens the agent pane for `panelId` (default: focused pane). */
  openAgentPane(panelId?: string): boolean {
    if (this.disposed || this.modalOpen()) {
      return false;
    }
    if (
      this.pasteConfirmPanel() !== "" ||
      this.trustRulesOpen() ||
      this.blockDetail() !== null
    ) {
      return false;
    }
    const panel = panelId ?? this.focusedPanel();
    const session = this.sessionFor(panel);
    if (session === undefined) return false;
    if (this.paletteOpen()) this.closePalette(false);
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    if (!session.agentPaneOpen()) session.agentPaneOpen.set(true);
    return true;
  }

  /** Closes an agent pane; a pending inline approval escalates to the overlay. */
  closeAgentPane(sessionId?: string) {
    if (
      this.disposed ||
      this.modalOpen() ||
      this.pasteConfirmPanel() !== "" ||
      this.trustRulesOpen() ||
      this.blockDetail() !== null
    ) {
      return;
    }
    const session =
      sessionId !== undefined
        ? this.sessions.get(sessionId)
        : (this.activeSession() ?? undefined);
    if (session === undefined) return;
    this.escalateInlineApproval(session.id);
    if (session.agentPaneOpen()) session.agentPaneOpen.set(false);
    this.scheduleRefocus(this.focusedPanel());
  }

  /** Ctrl+Shift+A: toggles an agent pane (default: the focused pane). */
  toggleAgentPane(panelId?: string) {
    const panel = panelId ?? this.focusedPanel();
    const session = this.sessionFor(panel);
    if (session === undefined) return;
    if (session.agentPaneOpen()) this.closeAgentPane(session.id);
    else this.openAgentPane(panel);
  }

  private escalateInlineApproval(sessionId: string) {
    const request = this.approvalRequest();
    if (
      request === null ||
      request.surface !== "inline" ||
      request.agentSessionId !== sessionId
    ) {
      return;
    }
    this.approvalRequest.set({ ...request, surface: "global" });
  }

  /** Switches the pane's hosted CLI preset; refused while an approval is pending. */
  switchAgent(sessionId: string, agentId: AgentId): boolean {
    if (this.disposed) return false;
    const session = this.sessions.get(sessionId);
    if (session === undefined) return false;
    if (this.agentPendingFor(sessionId) !== null) return false;
    session.switchAgent(agentId);
    return true;
  }

  /** Opens the cross-session Agent activity radar (non-modal overlay). */
  openAgentRadar(): boolean {
    if (this.disposed) return false;
    if (
      this.modalOpen() ||
      this.pasteConfirmPanel() !== "" ||
      this.trustRulesOpen() ||
      this.blockDetail() !== null
    ) {
      return false;
    }
    if (this.agentRadarOpen()) return true;
    if (this.paletteOpen()) this.closePalette(false);
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
    this.resetGhost();
    this.agentRadarOpen.set(true);
    return true;
  }

  closeAgentRadar(returnFocus = true) {
    if (!this.agentRadarOpen()) return;
    this.agentRadarOpen.set(false);
    if (returnFocus && !this.disposed) {
      this.scheduleRefocus(this.focusedPanel());
    }
  }

  toggleAgentRadar() {
    if (this.agentRadarOpen()) this.closeAgentRadar();
    else this.openAgentRadar();
  }

  /** Cross-session agent rows for the activity radar, waiting first. */
  agentSummaries(): AgentSummary[] {
    const request = this.approvalRequest();
    // Read layout/focus so added or removed sessions re-evaluate the list.
    this.layout();
    this.focusedPanel();
    const rows: AgentSummary[] = [];
    for (const session of this.sessions.values()) {
      const agent = session.agent();
      const program = session.programSummary();
      const pending =
        request !== null && request.agentSessionId === session.id
          ? request
          : null;
      const open = session.agentPaneOpen();
      const hasProgram = program !== null && program.state !== "idle";
      const agentHasActivity = hasAgentActivity(agent);
      const agentActive = agentHasActivity || pending !== null || open;
      if (!agentActive && !hasProgram) continue;
      const panelId = this.panelForSession(session.id);
      if (panelId === null) continue;
      if (programRowOwns(agent, agentHasActivity, program, pending !== null)) {
        const summary: ProgramSummary = program;
        const appName = summary.app ?? "";
        const action = summary.message ?? summary.title ?? "";
        const awaiting = summary.kind;
        rows.push({
          sessionId: session.id,
          panelId,
          source: "program",
          agentId: agent.agentId,
          agentName: appName.length > 0 ? appName : t("program.unnamed"),
          programApp: appName,
          programKind: awaiting,
          programProgress: summary.progress,
          sessionLabel: session.title().trim(),
          status: summary.status,
          action,
          awaitingCommand: "",
          waiting: summary.status === "waiting-on-user",
          agentPaneOpen: false,
        });
        continue;
      }
      if (!agentActive) continue;
      const status: ProgramStatus =
        pending !== null || agent.awaiting.length > 0
          ? "waiting-on-user"
          : effectiveAgentStatus(agent);
      const awaitingCommand = pending !== null ? pending.command : agent.awaiting;
      rows.push({
        sessionId: session.id,
        panelId,
        source: "agent",
        agentId: agent.agentId,
        agentName: agentLabel(agent.agentId),
        programApp: "",
        programKind: null,
        programProgress: null,
        sessionLabel: session.title().trim(),
        status,
        action: awaitingCommand.length > 0 ? awaitingCommand : agent.action,
        awaitingCommand,
        waiting: status === "waiting-on-user",
        agentPaneOpen: open,
      });
    }
    const order: Record<ProgramStatus, number> = {
      "waiting-on-user": 0,
      working: 1,
      failed: 2,
      finished: 3,
      idle: 4,
    };
    rows.sort((a, b) => order[a.status] - order[b.status]);
    return rows;
  }

  /** Cheap status-bar counts without building or sorting radar rows. */
  agentStatusCounts(): {
    total: number;
    waiting: number;
    waitingAgents: number;
    waitingPrograms: number;
  } {
    const request = this.approvalRequest();
    this.layout();
    this.focusedPanel();
    let total = 0;
    let waiting = 0;
    let waitingAgents = 0;
    let waitingPrograms = 0;
    for (const session of this.sessions.values()) {
      const agent = session.agent();
      const program = session.programSummary();
      const pending =
        request !== null && request.agentSessionId === session.id
          ? request
          : null;
      const open = session.agentPaneOpen();
      const hasProgram = program !== null && program.state !== "idle";
      const agentHasActivity = hasAgentActivity(agent);
      const agentActive = agentHasActivity || pending !== null || open;
      if (!agentActive && !hasProgram) continue;
      if (this.panelForSession(session.id) === null) continue;
      total += 1;
      if (programRowOwns(agent, agentHasActivity, program, pending !== null)) {
        if (program.status === "waiting-on-user") {
          waiting += 1;
          waitingPrograms += 1;
        }
        continue;
      }
      if (!agentActive) continue;
      if (pending !== null || agent.awaiting.length > 0) {
        waiting += 1;
        waitingAgents += 1;
      } else if (effectiveAgentStatus(agent) === "waiting-on-user") {
        waiting += 1;
        waitingAgents += 1;
      }
    }
    return { total, waiting, waitingAgents, waitingPrograms };
  }

  agentWaitingCount(): number {
    return this.agentStatusCounts().waiting;
  }

  /** Radar row press: jump to the session and show its agent pane/approval. */
  jumpToAgent(sessionId: string, openPane = true): boolean {
    if (this.disposed) return false;
    const session = this.sessions.get(sessionId);
    const panelId = this.panelForSession(sessionId);
    if (session === undefined || panelId === null) return false;
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    if (
      this.modalOpen() ||
      this.pasteConfirmPanel() !== ""
    ) {
      return true;
    }
    session.markProgramSeen();
    if (openPane) session.agentPaneOpen.set(true);
    if (this.paletteOpen()) this.closePalette(false);
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
    this.closePushViews();
    this.selectPanel(panelId);
    return true;
  }

  /**
   * Agent pane input: an instruction to the hosted agent goes through the
   * same trust gate as an agent request. Light instructions show an inline
   * card in the pane; dangerous ones open the global approval overlay.
   */
  requestAgentInstruction(sessionId: string, text: string): ApprovalOutcome {
    if (this.disposed || this.approvalRequest() !== null) return "refused";
    const session = this.sessions.get(sessionId);
    if (session === undefined) return "refused";
    const panelId = this.panelForSession(sessionId);
    if (panelId === null) return "refused";
    const trimmed = text.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_RERUN_CONFIRM_CHARS) {
      return "refused";
    }
    const outcome = this.requestApproval(panelId, {
      command: trimmed,
      source: "agent",
      actor: agentLabel(session.agent().agentId),
      origin: "agent",
      task: "",
      inline: true,
      agentSessionId: sessionId,
    });
    if (outcome === "allowed") {
      session.settleAgentAsk("allowed", trimmed);
    }
    return outcome;
  }

  /** Protocol `ask` handler: the agent's command still goes through the gate. */
  private handleAgentAsk(sessionId: string, command: string, inBand: boolean) {
    if (this.disposed) return;
    const session = this.sessions.get(sessionId);
    if (session === undefined) return;
    const panelId = this.panelForSession(sessionId);
    if (panelId === null) {
      session.settleAgentAsk("refused", command);
      return;
    }
    const outcome = this.requestApproval(panelId, {
      command,
      source: "agent",
      actor: agentLabel(session.agent().agentId),
      origin: "agent",
      task: "",
      inline: true,
      agentSessionId: sessionId,
      ...(inBand ? { channel: "in-band" as const } : {}),
    });
    if (outcome === "allowed") {
      session.settleAgentAsk("allowed", command.trim());
    } else if (outcome === "refused") {
      if (inBand) {
        // Keep a trace of refused untrusted in-band asks for audit replay.
        this.recordAudit({
          kind: "deny",
          blockId: session.activePromptBlockId(),
          command: command.trim(),
          decision: "deny",
          source: "agent",
          actor: agentLabel(session.agent().agentId),
          detail: session.title().trim() || "terminal",
          channel: "in-band",
          at: Date.now(),
        });
      }
      session.settleAgentAsk("refused", command);
    }
  }

  private addAgentTokens(count: number) {
    if (this.disposed || !Number.isFinite(count) || count <= 0) return;
    const day = localDayKey(Date.now());
    if (day !== this.tokensDay) {
      this.tokensDay = day;
      this.tokensToday.set(0);
    }
    // Both in-band OSC and host hooks feed this counter; cap the daily total
    // so untrusted output cannot inflate it without bound.
    this.tokensToday.update((total) =>
      Math.min(MAX_AGENT_TOKENS, total + Math.trunc(count)),
    );
  }

  // ---- Trust infrastructure (M4 feature 20) ----

  private loadTrust() {
    if (this.trustPersistence === null) return;
    let rulesText: string | null | Promise<string | null> = null;
    let auditText: string | null | Promise<string | null> = null;
    try {
      rulesText = this.trustPersistence.read("rules.json");
    } catch {
      // A broken or unreadable store falls back to defaults; the next write
      // replaces the file atomically.
      this.trustStorageFailed.set(true);
    }
    try {
      auditText = this.trustPersistence.read("audit.json");
    } catch {
      // Same fallback for the audit log.
      this.trustStorageFailed.set(true);
    }
    if (isPromiseLike(rulesText)) {
      void Promise.resolve(rulesText).then(
        (text) => this.applyLoadedRules(text),
        () => {
          // Read failure keeps the defaults and tells the user.
          this.trustStorageFailed.set(true);
        },
      );
    } else {
      this.applyLoadedRules(rulesText);
    }
    if (isPromiseLike(auditText)) {
      void Promise.resolve(auditText).then(
        (text) => this.applyLoadedAudit(text),
        () => {
          this.trustStorageFailed.set(true);
        },
      );
    } else {
      this.applyLoadedAudit(auditText);
    }
  }

  private subscribeTrust() {
    const persistence = this.trustPersistence;
    if (persistence === null || persistence.subscribe === undefined) return;
    try {
      this.unsubscribeTrust = persistence.subscribe((name, content) => {
        this.applyExternalTrust(name, content);
      });
    } catch {
      this.trustStorageFailed.set(true);
    }
  }

  /** Another tab or window changed or cleared a trust file: apply it. */
  private applyExternalTrust(name: string, content: string | null) {
    if (this.disposed) return;
    if (name === "rules.json") {
      const rules = parseRules(content);
      this.rulesDirty = false;
      this.trustRules.set(rules);
      for (const rule of rules) this.noteRuleId(rule.id);
      this.reconcileRuleApprovalRequest();
    } else if (name === "audit.json") {
      const events = parseAudit(content);
      this.auditDirty = false;
      this.auditEvents.set(events);
      for (const event of events) this.noteAuditId(event.id);
    }
  }

  /**
   * Keeps a pending rule-removal confirmation honest when another tab or
   * window rewrites rules.json: refresh the displayed snapshot and require
   * fresh approval if the target rule changed or vanished.
   */
  private reconcileRuleApprovalRequest() {
    const request = this.ruleApprovalRequest();
    if (
      request === null ||
      request.action !== "remove" ||
      request.ruleId === undefined
    ) {
      return;
    }
    const current = this.trustRules().find((rule) => rule.id === request.ruleId);
    if (current === undefined) {
      this.ruleApprovalRequest.set({ ...request, error: "missing" });
      return;
    }
    if (current.pattern !== request.pattern || current.scope !== request.scope) {
      this.ruleApprovalRequest.set({
        ...request,
        pattern: current.pattern,
        scope: current.scope,
        wide: isWideMatchPattern(current.pattern),
        error: "changed",
      });
    }
  }

  private applyLoadedRules(text: string | null) {
    if (this.disposed) return;
    const rules = parseRules(text);
    if (!this.rulesModified) {
      this.trustRules.set(rules);
      for (const rule of rules) this.noteRuleId(rule.id);
      return;
    }
    // Rules were changed before the async read resolved: keep the user's
    // changes and merge any stored rules that do not conflict (deduped by
    // scope + pattern; a colliding id is renumbered).
    if (rules.length === 0) return;
    const current = this.trustRules();
    const seen = new Set(
      current.map((rule) => `${rule.scope}\u0000${rule.pattern}`),
    );
    const usedIds = new Set(current.map((rule) => rule.id));
    const additions: TrustRule[] = [];
    for (const rule of rules) {
      const key = `${rule.scope}\u0000${rule.pattern}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const copy = usedIds.has(rule.id)
        ? { ...rule, id: this.uniqueRuleId(usedIds) }
        : rule;
      usedIds.add(copy.id);
      additions.push(copy);
    }
    if (additions.length === 0) return;
    const merged = [...additions, ...current];
    this.trustRules.set(merged);
    for (const rule of merged) this.noteRuleId(rule.id);
    this.rulesDirty = true;
    this.scheduleTrustPersist();
  }

  private uniqueRuleId(used: Set<string>): string {
    let max = 0;
    for (const id of used) {
      const match = /^r(\d+)$/.exec(id);
      if (match !== null) max = Math.max(max, Number(match[1]));
    }
    let value = max + 1;
    while (used.has(`r${value}`)) value += 1;
    return `r${value}`;
  }

  private applyLoadedAudit(text: string | null) {
    if (this.disposed) return;
    const events = parseAudit(text);
    if (!this.auditModified) {
      this.auditEvents.set(events);
      for (const event of events) this.noteAuditId(event.id);
      return;
    }
    // Audit events were recorded before the async read resolved: keep both
    // sets (deduped by id) and retain the newest bounded window.
    if (events.length === 0) return;
    const current = this.auditEvents();
    const ids = new Set(current.map((event) => event.id));
    const additions = events.filter((event) => !ids.has(event.id));
    if (additions.length === 0) return;
    const combined = [...additions, ...current];
    const merged =
      combined.length > MAX_AUDIT_EVENTS
        ? combined.slice(combined.length - MAX_AUDIT_EVENTS)
        : combined;
    this.auditEvents.set(merged);
    for (const event of merged) this.noteAuditId(event.id);
    this.auditDirty = true;
    this.scheduleTrustPersist();
  }

  private noteRuleId(id: string) {
    const match = /^r(\d+)$/.exec(id);
    if (match !== null) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > this.ruleSeq) this.ruleSeq = value;
    }
  }

  private noteAuditId(id: string) {
    const match = /^e(\d+)$/.exec(id);
    if (match !== null) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > this.auditSeq) this.auditSeq = value;
    }
  }

  private nextRuleId(): string {
    this.ruleSeq += 1;
    return `r${this.ruleSeq}`;
  }

  private nextAuditId(): string {
    this.auditSeq += 1;
    return `e${this.auditSeq}`;
  }

  private persistRules() {
    if (this.trustPersistence === null) return;
    this.rulesModified = true;
    this.rulesDirty = true;
    this.scheduleTrustPersist();
  }

  private persistAudit() {
    if (this.trustPersistence === null) return;
    this.auditModified = true;
    this.auditDirty = true;
    this.scheduleTrustPersist();
  }

  private scheduleTrustPersist() {
    if (this.trustPersistTimer !== null) return;
    this.trustPersistTimer = setTimeout(() => {
      this.trustPersistTimer = null;
      this.flushTrust();
    }, TRUST_PERSIST_DEBOUNCE_MS);
  }

  private writeTrustFile(name: string, content: string, onFailure: () => void) {
    if (this.trustPersistence === null) return;
    try {
      const result = this.trustPersistence.write(name, content);
      if (isPromiseLike(result)) {
        void Promise.resolve(result).then(
          () => this.trustStorageFailed.set(false),
          () => {
            this.trustStorageFailed.set(true);
            onFailure();
          },
        );
      } else {
        this.trustStorageFailed.set(false);
      }
    } catch {
      // Persistence failures must never break the approval flow; the rules
      // and audit stay active in memory and stay dirty for the next flush,
      // and the rules view surfaces that they are memory-only.
      this.trustStorageFailed.set(true);
      onFailure();
    }
  }

  /** Writes any pending trust state now (debounced timer or dispose). */
  private flushTrust() {
    if (this.trustPersistence === null) return;
    if (this.trustPersistTimer !== null) {
      clearTimeout(this.trustPersistTimer);
      this.trustPersistTimer = null;
    }
    if (this.rulesDirty) {
      this.rulesDirty = false;
      this.writeTrustFile("rules.json", serializeRules(this.trustRules()), () => {
        this.rulesDirty = true;
      });
    }
    if (this.auditDirty) {
      this.auditDirty = false;
      this.writeTrustFile("audit.json", serializeAudit(this.auditEvents()), () => {
        this.auditDirty = true;
      });
    }
  }

  private recordAudit(
    event: Omit<AuditEvent, "id" | "at"> & { at?: number },
  ): AuditEvent {
    const at = event.at ?? Date.now();
    const next = boundAuditEvent({ ...event, id: this.nextAuditId(), at });
    const events = [...this.auditEvents(), next];
    this.auditEvents.set(
      events.length > MAX_AUDIT_EVENTS
        ? events.slice(events.length - MAX_AUDIT_EVENTS)
        : events,
    );
    this.persistAudit();
    return next;
  }

  private setRules(rules: TrustRule[]) {
    this.trustRules.set(rules);
    this.persistRules();
  }

  /** Adds a rule; patterns are validated before they are stored. */
  addTrustRule(
    pattern: string,
    scope: TrustScope,
    origin: TrustOrigin = "manual",
  ): TrustRuleResult {
    if (this.disposed) return { ok: false, error: "missing" };
    const trimmed = pattern.trim();
    const check = validateRulePattern(trimmed);
    if (!check.ok) return { ok: false, error: check.error };
    const current = this.trustRules();
    if (current.length >= MAX_RULES) return { ok: false, error: "limit" };
    if (
      current.some(
        (rule) =>
          rule.pattern === trimmed &&
          rule.scope === scope &&
          (scope === "global" || rule.workspaceId === this.workspaceId),
      )
    ) {
      return { ok: false, error: "duplicate" };
    }
    const rule: TrustRule = {
      id: this.nextRuleId(),
      pattern: trimmed,
      scope,
      origin,
      createdAt: Date.now(),
      lastHitAt: null,
      hits: 0,
    };
    if (scope === "terminal") rule.workspaceId = this.workspaceId;
    this.setRules([...current, rule]);
    return { ok: true, rule };
  }

  /** Edits a rule's pattern and/or scope; keeps id, origin and hit stats. */
  updateTrustRule(
    id: string,
    pattern: string,
    scope: TrustScope,
  ): TrustRuleResult {
    if (this.disposed) return { ok: false, error: "missing" };
    const trimmed = pattern.trim();
    const check = validateRulePattern(trimmed);
    if (!check.ok) return { ok: false, error: check.error };
    const current = this.trustRules();
    const index = current.findIndex((rule) => rule.id === id);
    if (index === -1) return { ok: false, error: "missing" };
    if (
      current.some(
        (rule, i) =>
          i !== index &&
          rule.pattern === trimmed &&
          rule.scope === scope &&
          (scope === "global" || rule.workspaceId === this.workspaceId),
      )
    ) {
      return { ok: false, error: "duplicate" };
    }
    const previous = current[index]!;
    const updated: TrustRule = {
      id: previous.id,
      pattern: trimmed,
      scope,
      origin: previous.origin,
      createdAt: previous.createdAt,
      lastHitAt: previous.lastHitAt,
      hits: previous.hits,
    };
    if (scope === "terminal") updated.workspaceId = this.workspaceId;
    const next = [...current];
    next[index] = updated;
    this.setRules(next);
    return { ok: true, rule: updated };
  }

  /** Deletes a rule; matching commands go back to the approval overlay. */
  removeTrustRule(id: string): boolean {
    if (this.disposed) return false;
    const current = this.trustRules();
    const next = current.filter((rule) => rule.id !== id);
    if (next.length === current.length) return false;
    this.setRules(next);
    return true;
  }

  /** Restores the default allowlist (empty): every command asks again. */
  restoreDefaultRules(): boolean {
    if (this.disposed) return false;
    if (this.trustRules().length === 0) return false;
    this.setRules([]);
    this.showTrustToast({ kind: "restored" });
    return true;
  }

  /** Copies the persistent (global) rules as pretty JSON to the clipboard. */
  exportRules(): boolean {
    if (this.disposed) return false;
    let text = serializeRules(this.trustRules());
    try {
      text = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // serializeRules always emits valid JSON; keep the compact text.
    }
    this.copyText(text);
    this.showTrustToast({ kind: "exported" });
    return true;
  }

  /** Newest-first audit events for one rule (hit records, linked from rules). */
  ruleHitEvents(ruleId: string): AuditEvent[] {
    return this.auditEvents()
      .filter((event) => event.kind === "rule-hit" && event.ruleId === ruleId)
      .slice()
      .reverse();
  }

  /** Newest-first audit events attached to one block (detail timeline). */
  blockAuditEvents(blockId: number): AuditEvent[] {
    return this.auditEvents()
      .filter((event) => event.blockId === blockId)
      .slice()
      .reverse();
  }

  /**
   * Checks a transport-reported server host key against the local vault's
   * known_hosts (design spec §6.2). A matching fingerprint resolves
   * `"matched"` immediately; a new or changed key opens the global approval
   * overlay and resolves once the user decides. A changed key never resolves
   * without the explicit `"update"` choice; reject/Esc/back resolves
   * `"rejected"`; busy overlays or an unknown host resolve `"refused"`.
   */
  async verifyHostKey(
    hostId: string,
    observed: HostKeyObservation,
  ): Promise<HostKeyOutcome> {
    if (this.disposed) return "refused";
    await this.vault.start();
    if (this.disposed) return "refused";
    const data = this.vault.data();
    const host = data.hosts.find((item) => item.id === hostId);
    if (host === undefined) return "refused";
    const algorithm = observed.algorithm.trim();
    const fingerprint = observed.fingerprint.trim();
    if (
      algorithm.length === 0 ||
      algorithm.length > 64 ||
      /[\u0000-\u001f\u007f-\u009f]/.test(algorithm) ||
      !isHostKeyFingerprint(fingerprint)
    ) {
      return "refused";
    }
    const check = checkKnownHost(
      data.knownHosts,
      host.address,
      host.port,
      fingerprint,
    );
    if (check.kind === "match") return "matched";
    if (this.transientHostOverlayOpen()) {
      return "refused";
    }
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    const request: HostKeyRequest = {
      hostId,
      hostName: host.name,
      address: host.address,
      port: host.port,
      algorithm,
      fingerprint,
      previousFingerprint:
        check.kind === "changed" ? check.entry.fingerprint : "",
      status: check.kind,
      requestedAt: Date.now(),
    };
    return new Promise<HostKeyOutcome>((resolve) => {
      this.hostKeyResolver = resolve;
      this.hostKeyRequest.set(request);
    });
  }

  /**
   * Records the user's choice for the pending host-key prompt. `accept` and
   * `remember` apply only to a new key; `update` only to a changed key (the
   * stored old fingerprint must still match). Returns false when the choice
   * does not apply to the current prompt.
   */
  resolveHostKey(decision: HostKeyDecision): boolean {
    const request = this.hostKeyRequest();
    if (request === null || this.disposed) return false;
    const changed = request.status === "changed";
    if (changed && (decision === "accept" || decision === "remember")) {
      return false;
    }
    if (!changed && decision === "update") return false;
    const resolver = this.hostKeyResolver;
    this.hostKeyResolver = null;
    this.hostKeyRequest.set(null);
    const now = Date.now();
    const base = {
      kind: "host-key" as const,
      blockId: null,
      host: request.hostName,
      hostPort: request.port,
      algorithm: request.algorithm,
      fingerprint: request.fingerprint,
      ...(request.previousFingerprint.length > 0
        ? { previousFingerprint: request.previousFingerprint }
        : {}),
      detail: request.address,
    };
    if (decision === "reject") {
      this.recordAudit({ ...base, hostKeyDecision: "reject", at: now });
      resolver?.("rejected");
      return true;
    }
    const persist = (): Promise<{ ok: boolean }> => {
      const input = {
        address: request.address,
        port: request.port,
        algorithm: request.algorithm,
        fingerprint: request.fingerprint,
      };
      if (decision === "remember") return this.vault.rememberHostKey(input);
      if (decision === "update") {
        return this.vault.updateHostKey({
          ...input,
          previousFingerprint: request.previousFingerprint,
        });
      }
      return Promise.resolve({ ok: true });
    };
    void persist().then((result) => {
      if (this.disposed) {
        resolver?.("refused");
        return;
      }
      if (!result.ok) {
        // Nothing was stored and the connection must not proceed.
        this.recordAudit({ ...base, hostKeyDecision: "reject", at: Date.now() });
        resolver?.("refused");
        return;
      }
      this.recordAudit({
        ...base,
        hostKeyDecision: decision,
        at: Date.now(),
      });
      resolver?.(
        decision === "remember"
          ? "remembered"
          : decision === "update"
            ? "updated"
            : "accepted",
      );
    });
    return true;
  }

  /** Esc / dismiss of the host-key prompt rejects the connection. */
  dismissHostKey() {
    this.resolveHostKey("reject");
  }

  private clearHostKeyRequest() {
    const request = this.hostKeyRequest();
    if (request === null) return;
    this.hostKeyRequest.set(null);
    const resolver = this.hostKeyResolver;
    this.hostKeyResolver = null;
    resolver?.("refused");
  }

  /** Whether host Connect is available in this build/platform. */
  canConnectHosts(): boolean {
    return this.hostConnectorFactory !== null;
  }

  /** Clears the last host connection error (dismiss / new attempt). */
  clearHostConnectError() {
    if (this.hostConnectError() !== "") this.hostConnectError.set("");
  }

  /** Submits the pending password/passphrase prompt to the waiting attempt. */
  resolveHostCredential(secret: string): boolean {
    const request = this.hostCredentialRequest();
    if (request === null || this.disposed) return false;
    const resolver = this.hostCredentialResolver;
    this.hostCredentialResolver = null;
    this.hostCredentialRequest.set(null);
    resolver?.(secret);
    return true;
  }

  /** Esc / Cancel / Android back on the credential prompt cancels connecting. */
  dismissHostCredential(): boolean {
    const request = this.hostCredentialRequest();
    if (request === null) return false;
    const resolver = this.hostCredentialResolver;
    this.hostCredentialResolver = null;
    this.hostCredentialRequest.set(null);
    resolver?.(null);
    return true;
  }

  private promptHostCredential(
    request: HostCredentialRequest,
  ): Promise<string | null> {
    return new Promise((resolve) => {
      if (this.disposed || this.transientHostOverlayOpen()) {
        resolve(null);
        return;
      }
      this.hostCredentialResolver = resolve;
      this.hostCredentialRequest.set(request);
    });
  }

  /**
   * Connects to a stored host (feature 26): resolves credentials (login
   * password or a decrypted private key, asking for a password/passphrase
   * when needed), runs the host-key trust check against known_hosts, then
   * authenticates over SSH and opens the remote shell in a new terminal tab.
   * Credentials stay in memory for this attempt only. Failures close the
   * connection and surface a localized message in the host library.
   */
  connectHost(hostId: string): Promise<void> {
    return this.connectHostAs(hostId, "terminal");
  }

  /**
   * Opens a tunnel session for a stored host (feature 26): same trust,
   * credential and authentication flow as `connectHost`, then hands the
   * authenticated connector to a `TunnelSession` tab instead of a shell.
   */
  connectHostTunnel(hostId: string): Promise<void> {
    return this.connectHostAs(hostId, "tunnel");
  }

  /**
   * Opens an SFTP file session for a stored host (feature 26): same trust,
   * credential and authentication flow, then hands the authenticated
   * connector to an `SftpSession` tab.
   */
  connectHostSftp(hostId: string): Promise<void> {
    return this.connectHostAs(hostId, "sftp");
  }

  private async connectHostAs(
    hostId: string,
    purpose: "terminal" | "tunnel" | "sftp",
  ): Promise<void> {
    if (this.disposed || this.hostConnectPending()) return;
    this.hostConnectError.set("");
    const factory = this.hostConnectorFactory;
    if (factory === null) {
      this.hostConnectError.set(t("hosts.connectUnavailable"));
      return;
    }
    await this.vault.start();
    if (this.disposed) return;
    const data = this.vault.data();
    const host = data.hosts.find((item) => item.id === hostId);
    if (host === undefined) {
      this.hostConnectError.set(t("hosts.errorNotFound"));
      return;
    }
    if (host.protocol !== "ssh") {
      this.hostConnectError.set(t("hosts.connectSshOnly"));
      return;
    }
    if (
      purpose === "tunnel" &&
      hostServiceLabels(host.services).includes("tunnel") === false
    ) {
      this.hostConnectError.set(t("hosts.tunnelNotEnabled"));
      return;
    }
    if (
      purpose === "sftp" &&
      hostServiceLabels(host.services).includes("sftp") === false
    ) {
      this.hostConnectError.set(t("hosts.sftpNotEnabled"));
      return;
    }
    const identity =
      host.identityId.length > 0
        ? data.identities.find((item) => item.id === host.identityId)
        : undefined;
    const method: AuthMethod =
      identity !== undefined ? identity.auth : host.auth;
    const hostUser = host.username.trim();
    const username =
      hostUser.length > 0 ? hostUser : (identity?.username ?? "").trim();
    if (username.length === 0) {
      this.hostConnectError.set(t("hosts.connectNoUsername"));
      return;
    }
    if (
      this.modalOpen() ||
      this.pasteConfirmPanel() !== ""
    ) {
      this.hostConnectError.set(
        t(
          purpose === "tunnel"
            ? "hosts.connectBusyTunnel"
            : purpose === "sftp"
              ? "hosts.connectBusySftp"
              : "hosts.connectBusy",
        ),
      );
      return;
    }
    this.hostConnectPending.set(true);
    let connector: HostConnector | null = null;
    try {
      let password = "";
      let privateKey = "";
      if (method === "password") {
        const secret = await this.promptHostCredential({
          hostId: host.id,
          hostName: host.name,
          username,
          address: host.address,
          port: host.port,
          kind: "password",
          error: "",
        });
        if (secret === null) return;
        password = secret;
      } else if (method === "key") {
        const keyId = identity !== undefined ? identity.keyId : host.keyId;
        const key = data.keys.find((item) => item.id === keyId);
        if (key === undefined) {
          this.hostConnectError.set(t("hosts.errorKeyMissing"));
          return;
        }
        let passphrase = "";
        let attemptError = "";
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (key.passphraseProtected || attemptError.length > 0) {
            const secret = await this.promptHostCredential({
              hostId: host.id,
              hostName: host.name,
              username,
              address: host.address,
              port: host.port,
              kind: "passphrase",
              error: attemptError,
            });
            if (secret === null) return;
            passphrase = secret;
          }
          const decrypted = await this.vault.decryptPrivateKey(
            key.id,
            passphrase,
          );
          if (decrypted.ok) {
            privateKey = decrypted.secret;
            break;
          }
          if (decrypted.error === "passphrase") {
            attemptError = t("hosts.errorPassphrase");
            passphrase = "";
            continue;
          }
          this.hostConnectError.set(
            decrypted.error === "notFound"
              ? t("hosts.errorKeyMissing")
              : t("hosts.connectKeyFailed"),
          );
          return;
        }
        if (privateKey.length === 0) {
          this.hostConnectError.set(t("hosts.errorPassphrase"));
          return;
        }
      }

      connector = factory();
      if (connector === null) {
        this.hostConnectError.set(t("hosts.connectUnavailable"));
        return;
      }
      const info = await connector.connect(host.address, host.port);
      const outcome = await this.verifyHostKey(host.id, info);
      if (outcome === "rejected" || outcome === "refused") {
        connector.close();
        connector = null;
        this.hostConnectError.set(
          outcome === "rejected"
            ? t("hosts.connectHostKeyRejected")
            : t("hosts.connectHostKeyRefused"),
        );
        return;
      }
      const decided = await connector.decideHostKey(true);
      if (!decided) {
        connector.close();
        connector = null;
        this.hostConnectError.set(t("hosts.connectHostKeyRejected"));
        return;
      }
      if (method === "password") {
        await connector.authenticatePassword(username, password);
      } else if (method === "agent") {
        await connector.authenticateAgent(username);
      } else {
        await connector.authenticateKey(username, privateKey);
      }
      if (purpose === "tunnel") {
        const tunnelHost: TunnelHostInfo = {
          id: host.id,
          name: host.name,
          address: host.address,
          port: host.port,
          username: host.username,
        };
        const opened = this.openTunnelTab(connector, tunnelHost, username);
        if (!opened) {
          connector.close();
          connector = null;
          this.hostConnectError.set(t("hosts.connectTabFailed"));
          return;
        }
        connector = null; // the tunnel session owns the client now
      } else if (purpose === "sftp") {
        const sftpHost: SftpHostInfo = {
          id: host.id,
          name: host.name,
          address: host.address,
          port: host.port,
          username: host.username,
        };
        const opened = this.openSftpTab(connector, sftpHost);
        if (!opened) {
          connector.close();
          connector = null;
          this.hostConnectError.set(t("hosts.connectTabFailed"));
          return;
        }
        connector = null; // the SFTP session owns the client now
      } else {
        const transport = connector.transport();
        const opened = this.openRemoteTab(transport);
        connector = null; // the session's transport owns the client now
        if (!opened) {
          transport.close();
          this.hostConnectError.set(t("hosts.connectTabFailed"));
          return;
        }
      }
      await this.vault.markHostConnected(host.id);
    } catch (cause) {
      connector?.close();
      const detail = sanitizeInlineText(
        cause instanceof Error ? cause.message : String(cause),
      );
      if (detail.includes("ssh agent: unavailable")) {
        this.hostConnectError.set(t("hosts.connectAgentUnavailable"));
      } else if (detail.includes("ssh agent: no identities")) {
        this.hostConnectError.set(t("hosts.connectAgentNoKeys"));
      } else if (detail.includes("ssh auth: agent key rejected")) {
        this.hostConnectError.set(t("hosts.connectAgentRejected"));
      } else if (
        detail.startsWith("ssh agent:") ||
        detail.startsWith("ssh auth: agent")
      ) {
        this.hostConnectError.set(t("hosts.connectAgentFailed"));
      } else {
        this.hostConnectError.set(
          t("hosts.connectFailed", {
            error: detail.length > 0 ? detail : t("hosts.errorInvalid"),
          }),
        );
      }
    } finally {
      if (!this.disposed) this.hostConnectPending.set(false);
    }
  }

  /**
   * Opens a tunnel tab owning the authenticated connector, starts its
   * persisted rules and follows focus. Returns false when the layout edit
   * failed (the caller closes the connector so nothing leaks).
   */
  private openTunnelTab(
    connector: HostConnector,
    tunnelHost: TunnelHostInfo,
    effectiveUsername: string,
  ): boolean {
    if (this.disposed || this.modalOpen()) {
      return false;
    }
    if (this.layout() === null) return false;
    const sessionId = `t${++this.sessionSeq}`;
    const session = new TunnelSession({
      id: sessionId,
      connector,
      host: tunnelHost,
      effectiveUsername,
      vault: this.vault,
    });
    this.tunnels.set(sessionId, session);
    if (!this.addTab(sessionId, "tunnel", undefined, true)) {
      if (this.tunnels.get(sessionId) === session) {
        this.tunnels.delete(sessionId);
        session.dispose();
      }
      return false;
    }
    session.start();
    return true;
  }

  /**
   * Opens an SFTP tab owning the authenticated connector, starts the
   * subsystem and follows focus. Returns false when the layout edit failed.
   */
  private openSftpTab(
    connector: HostConnector,
    sftpHost: SftpHostInfo,
  ): boolean {
    if (this.disposed || this.modalOpen()) {
      return false;
    }
    if (this.layout() === null) return false;
    const sessionId = `s${++this.sessionSeq}`;
    const session = new SftpSession({
      id: sessionId,
      connector,
      host: sftpHost,
      localFs: this.sftpLocal,
    });
    this.sftps.set(sessionId, session);
    if (!this.addTab(sessionId, "sftp", undefined, true)) {
      if (this.sftps.get(sessionId) === session) {
        this.sftps.delete(sessionId);
        session.dispose();
      }
      return false;
    }
    void session.start();
    return true;
  }

  /**
   * Adds a tab for an already-authenticated remote transport, follows it
   * with focus and returns to the terminal view. Returns false when the
   * layout edit failed (nothing leaks).
   */
  private openRemoteTab(transport: TerminalTransport): boolean {
    if (this.disposed || this.modalOpen()) {
      return false;
    }
    if (this.layout() === null) return false;
    const sessionId = this.createSession(transport);
    if (!this.addTab(sessionId, "terminal", undefined, true)) {
      const session = this.sessions.get(sessionId);
      if (session !== undefined) {
        this.sessions.delete(sessionId);
        this.sessionHistoryKeys.delete(sessionId);
        session.dispose();
        this.plugins.kernel.emit("session.disconnect", { session: sessionId });
        this.scheduleHistoryPersist();
      }
      return false;
    }
    this.scheduleRefocus(this.focusedPanel());
    return true;
  }

  /**
   * Requests execution of a command from an agent/plugin/AI source through
   * the trust gate. A matching allowlist rule runs immediately and records
   * a rule-hit audit event; otherwise the approval overlay opens and blocks
   * execution until the user chooses.
   */
  requestApproval(
    panelId: string,
    input: ApprovalRequestInput,
  ): ApprovalOutcome {
    if (this.disposed || this.transientHostOverlayOpen()) {
      return "refused";
    }
    const session = this.sessionFor(panelId);
    if (session === undefined || this.commandGate(panelId) !== "ok") {
      return "refused";
    }
    const command = input.command;
    if (!isRerunAllowed(command)) return "refused";
    const trimmed = command.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_RERUN_CONFIRM_CHARS) {
      return "refused";
    }
    const source: ApprovalSource = input.source ?? "agent";
    const actor = (input.actor ?? "").trim() || "agent";
    const origin: BlockOrigin = input.origin ?? "agent";
    const task = (input.task ?? "").trim();
    const sessionLabel = session.title().trim() || "terminal";
    const inBand = input.channel === "in-band";
    // In-band OSC is untrusted terminal output: it never auto-runs an
    // allowlisted command; the user must approve the request.
    const matched = inBand
      ? null
      : matchTrustRule(trimmed, this.trustRules(), this.workspaceId);
    if (matched !== null) {
      const promptBlockId = session.activePromptBlockId();
      const now = Date.now();
      if (this.blocksPanel() === panelId) this.closeBlocksPanel(false);
      if (this.paletteOpen()) this.closePalette(false);
      this.resetGhost();
      if (
        !session.rerun(trimmed, {
          origin,
          approval: { decision: "allowlist", actor, at: now },
        })
      ) {
        session.clearStagedCommand();
        return "refused";
      }
      const blockId = session.stagedBlockId() ?? promptBlockId;
      const next = this.trustRules().map((rule) =>
        rule.id === matched.id
          ? { ...rule, hits: rule.hits + 1, lastHitAt: now }
          : rule,
      );
      this.setRules(next);
      this.recordAudit({
        kind: "rule-hit",
        blockId,
        command: trimmed,
        ruleId: matched.id,
        rulePattern: matched.pattern,
        source,
        actor,
        detail: task.length > 0 ? task : sessionLabel,
        at: now,
      });
      this.bumpInputRevision();
      this.scheduleRefocus(panelId);
      return "allowed";
    }
    const facts = analyzeCommand(trimmed);
    const irreversible = isIrreversibleImpact(facts);
    const agentSessionId = input.agentSessionId ?? null;
    const inlineRequest =
      input.inline === true &&
      !irreversible &&
      agentSessionId !== null &&
      this.sessions.get(agentSessionId)?.agentPaneOpen() === true &&
      this.panelForSession(agentSessionId) === panelId;
    const surface: ApprovalSurface = inlineRequest ? "inline" : "global";
    if (surface === "global" && this.agentRadarOpen()) {
      this.agentRadarOpen.set(false);
    }
    this.resetGhost();
    this.approvalRequest.set({
      panelId,
      blockId: session.activePromptBlockId(),
      command: trimmed,
      source,
      actor,
      session: sessionLabel,
      task,
      origin,
      facts,
      irreversible,
      requestedAt: Date.now(),
      surface,
      agentSessionId,
      ...(inBand ? { channel: "in-band" as const } : {}),
    });
    return "pending";
  }

  /** Records the user's choice for the pending approval request. */
  resolveApproval(decision: ApprovalDecision): boolean {
    const request = this.approvalRequest();
    if (request === null) return false;
    this.approvalRequest.set(null);
    if (this.disposed) return false;
    const {
      panelId,
      command,
      actor,
      source,
      origin,
      session: sessionLabel,
      agentSessionId,
      channel,
    } = request;
    const session = this.sessionFor(panelId);
    if (session === undefined) return false;
    const agentSession =
      agentSessionId === null ? undefined : this.sessions.get(agentSessionId);
    const now = Date.now();
    let blockId = request.blockId;
    if (decision === "deny") {
      this.recordAudit({
        kind: "deny",
        blockId,
        command,
        decision: "deny",
        source,
        actor,
        detail: sessionLabel,
        ...(channel === "in-band" ? { channel } : {}),
        at: now,
      });
      agentSession?.settleAgentAsk("denied", command);
      this.scheduleRefocus(panelId);
      return true;
    }
    if (decision !== "allow" && decision !== "allowlist") {
      // Defensive: an unrecognized decision must never execute the command.
      this.recordAudit({
        kind: "deny",
        blockId,
        command,
        decision: "deny",
        source,
        actor,
        detail: sessionLabel,
        ...(channel === "in-band" ? { channel } : {}),
        at: now,
      });
      agentSession?.settleAgentAsk("denied", command);
      this.scheduleRefocus(panelId);
      return true;
    }
    if (decision === "allowlist") {
      const pattern = allowlistPatternForCommand(command);
      const result = this.addTrustRule(pattern, "global", "approval");
      const rule = result.ok ? result.rule : null;
      const sent = this.sendApproved(
        panelId,
        session,
        command,
        origin,
        actor,
        rule !== null ? "allowlist" : "allow",
        now,
      );
      blockId = session.stagedBlockId() ?? blockId;
      this.recordAudit({
        kind: "approval",
        blockId,
        command,
        decision: rule !== null ? "allowlist" : "allow",
        source,
        actor,
        ruleId: rule?.id,
        rulePattern: rule?.pattern,
        detail: sessionLabel,
        ...(channel === "in-band" ? { channel } : {}),
        at: now,
      });
      if (sent && rule !== null) {
        this.showTrustToast({ kind: "allowlist", ruleId: rule.id });
      }
      agentSession?.settleAgentAsk(sent ? "allowed" : "refused", command);
      return sent;
    }
    const sent = this.sendApproved(
      panelId,
      session,
      command,
      origin,
      actor,
      "allow",
      now,
    );
    blockId = session.stagedBlockId() ?? blockId;
    this.recordAudit({
      kind: "approval",
      blockId,
      command,
      decision: "allow",
      source,
      actor,
      detail: sessionLabel,
      ...(channel === "in-band" ? { channel } : {}),
      at: now,
    });
    agentSession?.settleAgentAsk(sent ? "allowed" : "refused", command);
    return sent;
  }

  /** Esc / dismiss of the approval overlay counts as a recorded deny. */
  dismissApproval() {
    this.resolveApproval("deny");
  }

  /**
   * Records the user's choice for a pending extension rule request. Approval
   * is the only path that writes the allowlist (origin `approval`); for a
   * removal request approval is the only path that revokes the rule. Denial,
   * Esc and back all record a deny audit entry and change nothing.
   */
  resolveRuleApproval(decision: "allow" | "deny"): boolean {
    const request = this.ruleApprovalRequest();
    if (request === null) return false;
    if (this.disposed) {
      this.ruleApprovalRequest.set(null);
      return false;
    }
    const now = Date.now();
    if (decision === "deny") {
      this.ruleApprovalRequest.set(null);
      this.recordAudit({
        kind: "deny",
        blockId: null,
        decision: "deny",
        source: "plugin",
        actor: request.actor,
        ...(request.ruleId !== undefined ? { ruleId: request.ruleId } : {}),
        rulePattern: request.pattern,
        detail: request.scope,
        at: now,
      });
      this.scheduleRefocus(this.focusedPanel());
      return true;
    }
    if (request.action === "remove") {
      const ruleId = request.ruleId;
      const current =
        ruleId === undefined
          ? undefined
          : this.trustRules().find((rule) => rule.id === ruleId);
      if (current === undefined) {
        // Keep the prompt open with the failure reason so the user can retry
        // or deny; never record a failed write as a user approval.
        this.ruleApprovalRequest.set({ ...request, error: "missing" });
        return false;
      }
      if (current.pattern !== request.pattern || current.scope !== request.scope) {
        // The rule was replaced since the prompt opened (e.g. another tab
        // synced rules.json). Show the current rule and require a fresh
        // approval rather than removing a rule the user never reviewed.
        this.ruleApprovalRequest.set({
          ...request,
          pattern: current.pattern,
          scope: current.scope,
          wide: isWideMatchPattern(current.pattern),
          error: "changed",
        });
        return false;
      }
      if (!this.removeTrustRule(current.id)) {
        this.ruleApprovalRequest.set({ ...request, error: "missing" });
        return false;
      }
      this.ruleApprovalRequest.set(null);
      this.recordAudit({
        kind: "approval",
        blockId: null,
        decision: "remove",
        source: "plugin",
        actor: request.actor,
        ruleId: current.id,
        rulePattern: current.pattern,
        detail: current.scope,
        at: now,
      });
      this.showTrustToast({ kind: "removed" });
      this.scheduleRefocus(this.focusedPanel());
      return true;
    }
    const result = this.addTrustRule(request.pattern, request.scope, "approval");
    if (!result.ok) {
      // Keep the prompt open with the failure reason so the user can retry
      // or deny; never record a failed write as a user approval.
      this.ruleApprovalRequest.set({ ...request, error: result.error });
      return false;
    }
    this.ruleApprovalRequest.set(null);
    const rule = result.rule;
    this.recordAudit({
      kind: "approval",
      blockId: null,
      decision: "allowlist",
      source: "plugin",
      actor: request.actor,
      ruleId: rule.id,
      rulePattern: rule.pattern,
      detail: request.scope,
      at: now,
    });
    this.showTrustToast({ kind: "allowlist", ruleId: rule.id });
    this.scheduleRefocus(this.focusedPanel());
    return true;
  }

  /** Esc / back / dismiss of the rule request overlay counts as a deny. */
  dismissRuleApproval() {
    this.resolveRuleApproval("deny");
  }

  /**
   * Records the user's choice for a pending raw terminal write request.
   * Approval writes the validated text into the running session and records
   * an `approval` audit entry; deny, Esc and back record `deny`. Raw input is
   * never allowlisted. If the session stopped meanwhile the overlay stays
   * open with an error and nothing is written or audited as approved.
   */
  resolveTerminalWrite(decision: "allow" | "deny"): boolean {
    const request = this.terminalWriteRequest();
    if (request === null) return false;
    if (this.disposed) {
      this.terminalWriteRequest.set(null);
      return false;
    }
    const now = Date.now();
    const detail =
      request.task.length > 0 ? request.task : request.sessionLabel;
    if (decision === "deny") {
      this.terminalWriteRequest.set(null);
      this.recordAudit({
        kind: "deny",
        blockId: null,
        command: request.preview,
        decision: "deny",
        source: "plugin",
        actor: request.actor,
        detail,
        at: now,
      });
      this.scheduleRefocus(request.panelId);
      return true;
    }
    const session = this.sessions.get(request.sessionId);
    if (session === undefined || session.status() !== "running") {
      this.terminalWriteRequest.set({ ...request, error: "unavailable" });
      return false;
    }
    this.terminalWriteRequest.set(null);
    session.send(request.data);
    // Raw writes bypass the shell line editor, so the tracked prompt line is
    // no longer known to be empty. Mark it unknown and refresh the input
    // gates so a subsequent allowlisted request/rerun cannot append to the
    // unsubmitted bytes with a misleading command in the overlay/audit.
    session.inputLine.resetLine();
    this.resetGhost();
    this.bumpInputRevision();
    this.recordAudit({
      kind: "approval",
      blockId: null,
      command: request.preview,
      decision: "allow",
      source: "plugin",
      actor: request.actor,
      detail,
      at: now,
    });
    this.scheduleRefocus(request.panelId);
    return true;
  }

  /** Esc / back / dismiss of the terminal write overlay counts as a deny. */
  dismissTerminalWrite() {
    this.resolveTerminalWrite("deny");
  }

  /**
   * Records the user's choice for a pending session close request. Approval
   * closes the session's panel (spawning a fresh session when it was the last
   * panel) and records an `approval` audit entry; deny, Esc and back record
   * `deny`. Session close is never allowlisted. If the session already left
   * the workspace the overlay stays open with an error and nothing closes or
   * is audited as approved.
   */
  resolveSessionClose(decision: "allow" | "deny"): boolean {
    const request = this.sessionCloseRequest();
    if (request === null) return false;
    if (this.disposed) {
      this.sessionCloseRequest.set(null);
      return false;
    }
    const now = Date.now();
    const detail =
      request.task.length > 0 ? request.task : request.sessionLabel;
    if (decision === "deny") {
      this.sessionCloseRequest.set(null);
      this.recordAudit({
        kind: "deny",
        blockId: null,
        decision: "deny",
        source: "plugin",
        actor: request.actor,
        detail,
        at: now,
      });
      this.scheduleRefocus(request.panelId);
      return true;
    }
    const layout = this.layout();
    const available =
      this.sessions.has(request.sessionId) &&
      this.panelSessions.get(request.panelId) === request.sessionId &&
      layout !== null &&
      allPanels(layout).includes(request.panelId);
    if (!available) {
      this.sessionCloseRequest.set({ ...request, error: "unavailable" });
      return false;
    }
    // Clear first: closePanel refuses while a global approval is pending.
    // Approved extension closes never re-ask with the local busy-session
    // confirmation; the user already approved closing this session.
    this.sessionCloseRequest.set(null);
    this.removePanelNow(request.panelId);
    this.recordAudit({
      kind: "approval",
      blockId: null,
      decision: "allow",
      source: "plugin",
      actor: request.actor,
      detail,
      at: now,
    });
    this.scheduleRefocus(this.focusedPanel());
    return true;
  }

  /** Esc / back / dismiss of the session close overlay counts as a deny. */
  dismissSessionClose() {
    this.resolveSessionClose("deny");
  }

  /**
   * Records the user's choice for a pending block delete request. Approval
   * deletes the finished captured block and records an `approval` audit entry;
   * deny, Esc and back record `deny`. Block deletion is never allowlisted. If
   * the block or session already left (or the block is no longer finished),
   * the overlay stays open with an error and nothing is deleted or audited as
   * approved.
   */
  resolveBlockDelete(decision: "allow" | "deny"): boolean {
    const request = this.blockDeleteRequest();
    if (request === null) return false;
    if (this.disposed) {
      this.blockDeleteRequest.set(null);
      return false;
    }
    const now = Date.now();
    const detail =
      request.task.length > 0 ? request.task : request.sessionLabel;
    if (decision === "deny") {
      this.blockDeleteRequest.set(null);
      this.recordAudit({
        kind: "deny",
        blockId: request.blockId,
        command: request.command,
        decision: "deny",
        source: "plugin",
        actor: request.actor,
        detail,
        at: now,
      });
      this.scheduleRefocus(request.panelId);
      return true;
    }
    const session = this.sessions.get(request.sessionId);
    const panelId = this.panelForSession(request.sessionId);
    const block = session?.blockById(request.blockId) ?? null;
    if (
      session === undefined ||
      panelId === null ||
      this.panelSessions.get(request.panelId) !== request.sessionId ||
      block === null ||
      block.state !== "done"
    ) {
      this.blockDeleteRequest.set({ ...request, error: "unavailable" });
      return false;
    }
    this.blockDeleteRequest.set(null);
    if (!this.deleteBlock(panelId, request.blockId)) {
      this.blockDeleteRequest.set({ ...request, error: "unavailable" });
      return false;
    }
    this.recordAudit({
      kind: "approval",
      blockId: request.blockId,
      command: request.command,
      decision: "allow",
      source: "plugin",
      actor: request.actor,
      detail,
      at: now,
    });
    this.scheduleRefocus(this.focusedPanel());
    return true;
  }

  /** Esc / back / dismiss of the block delete overlay counts as a deny. */
  dismissBlockDelete() {
    this.resolveBlockDelete("deny");
  }

  /**
   * Records the user's choice for a pending AI explanation request. Approval
   * re-checks the block and AI configuration, records an `approval` audit
   * entry and starts the host-side provider call; the overlay stays modal in
   * a loading state until the call settles. Success stores the sanitized
   * explanation on the block (which records a `kind: "ai"` audit entry).
   * Failure keeps the overlay open with a localized, code-mapped error so the
   * user can approve again or deny; deny / Esc / back record `deny`. Cancelling
   * an in-flight request aborts it silently (the earlier approval remains in
   * the audit log). AI explanation is never allowlisted.
   */
  resolveAiExplain(decision: "allow" | "deny"): boolean {
    const request = this.aiExplainRequest();
    if (request === null) return false;
    if (this.disposed) {
      this.clearAiExplain();
      return false;
    }
    if (this.aiExplainPhase === "pending") {
      if (decision === "deny") {
        this.clearAiExplain();
        this.scheduleRefocus(request.panelId);
        return true;
      }
      return false;
    }
    const now = Date.now();
    const detail =
      request.task.length > 0 ? request.task : request.sessionLabel;
    const auditCommand = clipAuditCommand(request.command);
    if (decision === "deny") {
      this.aiExplainRequest.set(null);
      this.recordAudit({
        kind: "deny",
        blockId: request.blockId,
        command: auditCommand,
        decision: "deny",
        source: "plugin",
        actor: request.actor,
        detail,
        at: now,
      });
      this.scheduleRefocus(request.panelId);
      return true;
    }
    const session = this.sessions.get(request.sessionId);
    const panelId = this.panelForSession(request.sessionId);
    const layout = this.layout();
    // Request the block inside this session, not the workspace-wide first
    // match: block ids restart at 1 per session.
    const block =
      session === undefined || session.id !== request.sessionId
        ? null
        : session.blockById(request.blockId);
    if (
      session === undefined ||
      panelId === null ||
      layout === null ||
      !allPanels(layout).includes(request.panelId) ||
      this.panelSessions.get(request.panelId) !== request.sessionId ||
      block === null ||
      block.state !== "done"
    ) {
      return this.failAiExplain(request, "unavailable");
    }
    const ai = this.config.ai;
    if (!ai.explain) {
      return this.failAiExplain(request, undefined, t("aiExplain.disabled"));
    }
    let resolved: AiResolved;
    try {
      resolved = resolveAi(ai, this.aiEnv);
    } catch (cause) {
      const details = aiErrorDetails(cause);
      return this.failAiExplain(
        request,
        undefined,
        aiErrorMessage(details.code, details.status),
      );
    }
    // The overlay showed the provider scope when the request opened; if the
    // configuration changed meanwhile (e.g. local -> remote), require the user
    // to dismiss and confirm again instead of sending under new settings.
    if (
      aiProviderName(resolved.provider) !== request.provider ||
      isLocalAiConfig(ai) !== request.local
    ) {
      return this.failAiExplain(
        request,
        undefined,
        t("aiExplain.configChanged"),
      );
    }
    let messages: ReturnType<typeof buildExplainMessages>;
    try {
      messages = buildExplainMessages(block, this.aiLocale, request.task);
    } catch {
      // Never leave the overlay stuck in a loading state without a request.
      return this.failAiExplain(request, undefined, aiErrorMessage("invalid-response"));
    }
    this.recordAudit({
      kind: "approval",
      blockId: request.blockId,
      command: auditCommand,
      decision: "allow",
      source: "plugin",
      actor: request.actor,
      detail,
      at: now,
    });
    const controller = new AbortController();
    this.aiCall = controller;
    this.aiExplainPhase = "pending";
    this.aiExplainRequest.set({
      ...request,
      error: undefined,
      errorText: undefined,
      loading: true,
      provider: aiProviderName(resolved.provider),
      local: isLocalAiConfig(ai),
    });
    void chatComplete(ai, messages, {
      signal: controller.signal,
      fetchImpl: this.aiFetch,
      env: this.aiEnv,
    })
      .then((result) => {
        const active = this.aiCall === controller;
        if (active) this.aiCall = null;
        if (!active || this.disposed) return;
        this.aiExplainPhase = "idle";
        const text = clipTextEnd(
          sanitizeMultilineText(result.text).trim(),
          MAX_AI_EXPLAIN_CHARS,
        );
        if (text.length === 0) {
          const current = this.aiExplainRequest();
          if (current !== null) {
            this.aiExplainRequest.set({
              ...current,
              loading: false,
              errorText: aiErrorMessage("invalid-response"),
              retryable: true,
            });
          }
          return;
        }
        this.aiExplainRequest.set(null);
        this.recordAiExplain(
          request.panelId,
          request.blockId,
          result.provider,
          result.model,
          text,
          isLocalAiConfig(ai),
        );
        this.scheduleRefocus(request.panelId);
      })
      .catch((cause) => {
        const active = this.aiCall === controller;
        if (active) this.aiCall = null;
        if (!active || this.disposed) return;
        this.aiExplainPhase = "idle";
        const details = aiErrorDetails(cause);
        if (details.code === "aborted") {
          if (this.aiExplainRequest() !== null) {
            this.aiExplainRequest.set(null);
            this.scheduleRefocus(request.panelId);
          }
          return;
        }
        const current = this.aiExplainRequest();
        if (current === null) return;
        const retryable =
          details.code === "http" ||
          details.code === "timeout" ||
          details.code === "network" ||
          details.code === "invalid-response";
        this.aiExplainRequest.set({
          ...current,
          loading: false,
          errorText: aiErrorMessage(details.code, details.status),
          retryable,
        });
      });
    return true;
  }

  /** Keeps the overlay open with a localizable failure and returns false. */
  private failAiExplain(
    request: AiExplainRequest,
    error: "unavailable" | undefined,
    errorText?: string,
  ): false {
    this.aiExplainRequest.set({
      ...request,
      error,
      errorText,
      retryable: false,
      loading: false,
    });
    return false;
  }

  /** Esc / back / dismiss of the AI explain overlay counts as a deny. */
  dismissAiExplain() {
    this.resolveAiExplain("deny");
  }

  /** Aborts an in-flight call and drops the request without auditing. */
  private clearAiExplain() {
    if (this.aiCall !== null) {
      const controller = this.aiCall;
      this.aiCall = null;
      controller.abort();
    }
    this.aiExplainPhase = "idle";
    if (this.aiExplainRequest() !== null) this.aiExplainRequest.set(null);
  }

  /**
   * Records the user's choice for a pending extension tunnel rule request.
   * Approval re-checks that the owner is still loaded and still authorized
   * for `transports.write` on the request resource, that the vault is usable,
   * that the target host still exists with an unchanged label, and that the
   * draft has no rule conflict. It then saves the rule through the vault
   * (updating a connected tunnel tab for the host when one is open, which
   * starts the forward) and records an `approval` audit entry with the new
   * rule id. A rule that reached the vault is always audited, even when the
   * workspace was disposed while the write was in flight. Retryable failures
   * (storage, unavailable vault, renamed host) keep the overlay open and let
   * the user approve again; permanent failures keep it open until Deny.
   * Deny / Esc / back record `deny`. While the approved save is in flight,
   * decisions are ignored. Tunnel rules are never allowlisted.
   */
  resolveTransportRule(decision: "allow" | "deny"): boolean {
    const request = this.transportRuleRequest();
    if (request === null) return false;
    if (this.disposed) {
      this.clearTransportRule();
      return false;
    }
    if (request.saving === true) return false;
    const now = Date.now();
    const detail =
      request.task.length > 0 ? request.task : request.hostLabel;
    const auditCommand = this.transportRuleAuditCommand(request);
    const auditScope = {
      scope: request.scope,
      ...(request.hostId === "" ? {} : { hostId: request.hostId }),
      ruleName: request.name,
    };
    if (decision === "deny") {
      this.clearTransportRule();
      this.recordAudit({
        kind: "deny",
        blockId: null,
        command: auditCommand,
        decision: "deny",
        source: "plugin",
        actor: request.actor,
        detail,
        ...auditScope,
        at: now,
      });
      this.scheduleRefocus(this.focusedPanel());
      return true;
    }
    const fail = (
      error: TransportRuleError,
      retryable: boolean,
      patch: Partial<TransportRuleRequest> = {},
    ): false => {
      this.transportRuleRequest.set({
        ...request,
        ...patch,
        error,
        retryable,
        saving: false,
      });
      return false;
    };
    // Approval-time re-check (TOCTOU): the extension may have been disabled,
    // removed or lost its policy while the overlay was open.
    if (
      !this.plugins.kernel.hasOwner(request.owner) ||
      !this.plugins.authorization.evaluate(
        request.owner,
        "transports.write",
        request.resource,
      ).allowed
    ) {
      return fail("revoked", false);
    }
    const data = this.vault.data();
    if (!this.vault.ready() || this.vault.loadError().length > 0) {
      return fail("unavailableStore", true);
    }
    if (request.scope === "host") {
      const host = data.hosts.find((item) => item.id === request.hostId);
      if (
        host === undefined ||
        host.protocol !== "ssh" ||
        !hostServiceLabels(host.services).includes("tunnel")
      ) {
        return fail("unavailable", false);
      }
      const hostLabel =
        sanitizeInlineText(host.name).trim() ||
        sanitizeInlineText(host.address).trim();
      if (hostLabel !== request.hostLabel) {
        // The target host was renamed while the overlay was open; show the
        // new label and ask the user to confirm again.
        return fail("hostChanged", true, { hostLabel });
      }
    }
    const draft = {
      name: request.name,
      kind: request.kind,
      bindHost: request.bindHost,
      bindPort: request.bindPort,
      targetHost: request.targetHost,
      targetPort: request.targetPort,
      paused: false,
    };
    const validated = validateTunnelRuleDraft(draft, data.tunnelRules, {
      hostId: request.hostId,
    });
    if (!validated.ok) {
      return fail(validated.error, false);
    }
    const saving: TransportRuleRequest = {
      ...request,
      saving: true,
      error: undefined,
      retryable: undefined,
    };
    this.transportRuleRequest.set(saving);
    this.transportRuleSeq += 1;
    const seq = this.transportRuleSeq;
    const tunnel = this.tunnelForRuleScope(request);
    let save: Promise<VaultTunnelRuleResult>;
    try {
      save = tunnel !== null
        ? tunnel.saveRule(null, request.scope, validated.value)
        : this.vault.saveTunnelRule(null, request.hostId, validated.value);
    } catch {
      this.transportRuleRequest.set({
        ...saving,
        saving: false,
        error: "storage",
        retryable: true,
      });
      return false;
    }
    const onFailure = () => {
      if (this.disposed || seq !== this.transportRuleSeq) return;
      if (this.transportRuleRequest() !== saving) return;
      this.transportRuleRequest.set({
        ...saving,
        saving: false,
        error: "storage",
        retryable: true,
      });
    };
    void save.then((result) => {
      if (!result.ok) {
        onFailure();
        return;
      }
      // A rule that reached the vault must stay audited even if the pending
      // request was dismissed or the workspace disposed mid-write.
      this.recordAudit({
        kind: "approval",
        blockId: null,
        command: auditCommand,
        decision: "allow",
        source: "plugin",
        actor: request.actor,
        ruleId: result.rule.id,
        detail,
        ...auditScope,
        at: now,
      });
      if (this.disposed) {
        this.flushTrust();
        return;
      }
      if (seq !== this.transportRuleSeq) return;
      if (this.transportRuleRequest() !== saving) return;
      this.clearTransportRule();
      this.scheduleRefocus(this.focusedPanel());
    }, onFailure);
    return true;
  }

  /** Esc / back / dismiss of the tunnel rule overlay counts as a deny. */
  dismissTransportRule() {
    this.resolveTransportRule("deny");
  }

  /** Drops a pending tunnel rule request without auditing (approval / dispose). */
  private clearTransportRule() {
    this.transportRuleSeq += 1;
    if (this.transportRuleRequest() !== null) {
      this.transportRuleRequest.set(null);
    }
  }

  /**
   * Drops a pending tunnel rule request when its declared owner is no longer
   * loaded (extension disabled, removed, blocked by safe mode or removed
   * from the profile). The request cannot be attributed to a live owner and
   * approval would be refused as `revoked`, so the overlay closes silently;
   * no approval is recorded and no rule is written.
   */
  private clearTransportRuleForRemovedOwner() {
    if (this.disposed) return;
    const request = this.transportRuleRequest();
    if (request === null || request.saving === true) return;
    if (!this.plugins.kernel.hasOwner(request.owner)) {
      this.clearTransportRule();
    }
  }

  private transportRuleAuditCommand(request: TransportRuleRequest): string {
    // Language-independent and matching the overlay preview: an empty listen
    // host binds loopback (the native side maps empty/remote bind hosts to
    // 127.0.0.1), remote auto ports print `auto`, dynamic targets print
    // `dynamic`. Scope/host/rule name live in structured audit fields.
    const bindHost = request.bindHost.length > 0
      ? request.bindHost
      : "127.0.0.1";
    const bindPort = request.kind === "remote" &&
        (request.bindPort === "0" || request.bindPort.length === 0)
      ? "auto"
      : request.bindPort;
    const target = request.dynamic
      ? "dynamic"
      : `${request.targetHost}:${request.targetPort}`;
    return clipAuditCommand(
      `${request.kind} ${bindHost}:${bindPort} → ${target}`,
    );
  }

  /**
   * Tunnel tab that should adopt a newly approved rule (null when none).
   * Connected tabs win: a disconnected active tab stays visible but cannot
   * start forwards, so a connected tab for the same host (or any connected
   * tab for a global rule) adopts the rule instead; a disconnected tab is
   * still updated as a fallback.
   */
  private tunnelForRuleScope(request: TransportRuleRequest): TunnelSession | null {
    const active = this.activeTunnel();
    if (request.scope === "host") {
      if (
        active !== null &&
        active.hostId === request.hostId &&
        active.status() === "connected"
      ) {
        return active;
      }
      let fallback: TunnelSession | null =
        active !== null && active.hostId === request.hostId ? active : null;
      for (const tunnel of this.tunnels.values()) {
        if (tunnel.hostId !== request.hostId) continue;
        if (tunnel.status() === "connected") return tunnel;
        fallback ??= tunnel;
      }
      return fallback;
    }
    if (active !== null && active.status() === "connected") return active;
    let fallback: TunnelSession | null = active;
    for (const tunnel of this.tunnels.values()) {
      if (tunnel.status() === "connected") return tunnel;
      fallback ??= tunnel;
    }
    return fallback;
  }

  private sendApproved(
    panelId: string,
    session: TerminalSession,
    command: string,
    origin: BlockOrigin,
    actor: string,
    decision: "allow" | "allowlist",
    at: number,
  ): boolean {
    if (this.blocksPanel() === panelId) this.closeBlocksPanel(false);
    if (this.paletteOpen()) this.closePalette(false);
    this.resetGhost();
    const sent = session.rerun(command, {
      origin,
      approval: { decision, actor, at },
    });
    if (!sent) {
      session.clearStagedCommand();
      this.bumpInputRevision();
      this.scheduleRefocus(panelId);
      return false;
    }
    this.bumpInputRevision();
    this.scheduleRefocus(panelId);
    return true;
  }

  /** Persists an AI explanation on the block and appends an audit event. */
  recordAiExplain(
    panelId: string,
    blockId: number,
    provider: AiProviderKind,
    model: string,
    text: string,
    local: boolean,
  ) {
    if (this.disposed) return;
    const session = this.sessionFor(panelId);
    const explanation: BlockAiExplain = {
      provider,
      model,
      text,
      createdAt: Date.now(),
      local,
    };
    if (session !== undefined) {
      if (!session.updateBlock(blockId, { aiExplain: explanation })) return;
    } else {
      const record = this.findPersistedRecord(panelId, blockId);
      if (record === undefined) return;
      this.historyRecords.set(
        this.historyRecords().map((entry) =>
          entry === record ? { ...entry, aiExplain: explanation } : entry,
        ),
      );
      this.markHistoryDirty();
    }
    const label = `${aiProviderName(provider)}${local ? " (local)" : ""}`;
    this.recordAudit({
      kind: "ai",
      blockId,
      detail: label,
      at: explanation.createdAt,
    });
  }

  /** Opens the trust rules push view (closes other overlays). */
  openTrustRules() {
    if (this.disposed) return;
    if (
      this.modalOpen() ||
      this.pasteConfirmPanel() !== ""
    ) {
      return;
    }
    if (this.trustRulesOpen()) return;
    if (this.paletteOpen()) this.closePalette(false);
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
    this.blockDetail.set(null);
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.trustRulesOpen.set(true);
  }

  closeTrustRules(returnFocus = true) {
    if (!this.trustRulesOpen()) return;
    this.trustRulesOpen.set(false);
    if (returnFocus && !this.disposed && this.view() === "terminal") {
      this.scheduleRefocus(this.focusedPanel());
    }
  }

  /** Opens the block detail push view for one captured block. */
  openBlockDetail(panelId: string, blockId: number): boolean {
    if (this.disposed) return false;
    if (
      this.modalOpen() ||
      this.pasteConfirmPanel() !== "" ||
      this.trustRulesOpen()
    ) {
      return false;
    }
    const session = this.sessionFor(panelId);
    const exists =
      session !== undefined
        ? session.blockById(blockId) !== null
        : this.findPersistedRecord(panelId, blockId) !== undefined;
    if (!exists) return false;
    if (this.paletteOpen()) this.closePalette(false);
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.blockDetail.set({ panelId, blockId });
    return true;
  }

  closeBlockDetail(returnFocus = true) {
    const target = this.blockDetail();
    if (target === null) return;
    this.blockDetail.set(null);
    if (returnFocus && !this.disposed && this.view() === "terminal") {
      this.scheduleRefocus(target.panelId);
    }
  }

  /** Toggles the star flag on a captured block (detail object menu). */
  toggleBlockStar(panelId: string, blockId: number): boolean {
    if (this.disposed) return false;
    const session = this.sessionFor(panelId);
    if (session !== undefined) {
      const block = session.blockById(blockId);
      if (block === null) return false;
      return session.updateBlock(blockId, { starred: !block.starred });
    }
    const record = this.findPersistedRecord(panelId, blockId);
    if (record === undefined) return false;
    this.historyRecords.set(
      this.historyRecords().map((entry) =>
        entry === record ? { ...entry, starred: !entry.starred } : entry,
      ),
    );
    this.markHistoryDirty();
    return true;
  }

  /** Deletes a finished captured block; closes detail when it showed it. */
  deleteBlock(panelId: string, blockId: number): boolean {
    if (this.disposed) return false;
    const session = this.sessionFor(panelId);
    if (session !== undefined) {
      if (!session.removeBlock(blockId)) return false;
    } else {
      const record = this.findPersistedRecord(panelId, blockId);
      if (record === undefined) return false;
      this.historyRecords.set(
        this.historyRecords().filter((entry) => entry !== record),
      );
      this.markHistoryDirty();
    }
    const detail = this.blockDetail();
    if (detail !== null && detail.panelId === panelId && detail.blockId === blockId) {
      this.blockDetail.set(null);
      this.scheduleRefocus(panelId);
    }
    return true;
  }

  dismissTrustToast() {
    this.clearTrustToast();
  }

  private showTrustToast(toast: TrustToast) {
    this.trustToast.set(toast);
    if (this.trustToastTimer !== null) clearTimeout(this.trustToastTimer);
    this.trustToastTimer = setTimeout(() => {
      this.trustToastTimer = null;
      if (!this.disposed) this.trustToast.set(null);
    }, TRUST_TOAST_MS);
  }

  private clearTrustToast() {
    if (this.trustToastTimer !== null) {
      clearTimeout(this.trustToastTimer);
      this.trustToastTimer = null;
    }
    if (this.trustToast() !== null) this.trustToast.set(null);
  }

  private clearApproval() {
    if (this.ruleApprovalRequest() !== null) this.ruleApprovalRequest.set(null);
    if (this.terminalWriteRequest() !== null) this.terminalWriteRequest.set(null);
    if (this.sessionCloseRequest() !== null) this.sessionCloseRequest.set(null);
    if (this.blockDeleteRequest() !== null) this.blockDeleteRequest.set(null);
    this.clearAiExplain();
    this.clearTransportRule();
    const request = this.approvalRequest();
    if (request === null) return;
    this.approvalRequest.set(null);
    if (request.agentSessionId !== null) {
      this.sessions
        .get(request.agentSessionId)
        ?.settleAgentAsk("refused", request.command);
    }
  }

  private closePushViews() {
    if (this.trustRulesOpen()) this.trustRulesOpen.set(false);
    if (this.blockDetail() !== null) this.blockDetail.set(null);
    this.closeThemeEditor();
    if (this.settingsGroup() !== "") this.settingsGroup.set("");
    if (this.keybarEditorOpen()) this.keybarEditorOpen.set(false);
    this.closeHostsPush();
    if (this.keyLibraryReturn() !== null) {
      this.keyLibraryReturn.set(null);
      this.hostsTab.set("hosts");
    }
  }

  /**
   * Current ability to inject a command into `panelId`'s prompt. Actions use
   * the fresh native foreground check; `fresh = false` is a UI hint that
   * avoids a native query on every render/block tick.
   */
  commandGate(panelId: string, fresh = true): CommandGate {
    const session = this.sessionFor(panelId);
    if (
      session === undefined ||
      !(fresh ? session.canRerun() : session.canRerunHint())
    ) {
      return "busy";
    }
    return session.inputLine.isEmptyKnown() ? "ok" : "prompt";
  }

  /**
   * Opens the rerun confirmation for a captured command; false when not
   * allowed. OSC 133 is untrusted in-band text, so rerun always asks first
   * (showing the sanitized full command) and rejects multi-line or
   * control/bidi/zero-width commands.
   */
  rerunBlock(panelId: string, command: string): boolean {
    if (
      this.disposed ||
      this.modalOpen() ||
      this.pasteConfirmPanel() !== "" ||
      this.searchPanel() !== "" ||
      this.trustRulesOpen() ||
      this.blockDetail() !== null
    ) {
      return false;
    }
    const session = this.sessionFor(panelId);
    if (session === undefined || this.commandGate(panelId) !== "ok") {
      return false;
    }
    if (!isRerunAllowed(command)) return false;
    const trimmed = command.trim();
    // The overlay must show the whole command that will be sent, so reject
    // commands longer than the preview bound instead of truncating them.
    if (trimmed.length > MAX_RERUN_CONFIRM_CHARS) return false;
    this.resetGhost();
    this.pendingRerun = trimmed;
    this.confirmKind.set("rerun");
    this.pasteConfirmLines.set(0);
    this.pasteConfirmFirstLine.set("");
    this.rerunConfirmCommand.set(sanitizeInlineText(trimmed));
    this.pasteConfirmPanel.set(panelId);
    return true;
  }

  /**
   * Pastes the clipboard into `panelId` (default: focused pane): single-line
   * text goes straight to the shell; any line break opens the confirmation
   * overlay (design spec §4 paste protection) first.
   */
  async requestPaste(panelId?: string) {
    if (this.disposed) return;
    const panel = panelId ?? this.focusedPanel();
    if (!this.panelSessions.has(panel)) return;
    if (this.searchPanel() !== "") return;
    if (this.pasteConfirmPanel() !== "") return;
    if (this.paletteOpen()) return;
    if (this.modalOpen()) return;
    if (this.trustRulesOpen() || this.blockDetail() !== null) return;
    if (this.sessionFor(panel) === undefined) return;
    let text = "";
    try {
      text = await Clipboard.readText();
    } catch {
      // Empty or unavailable clipboard: paste does nothing.
      return;
    }
    if (this.disposed || text.length === 0) return;
    // Search, a confirmation, the palette or a focus change may have happened
    // while the clipboard read was pending; do not overlap overlays or paste
    // into a reordered state.
    if (this.searchPanel() !== "") return;
    if (this.pasteConfirmPanel() !== "") return;
    if (this.paletteOpen()) return;
    if (this.modalOpen()) return;
    if (this.trustRulesOpen() || this.blockDetail() !== null) return;
    if (this.focusedPanel() !== panel) return;
    if (!this.panelSessions.has(panel)) return;
    const session = this.sessionFor(panel);
    if (session === undefined) return;
    if (this.blocksPanel() === panel) this.closeBlocksPanel(false);
    this.resetGhost();
    if (!needsPasteConfirmation(text)) {
      session.pasteText(text);
      this.bumpInputRevision();
      return;
    }
    const summary = pasteSummary(text);
    this.pendingPaste = text;
    this.confirmKind.set("paste");
    this.rerunConfirmCommand.set("");
    this.pasteConfirmLines.set(summary.lines);
    this.pasteConfirmFirstLine.set(summary.firstLine);
    this.pasteConfirmPanel.set(panel);
  }

  /** Confirms the pending paste, rerun or AI-command confirmation overlay. */
  confirmPaste() {
    if (this.confirmKind() === "rerun") {
      this.confirmRerun();
      return;
    }
    if (this.confirmKind() === "ai-command") {
      this.confirmAiCommand();
      return;
    }
    const panel = this.pasteConfirmPanel();
    if (panel === "") return;
    const text = this.pendingPaste;
    this.clearPasteConfirm();
    const session = this.sessionFor(panel);
    if (session === undefined) return;
    this.resetGhost();
    session.pasteText(text);
    this.bumpInputRevision();
    this.scheduleRefocus(panel);
  }

  /** Confirms the pending rerun and sends the captured command to the shell. */
  confirmRerun() {
    const panel = this.pasteConfirmPanel();
    if (panel === "" || this.confirmKind() !== "rerun") return;
    const command = this.pendingRerun;
    this.clearPasteConfirm();
    const session = this.sessionFor(panel);
    if (session === undefined) return;
    this.resetGhost();
    if (!session.rerun(command)) {
      this.bumpInputRevision();
      this.scheduleRefocus(panel);
      return;
    }
    this.bumpInputRevision();
    if (this.blocksPanel() === panel) this.closeBlocksPanel(false);
    this.scheduleRefocus(panel);
  }

  /** Opens the Ctrl+K command palette (global overlay; closes other overlays). */
  openPalette() {
    if (this.disposed) return;
    if (this.pasteConfirmPanel() !== "") return;
    if (this.modalOpen()) return;
    if (this.paletteOpen()) {
      this.paletteFocusTick.update((tick) => tick + 1);
      return;
    }
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
    this.closePushViews();
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.paletteOpen.set(true);
    this.paletteFocusTick.update((tick) => tick + 1);
  }

  closePalette(returnFocus = true) {
    if (!this.paletteOpen()) return;
    this.paletteOpen.set(false);
    if (returnFocus && !this.disposed) {
      this.scheduleRefocus(this.focusedPanel());
    }
  }

  togglePalette() {
    if (this.paletteOpen()) this.closePalette();
    else this.openPalette();
  }

  /**
   * Opens the confirmation gate for an AI/snippet command generated by a
   * model or palette action. The command is never run without this overlay.
   */
  requestAiCommand(panelId: string, command: string): boolean {
    if (
      this.disposed ||
      this.ruleApprovalRequest() !== null ||
      this.terminalWriteRequest() !== null ||
      this.sessionCloseRequest() !== null ||
      this.blockDeleteRequest() !== null ||
      this.aiExplainRequest() !== null ||
      this.transportRuleRequest() !== null ||
      this.approvalRequest() !== null ||
      this.modalOpen() ||
      this.pasteConfirmPanel() !== "" ||
      this.searchPanel() !== "" ||
      this.trustRulesOpen() ||
      this.blockDetail() !== null ||
      this.keybarEditorOpen() ||
      this.activeTunnel()?.formOpen() === true ||
      (this.activeSftp()?.conflict() ?? null) !== null
    ) {
      return false;
    }
    const session = this.sessionFor(panelId);
    if (session === undefined || this.commandGate(panelId) !== "ok") {
      return false;
    }
    if (!isRerunAllowed(command)) return false;
    const trimmed = command.trim();
    if (trimmed.length > MAX_RERUN_CONFIRM_CHARS) return false;
    if (this.paletteOpen()) this.closePalette(false);
    this.resetGhost();
    this.pendingAiCommand = trimmed;
    this.confirmKind.set("ai-command");
    this.pasteConfirmLines.set(0);
    this.pasteConfirmFirstLine.set("");
    this.rerunConfirmCommand.set(sanitizeInlineText(trimmed));
    this.pasteConfirmPanel.set(panelId);
    return true;
  }

  private confirmAiCommand() {
    const panel = this.pasteConfirmPanel();
    if (panel === "" || this.confirmKind() !== "ai-command") return;
    const command = this.pendingAiCommand;
    this.clearPasteConfirm();
    const session = this.sessionFor(panel);
    if (session === undefined) return;
    this.resetGhost();
    if (!session.rerun(command)) {
      this.bumpInputRevision();
      this.scheduleRefocus(panel);
      return;
    }
    this.bumpInputRevision();
    if (this.blocksPanel() === panel) this.closeBlocksPanel(false);
    this.scheduleRefocus(panel);
  }

  /**
   * Sends a validated single-line command into the prompt without Enter
   * (palette snippets / AI preview insertion). Returns false when refused.
   */
  injectCommand(panelId: string, command: string): boolean {
    if (
      this.disposed ||
      this.modalOpen() ||
      this.pasteConfirmPanel() !== "" ||
      this.searchPanel() !== ""
    ) {
      return false;
    }
    const session = this.sessionFor(panelId);
    if (session === undefined || this.commandGate(panelId) !== "ok") {
      return false;
    }
    if (!isRerunAllowed(command)) return false;
    // The fresh command gate above already ran; reuse the session's cached
    // eligibility view instead of issuing a second native foreground query.
    if (!session.injectInput(command.trim(), false)) return false;
    this.resetGhost();
    this.bumpInputRevision();
    return true;
  }

  /** TerminalPane input path: feed the tracker and refresh ghost completion. */
  noteInput(panelId: string, update: InputUpdate) {
    if (this.disposed) return;
    const session = this.sessionFor(panelId);
    if (session !== undefined) {
      const gateKey = `${session.canRerunHint() ? "1" : "0"}:${
        session.inputLine.isEmptyKnown() ? "1" : "0"
      }`;
      if (this.inputGateKeys.get(panelId) !== gateKey) {
        this.inputGateKeys.set(panelId, gateKey);
        this.bumpInputRevision();
      }
    }
    if (session === undefined) {
      this.resetGhost();
      return;
    }
    this.clearGhostRequest();
    const line = session.inputLine.current();
    if (update.submitted.length > 0 || line.length === 0) {
      this.dismissedGhostLine = "";
    }
    // Pure JS gates run before any extra foreground query; `userInput`
    // already supplied a cached Windows hint / fresh Unix check.
    if (
      panelId !== this.focusedPanel() ||
      !update.changed ||
      update.submitted.length > 0 ||
      line.length === 0 ||
      line.length > GHOST_PREFIX_MAX_CHARS ||
      line === this.dismissedGhostLine ||
      !session.inputLine.isKnown() ||
      update.foreground === false ||
      !this.ghostVisibleContext() ||
      session.status() !== "running" ||
      session.blockState() === "running" ||
      !this.config.ai.ghostCompletion
    ) {
      this.clearGhost();
      return;
    }
    const local = historyCompletion(session.inputLine.history(), line);
    if (
      local !== null &&
      local.length <= GHOST_SUFFIX_MAX_CHARS &&
      isRerunAllowed(`${line}${local}`)
    ) {
      this.setGhost(panelId, line, local, "history");
      return;
    }
    this.clearGhost();
    if (this.canModelComplete(line)) {
      this.scheduleModelGhost(panelId, session, line);
    }
  }

  /**
   * Mobile touch key bar (design spec §7.6): sends bytes straight to the
   * focused session and returns focus to the terminal, so a key tap never
   * steals the input focus or closes the soft keyboard. Refused while an
   * overlay owns the screen, matching the terminal's own input gating.
   */
  sendTouchKey(data: string): boolean {
    if (this.disposed || data.length === 0) return false;
    if (this.view() !== "terminal") return false;
    if (
      this.modalOpen() ||
      this.pasteConfirmPanel() !== "" ||
      this.searchPanel() !== "" ||
      this.paletteOpen() ||
      this.trustRulesOpen() ||
      this.blockDetail() !== null ||
      this.keybarEditorOpen()
    ) {
      return false;
    }
    const panel = this.focusedPanel();
    const session = this.sessionFor(panel);
    if (session === undefined) return false;
    const update = session.userInput(data);
    this.noteInput(panel, update);
    this.scheduleRefocus(panel);
    return true;
  }

  /** Tab accepts the visible ghost suffix as keyboard input. */
  acceptGhost() {
    const panel = this.ghostPanel();
    if (panel === "" || panel !== this.focusedPanel()) return;
    const session = this.sessionFor(panel);
    if (session === undefined) {
      this.resetGhost();
      return;
    }
    const prefix = this.ghostPrefix();
    const suffix = this.ghostSuffix();
    this.clearGhostRequest();
    this.clearGhost();
    if (!session.acceptCompletion(prefix, suffix)) return;
    this.dismissedGhostLine = session.inputLine.current();
    this.bumpInputRevision();
  }

  /** Esc ignores the visible ghost suggestion for the current line. */
  dismissGhost() {
    if (this.ghostPanel() === "") return;
    const panel = this.focusedPanel();
    const session = this.sessionFor(panel);
    const line = session?.inputLine.current() ?? "";
    this.resetGhost();
    this.dismissedGhostLine = line;
  }

  /**
   * Stores the latest live config so ghost completion follows settings, and
   * keeps the locale used for AI prompts (extension-requested explanations)
   * in step with the screen.
   */
  configure(next: AppConfig, locale?: string) {
    if (this.disposed) return;
    if (locale !== undefined) this.aiLocale = locale;
    const nextPluginSettings = clonePluginSettings(next.pluginSettings);
    const previousPluginSettings = this.persistedPluginSettings;
    this.persistedPluginSettings = nextPluginSettings;
    this.reconcilePluginSettings(previousPluginSettings, nextPluginSettings);
    // Only follow the user profile when the config's disabled list actually
    // changed, so an unrelated config refresh keeps an in-memory toggle whose
    // profile write failed.
    const prevProfileDisabled = this.config.profileUser.disabled;
    const nextProfileDisabled = next.profileUser.disabled;
    const profileChanged =
      prevProfileDisabled.length !== nextProfileDisabled.length ||
      prevProfileDisabled.some(
        (id, index) => id !== nextProfileDisabled[index],
      );
    if (profileChanged) {
      const previousUserDisabled = this.userDisabled;
      this.userDisabled = new Set(nextProfileDisabled);
      this.reconcileUserProfile(previousUserDisabled, this.userDisabled);
    }
    // Once the file's disabled list matches the in-memory choice, an earlier
    // failed profile write is no longer pending; clear its warning banner.
    // Deferred because configure runs inside a reactive effect.
    if (
      nextProfileDisabled.length === this.userDisabled.size &&
      nextProfileDisabled.every((id) => this.userDisabled.has(id))
    ) {
      setTimeout(() => {
        if (this.disposed) return;
        const persisted = this.config.profileUser.disabled;
        if (
          this.profileStorageFailed() &&
          persisted.length === this.userDisabled.size &&
          persisted.every((id) => this.userDisabled.has(id))
        ) {
          this.profileStorageFailed.set(false);
        }
      }, 0);
    }
    const prev = this.config;
    this.config = next;
    if (
      prev.copyOnSelect !== next.copyOnSelect ||
      prev.shell !== next.shell
    ) {
      for (const session of this.sessions.values()) {
        session.setCopyOnSelect(next.copyOnSelect);
        session.setShell(next.shell);
      }
    }
    this.updateModelGhostReady();
    const ghostChanged =
      prev.ai.ghostCompletion !== next.ai.ghostCompletion ||
      prev.ai.provider !== next.ai.provider ||
      prev.ai.endpoint !== next.ai.endpoint ||
      prev.ai.model !== next.ai.model ||
      prev.ai.apiKeyEnv !== next.ai.apiKeyEnv;
    if (!ghostChanged) return;
    this.clearGhostRequest();
    if (!next.ai.ghostCompletion || next.ai.provider === null) {
      this.clearGhost();
    } else if (this.ghostSource() === "model") {
      this.clearGhost();
    }
  }

  /** Dismisses the pending confirmation overlay without sending anything. */
  cancelPaste(returnFocus = true) {
    if (this.pasteConfirmPanel() === "") return;
    const panel = this.pasteConfirmPanel();
    this.clearPasteConfirm();
    if (returnFocus && !this.disposed) this.scheduleRefocus(panel);
  }

  /**
   * Returns keyboard focus to the terminal after the overlay state has
   * rendered (the Terminal is read-only while a confirmation is open, so a
   * synchronous `focus()` would be dropped). Skips if focus moved, another
   * overlay is open, or the panel closed before the callback runs.
   */
  private scheduleRefocus(panel: string) {
    setTimeout(() => {
      if (this.disposed) return;
      if (this.view() !== "terminal") return;
      if (this.focusedPanel() !== panel) return;
      if (this.panelSessions.get(panel) === undefined) return;
      if (this.pasteConfirmPanel() !== "") return;
      if (this.searchPanel() === panel) return;
      if (this.paletteOpen()) return;
      if (this.modalOpen()) return;
      if (this.trustRulesOpen()) return;
      if (this.blockDetail() !== null) return;
      this.sessionFor(panel)?.focus(panel);
    }, 0);
  }

  private clearPasteConfirm() {
    this.pendingPaste = "";
    this.pendingRerun = "";
    this.pendingAiCommand = "";
    this.pasteConfirmPanel.set("");
    this.confirmKind.set("paste");
    this.pasteConfirmLines.set(0);
    this.pasteConfirmFirstLine.set("");
    this.rerunConfirmCommand.set("");
  }

  setSearchQuery(value: string) {
    if (this.searchPanel() === "") return;
    const clamped =
      value.length > MAX_QUERY_CHARS ? value.slice(0, MAX_QUERY_CHARS) : value;
    if (clamped === this.searchQuery()) return;
    this.searchQuery.set(clamped);
    if (clamped.length === 0) {
      this.refreshSearch();
      return;
    }
    this.scheduleSearch();
  }

  toggleSearchCase() {
    if (this.searchPanel() === "") return;
    this.searchCaseSensitive.update((value) => !value);
    this.refreshSearch();
  }

  toggleSearchRegex() {
    if (this.searchPanel() === "") return;
    this.searchRegex.update((value) => !value);
    this.refreshSearch();
  }

  /** Enter / down or Shift+Enter / up; wraps around the match list. */
  nextSearch(delta: 1 | -1) {
    if (this.searchPanel() === "") return;
    const total = this.searchTotal();
    if (total <= 0) return;
    const next = stepMatch(this.searchIndex(), delta, total);
    if (next === this.searchIndex()) return;
    this.searchIndex.set(next);
    this.updateSearchMatch();
  }

  /** Esc / close: clears the search and returns focus to the terminal. */
  closeSearch(returnFocus = true) {
    if (this.searchPanel() === "") return;
    const panel = this.searchPanel();
    this.resetSearch();
    if (returnFocus && !this.disposed) this.sessionFor(panel)?.focus(panel);
  }

  /** Re-reads the pane text and recomputes matches for the current query. */
  refreshSearch() {
    const panel = this.searchPanel();
    if (panel === "") return;
    this.clearSearchTimer();
    const query = this.searchQuery();
    const seq = ++this.searchSeq;
    if (query.length === 0) {
      this.clearSearchResults();
      return;
    }
    const session = this.sessionFor(panel);
    if (session === undefined) {
      this.clearSearchResults();
      return;
    }
    const options = {
      caseSensitive: this.searchCaseSensitive(),
      regex: this.searchRegex(),
    };
    void session
      .text(panel)
      .then((text) => {
        if (this.disposed || this.searchSeq !== seq) return;
        if (this.searchPanel() !== panel) return;
        const result = findMatches(text, query, options);
        this.searchLines = splitSearchLines(text);
        this.searchMatches = result.matches;
        this.searchInvalid.set(result.invalid);
        this.searchTruncated.set(result.truncated);
        this.searchTotal.set(result.matches.length);
        this.searchIndex.set(0);
        this.updateSearchMatch();
      })
      .catch(() => {
        if (this.disposed || this.searchSeq !== seq) return;
        if (this.searchPanel() !== panel) return;
        this.clearSearchResults();
      });
  }

  /** DockArea reports a new controlled layout (drag, resize, normalized ids). */
  handleLayoutChange(layout: DockAreaLayout) {
    if (this.disposed) return;
    const current = this.layout();
    if (groupCount(layout) > MAX_PANES) {
      // A drag-split beyond the pane cap is refused: pass the previous
      // layout back as a new value so the controlled area restores it.
      if (current !== null) this.layout.set({ ...current });
      return;
    }
    this.layout.set(layout);
    const focused = this.focusedPanel();
    if (!allPanels(layout).includes(focused)) {
      const fallback = firstPanel(layout);
      if (fallback !== null) this.focusPanel(fallback);
    }
  }

  /** DockArea reports a panel became its group's displayed tab. */
  handlePanelActive(panelId: string, active: boolean) {
    if (this.disposed || !active) return;
    if (!this.panelSessions.has(panelId)) return;
    this.focusPanel(panelId);
  }

  /** DockArea reports a panel left the area for good (idempotent with our own close). */
  handlePanelRemove(panelId: string) {
    if (this.disposed) return;
    if (!this.panelSessions.has(panelId)) return;
    this.forgetPanel(panelId);
  }

  /** Contributes first-party Ctrl+K commands through the public commands API. */
  private registerCoreCommands(): void {
    for (const def of BUILTIN_COMMANDS) {
      try {
        this.plugins.api.commands.register("core", {
          id: def.id,
          title: () => t(def.titleKey),
          run: () => {
            def.run(this);
          },
        });
      } catch (cause) {
        this.plugins.kernel.report(
          "core",
          "error",
          `core command ${def.id} failed to register: ${cause instanceof Error ? cause.message : String(cause)}`,
          "ERR_KERNEL_COMMAND_FAILED",
        );
      }
    }
  }

  /** Contributes first-party CRT themes through the public themes API. */
  private registerCoreThemes(): void {
    CORE_CRT_THEME_DEFS.forEach((def, index) => {
      try {
        this.plugins.api.themes.register("core", {
          id: def.id,
          label: () => t(def.labelKey),
          hint: () => t(def.hintKey),
          accent: def.accent,
          cursorSlot: def.cursorSlot,
          ...(def.palette === undefined ? {} : { palette: def.palette }),
          order: index,
        });
      } catch (cause) {
        this.plugins.kernel.report(
          "core",
          "error",
          `core theme ${def.id} failed to register: ${cause instanceof Error ? cause.message : String(cause)}`,
          "ERR_KERNEL_THEME_FAILED",
        );
      }
    });
  }

  /** Registered themes visible to the host UI (core + extensions + custom). */
  themeList(): ThemeInfo[] {
    return this.plugins.kernel.listThemes();
  }

  /** One registered theme by id, or `undefined` when unavailable. */
  themeInfo(id: string): ThemeInfo | undefined {
    return this.plugins.kernel.themeInfo(id);
  }

  /** Locally registered custom themes in picker order. */
  customThemeList(): CustomThemeRecord[] {
    return this.customThemeRecords();
  }

  /**
   * Saves a user-edited palette as a custom theme (create when `id` is
   * omitted, replace when it names an existing custom theme). Persists the
   * bounded list to the injected theme store and registers it through the
   * public themes API so the picker and terminal surface update live.
   */
  saveCustomTheme(input: {
    id?: string;
    label: string;
    accent: ThemeAccent;
    cursorSlot: number;
    background: string;
    ansi: readonly string[];
  }): CustomThemeSaveResult {
    const label = sanitizeThemeLabel(input.label);
    if (label.length === 0) return { ok: false, error: "label" };
    const palette = normalizeCustomPalette(input.background, input.ansi);
    if (palette === null) return { ok: false, error: "palette" };
    if (
      !Number.isInteger(input.cursorSlot) ||
      input.cursorSlot < 0 ||
      input.cursorSlot > 15
    ) {
      return { ok: false, error: "cursor" };
    }
    if (
      input.accent !== "brand" &&
      input.accent !== "warning" &&
      input.accent !== "primary"
    ) {
      return { ok: false, error: "accent" };
    }
    const { background, ansi } = palette;
    const records = this.customThemeRecords();
    const existing =
      input.id === undefined
        ? undefined
        : records.find((record) => record.id === input.id);
    if (input.id !== undefined && existing === undefined) {
      return { ok: false, error: "missing" };
    }
    let id: string;
    let next: CustomThemeRecord[];
    if (existing !== undefined) {
      id = existing.id;
      const updated: CustomThemeRecord = {
        ...existing,
        label,
        accent: input.accent,
        cursorSlot: input.cursorSlot,
        background,
        ansi,
      };
      next = records.map((record) => (record.id === id ? updated : record));
    } else {
      if (records.length >= MAX_CUSTOM_THEMES) {
        return { ok: false, error: "limit" };
      }
      const taken = new Set(this.themeList().map((theme) => theme.id));
      id = customThemeIdFor(label, taken);
      next = [
        ...records,
        {
          id,
          label,
          accent: input.accent,
          cursorSlot: input.cursorSlot,
          background,
          ansi,
        },
      ];
    }
    const record = next.find((entry) => entry.id === id)!;
    const index = next.indexOf(record);
    const oldDisposer = this.customThemeDisposers.get(id);
    if (oldDisposer !== undefined) {
      try {
        oldDisposer();
      } catch {
        // The old registration is already gone; continue with the new one.
      }
      this.customThemeDisposers.delete(id);
    }
    try {
      this.registerCustomThemeRecord(record, index);
    } catch {
      // Roll back to the previous record when the new registration is
      // rejected; only possible if the registry limit changed under us.
      if (existing !== undefined) {
        try {
          this.registerCustomThemeRecord(existing, records.indexOf(existing));
        } catch {
          // Best effort: the kernel remains authoritative.
        }
      }
      return { ok: false, error: "rejected" };
    }
    this.customThemeRecords.set(next);
    this.themeModified = true;
    this.queueThemePersist();
    return { ok: true, id };
  }

  /** Removes one custom theme; returns false when the id is unknown. */
  removeCustomTheme(id: string): boolean {
    const records = this.customThemeRecords();
    if (!records.some((record) => record.id === id)) return false;
    const disposer = this.customThemeDisposers.get(id);
    if (disposer !== undefined) {
      try {
        disposer();
      } catch {
        // The kernel removes it on dispose; keep the list authoritative.
      }
      this.customThemeDisposers.delete(id);
    }
    this.customThemeRecords.set(records.filter((record) => record.id !== id));
    this.themeModified = true;
    this.queueThemePersist();
    return true;
  }

  private registerCustomThemeRecord(record: CustomThemeRecord, index: number) {
    const disposer = this.plugins.api.themes.register(
      CUSTOM_THEME_OWNER,
      {
        id: record.id,
        label: record.label,
        hint: () => t("settings.themeCustomHint"),
        accent: record.accent,
        cursorSlot: record.cursorSlot,
        palette: { background: record.background, ansi: record.ansi },
        order: 1000 + index,
      },
      { replace: false },
    );
    this.customThemeDisposers.set(record.id, disposer);
  }

  private loadThemes() {
    const persistence = this.themePersistence;
    if (persistence === null) {
      this.themeLoadDone = true;
      return;
    }
    let text: string | null | Promise<string | null>;
    try {
      text = persistence.read();
    } catch {
      this.themeReadFailed = true;
      this.themeLoadDone = true;
      this.themeStorageFailed.set(true);
      return;
    }
    if (isPromiseLike(text)) {
      void Promise.resolve(text).then(
        (value) => this.applyLoadedThemes(value),
        () => {
          if (this.disposed) return;
          this.themeReadFailed = true;
          this.themeLoadDone = true;
          this.themeStorageFailed.set(true);
        },
      );
    } else {
      this.applyLoadedThemes(text);
    }
  }

  private applyLoadedThemes(text: string | null) {
    if (this.disposed) return;
    if (this.themeReadFailed) {
      this.themeLoadDone = true;
      return;
    }
    const loaded = parseCustomThemes(text);
    const current = this.customThemeRecords();
    const modified = this.themeModified;
    const otherIds = new Set(
      this.themeList()
        .filter((theme) => theme.owner !== CUSTOM_THEME_OWNER)
        .map((theme) => theme.id),
    );
    const taken = new Set(this.themeList().map((theme) => theme.id));
    let changed = false;
    const merged: CustomThemeRecord[] = modified ? [...current] : [];
    for (const record of current) taken.add(record.id);
    for (const record of loaded) {
      if (otherIds.has(record.id)) {
        changed = true;
        continue;
      }
      let candidate = record;
      if (taken.has(record.id)) {
        // A theme created before the async read resolved kept this id;
        // preserve the persisted palette under a fresh unique id.
        candidate = {
          ...record,
          id: customThemeIdFor(record.label, taken),
        };
        changed = true;
      }
      if (merged.length >= MAX_CUSTOM_THEMES) {
        changed = true;
        continue;
      }
      if (taken.has(candidate.id)) continue;
      taken.add(candidate.id);
      merged.push(candidate);
    }
    const finalRecords: CustomThemeRecord[] = [];
    for (const record of merged) {
      if (this.customThemeDisposers.has(record.id)) {
        finalRecords.push(record);
        continue;
      }
      try {
        this.registerCustomThemeRecord(record, finalRecords.length);
        finalRecords.push(record);
      } catch {
        // A record colliding with the registry or over a limit is skipped
        // and cleaned out of storage on the next write.
        changed = true;
      }
    }
    const differs =
      finalRecords.length !== current.length ||
      finalRecords.some((record, index) => record !== current[index]);
    if (differs) this.customThemeRecords.set(finalRecords);
    this.themeLoadDone = true;
    if (this.themeModified || this.themeWriteQueued || changed) {
      this.themeWriteQueued = false;
      this.queueThemePersist();
    }
  }

  private queueThemePersist() {
    const persistence = this.themePersistence;
    if (persistence === null) return;
    // Do not overwrite stored themes after a failed read or before the
    // initial read has merged; wait for applyLoadedThemes instead.
    if (this.themeReadFailed) return;
    if (!this.themeLoadDone) {
      this.themeWriteQueued = true;
      return;
    }
    const content = serializeCustomThemes(this.customThemeRecords());
    const write = async () => {
      try {
        const result = persistence.write(content);
        if (isPromiseLike(result)) await result;
        if (!this.disposed) this.themeStorageFailed.set(false);
      } catch {
        if (!this.disposed) this.themeStorageFailed.set(true);
      }
    };
    this.themeWriteTail = this.themeWriteTail.then(write, write);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.unsubscribeTrust !== null) {
      try {
        this.unsubscribeTrust();
      } catch {
        // The backend is gone; nothing left to unsubscribe from.
      }
      this.unsubscribeTrust = null;
    }
    this.flushTrust();
    this.flushHistory();
    this.clearSearchTimer();
    this.searchSeq += 1;
    this.searchPanel.set("");
    this.searchQuery.set("");
    this.clearSearchResults();
    this.blocksPanel.set("");
    this.paletteOpen.set(false);
    this.themeEditorConfirmDelete.set(false);
    this.themeEditorSeed.set(null);
    if (this.closeConfirmRequest() !== null) this.closeConfirmRequest.set(null);
    this.clearApproval();
    this.clearHostKeyRequest();
    this.dismissHostCredential();
    this.hostConnectError.set("");
    this.trustRulesOpen.set(false);
    this.blockDetail.set(null);
    this.agentRadarOpen.set(false);
    this.clearTrustToast();
    this.resetGhost();
    this.clearPasteConfirm();
    for (const session of this.sessions.values()) {
      this.plugins.kernel.emit("session.disconnect", { session: session.id });
      session.dispose();
    }
    for (const tunnel of this.tunnels.values()) {
      tunnel.dispose();
    }
    this.tunnels.clear();
    for (const sftp of this.sftps.values()) {
      sftp.dispose();
    }
    this.sftps.clear();
    this.sessions.clear();
    this.panelSessions.clear();
    this.panelKinds.clear();
    this.sessionHistoryKeys.clear();
    if (this.unsubscribePluginUi !== null) {
      this.unsubscribePluginUi();
      this.unsubscribePluginUi = null;
    }
    if (this.unsubscribePluginSettings !== null) {
      this.unsubscribePluginSettings();
      this.unsubscribePluginSettings = null;
    }
    this.extensionControl.dispose();
    this.inputGateKeys.clear();
  }

  private ghostVisibleContext(): boolean {
    return (
      !this.paletteOpen() &&
      this.searchPanel() === "" &&
      this.pasteConfirmPanel() === "" &&
      this.blocksPanel() === "" &&
      !this.modalOpen() &&
      !this.agentRadarOpen() &&
      !this.trustRulesOpen() &&
      this.blockDetail() === null
    );
  }

  private canModelComplete(line: string): boolean {
    return this.modelGhostReady && line.length <= GHOST_PREFIX_MAX_CHARS;
  }

  /** Re-evaluates the local-model ghost gate after a config change. */
  private updateModelGhostReady() {
    const ai = this.config.ai;
    if (!ai.ghostCompletion || ai.provider === null || !isLocalAiConfig(ai)) {
      this.modelGhostReady = false;
      return;
    }
    try {
      // Missing model/key or an invalid endpoint is a config guidance state,
      // not something ghost completion should report per keystroke.
      resolveAi(ai);
      this.modelGhostReady = true;
    } catch {
      this.modelGhostReady = false;
    }
  }

  private bumpInputRevision() {
    this.inputRevision.update((value) => value + 1);
  }

  private scheduleModelGhost(
    panelId: string,
    session: TerminalSession,
    line: string,
  ) {
    const seq = ++this.ghostSeq;
    const controller = new AbortController();
    this.ghostAbort = controller;
    const ai = this.config.ai;
    this.ghostTimer = setTimeout(() => {
      this.ghostTimer = null;
      void chatComplete(ai, buildGhostMessages(line), {
        signal: controller.signal,
      })
        .then((result) => {
          if (this.ghostAbort === controller) this.ghostAbort = null;
          if (this.disposed || this.ghostSeq !== seq) return;
          if (this.focusedPanel() !== panelId) return;
          if (this.sessionFor(panelId) !== session) return;
          if (!this.ghostVisibleContext()) return;
          if (!session.shellInForeground()) return;
          if (session.blockState() === "running") return;
          if (!session.inputLine.isKnown()) return;
          if (session.inputLine.current() !== line) return;
          const candidate = extractCommandCandidate(result.text);
          if (
            candidate.length === 0 ||
            candidate.length > GHOST_CANDIDATE_MAX_CHARS ||
            candidate.length <= line.length ||
            !candidate.startsWith(line)
          ) {
            return;
          }
          const suffix = candidate.slice(line.length);
          if (
            suffix.length > GHOST_SUFFIX_MAX_CHARS ||
            !isRerunAllowed(candidate)
          ) {
            return;
          }
          this.setGhost(panelId, line, suffix, "model");
        })
        .catch(() => {
          if (this.ghostAbort === controller) this.ghostAbort = null;
          // Ghost completion is advisory; a failed request stays silent and
          // the terminal remains usable with history-only suggestions.
        });
    }, GHOST_DEBOUNCE_MS);
  }

  private setGhost(
    panelId: string,
    prefix: string,
    suffix: string,
    source: "history" | "model",
  ) {
    if (this.ghostPanel() !== panelId) this.ghostPanel.set(panelId);
    if (this.ghostPrefix() !== prefix) this.ghostPrefix.set(prefix);
    if (this.ghostSuffix() !== suffix) this.ghostSuffix.set(suffix);
    if (this.ghostSource() !== source) this.ghostSource.set(source);
  }

  private clearGhost() {
    if (this.ghostPanel() !== "") this.ghostPanel.set("");
    if (this.ghostPrefix() !== "") this.ghostPrefix.set("");
    if (this.ghostSuffix() !== "") this.ghostSuffix.set("");
    if (this.ghostSource() !== "") this.ghostSource.set("");
  }

  private clearGhostRequest() {
    if (this.ghostTimer !== null) {
      clearTimeout(this.ghostTimer);
      this.ghostTimer = null;
    }
    if (this.ghostAbort !== null) {
      this.ghostAbort.abort();
      this.ghostAbort = null;
    }
    this.ghostSeq += 1;
  }

  private resetGhost() {
    this.clearGhostRequest();
    this.clearGhost();
    this.dismissedGhostLine = "";
  }

  private hostSessionSummaries(): HostSessionSummary[] {
    const seen = new Set<string>();
    const list: HostSessionSummary[] = [];
    for (const session of this.sessions.values()) {
      if (seen.has(session.id)) continue;
      seen.add(session.id);
      list.push({
        id: session.id,
        title: session.title(),
        status: session.status(),
        cols: session.cols(),
        rows: session.rows(),
      });
    }
    return list;
  }

  private hostSessionBlocks(
    sessionId: string,
    limit: number,
  ): HostBlockSnapshot[] | undefined {
    const session = this.sessions.get(sessionId);
    if (session === undefined) return undefined;
    return session.recentBlocks(limit).map((block) => ({
      id: block.id,
      state: block.state,
      exitCode: block.exitCode,
      command: block.command,
      output: block.output,
      startedAt: block.startedAt,
      endedAt: block.endedAt,
    }));
  }

  private hostAiStatus(): HostAiStatus {
    const ai = this.config.ai;
    return {
      provider: ai.provider,
      model: ai.model,
      ghostCompletion: ai.ghostCompletion,
      explain: ai.explain,
      timeoutMs: ai.timeoutMs,
    };
  }

  private hostTransportStatus(): HostTransportStatus {
    return {
      kind: platform.os === "web" ? "web" : "pty",
      platform: platform.os,
      remote: false,
    };
  }

  private hostTerminalStatus(): HostTerminalStatus {
    const focused = this.sessionFor(this.focusedPanel());
    return {
      focusedSession: focused?.id ?? null,
      approvalPending:
        this.hasGlobalApproval() || this.approvalRequest() !== null,
    };
  }

  /**
   * Opens the confirmation overlay for an extension-originated allowlist
   * rule request. The extension only gets `pending`/`refused`; the rule is
   * written exclusively by `resolveRuleApproval` after the user approves.
   * Invalid, duplicate or over-limit rules and busy overlays are refused.
   */
  private hostRequestTrustRule(
    request: HostTrustRuleRequest,
  ): HostTrustRuleOutcome {
    if (this.disposed || this.transientHostOverlayOpen()) return "refused";
    const pattern = request.pattern.trim();
    if (!validateRulePattern(pattern).ok) return "refused";
    const current = this.trustRules();
    if (current.length >= MAX_RULES) return "refused";
    if (
      current.some(
        (rule) =>
          rule.pattern === pattern &&
          rule.scope === request.scope &&
          (request.scope === "global" || rule.workspaceId === this.workspaceId),
      )
    ) {
      return "refused";
    }
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.ruleApprovalRequest.set({
      action: "add",
      pattern,
      scope: request.scope,
      actor: pluginActor(request.owner),
      wide: isWideMatchPattern(pattern),
      requestedAt: Date.now(),
    });
    return "pending";
  }

  /**
   * Opens the confirmation overlay for an extension-originated rule removal
   * request. The extension only gets `pending`/`refused`; the rule is removed
   * exclusively by `resolveRuleApproval` after the user approves. Unknown
   * rules and busy overlays are refused.
   */
  private hostRequestTrustRuleRemoval(
    request: HostTrustRuleRemovalRequest,
  ): HostTrustRuleOutcome {
    if (this.disposed || this.transientHostOverlayOpen()) return "refused";
    const rule = this.trustRules().find((item) => item.id === request.ruleId);
    if (rule === undefined) return "refused";
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.ruleApprovalRequest.set({
      action: "remove",
      ruleId: rule.id,
      pattern: rule.pattern,
      scope: rule.scope,
      actor: pluginActor(request.owner),
      wide: isWideMatchPattern(rule.pattern),
      requestedAt: Date.now(),
    });
    return "pending";
  }

  /**
   * Opens the confirmation overlay for an extension-originated raw terminal
   * write request. The extension only gets `pending`/`refused`; `resolveTerminalWrite`
   * writes the text exclusively after the user approves. Busy overlays and
   * stopped/missing sessions are refused.
   */
  private hostRequestTerminalWrite(
    request: HostTerminalWriteRequest,
  ): HostTerminalWriteOutcome {
    if (this.disposed || this.transientHostOverlayOpen()) return "refused";
    const session = this.sessions.get(request.sessionId);
    if (session === undefined || session.status() !== "running") {
      return "refused";
    }
    const panelId = this.panelForSession(request.sessionId);
    if (panelId === null) return "refused";
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.terminalWriteRequest.set({
      sessionId: request.sessionId,
      panelId,
      sessionLabel: session.title().trim() || "terminal",
      data: request.text,
      preview: terminalWritePreview(request.text),
      multiline: /[\r\n]/.test(request.text),
      actor: pluginActor(request.owner),
      task: request.task,
      requestedAt: Date.now(),
    });
    return "pending";
  }

  /**
   * Opens a fresh terminal session for an extension. Returns the new session
   * id or null when the workspace is disposed or a modal surface is open.
   */
  private hostOpenSession(): string | null {
    if (this.disposed || this.transientHostOverlayOpen()) return null;
    return this.newTab();
  }

  /**
   * Opens the confirmation overlay for an extension-originated session close
   * request. The extension only gets `pending`/`refused`; `resolveSessionClose`
   * closes the panel exclusively after the user approves. Busy overlays and
   * missing sessions are refused.
   */
  private hostRequestSessionClose(
    request: HostSessionCloseRequest,
  ): HostSessionCloseOutcome {
    if (this.disposed || this.transientHostOverlayOpen()) return "refused";
    const session = this.sessions.get(request.sessionId);
    if (session === undefined) return "refused";
    const panelId = this.panelForSession(request.sessionId);
    if (panelId === null) return "refused";
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.sessionCloseRequest.set({
      sessionId: request.sessionId,
      panelId,
      sessionLabel: session.title().trim() || "terminal",
      actor: pluginActor(request.owner),
      task: request.task,
      requestedAt: Date.now(),
    });
    return "pending";
  }

  /**
   * Routes an extension command request through the trust gate as a
   * `plugin` source; the actor is attributed as `plugin:<owner>`. The
   * approval overlay shows the sanitized command, allowlist rules may run it
   * immediately and every decision lands in the trust audit.
   */
  private hostRequestExec(request: HostExecRequest): HostExecOutcome {
    if (this.disposed) return "refused";
    const panelId = this.panelForSession(request.sessionId);
    if (panelId === null) return "refused";
    return this.requestApproval(panelId, {
      command: request.command,
      source: "plugin",
      actor: pluginActor(request.owner),
      task: request.task,
    });
  }

  /** Re-runs a captured block's command via the same plugin trust path. */
  private hostRequestBlockRerun(
    request: HostBlockRerunRequest,
  ): HostExecOutcome {
    if (this.disposed) return "refused";
    const session = this.sessions.get(request.sessionId);
    if (session === undefined) return "refused";
    const block = session.blockById(request.blockId);
    if (block === null) return "refused";
    const panelId = this.panelForSession(request.sessionId);
    if (panelId === null) return "refused";
    return this.requestApproval(panelId, {
      command: block.command,
      source: "plugin",
      actor: pluginActor(request.owner),
    });
  }

  /**
   * Opens the confirmation overlay for an extension-originated block delete
   * request. The extension only gets `pending`/`refused`; `resolveBlockDelete`
   * deletes the block exclusively after the user approves. Busy overlays,
   * missing sessions/blocks and active (non-finished) blocks are refused.
   */
  private hostRequestBlockDelete(
    request: HostBlockDeleteRequest,
  ): HostBlockDeleteOutcome {
    if (this.disposed || this.transientHostOverlayOpen()) return "refused";
    const session = this.sessions.get(request.sessionId);
    if (session === undefined) return "refused";
    const block = session.blockById(request.blockId);
    if (block === null || block.state !== "done") return "refused";
    const panelId = this.panelForSession(request.sessionId);
    if (panelId === null) return "refused";
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.blockDeleteRequest.set({
      sessionId: request.sessionId,
      panelId,
      blockId: request.blockId,
      sessionLabel: session.title().trim() || "terminal",
      command:
        clipAuditCommand(sanitizeInlineText(block.command)) ||
        `#${request.blockId}`,
      actor: pluginActor(request.owner),
      task: request.task,
      requestedAt: Date.now(),
    });
    return "pending";
  }

  /**
   * Opens the confirmation overlay for an extension-originated AI explain
   * request. The extension only gets `pending`/`refused` and never sees the
   * provider endpoint, key variable or response body; the host calls the
   * configured provider only after the user approves. Busy overlays, missing
   * sessions/blocks, active blocks, a disabled `ai.explain` and an unusable
   * AI configuration are refused.
   */
  private hostRequestAiExplain(
    request: HostAiExplainRequest,
  ): HostAiExplainOutcome {
    if (this.disposed || this.transientHostOverlayOpen()) return "refused";
    const ai = this.config.ai;
    if (!ai.explain) return "refused";
    let resolved: AiResolved;
    try {
      resolved = resolveAi(ai, this.aiEnv);
    } catch {
      return "refused";
    }
    const session = this.sessions.get(request.sessionId);
    if (session === undefined || session.id !== request.sessionId) {
      return "refused";
    }
    const block = session.blockById(request.blockId);
    if (block === null || block.state !== "done") return "refused";
    const panelId = this.panelForSession(request.sessionId);
    if (panelId === null) return "refused";
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    const preview = explainBlockPreview(block);
    const task = explainTaskInfo(request.task);
    this.aiExplainRequest.set({
      sessionId: request.sessionId,
      panelId,
      blockId: request.blockId,
      sessionLabel: sanitizeInlineText(session.title().trim()) || "terminal",
      // `explainBlockPreview` is already sanitized (inline command, multiline
      // output) and clipped to the prompt limits; store it verbatim so the
      // overlay and the provider payload stay byte-for-byte equal. The audit
      // command reuses the same sanitized source, keeps edge whitespace and
      // marks clipping past the 512-char audit bound.
      command: preview.command,
      output: preview.output,
      commandTruncated: preview.commandTruncated,
      outputTruncated: preview.outputTruncated,
      actor: pluginActor(request.owner),
      task: task.text,
      taskTruncated: request.taskTruncated || task.truncated,
      requestedAt: Date.now(),
      provider: aiProviderName(resolved.provider),
      local: isLocalAiConfig(ai),
    });
    return "pending";
  }

  /**
   * Opens the confirmation overlay for an extension-originated tunnel rule
   * request. The extension only gets `pending`/`refused`; the rule is saved
   * to the vault exclusively by `resolveTransportRule` after the user
   * approves. Busy overlays, an unready/failed vault, a missing or
   * non-SSH/non-tunnel host (host scope) and invalid or conflicting drafts
   * are refused. Global-library rules are accepted even without an open
   * tunnel tab (they are saved to the vault only).
   */
  private hostRequestTransportRule(
    request: HostTransportRuleRequest,
  ): HostTransportRuleOutcome {
    if (this.disposed || this.transientHostOverlayOpen()) return "refused";
    if (!this.vault.ready() || this.vault.loadError().length > 0) {
      return "refused";
    }
    const data = this.vault.data();
    const hostId = request.hostId;
    let hostLabel: string;
    if (hostId === "") {
      hostLabel = t("tunnel.scopeGlobal");
    } else {
      const host = data.hosts.find((item) => item.id === hostId);
      if (
        host === undefined ||
        host.protocol !== "ssh" ||
        !hostServiceLabels(host.services).includes("tunnel")
      ) {
        return "refused";
      }
      hostLabel =
        sanitizeInlineText(host.name).trim() ||
        sanitizeInlineText(host.address).trim();
    }
    const validated = validateTunnelRuleDraft(request.draft, data.tunnelRules, {
      hostId,
    });
    if (!validated.ok) return "refused";
    const value = validated.value;
    // A global-library rule is adopted by open tunnel tabs immediately on
    // approval, so the overlay lists every open tunnel host with its live
    // connection state; host-scoped rules only affect their own host.
    const affectedHosts: TransportRuleAffectedHost[] = [];
    if (hostId === "") {
      const seen = new Map<string, TransportRuleAffectedHost>();
      for (const tunnel of this.tunnels.values()) {
        const label =
          sanitizeInlineText(tunnel.host.name).trim() ||
          sanitizeInlineText(tunnel.host.address).trim();
        const existing = seen.get(tunnel.hostId);
        const connected = tunnel.status() === "connected";
        if (existing === undefined) {
          const entry = { hostId: tunnel.hostId, label, connected };
          seen.set(tunnel.hostId, entry);
          affectedHosts.push(entry);
        } else if (connected) {
          existing.connected = true;
        }
      }
    }
    if (this.agentRadarOpen()) this.agentRadarOpen.set(false);
    this.resetGhost();
    this.transportRuleRequest.set({
      hostId,
      scope: hostId === "" ? "global" : "host",
      owner: request.owner,
      resource: hostId === "" ? "scope:global" : `host:${hostId}`,
      hostLabel,
      affectedHosts,
      name: value.name,
      kind: value.kind,
      bindHost: value.bindHost,
      bindPort: String(value.bindPort),
      targetHost: value.targetHost,
      targetPort: String(value.targetPort),
      wildcard: isWildcardHost(value.bindHost),
      dynamic: value.kind === "dynamic",
      actor: pluginActor(request.owner),
      task: request.task,
      taskTruncated: request.taskTruncated,
      requestedAt: Date.now(),
    });
    return "pending";
  }

  private hostPluginList(): HostPluginInfo[] {
    const snapshot = this.plugins.kernel.snapshot();
    return snapshot.owners
      .filter((owner) => owner.id !== CUSTOM_THEME_OWNER)
      .map((owner) => ({
        id: owner.id,
        trusted: owner.trusted,
        commands: snapshot.commands.filter((item) => item.owner === owner.id)
          .length,
        ui: snapshot.ui.filter((item) => item.owner === owner.id).length,
        diagnostics: this.plugins.kernel.diagnostics(owner.id).length,
      }));
  }

  private refreshPluginStatus() {
    if (this.disposed) return;
    const next = readStatusSlots(this.plugins.kernel);
    if (!sameStatusItems(this.pluginStatusLeft(), next.left)) {
      this.pluginStatusLeft.set(next.left);
    }
    if (!sameStatusItems(this.pluginStatusRight(), next.right)) {
      this.pluginStatusRight.set(next.right);
    }
  }

  /** Waits for queued plugin-setting writes (tests and shutdown). */
  async flushPluginSettings(): Promise<void> {
    await this.pluginSettingsSaveTail;
  }

  /**
   * Profile layers derived from the live catalog: the base bundle lists every
   * known owner (kernel owners plus the extension control catalog), the user
   * bundle disables extensions the user turned off, and the workspace layer
   * carries no overrides yet.
   */
  private compositionLayers(): ProfileLayer[] {
    const statuses = this.extensionControl.list();
    const base = new Set<string>();
    for (const owner of this.plugins.kernel.owners()) {
      if (owner.id !== CUSTOM_THEME_OWNER) base.add(owner.id);
    }
    for (const status of statuses) base.add(status.id);
    const sortIds = (ids: Iterable<string>) =>
      [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return [
      {
        id: "base",
        kind: "base",
        label: "base",
        extensions: sortIds(base).map((id) => ({ id, enabled: true })),
      },
      {
        id: "user",
        kind: "user",
        label: "user",
        extensions: sortIds(
          statuses
            .filter((status) => status.state === "disabled")
            .map((status) => status.id),
        ).map((id) => ({ id, enabled: false })),
      },
      { id: "workspace", kind: "workspace", label: "workspace", extensions: [] },
    ];
  }

  private compositionExtensionStates(): CompositionReportExtension[] {
    const statuses = this.extensionControl.list();
    const rows: CompositionReportExtension[] = statuses.map((status) => ({
      id: status.id,
      source: status.source,
      version: status.version,
      trusted: status.trusted,
      state: status.state,
      ...(status.error === undefined ? {} : { error: status.error }),
    }));
    const seen = new Set(statuses.map((status) => status.id));
    for (const owner of this.plugins.kernel.owners()) {
      if (owner.id === CUSTOM_THEME_OWNER || seen.has(owner.id)) continue;
      rows.push({
        id: owner.id,
        source: "host",
        version: "",
        trusted: owner.trusted,
        state: "running",
      });
    }
    return rows;
  }

  /**
   * Builds the bounded composition diagnostics report (ADR 0001 §4/§7):
   * profile layers, resolved extension states, service providers, event
   * subscribers, contributions, extension states and recent plugin errors.
   * Only keys and metadata are included — never setting values, secrets,
   * commands, output, endpoints or audit payloads.
   */
  compositionReport(now: number = Date.now()): string {
    return serializeCompositionReport(
      buildCompositionReport({
        generatedAt: now,
        layers: this.compositionLayers(),
        kernel: this.plugins.kernel.snapshot(),
        composition: this.plugins.composition.snapshot(),
        diagnostics: this.plugins.kernel.diagnostics(),
        extensions: this.compositionExtensionStates(),
      }),
    );
  }

  /** Copies the composition diagnostics report to the clipboard. */
  exportCompositionDiagnostics(): boolean {
    if (this.disposed) return false;
    this.copyText(this.compositionReport());
    return true;
  }

  /**
   * Enables or disables one managed extension and records the user's choice
   * in the `[profile.user]` disabled list so it survives restarts. For NSH
   * packages that only activate at startup, enabling clears the persisted
   * disable even though the live loader reports restart-required. A profile
   * write failure is reported through `profileStorageFailed` while the
   * in-memory toggle stays in effect.
   */
  async setExtensionEnabled(id: string, enabled: boolean): Promise<boolean> {
    if (this.disposed) return false;
    const source = this.extensionControl.status(id)?.source ?? null;
    const ok = enabled
      ? await this.extensionControl.enable(id)
      : await this.extensionControl.disable(id);
    if (this.disposed) return ok;
    const deferred =
      enabled &&
      source === "nsh" &&
      !ok &&
      !this.extensionControl.safeMode &&
      this.extensionControl.status(id)?.state === "blocked";
    if (!ok && !deferred) return false;
    const next = new Set(this.userDisabled);
    if (enabled) next.delete(id);
    else next.add(id);
    this.userDisabled = next;
    await this.persistUserDisabled();
    return true;
  }

  /**
   * Removes one managed extension and clears any persisted disable entry for
   * it, so reinstalling the same id in this session follows the profile.
   */
  async removeExtension(id: string): Promise<boolean> {
    if (this.disposed) return false;
    const ok = await this.extensionControl.remove(id);
    if (!ok || this.disposed) return ok;
    if (
      this.userDisabled.has(id) ||
      this.config.profileUser.disabled.includes(id)
    ) {
      const next = new Set(this.userDisabled);
      next.delete(id);
      this.userDisabled = next;
      await this.persistUserDisabled();
    }
    return true;
  }

  private async persistUserDisabled(): Promise<void> {
    const profile: ProfileUserConfig = {
      disabled: [...this.userDisabled].sort(),
    };
    const save = this.profileSave;
    if (save === null) return;
    let result: ConfigSaveResult;
    try {
      result = await save(profile);
    } catch (cause) {
      result = {
        ok: false,
        error: cause instanceof Error ? cause.message : String(cause),
      };
    }
    if (this.disposed) return;
    this.profileStorageFailed.set(!result.ok);
    if (result.ok) {
      this.config = {
        ...this.config,
        profileUser: { disabled: [...profile.disabled] },
      };
    }
  }

  /**
   * Applies the persisted user profile disabled list: before NSH startup the
   * loader is seeded to skip those packages; once running, changes converge
   * on the latest desired set through serialized reconcile passes.
   */
  private reconcileUserProfile(
    previous: ReadonlySet<string>,
    next: ReadonlySet<string>,
  ): void {
    if (this.disposed) return;
    const loader = this.nshExtensions;
    if (loader !== null && !loader.started) {
      loader.presetDisabled([...next]);
    }
    let changed = false;
    for (const id of next) if (!previous.has(id)) changed = true;
    for (const id of previous) if (!next.has(id)) changed = true;
    if (!changed) return;
    this.profileReconcilePending = true;
    if (!this.profileReconcileRunning) {
      this.profileReconcileRunning = true;
      void this.drainProfileReconcile();
    }
  }

  private async drainProfileReconcile(): Promise<void> {
    try {
      while (this.profileReconcilePending && !this.disposed) {
        this.profileReconcilePending = false;
        const loader = this.nshExtensions;
        if (loader !== null && !loader.started) {
          loader.presetDisabled([...this.userDisabled]);
          continue;
        }
        if (this.nshStartPending !== null) {
          await this.nshStartPending;
          if (this.disposed) return;
          if (this.profileReconcilePending) continue;
        }
        const desired = new Set(this.userDisabled);
        for (const status of this.extensionControl.list()) {
          if (this.disposed) return;
          if (desired.has(status.id)) {
            if (
              status.state === "disabled" ||
              status.state === "incompatible"
            ) {
              continue;
            }
            await this.extensionControl.disable(status.id);
          } else if (status.state === "disabled") {
            await this.extensionControl.enable(status.id);
          }
        }
      }
    } finally {
      this.profileReconcileRunning = false;
      if (!this.disposed) {
        this.pluginRevision.update((revision) => revision + 1);
        if (this.profileReconcilePending) {
          this.profileReconcileRunning = true;
          void this.drainProfileReconcile();
        }
      }
    }
  }

  /** Activates installed NSH extension packages once (idempotent). */
  startNshExtensions(): Promise<void> {
    if (this.disposed || this.nshExtensions === null) return Promise.resolve();
    if (this.nshStartPending !== null) return this.nshStartPending;
    const pending = this.nshExtensions
      .start()
      .catch(() => {
        if (this.disposed) return;
        this.plugins.kernel.report(
          "core",
          "error",
          "extension loading failed",
          "ERR_KERNEL_ACTIVATE_FAILED",
        );
      })
      .finally(() => {
        if (this.nshStartPending === pending) this.nshStartPending = null;
        if (!this.disposed) {
          this.pluginRevision.update((revision) => revision + 1);
        }
      });
    this.nshStartPending = pending;
    return pending;
  }

  /** Applies persisted values to owners that are already loaded. */
  private hydratePluginSettings(): void {
    if (this.pluginSettingsHydrating || this.disposed) return;
    const kernel = this.plugins.kernel;
    const persisted = this.persistedPluginSettings;
    this.pluginSettingsHydrating = true;
    try {
      this.scrubHydratedSecrets();
      for (const owner of Object.keys(persisted)) {
        if (!kernel.hasOwner(owner)) continue;
        const settings = persisted[owner]!;
        for (const key of Object.keys(settings)) {
          if (kernel.isSecretSetting(owner, key)) continue;
          let current: string | undefined;
          try {
            current = kernel.getSetting(owner, key);
          } catch {
            continue;
          }
          if (current !== undefined) continue;
          const stored = settings[key]!;
          try {
            kernel.setSetting(owner, key, stored);
            this.hydratedPluginSettings.set(
              pluginSettingStorageKey(owner, key),
              stored,
            );
          } catch {
            // Limits or validation reject out-of-range persisted values.
          }
        }
      }
    } finally {
      this.pluginSettingsHydrating = false;
    }
  }

  /**
   * Reconciles the kernel against a config refresh: values still equal to
   * the old persisted value follow the file (including deletions); a local
   * session value that diverged is kept and written back.
   */
  private reconcilePluginSettings(
    previous: Readonly<Record<string, Readonly<Record<string, string>>>>,
    next: Readonly<Record<string, Readonly<Record<string, string>>>>,
  ): void {
    if (this.pluginSettingsHydrating || this.disposed) return;
    const kernel = this.plugins.kernel;
    const owners = new Set([...Object.keys(previous), ...Object.keys(next)]);
    this.pluginSettingsHydrating = true;
    try {
      this.scrubHydratedSecrets();
      for (const owner of owners) {
        if (!kernel.hasOwner(owner)) continue;
        const oldSettings = previous[owner] ?? {};
        const newSettings = next[owner] ?? {};
        const keys = new Set([
          ...Object.keys(oldSettings),
          ...Object.keys(newSettings),
        ]);
        for (const key of keys) {
          if (kernel.isSecretSetting(owner, key)) continue;
          const hadOld = Object.hasOwn(oldSettings, key);
          const hasNew = Object.hasOwn(newSettings, key);
          const oldValue = hadOld ? oldSettings[key] : undefined;
          const newValue = hasNew ? newSettings[key] : undefined;
          let current: string | undefined;
          try {
            current = kernel.getSetting(owner, key);
          } catch {
            continue;
          }
          const storageKey = pluginSettingStorageKey(owner, key);
          if (hasNew && newValue !== undefined) {
            if (current === newValue) {
              this.hydratedPluginSettings.set(storageKey, newValue);
              continue;
            }
            if (current === undefined || !hadOld || current === oldValue) {
              try {
                kernel.setSetting(owner, key, newValue);
                this.hydratedPluginSettings.set(storageKey, newValue);
              } catch {
                // Out-of-range persisted values stay ignored.
              }
            } else {
              this.hydratedPluginSettings.delete(storageKey);
              this.queuePluginSettingSave(owner, key, current);
            }
          } else if (hadOld && oldValue !== undefined) {
            if (current === oldValue) {
              this.hydratedPluginSettings.delete(storageKey);
              try {
                kernel.removeSetting(owner, key);
              } catch {
                // Owner vanished or key rejected; nothing to clear.
              }
            } else if (current !== undefined) {
              this.hydratedPluginSettings.delete(storageKey);
              this.queuePluginSettingSave(owner, key, current);
            }
          }
        }
      }
    } finally {
      this.pluginSettingsHydrating = false;
    }
  }

  private queuePluginSettingSave(
    owner: string,
    key: string,
    value: string | null,
  ): void {
    if (this.plugins.kernel.isSecretSetting(owner, key)) return;
    const save = this.pluginSettingSave;
    if (save === null) return;
    this.pluginSettingsSaveTail = this.pluginSettingsSaveTail.then(async () => {
      // The definition may have become secret after this write was queued
      // (for example a module sets a value before registering its secret
      // setting); never persist in that case.
      if (this.plugins.kernel.isSecretSetting(owner, key)) return;
      let result: ConfigSaveResult;
      try {
        result = await save(owner, key, value);
      } catch (cause) {
        result = {
          ok: false,
          error: cause instanceof Error ? cause.message : String(cause),
        };
      }
      const secretNow = this.plugins.kernel.isSecretSetting(owner, key);
      if (result.ok && !secretNow) {
        this.recordPersistedPluginSetting(owner, key, value);
      }
      if (secretNow) {
        this.dropPersistedPluginSetting(owner, key);
        this.hydratedPluginSettings.delete(pluginSettingStorageKey(owner, key));
      }
      if (this.disposed) return;
      this.pluginSettingsStorageFailed.set(!result.ok);
    });
  }

  /**
   * Drops values hydrated before their owner declared the setting as
   * `secret` (only when the kernel still holds that exact hydrated value),
   * and forgets secret entries in the in-memory file mirror so a later
   * `text` definition cannot resurrect them. The file itself is untouched.
   */
  private scrubHydratedSecrets(): void {
    const kernel = this.plugins.kernel;
    for (const def of kernel.listSettingDefs()) {
      if (def.kind !== "secret") continue;
      const storageKey = pluginSettingStorageKey(def.owner, def.key);
      const hydrated = this.hydratedPluginSettings.get(storageKey);
      if (hydrated !== undefined) {
        let current: string | undefined;
        try {
          current = kernel.getSetting(def.owner, def.key);
        } catch {
          current = undefined;
        }
        this.hydratedPluginSettings.delete(storageKey);
        if (current !== undefined && current === hydrated) {
          try {
            kernel.removeSetting(def.owner, def.key);
          } catch {
            // Owner vanished or key rejected; nothing to scrub.
          }
        }
      }
      this.dropPersistedPluginSetting(def.owner, def.key);
    }
  }

  /** Forgets an in-memory file value without touching scanline.toml. */
  private dropPersistedPluginSetting(owner: string, key: string): void {
    const settings = this.persistedPluginSettings[owner];
    if (settings === undefined || !Object.hasOwn(settings, key)) return;
    delete settings[key];
    if (Object.keys(settings).length === 0) {
      delete this.persistedPluginSettings[owner];
    }
  }

  private recordPersistedPluginSetting(
    owner: string,
    key: string,
    value: string | null,
  ): void {
    const next: Record<string, Record<string, string>> = {};
    for (const existingOwner of Object.keys(this.persistedPluginSettings)) {
      next[existingOwner] = { ...this.persistedPluginSettings[existingOwner]! };
    }
    if (value === null) {
      const settings = Object.hasOwn(next, owner) ? next[owner]! : undefined;
      if (settings !== undefined) {
        delete settings[key];
        if (Object.keys(settings).length === 0) delete next[owner];
      }
    } else {
      if (!Object.hasOwn(next, owner)) next[owner] = {};
      next[owner]![key] = value;
    }
    this.persistedPluginSettings = next;
  }

  /** Runs the command behind a status-strip contribution. */
  async runPluginStatusItem(item: PluginStatusItem): Promise<boolean> {
    if (this.disposed) return false;
    return runStatusItem(this.plugins.kernel, item);
  }

  /**
   * Observe-only block event (ADR 0002 §5): emitted after the session's
   * throttled block revision, with only identity/state metadata — never
   * output, command text or per-byte/per-frame data.
   */
  private emitTerminalBlock(sessionId: string) {
    if (this.disposed) return;
    const session = this.sessions.get(sessionId);
    if (session === undefined) return;
    const recent = session.recentBlocks(4);
    for (let index = recent.length - 1; index >= 0; index -= 1) {
      const block = recent[index]!;
      if (block.state !== "running" && block.state !== "done") continue;
      this.plugins.kernel.emit("terminal.block", {
        session: sessionId,
        block: {
          id: block.id,
          state: block.state,
          exitCode: block.exitCode,
        },
      });
      return;
    }
  }

  private createSession(transport?: TerminalTransport): string {
    this.sessionSeq += 1;
    const id = `s${this.sessionSeq}`;
    this.sessionHistoryKeys.set(id, this.mintHistoryKey());
    const session = new TerminalSession(
      id,
      {
        onAgentAsk: (sessionId, command, inBand) =>
          this.handleAgentAsk(sessionId, command, inBand),
        onTokens: (count) => this.addAgentTokens(count),
        onBlocksChanged: (sessionId) => {
          this.scheduleHistoryPersist();
          this.emitTerminalBlock(sessionId);
        },
      },
      transport,
    );
    session.setCopyOnSelect(this.config.copyOnSelect);
    session.setShell(this.config.shell);
    this.sessions.set(id, session);
    this.plugins.kernel.emit("session.connect", { session: id });
    return id;
  }

  private mintHistoryKey(): string {
    this.historyKeySeq += 1;
    const rand = Math.floor(Math.random() * 0x100000000).toString(36);
    const key = `h${Date.now().toString(36)}-${this.workspaceId}-${this.historyKeySeq}-${rand}`;
    return key.slice(0, 64);
  }

  private mintPanelId(): string {
    this.panelSeq += 1;
    return this.panelSeq === 1 ? "terminal" : `terminal-${this.panelSeq}`;
  }

  private scheduleSearch() {
    this.clearSearchTimer();
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.refreshSearch();
    }, SEARCH_DEBOUNCE_MS);
  }

  private clearSearchTimer() {
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
  }

  private clearSearchResults() {
    this.searchMatches = [];
    this.searchLines = [];
    this.searchIndex.set(0);
    this.searchTotal.set(0);
    this.searchInvalid.set(false);
    this.searchTruncated.set(false);
    this.searchPreview.set("");
    this.searchLineNumber.set(0);
  }

  private resetSearch() {
    this.clearSearchTimer();
    this.searchSeq += 1;
    this.searchPanel.set("");
    this.searchQuery.set("");
    this.searchCaseSensitive.set(false);
    this.searchRegex.set(false);
    this.clearSearchResults();
  }

  private updateSearchMatch() {
    const total = this.searchMatches.length;
    if (total === 0) {
      this.searchPreview.set("");
      this.searchLineNumber.set(0);
      return;
    }
    const index = Math.min(Math.max(this.searchIndex(), 0), total - 1);
    const match = this.searchMatches[index];
    if (match === undefined) {
      this.searchPreview.set("");
      this.searchLineNumber.set(0);
      return;
    }
    this.searchPreview.set(matchPreviewFromLines(this.searchLines, match));
    this.searchLineNumber.set(match.line + 1);
  }

  /** Drops a panel's mapping and disposes its session when nothing else uses it. */
  private forgetPanel(panelId: string) {
    this.inputGateKeys.delete(panelId);
    if (this.searchPanel() === panelId) this.closeSearch(false);
    if (this.blocksPanel() === panelId) this.closeBlocksPanel(false);
    if (this.pasteConfirmPanel() === panelId) this.cancelPaste(false);
    if (this.approvalRequest()?.panelId === panelId) this.clearApproval();
    if (this.terminalWriteRequest()?.panelId === panelId) {
      this.dismissTerminalWrite();
    }
    if (this.sessionCloseRequest()?.panelId === panelId) {
      this.dismissSessionClose();
    }
    if (this.closeConfirmRequest()?.panelId === panelId) {
      this.closeConfirmRequest.set(null);
    }
    if (this.blockDeleteRequest()?.panelId === panelId) {
      this.dismissBlockDelete();
    }
    if (this.aiExplainRequest()?.panelId === panelId) {
      if (this.aiExplainPhase === "pending") this.clearAiExplain();
      else this.dismissAiExplain();
    }
    if (this.blockDetail()?.panelId === panelId) this.blockDetail.set(null);
    if (this.ghostPanel() === panelId) this.resetGhost();
    const sessionId = this.panelSessions.get(panelId);
    const kind = this.panelSessionType(panelId);
    this.panelSessions.delete(panelId);
    this.panelKinds.delete(panelId);
    if (sessionId === undefined) return;
    for (const other of this.panelSessions.values()) {
      if (other === sessionId) return;
    }
    if (kind === "tunnel") {
      const tunnel = this.tunnels.get(sessionId);
      this.tunnels.delete(sessionId);
      tunnel?.dispose();
      return;
    }
    if (kind === "sftp") {
      const sftp = this.sftps.get(sessionId);
      this.sftps.delete(sessionId);
      sftp?.dispose();
      return;
    }
    if (kind !== "terminal") return;
    const session = this.sessions.get(sessionId);
    // Snapshot the closing session's finished blocks before it disappears.
    this.syncHistory();
    this.sessions.delete(sessionId);
    this.sessionHistoryKeys.delete(sessionId);
    session?.dispose();
    this.plugins.kernel.emit("session.disconnect", { session: sessionId });
    this.scheduleHistoryPersist();
  }

  // ---- Persistent command history ----

  private findPersistedRecord(
    panelId: string,
    blockId: number,
  ): PersistedHistoryRecord | undefined {
    const historyKey = historyKeyFromPanelId(panelId);
    if (historyKey === null) return undefined;
    return this.historyRecords().find(
      (record) => record.historyKey === historyKey && record.id === blockId,
    );
  }

  private nextHistoryId(): number {
    this.historyIdSeq -= 1;
    return this.historyIdSeq;
  }

  private noteHistoryIds(records: readonly PersistedHistoryRecord[]) {
    for (const record of records) {
      if (record.id < this.historyIdSeq) this.historyIdSeq = record.id;
    }
  }

  private markHistoryDirty() {
    this.historyModified = true;
    this.historyDirty = true;
    this.scheduleHistoryPersist();
  }

  private scheduleHistoryPersist() {
    if (this.disposed || this.historyPersistence === null) return;
    if (this.historyPersistTimer !== null) return;
    this.historyPersistTimer = setTimeout(() => {
      this.historyPersistTimer = null;
      this.flushHistory();
    }, HISTORY_PERSIST_DEBOUNCE_MS);
  }

  private loadHistory() {
    const persistence = this.historyPersistence;
    if (persistence === null) return;
    let text: string | null | Promise<string | null>;
    try {
      text = persistence.read();
    } catch {
      this.historyStorageFailed.set(true);
      return;
    }
    if (isPromiseLike(text)) {
      void Promise.resolve(text).then(
        (value) => this.applyLoadedHistory(value),
        () => this.historyStorageFailed.set(true),
      );
    } else {
      this.applyLoadedHistory(text);
    }
  }

  private applyLoadedHistory(text: string | null) {
    if (this.disposed) return;
    const loaded = parseHistory(text);
    if (loaded.length === 0) return;
    if (!this.historyModified) {
      const bounded = boundHistoryRecords(loaded);
      this.historyRecords.set(bounded);
      this.noteHistoryIds(bounded);
      return;
    }
    // Blocks were captured before the async read resolved: keep both the
    // persisted records and the current run's snapshots (deduped by key).
    const current = this.historyRecords();
    const usedIds = new Set(current.map((record) => record.id));
    const seenKeys = new Set(
      current.map((record) => `${record.historyKey}\u0000${record.sourceBlockId}`),
    );
    let floor = Math.min(0, ...usedIds);
    const additions: PersistedHistoryRecord[] = [];
    for (const record of loaded) {
      const key = `${record.historyKey}\u0000${record.sourceBlockId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      let id = record.id;
      if (usedIds.has(id)) {
        do {
          floor -= 1;
        } while (usedIds.has(floor));
        id = floor;
      }
      usedIds.add(id);
      additions.push(id === record.id ? record : { ...record, id });
    }
    if (additions.length === 0) return;
    const merged = boundHistoryRecords([...current, ...additions]);
    this.historyRecords.set(merged);
    this.noteHistoryIds(merged);
    this.historyDirty = true;
    this.scheduleHistoryPersist();
  }

  /** Reconciles persisted records with live sessions' finished blocks. */
  private syncHistory() {
    if (this.historyPersistence === null) return;
    const current = this.historyRecords();
    const existingByKey = new Map(
      current.map((record) => [
        `${record.historyKey}\u0000${record.sourceBlockId}`,
        record,
      ]),
    );
    const liveKeys = new Set<string>();
    const nextLive = new Map<string, PersistedHistoryRecord>();
    for (const [sessionId, session] of this.sessions) {
      const historyKey = this.sessionHistoryKeys.get(sessionId);
      if (historyKey === undefined) continue;
      liveKeys.add(historyKey);
      session.blocksRevision();
      const sessionTitle = session.title();
      for (const block of session.recentBlocks(MAX_PERSISTED_HISTORY)) {
        if (block.state !== "done") continue;
        const key = `${historyKey}\u0000${block.id}`;
        const existing = existingByKey.get(key);
        nextLive.set(
          key,
          recordFromBlock(
            existing?.id ?? this.nextHistoryId(),
            historyKey,
            sessionTitle,
            block,
          ),
        );
      }
    }
    const merged: PersistedHistoryRecord[] = [];
    const seen = new Set<string>();
    for (const record of current) {
      const key = `${record.historyKey}\u0000${record.sourceBlockId}`;
      if (seen.has(key)) continue;
      if (liveKeys.has(record.historyKey)) {
        const replacement = nextLive.get(key);
        if (replacement === undefined) continue;
        merged.push(replacement);
        seen.add(key);
        continue;
      }
      merged.push(record);
      seen.add(key);
    }
    for (const [key, record] of nextLive) {
      if (seen.has(key)) continue;
      merged.push(record);
      seen.add(key);
    }
    const bounded = boundHistoryRecords(merged);
    if (sameHistoryRecords(current, bounded)) return;
    this.historyRecords.set(bounded);
    this.historyModified = true;
    this.historyDirty = true;
  }

  private flushHistory() {
    const persistence = this.historyPersistence;
    if (persistence === null) return;
    if (this.historyPersistTimer !== null) {
      clearTimeout(this.historyPersistTimer);
      this.historyPersistTimer = null;
    }
    this.syncHistory();
    if (!this.historyDirty) return;
    this.historyDirty = false;
    try {
      const result = persistence.write(serializeHistory(this.historyRecords()));
      if (isPromiseLike(result)) {
        void Promise.resolve(result).then(
          () => this.historyStorageFailed.set(false),
          () => {
            this.historyStorageFailed.set(true);
            this.historyDirty = true;
          },
        );
      } else {
        this.historyStorageFailed.set(false);
      }
    } catch {
      this.historyStorageFailed.set(true);
      this.historyDirty = true;
    }
  }
}

function sameHistoryRecords(
  left: readonly PersistedHistoryRecord[],
  right: readonly PersistedHistoryRecord[],
): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]!;
    const b = right[i]!;
    if (
      a.id !== b.id ||
      a.historyKey !== b.historyKey ||
      a.sourceBlockId !== b.sourceBlockId ||
      a.sessionTitle !== b.sessionTitle ||
      a.command !== b.command ||
      a.output !== b.output ||
      a.outputTruncated !== b.outputTruncated ||
      a.exitCode !== b.exitCode ||
      a.startedAt !== b.startedAt ||
      a.executedAt !== b.executedAt ||
      a.endedAt !== b.endedAt ||
      a.origin !== b.origin ||
      a.starred !== b.starred ||
      !sameApproval(a.approval, b.approval) ||
      !sameExplain(a.aiExplain, b.aiExplain)
    ) {
      return false;
    }
  }
  return true;
}

function sameApproval(
  left: BlockApproval | null,
  right: BlockApproval | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return (
    left.decision === right.decision &&
    left.actor === right.actor &&
    left.at === right.at
  );
}

function sameExplain(
  left: BlockAiExplain | null,
  right: BlockAiExplain | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return (
    left.provider === right.provider &&
    left.model === right.model &&
    left.text === right.text &&
    left.createdAt === right.createdAt &&
    left.local === right.local
  );
}
