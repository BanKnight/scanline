// First-party command registry for the Ctrl+K palette. The shape is the same
// one plugin-provided commands will register with; plugins are not wired to
// the palette yet (M3 uses these built-ins only).

import type { TranslationKey } from "nsh/i18n";

import type { IconName } from "../ui/Icon";
import type { TerminalWorkspace } from "./workspace";

export interface BuiltinCommand {
  id: string;
  titleKey: TranslationKey;
  /** Key chord shown as a hint, passed to `keymap.label`. */
  shortcutKey?: string;
  icon: IconName;
  /** Closes the palette and performs the command on the focused pane. */
  run(workspace: TerminalWorkspace, revealFocused: () => void): void;
}

export const BUILTIN_COMMANDS: readonly BuiltinCommand[] = [
  {
    id: "new-tab",
    titleKey: "palette.cmd.newTab",
    shortcutKey: "mod+t",
    icon: "plus",
    run(workspace, revealFocused) {
      workspace.closePalette(false);
      workspace.newTab();
      revealFocused();
    },
  },
  {
    id: "split-right",
    titleKey: "palette.cmd.splitRight",
    shortcutKey: "mod+\\",
    icon: "split",
    run(workspace, revealFocused) {
      workspace.closePalette(false);
      workspace.split(undefined, "right", false);
      revealFocused();
    },
  },
  {
    id: "split-down",
    titleKey: "palette.cmd.splitDown",
    shortcutKey: "mod+shift+\\",
    icon: "split",
    run(workspace, revealFocused) {
      workspace.closePalette(false);
      workspace.split(undefined, "down", false);
      revealFocused();
    },
  },
  {
    id: "agent-pane",
    titleKey: "palette.cmd.agentPane",
    shortcutKey: "mod+shift+a",
    icon: "sparkles",
    run(workspace) {
      workspace.closePalette(false);
      workspace.toggleAgentPane();
    },
  },
  {
    id: "blocks",
    titleKey: "palette.cmd.blocks",
    icon: "blocks",
    run(workspace, revealFocused) {
      workspace.closePalette(true);
      workspace.toggleBlocksPanel();
      revealFocused();
    },
  },
  {
    id: "trust-rules",
    titleKey: "palette.cmd.trustRules",
    icon: "shield",
    run(workspace) {
      workspace.closePalette(false);
      workspace.openTrustRules();
    },
  },
  {
    id: "search",
    titleKey: "palette.cmd.search",
    shortcutKey: "mod+f",
    icon: "search",
    run(workspace) {
      workspace.closePalette(false);
      workspace.openSearch();
    },
  },
];
