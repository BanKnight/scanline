import { Image, token } from "nsh";

import blocksIcon from "../assets/icons/blocks.svg";
import chevronDownIcon from "../assets/icons/chevron-down.svg";
import chevronUpIcon from "../assets/icons/chevron-up.svg";
import closeIcon from "../assets/icons/close.svg";
import commandIcon from "../assets/icons/command.svg";
import copyIcon from "../assets/icons/copy.svg";
import plusIcon from "../assets/icons/plus.svg";
import rerunIcon from "../assets/icons/rerun.svg";
import searchIcon from "../assets/icons/search.svg";
import sparklesIcon from "../assets/icons/sparkles.svg";
import splitIcon from "../assets/icons/split.svg";
import terminalIcon from "../assets/icons/terminal.svg";

export type IconName =
  | "terminal"
  | "plus"
  | "split"
  | "close"
  | "search"
  | "chevron-up"
  | "chevron-down"
  | "blocks"
  | "command"
  | "copy"
  | "rerun"
  | "sparkles";

export type IconTone =
  | "brand"
  | "on-accent"
  | "on-success"
  | "ink-1"
  | "ink-2"
  | "ink-3"
  | "term-ink"
  | "term-ink-2"
  | "term-brand"
  | "term-danger";

const ICONS: Record<IconName, typeof terminalIcon> = {
  terminal: terminalIcon,
  plus: plusIcon,
  split: splitIcon,
  close: closeIcon,
  search: searchIcon,
  "chevron-up": chevronUpIcon,
  "chevron-down": chevronDownIcon,
  blocks: blocksIcon,
  command: commandIcon,
  copy: copyIcon,
  rerun: rerunIcon,
  sparkles: sparklesIcon,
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
  "term-brand": () => token("term-brand"),
  "term-danger": () => token("term-danger"),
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
