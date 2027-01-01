import {
  computed,
  horizontalSizeClass,
  keymap,
  Scroll,
  signal,
  Text,
  token,
  View,
} from "nsh";
import { t } from "nsh/i18n";
import { Button as BaseButton } from "nsh/base";

import type { AppConfig } from "../settings/config";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { isMobilePlatform } from "../ui/platform";
import { sanitizeInlineText } from "./safeText";
import {
  formatFileSize,
  formatFileTime,
  formatPermissions,
  type SftpConflict,
  type SftpLocalEntry,
  type SftpRemoteEntry,
  type SftpSession,
  type SftpTransfer,
} from "./sftp";
import type { TerminalWorkspace } from "./workspace";

// ── Shared helpers ──────────────────────────────────────────────────────────

function RemoteIcon(props: { entry: SftpRemoteEntry; size: number }) {
  return (
    <Icon
      name={props.entry.dir ? "folder" : props.entry.link ? "sync" : "doc"}
      size={props.size}
      tone="ink-2"
    />
  );
}

function transferPercent(transfer: SftpTransfer): number {
  if (transfer.state === "done") return 100;
  if (transfer.total <= 0) return 0;
  const ratio = (transfer.transferred / transfer.total) * 100;
  return Math.max(0, Math.min(100, Math.round(ratio)));
}

function transferSourceLabel(transfer: SftpTransfer): string {
  const target =
    transfer.direction === "upload"
      ? transfer.remotePath.slice(0, transfer.remotePath.lastIndexOf("/")) ||
        "/"
      : transfer.remotePath;
  return transfer.direction === "upload"
    ? t("sftp.transferLabelUpload", {
        name: sanitizeInlineText(transfer.name),
        target: sanitizeInlineText(target),
      })
    : t("sftp.transferLabelDownload", {
        name: sanitizeInlineText(transfer.name),
        target: sanitizeInlineText(target),
      });
}

function transferStateLabel(transfer: SftpTransfer): string {
  if (transfer.state === "queued") return t("sftp.stateQueued");
  if (transfer.state === "active") return t("sftp.stateActive");
  if (transfer.state === "paused") return t("sftp.statePaused");
  if (transfer.state === "done") return t("sftp.stateDone");
  if (transfer.state === "error") return t("sftp.stateError");
  return t("sftp.stateCancelled");
}

function ConflictDialog(props: { conflict: SftpConflict; session: SftpSession }) {
  const compact = computed(() => horizontalSizeClass() === "compact");
  const busy = signal(false);
  const name = computed(() => sanitizeInlineText(props.conflict.name));
  const destination = computed(() =>
    sanitizeInlineText(props.conflict.destination),
  );
  const hasRemainingConflicts = computed(
    () =>
      props.session
        .transfers()
        .filter((row) => row.state === "queued").length > 1,
  );
  const decide = (choice: "replace" | "keepBoth" | "skip", applyAll: boolean) => {
    if (busy()) return;
    busy.set(true);
    void props.session
      .resolveConflict(choice, applyAll)
      .finally(() => busy.set(false));
  };

  keymap.bind(
    "escape",
    () => {
      if (!busy()) void props.session.skipConflict();
    },
    { when: "always", overFocused: true },
  );

  return (
    <View
      class={`absolute inset-0 items-center px-3 ${compact() ? "pt-[72px] pb-3" : "pt-[110px]"}`}
      testID="sftp-conflict"
      style={{ zIndex: 22 }}
    >
      <View
        class="absolute inset-0"
        testID="sftp-conflict-scrim"
        onPress={() => {
          if (!busy()) void props.session.skipConflict();
        }}
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
      />
      <View
        role="alertdialog"
        accessibilityLabel={t("sftp.conflictTitle")}
        class={`${compact() ? "w-full max-h-full" : "w-[440px]"} max-w-full flex-col overflow-hidden rounded-(--r-btn) border border-sep bg-elevated`}
        style={{ boxShadow: "0 24px 64px rgba(0, 0, 0, 0.5)" }}
        testID="sftp-conflict-card"
      >
        <View class="shrink-0 flex-row items-center gap-2 px-4 py-3">
          <Icon name="warning" size={16} tone="warning" />
          <Text
            class="flex-1 text-(length:--text-subhead) font-semibold text-ink-1"
            testID="sftp-conflict-title"
          >
            {t("sftp.conflictTitle")}
          </Text>
          <IconButton
            icon="close"
            size="sm"
            label={t("tabs.close")}
            disabled={busy()}
            testID="sftp-conflict-close"
            onPress={() => void props.session.skipConflict()}
          />
        </View>
        <View class="shrink-0 flex-col gap-2 px-4 pb-2">
          <Text
            class="text-(length:--text-caption) text-ink-2"
            testID="sftp-conflict-desc"
          >
            {t("sftp.conflictDesc", {
              name: name(),
            })}
          </Text>
          <Text
            class="font-mono text-(length:--text-caption) text-ink-3"
            testID="sftp-conflict-destination"
          >
            {destination()}
          </Text>
        </View>
        <View class="shrink-0 flex-row flex-wrap gap-2 px-4 pb-2">
          <Button
            label={t("sftp.conflictReplace")}
            variant="danger"
            size="sm"
            compactTouch
            disabled={busy()}
            testID="sftp-conflict-replace"
            onPress={() => decide("replace", false)}
          />
          <Button
            label={t("sftp.conflictKeepBoth")}
            variant="primary"
            size="sm"
            compactTouch
            disabled={busy()}
            testID="sftp-conflict-keep-both"
            onPress={() => decide("keepBoth", false)}
          />
          <Button
            label={t("sftp.conflictSkip")}
            variant="secondary"
            size="sm"
            compactTouch
            disabled={busy()}
            testID="sftp-conflict-skip"
            onPress={() => decide("skip", false)}
          />
        </View>
        <If when={hasRemainingConflicts()}>
          <View class="shrink-0 flex-row items-center justify-end gap-2 border-t border-sep px-4 py-3">
            <Text class="min-w-0 flex-1 text-(length:--text-micro) text-ink-3">
              {t("sftp.conflictApplyAll")}
            </Text>
            <Button
              label={t("sftp.conflictReplace")}
              accessibilityLabel={`${t("sftp.conflictApplyAll")}: ${t("sftp.conflictReplace")}`}
              variant="outline"
              size="sm"
              compactTouch
              disabled={busy()}
              testID="sftp-conflict-all-replace"
              onPress={() => decide("replace", true)}
            />
            <Button
              label={t("sftp.conflictKeepBoth")}
              accessibilityLabel={`${t("sftp.conflictApplyAll")}: ${t("sftp.conflictKeepBoth")}`}
              variant="outline"
              size="sm"
              compactTouch
              disabled={busy()}
              testID="sftp-conflict-all-keep-both"
              onPress={() => decide("keepBoth", true)}
            />
            <Button
              label={t("sftp.conflictSkip")}
              accessibilityLabel={`${t("sftp.conflictApplyAll")}: ${t("sftp.conflictSkip")}`}
              variant="outline"
              size="sm"
              compactTouch
              disabled={busy()}
              testID="sftp-conflict-all-skip"
              onPress={() => decide("skip", true)}
            />
          </View>
        </If>
      </View>
    </View>
  );
}

export interface SftpConflictHostProps {
  workspace: TerminalWorkspace;
}

/**
 * Root-level conflict prompt for the focused SFTP session (mounts at
 * TerminalScreen like the tunnel-rule form so the scrim covers the chrome).
 */
export function SftpConflictOverlay(props: SftpConflictHostProps) {
  const current = computed(() => {
    if (props.workspace.view() !== "terminal") return null;
    const sftp = props.workspace.activeSftp();
    if (sftp === null) return null;
    const conflict = sftp.conflict();
    return conflict === null ? null : { sftp, conflict };
  });
  return (
    <If when={current()}>
      {(pair) => (
        <If when={pair().conflict}>
          {(conflict) => (
            <ConflictDialog conflict={conflict()} session={pair().sftp} />
          )}
        </If>
      )}
    </If>
  );
}

// ── Transfer queue ──────────────────────────────────────────────────────────

function QueueRowActions(props: {
  transfer: SftpTransfer;
  session: SftpSession;
}) {
  const live = computed(() => {
    const state = props.transfer.state;
    return state === "queued" || state === "active";
  });
  const paused = computed(() => props.transfer.state === "paused");
  const retryable = computed(
    () =>
      props.transfer.state === "error" || props.transfer.state === "cancelled",
  );
  const revealable = computed(
    () =>
      props.transfer.state === "done" && props.transfer.direction === "download",
  );
  const removable = computed(() => {
    const state = props.transfer.state;
    return state !== "active" && state !== "queued";
  });
  return (
    <View class="shrink-0 flex-row items-center gap-0.5">
      <If when={live()}>
        <IconButton
          icon="pause"
          size="sm"
          label={t("sftp.pause")}
          testID={`sftp-queue-pause-${props.transfer.id}`}
          onPress={() => props.session.pauseTransfer(props.transfer.id)}
        />
      </If>
      <If when={paused()}>
        <IconButton
          icon="play"
          size="sm"
          label={t("sftp.resume")}
          testID={`sftp-queue-resume-${props.transfer.id}`}
          onPress={() => props.session.resumeTransfer(props.transfer.id)}
        />
      </If>
      <If when={retryable()}>
        <IconButton
          icon="rerun"
          size="sm"
          label={t("sftp.retry")}
          testID={`sftp-queue-retry-${props.transfer.id}`}
          onPress={() => props.session.retryTransfer(props.transfer.id)}
        />
      </If>
      <If when={revealable()}>
        <IconButton
          icon="folder"
          size="sm"
          label={t("sftp.reveal")}
          testID={`sftp-queue-reveal-${props.transfer.id}`}
          onPress={() => props.session.revealDownload(props.transfer.id)}
        />
      </If>
      <If when={live() || removable()}>
        <IconButton
          icon="close"
          size="sm"
          label={live() ? t("sftp.cancel") : t("sftp.remove")}
          testID={`sftp-queue-remove-${props.transfer.id}`}
          onPress={() =>
            live()
              ? props.session.cancelTransfer(props.transfer.id)
              : props.session.removeTransfer(props.transfer.id)
          }
        />
      </If>
    </View>
  );
}

function QueueBar(props: {
  percent: number;
  done: boolean;
  error: boolean;
  direction: string;
}) {
  const fill = computed(() => {
    if (props.error) return "bg-danger";
    if (props.done || props.direction === "download") return "bg-success";
    return "bg-primary";
  });
  const width = computed(() => {
    const clamped = Math.max(0, Math.min(100, props.percent));
    return { width: `${clamped}%` as `${number}%`, height: "100%" as const };
  });
  return (
    <View
      class="min-w-[60px] flex-1 h-[6px] rounded-[3px] bg-fill-input"
      style={{ overflow: "hidden" }}
    >
      <View
        class={`h-full rounded-[3px] ${fill()}`}
        style={width()}
      />
    </View>
  );
}

function DesktopQueue(props: { session: SftpSession }) {
  const transfers = computed(() => props.session.transfers());
  const hasFinished = computed(() =>
    transfers().some(
      (row) => row.state === "done" || row.state === "cancelled",
    ),
  );
  const paused = computed(() => props.session.allPaused());
  const hasLive = computed(() =>
    transfers().some(
      (row) =>
        row.state === "queued" ||
        row.state === "active" ||
        row.state === "paused",
    ),
  );
  return (
    <View
      class="h-[162px] shrink-0 flex-col border-t border-sep bg-card"
      testID="sftp-queue"
    >
      <View class="shrink-0 flex-row items-center gap-2 px-3.5 py-2">
        <Text class="text-(length:--text-caption) font-semibold text-ink-2">
          {t("sftp.queueTitle")}
        </Text>
        <Text class="text-(length:--text-caption) text-ink-3 tabular-nums">
          {transfers().length}
        </Text>
        <View class="flex-1" />
        <If when={hasLive()}>
          <Button
            label={paused() ? t("sftp.resumeAll") : t("sftp.pauseAll")}
            variant="ghost"
            size="sm"
            testID="sftp-queue-pause-all"
            onPress={() =>
              paused() ? props.session.resumeAll() : props.session.pauseAll()
            }
          />
        </If>
        <If when={hasFinished()}>
          <Button
            label={t("sftp.clearFinished")}
            variant="ghost"
            size="sm"
            testID="sftp-queue-clear"
            onPress={() => props.session.clearFinished()}
          />
        </If>
      </View>
      <If when={transfers().length === 0}>
        <Text
          class="px-3.5 py-2 text-(length:--text-caption) text-ink-3"
          testID="sftp-queue-empty"
        >
          {t("sftp.queueEmpty")}
        </Text>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col"
        testID="sftp-queue-rows"
      >
        <Each of={transfers()} key={(row) => row.id}>
          {(row) => (
            <View
              accessibilityLabel={t("sftp.transferRowLabel", {
                name: transferSourceLabel(row()),
                state: transferStateLabel(row()),
              })}
              class="h-[30px] shrink-0 flex-row items-center gap-2.5 px-3.5"
              testID={`sftp-queue-row-${row().id}`}
            >
              <Icon
                name={row().direction === "upload" ? "upload" : "download"}
                size={14}
                tone={
                  row().state === "done"
                    ? "success"
                    : row().state === "error"
                      ? "danger"
                      : row().direction === "upload"
                        ? "primary"
                        : "success"
                }
              />
              <Text
                class="min-w-0 max-w-[260px] flex-1 truncate text-(length:--text-caption) text-ink-1"
                style={{ minWidth: 0 }}
                testID={`sftp-queue-label-${row().id}`}
              >
                {transferSourceLabel(row())}
              </Text>
              <QueueBar
                percent={transferPercent(row())}
                done={row().state === "done"}
                error={row().state === "error"}
                direction={row().direction}
              />
              <Text
                class="w-[52px] shrink-0 text-right font-mono text-(length:--text-caption) text-ink-2 tabular-nums"
                testID={`sftp-queue-state-${row().id}`}
              >
                {row().state === "done"
                  ? t("sftp.stateDone")
                  : row().state === "error"
                    ? t("sftp.stateError")
                    : row().state === "cancelled"
                      ? t("sftp.stateCancelled")
                      : row().state === "paused"
                        ? t("sftp.statePaused")
                        : row().state === "queued"
                          ? t("sftp.stateQueued")
                          : `${transferPercent(row())}%`}
              </Text>
              <If when={row().state === "error" && row().error.length > 0}>
                <Text
                  class="max-w-[160px] shrink-0 truncate text-(length:--text-micro) text-danger-text"
                  style={{ minWidth: 0 }}
                  testID={`sftp-queue-error-${row().id}`}
                >
                  {sanitizeInlineText(row().error)}
                </Text>
              </If>
              <QueueRowActions transfer={row()} session={props.session} />
            </View>
          )}
        </Each>
      </Scroll>
    </View>
  );
}

// ── Path bar (single pane) ──────────────────────────────────────────────────

function SinglePathBar(props: {
  session: SftpSession;
  connected: boolean;
  onToggleDual: () => void;
  showDualToggle: boolean;
  dual: boolean;
}) {
  const selectedCount = computed(() => props.session.remoteSelected().length);
  const label = computed(() => props.session.remoteLabel());
  return (
    <View
      class="h-10 shrink-0 flex-row items-center gap-2.5 border-b border-sep px-3.5"
      testID="sftp-pathbar"
    >
      <View class="min-w-0 flex-1 flex-row items-center gap-1.5">
        <IconButton
          icon="chevron-up"
          size="sm"
          label={t("sftp.up")}
          disabled={!props.connected || props.session.remotePath() === "/"}
          testID="sftp-up"
          onPress={() => void props.session.remoteUp()}
        />
        <Text
          class="min-w-0 truncate font-mono text-(length:--text-caption) text-ink-2"
          style={{ minWidth: 0 }}
          testID="sftp-remote-label"
        >
          {label()}
        </Text>
        <Icon name="chevron-right" size={12} tone="chevron" />
        <Text
          class="shrink-0 text-(length:--text-caption) text-ink-3"
          testID="sftp-selected-count"
        >
          {selectedCount() > 0
            ? t("sftp.selectedCount", { count: selectedCount() })
            : ""}
        </Text>
      </View>
      <View
        class={`shrink-0 flex-row items-center rounded-(--r-chip) px-2 py-0.5 transition-colors duration-[120ms] motion-reduce:transition-none ${
          props.connected ? "bg-success/15" : "bg-elevated-2"
        }`}
        testID="sftp-status-chip"
      >
        <Text
          class={`text-(length:--text-micro) ${
            props.connected ? "text-success-text" : "text-ink-2"
          }`}
        >
          {t(props.connected ? "sftp.connected" : "sftp.disconnected")}
        </Text>
      </View>
      <If when={props.showDualToggle}>
        <Button
          label={
            props.dual ? t("sftp.dualToggleSingle") : t("sftp.dualToggleDual")
          }
          variant="ghost"
          size="sm"
          testID="sftp-toggle-dual"
          onPress={props.onToggleDual}
        />
      </If>
      <Button
        icon="upload"
        label={t("sftp.upload")}
        variant="primary"
        size="sm"
        disabled={!props.connected}
        testID="sftp-upload"
        onPress={() => void props.session.pickAndUpload()}
      />
      <Button
        icon="download"
        label={t("sftp.download")}
        variant="secondary"
        size="sm"
        disabled={!props.connected || selectedCount() === 0}
        testID="sftp-download"
        onPress={() => void props.session.downloadSelected()}
      />
    </View>
  );
}

// ── Remote table (single pane, desktop) ─────────────────────────────────────

function RemoteTableDesktop(props: { session: SftpSession; connected: boolean }) {
  const entries = computed(() => props.session.remoteEntries());
  const selected = computed(() => props.session.remoteSelected());
  const loading = computed(() => props.session.remoteLoading());
  const error = computed(() => props.session.remoteError());
  const errorFlash = computed(() => props.session.actionError());
  const onRowPress = (entry: SftpRemoteEntry, double: boolean) => {
    if (double) {
      if (entry.dir) {
        void props.session.enterRemote(entry.name);
      } else {
        void props.session.downloadEntry(entry.name);
      }
      return;
    }
    props.session.selectRemote(entry.name);
  };
  return (
    <View class="min-h-0 flex-1 flex-col bg-base">
      <View
        class="h-[34px] shrink-0 flex-row items-center gap-2.5 border-b border-sep px-3.5"
        testID="sftp-table-head"
      >
        <Text class="min-w-0 flex-1 text-(length:--text-micro) text-ink-3">
          {t("sftp.colName")}
        </Text>
        <Text class="w-[90px] shrink-0 text-right text-(length:--text-micro) text-ink-3">
          {t("sftp.colSize")}
        </Text>
        <Text class="w-[130px] shrink-0 text-(length:--text-caption) text-ink-3">
          {t("sftp.colTime")}
        </Text>
        <Text class="w-[84px] shrink-0 text-(length:--text-micro) text-ink-3">
          {t("sftp.colPermissions")}
        </Text>
      </View>
      <If when={error().length > 0}>
        <Text
          role="alert"
          class="px-3.5 py-1.5 text-(length:--text-caption) text-danger-text"
          testID="sftp-error"
        >
          {error()}
        </Text>
      </If>
      <If when={errorFlash().length > 0}>
        <Text
          role="alert"
          class="px-3.5 py-1.5 text-(length:--text-caption) text-danger-text"
          testID="sftp-action-error"
        >
          {errorFlash()}
        </Text>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col"
        testID="sftp-remote-list"
      >
        <If when={entries().length === 0 && !loading()}>
          <View class="items-center px-6 py-10" testID="sftp-remote-empty">
            <Text class="text-(length:--text-caption) text-ink-3">
              {t("sftp.emptyRemote")}
            </Text>
          </View>
        </If>
        <Each of={entries()} key={(entry) => entry.name}>
          {(entry) => {
            const isSelected = computed(() => selected().includes(entry().name));
            return (
              <View
                role="button"
                accessibilityLabel={sanitizeInlineText(entry().name)}
                class={`h-[34px] shrink-0 flex-row items-center gap-2.5 border-b border-sep-row px-3.5 transition-colors duration-[120ms] motion-reduce:transition-none ${isSelected() ? "bg-tint" : "hover:bg-tint"}`}
                style={{ minWidth: 0 }}
                testID={`sftp-remote-row-${entry().name}`}
                onPress={(event) =>
                  onRowPress(entry(), event.clickCount >= 2)
                }
              >
                <RemoteIcon entry={entry()} size={15} />
                <Text
                  class="min-w-0 flex-1 truncate text-(length:--text-footnote) text-ink-1"
                  style={{ minWidth: 0 }}
                >
                  {sanitizeInlineText(entry().name)}
                </Text>
                <Text class="w-[90px] shrink-0 text-right font-mono text-(length:--text-caption) text-ink-2 tabular-nums">
                  {entry().dir ? "—" : formatFileSize(entry().size)}
                </Text>
                <Text
                  class="w-[130px] shrink-0 text-(length:--text-caption) text-ink-3 tabular-nums"
                >
                  {formatFileTime(entry().mtime)}
                </Text>
                <Text
                  class="w-[84px] shrink-0 font-mono text-(length:--text-caption) text-ink-3"
                >
                  {formatPermissions(
                    entry().permissions,
                    entry().dir,
                    entry().link,
                  )}
                </Text>
              </View>
            );
          }}
        </Each>
      </Scroll>
    </View>
  );
}

// ── Dual-pane layout (desktop option) ───────────────────────────────────────

function LocalPane(props: { session: SftpSession }) {
  const entries = computed(() => props.session.localEntries());
  const selected = computed(() => props.session.localSelected());
  const path = computed(() => props.session.localPath());
  const error = computed(() => props.session.localError());
  const onRowPress = (entry: SftpLocalEntry, double: boolean) => {
    if (double) {
      if (entry.dir) {
        void props.session.enterLocal(entry.name);
      } else {
        props.session.selectLocal(entry.name);
      }
      return;
    }
    props.session.selectLocal(entry.name);
  };
  return (
    <View
      class="min-w-0 flex-1 flex-col overflow-hidden rounded-(--r-input) border border-sep bg-card"
      testID="sftp-local-pane"
    >
      <View class="shrink-0 flex-row items-center gap-2 border-b border-sep bg-elevated px-3 py-2">
        <IconButton
          icon="chevron-up"
          size="sm"
          label={t("sftp.up")}
          testID="sftp-local-up"
          onPress={() => void props.session.localUp()}
        />
        <Text
          class="min-w-0 flex-1 truncate font-mono text-(length:--text-caption) font-semibold text-ink-2"
          style={{ minWidth: 0 }}
          testID="sftp-local-label"
        >
          {t("sftp.localPaneLabel", {
            path: sanitizeInlineText(path()) || "—",
          })}
        </Text>
        <Button
          label={t("sftp.chooseLocalDir")}
          variant="secondary"
          size="sm"
          testID="sftp-local-choose"
          onPress={() => void props.session.chooseLocalDir()}
        />
      </View>
      <If when={error().length > 0}>
        <Text
          role="alert"
          class="px-3 py-1 text-(length:--text-caption) text-danger-text"
          testID="sftp-local-error"
        >
          {error()}
        </Text>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col"
        testID="sftp-local-list"
      >
        <If when={entries().length === 0}>
          <View class="items-center px-6 py-8" testID="sftp-local-empty">
            <Text class="text-(length:--text-caption) text-ink-3">
              {t("sftp.emptyLocal")}
            </Text>
          </View>
        </If>
        <Each of={entries()} key={(entry) => entry.name}>
          {(entry) => {
            const isSelected = computed(() => selected().includes(entry().name));
            return (
              <View
                role="button"
                accessibilityLabel={sanitizeInlineText(entry().name)}
                class={`h-[32px] shrink-0 flex-row items-center gap-2.5 border-b border-sep-row px-3 transition-colors duration-[120ms] motion-reduce:transition-none ${isSelected() ? "bg-tint" : "hover:bg-tint"}`}
                style={{ minWidth: 0 }}
                testID={`sftp-local-row-${entry().name}`}
                onPress={(event) =>
                  onRowPress(entry(), event.clickCount >= 2)
                }
              >
                <Icon
                  name={entry().dir ? "folder" : "doc"}
                  size={15}
                  tone="ink-2"
                />
                <Text
                  class="min-w-0 flex-1 truncate text-(length:--text-footnote) text-ink-1"
                  style={{ minWidth: 0 }}
                >
                  {sanitizeInlineText(entry().name)}
                </Text>
                <Text class="w-[70px] shrink-0 text-right font-mono text-(length:--text-micro) text-ink-2 tabular-nums">
                  {entry().dir ? "—" : formatFileSize(entry().size)}
                </Text>
              </View>
            );
          }}
        </Each>
      </Scroll>
    </View>
  );
}

function RemotePaneDual(props: { session: SftpSession; connected: boolean }) {
  const entries = computed(() => props.session.remoteEntries());
  const selected = computed(() => props.session.remoteSelected());
  const error = computed(() => props.session.remoteError());
  const selectedCount = computed(() => selected().length);
  const onRowPress = (entry: SftpRemoteEntry, double: boolean) => {
    if (double) {
      if (entry.dir) {
        void props.session.enterRemote(entry.name);
      } else {
        void props.session.downloadEntry(entry.name);
      }
      return;
    }
    props.session.selectRemote(entry.name);
  };
  return (
    <View
      class="min-w-0 flex-1 flex-col overflow-hidden rounded-(--r-input) border border-sep bg-term"
      testID="sftp-remote-pane"
    >
      <View class="shrink-0 flex-row items-center gap-2 border-b border-term-sep-row bg-term-elev px-3 py-2">
        <Text
          class="min-w-0 flex-1 truncate font-mono text-(length:--text-caption) font-semibold text-term-ink-2"
          style={{ minWidth: 0 }}
          testID="sftp-remote-pane-label"
        >
          {t("sftp.remotePaneLabel", {
            target: sanitizeInlineText(props.session.remoteLabel()),
          })}
        </Text>
        <If when={selectedCount() > 0}>
          <Text
            class="shrink-0 text-(length:--text-micro) text-term-ink-2 tabular-nums"
            testID="sftp-remote-pane-selected"
          >
            {t("sftp.selectedCount", { count: selectedCount() })}
          </Text>
        </If>
      </View>
      <If when={error().length > 0}>
        <Text
          role="alert"
          class="px-3 py-1 text-(length:--text-caption) text-term-danger"
          testID="sftp-error"
        >
          {error()}
        </Text>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col"
        testID="sftp-remote-list"
      >
        <If when={entries().length === 0}>
          <View class="items-center px-6 py-8" testID="sftp-remote-empty">
            <Text class="text-(length:--text-caption) text-term-ink-2">
              {t("sftp.emptyRemote")}
            </Text>
          </View>
        </If>
        <Each of={entries()} key={(entry) => entry.name}>
          {(entry) => {
            const isSelected = computed(() => selected().includes(entry().name));
            return (
              <View
                role="button"
                accessibilityLabel={sanitizeInlineText(entry().name)}
                class={`h-[32px] shrink-0 flex-row items-center gap-2.5 border-b border-term-sep-row px-3 transition-colors duration-[120ms] motion-reduce:transition-none ${isSelected() ? "bg-tint" : "hover:bg-tint"}`}
                style={{ minWidth: 0 }}
                testID={`sftp-remote-row-${entry().name}`}
                onPress={(event) =>
                  onRowPress(entry(), event.clickCount >= 2)
                }
              >
                <Icon
                  name={entry().dir ? "folder" : entry().link ? "sync" : "doc"}
                  size={15}
                  tone="term-ink-2"
                />
                <Text
                  class="min-w-0 flex-1 truncate text-(length:--text-footnote) text-term-ink"
                  style={{ minWidth: 0 }}
                >
                  {sanitizeInlineText(entry().name)}
                </Text>
                <Text class="w-[70px] shrink-0 text-right font-mono text-(length:--text-micro) text-term-ink-2 tabular-nums">
                  {entry().dir ? "—" : formatFileSize(entry().size)}
                </Text>
              </View>
            );
          }}
        </Each>
      </Scroll>
    </View>
  );
}

function DualPaneBody(props: {
  session: SftpSession;
  connected: boolean;
  localAvailable: boolean;
}) {
  const localSelected = computed(() => props.session.localSelected().length);
  const remoteSelected = computed(() => props.session.remoteSelected().length);
  return (
    <View
      class="min-h-0 flex-1 flex-row gap-2 p-2"
      testID="sftp-dual-body"
    >
      <If when={props.localAvailable}>
        <LocalPane session={props.session} />
      </If>
      <View class="w-[130px] shrink-0 items-center justify-center gap-1.5">
        <Button
          icon="upload"
          label={t("sftp.transferToRemote")}
          variant="primary"
          size="sm"
          disabled={!props.connected || localSelected() === 0}
          testID="sftp-transfer-upload"
          onPress={() => void props.session.uploadLocalSelected()}
        />
        <Button
          icon="download"
          label={t("sftp.transferToLocal")}
          variant="secondary"
          size="sm"
          disabled={!props.connected || remoteSelected() === 0}
          testID="sftp-transfer-download"
          onPress={() => void props.session.downloadSelected()}
        />
      </View>
      <RemotePaneDual session={props.session} connected={props.connected} />
    </View>
  );
}

// ── Mobile layout ───────────────────────────────────────────────────────────

function MobileRemoteList(props: {
  session: SftpSession;
  connected: boolean;
  mobile: boolean;
}) {
  const entries = computed(() => props.session.remoteEntries());
  const selected = computed(() => props.session.remoteSelected());
  const error = computed(() => props.session.remoteError());
  const actionError = computed(() => props.session.actionError());
  const detailName = signal<string | null>(null);
  const detail = computed(() => {
    const name = detailName();
    if (name === null) return null;
    const entry = entries().find((row) => row.name === name);
    return entry === undefined ? null : entry;
  });
  const onRowPress = (entry: SftpRemoteEntry) => {
    if (entry.dir) {
      void props.session.enterRemote(entry.name);
      return;
    }
    if (selected().includes(entry.name)) {
      props.session.toggleRemote(entry.name);
    } else {
      props.session.selectRemote(entry.name);
    }
    detailName.update((current) => (current === entry.name ? null : entry.name));
  };
  return (
    <View class="min-h-0 flex-1 flex-col">
      <If when={error().length > 0}>
        <Text
          role="alert"
          class="px-3.5 py-1.5 text-(length:--text-caption) text-danger-text"
          testID="sftp-error"
        >
          {error()}
        </Text>
      </If>
      <If when={actionError().length > 0}>
        <Text
          role="alert"
          class="px-3.5 py-1.5 text-(length:--text-caption) text-danger-text"
          testID="sftp-action-error"
        >
          {actionError()}
        </Text>
      </If>
      <Scroll
        class="min-h-0 flex-1"
        contentClass="flex-col"
        testID="sftp-remote-list"
      >
        <If when={entries().length === 0}>
          <View class="items-center px-6 py-10" testID="sftp-remote-empty">
            <Text class="text-(length:--text-caption) text-ink-3">
              {t("sftp.emptyRemote")}
            </Text>
          </View>
        </If>
        <Each of={entries()} key={(entry) => entry.name}>
          {(entry) => {
            const isSelected = computed(() => selected().includes(entry().name));
            return (
              <View class="shrink-0 flex-col border-b border-sep-row">
                <View
                  role="button"
                  accessibilityLabel={sanitizeInlineText(entry().name)}
                  class={`flex-row items-center gap-2.5 px-3.5 py-2.5 transition-colors duration-[120ms] motion-reduce:transition-none ${isSelected() ? "bg-tint" : "active:bg-tint"}`}
                  style={{ minWidth: 0 }}
                  testID={`sftp-mobile-row-${entry().name}`}
                  onPress={() => onRowPress(entry())}
                  onLongPress={() => props.session.toggleRemote(entry().name)}
                >
                  <RemoteIcon entry={entry()} size={16} />
                  <View class="min-w-0 flex-1 flex-col">
                    <Text
                      class="truncate text-(length:--text-footnote) font-semibold text-ink-title"
                      style={{ minWidth: 0 }}
                    >
                      {sanitizeInlineText(entry().name)}
                    </Text>
                    <Text
                      class="font-mono text-(length:--text-micro) text-ink-3 tabular-nums"
                    >
                      {entry().dir
                        ? t("sftp.rowFolderMeta", {
                            time: formatFileTime(entry().mtime),
                          })
                        : t("sftp.rowFileMeta", {
                            size: formatFileSize(entry().size),
                            time: formatFileTime(entry().mtime),
                          })}
                    </Text>
                  </View>
                  <Icon name="chevron-right" size={14} tone="ink-3" />
                </View>
                <If when={detailName() === entry().name && detail() !== null}>
                  <View
                    class="bg-elevated px-3.5 py-1.5"
                    testID={`sftp-mobile-detail-${entry().name}`}
                  >
                    <Text class="font-mono text-(length:--text-micro) text-ink-2">
                      {t("sftp.fileDetail", {
                        size: entry().dir
                          ? "—"
                          : formatFileSize(entry().size),
                        time: formatFileTime(entry().mtime),
                        permissions: formatPermissions(
                          entry().permissions,
                          entry().dir,
                          entry().link,
                        ),
                      })}
                    </Text>
                  </View>
                </If>
              </View>
            );
          }}
        </Each>
      </Scroll>
      <If when={selected().length > 0}>
        <View
          class="shrink-0 flex-row items-center gap-2 border-t border-sep bg-card px-3.5 py-2"
          testID="sftp-mobile-actions"
        >
          <Text class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-2">
            {t("sftp.selectedCount", { count: selected().length })}
          </Text>
          <Button
            icon="download"
            label={t("sftp.mobileDownload")}
            variant="primary"
            size="sm"
            compactTouch
            disabled={!props.connected}
            testID="sftp-mobile-download"
            onPress={() => void props.session.downloadSelected()}
          />
          <Button
            label={t("sftp.mobileClearSelection")}
            variant="ghost"
            size="sm"
            compactTouch
            testID="sftp-mobile-clear-selection"
            onPress={() => props.session.clearRemoteSelection()}
          />
        </View>
      </If>
    </View>
  );
}

function MobilePathBar(props: {
  session: SftpSession;
  connected: boolean;
  reported?: boolean;
}) {
  const label = computed(() => props.session.remoteLabel());
  const atRoot = computed(() => props.session.remotePath() === "/");
  return (
    <View
      class="h-10 shrink-0 flex-row items-center gap-2 border-b border-sep px-3.5"
      testID="sftp-pathbar"
    >
      <IconButton
        icon="chevron-left"
        size="sm"
        label={t("sftp.up")}
        disabled={!props.connected || atRoot()}
        testID="sftp-mobile-up"
        onPress={() => void props.session.remoteUp()}
      />
      <Text
        class="min-w-0 flex-1 truncate font-mono text-(length:--text-caption) text-ink-2"
        style={{ minWidth: 0 }}
        testID="sftp-remote-label"
      >
        {label()}
      </Text>
      <View
        class={`shrink-0 flex-row items-center rounded-(--r-chip) px-2 py-0.5 transition-colors duration-[120ms] motion-reduce:transition-none ${
          props.connected ? "bg-success/15" : "bg-elevated-2"
        }`}
        testID="sftp-status-chip"
      >
        <Text
          class={`text-(length:--text-micro) ${
            props.connected ? "text-success-text" : "text-ink-2"
          }`}
        >
          {t(props.connected ? "sftp.connectedShort" : "sftp.disconnected")}
        </Text>
      </View>
    </View>
  );
}

function MobileQueueBar(props: {
  session: SftpSession;
  expanded: boolean;
  onToggle: () => void;
}) {
  const active = computed(() => {
    const rows = props.session.transfers();
    return (
      rows.find((row) => row.state === "active" || row.state === "queued") ??
      rows.find((row) => row.state === "paused" || row.state === "error") ??
      null
    );
  });
  const count = computed(
    () =>
      props.session
        .transfers()
        .filter((row) => row.state !== "done" && row.state !== "cancelled")
        .length,
  );
  const current = computed<SftpTransfer | null>(() => active());
  return (
    <View
      class="h-[42px] shrink-0 flex-row items-center gap-2 border-t border-sep bg-card px-3.5"
      testID="sftp-mobile-queue"
    >
      <If when={current() === null}>
        <Text
          class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-3"
          testID="sftp-mobile-queue-empty"
        >
          {t("sftp.queueTitle")}
        </Text>
      </If>
      <If when={current()}>
        {(row) => (
          <View class="min-w-0 flex-1 flex-row items-center gap-2">
            <Icon
              name={row().direction === "upload" ? "upload" : "download"}
              size={14}
              tone={row().direction === "upload" ? "primary" : "success"}
            />
            <Text
              class="max-w-[110px] shrink-0 truncate text-(length:--text-caption) text-ink-1"
              style={{ minWidth: 0 }}
              testID="sftp-mobile-queue-name"
            >
              {sanitizeInlineText(row().name)}
            </Text>
            <QueueBar
              percent={transferPercent(row())}
              done={false}
              error={row().state === "error"}
              direction={row().direction}
            />
            <Text
              class="shrink-0 font-mono text-(length:--text-caption) text-ink-2 tabular-nums"
              testID="sftp-mobile-queue-percent"
            >
              {row().state === "active" || row().state === "queued"
                ? `${transferPercent(row())}%`
                : transferStateLabel(row())}
            </Text>
            <If when={row().state === "active" || row().state === "queued"}>
              <IconButton
                icon="pause"
                size="sm"
                label={t("sftp.pause")}
                testID="sftp-mobile-queue-pause"
                onPress={() => props.session.pauseTransfer(row().id)}
              />
            </If>
            <If when={row().state === "paused"}>
              <IconButton
                icon="play"
                size="sm"
                label={t("sftp.resume")}
                testID="sftp-mobile-queue-resume"
                onPress={() => props.session.resumeTransfer(row().id)}
              />
            </If>
            <If when={row().state === "error"}>
              <IconButton
                icon="rerun"
                size="sm"
                label={t("sftp.retry")}
                testID="sftp-mobile-queue-retry"
                onPress={() => props.session.retryTransfer(row().id)}
              />
            </If>
            <If when={row().state === "error" || row().state === "paused" || row().state === "cancelled"}>
              <IconButton
                icon="close"
                size="sm"
                label={t("sftp.remove")}
                testID="sftp-mobile-queue-remove"
                onPress={() => props.session.removeTransfer(row().id)}
              />
            </If>
            <If when={row().state === "active" || row().state === "queued"}>
              <IconButton
                icon="close"
                size="sm"
                label={t("sftp.cancel")}
                testID="sftp-mobile-queue-cancel"
                onPress={() => props.session.cancelTransfer(row().id)}
              />
            </If>
          </View>
        )}
      </If>
      <IconButton
        icon={props.expanded ? "chevron-down" : "chevron-up"}
        size="sm"
        label={
          props.expanded
            ? t("sftp.mobileQueueCollapse")
            : t("sftp.mobileQueueExpand")
        }
        testID="sftp-mobile-queue-toggle"
        onPress={props.onToggle}
      />
      <If when={count() > 0 && current() === null}>
        <Text class="shrink-0 text-(length:--text-micro) text-ink-3 tabular-nums">
          {count()}
        </Text>
      </If>
    </View>
  );
}

// ── Empty / disconnected ────────────────────────────────────────────────────

function SftpConnectGuide(props: { workspace: TerminalWorkspace }) {
  return (
    <View
      class="relative min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2.5 bg-base px-6"
      testID="sftp-connect-guide"
    >
      <View class="size-12 items-center justify-center rounded-(--r-card) border border-sep bg-card">
        <Icon name="folder" size={22} tone="ink-3" />
      </View>
      <Text
        class="text-center text-(length:--text-subhead) font-semibold text-ink-title"
        testID="sftp-connect-title"
      >
        {t("sftp.connectTitle")}
      </Text>
      <Text class="max-w-[420px] text-center text-(length:--text-caption) text-ink-2">
        {t("sftp.connectDesc")}
      </Text>
      <Button
        label={t("sftp.openHosts")}
        icon="server"
        variant="secondary"
        size="sm"
        compactTouch
        testID="sftp-open-hosts"
        onPress={() => props.workspace.setView("hosts")}
      />
    </View>
  );
}

// ── Panel ───────────────────────────────────────────────────────────────────

export interface SftpPanelProps {
  panelId: string;
  workspace: TerminalWorkspace;
  config?: () => AppConfig;
}

/**
 * SFTP file session surface (feature 26; design spec §6.1): single-pane
 * baseline (path bar + file table + bottom transfer queue), optional
 * dual-pane layout (desktop setting `terminal.dual_pane`), and the mobile
 * single-column list with FAB upload and a collapsible queue bar. The
 * conflict prompt and app-bar actions are mounted by TerminalScreen.
 */
export function SftpPanel(props: SftpPanelProps) {
  const mobile = isMobilePlatform();
  const session = computed<SftpSession | null>(
    () => props.workspace.sftpForPanel(props.panelId) ?? null,
  );
  const connected = computed(() => session()?.status() === "connected");
  const dual = computed(
    () => !mobile && (props.config?.().dualPane ?? false),
  );
  const localAvailable = computed(() => session()?.localAvailable() === true);
  const mobileQueueOpen = signal(false);
  const toggleDual = () => {
    const current = dual();
    void props.workspace.saveConfig({
      terminal: { dualPane: !current },
    });
  };
  return (
    <View
      class="relative min-h-0 min-w-0 flex-1 flex-col bg-base"
      testID={`sftp-panel-${props.panelId}`}
    >
      <If when={session() === null}>
        <SftpConnectGuide workspace={props.workspace} />
      </If>
      <If when={session()}>
        {(current) => (
          <>
            <If when={mobile}>
              <MobilePathBar
                session={current()}
                connected={connected()}
              />
              <If when={!connected()}>
                <View
                  class="shrink-0 flex-row items-center gap-2 border-b border-sep bg-elevated px-3.5 py-2"
                  testID="sftp-disconnected-note"
                >
                  <Icon name="info" size={14} tone="ink-3" />
                  <Text
                    class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2"
                    style={{ minWidth: 0 }}
                  >
                    {t("sftp.disconnectedHint")}
                  </Text>
                  <Button
                    label={t("sftp.closeSession")}
                    variant="secondary"
                    size="sm"
                    compactTouch
                    testID="sftp-close"
                    onPress={() => props.workspace.closePanel(props.panelId)}
                  />
                </View>
              </If>
              <MobileRemoteList
                session={current()}
                connected={connected()}
                mobile={mobile}
              />
              <If when={mobileQueueOpen()}>
                <View
                  class="max-h-[220px] shrink-0 flex-col border-t border-sep bg-card"
                  testID="sftp-mobile-queue-sheet"
                >
                  <DesktopQueue session={current()} />
                </View>
              </If>
              <If when={connected() && !mobileQueueOpen()}>
                <BaseButton
                  accessibilityLabel={t("sftp.upload")}
                  onPress={() => void current().pickAndUpload()}
                  testID="sftp-mobile-upload"
                  class="absolute right-4 bottom-[54px] size-11 items-center justify-center rounded-(--r-capsule) bg-primary hover:opacity-90 active:scale-95 transition-[opacity,transform] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none motion-reduce:active:scale-100"
                >
                  <Icon name="upload" size={20} tone="on-accent" />
                </BaseButton>
              </If>
              <MobileQueueBar
                session={current()}
                expanded={mobileQueueOpen()}
                onToggle={() => mobileQueueOpen.update((open) => !open)}
              />
            </If>
            <If when={!mobile}>
              <If when={dual()}>
                <View
                  class="h-10 shrink-0 flex-row items-center gap-2.5 border-b border-sep px-3.5"
                  testID="sftp-pathbar"
                >
                  <Text
                    class="shrink-0 font-mono text-(length:--text-caption) text-ink-2"
                  >
                    {t("sftp.dualTitle")}
                  </Text>
                  <View class="flex-1" />
                  <View
                    class={`shrink-0 flex-row items-center rounded-(--r-chip) px-2 py-0.5 transition-colors duration-[120ms] motion-reduce:transition-none ${
                      connected() ? "bg-success/15" : "bg-elevated-2"
                    }`}
                    testID="sftp-status-chip"
                  >
                    <Text
                      class={`text-(length:--text-micro) ${
                        connected()
                          ? "text-success-text"
                          : "text-ink-2"
                      }`}
                    >
                      {t(
                        connected()
                          ? "sftp.connected"
                          : "sftp.disconnected",
                      )}
                    </Text>
                  </View>
                  <Button
                    label={t("sftp.dualToggleSingle")}
                    variant="ghost"
                    size="sm"
                    testID="sftp-toggle-dual"
                    onPress={toggleDual}
                  />
                </View>
                <If when={!connected()}>
                  <View
                    class="shrink-0 flex-row items-center gap-2 border-b border-sep bg-elevated px-3.5 py-2"
                    testID="sftp-disconnected-note"
                  >
                    <Icon name="info" size={14} tone="ink-3" />
                    <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2">
                      {t("sftp.disconnectedHint")}
                    </Text>
                    <Button
                      label={t("sftp.closeSession")}
                      variant="secondary"
                      size="sm"
                      compactTouch
                      testID="sftp-close"
                      onPress={() => props.workspace.closePanel(props.panelId)}
                    />
                  </View>
                </If>
                <DualPaneBody
                  session={current()}
                  connected={connected()}
                  localAvailable={localAvailable()}
                />
                <DesktopQueue session={current()} />
              </If>
              <If when={!dual()}>
                <SinglePathBar
                  session={current()}
                  connected={connected()}
                  showDualToggle
                  dual={false}
                  onToggleDual={toggleDual}
                />
                <If when={!connected()}>
                  <View
                    class="shrink-0 flex-row items-center gap-2 border-b border-sep bg-elevated px-3.5 py-2"
                    testID="sftp-disconnected-note"
                  >
                    <Icon name="info" size={14} tone="ink-3" />
                    <Text class="min-w-0 flex-1 text-(length:--text-caption) text-ink-2">
                      {t("sftp.disconnectedHint")}
                    </Text>
                    <Button
                      label={t("sftp.closeSession")}
                      variant="secondary"
                      size="sm"
                      compactTouch
                      testID="sftp-close"
                      onPress={() => props.workspace.closePanel(props.panelId)}
                    />
                  </View>
                </If>
                <RemoteTableDesktop
                  session={current()}
                  connected={connected()}
                />
                <DesktopQueue session={current()} />
              </If>
            </If>
          </>
        )}
      </If>
    </View>
  );
}
