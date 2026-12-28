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

/** Numbered pattern banks of the tracks that use the pattern workflow */
export function PatternBanks({
  project,
  track: activeTrack,
  selected,
  select,
  edit,
}: {
  project: Project;
  track?: ProjectTrack;
  selected: (trackId: string) => Pattern | undefined;
  select: (trackId: string, patternId?: string) => void;
  edit: EditProject;
}) {
  const bar = project.ppq * 4;
  const tracks = project.tracks.filter(({ workflow }) => workflow === 'pattern');
  const banks = useMemo(
    () => new Map(project.tracks.map(({ id }) => [id, patternBank(project, id)])),
    [project],
  );

  function add(track: ProjectTrack, notes: Pattern['notes'], lengthTicks = bar) {
    const pattern: Pattern = {
      id: editorId('pattern'),
      lengthTicks,
      type: track.channel === 9 ? 'drums' : trackEditor(track) === 'mono' ? 'mono' : 'piano',
      trackId: track.id,
      notes: notes.map((note) => ({ ...note, id: editorId('note') })),
    };
    if (edit({ type: 'add-pattern', pattern })) select(track.id, pattern.id);
  }

  function randomize(track: ProjectTrack) {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    add(
      track,
      randomAcidNotes(acidPart(track), seed, project.key, project.ppq).map((note) => ({
        ...note,
        id: '',
      })),
    );
  }

  const activePattern = activeTrack?.workflow === 'pattern' && selected(activeTrack.id);
  const uses = project.clips.some(
    ({ patternId }) => activePattern && patternId === activePattern.id,
  );

  if (!tracks.length) return null;
  return (
    <section className="pattern-banks" aria-label="Pattern banks">
      <header className="panel-bar">
        <h3>Patterns</h3>
        {activeTrack && activePattern && (
          <div className="panel-tools" role="group" aria-label="Selected pattern">
            <span>
              {activeTrack.name} · Pattern{' '}
              {(banks.get(activeTrack.id)?.indexOf(activePattern) ?? 0) + 1}
              {!uses && ' · Not in the song'}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="Duplicate pattern"
              title="Duplicate pattern"
              disabled={activeTrack.locked}
              onClick={() =>
                add(
                  activeTrack,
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
              disabled={activeTrack.locked}
              onClick={() => {
                if (uses && !window.confirm('Delete this pattern from the bank and the song?'))
                  return;
                edit({ type: 'delete-pattern', patternId: activePattern.id });
              }}
            >
              <Icon name="remove" />
            </button>
          </div>
        )}
      </header>
      {tracks.map((track) => {
        const bank = banks.get(track.id)!;
        const active = track.id === activeTrack?.id;
        return (
          <div
            key={track.id}
            className="pattern-bank"
            role="group"
            aria-label={`${track.name} patterns`}
            data-active={active || undefined}
          >
            <strong>{track.name}</strong>
            <div className="pattern-bank-list">
              {bank.map((pattern, index) => (
                <button
                  key={pattern.id}
                  type="button"
                  className="pattern-chip"
                  aria-label={`Pattern ${index + 1}`}
                  aria-pressed={selected(track.id)?.id === pattern.id}
                  style={{ '--pattern-color': patternColor(index + 1) } as CSSProperties}
                  onClick={() => select(track.id, pattern.id)}
                >
                  {index + 1}
                </button>
              ))}
              <button
                type="button"
                disabled={track.locked}
                className="icon-button"
                aria-label={`New pattern for ${track.name}`}
                title="New pattern"
                onClick={() => add(track, [])}
              >
                <Icon name="plus" />
              </button>
              <button
                type="button"
                disabled={track.locked}
                className="icon-button"
                aria-label={`Random pattern for ${track.name}`}
                title="Random pattern"
                onClick={() => randomize(track)}
              >
                <Icon name="random" />
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** One cell for each visible bar of a track, with the number of the pattern that plays there */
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
  selected?: Pattern;
  select: (trackId: string, patternId: string) => void;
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
          disabled={track.locked || !selected}
          aria-label={`${track.name}, bar ${column + 1}, ${number ? `pattern ${number}` : 'empty'}`}
          data-playing={column + 1 === playhead || undefined}
          style={
            {
              left: column * width,
              width,
              ...(number && { '--pattern-color': patternColor(number) }),
            } as CSSProperties
          }
          onClick={() => place(column)}
        >
          {cell ? (cell.first ? number : '–') : ''}
        </button>
      );
    });
}
