import { Image, token } from "nsh";

import terminalIcon from "../assets/icons/terminal.svg";

export type IconName = "terminal";

export type IconTone =
  | "brand"
  | "on-accent"
  | "on-success"
  | "ink-1"
  | "ink-2"
  | "ink-3"
  | "term-ink"
  | "term-ink-2";

const ICONS: Record<IconName, typeof terminalIcon> = {
  terminal: terminalIcon,
};

const TONES: Record<IconTone, () => string> = {
  brand: () => token("brand"),
  "on-accent": () => token("on-accent"),
  "on-success": () => token("on-success"),
  "ink-1": () => token("ink-1"),
  "ink-2": () => token("ink-2"),
  "ink-3": () => token("ink-3"),
  "term-ink": () => token("term-ink"),
  "term-ink-2": () => token("term-ink-2"),
};

export interface IconProps {
  /** Which icon to draw. */
  name: IconName;
  /** Edge length in points; the icon keeps its 24-unit grid. */
  size?: number;
  /** Semantic color role. */
  tone?: IconTone;
  class?: string;
}

/** One SVG icon, tinted by a semantic token; hidden from assistive technologies. */
export function Icon(props: IconProps) {
  return (
    <Image
      src={ICONS[props.name]}
      accessibilityElementsHidden
      class={props.class}
      style={{
        width: props.size ?? 16,
        height: props.size ?? 16,
        tintColor: TONES[props.tone ?? "ink-2"](),
      }}
    />
  );
}
