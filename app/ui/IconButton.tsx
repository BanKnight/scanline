import { Button as BaseButton } from "nsh/base";
import { computed } from "nsh";

import { Icon, type IconName, type IconTone } from "./Icon";
import { isMobilePlatform } from "./platform";

export type IconButtonVariant = "ghost" | "secondary" | "term-ghost";
export type IconButtonSize = "xs" | "sm" | "md" | "lg";

export interface IconButtonProps {
  /** Icon to draw. */
  icon: IconName;
  /** Accessible name for screen readers. */
  label: string;
  /** Visual weight; defaults to `ghost`. */
  variant?: IconButtonVariant;
  /** Selected state for a toggle button; screen readers announce it. */
  selected?: boolean;
  /** Edge length; defaults to `md` (32pt). */
  size?: IconButtonSize;
  disabled?: boolean;
  /** Force the 44px touch target (also automatic on mobile). */
  touch?: boolean;
  onPress?: () => void;
  testID?: string;
}

const VARIANT: Record<IconButtonVariant, { root: string; tone: IconTone }> = {
  ghost: { root: "bg-transparent hover:bg-tint", tone: "ink-2" },
  secondary: { root: "border border-sep-strong bg-elevated-2 hover:bg-elevated active:bg-fill-search", tone: "ink-1" },
  "term-ghost": { root: "bg-transparent hover:bg-term-elev active:bg-term-card", tone: "term-ink-2" },
};

const SIZE: Record<IconButtonSize, { root: string; icon: number }> = {
  xs: { root: "size-(--caption-glyph) rounded-(--r-glyph)", icon: 12 },
  sm: { root: "size-(--control-sm) rounded-(--r-seg)", icon: 14 },
  md: { root: "size-(--control-md) rounded-(--r-seg)", icon: 16 },
  lg: { root: "size-(--control-lg) rounded-(--r-seg)", icon: 18 },
};

/** Square icon-only action; behavior comes from `nsh/base` Button. */
export function IconButton(props: IconButtonProps) {
  const size = computed(() => SIZE[props.size ?? "md"]);
  const variant = computed(() => VARIANT[props.variant ?? "ghost"]);
  const touch = props.touch === true || isMobilePlatform();
  return (
    <BaseButton
      accessibilityLabel={props.label}
      selected={props.selected}
      disabled={props.disabled}
      onPress={props.onPress}
      testID={props.testID}
      class={`items-center justify-center transition-[background-color,border-color,opacity,transform] duration-[120ms] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-base active:scale-95 disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100 ${touch ? "size-11" : size().root} ${variant().root}`}
    >
      <Icon name={props.icon} size={touch ? 18 : size().icon} tone={variant().tone} />
    </BaseButton>
  );
}
