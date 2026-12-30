import { Button as BaseButton } from "nsh/base";
import {
  computed,
  effect,
  horizontalSizeClass,
  Scroll,
  signal,
  Text,
  View,
  type Accessor,
} from "nsh";
import { BackHandler } from "nsh/mobile";
import { t, type TranslationKey } from "nsh/i18n";

import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Menu, MenuItem, MenuIconTrigger } from "../ui/Menu";
import { isMobilePlatform } from "../ui/platform";
import { TextField } from "../ui/TextField";
import {
  blockCommandDisplay,
  blockDot,
  blockDotClass,
  blockDuration,
  blockOutputPreview,
  blockTitle,
} from "./blockView";
import {
  sanitizeInlineText,
  sanitizeMultilineText,
} from "./safeText";
import { relativeAge } from "./trustText";
import type { HistoryEntry, TerminalWorkspace } from "./workspace";

type HistoryFilter = "all" | "ok" | "err" | "starred";

const FILTERS: readonly {
  id: HistoryFilter;
  labelKey: TranslationKey;
  testID: string;
}[] = [
  { id: "all", labelKey: "history.filterAll", testID: "history-filter-all" },
  { id: "ok", labelKey: "history.filterOk", testID: "history-filter-ok" },
  { id: "err", labelKey: "history.filterErr", testID: "history-filter-err" },
  {
    id: "starred",
    labelKey: "history.filterStarred",
    testID: "history-filter-starred",
  },
];

export interface HistoryViewProps {
  workspace: TerminalWorkspace;
}

/**
 * Cross-session block history view (design spec §5, `blocks-history.html`):
 * a separate app-level scope from the terminal's in-session output. Blocks
 * from every live session are searchable, filterable by result or session,
 * and open the block detail push view (full output, AI explanation, audit
 * trail). The terminal stays mounted underneath, so PTYs keep running.
 */
export function HistoryView(props: HistoryViewProps) {
  const workspace = props.workspace;
  const mobile = isMobilePlatform();
  const query = signal("");
  const filter = signal<HistoryFilter>("all");
  const sessionFilter = signal("all");
  const selecting = signal(false);
  const selectedKeys = signal<readonly string[]>([]);
  const entryKey = (entry: HistoryEntry) => `${entry.panelId}:${entry.block.id}`;
  const enterSelection = (key: string) => {
    selecting.set(true);
    selectedKeys.set([key]);
  };
  const toggleSelection = (key: string) => {
    selectedKeys.update((keys) =>
      keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key],
    );
  };
  const exitSelection = () => {
    selecting.set(false);
    selectedKeys.set([]);
  };
  const copySelected = () => {
    const commands = selectedEntries().map((entry) =>
      sanitizeMultilineText(entry.block.command),
    );
    if (commands.length === 0) return;
    workspace.copyText(commands.join("\n"));
    exitSelection();
  };

  // Android back exits selection mode before leaving the history view.
  effect(() => {
    if (!mobile || !selecting()) return;
    return BackHandler.on("press", () => {
      exitSelection();
      return true;
    });
  });

  const entries = computed(() => workspace.historyEntries());
  const sessions = computed(() => {
    const unique: { panelId: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const entry of entries()) {
      if (seen.has(entry.panelId)) continue;
      seen.add(entry.panelId);
      const title = sanitizeInlineText(entry.sessionTitle);
      unique.push({
        panelId: entry.panelId,
        label: title.length > 0 ? title : t("terminal.label"),
      });
    }
    return unique;
  });
  const activeSession = computed(() =>
    sessions().some((session) => session.panelId === sessionFilter())
      ? sessionFilter()
      : "all",
  );
  const filtered = computed(() => {
    const needle = query().trim().toLowerCase();
    const status = filter();
    const session = activeSession();
    if (entries().length === 0) return [];
    return entries().filter((entry) => {
      const block = entry.block;
      if (session !== "all" && entry.panelId !== session) return false;
      if (status === "ok") {
        if (block.state !== "done" || block.exitCode !== 0) return false;
      } else if (status === "err") {
        if (
          block.state !== "done" ||
          block.exitCode === null ||
          block.exitCode === 0
        ) {
          return false;
        }
      } else if (status === "starred") {
        if (!block.starred) return false;
      }
      if (needle.length > 0) {
        const haystack =
          `${block.command}\n${block.output}\n${entry.sessionTitle}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  });
  const selectedEntries = computed(() =>
    filtered().filter((entry) => selectedKeys().includes(entryKey(entry))),
  );
  const summary = computed(() =>
    t("history.summary", {
      count: entries().length,
      sessions: sessions().length,
    }),
  );
  const sessionChipLabel = computed(() => {
    const active = activeSession();
    if (active === "all") return t("history.allSessions");
    const match = sessions().find((session) => session.panelId === active);
    return match === undefined ? t("history.allSessions") : match.label;
  });

  function clearFilters() {
    query.set("");
    filter.set("all");
    sessionFilter.set("all");
  }

  return (
    <View
      class="absolute inset-0 flex-col bg-base"
      style={{ zIndex: 1 }}
      testID="history-view"
    >
      <View class="shrink-0 flex-col gap-2 border-b border-sep px-4 pt-3.5 pb-3">
        <View class="flex-row items-center gap-2">
          <If when={!mobile}>
            <Text
              class="text-(length:--text-callout) font-bold text-ink-title"
              testID="history-title"
            >
              {t("history.title")}
            </Text>
          </If>
          <Text
            class="min-w-0 flex-1 truncate text-(length:--text-caption) text-ink-3 tabular-nums"
            style={{ minWidth: 0 }}
            testID="history-count"
          >
            {summary()}
          </Text>
        </View>
        <If when={workspace.historyStorageFailed()}>
          <Text
            class="text-(length:--text-micro) text-warning"
            testID="history-storage-warning"
          >
            {t("history.storageWarning")}
          </Text>
        </If>
        <View class="flex-row items-center gap-2">
          <TextField
            value={query()}
            placeholder={t("history.searchPlaceholder")}
            accessibilityLabel={t("history.searchLabel")}
            icon="search"
            maxLength={200}
            onChange={(value) => query.set(value)}
            testID="history-search"
            class="flex-1"
          />
          <Menu
            trigger={
              <View
                accessibilityLabel={t("history.sessionFilter")}
                testID="history-session-filter"
                class="h-(--control-md) flex-row items-center gap-1 rounded-(--r-seg) border border-sep bg-card px-2.5 hover:bg-tint focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-[120ms] motion-reduce:transition-none"
              >
                <Icon name="terminal" size={14} tone="ink-3" />
                <Text
                  class="max-w-[120px] truncate text-(length:--text-caption) text-ink-2"
                  style={{ minWidth: 0 }}
                  testID="history-session-label"
                >
                  {sessionChipLabel()}
                </Text>
                <Icon name="chevron-down" size={12} tone="ink-3" />
              </View>
            }
            placement="bottom"
            align="end"
          >
            <MenuItem
              label={t("history.allSessions")}
              testID="history-session-all"
              onSelect={() => sessionFilter.set("all")}
            >
              <If when={activeSession() === "all"}>
                <Icon name="check" size={14} tone="primary" />
              </If>
            </MenuItem>
            <Each of={sessions()} key={(session) => session.panelId}>
              {(session) => (
                <MenuItem
                  label={session().label}
                  testID={`history-session-option-${session().panelId}`}
                  onSelect={() => sessionFilter.set(session().panelId)}
                >
                  <If when={activeSession() === session().panelId}>
                    <Icon name="check" size={14} tone="primary" />
                  </If>
                </MenuItem>
              )}
            </Each>
          </Menu>
        </View>
        <View class="flex-row flex-wrap items-center gap-1.5">
          <Each of={FILTERS} key={(item) => item.id}>
            {(item) => (
              <FilterChip
                label={t(item().labelKey)}
                selected={filter() === item().id}
                testID={item().testID}
                onPress={() => filter.set(item().id)}
              />
            )}
          </Each>
        </View>
      </View>
      <If when={selecting()}>
        <View
          class="shrink-0 flex-row items-center gap-2 border-b border-sep bg-tint px-4 py-2"
          testID="history-selection-bar"
        >
          <Text
            class="min-w-0 flex-1 truncate text-(length:--text-caption) font-semibold text-ink-1"
            testID="history-selection-count"
          >
            {t("history.selectedCount", { count: selectedEntries().length })}
          </Text>
          <Button
            label={t("history.copySelected")}
            icon="copy"
            size="sm"
            variant="secondary"
            compactTouch
            disabled={selectedEntries().length === 0}
            testID="history-copy-selected"
            onPress={copySelected}
          />
          <Button
            label={t("history.cancelSelection")}
            size="sm"
            variant="ghost"
            compactTouch
            testID="history-cancel-selection"
            onPress={exitSelection}
          />
        </View>
      </If>
      <If
        when={entries().length > 0}
        else={
          <View
            class="flex-1 items-center justify-center gap-2 px-6"
            testID="history-empty"
          >
            <View class="size-10 items-center justify-center rounded-(--r-card) border border-sep bg-elevated">
              <Icon name="clock" size={20} tone="ink-3" />
            </View>
            <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
              {t("history.emptyTitle")}
            </Text>
            <Text
              class="max-w-[360px] text-center text-(length:--text-caption) text-ink-3"
            >
              {t("history.emptyBody")}
            </Text>
            <View class="pt-1">
              <Button
                label={t("history.openTerminal")}
                variant="primary"
                size="sm"
                compactTouch
                testID="history-open-terminal"
                onPress={() => workspace.setView("terminal")}
              />
            </View>
          </View>
        }
      >
        <If
          when={filtered().length > 0}
          else={
            <View
              class="flex-1 items-center justify-center gap-2 px-6"
              testID="history-no-results"
            >
              <View class="size-10 items-center justify-center rounded-(--r-card) border border-sep bg-elevated">
                <Icon name="search" size={20} tone="ink-3" />
              </View>
              <Text class="text-(length:--text-subhead) font-semibold text-ink-1">
                {t("history.noResultsTitle")}
              </Text>
              <Text
                class="max-w-[360px] text-center text-(length:--text-caption) text-ink-3"
              >
                {t("history.noResultsBody")}
              </Text>
              <View class="pt-1">
                <Button
                  label={t("history.clearFilters")}
                  variant="secondary"
                  size="sm"
                  compactTouch
                  testID="history-clear-filters"
                  onPress={clearFilters}
                />
              </View>
            </View>
          }
        >
          <Scroll
            class="flex-1 min-h-0"
            contentClass="flex-col gap-2.5 px-4 py-3"
            testID="history-list"
          >
            <Each
              of={filtered()}
              key={(entry) => `${entry.panelId}:${entry.block.id}`}
            >
              {(entry) => (
                <HistoryCard
                  entry={entry}
                  workspace={workspace}
                  selectionEnabled={mobile}
                  selecting={selecting}
                  selectedKeys={selectedKeys}
                  onEnterSelection={enterSelection}
                  onToggleSelection={toggleSelection}
                />
              )}
            </Each>
          </Scroll>
        </If>
      </If>
    </View>
  );
}

interface FilterChipProps {
  label: string;
  selected: boolean;
  testID: string;
  onPress: () => void;
}

function FilterChip(props: FilterChipProps) {
  const compact = computed(() => horizontalSizeClass() === "compact");
  return (
    <BaseButton
      accessibilityLabel={props.label}
      selected={props.selected}
      onPress={props.onPress}
      testID={props.testID}
      class={`${compact() ? "min-h-[44px] px-3" : "min-h-[28px] px-2.5"} flex-row items-center rounded-(--r-chip) transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary motion-reduce:transition-none ${props.selected ? "bg-tint" : "bg-card hover:bg-tint"}`}
    >
      <Text
        class={`text-(length:--text-micro) ${props.selected ? "text-primary" : "text-ink-2"}`}
      >
        {props.label}
      </Text>
    </BaseButton>
  );
}

interface HistoryCardProps {
  entry: Accessor<HistoryEntry>;
  workspace: TerminalWorkspace;
  selectionEnabled: boolean;
  selecting: Accessor<boolean>;
  selectedKeys: Accessor<readonly string[]>;
  onEnterSelection: (key: string) => void;
  onToggleSelection: (key: string) => void;
}

function HistoryCard(props: HistoryCardProps) {
  const entry = props.entry;
  const id = computed(() => `${entry().panelId}-${entry().block.id}`);
  const key = computed(() => `${entry().panelId}:${entry().block.id}`);
  const selected = computed(
    () => props.selecting() && props.selectedKeys().includes(key()),
  );
  const title = computed(() =>
    blockTitle(entry().block.command, t("blocks.untitled")),
  );
  const command = computed(() =>
    blockCommandDisplay(entry().block.command),
  );
  const preview = computed(() => blockOutputPreview(entry().block.output));
  const dotClass = computed(() => blockDotClass(blockDot(entry().block)));
  const sessionLabel = computed(() => {
    const label = sanitizeInlineText(entry().sessionTitle);
    return label.length > 0 ? label : t("terminal.label");
  });
  const meta = computed(() =>
    [relativeAge(entry().block.startedAt, Date.now(), t), sessionLabel()].join(
      " · ",
    ),
  );
  const stats = computed(() => {
    const block = entry().block;
    const parts: string[] = [];
    if (block.state === "running") {
      parts.push(t("blocks.running"));
    } else if (block.exitCode !== null) {
      parts.push(t("blocks.exitCode", { code: block.exitCode }));
    }
    const duration = blockDuration(block);
    if (duration.length > 0) parts.push(duration);
    if (block.starred) parts.push(t("blockDetail.starred"));
    return parts.join(" · ");
  });
  const open = () => {
    if (props.selecting()) {
      props.onToggleSelection(key());
      return;
    }
    props.workspace.openBlockDetail(entry().panelId, entry().block.id);
  };

  return (
    <View
      class={`flex-col overflow-hidden rounded-(--r-block) border bg-card ${selected() ? "border-primary" : "border-sep"}`}
      testID={`history-card-${id()}`}
    >
      <View class="flex-row items-center gap-2 border-b border-sep-row bg-elevated px-2.5 py-1.5">
        <If when={props.selectionEnabled && props.selecting()}>
          <View
            class={`size-4 shrink-0 items-center justify-center rounded-[4px] border ${selected() ? "border-primary bg-primary" : "border-sep-strong bg-card"}`}
            testID={`history-select-${id()}`}
          >
            <If when={selected()}>
              <Icon name="check" size={12} tone="on-accent" />
            </If>
          </View>
        </If>
        <View
          class={`size-2 shrink-0 rounded-full ${dotClass()}`}
          testID={`history-dot-${id()}`}
        />
        <Text
          class="min-w-0 flex-1 truncate font-mono text-(length:--text-caption) font-semibold text-ink-1"
          testID={`history-card-title-${id()}`}
        >
          {title()}
        </Text>
        <Text
          class="max-w-[55%] shrink-0 truncate font-mono text-(length:--text-micro) text-ink-3"
          style={{ minWidth: 0 }}
          testID={`history-meta-${id()}`}
        >
          {meta()}
        </Text>
      </View>
      <View
        role="button"
        accessibilityLabel={t("history.openDetails", { title: title() })}
        accessibilityState={{ selected: selected() }}
        class="flex-col gap-1 px-2.5 py-2 hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none"
        testID={`history-open-${id()}`}
        onPress={open}
        onLongPress={() => {
          if (props.selectionEnabled && !props.selecting()) {
            props.onEnterSelection(key());
          }
        }}
      >
        <Text
          class="font-mono text-(length:--text-caption) text-ink-1"
          testID={`history-cmd-${id()}`}
        >
          {command()}
        </Text>
        <If when={preview().length > 0}>
          <Text
            class="font-mono text-(length:--text-caption) text-ink-2"
            testID={`history-out-${id()}`}
          >
            {preview()}
          </Text>
        </If>
      </View>
      <View class="flex-row flex-wrap items-center gap-1.5 px-2.5 pb-2">
        <Text
          class="min-w-0 flex-1 text-(length:--text-micro) text-ink-3"
          style={{ minWidth: 0 }}
          testID={`history-stats-${id()}`}
        >
          {stats()}
        </Text>
        <Button
          label={t("blocks.copyCommand")}
          icon="copy"
          size="sm"
          variant="ghost"
          compactTouch
          testID={`history-copy-${id()}`}
          onPress={() =>
            props.workspace.copyText(
              sanitizeMultilineText(entry().block.command),
            )
          }
        />
        <Button
          label={t("history.details")}
          icon="doc"
          size="sm"
          variant="ghost"
          compactTouch
          testID={`history-detail-${id()}`}
          onPress={open}
        />
      </View>
    </View>
  );
}
