import {
  computed,
  effect,
  horizontalSizeClass,
  keymap,
  reduceMotion,
  Scroll,
  signal,
  Text,
  View,
  type Accessor,
  type ScrollRef,
} from "nsh";
import { Progress } from "nsh/base";
import { t } from "nsh/i18n";

import type { AppConfig } from "../settings/config";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Menu, MenuIconTrigger, MenuItem } from "../ui/Menu";
import {
  agentStatusKey,
  PROGRAM_STATUSES,
  programKindKey,
  type ProgramStatus,
} from "./agent";
import { BlockAiExplain } from "./BlockAiExplain";
import type { CommandBlock } from "./blocks";
import {
  blockCommandDisplay,
  blockDot,
  blockDotClass,
  blockDuration,
  blockOutputPreview,
  blockTitle,
  isBlockFailure,
} from "./blockView";
import { RECENT_BLOCKS_LIMIT } from "./session";
import { isRerunAllowed, sanitizeMultilineText } from "./safeText";
import type { TerminalWorkspace } from "./workspace";

export interface BlocksPanelProps {
  panelId: string;
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
}

/**
 * Per-pane command-block drawer (M2 feature 13). NSH Terminal is a single
 * grid and exposes no cell-level access, so the design spec §4 block stream
 * cannot replace the grid yet; this drawer shows the session's captured
 * OSC 133 blocks as cards (same `.block` / `.blk-*` anatomy and tokens)
 * over the terminal, newest at the bottom.
 */
export function BlocksPanel(props: BlocksPanelProps) {
  const workspace = props.workspace;
  const session = workspace.sessionFor(props.panelId);
  const compact = computed(() => horizontalSizeClass() === "compact");
  let scroll: ScrollRef | null = null;
  let lastVisible = -1;
  const statusFilter = signal<ProgramStatus | "all">("all");
  const filterLabel = computed(() => {
    const filter = statusFilter();
    return filter === "all" ? t("blocks.filterAll") : t(agentStatusKey(filter));
  });

  const blocks = computed<CommandBlock[]>(() => {
    // Reading the throttled revision re-runs the snapshot on captured changes.
    session?.blocksRevision();
    if (session === undefined) return [];
    const filter = statusFilter();
    const visible = session
      .recentBlocks(RECENT_BLOCKS_LIMIT + 2)
      .filter(
        (block) =>
          (block.state === "running" || block.state === "done") &&
          (filter === "all" || block.programStatus === filter),
      );
    return visible.length > RECENT_BLOCKS_LIMIT
      ? visible.slice(visible.length - RECENT_BLOCKS_LIMIT)
      : visible;
  });
  const totalVisible = computed(() => {
    session?.blocksRevision();
    return session?.visibleBlockCount() ?? 0;
  });
  const countLabel = computed(() => {
    const total = totalVisible();
    return total > RECENT_BLOCKS_LIMIT
      ? `${RECENT_BLOCKS_LIMIT}+`
      : String(total);
  });
  const canRerun = computed(() => {
    session?.status();
    session?.blocksRevision();
    session?.promptRevision();
    props.workspace.inputRevision();
    return props.workspace.commandGate(props.panelId, false) === "ok";
  });

  // Follow the newest block while the list grows (the user can still scroll
  // up by hand; only a new block pulls the view back to the end).
  effect(() => {
    const visible = blocks().length;
    if (visible === lastVisible) return;
    lastVisible = visible;
    const timer = setTimeout(() => {
      if (workspace.blocksPanel() !== props.panelId) return;
      try {
        scroll?.scrollToEnd({ animated: false });
      } catch {
        // A virtualized view without a laid-out frame ignores scroll calls.
      }
    }, 0);
    return () => clearTimeout(timer);
  });

  keymap.bind(
    "escape",
    () => {
      // The block detail push view sits above the drawer; Esc closes only
      // the topmost layer whichever binding runs first.
      if (workspace.blockDetail() !== null) {
        workspace.closeBlockDetail();
        return;
      }
      workspace.closeBlocksPanel();
    },
    {
      when: "always",
      overFocused: true,
    },
  );

  return (
    <View
      class={`absolute top-2 right-3 bottom-2 ${compact() ? "left-3" : "w-[380px]"}`}
      testID={`blocks-panel-${props.panelId}`}
    >
      <View class="flex-1 flex-col min-h-0 rounded-(--r-input) border border-sep-strong bg-elevated p-2">
        <View class="flex-row items-center gap-2 px-0.5 pb-1.5">
          <Text
            class="text-(length:--text-caption) font-semibold text-ink-1"
            testID={`blocks-title-${props.panelId}`}
          >
            {t("blocks.title")}
          </Text>
          <If when={totalVisible() > 0}>
            <Text
              class="text-(length:--text-micro) text-ink-3 tabular-nums"
              testID={`blocks-count-${props.panelId}`}
            >
              {countLabel()}
            </Text>
          </If>
          <View class="flex-1" />
          <Menu
            trigger={
              <MenuIconTrigger
                icon="chevron-down"
                label={t("blocks.filterStatus")}
                controlSize="sm"
                testID={`blocks-filter-${props.panelId}`}
              />
            }
            placement="bottom"
            align="end"
          >
            <MenuItem
              label={t("blocks.filterAll")}
              testID="blocks-filter-option-all"
              onSelect={() => statusFilter.set("all")}
            >
              <If when={statusFilter() === "all"}>
                <Icon name="check" size={14} tone="primary" />
              </If>
            </MenuItem>
            <Each of={PROGRAM_STATUSES} key={(status) => status}>
              {(status) => (
                <MenuItem
                  label={t(agentStatusKey(status()))}
                  testID={`blocks-filter-option-${status()}`}
                  onSelect={() => statusFilter.set(status())}
                >
                  <If when={statusFilter() === status()}>
                    <Icon name="check" size={14} tone="primary" />
                  </If>
                </MenuItem>
              )}
            </Each>
          </Menu>
          <Text
            class="text-(length:--text-micro) text-ink-3"
            testID={`blocks-filter-label-${props.panelId}`}
          >
            {filterLabel()}
          </Text>
          <IconButton
            icon="close"
            size="sm"
            label={t("blocks.close")}
            testID={`blocks-close-${props.panelId}`}
            onPress={() => workspace.closeBlocksPanel()}
          />
        </View>
        <If
          when={blocks().length > 0}
          else={
            <View
              class="flex-1 items-center justify-center px-4"
              testID={`blocks-empty-${props.panelId}`}
            >
              <Text class="text-center text-(length:--text-caption) text-ink-3">
                {statusFilter() === "all"
                  ? t("blocks.empty")
                  : t("blocks.emptyFilter")}
              </Text>
            </View>
          }
        >
          <Scroll
            class="flex-1 min-h-0"
            contentClass="flex-col gap-1.5 p-0.5"
            ref={(ref) => {
              scroll = ref;
            }}
            testID={`blocks-list-${props.panelId}`}
          >
            <Each of={blocks()} key={(block) => block.id}>
              {(block, index) => (
                <BlockCard
                  panelId={props.panelId}
                  workspace={workspace}
                  config={props.config}
                  block={block}
                  canRerun={canRerun}
                  onRevealEnd={
                    index() === blocks().length - 1
                      ? () => {
                          try {
                            scroll?.scrollToEnd({ animated: false });
                          } catch {
                            // A virtualized view without a laid-out frame ignores scroll calls.
                          }
                        }
                      : undefined
                  }
                />
              )}
            </Each>
          </Scroll>
        </If>
      </View>
    </View>
  );
}

interface BlockCardProps {
  panelId: string;
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
  block: Accessor<CommandBlock>;
  canRerun: Accessor<boolean>;
  /** Keeps an expanded explanation visible when the lowest card grows. */
  onRevealEnd?: () => void;
}

/** One command block card: header dot/title/meta, command, output preview, actions. */
function BlockCard(props: BlockCardProps) {
  const showExplain = signal(false);
  const block = props.block;
  const id = computed(() => block().id);
  const title = computed(() => blockTitle(block().command, t("blocks.untitled")));
  const dotClass = computed(() => blockDotClass(blockDot(block())));
  // Display uses bounded sanitized views; copy/rerun sanitize the raw field
  // only on press so large running output is not sanitized every tick.
  const command = computed(() => blockCommandDisplay(block().command));
  const preview = computed(() => blockOutputPreview(block().output));
  const hasOutput = computed(() => preview().length > 0);
  const rerunnable = computed(
    () => props.canRerun() && isRerunAllowed(block().command),
  );
  const meta = computed(() => {
    const current = block();
    if (current.state === "running") return t("blocks.running");
    const parts: string[] = [];
    if (current.exitCode !== null) {
      parts.push(t("blocks.exitCode", { code: current.exitCode }));
    }
    const duration = blockDuration(current);
    if (duration.length > 0) parts.push(duration);
    return parts.join(" · ");
  });
  const failure = computed(() => isBlockFailure(block()));
  const explainEnabled = computed(() => props.config().ai.explain);
  const programLine = computed(() => {
    const current = block();
    if (
      current.programStatus === null &&
      current.programApp === null &&
      current.programTitle === null &&
      current.programMessage === null
    ) {
      return "";
    }
    const parts: string[] = [];
    if (current.programApp !== null) parts.push(current.programApp);
    if (current.programTitle !== null) parts.push(current.programTitle);
    if (current.programKind !== null) {
      parts.push(t(programKindKey(current.programKind)));
    }
    let line = parts.join(" · ");
    if (current.programMessage !== null) {
      line = line.length > 0
        ? `${line} — ${current.programMessage}`
        : current.programMessage;
    }
    if (line.length === 0 && current.programStatus !== null) {
      line = t(agentStatusKey(current.programStatus));
    }
    return line;
  });
  const progress = computed(() => {
    const current = block();
    if (current.state !== "running") return null;
    if (current.progress !== null) return current.progress;
    if (current.programStatus === "working") {
      return { state: "indeterminate" as const, value: null };
    }
    return null;
  });
  const progressColor = computed(() => {
    const current = progress();
    if (current === null) return "";
    if (current.state === "error") return "bg-danger";
    if (current.state === "warning") return "bg-warning";
    return "bg-primary";
  });

  return (
    <View
      class="flex-col overflow-hidden rounded-(--r-block) border border-term-sep bg-term-card"
      testID={`block-card-${id()}`}
    >
      <View class="flex-row items-center gap-2 border-b border-term-sep-row bg-term-elev px-2.5 py-1.5">
        <View
          class={`size-2 shrink-0 rounded-full ${dotClass()}`}
          testID={`block-dot-${id()}`}
        />
        <Text
          class="min-w-0 flex-1 truncate font-mono text-(length:--text-caption) font-semibold text-term-ink"
          testID={`block-title-${id()}`}
        >
          {title()}
        </Text>
        <Text
          class="shrink-0 font-mono text-(length:--text-caption) text-term-ink-2"
          testID={`block-meta-${id()}`}
        >
          {meta()}
        </Text>
      </View>
      <If when={programLine().length > 0}>
        <Text
          class="px-2.5 pt-1.5 font-mono text-(length:--text-micro) text-term-ink-2"
          testID={`block-program-${id()}`}
        >
          {programLine()}
        </Text>
      </If>
      <If when={progress()}>
        {(current) => (
          <View class="px-2.5 pt-1.5" testID={`block-progress-${id()}`}>
            <Progress
              value={current().value ?? undefined}
              indeterminate={current().value === null}
              accessibilityLabel={t("blocks.progress")}
              trackClass="h-1 overflow-hidden rounded-(--r-capsule) bg-term-sep"
              indicatorClass={`h-full rounded-(--r-capsule) ${progressColor()} ${current().value === null ? "w-1/2" : ""}`}
              indicatorStyle={
                current().value === null
                  ? {
                      animationName: reduceMotion() ? "none" : "pulse",
                      animationDuration: "1.2s",
                      animationIterationCount: "infinite",
                    }
                  : undefined
              }
            />
          </View>
        )}
      </If>
      <Text
        class="px-2.5 py-1.5 font-mono text-(length:--text-caption) text-term-ink"
        testID={`block-cmd-${id()}`}
      >
        {command()}
      </Text>
      <If when={preview().length > 0}>
        <Text
          class="px-2.5 pt-0.5 pb-1.5 font-mono text-(length:--text-caption) text-term-ink-2"
          testID={`block-out-${id()}`}
        >
          {preview()}
        </Text>
      </If>
      <View class="flex-row flex-wrap items-center gap-1.5 px-2.5 pb-2">
        <Button
          label={t("blocks.copyCommand")}
          icon="copy"
          size="sm"
          variant="term-ghost"
          accessibilityLabel={t("blocks.copyCommand")}
          testID={`block-copy-${id()}`}
          onPress={() => props.workspace.copyText(sanitizeMultilineText(block().command))}
        />
        <If when={hasOutput()}>
          <Button
            label={t("blocks.copyOutput")}
            icon="copy"
            size="sm"
            variant="term-ghost"
            testID={`block-copy-out-${id()}`}
            onPress={() => props.workspace.copyText(sanitizeMultilineText(block().output))}
          />
        </If>
        <Button
          label={t("blocks.rerun")}
          icon="rerun"
          size="sm"
          variant="term-ghost"
          disabled={!rerunnable()}
          testID={`block-rerun-${id()}`}
          onPress={() => props.workspace.rerunBlock(props.panelId, block().command)}
        />
        <If when={failure() && explainEnabled()}>
          <Button
            label={t("blocks.explainFailure")}
            icon="sparkles"
            size="sm"
            variant="term-brand"
            testID={`block-explain-${id()}`}
            onPress={() => showExplain.update((open) => !open)}
          />
        </If>
        <Button
          label={t("blocks.details")}
          icon="doc"
          size="sm"
          variant="term-ghost"
          testID={`block-detail-open-${id()}`}
          onPress={() => props.workspace.openBlockDetail(props.panelId, block().id)}
        />
      </View>
      <If when={showExplain() && explainEnabled()}>
        <BlockAiExplain
          block={block}
          panelId={props.panelId}
          workspace={props.workspace}
          config={props.config}
          onClose={() => showExplain.set(false)}
          onLayout={props.onRevealEnd}
          onExplained={(result) => {
            props.workspace.recordAiExplain(
              props.panelId,
              block().id,
              result.provider,
              result.model,
              result.text,
              result.local,
            );
          }}
        />
      </If>
    </View>
  );
}
