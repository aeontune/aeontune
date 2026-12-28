import { DEFAULT_TRACK_FILTER } from '../shared/project.js';
import type { ProjectTrack, TrackFilter } from '../shared/project.js';
import {
  cutoffPosition,
  filterFrequency,
  MAX_CUTOFF_HZ,
  MAX_RESONANCE_DB,
  MIN_CUTOFF_HZ,
} from './filter-values.js';

function FilterNumber({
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

export function FilterControls({
  track,
  change,
}: {
  track: ProjectTrack;
  change: (filter: TrackFilter) => void;
}) {
  const automated = !!(track.automation?.cutoff?.length || track.automation?.resonance?.length);
  const legacy = automated && !track.filter;
  const filter = track.filter ?? { ...DEFAULT_TRACK_FILTER, enabled: legacy };
  return (
    <details>
      <summary>Filter</summary>
      <fieldset className="mixer-filter" aria-label="Channel filter" disabled={track.locked}>
        <label className="mixer-filter-switch">
          <input
            type="checkbox"
            checked={filter.enabled}
            onChange={(event) => change({ ...filter, enabled: event.target.checked })}
          />
          Filter enabled
        </label>
        <label>
          Mode
          <select
            value={filter.mode}
            onChange={(event) =>
              change({
                ...filter,
                mode: event.target.value === 'highpass' ? 'highpass' : 'lowpass',
              })
            }
          >
            <option value="lowpass">Low-pass</option>
            <option value="highpass">High-pass</option>
          </select>
        </label>
        <FilterNumber
          label="Cutoff (Hz)"
          value={Math.round(filterFrequency(filter.cutoff))}
          min={MIN_CUTOFF_HZ}
          max={MAX_CUTOFF_HZ}
          change={(hz) => change({ ...filter, cutoff: cutoffPosition(hz) })}
        />
        <FilterNumber
          label="Resonance (dB)"
          value={Math.round(filter.resonance * MAX_RESONANCE_DB)}
          min={0}
          max={MAX_RESONANCE_DB}
          change={(db) => change({ ...filter, resonance: db / MAX_RESONANCE_DB })}
        />
        {legacy && <small>Editing switches the voice filter to a channel filter.</small>}
        {automated && !legacy && <small>Recorded automation overrides base values.</small>}
      </fieldset>
    </details>
  );
}
