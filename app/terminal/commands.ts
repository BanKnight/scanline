// First-party command catalog. The host `core` owner registers every entry
// through the public commands API; the palette uses this catalog only for
// presentation metadata (localized title key, icon, shortcut hint, focus).

import type { TranslationKey } from "nsh/i18n";

import type { ShortcutActionId } from "../settings/shortcuts";
import type { IconName } from "../ui/Icon";
import type { TerminalWorkspace } from "./workspace";

export interface BuiltinCommand {
  id: string;
  titleKey: TranslationKey;
  /** Rebindable action whose current shortcut is shown as the hint. */
  actionId?: ShortcutActionId;
  /** Fixed key chord shown as a hint, passed to `keymap.label`. */
  shortcutKey?: string;
  icon: IconName;
  /** Whether the palette re-selects the focused pane after running. */
  revealFocus?: boolean;
  /** Performs the command on the focused pane; the palette closes first. */
  run(workspace: TerminalWorkspace): void;
}

export const BUILTIN_COMMANDS: readonly BuiltinCommand[] = [
  {
    id: "new-tab",
    titleKey: "palette.cmd.newTab",
    actionId: "new-tab",
    icon: "plus",
    revealFocus: true,
    run(workspace) {
      workspace.newTab();
    },
  },
  {
    id: "split-right",
    titleKey: "palette.cmd.splitRight",
    actionId: "split-right",
    icon: "split",
    revealFocus: true,
    run(workspace) {
      workspace.split(undefined, "right", false);
    },
  },
  {
    id: "split-down",
    titleKey: "palette.cmd.splitDown",
    actionId: "split-down",
    icon: "split",
    revealFocus: true,
    run(workspace) {
      workspace.split(undefined, "down", false);
    },
  },
  {
    id: "agent-pane",
    titleKey: "palette.cmd.agentPane",
    actionId: "agent-pane",
    icon: "sparkles",
    run(workspace) {
      workspace.toggleAgentPane();
    },
  },
  {
    id: "blocks",
    titleKey: "palette.cmd.blocks",
    icon: "blocks",
    revealFocus: true,
    run(workspace) {
      workspace.toggleBlocksPanel();
    },
  },
  {
    id: "trust-rules",
    titleKey: "palette.cmd.trustRules",
    icon: "shield",
    run(workspace) {
      workspace.openTrustRules();
    },
  },
  {
    id: "search",
    titleKey: "palette.cmd.search",
    actionId: "search",
    icon: "search",
    run(workspace) {
      workspace.openSearch();
    },
  },
];
