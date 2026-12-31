import { ShortcutInput as BaseShortcutInput } from "nsh/base";

export interface ShortcutInputProps {
  /** Keystroke as `nsh/keymap` writes it (`"ctrl+shift+t"`), `""` for none. */
  value: string;
  onChange?: (value: string) => void;
  accessibilityLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  testID?: string;
}

/**
 * Shortcut recorder; wraps `nsh/base` ShortcutInput. Focused it records the
 * next chord (Escape stops, Backspace clears), showing it as menus do.
 */
export function ShortcutInput(props: ShortcutInputProps) {
  return (
    <BaseShortcutInput
      value={props.value}
      placeholder={props.placeholder}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      testID={props.testID}
      onChange={(event) => props.onChange?.(event.value)}
      class="inline-flex min-h-[28px] min-w-[76px] flex-row items-center justify-center rounded-(--r-seg) border border-sep bg-card px-2 text-(length:--text-caption) font-mono text-ink-1 transition-colors duration-[120ms] motion-reduce:transition-none hover:bg-tint focus:border-primary focus:ring-2 focus:ring-primary disabled:opacity-40 data-empty:text-ink-3"
    />
  );
}
