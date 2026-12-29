import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';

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
  value,
  disabled,
  change,
}: {
  label: string;
  options: readonly string[];
  /** The position, from 0 */
  value: number;
  disabled?: boolean;
  change: (value: number) => void;
}) {
  if (options.length === 2)
    return (
      <div className="rack-option rack-switch">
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
    <label className="rack-option rack-select">
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => change(Number(event.target.value))}
      >
        {options.map((name, index) => (
          <option key={index} value={index}>
            {name}
          </option>
        ))}
      </select>
      <span>{label}</span>
    </label>
  );
}
