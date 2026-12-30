/** A press that moves further than this, in pixels, is a drag and not a click. */
export const CLICK_SLOP = 5;
/** Milliseconds after the end of a drag in which the click of its release does nothing */
export const DRAG_CLICK_MS = 350;

export interface Point {
  x: number;
  y: number;
}

/**
 * Whether a click on a grid of notes is a press and a release on the same empty place. The click
 * that a browser sends after a note was dragged or stretched can land on the grid beside the
 * note, and a press that began on a note or moved away is not a click on the grid either.
 */
export function isGridClick(
  /** Where the press began on the empty grid, or undefined when it began on something else */
  press: Point | undefined,
  release: Point,
  /** Milliseconds since a drag of a note ended */
  sinceDrag: number,
): boolean {
  return (
    !!press &&
    sinceDrag >= DRAG_CLICK_MS &&
    Math.hypot(release.x - press.x, release.y - press.y) < CLICK_SLOP
  );
}
