import { memo, useMemo, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import {
  clipRepeats,
  patternBank,
  patternCells,
  patternNumbers,
  repeatTicks,
} from '../shared/pattern-workflow.js';
import type { Clip, Pattern, Project, ProjectNote, ProjectTrack } from '../shared/project.js';
import { isMidiTrack } from '../shared/midi-instrument.js';
import { randomAcidNotes } from '../shared/random-acid.js';
import { Icon } from './icons.js';
import { patternColor, trackEditor } from './track-controls.js';
import { editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { randomNotesEdit, wholeBars } from './random-notes.js';
import { patternLoopName, SAMPLER_ID } from '../shared/sampler.js';
import { Dropdown } from './dropdown.js';

function acidPart(track: ProjectTrack) {
  if (track.channel === 9) return 'drums';
  const low = track.role === 'bass' || (track.role !== 'lead' && track.presetId === 'acid');
  return low ? 'bass' : 'lead';
}

/** New notes for one bar of drums or of a mono line, in the key of the project */
export function randomBar(project: Project, track: ProjectTrack) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  return randomAcidNotes(acidPart(track), seed, project.key, project.ppq);
}

const STEPS_PER_BAR = 16;
/** The longest pattern that the length menu offers */
const MAX_PATTERN_BARS = 8;

// Notes behind the end of a shortened pattern. They come back when it gets longer again.
const cutNotes = new Map<string, Map<string, ProjectNote>>();

/** What the selected bar of a track plays. The bar on the timeline is the only selection. */
export function PatternBar({
  project,
  track,
  column,
  previewing,
  preview,
  saving,
  save,
  select,
  edit,
}: {
  project: Project;
  track: ProjectTrack;
  column: number;
  previewing: boolean;
  preview: (on: boolean) => void;
  saving: boolean;
  /** Save the pattern of the bar as a raw WAV file */
  save: () => void;
  select: (trackId: string, column: number) => void;
  edit: EditProject;
}) {
  const { bank, numbers, cells } = useMemo(() => {
    const bank = patternBank(project, track.id);
    return { bank, numbers: patternNumbers(bank), cells: patternCells(project, track.id) };
  }, [project, track.id]);
  const cell = cells[column];
  const pattern = bank.find(({ id }) => id === cell?.patternId);
  const number = numbers.get(pattern?.id ?? '') ?? 0;
  const clip = project.clips.find(({ id }) => id === cell?.clipId);
  const uses = cells.filter(
    (item, index) => item?.start === index && item.patternId === pattern?.id,
  ).length;
  const repeats = clip ? clipRepeats(project, clip) : 0;
  const start = cell?.start ?? column;

  function place(patternId: string | null, added?: Pattern) {
    edit({
      type: 'place-pattern',
      trackId: track.id,
      startTick: start * project.ppq * 4,
      patternId,
      ...(added && { pattern: added }),
    });
  }

  function placeNew(notes: Pattern['notes'], lengthTicks?: number, loopId?: string) {
    const added = { ...newPattern(project, track, notes, lengthTicks), ...(loopId && { loopId }) };
    place(added.id, added);
  }

  const stepTicks = project.ppq / 4;
  const steps = pattern ? Math.ceil(pattern.lengthTicks / stepTicks) : 0;
  // Every step of the bars that the pattern has, then whole bars up to the longest pattern
  const bars = Math.max(1, Math.ceil(steps / STEPS_PER_BAR));
  const longest = Math.max(
    bars,
    Math.min(MAX_PATTERN_BARS, Math.floor(project.durationTicks / (project.ppq * 4))),
  );
  const lengths = [
    ...Array.from({ length: bars * STEPS_PER_BAR }, (_, index) => ({
      value: index + 1,
      label:
        index + 1 === bars * STEPS_PER_BAR && bars > 1
          ? `${index + 1} steps · ${bars} bars`
          : `${index + 1} ${index ? 'steps' : 'step'}`,
    })),
    ...Array.from({ length: longest - bars }, (_, index) => ({
      value: (bars + index + 1) * STEPS_PER_BAR,
      label: `${(bars + index + 1) * STEPS_PER_BAR} steps · ${bars + index + 1} bars`,
    })),
  ];

  function setLength(count: number) {
    if (!pattern) return;
    const lengthTicks = count * stepTicks;
    const key = `${project.projectId}/${pattern.id}`;
    // Notes inside the pattern may have been edited since, so only those behind its end count.
    const cut = new Map(
      [...(cutNotes.get(key) ?? [])].filter(([, note]) => note.startTick >= pattern.lengthTicks),
    );
    for (const note of pattern.notes) if (note.startTick >= lengthTicks) cut.set(note.id, note);
    if (
      edit({
        type: 'set-pattern-length',
        patternId: pattern.id,
        lengthTicks,
        restored: [...cut.values()],
      })
    )
      cutNotes.set(key, cut);
  }

  function repeat(count: number) {
    if (!clip || !pattern) return;
    const bars = repeatTicks(project, pattern) / (project.ppq * 4);
    const first = clip.startTick / (project.ppq * 4);
    // Keep the selection on the pattern when its last repeat goes.
    if (
      edit({ type: 'repeat-pattern', clipId: clip.id, repeats: count }) &&
      column >= first + count * bars
    )
      select(track.id, first + (count - 1) * bars);
  }

  /** Buttons for the patterns that the song plays, or for those that it does not */
  function reuse(label: string, used: boolean) {
    const items = bank
      .map(({ id }) => ({ id, number: numbers.get(id)! }))
      .sort((a, b) => a.number - b.number)
      .filter(({ id }) => cells.some((item) => item?.patternId === id) === used);
    return (
      items.length > 0 && (
        <div className="pattern-reuse" role="group" aria-label={label}>
          <small>{label}</small>
          {items.map(({ id, number }) => (
            <div key={id} className="button-group">
              <button
                type="button"
                className="pattern-chip"
                aria-label={`Use pattern ${number}`}
                title={`Use pattern ${number}`}
                data-unused={!used || undefined}
                style={{ '--pattern-color': patternColor(project, track, number) } as CSSProperties}
                onClick={() => place(id)}
              >
                {number}
              </button>
              {!used && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Delete pattern ${number}`}
                  title={`Delete pattern ${number}`}
                  disabled={track.locked}
                  onClick={() => edit({ type: 'delete-pattern', patternId: id })}
                >
                  <Icon name="remove" />
                </button>
              )}
            </div>
          ))}
        </div>
      )
    );
  }

  return (
    <div className="pattern-bar" role="group" aria-label={`Bar ${column + 1} of ${track.name}`}>
      <PreviewButton on={previewing} disabled={!pattern} preview={preview} />
      <SaveWavButton track={track} disabled={!pattern?.notes.length || saving} save={save} />
      <span className="pattern-place">
        <strong>Bar {column + 1}</strong>
        {pattern ? (
          <span
            className="pattern-number"
            style={{ '--pattern-color': patternColor(project, track, number) } as CSSProperties}
          >
            {number}
          </span>
        ) : (
          <span>Empty</span>
        )}
      </span>
      {pattern && (
        <div className="button-group" role="group" aria-label="Repeats">
          <button
            type="button"
            className="icon-button"
            aria-label="Repeat once less"
            title="Repeat once less"
            disabled={track.locked || repeats < 2}
            onClick={() => repeat(repeats - 1)}
          >
            <Icon name="minus" />
          </button>
          <output title="Times in a row">{repeats}×</output>
          <button
            type="button"
            className="icon-button"
            aria-label="Repeat once more"
            title="Repeat once more"
            disabled={
              track.locked || !clip || clip.startTick + clip.durationTicks >= project.durationTicks
            }
            onClick={() => repeat(repeats + 1)}
          >
            <Icon name="plus" />
          </button>
        </div>
      )}
      {pattern && (
        <Dropdown
          label="Length of the pattern"
          title="Length of the pattern, up to 8 bars. It starts again after its last step."
          value={steps}
          disabled={track.locked}
          options={lengths}
          onChange={setLength}
        />
      )}
      <div className="button-group" role="group" aria-label="Pattern actions">
        <button
          type="button"
          className="icon-button"
          aria-label="Random pattern for this bar"
          title="Random pattern for this bar"
          // The keys of a slice sampler are slices, so notes of the key of the song mean nothing.
          disabled={track.locked || track.presetId === SAMPLER_ID}
          onClick={() => {
            const lengthTicks = pattern?.lengthTicks ?? project.ppq * 4;
            if (track.channel !== 9 && trackEditor(track) !== 'mono') {
              // A piano roll gets notes on the chords of its bars. Notes that the user wrote or
              // locked stay in the new pattern, and the old one stays in the bank.
              const bars = wholeBars(project, {
                startTick: start * project.ppq * 4,
                durationTicks: lengthTicks,
              });
              if (bars) edit(randomNotesEdit(project, track, bars));
              return;
            }
            placeNew(
              randomBar(project, track)
                .filter(({ startTick }) => startTick < lengthTicks)
                .map((note) => ({
                  ...note,
                  id: '',
                  durationTicks: Math.min(note.durationTicks, lengthTicks - note.startTick),
                })),
              lengthTicks,
            );
          }}
        >
          <Icon name="random" />
        </button>
        {pattern && (
          <button
            type="button"
            className="icon-button"
            aria-label="Clear this bar"
            title="Clear this bar"
            disabled={track.locked}
            onClick={() => place(null)}
          >
            <Icon name="remove" />
          </button>
        )}
      </div>
      {pattern && uses > 1 && (
        <>
          <button
            type="button"
            title="Give this bar a copy of its own, so that editing it leaves the others alone"
            disabled={track.locked}
            onClick={() =>
              placeNew(
                pattern.notes.map((note) => ({ ...note, locked: false })),
                pattern.lengthTicks,
                pattern.loopId,
              )
            }
          >
            Make unique
          </button>
          <small>Edits change all {uses} places</small>
        </>
      )}
      {!pattern && !track.locked && (
        <>
          {reuse('Add notes, or use again', true)}
          {reuse('Unused', false)}
        </>
      )}
    </div>
  );
}

/** A pattern for a bar of the track, with new IDs for its notes */
export function newPattern(
  project: Project,
  track: ProjectTrack,
  notes: Pattern['notes'] = [],
  lengthTicks = project.ppq * 4,
): Pattern {
  return {
    id: editorId('pattern'),
    lengthTicks,
    type: track.channel === 9 ? 'drums' : trackEditor(track) === 'mono' ? 'mono' : 'piano',
    trackId: track.id,
    notes: notes.map((note) => ({ ...note, id: editorId('note') })),
  };
}

export function PreviewButton({
  on,
  disabled,
  preview,
}: {
  on: boolean;
  disabled?: boolean;
  preview: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="icon-button preview-button"
      aria-label={on ? 'Stop pattern' : 'Hear pattern'}
      title={on ? 'Stop pattern' : 'Hear pattern'}
      data-on={on || undefined}
      disabled={disabled}
      onClick={() => preview(!on)}
    >
      <Icon name={on ? 'stop' : 'play'} />
    </button>
  );
}

/** Saves a pattern as a WAV file of its instrument alone, without automation and effects */
export function SaveWavButton({
  track,
  disabled,
  save,
}: {
  track: ProjectTrack;
  disabled?: boolean;
  save: () => void;
}) {
  // External gear makes no sound in the browser.
  const silent = isMidiTrack(track);
  const label = silent ? 'A MIDI track has no sound to save' : 'Save pattern as raw WAV';
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      disabled={disabled || silent}
      onClick={save}
    >
      <Icon name="download" />
    </button>
  );
}

/** The notes of one bar of a pattern in small */
const CellNotes = memo(function CellNotes({
  pattern,
  from,
  length,
}: {
  pattern: Pattern;
  from: number;
  length: number;
}) {
  const pitches = [...new Set(pattern.notes.map(({ pitch }) => pitch))].sort((a, b) => b - a);
  const row = 100 / Math.max(4, pitches.length);
  // A pattern that is shorter than the bar starts again inside it.
  const first = Math.floor(from / pattern.lengthTicks);
  const rounds = Math.ceil((from + length) / pattern.lengthTicks) - first;
  return (
    <span className="cell-notes" aria-hidden="true">
      {Array.from({ length: rounds }, (_, round) =>
        pattern.notes.map((note) => ({
          ...note,
          id: `${round}-${note.id}`,
          startTick: note.startTick + (first + round) * pattern.lengthTicks,
        })),
      )
        .flat()
        .filter(({ startTick }) => startTick >= from && startTick < from + length)
        .map(({ id, pitch, startTick, durationTicks }) => (
          <i
            key={id}
            style={{
              left: `${((startTick - from) / length) * 100}%`,
              width: `${(Math.min(durationTicks, from + length - startTick) / length) * 100}%`,
              top: `${pitches.indexOf(pitch) * row}%`,
              height: `${row}%`,
            }}
          />
        ))}
    </span>
  );
});

/**
 * One cell for each visible bar of a track, with the notes and the number of its pattern. The
 * right edge of the selected pattern repeats it over the next bars.
 */
export function PatternLane({
  project,
  track,
  columns,
  width,
  playhead,
  selected,
  select,
  edit,
}: {
  project: Project;
  track: ProjectTrack;
  columns: readonly number[];
  width: number;
  playhead: number;
  /** The bar that the note editor shows, when it shows this track */
  selected?: number;
  select: (trackId: string, column: number) => void;
  edit: EditProject;
}) {
  const [dragged, setDragged] = useState<number>();
  const { cells, numbers, patterns } = useMemo(() => {
    const bank = patternBank(project, track.id);
    return {
      cells: patternCells(project, track.id),
      numbers: patternNumbers(bank),
      patterns: new Map(bank.map((pattern) => [pattern.id, pattern])),
    };
  }, [project, track.id]);
  const bar = project.ppq * 4;
  const cell = selected === undefined ? undefined : cells[selected];
  const clip = project.clips.find(({ id }) => id === cell?.clipId);
  const pattern = cell && patterns.get(cell.patternId);

  function handle(clip: Clip, pattern: Pattern) {
    const length = repeatTicks(project, pattern);
    const repeats = clipRepeats(project, clip);
    const shown = dragged ?? repeats;
    const most = Math.ceil((project.durationTicks - clip.startTick) / length);
    const left = clip.startTick / bar;
    const edge = (count: number) => Math.min(cells.length, left + (count * length) / bar) * width;
    function repeat(count: number) {
      const next = Math.max(1, Math.min(most, count));
      if (next === repeats || !edit({ type: 'repeat-pattern', clipId: clip.id, repeats: next }))
        return;
      const last = left + ((next - 1) * length) / bar;
      if (selected! > last) select(track.id, last);
    }
    function countAt(event: PointerEvent<HTMLButtonElement>) {
      const lane = event.currentTarget.parentElement!.getBoundingClientRect().left;
      const end = (event.clientX - lane) / width - left;
      return Math.max(1, Math.min(most, Math.round((end * bar) / length)));
    }
    return (
      <>
        {dragged !== undefined && (
          <span
            className="repeat-preview"
            aria-hidden="true"
            style={{ left: left * width, width: edge(shown) - left * width }}
          >
            {shown}×
          </span>
        )}
        <button
          type="button"
          className="clip-resize repeat-handle"
          aria-label={`Repeat pattern of ${track.name}, now ${repeats} times`}
          title="Drag to repeat the pattern, or use Left and Right"
          style={{ left: edge(shown) }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) setDragged(countAt(event));
          }}
          onPointerUp={() => {
            if (dragged !== undefined) repeat(dragged);
            setDragged(undefined);
          }}
          onPointerCancel={() => setDragged(undefined)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            repeat(repeats + (event.key === 'ArrowLeft' ? -1 : 1));
          }}
        >
          <Icon name="repeat" />
        </button>
      </>
    );
  }

  return (
    <>
      {columns
        .filter((column) => column < cells.length)
        .map((column) => {
          const cell = cells[column];
          const pattern = cell && patterns.get(cell.patternId);
          const number = cell && numbers.get(cell.patternId);
          const loop = pattern && patternLoopName(project, track, pattern);
          return (
            <button
              key={column}
              type="button"
              className="pattern-cell"
              title={loop}
              aria-label={`${track.name}, bar ${column + 1}, ${number ? `pattern ${number}` : 'empty'}${loop ? `, loop ${loop}` : ''}`}
              aria-pressed={column === selected}
              data-playing={column + 1 === playhead || undefined}
              style={
                {
                  left: column * width,
                  width,
                  ...(number && { '--pattern-color': patternColor(project, track, number) }),
                } as CSSProperties
              }
              onClick={() => select(track.id, column)}
            >
              {pattern && (
                <>
                  {cell.start === column && width >= 20 && <small>{number}</small>}
                  <CellNotes
                    pattern={pattern}
                    from={cell.played % pattern.lengthTicks}
                    length={bar}
                  />
                </>
              )}
            </button>
          );
        })}
      {clip && pattern && !track.locked && handle(clip, pattern)}
    </>
  );
}
