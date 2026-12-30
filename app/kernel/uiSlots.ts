/**
 * Declarative host UI slot contracts (M4 feature 29, ADR 0002 §2).
 *
 * Extensions contribute data only; the host reads the registry and renders
 * validated, bounded items with the app's own components and theme tokens.
 * Nothing here touches the view tree directly — removing a contribution (or
 * disabling an extension) makes the next registry read drop it.
 */

import type { PluginKernel } from "./registry";

/** Status strip slots rendered by `ui/StatusBar.tsx`. */
export const STATUS_SLOTS = {
  left: "status.left",
  right: "status.right",
} as const;

export const UI_SLOT_LIMITS = {
  maxStatusItems: 4,
  labelChars: 48,
  tooltipChars: 96,
  commandIdChars: 96,
} as const;

export type StatusSlotTone = "default" | "accent" | "warning" | "danger";

export interface PluginStatusItem {
  slot: string;
  id: string;
  owner: string;
  order: number;
  label: string;
  tone: StatusSlotTone;
  /** Present only when the referenced command currently exists in the kernel. */
  commandId?: string;
  tooltip?: string;
}

export interface StatusSlotData {
  label: string;
  tone?: StatusSlotTone;
  commandId?: string;
  tooltip?: string;
}

const INVISIBLE =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;
const TONES: readonly StatusSlotTone[] = [
  "default",
  "accent",
  "warning",
  "danger",
];

function cleanText(text: string, max: number): string {
  return text.replace(INVISIBLE, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads and sanitizes one status slot from the registry. */
export function readStatusSlot(
  kernel: PluginKernel,
  slot: string,
  limit: number = UI_SLOT_LIMITS.maxStatusItems,
): PluginStatusItem[] {
  const cap = Math.max(0, Math.trunc(limit));
  if (cap === 0) return [];
  const items: PluginStatusItem[] = [];
  for (const entry of kernel.listUi(slot)) {
    if (items.length >= cap) break;
    if (!plainObject(entry.data)) continue;
    const data = entry.data;
    if (typeof data.label !== "string") continue;
    const label = cleanText(data.label, UI_SLOT_LIMITS.labelChars);
    if (label.length === 0) continue;
    const tone = TONES.includes(data.tone as StatusSlotTone)
      ? (data.tone as StatusSlotTone)
      : "default";
    const item: PluginStatusItem = {
      slot: entry.slot,
      id: entry.id,
      owner: entry.owner,
      order: entry.order,
      label,
      tone,
    };
    if (
      typeof data.commandId === "string" &&
      data.commandId.length > 0 &&
      data.commandId.length <= UI_SLOT_LIMITS.commandIdChars &&
      kernel.commandInfo(data.commandId) !== undefined
    ) {
      item.commandId = data.commandId;
    }
    if (typeof data.tooltip === "string") {
      const tooltip = cleanText(data.tooltip, UI_SLOT_LIMITS.tooltipChars);
      if (tooltip.length > 0) item.tooltip = tooltip;
    }
    items.push(item);
  }
  return items;
}

/** Reads both status strip slots in one registry pass. */
export function readStatusSlots(
  kernel: PluginKernel,
  limit: number = UI_SLOT_LIMITS.maxStatusItems,
): { left: PluginStatusItem[]; right: PluginStatusItem[] } {
  return {
    left: readStatusSlot(kernel, STATUS_SLOTS.left, limit),
    right: readStatusSlot(kernel, STATUS_SLOTS.right, limit),
  };
}

/** Runs the command backing a status item; false when absent or failed. */
export async function runStatusItem(
  kernel: PluginKernel,
  item: PluginStatusItem,
): Promise<boolean> {
  if (item.commandId === undefined) return false;
  return kernel.runCommand(item.commandId);
}
