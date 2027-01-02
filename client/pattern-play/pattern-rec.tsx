import type { ReactNode } from 'react';
import { patternBank, patternNumbers } from '../../shared/pattern-workflow.js';
import type { Slot } from '../../shared/pattern-play.js';
import type { Project, ProjectTrack } from '../../shared/project.js';
import { Dropdown } from '../dropdown.js';
import { lengthLabel, slotName } from './labels.js';

export interface PatternRecSettings {
  /** One bar of clicks before the first pass */
  readonly countIn: boolean;
  /** A click on every beat while the pattern is recorded */
  readonly click: boolean;
}

/** The menu value of Empty. No pattern has this ID. */
const EMPTY = '';

/**
 * Records a keyboard into the pattern that the note editor shows, while patterns of other tracks
 * play along. What plays along is a choice for this session and no part of the project.
 */
export function PatternRecControls({
  project,
  track,
  recording,
  disabled,
  settings,
  change,
  backing,
  back,
  toggle,
  children,
}: {
  project: Project;
  track: ProjectTrack;
  recording: boolean;
  disabled: boolean;
  settings: PatternRecSettings;
  change: (settings: PatternRecSettings) => void;
  backing: ReadonlyMap<string, string>;
  back: (trackId: string, slot: Slot) => void;
  toggle: () => void;
  /** The choice of the keyboard and of the loop mode */
  children: ReactNode;
}) {
  const others = project.tracks
    .filter(({ id, kind }) => id !== track.id && kind !== 'audio')
    .map((other) => {
      const bank = patternBank(project, other.id);
      const numbers = patternNumbers(bank);
      const chosen = backing.get(other.id);
      return {
        other,
        value: bank.some(({ id }) => id === chosen) ? chosen! : EMPTY,
        options: [
          { value: EMPTY, label: slotName(undefined) },
          ...bank
            .map(({ id, lengthTicks }) => ({ id, lengthTicks, number: numbers.get(id)! }))
            .sort((a, b) => a.number - b.number)
            .map(({ id, lengthTicks, number }) => ({
              value: id,
              label: `${slotName(number)} · ${lengthLabel(lengthTicks, project.ppq)}`,
            })),
        ],
      };
    })
    .filter(({ options }) => options.length > 1);
  const playing = others.filter(({ value }) => value !== EMPTY).length;
  return (
    <div className="pattern-rec" role="group" aria-label="Pattern recording">
      <button
        type="button"
        aria-pressed={recording}
        disabled={disabled && !recording}
        title="Record a MIDI keyboard into this pattern while it loops"
        onClick={toggle}
      >
        <span className="record-dot" aria-hidden="true" />
        Pattern Rec
      </button>
      {children}
      <button
        type="button"
        aria-pressed={settings.countIn}
        title="One bar of clicks before the first pass"
        disabled={recording}
        onClick={() => change({ ...settings, countIn: !settings.countIn })}
      >
        Count-in
      </button>
      <button
        type="button"
        aria-pressed={settings.click}
        title="A click on every beat"
        onClick={() => change({ ...settings, click: !settings.click })}
      >
        Click
      </button>
      {others.length > 0 && (
        <details className="pattern-backing">
          <summary>Backing{playing > 0 && ` · ${playing}`}</summary>
          <div>
            {others.map(({ other, value, options }) => (
              <div key={other.id}>
                <span aria-hidden="true">{other.name}</span>
                <Dropdown
                  label={`Backing on ${other.name}`}
                  title={recording ? 'Plays when its pattern ends' : undefined}
                  value={value}
                  options={options}
                  onChange={(id) => back(other.id, id === EMPTY ? null : id)}
                />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
