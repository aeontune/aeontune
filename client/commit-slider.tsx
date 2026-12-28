import { useEffect, useRef } from 'react';

/** A slider that previews while it moves and commits once when released. */
export function CommitSlider({
  value,
  min,
  step = 0.01,
  disabled,
  label,
  valueText,
  change,
  commit,
}: {
  value: number;
  min: number;
  step?: number;
  disabled?: boolean;
  label?: string;
  valueText?: string;
  change: (value: number) => void;
  commit: (value: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  useEffect(() => {
    // React's onChange follows the native input event. The native change event marks the release.
    const element = input.current;
    const release = () => element && latest.current(element.valueAsNumber);
    element?.addEventListener('change', release);
    return () => element?.removeEventListener('change', release);
  }, []);
  return (
    <input
      ref={input}
      type="range"
      min={min}
      max={1}
      step={step}
      value={value}
      disabled={disabled}
      aria-label={label}
      aria-valuetext={valueText}
      onChange={(event) => change(event.target.valueAsNumber)}
    />
  );
}
