import { Clipboard, signal } from "nsh";
import type { DockAreaLayout } from "nsh/base";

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
import { needsPasteConfirmation, pasteSummary } from "./paste";
import { isRerunAllowed, sanitizeInlineText } from "./safeText";
import {
  findMatches,
  matchPreviewFromLines,
  MAX_QUERY_CHARS,
  splitSearchLines,
  stepMatch,
  type SearchMatch,
} from "./search";
import { TerminalSession } from "./session";

/** Wait this long after a query edit before snapshotting the terminal text. */
const SEARCH_DEBOUNCE_MS = 60;
/** Display cap for the rerun confirmation preview (full command is sent). */
const MAX_RERUN_CONFIRM_CHARS = 4096;

/** The workspace holds at most this many panes (design spec §4.4). */
export const MAX_PANES = 4;

/**
 * The tab + pane workspace: owns `DockArea`'s layout value, the sessions
 * behind each panel key, and focus. Panels are keyed by a stable id, so a
 * session survives tab moves, pane splits, pane closes that merge tabs, and
 * mirrored panes; a session's PTY only closes when no panel refers to it.
 */
export class TerminalWorkspace {
  readonly layout = signal<DockAreaLayout | null>(null);
  readonly focusedPanel = signal("");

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
  /** Panel waiting for a confirmation overlay (paste or rerun); "" when closed. */
  readonly pasteConfirmPanel = signal("");
  /** Which confirmation overlay is pending on `pasteConfirmPanel`. */
  readonly confirmKind = signal<"paste" | "rerun">("paste");
  /** Clipboard line count shown in the paste confirmation overlay. */
  readonly pasteConfirmLines = signal(0);
  /** First clipboard line preview shown in the paste confirmation overlay. */
  readonly pasteConfirmFirstLine = signal("");
  /** Bounded sanitized command shown in the rerun confirmation overlay. */
  readonly rerunConfirmCommand = signal("");

  private readonly sessions = new Map<string, TerminalSession>();
  private readonly panelSessions = new Map<string, string>();
  private panelSeq = 0;
  private sessionSeq = 0;
  private disposed = false;
  private searchMatches: SearchMatch[] = [];
  private searchLines: string[] = [];
  private searchSeq = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPaste = "";
  private pendingRerun = "";

  constructor() {
    const sessionId = this.createSession();
    const panelId = this.mintPanelId();
    this.panelSessions.set(panelId, sessionId);
    this.layout.set({
      center: { type: "tabs", panels: [panelId], activeIndex: 0 },
    });
    this.focusedPanel.set(panelId);
  }

  sessionFor(panelId: string): TerminalSession | undefined {
    const sessionId = this.panelSessions.get(panelId);
    return sessionId === undefined ? undefined : this.sessions.get(sessionId);
  }

  activeSession(): TerminalSession | null {
    return this.sessionFor(this.focusedPanel()) ?? null;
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

  /** Opens a new terminal session as a tab in `anchorPanel`'s group. */
  newTab(anchorPanel?: string) {
    if (this.disposed) return;
    const layout = this.layout();
    if (layout === null) return;
    const focused = this.focusedPanel();
    const target =
      anchorPanel !== undefined && findGroup(layout.center, anchorPanel) !== null
        ? anchorPanel
        : findGroup(layout.center, focused) !== null
          ? focused
          : firstPanel(layout);
    if (target === null) return;
    const sessionId = this.createSession();
    const panelId = this.mintPanelId();
    this.panelSessions.set(panelId, sessionId);
    const next = insertTab(layout, target, panelId);
    if (next === layout) {
      // A failed layout edit must not leak an unstarted session/panel.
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
    this.focusedPanel.set(panelId);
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
    if (this.disposed) return;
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
    this.focusedPanel.set(panelId);
  }

  /** Closes one tab; the last panel spawns a fresh session so the app stays usable. */
  closePanel(panelId: string) {
    if (this.disposed) return;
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
      this.focusedPanel.set(freshPanel);
      return;
    }
    this.layout.set(next);
    const currentFocus = this.focusedPanel();
    if (
      focusedWasClosed ||
      !allPanels(next).includes(currentFocus)
    ) {
      const fallback =
        nextActive !== null && this.panelSessions.has(nextActive)
          ? nextActive
          : firstPanel(next);
      if (fallback !== null) this.focusPanel(fallback);
    }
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
    if (this.disposed) return;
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
    if (this.disposed) return;
    const layout = this.layout();
    if (layout === null || findGroup(layout.center, panelId) === null) return;
    const next = selectPanelInLayout(layout, panelId);
    if (next !== layout) this.layout.set(next);
    this.focusPanel(panelId);
  }

  /** Alt+1..9: switches to 0-based tab `index` in the focused pane. */
  selectTabIndex(index: number) {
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
    if (this.disposed) return;
    const layout = this.layout();
    if (layout === null || groupCount(layout) <= 1) return;
    const target = focusDirection(layout, this.focusedPanel(), direction);
    if (target === null) return;
    this.focusPanel(target);
  }

  /** Focuses a pane's active panel without changing the tab layout. */
  focusPanel(panelId: string) {
    if (this.disposed) return;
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
    if (this.focusedPanel() !== panelId) this.focusedPanel.set(panelId);
    // While search is open on this pane its input owns the keyboard focus.
    if (this.searchPanel() === panelId) return;
    this.sessionFor(panelId)?.focus(panelId);
  }

  /** Ctrl+F: opens scrollback search on the focused pane. */
  openSearch() {
    if (this.disposed) return;
    const panel = this.focusedPanel();
    if (!this.panelSessions.has(panel)) return;
    if (this.searchPanel() === panel) {
      this.searchFocusTick.update((tick) => tick + 1);
      this.refreshSearch();
      return;
    }
    if (this.blocksPanel() !== "") this.closeBlocksPanel(false);
    if (this.pasteConfirmPanel() !== "") this.cancelPaste(false);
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
    const panel = panelId ?? this.focusedPanel();
    if (!this.panelSessions.has(panel)) return;
    if (this.blocksPanel() === panel) {
      this.closeBlocksPanel();
      return;
    }
    if (this.focusedPanel() !== panel) this.focusPanel(panel);
    if (this.searchPanel() !== "") this.closeSearch(false);
    if (this.pasteConfirmPanel() !== "") this.cancelPaste(false);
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

  /**
   * Opens the rerun confirmation for a captured command; false when not
   * allowed. OSC 133 is untrusted in-band text, so rerun always asks first
   * (showing the sanitized full command) and rejects multi-line or
   * control/bidi/zero-width commands.
   */
  rerunBlock(panelId: string, command: string): boolean {
    if (
      this.disposed ||
      this.pasteConfirmPanel() !== "" ||
      this.searchPanel() !== ""
    ) {
      return false;
    }
    const session = this.sessionFor(panelId);
    if (session === undefined || !session.canRerun()) return false;
    if (!isRerunAllowed(command)) return false;
    const trimmed = command.trim();
    this.pendingRerun = trimmed;
    this.confirmKind.set("rerun");
    this.pasteConfirmLines.set(0);
    this.pasteConfirmFirstLine.set("");
    // isRerunAllowed already rejected controls/bidi/zero-width and line
    // breaks; cap the display so a forged 256 KiB command cannot make the
    // overlay lay out unbounded text while the full command stays pending.
    const preview =
      trimmed.length > MAX_RERUN_CONFIRM_CHARS
        ? trimmed.slice(0, MAX_RERUN_CONFIRM_CHARS)
        : trimmed;
    const clean = sanitizeInlineText(preview);
    this.rerunConfirmCommand.set(
      trimmed.length > MAX_RERUN_CONFIRM_CHARS ? `${clean}…` : clean,
    );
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
    let text = "";
    try {
      text = await Clipboard.readText();
    } catch {
      // Empty or unavailable clipboard: paste does nothing.
      return;
    }
    if (this.disposed || text.length === 0) return;
    // Search or a confirmation may have opened while the clipboard read was
    // pending; do not overlap overlays or paste into a reordered state.
    if (this.searchPanel() !== "") return;
    if (this.pasteConfirmPanel() !== "") return;
    if (!this.panelSessions.has(panel)) return;
    const session = this.sessionFor(panel);
    if (session === undefined) return;
    if (this.blocksPanel() === panel) this.closeBlocksPanel(false);
    if (!needsPasteConfirmation(text)) {
      session.pasteText(text);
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

  /** Confirms the pending paste or rerun confirmation overlay. */
  confirmPaste() {
    if (this.confirmKind() === "rerun") {
      this.confirmRerun();
      return;
    }
    const panel = this.pasteConfirmPanel();
    if (panel === "") return;
    const text = this.pendingPaste;
    this.clearPasteConfirm();
    const session = this.sessionFor(panel);
    if (session === undefined) return;
    session.pasteText(text);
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
    if (!session.rerun(command)) {
      this.scheduleRefocus(panel);
      return;
    }
    if (this.blocksPanel() === panel) this.closeBlocksPanel(false);
    this.scheduleRefocus(panel);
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
      if (this.focusedPanel() !== panel) return;
      if (this.panelSessions.get(panel) === undefined) return;
      if (this.pasteConfirmPanel() !== "") return;
      if (this.searchPanel() === panel) return;
      this.sessionFor(panel)?.focus(panel);
    }, 0);
  }

  private clearPasteConfirm() {
    this.pendingPaste = "";
    this.pendingRerun = "";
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

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clearSearchTimer();
    this.searchSeq += 1;
    this.searchPanel.set("");
    this.searchQuery.set("");
    this.clearSearchResults();
    this.blocksPanel.set("");
    this.clearPasteConfirm();
    for (const session of this.sessions.values()) session.dispose();
    this.sessions.clear();
    this.panelSessions.clear();
  }

  private createSession(): string {
    this.sessionSeq += 1;
    const id = `s${this.sessionSeq}`;
    this.sessions.set(id, new TerminalSession(id));
    return id;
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
    if (this.searchPanel() === panelId) this.closeSearch(false);
    if (this.blocksPanel() === panelId) this.closeBlocksPanel(false);
    if (this.pasteConfirmPanel() === panelId) this.cancelPaste(false);
    const sessionId = this.panelSessions.get(panelId);
    this.panelSessions.delete(panelId);
    if (sessionId === undefined) return;
    for (const other of this.panelSessions.values()) {
      if (other === sessionId) return;
    }
    const session = this.sessions.get(sessionId);
    this.sessions.delete(sessionId);
    session?.dispose();
  }
}
