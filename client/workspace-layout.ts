export const PANELS = ['ai', 'editor', 'mixer'] as const;
export type PanelId = (typeof PANELS)[number];
export type Dock = 'bottom' | 'side';
export interface PanelPlacement {
  id: PanelId;
  dock: Dock;
  collapsed: boolean;
}
export type WorkspaceLayout = readonly PanelPlacement[];

export const DEFAULT_LAYOUT: WorkspaceLayout = PANELS.map((id) => ({
  id,
  dock: 'bottom',
  collapsed: false,
}));

// Panel positions belong to the browser, not to the project or the account.
const STORAGE_KEY = 'aeontune.workspace-layout.v1';

/** Damaged data falls back to the default. A panel that is newer than the layout comes first. */
export function parseLayout(json: string | null): WorkspaceLayout {
  try {
    const value: unknown = JSON.parse(json ?? '');
    if (!Array.isArray(value) || !value.length) return DEFAULT_LAYOUT;
    const layout = value.map((item: Partial<PanelPlacement> | null): PanelPlacement => {
      const id = PANELS.find((panel) => panel === item?.id);
      if (!id || (item?.dock !== 'bottom' && item?.dock !== 'side')) throw new Error();
      return { id, dock: item.dock, collapsed: item.collapsed === true };
    });
    const known = new Set(layout.map(({ id }) => id));
    if (known.size !== layout.length) return DEFAULT_LAYOUT;
    return [...DEFAULT_LAYOUT.filter(({ id }) => !known.has(id)), ...layout];
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function loadLayout(): WorkspaceLayout {
  try {
    return parseLayout(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function saveLayout(layout: WorkspaceLayout) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Storage can be blocked or full. The layout still applies to this visit.
  }
}

/** Move a panel to a dock, before another panel or last. */
export function movePanel(
  layout: WorkspaceLayout,
  id: PanelId,
  dock: Dock,
  before?: PanelId,
): WorkspaceLayout {
  const panel = layout.find((item) => item.id === id);
  if (!panel) return layout;
  const rest = layout.filter((item) => item.id !== id);
  const index = rest.findIndex((item) => item.id === before);
  rest.splice(index < 0 ? rest.length : index, 0, { ...panel, dock });
  return rest;
}

/** Grid rows for the visible panels. The timeline spans every row of the side dock. */
export function layoutRows(layout: WorkspaceLayout, visible: readonly PanelId[]) {
  const shown = layout.filter(({ id }) => visible.includes(id));
  const side = shown.filter(({ dock }) => dock === 'side');
  const bottom = shown.filter(({ dock }) => dock === 'bottom');
  const timelineRows = Math.max(1, side.length);
  const rows = new Map<PanelId, number>();
  side.forEach(({ id }, index) => rows.set(id, index + 1));
  bottom.forEach(({ id }, index) => rows.set(id, timelineRows + index + 1));
  return { hasSide: side.length > 0, timelineRows, rows };
}
