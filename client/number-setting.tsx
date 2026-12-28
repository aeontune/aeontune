export function NumberSetting({
  label,
  value,
  min,
  max,
  change,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  change: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        key={value}
        type="number"
        min={min}
        max={max}
        defaultValue={value}
        onBlur={({ currentTarget: input }) => {
          if (!Number.isFinite(input.valueAsNumber) || !input.validity.valid) {
            input.value = String(value);
            return;
          }
          if (input.valueAsNumber !== value) change(input.valueAsNumber);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}
