import { memo, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { InstrumentPatch } from '../../shared/instrument-patch.js';
import type { ProjectTrack } from '../../shared/project.js';
import { BackToAutomation, hasFilterLanes, TAKE_OVER_HINT } from '../automation-lanes.js';
import type { Lanes } from '../automation-lanes.js';
import { engineProgram, formatValue } from '../engines/engine.js';
import type { EngineParam, EngineValues, InstrumentEngine } from '../engines/engine.js';
import { Icon } from '../icons.js';
import { Knob } from '../knob.js';
import { controlLanes, laneOfControl } from '../lane-values.js';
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
  lanes,
  lead,
  preview,
  commit,
}: {
  engine: InstrumentEngine;
  track: ProjectTrack;
  /** A value for every control, as it sounds now */
  values: EngineValues;
  /** Whether the list of programs covers the panel */
  hidden?: boolean;
  lanes: Lanes;
  /** Sections before the controls of the engine, such as the loop of a sampler */
  lead?: ReactNode;
  preview: (values: EngineValues) => void;
  commit: (patch: InstrumentPatch) => void;
}) {
  // The knobs call what the last render gave, so the panel can skip renders that change nothing.
  const latest = useRef({ preview, commit });
  useEffect(() => {
    latest.current = { preview, commit };
  });
  const [calls] = useState(() => ({
    preview: (next: EngineValues) => latest.current.preview(next),
    commit: (patch: InstrumentPatch) => latest.current.commit(patch),
  }));
  return (
    <EngineKnobs
      engine={engine}
      patch={track.patch}
      locked={track.locked}
      values={values}
      hidden={hidden}
      automation={(engine.lanes || engine.automated) && { track, lanes }}
      lead={lead}
      preview={calls.preview}
      commit={calls.commit}
    />
  );
}

interface EngineKnobsProps {
  engine: InstrumentEngine;
  patch: InstrumentPatch | undefined;
  locked: boolean;
  values: EngineValues;
  hidden?: boolean;
  /**
   * For an engine whose knobs follow the lanes of the track. It is new on every render, so such a
   * panel is always drawn again.
   */
  automation?: { track: ProjectTrack; lanes: Lanes };
  lead?: ReactNode;
  preview: (values: EngineValues) => void;
  commit: (patch: InstrumentPatch) => void;
}

const sameNumbers = (a: EngineValues, b: EngineValues) => {
  if (a === b) return true;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

/**
 * The knobs of the panel. An engine has dozens of them and a song has many engines, so they are
 * drawn again only when their own sound changed, and not on every edit of the project.
 */
const EngineKnobs = memo(
  function EngineKnobs({
    engine,
    patch,
    locked,
    values,
    hidden,
    automation,
    lead,
    preview,
    commit,
  }: EngineKnobsProps) {
    const base = programValues(engine, patch);
    const save = (id: string, value: number) => commit(turnedPatch(engine, patch, id, value));
    /** How a knob is heard while it turns and saved, by way of its lane if it has one */
    const turns = (param: EngineParam) => {
      const change = (position: number) =>
        preview({ ...values, [param.id]: knobValue(param, position) });
      const keep = (position: number) => save(param.id, knobValue(param, position));
      const lane = laneOfControl(engine, param.id);
      return automation && lane
        ? automation.lanes.knob(automation.track, lane, change, keep)
        : { change, commit: keep };
    };
    const parameters = [...(engine.lanes ?? []), ...controlLanes(engine)];
    return (
      <div className="rack-panel engine-panel" inert={hidden}>
        {lead}
        {panelGroups(engine.params).map(({ group, params }) => (
          <RackGroup key={group} label={group} columns={groupColumns(params)}>
            {params.map((param) =>
              param.options ? (
                <RackOption
                  key={param.id}
                  label={param.label}
                  options={param.options}
                  value={Math.round(values[param.id] - param.min)}
                  disabled={locked}
                  {...(automation && laneOfControl(engine, param.id)
                    ? { lane: turns(param) }
                    : { change: (position) => save(param.id, param.min + position) })}
                />
              ) : (
                <Knob
                  key={param.id}
                  label={param.label}
                  value={knobPosition(param, values[param.id])}
                  format={(position) => formatValue(param, knobValue(param, position))}
                  brief
                  drawbar={param.drawbar}
                  initial={knobPosition(param, base[param.id])}
                  disabled={locked}
                  {...turns(param)}
                />
              ),
            )}
          </RackGroup>
        ))}
        {automation && hasFilterLanes(automation.track, automation.lanes, parameters) && (
          <div className="rack-notes">
            <BackToAutomation {...automation} parameters={parameters} />
            <p>{TAKE_OVER_HINT}</p>
          </div>
        )}
      </div>
    );
  },
  (before, after) =>
    before.engine === after.engine &&
    before.locked === after.locked &&
    before.hidden === after.hidden &&
    before.automation === after.automation &&
    before.lead === after.lead &&
    before.preview === after.preview &&
    before.commit === after.commit &&
    before.patch?.program === after.patch?.program &&
    sameNumbers(before.patch?.values ?? {}, after.patch?.values ?? {}) &&
    sameNumbers(before.values, after.values),
);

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
