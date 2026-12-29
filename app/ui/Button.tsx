import { computed, horizontalSizeClass, Text } from "nsh";
import { Button as BaseButton } from "nsh/base";

import { Icon, type IconName, type IconTone } from "./Icon";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "outline"
  | "danger"
  | "success"
  | "term-ghost"
  | "term-brand";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps {
  /** Visible label. */
  label: string;
  /** Optional leading icon. */
  icon?: IconName;
  /** Visual weight; defaults to `secondary`. */
  variant?: ButtonVariant;
  /** Control height; defaults to `md`. */
  size?: ButtonSize;
  disabled?: boolean;
  /** Shows the control's busy state and blocks presses. */
  busy?: boolean;
  /** Selected state for a toggle button; screen readers announce it. */
  selected?: boolean;
  /** Accessible name when the visible label alone is ambiguous (e.g. "Aa"). */
  accessibilityLabel?: string;
  /** In compact layouts, keep at least a 44pt touch target (§7.6). */
  compactTouch?: boolean;
  onPress?: () => void;
  testID?: string;
}

const VARIANT: Record<ButtonVariant, { root: string; label: string; icon: IconTone }> = {
  primary: {
    root: "bg-primary hover:opacity-90 active:opacity-80",
    label: "text-on-accent",
    icon: "on-accent",
  },
  secondary: {
    root: "border border-sep-strong bg-elevated-2 hover:bg-elevated active:bg-fill-search",
    label: "text-ink-1",
    icon: "ink-1",
  },
  ghost: {
    root: "bg-transparent hover:bg-tint",
    label: "text-ink-2",
    icon: "ink-2",
  },
  outline: {
    root: "border border-sep-strong bg-transparent hover:bg-fill-search",
    label: "text-ink-1",
    icon: "ink-1",
  },
  danger: {
    root: "bg-danger hover:opacity-90 active:opacity-80",
    label: "text-on-accent",
    icon: "on-accent",
  },
  success: {
    root: "bg-success hover:opacity-90 active:opacity-80",
    label: "text-on-success",
    icon: "on-success",
  },
  // For actions placed on the constant-depth terminal surface (block cards).
  "term-ghost": {
    root: "bg-transparent hover:bg-term-elev active:bg-term-card",
    label: "text-term-ink",
    icon: "term-ink",
  },
  "term-brand": {
    root: "bg-term-brand-tint hover:opacity-90 active:opacity-80",
    label: "text-term-brand",
    icon: "term-brand",
  },
};

const SIZE: Record<ButtonSize, { root: string; icon: number; text: string }> = {
  sm: {
    root: "h-(--control-sm) gap-1 rounded-(--r-seg) px-2",
    icon: 14,
    text: "text-(length:--text-caption)",
  },
  md: {
    root: "h-(--control-md) gap-2 rounded-(--r-btn) px-3",
    icon: 16,
    text: "text-(length:--text-subhead)",
  },
  lg: {
    root: "h-(--control-lg) gap-1.5 rounded-(--r-seg) px-3",
    icon: 14,
    text: "text-(length:--text-footnote)",
  },
};

/** Primary action control; wraps `nsh/base` Button for behavior. */
export function Button(props: ButtonProps) {
  const variant = computed(() => VARIANT[props.variant ?? "secondary"]);
  const size = computed(() => SIZE[props.size ?? "md"]);
  const touch = computed(
    () => props.compactTouch === true && horizontalSizeClass() === "compact",
  );
  return (
    <BaseButton
      class={`flex-row items-center justify-center transition-[background-color,border-color,opacity,transform] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-base active:scale-95 disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100 ${touch() ? "min-h-[44px]" : ""} ${size().root} ${variant().root}`}
      disabled={props.disabled || props.busy}
      busy={props.busy}
      selected={props.selected}
      accessibilityLabel={props.accessibilityLabel}
      onPress={props.onPress}
      testID={props.testID}
    >
      <If when={props.icon}>
        {(name) => <Icon name={name()} size={size().icon} tone={variant().icon} />}
      </If>
      <Text class={`${size().text} font-semibold ${variant().label}`}>{props.label}</Text>
    </BaseButton>
  );
}
