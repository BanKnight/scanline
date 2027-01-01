import type { AppConfig, ConfigPatch } from "../settings/config";

/** Applies a config patch in memory like the real scanline.toml round-trip. */
export function applyConfigPatch(base: AppConfig, patch: ConfigPatch): AppConfig {
  const next: AppConfig = {
    ...base,
    keybar: { ...base.keybar, keys: [...base.keybar.keys] },
    ai: { ...base.ai },
    snippets: [...base.snippets],
    shortcuts: { ...base.shortcuts },
  };
  const appearance = patch.appearance;
  if (appearance !== undefined) {
    if (appearance.theme !== undefined) next.theme = appearance.theme;
    if (appearance.scanlines !== undefined) next.scanlines = appearance.scanlines;
    if (appearance.colorScheme !== undefined) {
      next.colorScheme = appearance.colorScheme;
    }
  }
  const terminal = patch.terminal;
  if (terminal !== undefined) {
    if (terminal.fontFamily !== undefined) next.fontFamily = terminal.fontFamily;
    if (terminal.fontSize !== undefined) next.fontSize = terminal.fontSize;
    if (terminal.lineHeight !== undefined) next.lineHeight = terminal.lineHeight;
    if (terminal.scrollback !== undefined) next.scrollback = terminal.scrollback;
    if (terminal.cursorStyle !== undefined) {
      next.cursorStyle = terminal.cursorStyle ?? "block";
    }
    if (terminal.copyOnSelect !== undefined) next.copyOnSelect = terminal.copyOnSelect;
    if (terminal.rightClickPaste !== undefined) {
      next.rightClickPaste = terminal.rightClickPaste;
    }
    if (terminal.dualPane !== undefined) next.dualPane = terminal.dualPane;
    if (terminal.shell !== undefined) next.shell = terminal.shell;
  }
  if (patch.ai !== undefined) next.ai = { ...patch.ai };
  if (patch.shortcuts !== undefined) next.shortcuts = { ...patch.shortcuts };
  return next;
}
