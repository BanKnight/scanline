import { horizontalSizeClass, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { titleBar } from "nsh/desktop";

import { Icon } from "./Icon";
import { isMobilePlatform } from "./platform";

export interface TitleBarProps {
  /** Application name shown at the left. */
  title: string;
  /** Secondary text beside the name, such as the session title. */
  subtitle?: string;
}

/** The app's own caption bar for a hidden system title bar. */
export function TitleBar(props: TitleBarProps) {
  if (isMobilePlatform()) {
    // Mobile app bar (design spec §7.6): 56px, current session name as the
    // title, no desktop window drag/caption controls.
    return (
      <View
        role="group"
        accessibilityLabel={t("appbar.label")}
        class="h-(--appbar-h) shrink-0 flex-row items-center gap-[10px] border-b border-sep bg-elevated px-4"
        testID="mobile-appbar"
      >
        <View class="size-(--caption-glyph) shrink-0 items-center justify-center rounded-(--r-glyph) bg-brand">
          <Icon name="terminal" size={14} tone="on-success" />
        </View>
        <Text
          class="truncate text-(length:--text-body) font-bold text-ink-title"
          style={{ flex: 1, minWidth: 0 }}
        >
          {props.subtitle || props.title}
        </Text>
      </View>
    );
  }
  return (
    <View
      role="group"
      accessibilityLabel={t("titlebar.label")}
      desktop={{ windowDrag: true }}
      class="h-(--captionbar-h) shrink-0 flex-row items-center gap-2 border-b border-sep bg-elevated"
      style={{ paddingLeft: titleBar().left + 12, paddingRight: titleBar().right + 4 }}
    >
      <View class="size-(--caption-glyph) shrink-0 items-center justify-center rounded-(--r-glyph) bg-brand">
        <Icon name="terminal" size={14} tone="on-success" />
      </View>
      <Text class="shrink-0 text-(length:--text-caption) font-semibold text-ink-2">{props.title}</Text>
      <If when={props.subtitle && horizontalSizeClass() === "regular"}>
        <Text
          class="truncate text-(length:--text-caption) text-ink-2"
          style={{ flex: 1, minWidth: 0 }}
        >
          {props.subtitle}
        </Text>
      </If>
    </View>
  );
}
