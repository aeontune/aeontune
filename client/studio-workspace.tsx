import { useRef, useState } from 'react';
import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { Icon } from './icons.js';
import { ResizeEdge } from './resize-edge.js';
import { layoutRows, loadLayout, movePanel, PANELS, saveLayout } from './workspace-layout.js';
import type { Dock, PanelId, WorkspaceLayout } from './workspace-layout.js';
import { useWorkspaceSize } from './workspace-sizes.js';

interface Drop {
  id: PanelId;
  dock: Dock;
  before?: PanelId;
  zone: CSSProperties;
}

/**
 * The timeline with movable panels. Panels keep their place in the document and only change
 * grid cells, so moving one never remounts it or interrupts playback. Panels beside the timeline
 * share a width, and the instrument rack has a height of its own below it. Both follow a drag of
 * their edge.
 */
export function StudioWorkspace({
  timeline,
  panels,
}: {
  timeline: ReactNode;
  panels: Partial<Record<PanelId, { title: string; content: ReactNode }>>;
}) {
  const [layout, setLayout] = useState<WorkspaceLayout>(loadLayout);
  const [drop, setDrop] = useState<Drop>();
  const rackHeight = useWorkspaceSize('rackHeight');
  const sideWidth = useWorkspaceSize('sideWidth');
  const root = useRef<HTMLDivElement>(null);
  const elements = useRef(new Map<PanelId, HTMLElement>());
  const visible = layout.map(({ id }) => id).filter((id) => panels[id]);
  const { hasSide, timelineRows, rows, count } = layoutRows(layout, visible);

  function change(next: WorkspaceLayout) {
    setLayout(next);
    saveLayout(next);
  }

  function target(id: PanelId, x: number, y: number): Drop | undefined {
    const bounds = root.current?.getBoundingClientRect();
    if (!bounds) return;
    const top = Math.max(bounds.top, 0);
    const bottom = Math.min(bounds.bottom, window.innerHeight);
    const sideWidth = bounds.width * 0.32;
    const dock: Dock = x > bounds.right - sideWidth ? 'side' : 'bottom';
    const before = layout.find((item) => {
      const rect = item.id !== id && item.dock === dock && elements.current.get(item.id);
      if (!rect) return false;
      const { top, height } = rect.getBoundingClientRect();
      return y < top + height / 2;
    })?.id;
    const height = bottom - top;
    return {
      id,
      dock,
      before,
      zone:
        dock === 'side'
          ? { left: bounds.right - sideWidth, top, width: sideWidth, height }
          : {
              left: bounds.left,
              top: bottom - height * 0.32,
              width: bounds.width,
              height: height * 0.32,
            },
    };
  }

  function handle(id: PanelId) {
    const cancel = () => setDrop(undefined);
    return {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        setDrop(target(id, event.clientX, event.clientY));
      },
      onPointerUp() {
        if (drop?.id === id) change(movePanel(layout, id, drop.dock, drop.before));
        cancel();
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    };
  }

  return (
    <div
      ref={root}
      className="studio-workspace"
      data-side={hasSide || undefined}
      style={
        {
          '--rack-height': rackHeight + 'px',
          '--side-width': sideWidth + 'px',
          // The row after the last one takes the height that only the side dock needs.
          gridTemplateRows: hasSide ? `repeat(${count}, auto) 1fr` : undefined,
        } as CSSProperties
      }
    >
      <div className="workspace-timeline" style={{ gridRow: `1 / span ${timelineRows}` }}>
        {timeline}
      </div>
      {PANELS.map((id) => {
        const panel = panels[id];
        const placement = layout.find((item) => item.id === id);
        if (!panel || !placement) return null;
        const { dock, collapsed } = placement;
        const { row = 1, span = 1 } = rows.get(id) ?? {};
        const other: Dock = dock === 'side' ? 'bottom' : 'side';
        return (
          <section
            key={id}
            ref={(element) => {
              if (element) elements.current.set(id, element);
              else elements.current.delete(id);
            }}
            className="workspace-panel"
            aria-label={`${panel.title} panel`}
            data-panel={id}
            data-dock={dock}
            data-moving={drop?.id === id || undefined}
            style={{ gridRow: `${row} / span ${span}`, order: row }}
          >
            <header className="panel-bar workspace-panel-header">
              <span className="workspace-panel-grip" title="Drag to move" {...handle(id)}>
                <span aria-hidden="true">⠿</span> {panel.title}
              </span>
              <button
                type="button"
                className="icon-button dock-button"
                aria-label={`Dock ${panel.title} ${other === 'side' ? 'beside' : 'below'} the timeline`}
                title={other === 'side' ? 'Dock beside the timeline' : 'Dock below the timeline'}
                onClick={() => change(movePanel(layout, id, other))}
              >
                <Icon name={other} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-expanded={!collapsed}
                aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${panel.title}`}
                onClick={() =>
                  change(
                    layout.map((item) =>
                      item.id === id ? { ...item, collapsed: !collapsed } : item,
                    ),
                  )
                }
              >
                <Icon name={collapsed ? 'plus' : 'minus'} />
              </button>
            </header>
            <div className="workspace-panel-body" hidden={collapsed}>
              {panel.content}
            </div>
            {id === 'rack' && dock === 'bottom' && !collapsed && (
              <ResizeEdge
                name="rackHeight"
                label={`Height of ${panel.title}`}
                edge="bottom"
                target={() => root.current}
              />
            )}
            {dock === 'side' && (
              <ResizeEdge
                name="sideWidth"
                label="Width of the panels beside the timeline"
                edge="left"
                target={() => root.current}
              />
            )}
          </section>
        );
      })}
      {drop && <div className="workspace-drop-zone" style={drop.zone} aria-hidden="true" />}
    </div>
  );
}
