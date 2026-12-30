export const PANELS = ['editor', 'rack', 'mixer', 'lyrics'] as const;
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
  // Most songs have no words, so the lyrics wait as a title until they are opened.
  collapsed: id === 'lyrics',
}));

/** Panels of earlier versions. A saved layout may still name them. */
const RETIRED_PANELS = ['ai'];

// Panel positions belong to the browser, not to the project or the account.
const STORAGE_KEY = 'aeontune.workspace-layout.v1';
const SIZES_KEY = 'aeontune.workspace-sizes.v1';

/**
 * Damaged data falls back to the default. A panel that is newer than the layout takes its default
 * place before the panels that follow it, and a panel that no longer exists is left out.
 */
export function parseLayout(json: string | null): WorkspaceLayout {
  try {
    const value: unknown = JSON.parse(json ?? '');
    if (!Array.isArray(value) || !value.length) return DEFAULT_LAYOUT;
    const layout = value.flatMap((item: Partial<PanelPlacement> | null): PanelPlacement[] => {
      if (RETIRED_PANELS.includes(String(item?.id))) return [];
      const id = PANELS.find((panel) => panel === item?.id);
      if (!id || (item?.dock !== 'bottom' && item?.dock !== 'side')) throw new Error();
      return [{ id, dock: item.dock, collapsed: item.collapsed === true }];
    });
    if (new Set(layout.map(({ id }) => id)).size !== layout.length) return DEFAULT_LAYOUT;
    DEFAULT_LAYOUT.forEach((panel, order) => {
      if (layout.some(({ id }) => id === panel.id)) return;
      const later: readonly PanelId[] = PANELS.slice(order + 1);
      const before = layout.findIndex(({ id }) => later.includes(id));
      layout.splice(before < 0 ? layout.length : before, 0, panel);
    });
    return layout;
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

/**
 * Grid rows for the visible panels. The timeline and the bottom dock stack in the first column,
 * and the side dock stacks beside them. The last side panel reaches past the last row into a
 * spare one, so that a tall panel beside the timeline never pushes the bottom dock down.
 */
export function layoutRows(layout: WorkspaceLayout, visible: readonly PanelId[]) {
  const shown = layout.filter(({ id }) => visible.includes(id));
  const side = shown.filter(({ dock }) => dock === 'side');
  const bottom = shown.filter(({ dock }) => dock === 'bottom');
  const count = Math.max(side.length, bottom.length + 1);
  const timelineRows = count - bottom.length;
  const rows = new Map<PanelId, { row: number; span: number }>();
  side.forEach(({ id }, index) =>
    rows.set(id, { row: index + 1, span: index === side.length - 1 ? count - index + 1 : 1 }),
  );
  bottom.forEach(({ id }, index) => rows.set(id, { row: timelineRows + index + 1, span: 1 }));
  return { hasSide: side.length > 0, timelineRows, rows, count };
}

/** Sizes in CSS pixels that the user sets by dragging an edge */
export const SIZE_LIMITS = {
  /** Height of the instrument rack below the timeline */
  rackHeight: { min: 180, max: 720, initial: 340 },
  /** Width of the panels beside the timeline */
  sideWidth: { min: 320, max: 760, initial: 440 },
  /** Width of the assistant sidebar */
  assistantWidth: { min: 280, max: 640, initial: 360 },
} as const;
export type SizeName = keyof typeof SIZE_LIMITS;

/** Sizes, the assistant sidebar and folded instruments, which this browser remembers */
export interface WorkspaceSizes extends Readonly<Record<SizeName, number>> {
  readonly assistantOpen: boolean;
  /** IDs of the tracks whose instrument shows only its header */
  readonly folded: readonly string[];
}

export const DEFAULT_SIZES: WorkspaceSizes = {
  rackHeight: SIZE_LIMITS.rackHeight.initial,
  sideWidth: SIZE_LIMITS.sideWidth.initial,
  assistantWidth: SIZE_LIMITS.assistantWidth.initial,
  assistantOpen: false,
  folded: [],
};

/** The folded instruments of the tracks that were folded last */
const MAX_FOLDED = 64;

export function limitSize(name: SizeName, value: unknown) {
  const { min, max, initial } = SIZE_LIMITS[name];
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.min(max, Math.max(min, value)))
    : initial;
}

/** Damaged values fall back to their defaults one by one. */
export function parseSizes(json: string | null): WorkspaceSizes {
  try {
    const value = JSON.parse(json ?? '') as Partial<Record<keyof WorkspaceSizes, unknown>> | null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return DEFAULT_SIZES;
    const folded = Array.isArray(value.folded)
      ? value.folded.filter(
          (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200,
        )
      : [];
    return {
      rackHeight: limitSize('rackHeight', value.rackHeight),
      sideWidth: limitSize('sideWidth', value.sideWidth),
      assistantWidth: limitSize('assistantWidth', value.assistantWidth),
      assistantOpen: value.assistantOpen === true,
      folded: [...new Set(folded)].slice(-MAX_FOLDED),
    };
  } catch {
    return DEFAULT_SIZES;
  }
}

/** Fold or unfold the instrument of a track. */
export function foldInstrument(folded: readonly string[], trackId: string, fold: boolean) {
  const rest = folded.filter((id) => id !== trackId);
  return (fold ? [...rest, trackId] : rest).slice(-MAX_FOLDED);
}

export function loadSizes(): WorkspaceSizes {
  try {
    return parseSizes(localStorage.getItem(SIZES_KEY));
  } catch {
    return DEFAULT_SIZES;
  }
}

export function saveSizes(sizes: WorkspaceSizes) {
  try {
    localStorage.setItem(SIZES_KEY, JSON.stringify(sizes));
  } catch {
    // Storage can be blocked or full. The sizes still apply to this visit.
  }
}
