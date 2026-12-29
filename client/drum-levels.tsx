import { useMemo } from 'react';
import { patternBank } from '../shared/pattern-workflow.js';
import { MAX_DRUM_LEVEL } from '../shared/project.js';
import type { DrumLevels, Project, ProjectTrack } from '../shared/project.js';
import { drumRows, drumSound, trackKit } from './drum-kit.js';
import { Knob } from './knob.js';
import { formatDecibels } from './level-meter.js';
import { RackGroup } from './rack/rack-group.js';

const format = (value: number) => formatDecibels(value * MAX_DRUM_LEVEL);

/** The panel of a drum machine: a volume knob for each sound that the patterns of the track use */
export function DrumLevelControls({
  project,
  track,
  levels = {},
  preview,
  change,
}: {
  project: Project;
  track: ProjectTrack;
  levels: DrumLevels | undefined;
  preview: (levels: DrumLevels) => void;
  change: (levels: DrumLevels) => void;
}) {
  const sounds = useMemo(() => {
    const notes = patternBank(project, track.id).flatMap((pattern) =>
      pattern.notes.map(({ pitch }) => ({ pitch: drumSound(pitch) })),
    );
    const used = new Set(notes.map(({ pitch }) => pitch));
    return [...drumRows(trackKit(track), notes)].filter(([pitch]) => used.has(pitch));
  }, [project, track]);

  return (
    <div className="rack-panel">
      {sounds.length ? (
        // Two rows of knobs, like the level row of a drum machine.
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
                change={(value) => preview(set(value))}
                commit={(value) => change(set(value))}
              />
            );
          })}
        </RackGroup>
      ) : (
        <div className="rack-notes">
          <p>Add drum notes to set their volumes.</p>
        </div>
      )}
    </div>
  );
}
