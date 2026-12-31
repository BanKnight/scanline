import { Switch as BaseSwitch } from "nsh/base";

export interface SwitchProps {
  checked: boolean;
  disabled?: boolean;
  /** What the switch turns on (shown by the row label). */
  accessibilityLabel?: string;
  testID?: string;
  onChange?: (checked: boolean) => void;
}

/**
 * On/off switch; wraps `nsh/base` Switch for behavior and accessibility.
 * Track and thumb match the prototype's 42x26 pill with a 22px thumb that
 * slides on the 120ms motion token (`settings.html` `.sw`).
 */
export function Switch(props: SwitchProps) {
  return (
    <BaseSwitch
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      testID={props.testID}
      onChange={(event) => props.onChange?.(event.checked)}
      class="flex-none"
      trackClass="relative h-[26px] w-[42px] rounded-[13px] bg-ink-dis transition-colors duration-[120ms] motion-reduce:transition-none checked:bg-success disabled:opacity-40"
      thumbClass="absolute top-[2px] left-[2px] size-[22px] rounded-full bg-on-accent transition-transform duration-[120ms] motion-reduce:transition-none checked:translate-x-4"
    />
  );
}
