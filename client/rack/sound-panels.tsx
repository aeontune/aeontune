import { defaultArpeggio } from '../../shared/articulation.js';
import type { Arpeggio } from '../../shared/articulation.js';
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

/** The panel of the TB-303. Its Cutoff and Resonance knobs follow, take over and record lanes. */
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
                {...(key === 'cutoff' || key === 'resonance'
                  ? lanes.knob(track, key, preview, save)
                  : { change: preview, commit: save })}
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

const DIRECTIONS = ['up', 'down', 'up-down', 'random'] as const;
const DIVISIONS = [4, 8, 12, 16, 24, 32] as const;

/** The arpeggiator of Bright arp. Its settings last for the listening session. */
export function ArpeggioPanel({
  arp = defaultArpeggio,
  locked,
  change,
}: {
  arp: Arpeggio | undefined;
  locked: boolean;
  change: (arp: Arpeggio) => void;
}) {
  return (
    <div className="rack-panel">
      <RackGroup label="Arpeggiator" columns={4}>
        <RackOption
          label="Direction"
          options={['Up', 'Down', 'Up / down', 'Random']}
          value={DIRECTIONS.indexOf(arp.direction)}
          disabled={locked}
          change={(direction) => change({ ...arp, direction: DIRECTIONS[direction] })}
        />
        <RackOption
          label="Rate"
          options={['1/4', '1/8', '1/8 T', '1/16', '1/16 T', '1/32']}
          value={DIVISIONS.indexOf(arp.division)}
          disabled={locked}
          change={(division) => change({ ...arp, division: DIVISIONS[division] })}
        />
        <Knob
          label="Gate"
          min={0.1}
          step={0.05}
          value={arp.gate / 100}
          format={(value) => percent(value) + '%'}
          brief
          initial={defaultArpeggio.gate / 100}
          disabled={locked}
          change={(gate) => change({ ...arp, gate: Math.round(gate * 100) })}
        />
      </RackGroup>
      <RackGroup label="Range" columns={2}>
        <RackOption
          label="Octaves"
          options={['1', '2', '3']}
          value={arp.octaves - 1}
          disabled={locked}
          change={(octaves) => change({ ...arp, octaves: octaves + 1 })}
        />
      </RackGroup>
      <div className="rack-notes">
        <p>
          Hold notes or chords to arpeggiate them. These settings last for this session, and MIDI
          exports the original notes.
        </p>
      </div>
    </div>
  );
}
