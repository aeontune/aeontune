import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { NoteChange, NoteFields } from '../shared/project-edits.js';
import type { Clip, Pattern, ProjectNote, ProjectTrack } from '../shared/project.js';
import { editorId, navigateGrid, PageButtons, pitchName, readNumber } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { TimingFields, useEditorTiming } from './editor-timing.js';

import { drumNames } from './drum-kit.js';

const STEPS = 16;

interface PatternEditorProps {
  clip: Clip;
  track: ProjectTrack;
  pattern: Pattern;
  ppq: number;
  edit: EditProject;
}

function applyNotes(edit: EditProject, clip: Clip, changes: readonly NoteChange[]) {
  const project = edit({ type: 'edit-notes', clipId: clip.id, source: 'user', changes });
  const result = project?.clips.find(({ id }) => id === clip.id);
  return project?.patterns.find(({ id }) => id === result?.patternId);
}

interface GridCell {
  active: boolean;
  sustained?: boolean;
  locked?: boolean;
  selected?: boolean;
}

function StepGrid({
  rows,
  from,
  stepSize,
  length,
  label,
  cell,
  onStep,
  audition,
  disabled,
}: {
  rows: { pitch: number; name: string }[];
  from: number;
  stepSize: number;
  length: number;
  label: string;
  cell: (pitch: number, step: number) => GridCell;
  onStep: (pitch: number, step: number) => void;
  audition?: (pitch: number) => void;
  disabled?: boolean;
}) {
  const [focus, setFocus] = useState({ row: 0, step: 0 });
  const scrollRegion = useRef<HTMLDivElement>(null);

  function showBeat(beat: number) {
    const region = scrollRegion.current;
    const first = region?.querySelector('[data-row="0"][data-step="0"]');
    const target = region?.querySelector(`[data-row="0"][data-step="${beat * 4}"]`);
    if (region && first && target) {
      region.scrollLeft = target.getBoundingClientRect().left - first.getBoundingClientRect().left;
    }
  }

  return (
    <div className="editor-stack">
      <div className="editor-actions beat-jump" role="group" aria-label="Show a beat in the grid">
        {[0, 1, 2, 3].map((beat) => (
          <button
            key={beat}
            type="button"
            className="editor-secondary"
            disabled={from + beat * 4 * stepSize >= length}
            onClick={() => showBeat(beat)}
          >
            Beat {beat + 1}
          </button>
        ))}
      </div>
      <div
        ref={scrollRegion}
        className="editor-scroll step-scroll"
        role="region"
        aria-label={label}
        onKeyDown={navigateGrid}
      >
        <div className="step-grid" role="group" aria-label={label}>
          <div className="step-row" aria-hidden="true">
            <span>Pitch</span>
            {Array.from({ length: STEPS }, (_, i) => (
              <span key={i}>{i % 4 === 0 ? i / 4 + 1 : '·'}</span>
            ))}
          </div>
          {rows.map(({ pitch, name }, row) => (
            <div className="step-row" key={pitch}>
              {audition ? (
                <button
                  type="button"
                  className="step-name piano-key"
                  data-black={[1, 3, 6, 8, 10].includes(pitch % 12)}
                  aria-label={`Play note ${name}`}
                  onClick={() => audition(pitch)}
                >
                  {name}
                </button>
              ) : (
                <span className="step-name">{name}</span>
              )}
              {Array.from({ length: STEPS }, (_, step) => {
                const { active, sustained, locked, selected } = cell(pitch, step);
                const outside = from + step * stepSize >= length;
                return (
                  <button
                    key={step}
                    type="button"
                    className={step % 4 === 0 ? 'beat-start' : undefined}
                    aria-label={`${name}, step ${step + 1}${locked ? ', locked' : ''}`}
                    aria-pressed={active}
                    aria-disabled={disabled || outside || undefined}
                    data-row={row}
                    data-step={step}
                    data-sustained={sustained || undefined}
                    data-selected={selected || undefined}
                    data-locked={locked || undefined}
                    tabIndex={
                      Math.min(focus.row, rows.length - 1) === row && focus.step === step ? 0 : -1
                    }
                    onFocus={() => setFocus({ row, step })}
                    onClick={() => {
                      if (!disabled && !outside) onStep(pitch, step);
                    }}
                  >
                    {active ? (locked ? '◆' : '●') : sustained ? '─' : ''}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function NoteForm({
  note,
  length,
  ppq,
  defaults,
  disabled,
  onSave,
  onDelete,
  onLock,
}: {
  note?: ProjectNote;
  length: number;
  ppq: number;
  defaults: NoteFields;
  disabled: boolean;
  onSave: (fields: NoteFields) => void;
  onDelete: () => void;
  onLock: () => void;
}) {
  const values = note ?? defaults;
  const timing = useEditorTiming(values.startTick, values.durationTicks, ppq);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onSave({
      pitch: readNumber(data, 'pitch'),
      startTick: timing.startTick,
      durationTicks: timing.durationTicks,
      velocity: readNumber(data, 'velocity'),
    });
  }

  return (
    <form className="editor-form" onSubmit={submit}>
      <fieldset disabled={disabled}>
        <legend>{note ? `Selected note · ${pitchName(note.pitch)}` : 'New note'}</legend>
        <div className="fields">
          <label>
            MIDI pitch
            <input
              name="pitch"
              type="number"
              min={0}
              max={127}
              required
              defaultValue={values.pitch}
              disabled={note?.locked}
            />
          </label>
          <label>
            Velocity
            <input
              name="velocity"
              type="number"
              min={1}
              max={127}
              required
              defaultValue={values.velocity}
              disabled={note?.locked}
            />
          </label>
        </div>
        <TimingFields timing={timing} limit={length} note disabled={note?.locked} />
        <div className="editor-actions">
          <button type="submit" disabled={note?.locked}>
            {note ? 'Update note' : 'Add note'}
          </button>
          {note && (
            <>
              <button type="button" disabled={note.locked} onClick={onDelete}>
                Remove note
              </button>
              <button type="button" onClick={onLock}>
                {note.locked ? 'Unlock note' : 'Lock note'}
              </button>
            </>
          )}
        </div>
      </fieldset>
    </form>
  );
}

export function PianoRoll({
  clip,
  track,
  pattern,
  ppq,
  edit,
  audition,
}: PatternEditorProps & { audition: (pitch: number) => void }) {
  const firstNote = pattern.notes.reduce<ProjectNote | undefined>(
    (first, item) => (!first || item.startTick < first.startTick ? item : first),
    undefined,
  );
  const barLength = ppq * 4;
  const [bar, setBar] = useState(() => Math.floor((firstNote?.startTick ?? 0) / barLength));
  const [octave, setOctave] = useState(() => Math.floor((firstNote?.pitch ?? 60) / 12));
  const [selectedId, setSelectedId] = useState<string>();
  const bars = Math.ceil(pattern.lengthTicks / barLength);
  const page = Math.min(bar, bars - 1);
  const from = page * barLength;
  const step = ppq / 4;
  const firstPitch = octave * 12;
  const pitches = Array.from(
    { length: Math.min(12, 128 - firstPitch) },
    (_, index) => firstPitch + index,
  ).reverse();
  const note = pattern.notes.find(({ id }) => id === selectedId);
  const starts = new Map<number, ProjectNote[]>();
  const held = new Set<number>();
  const cellKey = (pitch: number, column: number) => pitch * STEPS + column;

  for (const item of pattern.notes) {
    if (item.pitch < firstPitch || item.pitch >= firstPitch + 12) continue;
    const column = Math.floor((item.startTick - from) / step);
    if (column >= 0 && column < STEPS) {
      const key = cellKey(item.pitch, column);
      const notes = starts.get(key);
      if (notes) notes.push(item);
      else starts.set(key, [item]);
    }
    const last = Math.min(STEPS, Math.ceil((item.startTick + item.durationTicks - from) / step));
    for (let i = Math.max(0, column + 1); i < last; i++) held.add(cellKey(item.pitch, i));
  }

  function add(fields: NoteFields) {
    const id = editorId('note');
    if (applyNotes(edit, clip, [{ type: 'add', id, fields }])) setSelectedId(id);
  }

  function modify(change: NoteChange) {
    const index = pattern.notes.findIndex(({ id }) => id === selectedId);
    const next = applyNotes(edit, clip, [change]);
    if (!next) return;
    const updated = change.type === 'delete' ? undefined : next.notes[index];
    setSelectedId(updated?.id);
    if (change.type === 'update' && updated) {
      setBar(Math.floor(updated.startTick / barLength));
      setOctave(Math.floor(updated.pitch / 12));
    }
  }

  function pick(pitch: number, column: number) {
    const candidates = starts.get(cellKey(pitch, column));
    if (candidates?.length) {
      const index = candidates.findIndex(({ id }) => id === selectedId);
      setSelectedId(candidates[(index + 1) % candidates.length].id);
    } else if (!track.locked) {
      const startTick = from + step * column;
      add({
        pitch,
        startTick,
        durationTicks: Math.min(step, pattern.lengthTicks - startTick),
        velocity: 96,
      });
    }
  }

  return (
    <div className="editor-stack">
      <p>
        Click an empty step to draw a note. Click a filled step to select it or cycle through
        overlapping starts. Use the arrow keys to move around the grid.
      </p>
      <div className="editor-actions">
        <PageButtons index={page} count={bars} label="Pattern bar" onChange={setBar} />
        <label>
          Octave
          <select value={octave} onChange={(event) => setOctave(Number(event.target.value))}>
            {Array.from({ length: 11 }, (_, i) => (
              <option value={i} key={i}>
                {i - 1}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!note} onClick={() => setSelectedId(undefined)}>
          Clear note selection
        </button>
      </div>
      {pattern.notes.length === 0 && (
        <p>This pattern is empty. Tap or click a step to add its first note.</p>
      )}
      {firstNote && starts.size === 0 && held.size === 0 && (
        <div className="editor-actions">
          <p>There are no notes in this bar and octave.</p>
          <button
            type="button"
            onClick={() => {
              setBar(Math.floor(firstNote.startTick / barLength));
              setOctave(Math.floor(firstNote.pitch / 12));
            }}
          >
            Go to first note
          </button>
        </div>
      )}
      {note && (
        <div
          className="editor-actions"
          role="group"
          aria-label="Nudge selected note by a sixteenth"
        >
          {[
            {
              label: 'Move earlier',
              startTick: note.startTick - step,
              durationTicks: note.durationTicks,
            },
            {
              label: 'Move later',
              startTick: note.startTick + step,
              durationTicks: note.durationTicks,
            },
            {
              label: 'Shorten',
              startTick: note.startTick,
              durationTicks: note.durationTicks - step,
            },
            {
              label: 'Lengthen',
              startTick: note.startTick,
              durationTicks: note.durationTicks + step,
            },
          ].map(({ label, startTick, durationTicks }) => (
            <button
              key={label}
              type="button"
              className="editor-secondary"
              disabled={
                track.locked ||
                note.locked ||
                startTick < 0 ||
                durationTicks < 1 ||
                startTick + durationTicks > pattern.lengthTicks
              }
              onClick={() =>
                modify({ type: 'update', noteId: note.id, fields: { startTick, durationTicks } })
              }
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <StepGrid
        label="Piano roll grid"
        audition={audition}
        rows={pitches.map((pitch) => ({ pitch, name: pitchName(pitch) }))}
        from={from}
        stepSize={step}
        length={pattern.lengthTicks}
        onStep={pick}
        cell={(pitch, column) => {
          const key = cellKey(pitch, column);
          const notes = starts.get(key) ?? [];
          return {
            active: notes.length > 0,
            sustained: held.has(key),
            locked: notes.some(({ locked }) => locked),
            selected: notes.some(({ id }) => id === selectedId),
          };
        }}
      />
      <div className="editor-panel">
        <NoteForm
          key={
            note
              ? `${note.id}-${note.pitch}-${note.startTick}-${note.durationTicks}-${note.velocity}`
              : `new-${octave}-${page}`
          }
          note={note}
          disabled={track.locked}
          length={pattern.lengthTicks}
          ppq={ppq}
          defaults={{
            pitch: firstPitch,
            startTick: from,
            durationTicks: Math.min(step, pattern.lengthTicks - from),
            velocity: 96,
          }}
          onSave={(fields) =>
            note ? modify({ type: 'update', noteId: note.id, fields }) : add(fields)
          }
          onDelete={() => note && modify({ type: 'delete', noteId: note.id })}
          onLock={() =>
            note && modify({ type: 'set-note-lock', noteId: note.id, locked: !note.locked })
          }
        />
      </div>
    </div>
  );
}

export function DrumSequencer({ clip, track, pattern, ppq, edit }: PatternEditorProps) {
  const [bar, setBar] = useState(0);
  const [velocity, setVelocity] = useState(100);
  if (track.channel !== 9) return <p>Select a clip on MIDI channel 10 to program drum steps.</p>;
  const bars = Math.ceil(pattern.lengthTicks / (ppq * 4));
  const page = Math.min(bar, bars - 1);
  const from = page * ppq * 4;
  const step = ppq / 4;
  const rows = [...drumNames.keys()];
  const voices = [...new Set([...rows, ...pattern.notes.map(({ pitch }) => pitch)])].sort(
    (a, b) => a - b,
  );
  const hits = new Map<number, ProjectNote[]>();
  let offGrid = false;
  const keyOf = (pitch: number, column: number) => pitch * STEPS + column;
  for (const item of pattern.notes) {
    const column = (item.startTick - from) / step;
    if (column < 0 || column >= STEPS) continue;
    if (!Number.isInteger(column)) {
      offGrid = true;
      continue;
    }
    const key = keyOf(item.pitch, column);
    const notes = hits.get(key);
    if (notes) notes.push(item);
    else hits.set(key, [item]);
  }

  function toggle(pitch: number, column: number) {
    const notes = hits.get(keyOf(pitch, column));
    if (notes?.some(({ locked }) => locked)) return;
    if (notes?.length) {
      applyNotes(
        edit,
        clip,
        notes.map(({ id }) => ({ type: 'delete' as const, noteId: id })),
      );
    } else if (Number.isInteger(velocity) && velocity >= 1 && velocity <= 127) {
      const startTick = from + column * step;
      applyNotes(edit, clip, [
        {
          type: 'add',
          id: editorId('note'),
          fields: {
            pitch,
            startTick,
            durationTicks: Math.min(step, pattern.lengthTicks - startTick),
            velocity,
          },
        },
      ]);
    }
  }

  return (
    <div className="editor-stack">
      <div className="editor-actions">
        <PageButtons index={page} count={bars} label="Drum bar" onChange={setBar} />
        <label>
          New hit velocity
          <input
            type="number"
            min={1}
            max={127}
            value={Number.isNaN(velocity) ? '' : velocity}
            onChange={(event) => setVelocity(event.currentTarget.valueAsNumber)}
          />
        </label>
      </div>
      {offGrid && <p>Use the piano roll to edit hits between grid steps.</p>}
      <StepGrid
        label="Drum step grid"
        rows={voices.map((pitch) => ({ pitch, name: drumNames.get(pitch) ?? pitchName(pitch) }))}
        from={from}
        stepSize={step}
        length={pattern.lengthTicks}
        onStep={toggle}
        disabled={track.locked}
        cell={(pitch, column) => {
          const notes = hits.get(keyOf(pitch, column)) ?? [];
          return { active: notes.length > 0, locked: notes.some(({ locked }) => locked) };
        }}
      />
    </div>
  );
}

export function MonoSequencer({ clip, track, pattern, ppq, edit }: PatternEditorProps) {
  const [bar, setBar] = useState(0);
  const bars = Math.ceil(pattern.lengthTicks / (ppq * 4));
  const page = Math.min(bar, bars - 1);
  const step = ppq / 4;
  return (
    <>
      <PageButtons index={page} count={bars} label="Mono bar" onChange={setBar} />
      <div className="mono-steps">
        {Array.from({ length: STEPS }, (_, index) => {
          const startTick = page * 4 * ppq + index * step;
          if (startTick >= pattern.lengthTicks) return null;
          const end = Math.min(pattern.lengthTicks, startTick + step);
          const starts = pattern.notes.filter(
            (note) => note.startTick >= startTick && note.startTick < end,
          );
          const note = starts[0];
          const protectedStep =
            starts.some((note) => note.locked) ||
            starts.length > 1 ||
            (note && note.startTick !== startTick);
          return (
            <label key={index}>
              Step {index + 1}
              <select
                disabled={track.locked || protectedStep}
                value={note?.pitch ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  if (note) {
                    applyNotes(edit, clip, [
                      value === ''
                        ? { type: 'delete', noteId: note.id }
                        : { type: 'update', noteId: note.id, fields: { pitch: Number(value) } },
                    ]);
                  } else if (value !== '') {
                    applyNotes(edit, clip, [
                      {
                        type: 'add',
                        id: editorId('note'),
                        fields: {
                          pitch: Number(value),
                          velocity: 96,
                          startTick,
                          durationTicks: end - startTick,
                        },
                      },
                    ]);
                  }
                }}
              >
                <option value="">Rest</option>
                {Array.from({ length: 128 }, (_, pitch) => (
                  <option value={pitch} key={pitch}>
                    {pitchName(pitch)}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
      <p>
        Choose a pitch or rest for each sixteenth note. Use Piano roll to adjust note length,
        velocity or off-grid notes.
      </p>
    </>
  );
}
