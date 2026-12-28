import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import { patternBank, patternCells } from '../shared/pattern-workflow.js';
import type { Pattern, Project, ProjectTrack } from '../shared/project.js';
import { randomAcidNotes } from '../shared/random-acid.js';
import { Icon } from './icons.js';
import { patternColor, trackEditor } from './track-controls.js';
import { editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';

function acidPart(track: ProjectTrack) {
  if (track.channel === 9) return 'drums';
  const low =
    track.role === 'bass' ||
    (track.role !== 'lead' && ['acid', 'sub', 'deep'].includes(track.presetId ?? ''));
  return low ? 'bass' : 'lead';
}

/** The patterns of one track: hear, choose, add, copy and delete */
export function PatternBank({
  project,
  track,
  pattern: activePattern,
  select,
  previewing,
  preview,
  edit,
}: {
  project: Project;
  track: ProjectTrack;
  pattern?: Pattern;
  select: (trackId: string, patternId?: string) => void;
  previewing: boolean;
  preview: (on: boolean) => void;
  edit: EditProject;
}) {
  const bar = project.ppq * 4;
  const bank = useMemo(() => patternBank(project, track.id), [project, track.id]);

  function add(notes: Pattern['notes'], lengthTicks = bar) {
    const pattern: Pattern = {
      id: editorId('pattern'),
      lengthTicks,
      type: track.channel === 9 ? 'drums' : trackEditor(track) === 'mono' ? 'mono' : 'piano',
      trackId: track.id,
      notes: notes.map((note) => ({ ...note, id: editorId('note') })),
    };
    if (edit({ type: 'add-pattern', pattern })) select(track.id, pattern.id);
  }

  function randomize() {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    add(
      randomAcidNotes(acidPart(track), seed, project.key, project.ppq).map((note) => ({
        ...note,
        id: '',
      })),
    );
  }

  const uses = project.clips.some(
    ({ patternId }) => activePattern && patternId === activePattern.id,
  );

  return (
    <div className="pattern-bank" role="group" aria-label={`${track.name} patterns`}>
      <PreviewButton on={previewing} disabled={!activePattern} preview={preview} />
      {bank.map((pattern, index) => (
        <button
          key={pattern.id}
          type="button"
          className="pattern-chip"
          aria-label={`Pattern ${index + 1}`}
          aria-pressed={activePattern?.id === pattern.id}
          style={{ '--pattern-color': patternColor(project, track, index + 1) } as CSSProperties}
          onClick={() => select(track.id, pattern.id)}
        >
          {index + 1}
        </button>
      ))}
      <div className="button-group" role="group" aria-label="Pattern actions">
        <button
          type="button"
          className="icon-button"
          aria-label={`New pattern for ${track.name}`}
          title="New pattern"
          disabled={track.locked}
          onClick={() => add([])}
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={`Random pattern for ${track.name}`}
          title="Random pattern"
          disabled={track.locked}
          onClick={randomize}
        >
          <Icon name="random" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Duplicate pattern"
          title="Duplicate pattern"
          disabled={track.locked || !activePattern}
          onClick={() =>
            activePattern &&
            add(
              activePattern.notes.map((note) => ({ ...note, locked: false })),
              activePattern.lengthTicks,
            )
          }
        >
          <Icon name="copy" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Delete pattern"
          title="Delete pattern"
          disabled={track.locked || !activePattern}
          onClick={() => {
            if (
              !activePattern ||
              (uses && !window.confirm('Delete this pattern from the bank and the song?'))
            )
              return;
            edit({ type: 'delete-pattern', patternId: activePattern.id });
          }}
        >
          <Icon name="remove" />
        </button>
      </div>
      {activePattern && !uses && <small>Not in the song</small>}
    </div>
  );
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

/** One cell for each visible bar of a track, with the number of the pattern that plays there */
export function PatternLane({
  project,
  track,
  columns,
  width,
  playhead,
  active,
  selected,
  select,
  edit,
}: {
  project: Project;
  track: ProjectTrack;
  columns: readonly number[];
  width: number;
  playhead: number;
  /** Whether the note editor shows this track */
  active: boolean;
  selected?: Pattern;
  select: (trackId: string, patternId?: string) => void;
  edit: EditProject;
}) {
  const { cells, numbers } = useMemo(
    () => ({
      cells: patternCells(project, track.id),
      numbers: new Map(patternBank(project, track.id).map(({ id }, index) => [id, index + 1])),
    }),
    [project, track.id],
  );
  function place(column: number) {
    // The first click on another track only opens it, with the pattern of that bar.
    if (!active) {
      select(track.id, cells[column]?.patternId);
      return;
    }
    if (!selected) return;
    edit({
      type: 'place-pattern',
      trackId: track.id,
      startTick: column * project.ppq * 4,
      patternId: cells[column]?.patternId === selected.id ? null : selected.id,
    });
    select(track.id, selected.id);
  }
  return columns
    .filter((column) => column < cells.length)
    .map((column) => {
      const cell = cells[column];
      const number = cell && numbers.get(cell.patternId);
      return (
        <button
          key={column}
          type="button"
          className="pattern-cell"
          disabled={active && (track.locked || !selected)}
          aria-label={`${track.name}, bar ${column + 1}, ${number ? `pattern ${number}` : 'empty'}`}
          data-playing={column + 1 === playhead || undefined}
          style={
            {
              left: column * width,
              width,
              ...(number && { '--pattern-color': patternColor(project, track, number) }),
            } as CSSProperties
          }
          onClick={() => place(column)}
        >
          {cell ? (cell.first ? number : '–') : ''}
        </button>
      );
    });
}
