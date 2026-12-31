import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, Ref } from 'react';
import { createPortal } from 'react-dom';

/** A choice of a dropdown */
export interface DropdownOption<T extends string | number> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
  /** Choices of the same group follow each other under its name */
  readonly group?: string;
  /** Shows a dot, for a choice that has something in it */
  readonly marked?: boolean;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Room between the list and the edge of the window, and between the list and its button */
const MARGIN = 4;
const GAP = 2;

/**
 * Where the list of a dropdown opens: below its button, or above it where there is more room, at
 * least as wide as the button and inside the window. A list that is longer than its room scrolls.
 */
export function placeList(
  button: Box,
  list: { width: number; height: number },
  view: { width: number; height: number },
) {
  const below = view.height - (button.top + button.height) - GAP - MARGIN;
  const above = button.top - GAP - MARGIN;
  const down = list.height <= below || below >= above;
  const maxHeight = Math.max(0, down ? below : above);
  const height = Math.min(list.height, maxHeight);
  const width = Math.max(list.width, button.width);
  return {
    left: Math.max(MARGIN, Math.min(button.left, view.width - MARGIN - width)),
    top: down ? button.top + button.height + GAP : button.top - GAP - height,
    minWidth: button.width,
    maxHeight,
  };
}

/**
 * The next choice whose name starts with the typed text, from the one after `from` and around.
 * A repeated letter steps through the choices that start with it.
 */
export function typedChoice(
  options: readonly { label: string; disabled?: boolean }[],
  from: number,
  text: string,
) {
  const typed = text.toLowerCase();
  const repeated = typed.length > 1 && [...typed].every((letter) => letter === typed[0]);
  const start = repeated ? typed[0] : typed;
  // One letter moves on from the current choice. A word may stay on it.
  const first = start.length === 1 ? from + 1 : from;
  const count = options.length;
  for (let step = 0; step < count; step++) {
    const index = (((first + step) % count) + count) % count;
    const option = options[index];
    if (!option.disabled && option.label.toLowerCase().startsWith(start)) return index;
  }
  return -1;
}

/**
 * A menu of choices in the look of the studio, in place of the menu of the system: a button with
 * the current choice, and a list of radio buttons that opens over the page. The arrow keys move
 * through the list, Enter, Space or a click chooses, and Escape leaves the choice as it was.
 *
 * With `value` the choice belongs to the caller. With `name` alone it belongs to a form, which
 * reads it from a hidden field.
 */
export function Dropdown<T extends string | number>({
  label,
  options,
  value,
  defaultValue,
  name,
  placeholder,
  disabled,
  className,
  title,
  style,
  autoFocus,
  ref,
  onChange,
}: {
  /** The name of the menu where no label around it gives one */
  label?: string;
  options: readonly DropdownOption<T>[];
  value?: T;
  defaultValue?: T;
  name?: string;
  /** What the button shows when no choice matches the value */
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  title?: string;
  style?: CSSProperties;
  autoFocus?: boolean;
  /** The button of the menu */
  ref?: Ref<HTMLButtonElement>;
  onChange?: (value: T) => void;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState(defaultValue ?? options[0]?.value);
  const current = value === undefined ? own : value;
  // The place of the list in the page, while it is open
  const [host, setHost] = useState<HTMLElement>();
  const [pending, setPending] = useState(current);
  // The arrow keys move through radio buttons with a click of their own, which is not a choice.
  const byKey = useRef(false);
  const typed = useRef({ text: '', at: 0 });
  const chosen = options.find((option) => option.value === current);

  function open() {
    if (disabled || !button.current) return;
    setPending(current);
    // A modal dialog makes the rest of the page inert, so its menus open inside it.
    setHost(button.current.closest('dialog') ?? document.body);
  }

  function close(refocus = true) {
    setHost(undefined);
    if (refocus) button.current?.focus({ preventScroll: true });
  }

  function choose(next: T) {
    close();
    if (next === current) return;
    if (value === undefined) setOwn(next);
    onChange?.(next);
  }

  useLayoutEffect(() => {
    const element = list.current;
    const anchor = button.current;
    if (!host || !element || !anchor) return;
    // The top layer keeps the list above the panels, and no scrolling box cuts it.
    if (!element.matches(':popover-open')) element.showPopover();
    element.style.maxHeight = 'none';
    const place = placeList(
      anchor.getBoundingClientRect(),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    Object.assign(element.style, {
      left: `${place.left}px`,
      top: `${place.top}px`,
      minWidth: `${place.minWidth}px`,
      maxHeight: `${place.maxHeight}px`,
    });
    const radios = [...element.querySelectorAll<HTMLInputElement>('input:not(:disabled)')];
    (radios.find((radio) => radio.checked) ?? radios[0])?.focus({ preventScroll: true });
    element.querySelector('input:checked')?.closest('label')?.scrollIntoView({ block: 'nearest' });
  }, [host]);

  useEffect(() => {
    if (!host) return;
    const outside = (event: Event) => {
      const target = event.target as Node | null;
      if (list.current?.contains(target) || button.current?.contains(target)) return;
      setHost(undefined);
    };
    const away = () => setHost(undefined);
    // The list stays where it opened, so it closes when the page moves under it.
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', outside, true);
    window.addEventListener('resize', away);
    window.addEventListener('blur', away);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', away);
      window.removeEventListener('blur', away);
    };
  }, [host]);

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    const at = options.findIndex((option) => option.value === pending);
    const enabled = options.filter((option) => !option.disabled);
    const go = (option: DropdownOption<T> | undefined) => {
      if (!option) return;
      event.preventDefault();
      setPending(option.value);
      const radio = list.current?.querySelectorAll('input')[options.indexOf(option)];
      radio?.focus();
    };
    if (event.key.startsWith('Arrow')) {
      byKey.current = true;
      // A list has no sides, and the radio buttons do the rest.
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
    } else if (event.key === 'Home') go(enabled[0]);
    else if (event.key === 'End') go(enabled[enabled.length - 1]);
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (options[at] && !options[at].disabled) choose(options[at].value);
      else close();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      close();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = event.timeStamp;
      const text = now - typed.current.at < 700 ? typed.current.text + event.key : event.key;
      typed.current = { text, at: now };
      go(options[typedChoice(options, at, text)]);
    }
  }

  return (
    <>
      <button
        ref={(element) => {
          button.current = element;
          if (typeof ref === 'function') ref(element);
          else if (ref) ref.current = element;
        }}
        type="button"
        role="combobox"
        className={className ? `dropdown ${className}` : 'dropdown'}
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={!!host}
        aria-controls={host ? id : undefined}
        title={title}
        style={style}
        disabled={disabled}
        autoFocus={autoFocus}
        data-value={current}
        onClick={() => (host ? close() : open())}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          open();
        }}
      >
        <span>{chosen?.label ?? placeholder ?? ''}</span>
      </button>
      {name && <input type="hidden" name={name} value={current ?? ''} />}
      {host &&
        createPortal(
          <div
            ref={list}
            id={id}
            className="dropdown-list"
            role="radiogroup"
            aria-label={label}
            popover="manual"
            onKeyDown={keys}
            onKeyUp={() => (byKey.current = false)}
            // The list is drawn elsewhere in the page but stays a child here for React, so what
            // happens in it stops here and reaches no label, form or panel around the button.
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {options.map((option, index) => (
              <Fragment key={option.value}>
                {option.group && option.group !== options[index - 1]?.group && (
                  <div className="dropdown-group">{option.group}</div>
                )}
                <label
                  className="dropdown-option"
                  data-disabled={option.disabled || undefined}
                  data-marked={option.marked || undefined}
                >
                  <input
                    type="radio"
                    name={id}
                    value={option.value}
                    checked={option.value === pending}
                    disabled={option.disabled}
                    onChange={() => setPending(option.value)}
                    onClick={() => {
                      if (!byKey.current) choose(option.value);
                    }}
                  />
                  <span>{option.label}</span>
                </label>
              </Fragment>
            ))}
          </div>,
          host,
        )}
    </>
  );
}
