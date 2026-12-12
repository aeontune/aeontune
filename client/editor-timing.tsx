import { useState } from 'react';
import { barPosition } from './editor-controls.js';

export function ticksAtPosition(position: string, ppq: number): number {
  const match = /^(\d+)\.([1-4])(?:\+(\d+))?$/.exec(position.trim());
  if (!match) return NaN;
  const bar = Number(match[1]);
  const beat = Number(match[2]);
  const offset = Number(match[3] ?? 0);
  const ticks = ((bar - 1) * 4 + beat - 1) * ppq + offset;
  return bar > 0 && offset < ppq && Number.isSafeInteger(ticks) ? ticks : NaN;
}

export function useEditorTiming(start: number, duration: number, ppq: number) {
  const [exact, setExact] = useState(false);
  const [position, setPosition] = useState(barPosition(start, ppq));
  const [length, setLength] = useState(String(duration / ppq));
  const startTick =
    position.trim() === '' ? NaN : exact ? Number(position) : ticksAtPosition(position, ppq);
  const durationTicks =
    length.trim() === '' ? NaN : exact ? Number(length) : Math.round(Number(length) * ppq);

  function switchUnits() {
    setPosition(
      Number.isSafeInteger(startTick)
        ? exact
          ? barPosition(startTick, ppq)
          : String(startTick)
        : '',
    );
    setLength(
      Number.isSafeInteger(durationTicks)
        ? String(exact ? durationTicks / ppq : durationTicks)
        : '',
    );
    setExact(!exact);
  }

  return {
    exact,
    position,
    length,
    startTick,
    durationTicks,
    setPosition,
    setLength,
    switchUnits,
    setStartTicks: (ticks: number) => setPosition(exact ? String(ticks) : barPosition(ticks, ppq)),
    setDurationTicks: (ticks: number) => setLength(String(exact ? ticks : ticks / ppq)),
    ppq,
  };
}

export function TimingFields({
  timing,
  limit,
  note = false,
  disabled = false,
}: {
  timing: ReturnType<typeof useEditorTiming>;
  limit: number;
  note?: boolean;
  disabled?: boolean;
}) {
  const { exact, position, length, ppq } = timing;
  return (
    <div className="editor-timing">
      <div className="fields">
        <label>
          {exact ? 'Start tick' : 'Start (bar.beat)'}
          <input
            type={exact ? 'number' : 'text'}
            disabled={disabled}
            placeholder={exact ? undefined : '1.1'}
            min={exact ? 0 : undefined}
            max={exact ? limit - 1 : undefined}
            pattern={exact ? undefined : '\\s*[0-9]+\\.[1-4](?:\\+[0-9]+)?\\s*'}
            title={exact ? undefined : 'Enter a bar and beat, for example 2.3 or 2.3+120.'}
            required
            value={position}
            onChange={(event) => timing.setPosition(event.target.value)}
          />
        </label>
        <label>
          {exact ? 'Duration (ticks)' : 'Length (beats)'}
          <input
            type="number"
            disabled={disabled}
            step={exact ? 1 : 'any'}
            min={exact ? 1 : 1 / ppq}
            max={exact ? limit : limit / ppq}
            required
            value={length}
            onChange={(event) => timing.setLength(event.target.value)}
          />
        </label>
        {note && !disabled && (
          <label>
            Note length preset
            <select
              value=""
              onChange={(event) => timing.setDurationTicks(Number(event.target.value))}
            >
              <option value="" disabled>
                Choose a note length
              </option>
              {[
                ['Sixteenth', ppq / 4],
                ['Eighth', ppq / 2],
                ['Quarter', ppq],
                ['Half', ppq * 2],
                ['Whole', ppq * 4],
              ].map(([label, ticks]) => (
                <option key={label} value={ticks} disabled={Number(ticks) > limit}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <button className="editor-secondary" type="button" onClick={timing.switchUnits}>
        {exact ? 'Use bars and beats' : 'Use exact ticks'}
      </button>
    </div>
  );
}
