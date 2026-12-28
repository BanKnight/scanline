import {
  computed,
  effect,
  horizontalSizeClass,
  keymap,
  Text,
  View,
  type InputRef,
} from "nsh";
import { t } from "nsh/i18n";

import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { TextField } from "../ui/TextField";
import { MAX_QUERY_CHARS } from "./search";
import type { TerminalWorkspace } from "./workspace";

export interface SearchOverlayProps {
  panelId: string;
  workspace: TerminalWorkspace;
}

/**
 * Scrollback search overlay anchored to the pane's top-right. NSH Terminal
 * exposes a text snapshot only (no in-grid highlight or scroll-to-match), so
 * the overlay shows the current match's line preview and the status bar
 * mirrors the count.
 */
export function SearchOverlay(props: SearchOverlayProps) {
  const workspace = props.workspace;
  let input: InputRef | null = null;
  const compact = computed(() => horizontalSizeClass() === "compact");

  const focusInput = () => {
    setTimeout(() => {
      if (workspace.searchPanel() !== props.panelId) return;
      input?.focus();
    }, 0);
  };

  // Focus on mount and when Ctrl+F re-triggers search while it is open
  // (selecting the current query so typing replaces it).
  effect(() => {
    // Read the tick so re-triggering Ctrl+F focuses and selects the query.
    workspace.searchFocusTick();
    if (workspace.searchPanel() !== props.panelId) return;
    const timer = setTimeout(() => {
      if (workspace.searchPanel() !== props.panelId) return;
      if (input === null) return;
      input.focus();
      const query = workspace.searchQuery();
      if (query.length > 0) {
        try {
          input.setSelection(0, query.length);
        } catch {
          // Selection needs a laid-out input; focus alone is enough.
        }
      }
    }, 0);
    return () => clearTimeout(timer);
  });

  keymap.bind(
    "escape",
    () => workspace.closeSearch(),
    { when: "always", overFocused: true },
  );
  keymap.bind(
    "shift+enter",
    () => workspace.nextSearch(-1),
    { when: "always", overFocused: true },
  );

  const countLabel = computed(() => {
    const total = workspace.searchTotal();
    if (workspace.searchInvalid() || total <= 0) return "0/0";
    const current = Math.min(Math.max(workspace.searchIndex(), 0), total - 1) + 1;
    const suffix = workspace.searchTruncated() ? "+" : "";
    return `${current}/${total}${suffix}`;
  });

  return (
    <View
      class={`absolute top-2 right-3 ${compact() ? "left-3" : ""}`}
      testID={`search-overlay-${props.panelId}`}
    >
      <View class="flex-col gap-1.5 rounded-(--r-input) border border-sep-strong bg-elevated p-2">
        <View class="flex-row items-center gap-2">
          <TextField
            value={workspace.searchQuery()}
            placeholder={t("search.placeholder")}
            accessibilityLabel={t("search.label")}
            icon="search"
            autoFocus
            maxLength={MAX_QUERY_CHARS}
            inputRef={(ref) => {
              input = ref;
            }}
            onChange={(value) => workspace.setSearchQuery(value)}
            onSubmit={() => workspace.nextSearch(1)}
            testID={`search-input-${props.panelId}`}
            class="w-[230px] shrink min-w-0"
          />
          <Text
            class="shrink-0 text-(length:--text-caption) font-semibold text-ink-3 tabular-nums"
            testID={`search-count-${props.panelId}`}
          >
            {countLabel()}
          </Text>
          <Button
            label="Aa"
            size="sm"
            variant={workspace.searchCaseSensitive() ? "primary" : "ghost"}
            selected={workspace.searchCaseSensitive()}
            accessibilityLabel={t("search.caseSensitive")}
            testID={`search-case-${props.panelId}`}
            onPress={() => {
              workspace.toggleSearchCase();
              focusInput();
            }}
          />
          <Button
            label=".*"
            size="sm"
            variant={workspace.searchRegex() ? "primary" : "ghost"}
            selected={workspace.searchRegex()}
            accessibilityLabel={t("search.regex")}
            testID={`search-regex-${props.panelId}`}
            onPress={() => {
              workspace.toggleSearchRegex();
              focusInput();
            }}
          />
          <IconButton
            icon="chevron-up"
            size="sm"
            label={t("search.previous")}
            disabled={workspace.searchTotal() <= 0}
            testID={`search-prev-${props.panelId}`}
            onPress={() => {
              workspace.nextSearch(-1);
              focusInput();
            }}
          />
          <IconButton
            icon="chevron-down"
            size="sm"
            label={t("search.next")}
            disabled={workspace.searchTotal() <= 0}
            testID={`search-next-${props.panelId}`}
            onPress={() => {
              workspace.nextSearch(1);
              focusInput();
            }}
          />
          <IconButton
            icon="close"
            size="sm"
            label={t("search.close")}
            testID={`search-close-${props.panelId}`}
            onPress={() => workspace.closeSearch()}
          />
        </View>
        <If when={workspace.searchQuery().length > 0}>
          <View
            class="flex-row items-center gap-1.5 px-0.5"
            testID={`search-preview-${props.panelId}`}
          >
            <If when={workspace.searchInvalid()}>
              <Text class="text-(length:--text-micro) text-danger-text">
                {t("search.invalid")}
              </Text>
            </If>
            <If when={!workspace.searchInvalid() && workspace.searchTotal() <= 0}>
              <Text class="text-(length:--text-micro) text-ink-3">
                {t("search.noMatches")}
              </Text>
            </If>
            <If when={!workspace.searchInvalid() && workspace.searchTotal() > 0}>
              <Text class="shrink-0 text-(length:--text-micro) text-ink-3 tabular-nums">
                {t("search.line", { line: workspace.searchLineNumber() })}
              </Text>
              <Text
                class="truncate font-mono text-(length:--text-micro) text-ink-2"
                style={{ minWidth: 0, maxWidth: 360 }}
              >
                {workspace.searchPreview()}
              </Text>
            </If>
          </View>
        </If>
      </View>
    </View>
  );
}
