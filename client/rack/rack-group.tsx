import { useId } from 'react';
import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import { Dropdown } from '../dropdown.js';
import { useFollowed } from '../knob.js';
import type { Knob } from '../knob.js';

/** A labelled section of an instrument panel, with its controls in a grid of equal cells */
export function RackGroup({
  label,
  columns,
  children,
}: {
  label: string;
  /** Cells in a row where the panel has room for them */
  columns: number;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div
      className="rack-group"
      role="group"
      aria-labelledby={id}
      style={{ '--columns': columns } as CSSProperties}
    >
      <h5 id={id} className="rack-group-label">
        {label}
      </h5>
      <div className="rack-controls">{children}</div>
    </div>
  );
}

/** A control with positions: a switch for two of them, a select for more */
export function RackOption({
  label,
  options,
  value: own,
  disabled,
  lane,
  change: save,
}: {
  label: string;
  options: readonly string[];
  /** The position, from 0 */
  value: number;
  disabled?: boolean;
  /** For a control that follows a lane: how it is turned, with positions from 0 to 1 as a knob */
  lane?: Pick<
    ComponentProps<typeof Knob>,
    'automation' | 'follow' | 'moving' | 'change' | 'commit'
  >;
  /** Without a lane */
  change?: (value: number) => void;
}) {
  const steps = options.length - 1;
  const followed = useFollowed(lane?.follow, lane?.moving);
  const value = followed === undefined ? own : Math.round(followed * steps);
  function change(next: number) {
    // One press is a whole turn of a knob.
    lane?.change(next / steps);
    lane?.commit?.(next / steps);
    save?.(next);
  }
  if (options.length === 2)
    return (
      <div className="rack-option rack-switch" data-automation={lane?.automation}>
        <button
          type="button"
          role="switch"
          aria-label={label}
          aria-checked={value === 1}
          title={`${label}: ${options[value]}`}
          disabled={disabled}
          onClick={() => change(value === 1 ? 0 : 1)}
        >
          <span className="rack-switch-lamp" aria-hidden="true" />
          {options[value]}
        </button>
        <span aria-hidden="true">{label}</span>
      </div>
    );
  return (
    <label className="rack-option rack-select" data-automation={lane?.automation}>
      <Dropdown
        value={value}
        disabled={disabled}
        options={options.map((name, index) => ({ value: index, label: name }))}
        onChange={change}
      />
      <span>{label}</span>
    </label>
  );
}
