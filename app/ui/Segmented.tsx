import { computed, token, Text } from "nsh";
import { Radio, RadioGroup } from "nsh/base";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  testID?: string;
}

export interface SegmentedProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  accessibilityLabel?: string;
  disabled?: boolean;
  /** Touch-sized segments (44px tall) for mobile forms (spec §7.6). */
  touch?: boolean;
  testID?: string;
  onChange?: (value: T) => void;
}

/**
 * Small single-choice segmented control (`settings.html` `.seg`): a
 * `RadioGroup` of `Radio`s styled as one track with an elevated selected
 * pill. Arrow keys move within the group; presses and Space check the
 * focused option.
 */
export function Segmented<T extends string>(props: SegmentedProps<T>) {
  const disabled = computed(() => props.disabled === true);
  const touch = computed(() => props.touch === true);
  return (
    <RadioGroup
      axis="horizontal"
      accessibilityLabel={props.accessibilityLabel}
      testID={props.testID}
      class={`flex-row items-center self-start rounded-(--r-seg) bg-fill-input p-[2px] ${
        disabled() ? "opacity-50" : ""
      }`}
    >
      <Each of={props.options} key={(option) => option.value}>
        {(option) => (
          <Radio
            checked={props.value === option().value}
            disabled={disabled()}
            accessibilityLabel={option().label}
            testID={option().testID}
            checkedStyle={{ backgroundColor: token("elevated-2") }}
            onChange={(event) => {
              if (event.checked && props.value !== option().value) {
                props.onChange?.(option().value);
              }
            }}
            class={`flex-row items-center justify-center rounded-[8px] ${
              touch() ? "min-h-[44px] px-4 py-[11px]" : "px-4 py-[5px]"
            } transition-colors duration-[120ms] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-primary ${
              disabled() ? "" : "hover:bg-tint"
            }`}
          >
            <Text
              class={`text-(length:--text-caption) font-semibold ${
                props.value === option().value ? "text-ink-1" : "text-ink-3"
              }`}
            >
              {option().label}
            </Text>
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}
