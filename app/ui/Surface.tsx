import { computed, View, type JSX } from "nsh";

export type SurfaceVariant = "base" | "chrome" | "terminal" | "card";

const BACKGROUND: Record<SurfaceVariant, string> = {
  base: "bg-base",
  chrome: "bg-elevated",
  terminal: "bg-term",
  card: "bg-card",
};

export interface SurfaceProps {
  /** Which semantic background the surface paints. */
  variant?: SurfaceVariant;
  class?: string;
  testID?: string;
  children?: JSX.Element;
}

/** A themed surface; layout stays with the caller. */
export function Surface(props: SurfaceProps) {
  const variant = computed(() => props.variant ?? "base");
  return (
    <View testID={props.testID} class={`${BACKGROUND[variant()]} ${props.class ?? ""}`}>
      {props.children}
    </View>
  );
}
