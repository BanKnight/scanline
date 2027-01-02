import { computed, Text, View } from "nsh";
import { Select as BaseSelect } from "nsh/base";

import { Icon } from "./Icon";

export interface SelectOption {
  value: string;
  title: string;
}

export interface SelectProps {
  value: string;
  options: readonly SelectOption[];
  onChange?: (value: string) => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  /** Test id of the combobox trigger (press it to open). */
  testID?: string;
  /** Test id of the value text inside the trigger. */
  valueTestID?: string;
  placeholder?: string;
  presentation?: "auto" | "popover" | "sheet";
  /** Trigger height: `sm` (default chip), `md` (form field) or `lg` (44 touch target). */
  size?: "sm" | "md" | "lg";
}

/**
 * Dropdown choice; wraps `nsh/base` Select, which supplies the combobox
 * trigger semantics, listbox keyboard handling, typeahead, popup positioning
 * and the mobile sheet presentation. The trigger follows the prototype's
 * compact chip (`settings.html` `.chip`).
 */
export function Select(props: SelectProps) {
  const selected = computed(() =>
    props.options.find((option) => option.value === props.value),
  );
  const triggerSize = computed(() =>
    props.size === "lg"
      ? "min-h-11 px-3"
      : props.size === "md"
        ? "min-h-[38px] px-3"
        : "px-2 py-1",
  );
  return (
    <BaseSelect
      items={props.options.map((option) => ({
        value: option.value,
        title: option.title,
      }))}
      value={props.value}
      onChange={(event) => {
        if (event.value !== null) props.onChange?.(event.value);
      }}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      presentation={props.presentation ?? "auto"}
      placement="bottom"
      align="end"
      popupClass="min-w-[160px] rounded-(--r-btn) border border-sep-strong bg-elevated p-1"
      popupStartingClass="opacity-0 scale-95"
      itemClass={`${
        props.size === "lg" ? "min-h-[44px]" : "min-h-[32px]"
      } flex-row items-center rounded-(--r-chip) px-2 text-(length:--text-caption) text-ink-1 focus:bg-tint selected:bg-tint`}
      trigger={
        <View
          testID={props.testID}
          class={`flex-row items-center gap-1.5 rounded-(--r-seg) border border-sep bg-card ${triggerSize()} transition-colors duration-[120ms] motion-reduce:transition-none ${
            props.disabled ? "opacity-40" : "hover:bg-tint"
          }`}
        >
          <Text
            testID={props.valueTestID}
            class="text-(length:--text-caption) text-ink-1"
          >
            {selected()?.title ?? props.placeholder ?? ""}
          </Text>
          <Icon name="chevron-down" size={12} tone="ink-3" />
        </View>
      }
    />
  );
}
