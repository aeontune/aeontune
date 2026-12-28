import { DEFAULT_TRACK_FILTER } from '../shared/project.js';
import type { ProjectTrack, TrackFilter } from '../shared/project.js';
import { BackToAutomation, hasFilterLanes, TAKE_OVER_HINT } from './automation-lanes.js';
import type { Lanes } from './automation-lanes.js';
import { formatCutoff, formatResonance, openCutoff, withMode } from './filter-values.js';
import { Knob } from './knob.js';

export function FilterControls({
  track,
  filter: saved,
  lanes,
  preview,
  change,
}: {
  track: ProjectTrack;
  filter: TrackFilter | undefined;
  lanes: Lanes;
  preview: (filter: TrackFilter) => void;
  change: (filter: TrackFilter) => void;
}) {
  // The lanes of a TB-303 turn its own knobs.
  const own = track.presetId !== 'acid';
  // A track with automation and no saved filter plays through a filter in each voice.
  const voiced = own && !!(track.automation?.cutoff?.length || track.automation?.resonance?.length);
  const filter = saved ?? { ...DEFAULT_TRACK_FILTER, enabled: voiced };

  function knob(parameter: 'cutoff' | 'resonance') {
    // Turning a knob of a filter that is off switches it on.
    const turned = (value: number) => ({ ...filter, enabled: true, [parameter]: value });
    const show = (value: number) => preview(turned(value));
    const save = (value: number) => change(turned(value));
    return own ? lanes.knob(track, parameter, show, save) : { change: show, commit: save };
  }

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
              change(withMode(filter, event.target.value === 'highpass' ? 'highpass' : 'lowpass'))
            }
          >
            <option value="lowpass">Low-pass</option>
            <option value="highpass">High-pass</option>
          </select>
        </label>
        <div className="knobs">
          <Knob
            label="Cutoff"
            value={filter.cutoff}
            format={formatCutoff}
            initial={openCutoff(filter.mode)}
            disabled={track.locked}
            {...knob('cutoff')}
          />
          <Knob
            label="Resonance"
            value={filter.resonance}
            format={formatResonance}
            initial={0}
            disabled={track.locked}
            {...knob('resonance')}
          />
        </div>
        {own && <BackToAutomation track={track} lanes={lanes} />}
        {own && hasFilterLanes(track, lanes) && <small>{TAKE_OVER_HINT}</small>}
      </fieldset>
    </details>
  );
}
