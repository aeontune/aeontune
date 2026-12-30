/** A module of the rack on the screen */
export interface ModuleBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The modules that stand side by side, as indexes in the order of the rack */
function rows(boxes: readonly ModuleBox[]) {
  const found: { bottom: number; modules: number[] }[] = [];
  let top = 0;
  boxes.forEach((box, index) => {
    // Modules of one row start at the same height, also when one of them is folded.
    if (!found.length || Math.abs(box.top - top) >= 1)
      found.push({ bottom: -Infinity, modules: [] });
    const row = found[found.length - 1];
    row.modules.push(index);
    row.bottom = Math.max(row.bottom, box.top + box.height);
    top = box.top;
  });
  return found;
}

/**
 * The place that a dragged module takes when it is dropped at a point. The modules stand in rows
 * that wrap, in one row or in a column. The pointer picks the row that it has not passed, and in a
 * row the first module whose middle it has not passed. A module that is alone in its row is
 * passed at half its height. Counted in the order without the dragged module, which is the place
 * that `move-track` expects.
 */
export function dropPlace(
  boxes: readonly ModuleBox[],
  dragged: number,
  point: { x: number; y: number },
) {
  const all = rows(boxes);
  const row = all.find(({ bottom }) => point.y < bottom) ?? all[all.length - 1];
  if (!row) return 0;
  const passed = (index: number) => {
    const box = boxes[index];
    return row.modules.length > 1
      ? point.x >= box.left + box.width / 2
      : point.y >= box.top + box.height / 2;
  };
  const before = row.modules.find((index) => !passed(index));
  const place = before ?? row.modules[row.modules.length - 1] + 1;
  return place - (dragged < place ? 1 : 0);
}
