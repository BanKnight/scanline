import { Button as BaseButton } from "nsh/base";
import { View, type Accessor } from "nsh";
import { t, type TranslationKey } from "nsh/i18n";

import { Icon, type IconName } from "../ui/Icon";
import type { AppView, TerminalWorkspace } from "./workspace";

interface RailItem {
  view: AppView;
  icon: IconName;
  labelKey: TranslationKey;
  testID: string;
}

/** Same names, icons and order as the mobile bottom Tab Bar (design spec §3). */
const RAIL_ITEMS: readonly RailItem[] = [
  { view: "terminal", icon: "terminal", labelKey: "rail.terminal", testID: "rail-terminal" },
  { view: "hosts", icon: "server", labelKey: "rail.hosts", testID: "rail-hosts" },
  { view: "history", icon: "clock", labelKey: "rail.history", testID: "rail-history" },
  { view: "settings", icon: "sliders", labelKey: "rail.settings", testID: "rail-settings" },
];

export interface ActivityRailProps {
  workspace: TerminalWorkspace;
}

/**
 * App-level activity rail (design spec §3): 48px full height between the
 * caption bar and status bar, switching whole views while the terminal
 * workspace stays mounted. Active item: `bg-tint` + primary icon; inactive:
 * `ink-3` (the token nearest the prototype's `ink-4`, which has no token).
 */
export function ActivityRail(props: ActivityRailProps) {
  const workspace = props.workspace;
  return (
    <View
      role="navigation"
      accessibilityLabel={t("rail.label")}
      class="w-(--rail-w) shrink-0 flex-col items-center gap-1 border-r border-sep bg-elevated py-2"
      testID="activity-rail"
    >
      <Each of={RAIL_ITEMS} key={(item) => item.view}>
        {(item) => <RailItemButton item={item} workspace={workspace} />}
      </Each>
    </View>
  );
}

interface RailItemButtonProps {
  item: Accessor<RailItem>;
  workspace: TerminalWorkspace;
}

function RailItemButton(props: RailItemButtonProps) {
  const active = () => props.workspace.view() === props.item().view;
  return (
    <BaseButton
      accessibilityLabel={t(props.item().labelKey)}
      selected={active()}
      onPress={() => props.workspace.setView(props.item().view)}
      testID={props.item().testID}
      class={`size-(--control-lg) items-center justify-center rounded-(--r-seg) transition-[background-color,opacity] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-elevated active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${active() ? "bg-tint" : "bg-transparent hover:bg-tint"}`}
    >
      <Icon
        name={props.item().icon}
        size={20}
        tone={active() ? "primary" : "ink-3"}
      />
    </BaseButton>
  );
}
