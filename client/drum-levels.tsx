import { useMemo } from 'react';
import { DRUM_SETTINGS } from '../shared/drum-shapes.js';
import type { DrumControl, DrumShapes } from '../shared/drum-shapes.js';
import { patternBank } from '../shared/pattern-workflow.js';
import { MAX_DRUM_LEVEL } from '../shared/project.js';
import type { DrumLevels, Project, ProjectTrack } from '../shared/project.js';
import { drumControls, drumRows, drumSound, isHat, trackKit } from './drum-kit.js';
import { DRUM_KNOBS } from './drum-knobs.js';
import { Knob } from './knob.js';
import { formatDecibels } from './level-meter.js';
import { RackGroup } from './rack/rack-group.js';

const format = (value: number) => formatDecibels(value * MAX_DRUM_LEVEL);

/**
 * The panel of a drum machine: a volume knob for each sound that the patterns of the track use,
 * and the controls of the kick, the snare and the hi-hats
 */
export function DrumPanel({
  project,
  track,
  levels = {},
  shapes = {},
  preview,
  commitLevels,
  commitShapes,
}: {
  project: Project;
  track: ProjectTrack;
  levels: DrumLevels | undefined;
  shapes: DrumShapes | undefined;
  preview: (patch: { drumLevels: DrumLevels } | { drumShapes: DrumShapes }) => void;
  commitLevels: (levels: DrumLevels) => void;
  commitShapes: (shapes: DrumShapes) => void;
}) {
  const kit = trackKit(track);
  const sounds = useMemo(() => {
    const notes = patternBank(project, track.id).flatMap((pattern) =>
      pattern.notes.map(({ pitch }) => ({ pitch: drumSound(pitch) })),
    );
    const used = new Set(notes.map(({ pitch }) => pitch));
    return [...drumRows(kit, notes)].filter(([pitch]) => used.has(pitch));
  }, [project, track.id, kit]);

  if (!sounds.length)
    return (
      <div className="rack-panel">
        <div className="rack-notes">
          <p>Add drum notes to set their volumes.</p>
        </div>
      </div>
    );

  return (
    <div className="rack-panel">
      {/* Two rows of knobs, like the level row of a drum machine */}
      <RackGroup
        label="Drum volumes"
        columns={sounds.length <= 5 ? sounds.length : Math.ceil(sounds.length / 2)}
      >
        {sounds.map(([pitch, name]) => {
          const set = (value: number) => ({ ...levels, [pitch]: value * MAX_DRUM_LEVEL });
          return (
            <Knob
              key={pitch}
              label={name}
              value={(levels[pitch] ?? 1) / MAX_DRUM_LEVEL}
              format={format}
              brief
              initial={1 / MAX_DRUM_LEVEL}
              disabled={track.locked}
              change={(value) => preview({ drumLevels: set(value) })}
              commit={(value) => commitLevels(set(value))}
            />
          );
        })}
      </RackGroup>
      {sounds.map(([pitch, name]) => {
        const controls = drumControls(kit, pitch);
        const set = (control: DrumControl, amount: number) => ({
          ...shapes,
          [pitch]: { ...shapes[pitch], [control]: amount },
        });
        return (
          controls.length > 0 && (
            <RackGroup key={pitch} label={name} columns={isHat(pitch) ? controls.length : 2}>
              {controls.map((control) => {
                const { label, step, place, amount, format } = DRUM_KNOBS[control];
                const { initial } = DRUM_SETTINGS[control];
                return (
                  <Knob
                    key={control}
                    label={label}
                    value={place(shapes[pitch]?.[control] ?? initial)}
                    format={(value) => format(amount(value))}
                    step={step}
                    brief
                    initial={place(initial)}
                    disabled={track.locked}
                    change={(value) => preview({ drumShapes: set(control, amount(value)) })}
                    commit={(value) => commitShapes(set(control, amount(value)))}
                  />
                );
              })}
            </RackGroup>
          )
        );
      })}
    </div>
  );
}
