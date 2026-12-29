import { useEffect, useRef } from 'react';
import type { InstrumentPatch } from '../../shared/instrument-patch.js';
import type { ProjectTrack } from '../../shared/project.js';
import { engineProgram, formatValue } from '../engines/engine.js';
import type { EngineValues, InstrumentEngine } from '../engines/engine.js';
import { Icon } from '../icons.js';
import { Knob } from '../knob.js';
import {
  groupColumns,
  isEdited,
  knobPosition,
  knobValue,
  panelGroups,
  programCategories,
  programValues,
  stepProgram,
  turnedPatch,
} from './patch.js';
import { RackGroup, RackOption } from './rack-group.js';

/**
 * The panel of a synth engine, drawn from its controls: a section for each group, a knob for each
 * control and a switch or select for a control with positions. A turn is heard at once and saved
 * on release, as the program with the controls that differ from it.
 */
export function EnginePanel({
  engine,
  track,
  values,
  hidden,
  preview,
  commit,
}: {
  engine: InstrumentEngine;
  track: ProjectTrack;
  /** A value for every control, as it sounds now */
  values: EngineValues;
  /** Whether the list of programs covers the panel */
  hidden?: boolean;
  preview: (values: EngineValues) => void;
  commit: (patch: InstrumentPatch) => void;
}) {
  const base = programValues(engine, track.patch);
  const save = (id: string, value: number) => commit(turnedPatch(engine, track.patch, id, value));
  return (
    <div className="rack-panel engine-panel" inert={hidden}>
      {panelGroups(engine.params).map(({ group, params }) => (
        <RackGroup key={group} label={group} columns={groupColumns(params)}>
          {params.map((param) =>
            param.options ? (
              <RackOption
                key={param.id}
                label={param.label}
                options={param.options}
                value={Math.round(values[param.id] - param.min)}
                disabled={track.locked}
                change={(position) => save(param.id, param.min + position)}
              />
            ) : (
              <Knob
                key={param.id}
                label={param.label}
                value={knobPosition(param, values[param.id])}
                format={(position) => formatValue(param, knobValue(param, position))}
                brief
                initial={knobPosition(param, base[param.id])}
                disabled={track.locked}
                change={(position) =>
                  preview({ ...values, [param.id]: knobValue(param, position) })
                }
                commit={(position) => save(param.id, knobValue(param, position))}
              />
            ),
          )}
        </RackGroup>
      ))}
    </div>
  );
}

/** The current program with buttons for the one before and after it, and the button of the list */
export function ProgramBar({
  engine,
  track,
  listId,
  open,
  setOpen,
  commit,
}: {
  engine: InstrumentEngine;
  track: ProjectTrack;
  listId: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  commit: (patch: InstrumentPatch) => void;
}) {
  const program = engineProgram(engine, track.patch);
  const edited = isEdited(engine, track.patch);
  const step = (by: number) => {
    const next = stepProgram(engine, track.patch, by);
    if (next) commit({ program: next.id, values: {} });
  };
  return (
    <div className="program-bar" role="group" aria-label={`Program of ${track.name}`}>
      <button
        type="button"
        className="icon-button"
        aria-label="Previous program"
        title="Previous program"
        disabled={track.locked || engine.programs.length < 2}
        onClick={() => step(-1)}
      >
        <Icon name="left" />
      </button>
      <button
        type="button"
        className="program-current"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        title="Choose a program"
        data-edited={edited || undefined}
        onClick={() => setOpen(!open)}
      >
        <span className="program-category-name">{program?.category}</span>
        <span className="program-name">{program?.name ?? 'No program'}</span>
        {edited && <span className="program-edited">Edited</span>}
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Next program"
        title="Next program"
        disabled={track.locked || engine.programs.length < 2}
        onClick={() => step(1)}
      >
        <Icon name="right" />
      </button>
      {edited && (
        <button
          type="button"
          className="program-reset"
          title="Return every control to the program"
          disabled={track.locked}
          onClick={() => program && commit({ program: program.id, values: {} })}
        >
          Reset
        </button>
      )}
    </div>
  );
}

/** Every program of an engine by category. Choosing one returns the turned controls to it. */
export function ProgramList({
  id,
  engine,
  track,
  close,
  commit,
}: {
  id: string;
  engine: InstrumentEngine;
  track: ProjectTrack;
  close: () => void;
  commit: (patch: InstrumentPatch) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const current = engineProgram(engine, track.patch);
  useEffect(() => {
    const box = list.current;
    const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    // The rack moves only as far as the list needs, and the list shows its current program.
    box?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (box && chosen) {
      const from = box.getBoundingClientRect();
      const at = chosen.getBoundingClientRect();
      if (at.bottom > from.bottom || at.top < from.top)
        box.scrollTop += at.top - from.top - (from.height - at.height) / 2;
    }
    (chosen ?? box)?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={list}
      id={id}
      className="program-list"
      role="group"
      aria-label={`Programs of ${engine.label}`}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      {programCategories(engine.programs).map(({ category, programs }) => (
        <div key={category} className="program-category" role="group" aria-label={category}>
          <h5>{category}</h5>
          <div className="program-buttons">
            {programs.map((program) => (
              <button
                key={program.id}
                type="button"
                aria-pressed={program === current}
                disabled={track.locked}
                onClick={() => {
                  commit({ program: program.id, values: {} });
                  close();
                }}
              >
                {program.name}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
