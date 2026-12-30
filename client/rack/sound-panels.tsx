import type { ProjectTrack } from '../../shared/project.js';
import { DEFAULT_TB303, TB303_WAVES } from '../../shared/tb303-settings.js';
import type { Tb303Settings } from '../../shared/tb303-settings.js';
import { BackToAutomation, hasFilterLanes, TAKE_OVER_HINT } from '../automation-lanes.js';
import type { Lanes } from '../automation-lanes.js';
import { Knob } from '../knob.js';
import { RackGroup, RackOption } from './rack-group.js';

const percent = (value: number) => String(Math.round(value * 100));

const TB303_GROUPS = [
  { label: 'Oscillator', knobs: [['tuning', 'Tuning', -1]] },
  {
    label: 'Filter',
    knobs: [
      ['cutoff', 'Cutoff', 0],
      ['resonance', 'Resonance', 0],
      ['envMod', 'Env mod', 0],
      ['decay', 'Decay', 0],
    ],
  },
  { label: 'Accent', knobs: [['accent', 'Accent', 0]] },
] as const;

/** The panel of the TB-303. Every knob but Tuning follows, takes over and records its lane. */
export function Tb303Panel({
  track,
  lanes,
  settings,
  change,
  commit,
}: {
  track: ProjectTrack;
  lanes: Lanes;
  settings: Tb303Settings;
  change: (settings: Tb303Settings) => void;
  commit: (settings: Tb303Settings) => void;
}) {
  return (
    <div className="rack-panel">
      {TB303_GROUPS.map(({ label, knobs }, group) => (
        <RackGroup key={label} label={label} columns={knobs.length + (group ? 0 : 1)}>
          {!group && (
            <RackOption
              label="Waveform"
              options={['Saw', 'Square']}
              value={TB303_WAVES.indexOf(settings.wave)}
              disabled={track.locked}
              change={(wave) => commit({ ...settings, wave: TB303_WAVES[wave] })}
            />
          )}
          {knobs.map(([key, name, min]) => {
            const preview = (value: number) => change({ ...settings, [key]: value });
            const save = (value: number) => commit({ ...settings, [key]: value });
            return (
              <Knob
                key={key}
                label={name}
                min={min}
                value={settings[key]}
                format={percent}
                brief
                initial={DEFAULT_TB303[key]}
                disabled={track.locked}
                {...(key === 'tuning'
                  ? { change: preview, commit: save }
                  : lanes.knob(track, key, preview, save))}
              />
            );
          })}
        </RackGroup>
      ))}
      <div className="rack-notes">
        <BackToAutomation track={track} lanes={lanes} />
        <p>
          {hasFilterLanes(track, lanes)
            ? TAKE_OVER_HINT
            : 'Use Accent and Slide on notes. Consecutive accents open the filter further.'}
        </p>
      </div>
    </div>
  );
}
