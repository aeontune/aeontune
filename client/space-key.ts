/** Fields that write a space, and menus that choose with it */
const WRITES =
  'input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=color], [type=file]), textarea, select, [contenteditable]:not([contenteditable=false]), .dropdown-list, dialog, [role=dialog], [role=menu]';
/** Controls that a keyboard user presses with the space bar */
const CONTROLS =
  'button, a[href], input, summary, [role=button], [role=slider], [role=combobox], [role=checkbox], [role=radio], [role=tab], [role=gridcell], [tabindex]:not([tabindex="-1"])';

type Target = Pick<Element, 'closest'>;

/**
 * Whether the element that has the focus keeps the space bar for itself, so that it does not
 * start or pause playback: a field that writes it, an open menu, or a control that the keyboard
 * moved to. A control that was clicked gives the space bar to the transport.
 */
export function keepsSpace(target: Target | null): boolean {
  if (!target || typeof target.closest !== 'function') return false;
  if (target.closest(WRITES)) return true;
  return !!target.closest(CONTROLS)?.matches(':focus-visible');
}

type SpaceEvent = Pick<
  KeyboardEvent,
  'key' | 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented'
> & { target: unknown };

/** Whether a key press is the plain space bar that starts and pauses playback */
export function isTransportSpace(event: SpaceEvent): boolean {
  return (
    (event.code === 'Space' || event.key === ' ') &&
    !event.repeat &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.defaultPrevented &&
    !keepsSpace(event.target as Target | null)
  );
}
