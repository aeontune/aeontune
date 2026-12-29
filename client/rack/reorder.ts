/** A module of the rack on the screen */
export interface ModuleBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Whether the modules stand in a row or in a column */
export function rackAxis(boxes: readonly ModuleBox[]): 'x' | 'y' {
  if (boxes.length < 2) return 'x';
  const [first, last] = [boxes[0], boxes[boxes.length - 1]];
  return Math.abs(last.left - first.left) >= Math.abs(last.top - first.top) ? 'x' : 'y';
}

/**
 * The place that a dragged module takes when it is dropped at a point: before the first other
 * module whose middle the pointer has not passed. Counted in the order without the dragged module,
 * which is the place that `move-track` expects.
 */
export function dropPlace(
  boxes: readonly ModuleBox[],
  dragged: number,
  point: { x: number; y: number },
) {
  const axis = rackAxis(boxes);
  const others = boxes.filter((_, index) => index !== dragged);
  const before = others.findIndex((box) =>
    axis === 'x' ? point.x < box.left + box.width / 2 : point.y < box.top + box.height / 2,
  );
  return before < 0 ? others.length : before;
}
