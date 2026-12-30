import { Text, View, type JSX } from "nsh";
import {
  Menu as BaseMenu,
  MenuItem as BaseMenuItem,
  type Align,
  type OpenChangeReason,
  type Placement,
} from "nsh/base";

import { Icon, type IconName } from "./Icon";
import { isMobilePlatform } from "./platform";

export interface MenuProps {
  /** What opens the menu; `Menu` makes it a button and owns its role, focus and presses. */
  trigger?: JSX.Element;
  /** `MenuItem` / `MenuSeparator` children, made on each opening. */
  children?: JSX.Element;
  placement?: Placement;
  align?: Align;
  offset?: number;
  margin?: number;
  testID?: string;
  onOpenChange?: (event: { open: boolean; reason: OpenChangeReason }) => void;
  onCancel?: () => void;
}

/** Popup menu styled from the app's surface tokens; behavior from `nsh/base` Menu. */
export function Menu(props: MenuProps) {
  return (
    <BaseMenu
      trigger={props.trigger}
      placement={props.placement}
      align={props.align}
      offset={props.offset}
      margin={props.margin}
      testID={props.testID}
      onOpenChange={props.onOpenChange}
      onCancel={props.onCancel}
      popupClass="min-w-[190px] rounded-(--r-btn) border border-sep-strong bg-elevated p-1 transition-[opacity,transform] duration-[120ms] motion-reduce:transition-none"
      popupStartingClass="opacity-0 scale-95"
    >
      {props.children}
    </BaseMenu>
  );
}

export interface MenuItemProps {
  /** Leading icon, drawn at 14pt in the secondary ink. */
  icon?: IconName;
  /** Visible label; when omitted, pass children. */
  label?: string;
  /** Shortcut hint shown at the trailing edge. */
  shortcut?: string;
  disabled?: boolean;
  destructive?: boolean;
  testID?: string;
  onSelect?: () => void;
  children?: JSX.Element;
}

/** One action in a `Menu`, styled from the app's tokens. */
export function MenuItem(props: MenuItemProps) {
  // Touch targets on the mobile container stay at least 44px (spec §7.6).
  const touchClass = isMobilePlatform() ? "min-h-[44px] px-3" : "px-2 py-1.5";
  return (
    <BaseMenuItem
      class={`flex-row items-center gap-2 rounded-(--r-seg) ${touchClass} text-(length:--text-caption) text-ink-1 hover:bg-tint focus:bg-tint active:bg-fill-search disabled:opacity-40 transition-colors duration-[120ms] motion-reduce:transition-none`}
      disabled={props.disabled}
      destructive={props.destructive}
      testID={props.testID}
      onSelect={props.onSelect}
    >
      <View class="flex-row items-center gap-2">
        <If when={props.icon}>
          {(name) => <Icon name={name()} size={14} tone="ink-2" />}
        </If>
        <If when={props.label !== undefined}>
          <Text class="flex-1 text-(length:--text-caption) text-ink-1">
            {props.label ?? ""}
          </Text>
        </If>
        <If when={props.shortcut !== undefined}>
          <Text class="text-(length:--text-caption) text-ink-3">
            {props.shortcut ?? ""}
          </Text>
        </If>
        <If when={props.children !== undefined}>{props.children}</If>
      </View>
    </BaseMenuItem>
  );
}

export interface MenuSeparatorProps {
  class?: string;
}

/** Hairline between groups of menu items. */
export function MenuSeparator(props: MenuSeparatorProps = {}) {
  return <View class={`my-1 h-px bg-sep ${props.class ?? ""}`} />;
}

export interface MenuIconTriggerProps {
  icon: IconName;
  /** Accessible name for the menu button. */
  label: string;
  /** Edge length; defaults to `md` (32pt), matching `IconButton`. */
  controlSize?: "sm" | "md";
  /** Force the 44px touch target (also automatic on mobile). */
  touch?: boolean;
  disabled?: boolean;
  testID?: string;
}

const TRIGGER_SIZE = {
  sm: { root: "size-(--control-sm)", icon: 14 },
  md: { root: "size-(--control-md)", icon: 16 },
} as const;

/**
 * The slot content of a `Menu` trigger shaped like `IconButton`: a styled
 * View that `Menu` turns into a button (its role, focus ring and expanded
 * state come from `Menu`).
 */
export function MenuIconTrigger(props: MenuIconTriggerProps) {
  const size = TRIGGER_SIZE[props.controlSize ?? "md"];
  const touch = props.touch === true || isMobilePlatform();
  return (
    <View
      accessibilityLabel={props.label}
      testID={props.testID}
      class={`items-center justify-center ${touch ? "size-11" : size.root} rounded-(--r-seg) bg-transparent hover:bg-tint active:scale-95 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-base transition-[background-color,transform] duration-[120ms] motion-reduce:transition-none motion-reduce:active:scale-100 ${props.disabled ? "opacity-40" : ""}`}
    >
      <Icon name={props.icon} size={touch ? 18 : size.icon} tone="ink-2" />
    </View>
  );
}
