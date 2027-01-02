import {
  cleanup,
  colorScheme,
  computed,
  effect,
  horizontalSizeClass,
  keymap,
  locale,
  Scroll,
  signal,
  Text,
  token,
  View,
  type Accessor,
  type InputRef,
} from "nsh";
import { t } from "nsh/i18n";

import { aiProviderName, chatComplete } from "../ai/client";
import {
  buildNlCommandMessages,
  extractCommandCandidate,
  MAX_AI_QUERY_CHARS,
} from "../ai/prompts";
import {
  parseSnippetParams,
  renderSnippet,
  type AppConfig,
  type SnippetConfig,
} from "../settings/config";
import { resolveShortcut } from "../settings/shortcuts";
import { Button } from "../ui/Button";
import { Icon, type IconName, type IconTone } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { isMobilePlatform } from "../ui/platform";
import { TextField } from "../ui/TextField";
import { aiErrorDetails, aiErrorMessage } from "./aiErrorText";
import {
  blockCommandDisplay,
  blockOutputPreview,
  blockTitle,
} from "./blockView";
import type { CommandBlock } from "./blocks";
import { BUILTIN_COMMANDS, type BuiltinCommand } from "./commands";
import { fuzzyFilter, highlightSegments } from "./fuzzy";
import { RECENT_BLOCKS_LIMIT } from "./session";
import {
  SESSION_ICON,
  sessionEntryLabel,
  sessionTypeLabel,
} from "./sessionEntry";
import { clipTextEnd, isRerunAllowed, sanitizeInlineText } from "./safeText";
import type { TerminalWorkspace } from "./workspace";

const BUILTIN_BY_ID = new Map<string, BuiltinCommand>(
  BUILTIN_COMMANDS.map((def) => [def.id, def]),
);

const MAX_PALETTE_COMMAND_CHARS = 1024;
const MAX_PALETTE_SNIPPETS = 12;
const MAX_PALETTE_BLOCKS = 8;
const MAX_SNIPPET_PARAM_INPUT_CHARS = 200;
/** Preview cap equals the accepted command cap, so approval sees everything. */
const MAX_PALETTE_DISPLAY_CHARS = MAX_PALETTE_COMMAND_CHARS;

type PaletteItem =
  | {
      kind: "command";
      id: string;
      title: string;
      subtitle: string;
      shortcut: string;
      icon: IconName;
      commandId: string;
      revealFocus: boolean;
    }
  | {
      kind: "plugin";
      id: string;
      title: string;
      subtitle: string;
      commandId: string;
    }
  | {
      kind: "snippet";
      id: string;
      title: string;
      subtitle: string;
      snippet: SnippetConfig;
    }
  | {
      kind: "block";
      id: string;
      title: string;
      subtitle: string;
    }
  | {
      kind: "tab";
      id: string;
      title: string;
      subtitle: string;
      panelId: string;
      icon: IconName;
      active: boolean;
    }
  | {
      kind: "ai";
      id: string;
      title: string;
      subtitle: string;
      guidance: boolean;
    };

type PaletteRow =
  | { kind: "header"; id: string; title: string }
  | {
      kind: "item";
      id: string;
      index: number;
      item: PaletteItem;
      /** Character indices in the item title matched by the fuzzy query. */
      matches: number[];
    };

interface PaletteCandidate {
  item: PaletteItem;
  /** Primary label first (highlighted), then secondary search fields. */
  fields: string[];
}

interface PaletteSectionEntry {
  item: PaletteItem;
  matches: number[];
}

interface BlockDisplay {
  source: CommandBlock;
  fallback: string;
  command: string;
  preview: string;
  title: string;
}

function ownSnippetValue(
  record: Readonly<Record<string, string>>,
  key: string,
): string | undefined {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}

interface PaletteSections {
  flat: PaletteItem[];
  rows: PaletteRow[];
}

export interface PaletteProps {
  workspace: TerminalWorkspace;
  config: Accessor<AppConfig>;
  /** Reveals the newly focused pane in the compact presentation. */
  onFocusChanged: () => void;
}

/**
 * Ctrl+K command palette: one search field over first-party commands,
 * parameterized snippets, recent command blocks and a natural-language
 * command entry. A generated command is always previewed and either inserted
 * into the prompt or sent through the confirmation overlay; it never runs
 * straight from the model.
 */
export function Palette(props: PaletteProps) {
  const workspace = props.workspace;
  const compact = computed(() => horizontalSizeClass() === "compact");
  const mobile = isMobilePlatform();
  const query = signal("");
  const selected = signal(0);
  const snippetId = signal("");
  const snippetValues = signal<Record<string, string>>({});
  const actionError = signal("");
  const nlLoading = signal(false);
  const nlErrorCode = signal("");
  const nlErrorStatus = signal(0);
  const nlCommand = signal("");
  let queryInput: InputRef | null = null;
  let nlAbort: AbortController | null = null;
  let nlSeq = 0;
  let disposed = false;
  const blockDisplayCache = new Map<number, BlockDisplay>();

  cleanup(() => {
    disposed = true;
    nlAbort?.abort();
  });

  const focusQuery = (select = false) => {
    setTimeout(() => {
      if (!workspace.paletteOpen()) return;
      if (queryInput === null) return;
      queryInput.focus();
      if (!select) return;
      const text = query();
      if (text.length === 0) return;
      try {
        queryInput.setSelection(0, text.length);
      } catch {
        // Selection needs a laid-out input; focus alone is enough.
      }
    }, 0);
  };

  // Focus the search field on mount and whenever Ctrl+K re-triggers the
  // palette while it is already open (selecting the query so typing replaces).
  effect(() => {
    workspace.paletteFocusTick();
    if (!workspace.paletteOpen()) return;
    const timer = setTimeout(() => {
      if (!workspace.paletteOpen()) return;
      if (queryInput === null) return;
      queryInput.focus();
      if (snippetId() === "" && nlCommand().length === 0) {
        const text = query();
        if (text.length > 0) {
          try {
            queryInput.setSelection(0, text.length);
          } catch {
            // Selection needs a laid-out input.
          }
        }
      }
    }, 0);
    return () => clearTimeout(timer);
  });

  const blocks = computed<CommandBlock[]>(() => {
    const session = workspace.activeSession();
    if (session === null) return [];
    // Reading the throttled revision re-runs the snapshot on captured changes.
    session.blocksRevision();
    return session
      .recentBlocks(RECENT_BLOCKS_LIMIT + 4)
      .filter((block) => block.state === "running" || block.state === "done")
      .slice(-RECENT_BLOCKS_LIMIT);
  });

  const built = computed<PaletteSections>(() => {
    // Rebuild while open when plugins register/unregister commands.
    workspace.pluginRevision();
    const rawQuery = query().trim();
    const queryTokens = rawQuery
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token.length > 0);
    const rank = (
      candidates: PaletteCandidate[],
      prefilter = false,
    ): PaletteSectionEntry[] => {
      // Optional cheap necessary-condition prefilter before the fuzzy scorer:
      // each query token must be a subsequence of a single field, so the
      // token's first character must appear in some field. This avoids
      // scoring every long block preview on each keystroke.
      const pool =
        prefilter && queryTokens.length > 0
          ? candidates.filter((candidate) => {
              const fields = candidate.fields.map((field) => field.toLowerCase());
              return queryTokens.every((token) =>
                fields.some((field) => field.includes(token[0]!)),
              );
            })
          : candidates;
      const filtered = fuzzyFilter(rawQuery, pool, (candidate) => candidate.fields);
      return filtered.map(({ item, indices }) => ({
        item: item.item,
        matches: indices,
      }));
    };
    const config = props.config();
    // First-party commands are contributed by the `core` owner through the
    // public commands API; the catalog adds localized captions, icons and
    // shortcut hints on top of the kernel's command list.
    const kernelCommands = workspace.plugins.kernel.listCommands();
    const coreCommands = kernelCommands.filter((def) => def.owner === "core");
    const coreIds = new Set(coreCommands.map((def) => def.id));
    const commandCandidates: PaletteCandidate[] = [];
    const ordered: Array<{ id: string; title: string; meta?: BuiltinCommand }> = [];
    for (const def of BUILTIN_COMMANDS) {
      if (!coreIds.has(def.id)) continue;
      ordered.push({ id: def.id, title: t(def.titleKey), meta: def });
    }
    for (const def of coreCommands) {
      if (BUILTIN_BY_ID.has(def.id)) continue;
      const title = sanitizeInlineText(clipTextEnd(def.title, 120)).trim();
      ordered.push({ id: def.id, title: title.length > 0 ? title : def.id });
    }
    for (const entry of ordered) {
      const meta = entry.meta;
      commandCandidates.push({
        item: {
          kind: "command",
          id: `cmd-${entry.id}`,
          title: entry.title,
          subtitle: "",
          shortcut: meta?.actionId
            ? resolveShortcut(config.shortcuts, meta.actionId)
            : meta?.shortcutKey ?? "",
          icon: meta?.icon ?? "terminal",
          commandId: entry.id,
          revealFocus: meta?.revealFocus === true,
        },
        fields: [entry.title, entry.id, meta?.keywords ?? ""],
      });
    }
    const commandEntries = rank(commandCandidates);
    const pluginCandidates: PaletteCandidate[] = [];
    for (const def of kernelCommands) {
      if (def.owner === "core") continue;
      const title = sanitizeInlineText(clipTextEnd(def.title, 120)).trim();
      const displayTitle = title.length > 0 ? title : def.id;
      pluginCandidates.push({
        item: {
          kind: "plugin",
          id: `plugin-${def.id}`,
          title: displayTitle,
          subtitle: t("palette.pluginCommand", { owner: def.owner }),
          commandId: def.id,
        },
        fields: [displayTitle, def.id, def.owner],
      });
    }
    const pluginEntries = rank(pluginCandidates);
    const snippetCandidates: PaletteCandidate[] = [];
    for (const snippet of config.snippets) {
      const title = sanitizeInlineText(clipTextEnd(snippet.name, 128));
      snippetCandidates.push({
        item: {
          kind: "snippet",
          id: `snippet-${snippet.id}`,
          title,
          subtitle: sanitizeInlineText(clipTextEnd(snippet.command, 160)),
          snippet,
        },
        fields: [title, snippet.id, snippet.command],
      });
    }
    const snippetEntries = rank(snippetCandidates).slice(0, MAX_PALETTE_SNIPPETS);
    const blockEntries: PaletteSectionEntry[] = [];
    if (rawQuery.length > 0) {
      const recent = blocks();
      const fallback = t("blocks.untitled");
      const blockCandidates: PaletteCandidate[] = [];
      for (let i = recent.length - 1; i >= 0; i -= 1) {
        const block = recent[i]!;
        let display = blockDisplayCache.get(block.id);
        if (
          display === undefined ||
          display.source !== block ||
          display.fallback !== fallback
        ) {
          const command = blockCommandDisplay(block.command, 160);
          const preview = blockOutputPreview(block.output, 1, 160);
          display = {
            source: block,
            fallback,
            command,
            preview,
            title: sanitizeInlineText(
              clipTextEnd(blockTitle(block.command, fallback), 48),
            ),
          };
          if (blockDisplayCache.size >= 256) blockDisplayCache.clear();
          blockDisplayCache.set(block.id, display);
        }
        const subtitle =
          display.preview.length > 0
            ? display.preview
            : block.exitCode !== null
              ? t("blocks.exitCode", { code: block.exitCode })
              : t("blocks.running");
        blockCandidates.push({
          item: {
            kind: "block",
            id: `block-${block.id}`,
            title: display.title,
            subtitle: sanitizeInlineText(clipTextEnd(subtitle, 120)),
          },
          fields: [display.title, display.command, display.preview],
        });
      }
      for (const entry of rank(blockCandidates, true).slice(0, MAX_PALETTE_BLOCKS)) {
        blockEntries.push(entry);
      }
    }
    const tabEntries: PaletteSectionEntry[] = [];
    if (rawQuery.length > 0) {
      const entries = workspace.sessionEntries();
      if (entries.length > 1) {
        const tabCandidates: PaletteCandidate[] = entries.map((entry) => {
          const title = sessionEntryLabel(entry);
          const typeLabel = sessionTypeLabel(entry.type);
          return {
            item: {
              kind: "tab",
              id: `tab-${entry.panelId}`,
              title,
              subtitle: title === typeLabel ? "" : typeLabel,
              panelId: entry.panelId,
              icon: SESSION_ICON[entry.type],
              active: entry.active,
            },
            fields: [title, entry.title, entry.type],
          };
        });
        for (const entry of rank(tabCandidates)) tabEntries.push(entry);
      }
    }
    let aiItem: PaletteItem;
    if (config.ai.provider !== null) {
      const model = config.ai.model?.trim() ?? "";
      aiItem = {
        kind: "ai",
        id: "ai",
        title: t("palette.aiGenerate"),
        subtitle: `${aiProviderName(config.ai.provider)}${model.length > 0 ? ` · ${model}` : ""}`,
        guidance: false,
      };
    } else {
      aiItem = {
        kind: "ai",
        id: "ai",
        title: t("palette.aiGenerate"),
        subtitle: t("palette.aiUnconfigured"),
        guidance: true,
      };
    }
    const sections: Array<{ key: string; title: string; entries: PaletteSectionEntry[] }> = [
      {
        key: "ai",
        title: t("palette.sectionAi"),
        entries: [{ item: aiItem, matches: [] }],
      },
      { key: "commands", title: t("palette.sectionCommands"), entries: commandEntries },
      { key: "plugins", title: t("palette.sectionPlugins"), entries: pluginEntries },
      { key: "snippets", title: t("palette.sectionSnippets"), entries: snippetEntries },
      { key: "tabs", title: t("palette.sectionTabs"), entries: tabEntries },
      { key: "blocks", title: t("palette.sectionBlocks"), entries: blockEntries },
    ];
    const flat: PaletteItem[] = [];
    const rows: PaletteRow[] = [];
    for (const section of sections) {
      if (section.entries.length === 0) continue;
      rows.push({ kind: "header", id: `header-${section.key}`, title: section.title });
      for (const entry of section.entries) {
        flat.push(entry.item);
        rows.push({
          kind: "item",
          id: `row-${entry.item.id}`,
          index: flat.length - 1,
          item: entry.item,
          matches: entry.matches,
        });
      }
    }
    return { flat, rows };
  });

  const selectedSafe = computed(() => {
    const total = built().flat.length;
    if (total === 0) return -1;
    return Math.min(Math.max(selected(), 0), total - 1);
  });

  const activeSnippet = computed<SnippetConfig | null>(() => {
    const id = snippetId();
    if (id === "") return null;
    return props.config().snippets.find((snippet) => snippet.id === id) ?? null;
  });
  const snippetParams = computed<string[]>(() => {
    const snippet = activeSnippet();
    if (snippet === null) return [];
    const parsed = parseSnippetParams(snippet.command);
    return parsed.ok ? parsed.value : [];
  });
  const snippetTitle = computed(() => {
    const snippet = activeSnippet();
    return snippet === null
      ? ""
      : sanitizeInlineText(clipTextEnd(snippet.name, 128));
  });
  const snippetPreview = computed(() => {
    const snippet = activeSnippet();
    if (snippet === null) return "";
    return clipTextEnd(
      sanitizeInlineText(renderSnippet(snippet, snippetValues())),
      MAX_PALETTE_DISPLAY_CHARS,
    );
  });
  const snippetOverLimit = computed(() => {
    const snippet = activeSnippet();
    if (snippet === null) return false;
    return renderSnippet(snippet, snippetValues()).length > MAX_PALETTE_COMMAND_CHARS;
  });
  const snippetComplete = computed(() => {
    const snippet = activeSnippet();
    if (snippet === null) return false;
    const params = snippetParams();
    const values = snippetValues();
    for (const name of params) {
      const value =
        ownSnippetValue(values, name) ??
        ownSnippetValue(snippet.defaults, name) ??
        "";
      if (value.trim().length === 0) return false;
    }
    return true;
  });
  const snippetReady = computed(() => snippetComplete() && !snippetOverLimit());
  const nlDisplay = computed(() =>
    clipTextEnd(sanitizeInlineText(nlCommand()), MAX_PALETTE_DISPLAY_CHARS),
  );
  const providerLabel = computed(() => {
    const provider = props.config().ai.provider;
    return provider === null
      ? t("palette.aiUnconfigured")
      : aiProviderName(provider);
  });

  function cancelNl(clear: boolean) {
    nlAbort?.abort();
    nlAbort = null;
    nlSeq += 1;
    if (clear) {
      nlLoading.set(false);
      nlErrorCode.set("");
      nlErrorStatus.set(0);
      nlCommand.set("");
    }
  }

  function firstActionIndex(q: string): number {
    if (q.trim().length === 0) return 0;
    const index = built().flat.findIndex((item) => item.kind !== "ai");
    return index >= 0 ? index : 0;
  }

  function onQueryChange(value: string) {
    const clamped = clipTextEnd(value, MAX_AI_QUERY_CHARS);
    if (clamped === query()) return;
    query.set(clamped);
    // Keep the AI/NL row pinned first, but when the query matches concrete
    // commands/snippets/blocks select the first match so Enter runs it.
    selected.set(firstActionIndex(clamped));
    snippetId.set("");
    snippetValues.set({});
    actionError.set("");
    cancelNl(true);
  }

  function move(delta: 1 | -1) {
    if (snippetId() !== "") return;
    const total = built().flat.length;
    if (total === 0) return;
    const current = selectedSafe();
    const next = ((current < 0 ? 0 : current) + delta + total) % total;
    selected.set(next);
  }

  function handleEscape() {
    if (snippetId() !== "") {
      closeSnippetForm();
      return;
    }
    if (nlLoading() || nlErrorCode().length > 0 || nlCommand().length > 0) {
      clearAiPreview();
      return;
    }
    workspace.closePalette();
  }

  function insertCommand(command: string): string {
    const trimmed = command.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > MAX_PALETTE_COMMAND_CHARS ||
      !isRerunAllowed(trimmed)
    ) {
      return "insert-invalid";
    }
    if (!workspace.injectCommand(workspace.focusedPanel(), trimmed)) {
      return "insert-failed";
    }
    workspace.closePalette();
    return "";
  }

  function openSnippetForm(snippet: SnippetConfig) {
    const parsed = parseSnippetParams(snippet.command);
    if (!parsed.ok) {
      actionError.set("insert-invalid");
      return;
    }
    const params = parsed.value;
    if (params.length === 0) {
      actionError.set("");
      const error = insertCommand(renderSnippet(snippet, {}));
      if (error.length > 0) actionError.set(error);
      return;
    }
    const initial: Record<string, string> = {};
    for (const name of params) {
      initial[name] = ownSnippetValue(snippet.defaults, name) ?? "";
    }
    snippetValues.set(initial);
    actionError.set("");
    snippetId.set(snippet.id);
  }

  function closeSnippetForm() {
    snippetId.set("");
    snippetValues.set({});
    actionError.set("");
    focusQuery();
  }

  function setSnippetValue(name: string, value: string) {
    actionError.set("");
    snippetValues.update((current) => ({ ...current, [name]: value }));
  }

  function submitSnippetForm() {
    const snippet = activeSnippet();
    if (snippet === null) return;
    if (!snippetComplete()) return;
    actionError.set("");
    const error = insertCommand(renderSnippet(snippet, snippetValues()));
    if (error.length > 0) actionError.set(error);
  }

  function clearAiPreview() {
    cancelNl(true);
    focusQuery();
  }

  function runAi() {
    const q = query().trim();
    const ai = props.config().ai;
    if (q.length === 0 || ai.provider === null) return;
    cancelNl(false);
    const controller = new AbortController();
    nlAbort = controller;
    const seq = nlSeq;
    nlLoading.set(true);
    nlErrorCode.set("");
    nlErrorStatus.set(0);
    nlCommand.set("");
    void chatComplete(ai, buildNlCommandMessages(q, locale()), {
      signal: controller.signal,
    })
      .then((result) => {
        if (nlAbort === controller) nlAbort = null;
        if (disposed || nlSeq !== seq) return;
        const candidate = extractCommandCandidate(result.text);
        if (
          candidate.length === 0 ||
          candidate.length > MAX_PALETTE_COMMAND_CHARS ||
          !isRerunAllowed(candidate)
        ) {
          nlErrorCode.set("ai-invalid");
          nlErrorStatus.set(0);
          return;
        }
        nlCommand.set(candidate);
      })
      .catch((cause) => {
        if (nlAbort === controller) nlAbort = null;
        if (disposed || nlSeq !== seq) return;
        const details = aiErrorDetails(cause);
        if (details.code === "aborted") return;
        nlErrorCode.set(details.code);
        nlErrorStatus.set(details.status);
      })
      .finally(() => {
        if (!disposed && nlSeq === seq) nlLoading.set(false);
      });
  }

  function insertAiPreview() {
    if (nlCommand().length === 0) return;
    const error = insertCommand(nlCommand());
    if (error.length > 0) {
      nlErrorCode.set(error);
      nlErrorStatus.set(0);
    }
  }

  function runAiPreview() {
    const command = nlCommand();
    if (command.length === 0) return;
    if (
      command.length > MAX_PALETTE_COMMAND_CHARS ||
      !isRerunAllowed(command)
    ) {
      nlErrorCode.set("ai-invalid");
      nlErrorStatus.set(0);
      return;
    }
    if (!workspace.requestAiCommand(workspace.focusedPanel(), command)) {
      nlErrorCode.set(
        workspace.commandGate(workspace.focusedPanel()) === "prompt"
          ? "insert-failed"
          : "fix-unavailable",
      );
      nlErrorStatus.set(0);
    }
  }

  function activate(item: PaletteItem) {
    switch (item.kind) {
      case "command":
        workspace.closePalette(false);
        // Command failures are isolated and reported to kernel diagnostics.
        void workspace.plugins.kernel.runCommand(item.commandId);
        if (item.revealFocus) props.onFocusChanged();
        break;
      case "plugin":
        workspace.closePalette(false);
        // Command failures are isolated and reported to kernel diagnostics.
        void workspace.plugins.kernel.runCommand(item.commandId);
        break;
      case "snippet":
        openSnippetForm(item.snippet);
        break;
      case "block":
        workspace.closePalette(true);
        workspace.toggleBlocksPanel();
        break;
      case "tab":
        // Switch views first so a refused switch (disposed workspace) leaves
        // the palette open instead of vanishing with nothing selected.
        if (workspace.view() !== "terminal" && !workspace.setView("terminal")) {
          break;
        }
        workspace.closePalette(false);
        workspace.selectPanel(item.panelId);
        props.onFocusChanged();
        break;
      case "ai":
        if (!item.guidance) runAi();
        break;
    }
  }

  function activateSelected() {
    const index = selectedSafe();
    const item = index >= 0 ? built().flat[index] : undefined;
    if (item !== undefined) activate(item);
  }

  keymap.bind("escape", () => handleEscape(), {
    when: "always",
    overFocused: true,
  });
  keymap.bind("up", () => move(-1), {
    when: "always",
    overFocused: true,
  });
  keymap.bind("down", () => move(1), {
    when: "always",
    overFocused: true,
  });

  const rows = computed(() => built().rows);

  return (
    <View
      class={
        mobile
          ? "absolute inset-0 flex-col justify-end"
          : "absolute inset-0 flex-col items-center px-3 pt-10"
      }
      testID="palette"
    >
      <View
        class="absolute inset-0"
        style={{ backgroundColor: token("term"), opacity: 0.45 }}
        onPress={() => workspace.closePalette()}
      />
      <View
        role="dialog"
        accessibilityLabel={t("palette.title")}
        class={
          mobile
            ? "w-full max-w-full flex-col gap-2 rounded-t-[20px] border-t border-sep bg-elevated px-3.5 pb-3.5 pt-3 transition-[opacity,transform] duration-[120ms] motion-reduce:transition-none"
            : `${compact() ? "w-full" : "w-[640px]"} max-w-full flex-col gap-2 rounded-(--r-btn) border border-sep bg-elevated p-2 transition-[opacity,transform] duration-[120ms] motion-reduce:transition-none`
        }
        testID="palette-card"
      >
        <View class="flex-row items-center gap-2">
          <TextField
            value={query()}
            placeholder={t("palette.placeholder")}
            accessibilityLabel={t("palette.title")}
            icon="command"
            autoFocus
            maxLength={MAX_AI_QUERY_CHARS}
            inputRef={(ref) => {
              queryInput = ref;
            }}
            onChange={(value) => onQueryChange(value)}
            onSubmit={() => activateSelected()}
            testID="palette-input"
            size={mobile ? "lg" : "sm"}
            class="flex-1 min-w-0"
          />
          <If when={!mobile}>
            <Text class="shrink-0 rounded-(--r-chip) border border-sep bg-card px-1.5 py-0.5 text-(length:--text-micro) text-ink-3">
              {keymap.label(resolveShortcut(props.config().shortcuts, "palette"))}
            </Text>
          </If>
          <IconButton
            icon="close"
            size="sm"
            label={t("palette.close")}
            testID="palette-close"
            onPress={() => workspace.closePalette()}
          />
        </View>

        <If when={snippetId() !== ""}>
          <View
            class="flex-col gap-2 rounded-(--r-seg) border border-sep bg-card p-2"
            testID="palette-snippet-form"
          >
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 truncate text-(length:--text-caption) font-semibold text-ink-1">
                {t("palette.snippetParamsTitle")}
              </Text>
              <Button
                label={t("palette.aiBack")}
                size="sm"
                variant="ghost"
                testID="palette-snippet-back"
                onPress={closeSnippetForm}
              />
            </View>
            <Text
              class="truncate text-(length:--text-micro) text-ink-2"
              testID="palette-snippet-title"
            >
              {snippetTitle()}
            </Text>
            <Each of={snippetParams()} key={(name) => name}>
              {(name, index) => (
                <View class="flex-col gap-1">
                  <Text class="text-(length:--text-micro) text-ink-3">
                    {name()}
                  </Text>
                  <TextField
                    value={ownSnippetValue(snippetValues(), name()) ?? ""}
                    placeholder={name()}
                    accessibilityLabel={name()}
                    autoFocus={index() === 0}
                    maxLength={MAX_SNIPPET_PARAM_INPUT_CHARS}
                    onChange={(value) => setSnippetValue(name(), value)}
                    onSubmit={submitSnippetForm}
                    testID={`palette-snippet-param-${name()}`}
                  />
                </View>
              )}
            </Each>
            <View class="flex-col gap-1 rounded-(--r-seg) border border-sep bg-term px-2.5 py-2">
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("palette.snippetPreview")}
              </Text>
              <Text
                class="font-mono text-(length:--text-caption) text-term-ink"
                testID="palette-snippet-preview"
              >
                {snippetPreview()}
              </Text>
            </View>
            <If when={!snippetComplete()}>
              <Text
                class="text-(length:--text-micro) text-ink-3"
                testID="palette-snippet-incomplete"
              >
                {t("palette.paramsRequired")}
              </Text>
            </If>
            <If when={snippetComplete() && snippetOverLimit()}>
              <Text
                class="text-(length:--text-micro) text-danger-text"
                testID="palette-snippet-error"
              >
                {t("palette.insertInvalid")}
              </Text>
            </If>
            <View class="flex-row items-center justify-end">
              <Button
                label={t("palette.snippetInsert")}
                size="sm"
                variant="primary"
                disabled={!snippetReady()}
                testID="palette-snippet-insert"
                onPress={submitSnippetForm}
              />
            </View>
            <If when={actionError().length > 0}>
              <Text
                class="text-(length:--text-micro) text-danger-text"
                testID="palette-snippet-error"
              >
                {aiErrorMessage(actionError())}
              </Text>
            </If>
          </View>
        </If>

        <If when={snippetId() === ""}>
          <Scroll
            class="max-h-[360px] min-h-0"
            contentClass="flex-col gap-0.5 p-0.5"
            testID="palette-list"
          >
            <If when={rows().length === 0}>
              <Text
                class="px-2 py-3 text-(length:--text-caption) text-ink-3"
                testID="palette-empty"
              >
                {t("palette.empty")}
              </Text>
            </If>
            <Each of={rows()} key={(row) => row.id}>
              {(row) => (
                <PaletteRowView
                  row={row}
                  selected={selectedSafe}
                  mobile={mobile}
                  onActivate={activate}
                />
              )}
            </Each>
            <If when={nlLoading() || nlErrorCode().length > 0 || nlCommand().length > 0}>
              <View
                class="mx-0.5 mb-1 mt-1 flex-col gap-1.5 rounded-(--r-seg) border border-sep-strong bg-card p-2"
                testID="palette-ai-card"
              >
                <View class="flex-row items-center gap-1.5">
                  <Icon name="sparkles" size={13} tone="brand" />
                  <Text class="flex-1 truncate text-(length:--text-caption) font-semibold text-ink-1">
                    {nlCommand().length > 0
                      ? t("palette.aiPreviewTitle")
                      : t("palette.sectionAi")}
                  </Text>
                </View>
                <If when={nlLoading()}>
                  <Text
                    class="text-(length:--text-caption) text-ink-2"
                    testID="palette-ai-loading"
                  >
                    {t("palette.aiLoading")}
                  </Text>
                </If>
                <If when={!nlLoading() && nlCommand().length === 0 && nlErrorCode().length > 0}>
                  <Text
                    class="text-(length:--text-caption) text-danger-text"
                    testID="palette-ai-error"
                  >
                    {aiErrorMessage(nlErrorCode(), nlErrorStatus())}
                  </Text>
                  <View class="flex-row items-center">
                    <Button
                      label={t("palette.aiBack")}
                      size="sm"
                      variant="secondary"
                      testID="palette-ai-back"
                      onPress={clearAiPreview}
                    />
                  </View>
                </If>
                <If when={nlCommand().length > 0}>
                  <View class="flex-col gap-1 rounded-(--r-seg) border border-sep bg-term px-2.5 py-2">
                    <Text
                      class="font-mono text-(length:--text-caption) text-term-ink"
                      testID="palette-ai-command"
                    >
                      {nlDisplay()}
                    </Text>
                  </View>
                  <If when={nlErrorCode().length > 0}>
                    <Text
                      class="text-(length:--text-micro) text-danger-text"
                      testID="palette-ai-action-error"
                    >
                      {aiErrorMessage(nlErrorCode(), nlErrorStatus())}
                    </Text>
                  </If>
                  <View class="flex-row items-center gap-1.5">
                    <Button
                      label={t("palette.aiBack")}
                      size="sm"
                      variant="secondary"
                      testID="palette-ai-back"
                      onPress={clearAiPreview}
                    />
                    <View class="flex-1" />
                    <Button
                      label={t("palette.aiInsert")}
                      size="sm"
                      variant="secondary"
                      testID="palette-ai-insert"
                      onPress={insertAiPreview}
                    />
                    <Button
                      label={t("palette.aiRun")}
                      size="sm"
                      variant="primary"
                      testID="palette-ai-run"
                      onPress={runAiPreview}
                    />
                  </View>
                </If>
              </View>
            </If>
          </Scroll>
          <If when={actionError().length > 0}>
            <Text
              class="px-1 text-(length:--text-micro) text-danger-text"
              testID="palette-error"
            >
              {aiErrorMessage(actionError())}
            </Text>
          </If>
          <View class="flex-row items-center justify-between gap-2 px-0.5 pt-0.5">
            <If when={!mobile}>
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("palette.navigateHint")}
              </Text>
            </If>
            <Text
              class="truncate text-(length:--text-micro) text-ink-3"
              testID="palette-footer-ai"
            >
              {providerLabel()}
            </Text>
          </View>
        </If>
      </View>
    </View>
  );
}

interface PaletteRowViewProps {
  row: Accessor<PaletteRow>;
  selected: Accessor<number>;
  mobile: boolean;
  onActivate: (item: PaletteItem) => void;
}

function PaletteRowView(props: PaletteRowViewProps) {
  const headerTitle = computed(() => {
    const row = props.row();
    return row.kind === "header" ? row.title : "";
  });
  const item = computed<PaletteItem | null>(() => {
    const row = props.row();
    return row.kind === "item" ? row.item : null;
  });
  const isItem = computed(() => item() !== null);
  const testId = computed(() => {
    const row = props.row();
    return row.kind === "item" ? `palette-row-${row.item.id}` : `palette-${row.id}`;
  });
  const title = computed(() => item()?.title ?? "");
  const subtitle = computed(() => item()?.subtitle ?? "");
  const matches = computed<number[]>(() => {
    const row = props.row();
    return row.kind === "item" ? row.matches : [];
  });
  const segments = computed(() =>
    highlightSegments(title(), matches()).map((segment, index) => ({
      ...segment,
      key: `${index}:${segment.hit ? "h" : "p"}`,
    })),
  );
  const shortcut = computed(() => {
    const current = item();
    return current !== null && current.kind === "command" ? current.shortcut : "";
  });
  const icon = computed<IconName>(() => {
    const current = item();
    if (current === null) return "command";
    if (current.kind === "command") return current.icon;
    if (current.kind === "snippet") return "command";
    if (current.kind === "block") return "blocks";
    if (current.kind === "tab") return current.icon;
    return "sparkles";
  });
  const iconTone = computed<IconTone>(() => {
    const current = item();
    if (current !== null && current.kind === "tab") {
      if (!current.active) return "ink-2";
      // Light brand on the selected tint row is 2.68:1 (< 3:1); the title
      // ink keeps the active icon at 15:1 in light while dark keeps brand.
      return colorScheme() === "light" ? "ink-title" : "brand";
    }
    if (current !== null && current.kind === "ai" && !current.guidance) return "brand";
    return current !== null && current.kind === "ai" ? "ink-3" : "ink-2";
  });
  const rowSelected = computed(() => {
    const row = props.row();
    return row.kind === "item" && props.selected() === row.index;
  });
  const tabActive = computed(() => {
    const current = item();
    return current !== null && current.kind === "tab" && current.active;
  });
  const guidance = computed(() => {
    const current = item();
    return current !== null && current.kind === "ai" && current.guidance;
  });
  const rowClass = computed(() => {
    const base = props.mobile
      ? "flex-row items-center gap-2 rounded-(--r-seg) border border-transparent min-h-[44px] px-3 py-2"
      : "flex-row items-center gap-2 rounded-(--r-seg) border border-transparent px-2 py-1.5";
    return rowSelected()
      ? `${base} bg-tint`
      : `${base} bg-transparent hover:bg-tint active:bg-fill-search transition-colors duration-[120ms] motion-reduce:transition-none`;
  });

  const rowLabel = computed(() => {
    const current = item();
    if (current === null) return "";
    const base = current.subtitle.length > 0
      ? `${current.title} — ${current.subtitle}`
      : current.title;
    return tabActive() ? `${base} — ${t("palette.tabCurrent")}` : base;
  });
  // Light brand text on brand-tint is below AA (2.4–3.1:1); use the ink
  // title token in light and keep brand in dark (8–11:1). The tint fill
  // still carries the brand cue in both themes.
  const hitClass = computed(() =>
    colorScheme() === "light"
      ? "bg-brand-tint text-ink-title"
      : "bg-brand-tint text-brand",
  );
  const currentClass = computed(() =>
    colorScheme() === "light"
      ? "shrink-0 rounded-(--r-chip) bg-brand-tint px-1.5 py-0.5 text-(length:--text-micro) text-ink-title"
      : "shrink-0 rounded-(--r-chip) bg-brand-tint px-1.5 py-0.5 text-(length:--text-micro) text-brand",
  );
  const press = () => {
    const current = item();
    if (current !== null) props.onActivate(current);
  };

  return (
    <View class="flex-col">
      <If when={!isItem()}>
        <Text
          class={`${props.mobile ? "px-3 pb-1 pt-2" : "px-2 pb-0.5 pt-1.5"} text-(length:--text-micro) font-semibold text-ink-3`}
          testID={testId()}
        >
          {headerTitle()}
        </Text>
      </If>
      <If when={isItem()}>
        <View
          role="button"
          accessibilityLabel={rowLabel()}
          accessibilityState={{ selected: tabActive() }}
          class={rowClass()}
          testID={testId()}
          onPress={press}
        >
          <Icon name={icon()} size={14} tone={iconTone()} />
          <View class="flex-1 flex-col" style={{ minWidth: 0 }}>
            <Text
              class="truncate text-(length:--text-caption) text-ink-1"
              testID={`${testId()}-title`}
            >
              <Each of={segments()} key={(segment) => segment.key}>
                {(segment) =>
                  segment().hit ? (
                    <Text class={hitClass()}>{segment().text}</Text>
                  ) : (
                    <Text>{segment().text}</Text>
                  )
                }
              </Each>
            </Text>
            <If when={subtitle().length > 0}>
              <Text class="truncate text-(length:--text-micro) text-ink-3">
                {subtitle()}
              </Text>
            </If>
          </View>
          <If when={tabActive()}>
            <Text class={currentClass()}>
              {t("palette.tabCurrent")}
            </Text>
          </If>
          <If when={shortcut().length > 0}>
            <Text class="shrink-0 rounded-(--r-chip) border border-sep bg-card px-1.5 py-0.5 text-(length:--text-micro) text-ink-3">
              {keymap.label(shortcut())}
            </Text>
          </If>
        </View>
      </If>
    </View>
  );
}
