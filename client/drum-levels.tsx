import { useMemo } from 'react';
import { patternBank } from '../shared/pattern-workflow.js';
import { MAX_DRUM_LEVEL } from '../shared/project.js';
import type { DrumLevels, Project, ProjectTrack } from '../shared/project.js';
import { drumRows, drumSound, trackKit } from './drum-kit.js';
import { Knob } from './knob.js';
import { formatDecibels } from './level-meter.js';

const format = (value: number) => formatDecibels(value * MAX_DRUM_LEVEL);

/** A volume knob for each sound that the patterns of a drum track use */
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
    <details>
      <summary>Drum volumes</summary>
      {sounds.length ? (
        <div className="knobs">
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
        </div>
      ) : (
        <p>Add drum notes to set their volumes.</p>
      )}
    </details>
  );
}
