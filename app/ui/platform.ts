import { platform, token } from "nsh";

/**
 * The mobile container (design spec §7.6) swaps the 48px rail for the bottom
 * Tab Bar and the caption bar for the 56px app bar. Android is the first
 * mobile target (M4 step 2); iOS shares the structure later with its own
 * §7.0 style layer (large-title nav, frosted chrome), so it keeps the desktop
 * container until that layer exists.
 */
export function isMobilePlatform(): boolean {
  return platform.os === "android";
}

export interface ChromeInsets {
  /** Left edge: after the desktop rail, or the full width on mobile. */
  left: number;
  /** Top edge: below the caption bar or the mobile app bar. */
  top: number;
  /** Bottom edge: above the status bar (desktop) or its mobile pair. */
  bottom: number;
}

/**
 * Insets for root-level push views and overlays that live inside the app
 * chrome (block detail, trust rules, toasts, radar). On mobile the desktop
 * rail is gone and the bottom Tab Bar + status bar sit at the bottom, so
 * push views stop above them and keep the Tab Bar reachable (spec §7.6:
 * "push 保留 Tab Bar").
 */
export function chromeInsets(): ChromeInsets {
  if (isMobilePlatform()) {
    return {
      left: 0,
      top: token("appbar-h"),
      bottom: token("statusbar-h") + token("tabbar-h"),
    };
  }
  return {
    left: token("rail-w"),
    top: token("captionbar-h"),
    bottom: token("statusbar-h"),
  };
}
