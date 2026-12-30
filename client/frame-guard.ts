/**
 * Whether another page shows this one in a frame. GitHub Pages sends no header of ours and a meta
 * element cannot carry frame-ancestors, so the app checks it itself.
 */
export function framed(view: { self: unknown; top: unknown } = window) {
  return view.self !== view.top;
}
