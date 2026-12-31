import { computed, View, type InputRef } from "nsh";
import { Input } from "nsh/base";

import { Icon, type IconName } from "./Icon";

export interface TextFieldProps {
  /** Current text. */
  value: string;
  placeholder?: string;
  /** Accessible name for screen readers. */
  accessibilityLabel: string;
  /** Takes focus when it appears. */
  autoFocus?: boolean;
  /** Hides the text (passwords/passphrases). */
  masked?: boolean;
  /** Maximum characters (Unicode code points). */
  maxLength?: number;
  /** Optional leading icon (decorative). */
  icon?: IconName;
  /** Receives the underlying input ref for focus and selection control. */
  inputRef?: (ref: InputRef) => void;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  testID?: string;
  class?: string;
  /** Control height: `sm` (default 24), `md` (agent pane input, 38) or `lg` (44 touch target). */
  size?: "sm" | "md" | "lg";
}

/** Single-line styled text input; behavior comes from `nsh/base` Input. */
export function TextField(props: TextFieldProps) {
  const root = computed(() =>
    props.size === "lg"
      ? "h-11 flex-row items-center gap-2 rounded-(--r-input) bg-fill-input px-3"
      : props.size === "md"
        ? "h-[38px] flex-row items-center gap-2 rounded-(--r-input) bg-fill-input px-3"
        : "h-(--control-sm) flex-row items-center gap-1.5 rounded-(--r-seg) bg-fill-input px-2.5",
  );
  return (
    <View class={`${root()} ${props.class ?? ""}`}>
      <If when={props.icon}>
        {(name) => <Icon name={name()} size={props.size === "lg" ? 16 : 14} tone="ink-3" />}
      </If>
      <Input
        value={props.value}
        placeholder={props.placeholder}
        accessibilityLabel={props.accessibilityLabel}
        autoFocus={props.autoFocus}
        masked={props.masked}
        maxLength={props.maxLength}
        autoCorrect={false}
        autoCapitalize="none"
        submitBehavior="submit"
        onChange={(event) => props.onChange(event.value)}
        onSubmit={() => props.onSubmit?.()}
        ref={props.inputRef}
        testID={props.testID}
        class="flex-1 min-w-0 bg-transparent px-0 text-(length:--text-caption) text-ink-1"
      />
    </View>
  );
}
