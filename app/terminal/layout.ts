import type { DockAreaLayout, DockNode } from "nsh/base";

// Pure edits over `DockArea`'s `DockAreaLayout` value. The workspace owns
// the layout as a signal and mutates it through these helpers; `DockArea`
// normalizes what it receives and reports ids back through `onLayoutChange`.
// Nodes are never mutated in place: every change returns a new path copy so
// the signal sees a new value and React-style bindings re-run.

export type TabGroupNode = Extract<DockNode, { type: "tabs" }>;
export type SplitNode = Extract<DockNode, { type: "split" }>;

export type PaneDirection = "left" | "right" | "up" | "down";
export type SplitDirection = "right" | "down";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function tabsMeta(node: TabGroupNode): TabGroupNode {
  return node.id !== undefined
    ? { type: "tabs", id: node.id, panels: [...node.panels], activeIndex: node.activeIndex }
    : { type: "tabs", panels: [...node.panels], activeIndex: node.activeIndex };
}

function splitMeta(
  node: SplitNode,
  children: DockNode[],
  sizes?: (number | null)[],
): SplitNode {
  const next: SplitNode = {
    type: "split",
    ...(node.id !== undefined ? { id: node.id } : {}),
    axis: node.axis,
    children,
    ...(sizes !== undefined ? { sizes } : {}),
  };
  return next;
}

export function nodeContainsPanel(node: DockNode, panelId: string): boolean {
  if (node.type === "tabs") return node.panels.includes(panelId);
  for (const child of node.children) {
    if (nodeContainsPanel(child, panelId)) return true;
  }
  return false;
}

export function findGroup(node: DockNode, panelId: string): TabGroupNode | null {
  if (node.type === "tabs") return node.panels.includes(panelId) ? node : null;
  for (const child of node.children) {
    const found = findGroup(child, panelId);
    if (found !== null) return found;
  }
  return null;
}

export function groupActivePanel(group: TabGroupNode): string | null {
  if (group.panels.length === 0) return null;
  const index = Math.min(
    Math.max(group.activeIndex ?? 0, 0),
    group.panels.length - 1,
  );
  return group.panels[index] ?? null;
}

export function allPanels(layout: DockAreaLayout): string[] {
  const panels: string[] = [];
  const walk = (node: DockNode) => {
    if (node.type === "tabs") {
      panels.push(...node.panels);
      return;
    }
    for (const child of node.children) walk(child);
  };
  walk(layout.center);
  return panels;
}

export function groupCount(layout: DockAreaLayout): number {
  let count = 0;
  const walk = (node: DockNode) => {
    if (node.type === "tabs") {
      count += 1;
      return;
    }
    for (const child of node.children) walk(child);
  };
  walk(layout.center);
  return count;
}

export function firstPanel(layout: DockAreaLayout): string | null {
  return allPanels(layout)[0] ?? null;
}

/** Path of child indices from the root to the group holding `panelId`. */
function findGroupPath(node: DockNode, panelId: string): number[] | null {
  if (node.type === "tabs") return node.panels.includes(panelId) ? [] : null;
  for (let i = 0; i < node.children.length; i += 1) {
    const inner = findGroupPath(node.children[i]!, panelId);
    if (inner !== null) return [i, ...inner];
  }
  return null;
}

function nodeAtPath(node: DockNode, path: number[]): DockNode | null {
  let current: DockNode | undefined = node;
  for (const index of path) {
    if (current === undefined || current.type !== "split") return null;
    current = current.children[index];
  }
  return current ?? null;
}

/** Replaces the node at `path` (or removes it when `replacement` is null), folding one-child splits. */
function replaceAt(
  node: DockNode,
  path: number[],
  replacement: DockNode | null,
): DockNode | null {
  if (path.length === 0) return replacement;
  if (node.type !== "split") return node;
  const [head, ...rest] = path;
  const child = node.children[head!];
  if (child === undefined) return node;
  const nextChild = replaceAt(child, rest, replacement);
  if (nextChild === child) return node;
  const sourceSizes = node.sizes ?? node.children.map(() => null);
  const children: DockNode[] = [];
  const sizes: (number | null)[] = [];
  node.children.forEach((item, index) => {
    if (index === head) {
      if (nextChild !== null) {
        children.push(nextChild);
        sizes.push(sourceSizes[index] ?? null);
      }
      return;
    }
    children.push(item);
    sizes.push(sourceSizes[index] ?? null);
  });
  if (children.length === 0) return null;
  if (children.length === 1) return children[0]!;
  return splitMeta(node, children, node.sizes !== undefined ? sizes : undefined);
}

function withRoot(layout: DockAreaLayout, center: DockNode): DockAreaLayout {
  return { ...layout, center };
}

function firstTabsPath(node: DockNode, prefix: number[] = []): number[] | null {
  if (node.type === "tabs") return prefix;
  for (let i = 0; i < node.children.length; i += 1) {
    const inner = firstTabsPath(node.children[i]!, [...prefix, i]);
    if (inner !== null) return inner;
  }
  return null;
}

/** Appends `newPanel` to the group holding `targetPanel` and displays it. */
export function insertTab(
  layout: DockAreaLayout,
  targetPanel: string,
  newPanel: string,
): DockAreaLayout {
  const target = findGroup(layout.center, targetPanel)
    ? targetPanel
    : firstPanel(layout);
  if (target === null || findGroup(layout.center, target) === null) return layout;
  const path = findGroupPath(layout.center, target);
  if (path === null) return layout;
  const group = nodeAtPath(layout.center, path);
  if (group === null || group.type !== "tabs") return layout;
  const panels = [...group.panels, newPanel];
  const next: TabGroupNode = {
    ...tabsMeta(group),
    panels,
    activeIndex: panels.length - 1,
  };
  const center = replaceAt(layout.center, path, next);
  return center === null ? layout : withRoot(layout, center);
}

/**
 * Splits the group holding `anchorPanel` into two panes, putting `newPanel`
 * beside it: `"right"` on a horizontal axis (after), `"down"` on a vertical
 * axis (below).
 */
export function splitPanel(
  layout: DockAreaLayout,
  anchorPanel: string,
  newPanel: string,
  direction: SplitDirection,
): DockAreaLayout {
  const axis = direction === "right" ? "horizontal" : "vertical";
  const newTabs: TabGroupNode = { type: "tabs", panels: [newPanel], activeIndex: 0 };

  const splitIn = (
    node: DockNode,
  ): { node: DockNode; done: boolean } => {
    if (node.type === "tabs") {
      if (!node.panels.includes(anchorPanel)) return { node, done: false };
      const split: SplitNode = {
        type: "split",
        axis,
        children: [node, newTabs],
      };
      return { node: split, done: true };
    }
    const index = node.children.findIndex((child) =>
      nodeContainsPanel(child, anchorPanel),
    );
    if (index < 0) return { node, done: false };
    if (node.axis === axis) {
      const children = [...node.children];
      children.splice(index + 1, 0, newTabs);
      let sizes: (number | null)[] | undefined;
      if (node.sizes !== undefined) {
        sizes = [...node.sizes];
        sizes.splice(index + 1, 0, null);
      }
      return { node: splitMeta(node, children, sizes), done: true };
    }
    const inner = splitIn(node.children[index]!);
    if (!inner.done) return { node, done: false };
    const children = [...node.children];
    children[index] = inner.node;
    const sizes = node.sizes !== undefined ? [...node.sizes] : undefined;
    return { node: splitMeta(node, children, sizes), done: true };
  };

  const result = splitIn(layout.center);
  if (!result.done) return layout;
  return withRoot(layout, result.node);
}

/** Removes `panelId`; returns null when no panels remain in the layout. */
export function removePanel(
  layout: DockAreaLayout,
  panelId: string,
): DockAreaLayout | null {
  const path = findGroupPath(layout.center, panelId);
  if (path === null) return layout;
  const group = nodeAtPath(layout.center, path);
  if (group === null || group.type !== "tabs") return layout;
  const index = group.panels.indexOf(panelId);
  const panels = group.panels.filter((panel) => panel !== panelId);
  if (panels.length === 0) {
    const center = replaceAt(layout.center, path, null);
    if (center === null || allPanelsInNode(center) === 0) return null;
    return withRoot(layout, center);
  }
  const active = Math.min(Math.max(group.activeIndex ?? 0, 0), group.panels.length - 1);
  let nextActive = active;
  if (index < active) nextActive = active - 1;
  else if (index === active) nextActive = Math.min(index, panels.length - 1);
  const updated: TabGroupNode = {
    ...tabsMeta(group),
    panels,
    activeIndex: nextActive,
  };
  const center = replaceAt(layout.center, path, updated);
  return center === null ? null : withRoot(layout, center);
}

function allPanelsInNode(node: DockNode): number {
  if (node.type === "tabs") return node.panels.length;
  let total = 0;
  for (const child of node.children) total += allPanelsInNode(child);
  return total;
}

/** The panel that becomes active in its group when `panelId` is removed. */
export function nextActiveAfterRemoval(
  layout: DockAreaLayout,
  panelId: string,
): string | null {
  const group = findGroup(layout.center, panelId);
  if (group === null) return null;
  if (group.panels.length <= 1) return null;
  const index = group.panels.indexOf(panelId);
  if (index < 0) return null;
  const remaining = group.panels.filter((panel) => panel !== panelId);
  const active = Math.min(Math.max(group.activeIndex ?? 0, 0), group.panels.length - 1);
  let nextIndex = active;
  if (index < active) nextIndex = active - 1;
  else if (index === active) nextIndex = Math.min(index, remaining.length - 1);
  return remaining[nextIndex] ?? null;
}

/** Shows `panelId` as its group's active tab. */
export function selectPanel(
  layout: DockAreaLayout,
  panelId: string,
): DockAreaLayout {
  const path = findGroupPath(layout.center, panelId);
  if (path === null) return layout;
  const group = nodeAtPath(layout.center, path);
  if (group === null || group.type !== "tabs") return layout;
  const index = group.panels.indexOf(panelId);
  if (index < 0 || (group.activeIndex ?? 0) === index) return layout;
  const updated: TabGroupNode = { ...tabsMeta(group), activeIndex: index };
  const center = replaceAt(layout.center, path, updated);
  return center === null ? layout : withRoot(layout, center);
}

export interface MergeResult {
  layout: DockAreaLayout;
  /** The closed pane's active panel, now active in the destination group. */
  activePanel: string | null;
}

/**
 * Merges the group holding `panelId` into its neighbor (the previous
 * sibling, else the next) and removes the closed group. No panel is
 * dropped: every tab keeps its place in the destination group, and the
 * closed group's active panel becomes the merged group's active tab.
 */
export function mergeGroupIntoNeighbor(
  layout: DockAreaLayout,
  panelId: string,
): MergeResult | null {
  const path = findGroupPath(layout.center, panelId);
  if (path === null || path.length === 0) return null;
  const target = nodeAtPath(layout.center, path);
  if (target === null || target.type !== "tabs" || target.panels.length === 0) {
    return null;
  }
  const parentPath = path.slice(0, -1);
  const childIndex = path[path.length - 1]!;
  const parent = nodeAtPath(layout.center, parentPath);
  if (parent === null || parent.type !== "split" || parent.children.length < 2) {
    return null;
  }
  const neighborIndex =
    childIndex > 0
      ? childIndex - 1
      : childIndex + 1 < parent.children.length
        ? childIndex + 1
        : -1;
  if (neighborIndex < 0) return null;
  const neighbor = parent.children[neighborIndex]!;
  const innerTabsPath = firstTabsPath(neighbor);
  if (innerTabsPath === null) return null;
  const fullNeighborPath = [...parentPath, neighborIndex, ...innerTabsPath];
  const destination = nodeAtPath(layout.center, fullNeighborPath);
  if (destination === null || destination.type !== "tabs") return null;

  const targetActive =
    groupActivePanel(target) ?? target.panels[target.panels.length - 1] ?? null;
  const baseLength = destination.panels.length;
  const targetActiveIndex =
    targetActive !== null ? target.panels.indexOf(targetActive) : 0;
  const merged: TabGroupNode = {
    ...tabsMeta(destination),
    panels: [...destination.panels, ...target.panels],
    activeIndex: baseLength + Math.max(targetActiveIndex, 0),
  };

  const withMerged = replaceAt(layout.center, fullNeighborPath, merged);
  if (withMerged === null) return null;
  // Remove the closed group from its parent (indices unchanged by the merge).
  const afterRemove = replaceAt(withMerged, path, null);
  if (afterRemove === null || allPanelsInNode(afterRemove) === 0) return null;
  return {
    layout: withRoot(layout, afterRemove),
    activePanel: targetActive,
  };
}

/** Rect estimates for each group's active panel, from the split weights. */
export function paneRects(layout: DockAreaLayout): { panel: string; rect: Rect }[] {
  const out: { panel: string; rect: Rect }[] = [];
  const walk = (node: DockNode, rect: Rect) => {
    if (node.type === "tabs") {
      const panel = groupActivePanel(node);
      if (panel !== null) out.push({ panel, rect });
      return;
    }
    const count = node.children.length;
    if (count === 0) return;
    const weights = node.children.map((_, index) => {
      const size = node.sizes?.[index];
      return typeof size === "number" && size > 0 ? size : 1;
    });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let offset = 0;
    node.children.forEach((child, index) => {
      const fraction = weights[index]! / total;
      const childRect: Rect =
        node.axis === "horizontal"
          ? {
              x: rect.x + rect.w * offset,
              y: rect.y,
              w: rect.w * fraction,
              h: rect.h,
            }
          : {
              x: rect.x,
              y: rect.y + rect.h * offset,
              w: rect.w,
              h: rect.h * fraction,
            };
      offset += fraction;
      walk(child, childRect);
    });
  };
  walk(layout.center, { x: 0, y: 0, w: 1, h: 1 });
  return out;
}

/** The active panel of the group in `direction` from `fromPanel`, if any. */
export function focusDirection(
  layout: DockAreaLayout,
  fromPanel: string,
  direction: PaneDirection,
): string | null {
  const rects = paneRects(layout);
  const from = rects.find((entry) => entry.panel === fromPanel);
  if (from === undefined) return null;
  const fromCx = from.rect.x + from.rect.w / 2;
  const fromCy = from.rect.y + from.rect.h / 2;
  let best: { panel: string; score: number } | null = null;
  for (const entry of rects) {
    if (entry.panel === fromPanel) continue;
    const cx = entry.rect.x + entry.rect.w / 2;
    const cy = entry.rect.y + entry.rect.h / 2;
    const dx = cx - fromCx;
    const dy = cy - fromCy;
    let primary: number;
    let secondary: number;
    switch (direction) {
      case "right":
        primary = dx;
        secondary = Math.abs(dy);
        break;
      case "left":
        primary = -dx;
        secondary = Math.abs(dy);
        break;
      case "down":
        primary = dy;
        secondary = Math.abs(dx);
        break;
      default:
        primary = -dy;
        secondary = Math.abs(dx);
        break;
    }
    if (primary <= 0.001) continue;
    const score = primary + secondary * 2;
    if (best === null || score < best.score) {
      best = { panel: entry.panel, score };
    }
  }
  return best?.panel ?? null;
}
