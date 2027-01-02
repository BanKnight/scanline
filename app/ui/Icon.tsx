import { Image, token } from "nsh";

import archiveboxIcon from "../assets/icons/archivebox.svg";
import blocksIcon from "../assets/icons/blocks.svg";
import checkIcon from "../assets/icons/check.svg";
import clockIcon from "../assets/icons/clock.svg";
import chevronDownIcon from "../assets/icons/chevron-down.svg";
import chevronLeftIcon from "../assets/icons/chevron-left.svg";
import chevronRightIcon from "../assets/icons/chevron-right.svg";
import chevronUpIcon from "../assets/icons/chevron-up.svg";
import closeIcon from "../assets/icons/close.svg";
import commandIcon from "../assets/icons/command.svg";
import copyIcon from "../assets/icons/copy.svg";
import docIcon from "../assets/icons/doc.svg";
import downloadIcon from "../assets/icons/download.svg";
import ellipsisIcon from "../assets/icons/ellipsis.svg";
import exportIcon from "../assets/icons/export.svg";
import folderIcon from "../assets/icons/folder.svg";
import importIcon from "../assets/icons/import.svg";
import infoIcon from "../assets/icons/info.svg";
import keyIcon from "../assets/icons/key.svg";
import monitorIcon from "../assets/icons/monitor.svg";
import keyboardIcon from "../assets/icons/keyboard.svg";
import paletteIcon from "../assets/icons/palette.svg";
import pauseIcon from "../assets/icons/pause.svg";
import playIcon from "../assets/icons/play.svg";
import plusIcon from "../assets/icons/plus.svg";
import rerunIcon from "../assets/icons/rerun.svg";
import searchIcon from "../assets/icons/search.svg";
import serverIcon from "../assets/icons/server.svg";
import slidersIcon from "../assets/icons/sliders.svg";
import shieldIcon from "../assets/icons/shield.svg";
import sparklesIcon from "../assets/icons/sparkles.svg";
import splitIcon from "../assets/icons/split.svg";
import starIcon from "../assets/icons/star.svg";
import syncIcon from "../assets/icons/sync.svg";
import terminalIcon from "../assets/icons/terminal.svg";
import tunnelIcon from "../assets/icons/tunnel.svg";
import uploadIcon from "../assets/icons/upload.svg";
import warningIcon from "../assets/icons/warning.svg";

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
  | "sparkles"
  | "warning"
  | "check"
  | "chevron-left"
  | "chevron-right"
  | "ellipsis"
  | "star"
  | "shield"
  | "export"
  | "doc"
  | "pause"
  | "play"
  | "clock"
  | "server"
  | "sliders"
  | "palette"
  | "archivebox"
  | "keyboard"
  | "sync"
  | "key"
  | "info"
  | "folder"
  | "import"
  | "tunnel"
  | "monitor"
  | "upload"
  | "download";

export type IconTone =
  | "brand"
  | "primary"
  | "on-accent"
  | "on-success"
  | "success"
  | "warning"
  | "warning-text"
  | "danger"
  | "danger-text"
  | "success-text"
  | "chevron"
  | "ink-title"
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
  warning: warningIcon,
  check: checkIcon,
  "chevron-left": chevronLeftIcon,
  "chevron-right": chevronRightIcon,
  ellipsis: ellipsisIcon,
  star: starIcon,
  shield: shieldIcon,
  export: exportIcon,
  doc: docIcon,
  pause: pauseIcon,
  play: playIcon,
  clock: clockIcon,
  server: serverIcon,
  sliders: slidersIcon,
  palette: paletteIcon,
  archivebox: archiveboxIcon,
  keyboard: keyboardIcon,
  sync: syncIcon,
  key: keyIcon,
  info: infoIcon,
  folder: folderIcon,
  import: importIcon,
  tunnel: tunnelIcon,
  monitor: monitorIcon,
  upload: uploadIcon,
  download: downloadIcon,
};

const TONES: Record<IconTone, () => string> = {
  brand: () => token("brand"),
  primary: () => token("primary"),
  "on-accent": () => token("on-accent"),
  "on-success": () => token("on-success"),
  success: () => token("success"),
  warning: () => token("warning"),
  "warning-text": () => token("warning-text"),
  danger: () => token("danger"),
  "danger-text": () => token("danger-text"),
  "success-text": () => token("success-text"),
  chevron: () => token("chevron"),
  "ink-title": () => token("ink-title"),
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
