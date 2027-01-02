import { Clipboard, signal } from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import {
  tunnelSshCommand,
  validateTunnelRuleDraft,
  type TunnelRuleDraft,
  type TunnelRuleEntry,
  type TunnelRuleKind,
  type VaultErrorCode,
} from "../vault/model";
import type {
  VaultController,
  VaultTunnelRuleResult,
} from "../vault/store";
import { isUnspecifiedHost } from "../kernel/tunnelHost";
import {
  parseForwardStart,
  parseForwardStats,
  type ForwardStatsEntry,
  type HostConnector,
} from "./hostConnect";
import { sanitizeInlineText } from "./safeText";

/** Connection state of a tunnel session (design spec §6.1). */
export type TunnelStatus = "connected" | "disconnected";

/** Localized label for each tunnel rule kind (form, table and overlays). */
export const TUNNEL_KIND_LABEL: Record<TunnelRuleKind, TranslationKey> = {
  local: "tunnel.kindLocal",
  remote: "tunnel.kindRemote",
  dynamic: "tunnel.kindDynamic",
};

/**
 * Listen hosts that bind every interface (wildcard warning + confirm),
 * including POSIX numeric IPv4/IPv6 spellings such as `0`, `0.0`, `0x0` or
 * expanded `0:0:0:0:0:0:0:0`. An empty listen host binds loopback, so it is
 * not a wildcard.
 */
export function isWildcardHost(host: string): boolean {
  return isUnspecifiedHost(host);
}

/** Live state of one rule (persisted rules only carry `paused`). */
export type TunnelRuleState =
  | "starting"
  | "active"
  | "paused"
  | "stopped"
  | "error";

/** One runtime rule row: persisted rule + live binding and byte counters. */
export interface TunnelRuleRuntime {
  rule: TunnelRuleEntry;
  state: TunnelRuleState;
  /** Actual listen address when active, configured address otherwise. */
  bind: string;
  /** Actual listen port assigned by the server (0 when inactive). */
  actualPort: number;
  /** Sanitized start failure message when state is `error`. */
  error: string;
  up: number;
  down: number;
}

/** One bounded event-log row (newest last). */
export interface TunnelEvent {
  at: number;
  text: string;
}

/** Host facts a tunnel session needs (never includes credentials). */
export interface TunnelHostInfo {
  id: string;
  name: string;
  address: string;
  port: number;
  /** Host record username (used when no effective username was supplied). */
  username: string;
}

export interface TunnelSessionOptions {
  id: string;
  connector: HostConnector;
  host: TunnelHostInfo;
  /** Username used for authentication (ssh command override). */
  effectiveUsername: string;
  vault: VaultController;
}

const TUNNEL_EVENT_CAP = 60;
const TUNNEL_TICK_MS = 1000;

/** Formats a byte count for the tunnel banner (`120 MB`, `12 KB`, `0 B`). */
export function formatTraffic(bytes: number): string {
  const value = Number.isFinite(bytes) ? Math.max(0, Math.floor(bytes)) : 0;
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let scaled = value / 1024;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  const rounded = scaled >= 10 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
  return `${rounded} ${units[unit]}`;
}

/** Formats an elapsed duration (`42s`, `14m`, `2h14m`). */
export function formatDuration(ms: number): string {
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h${minutes % 60}m`;
}

/** Maps a persisted rule id onto the Rust forward-id alphabet. */
export function forwardIdFor(ruleId: string): string {
  const cleaned = ruleId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
  return cleaned.length > 0 ? cleaned : "rule";
}

function initialRuntime(rule: TunnelRuleEntry, bind: string): TunnelRuleRuntime {
  return {
    rule: { ...rule },
    state: rule.paused ? "paused" : "stopped",
    bind,
    actualPort: 0,
    error: "",
    up: 0,
    down: 0,
  };
}

/**
 * Live state of one SSH tunnel session (feature 26; design spec §6.1). Owns
 * the authenticated connector after the workspace hands it over: loads the
 * persisted rules for this host plus the global library, starts the unpaused
 * ones, tracks byte counters and the bounded event log, and stops every
 * forward when the session is closed. Credentials never live here.
 */
export class TunnelSession {
  readonly id: string;
  readonly hostId: string;
  readonly host: TunnelHostInfo;
  private readonly effectiveUsername: string;
  private readonly connector: HostConnector;
  private readonly vault: VaultController;

  readonly status = signal<TunnelStatus>("connected");
  readonly startedAt = signal(0);
  readonly elapsedMs = signal(0);
  readonly rules = signal<TunnelRuleRuntime[]>([]);
  readonly events = signal<TunnelEvent[]>([]);
  /** Whether the new-rule form is open (owned here so the app bar can open it). */
  readonly formOpen = signal(false);

  private timer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private disposed = false;
  /** Last raw stats payload; unchanged payloads skip parsing and signals. */
  private statsRaw = "";
  private readonly persistErrorText: (error: VaultErrorCode) => string;

  constructor(options: TunnelSessionOptions) {
    this.id = options.id;
    this.connector = options.connector;
    this.host = options.host;
    this.hostId = options.host.id;
    this.effectiveUsername = options.effectiveUsername;
    this.vault = options.vault;
    this.persistErrorText = (error) =>
      error === "storage"
        ? t("hosts.errorStorage")
        : error === "notFound"
          ? t("hosts.errorNotFound")
          : t("hosts.errorInvalid");
  }

  /** Display title for the tab, title bar and app bar. */
  title(): string {
    const name = sanitizeInlineText(this.host.name).trim();
    return name.length > 0 ? name : t("tunnel.title");
  }

  /** Starts the session: logs in the event list and launches unpaused rules. */
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.startedAt.set(Date.now());
    this.status.set("connected");
    this.log(t("tunnel.tunnelConnected", { host: this.title() }));
    const initial = this.scopeRules().map((rule) =>
      initialRuntime(rule, this.configuredBind(rule)),
    );
    this.rules.set(initial);
    for (const row of initial) {
      if (!row.rule.paused) void this.startRule(row.rule.id, "started");
    }
    this.timer = setInterval(() => this.tick(), TUNNEL_TICK_MS);
  }

  openRuleForm(): void {
    if (this.disposed || this.status() !== "connected") return;
    this.formOpen.set(true);
  }

  closeRuleForm(): void {
    if (!this.formOpen()) return;
    this.formOpen.set(false);
  }

  /**
   * Validates a draft against the vault rules (scope `host` = this host,
   * `global` = library). Returns the error code, or null when it can save.
   */
  validateDraft(scope: "host" | "global", draft: TunnelRuleDraft): VaultErrorCode | null {
    const result = validateTunnelRuleDraft(draft, this.vault.data().tunnelRules, {
      hostId: scope === "global" ? "" : this.hostId,
    });
    return result.ok ? null : result.error;
  }

  /** Creates or updates one rule (scope `host` = this host, `global` = library). */
  async saveRule(
    id: string | null,
    scope: "host" | "global",
    draft: TunnelRuleDraft,
  ): Promise<VaultTunnelRuleResult> {
    if (this.disposed) return { ok: false, error: "storage" };
    const hostId = scope === "global" ? "" : this.hostId;
    const previous = id === null ? undefined : this.ruleRow(id);
    const savedDraft = { ...draft, paused: previous?.rule.paused ?? false };
    const result = await this.vault.saveTunnelRule(id, hostId, savedDraft);
    if (!result.ok) return result;
    if (this.disposed) return { ok: true, rule: result.rule };
    const saved = result.rule;
    if (previous !== undefined && previous.state === "active") {
      await this.stopForwardSafe(saved.id);
    }
    if (this.ruleRow(saved.id) !== undefined) {
      this.updateRule(saved.id, (row) => ({
        ...row,
        rule: saved,
        state: saved.paused ? "paused" : "stopped",
        bind: this.configuredBind(saved),
        actualPort: 0,
        error: "",
      }));
    } else {
      this.rules.update((rows) => [
        ...rows,
        initialRuntime(saved, this.configuredBind(saved)),
      ]);
    }
    this.logRule(t("tunnel.ruleSaved", { name: saved.name }));
    if (!saved.paused && this.status() === "connected") {
      await this.startRule(saved.id, "started");
    }
    return { ok: true, rule: saved };
  }

  /**
   * Persists the pause first; when the vault rejects the write the live rule
   * stays as it was and the failure is logged. A rule still starting stops
   * itself when `startRule` sees the persisted pause.
   */
  async pauseRule(ruleId: string): Promise<void> {
    if (this.disposed) return;
    const row = this.ruleRow(ruleId);
    if (row === undefined) return;
    if (row.state === "paused") return;
    const persisted = await this.vault.setTunnelRulePaused(ruleId, true);
    if (!persisted.ok) {
      this.logPersistFailed(row.rule.name, persisted.error);
      return;
    }
    if (this.disposed) return;
    const current = this.ruleRow(ruleId);
    if (current === undefined) return;
    if (current.state === "active") await this.stopForwardSafe(ruleId);
    this.updateRule(ruleId, (latest) => ({
      ...latest,
      rule: { ...latest.rule, paused: true },
      state: "paused",
      bind: this.configuredBind(latest.rule),
      actualPort: 0,
      error: "",
    }));
    this.logRule(t("tunnel.rulePaused", { name: row.rule.name }));
  }

  /** Clears the persisted pause and starts the forward again. */
  async resumeRule(ruleId: string): Promise<void> {
    if (this.disposed) return;
    const row = this.ruleRow(ruleId);
    if (row === undefined) return;
    if (row.state === "active" || row.state === "starting") return;
    const persisted = await this.vault.setTunnelRulePaused(ruleId, false);
    if (!persisted.ok) {
      this.logPersistFailed(row.rule.name, persisted.error);
      return;
    }
    if (this.disposed) return;
    this.updateRule(ruleId, (current) => ({
      ...current,
      rule: { ...current.rule, paused: false },
      state: "stopped",
      bind: this.configuredBind(current.rule),
      actualPort: 0,
      error: "",
    }));
    if (this.status() === "connected") await this.startRule(ruleId, "resumed");
  }

  /** Stops the forward and removes the persisted rule. */
  async deleteRule(ruleId: string): Promise<void> {
    if (this.disposed) return;
    const row = this.ruleRow(ruleId);
    if (row === undefined) return;
    const wasLive = row.state === "active" || row.state === "starting";
    if (wasLive) await this.stopForwardSafe(ruleId);
    const removed = await this.vault.deleteTunnelRule(ruleId);
    if (!removed.ok) {
      this.logPersistFailed(row.rule.name, removed.error);
      if (
        wasLive &&
        row.state !== "paused" &&
        !row.rule.paused &&
        this.status() === "connected"
      ) {
        // The rule is still persisted; bring its forward back. Reset the row
        // to `stopped` first so `startRule` does not treat it as active.
        this.updateRule(ruleId, (latest) => ({
          ...latest,
          state: "stopped",
          bind: this.configuredBind(latest.rule),
          actualPort: 0,
          error: "",
        }));
        await this.startRule(ruleId, "started");
      }
      return;
    }
    if (this.disposed) return;
    this.rules.update((rows) => rows.filter((item) => item.rule.id !== ruleId));
    this.logRule(t("tunnel.ruleDeleted", { name: row.rule.name }));
  }

  /** The equivalent `ssh -L/-R/-D` command for one rule. */
  sshCommand(ruleId: string): string {
    const row = this.ruleRow(ruleId);
    if (row === undefined) return "";
    return tunnelSshCommand(
      row.rule,
      this.host,
      this.effectiveUsername,
    );
  }

  /** Copies the equivalent ssh command to the clipboard (best effort). */
  copySsh(ruleId: string): void {
    const command = this.sshCommand(ruleId);
    if (command.length === 0) return;
    void Clipboard.writeText(command).catch(() => {});
  }

  /** Stops every forward and closes the connection; session stays visible. */
  async disconnect(): Promise<void> {
    if (this.disposed || this.status() !== "connected") return;
    this.status.set("disconnected");
    for (const row of this.rules()) {
      if (row.state === "active" || row.state === "starting") {
        await this.stopForwardSafe(row.rule.id);
      }
    }
    if (this.disposed) return;
    this.clearTimer();
    this.rules.update((rows) =>
      rows.map((row) =>
        row.state === "active" || row.state === "starting"
          ? {
              ...row,
              state: "stopped",
              bind: this.configuredBind(row.rule),
              actualPort: 0,
            }
          : row,
      ),
    );
    this.connector.close();
    this.logRule(t("tunnel.tunnelDisconnected"));
  }

  /** Releases the connector and forwards (idempotent; used when the tab closes). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimer();
    for (const row of this.rules()) {
      if (row.state !== "active" && row.state !== "starting") continue;
      try {
        void this.connector.stopForward(forwardIdFor(row.rule.id)).catch(() => {});
      } catch {
        // Best effort: closing the connector stops whatever is left.
      }
    }
    try {
      this.connector.close();
    } catch {
      // The connection may already be gone.
    }
  }

  /** Reads byte counters from the connector and folds them into the rows. */
  refreshStats(): void {
    if (this.disposed || this.status() !== "connected") return;
    let raw: string;
    try {
      raw = this.connector.forwardStats();
    } catch {
      return;
    }
    if (raw === this.statsRaw) return;
    let stats: ForwardStatsEntry[];
    try {
      stats = parseForwardStats(raw);
    } catch {
      return;
    }
    this.statsRaw = raw;
    if (stats.length === 0) return;
    const byForward = new Map<string, { up: number; down: number }>();
    for (const entry of stats) {
      byForward.set(entry.id, { up: entry.up, down: entry.down });
    }
    let changed = false;
    const next = this.rules().map((row) => {
      const entry = byForward.get(forwardIdFor(row.rule.id));
      if (entry === undefined) return row;
      if (row.up === entry.up && row.down === entry.down) return row;
      changed = true;
      return { ...row, up: entry.up, down: entry.down };
    });
    if (changed) this.rules.set(next);
  }

  private tick(): void {
    if (this.disposed) return;
    const startedAt = this.startedAt();
    if (this.status() === "connected" && startedAt > 0) {
      this.elapsedMs.set(Math.max(0, Date.now() - startedAt));
    }
    this.refreshStats();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private scopeRules(): TunnelRuleEntry[] {
    return this.vault
      .data()
      .tunnelRules.filter((rule) => rule.hostId === "" || rule.hostId === this.hostId)
      .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
  }

  private ruleRow(ruleId: string): TunnelRuleRuntime | undefined {
    return this.rules().find((row) => row.rule.id === ruleId);
  }

  private updateRule(
    ruleId: string,
    update: (row: TunnelRuleRuntime) => TunnelRuleRuntime,
  ): void {
    let changed = false;
    const next = this.rules().map((row) => {
      if (row.rule.id !== ruleId) return row;
      const updated = update(row);
      if (updated !== row) changed = true;
      return updated;
    });
    if (changed) this.rules.set(next);
  }

  private configuredBind(rule: TunnelRuleEntry): string {
    // The Rust engine maps an empty listen host to 127.0.0.1 for every kind
    // (remote forwards pass it to tcpip_forward), so previews match reality.
    const host = rule.bindHost.trim() || "127.0.0.1";
    const port = rule.bindPort === 0 ? "auto" : String(rule.bindPort);
    return `${host}:${port}`;
  }

  private async startRule(
    ruleId: string,
    verb: "started" | "resumed",
  ): Promise<void> {
    if (this.disposed || this.status() !== "connected") return;
    const row = this.ruleRow(ruleId);
    if (
      row === undefined ||
      row.state === "active" ||
      row.state === "starting"
    ) {
      return;
    }
    const rule = row.rule;
    const forwardId = forwardIdFor(rule.id);
    this.updateRule(ruleId, (current) => ({
      ...current,
      state: "starting",
      bind: this.configuredBind(rule),
      actualPort: 0,
      error: "",
    }));
    try {
      const reply = await this.connector.startForward(
        forwardId,
        rule.kind,
        rule.bindHost,
        rule.bindPort,
        rule.targetHost,
        rule.targetPort,
      );
      // Re-read after the await: the rule may have been paused, deleted or
      // disconnected while the forward was being opened.
      const current = this.disposed ? undefined : this.ruleRow(ruleId);
      if (
        current === undefined ||
        this.status() !== "connected" ||
        current.rule.paused
      ) {
        await this.stopForwardSafe(ruleId);
        if (current !== undefined && this.status() === "connected") {
          this.updateRule(ruleId, (latest) => ({
            ...latest,
            state: latest.rule.paused ? "paused" : "stopped",
            bind: this.configuredBind(latest.rule),
            actualPort: 0,
            error: "",
          }));
        }
        return;
      }
      const info = parseForwardStart(reply);
      const bind = info.bind.length > 0 ? info.bind : this.configuredBind(rule);
      this.updateRule(ruleId, (latest) => ({
        ...latest,
        state: "active",
        bind,
        actualPort: info.port,
        error: "",
      }));
      this.logRule(
        t(verb === "resumed" ? "tunnel.ruleResumed" : "tunnel.ruleStarted", {
          name: rule.name,
          bind,
        }),
      );
    } catch (cause) {
      if (this.disposed) return;
      const current = this.ruleRow(ruleId);
      if (
        current === undefined ||
        this.status() !== "connected" ||
        current.rule.paused
      ) {
        // A pause/delete/disconnect won the race; do not report a failure.
        if (current !== undefined) {
          this.updateRule(ruleId, (latest) => ({
            ...latest,
            state: latest.rule.paused ? "paused" : "stopped",
            bind: this.configuredBind(latest.rule),
            actualPort: 0,
            error: "",
          }));
        }
        return;
      }
      const detail = sanitizeInlineText(
        cause instanceof Error ? cause.message : String(cause),
      );
      const message = detail.length > 0 ? detail : t("hosts.errorInvalid");
      this.updateRule(ruleId, (latest) => ({
        ...latest,
        state: "error",
        bind: this.configuredBind(rule),
        actualPort: 0,
        error: message,
      }));
      this.logRule(
        t("tunnel.ruleFailed", { name: rule.name, error: message }),
      );
    }
  }

  private async stopForwardSafe(ruleId: string): Promise<void> {
    try {
      await this.connector.stopForward(forwardIdFor(ruleId));
    } catch {
      // Stopping a forward that already went away (or whose connection is
      // gone) is not an error; the caller already updated its own state.
    }
  }

  private logRule(text: string): void {
    // Rule names come from the vault; sanitize before display/logging so a
    // bidi or control character cannot hide part of an event line.
    this.log(sanitizeInlineText(text));
  }

  private logPersistFailed(name: string, error: VaultErrorCode): void {
    this.logRule(
      t("tunnel.rulePersistFailed", {
        name: sanitizeInlineText(name),
        error: this.persistErrorText(error),
      }),
    );
  }

  private log(text: string): void {
    const entry: TunnelEvent = { at: Date.now(), text: sanitizeInlineText(text) };
    this.events.update((events) => {
      const next = [...events, entry];
      return next.length > TUNNEL_EVENT_CAP
        ? next.slice(next.length - TUNNEL_EVENT_CAP)
        : next;
    });
  }
}
