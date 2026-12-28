import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { patternBank, patternCells } from '../shared/pattern-workflow.js';
import type { Pattern, Project, ProjectTrack } from '../shared/project.js';
import { randomAcidNotes } from '../shared/random-acid.js';
import { AddTrack, patternColor, TrackName, TrackSound, trackEditor } from './track-controls.js';
import { editorId } from './editor-controls.js';
import type { EditProject } from './editor-controls.js';
import { useDragScroll } from './drag-scroll.js';
import type { TimelineAudio } from './playback.js';

const CELL = 44;
const OVERSCAN = 6;

function acidPart(track: ProjectTrack) {
  if (track.channel === 9) return 'drums';
  const low =
    track.role === 'bass' ||
    (track.role !== 'lead' && ['acid', 'sub', 'deep'].includes(track.presetId ?? ''));
  return low ? 'bass' : 'lead';
}

/** Numbered pattern banks for each track, and the order in which a song plays them */
export function PatternArranger({
  audio,
  project,
  loopBars,
  setLoopBars,
  playhead,
  track: activeTrack,
  selected,
  select,
  edit,
}: {
  audio: TimelineAudio;
  project: Project;
  loopBars: { start: number; end: number };
  setLoopBars: (range: { start: number; end: number }) => void;
  playhead: number;
  track?: ProjectTrack;
  selected: (trackId: string) => Pattern | undefined;
  select: (trackId: string, patternId?: string) => void;
  edit: EditProject;
}) {
  const [addingTrack, setAddingTrack] = useState(false);
  const [viewport, setViewport] = useState({ start: 0, end: 40 });
  const region = useRef<HTMLDivElement>(null);
  const panning = useDragScroll((target) => !target.closest('.order-label'), 'x');
  const bar = project.ppq * 4;
  const bars = Math.ceil((project.songEndTick ?? project.durationTicks) / bar);
  const lanes = useMemo(
    () =>
      new Map(
        project.tracks.map(({ id }) => {
          const bank = patternBank(project, id);
          return [
            id,
            {
              bank,
              numbers: new Map(bank.map((pattern, index) => [pattern.id, index + 1])),
              cells: patternCells(project, id),
            },
          ];
        }),
      ),
    [project],
  );

  useEffect(() => {
    const element = region.current;
    if (!element) return;
    const update = () => {
      const start = Math.max(0, Math.floor(element.scrollLeft / CELL) - OVERSCAN);
      const end = Math.ceil((element.scrollLeft + element.clientWidth) / CELL) + OVERSCAN;
      setViewport((current) =>
        current.start === start && current.end === end ? current : { start, end },
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, []);

  const columns = Array.from(
    { length: Math.max(0, Math.min(bars, viewport.end) - viewport.start) },
    (_, index) => index + viewport.start,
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

  const activePattern = activeTrack && selected(activeTrack.id);
  const uses = project.clips.some(({ patternId }) => patternId === activePattern?.id);

  function place(track: ProjectTrack, column: number) {
    const pattern = selected(track.id);
    if (!pattern) return;
    const current = lanes.get(track.id)?.cells[column];
    edit({
      type: 'place-pattern',
      trackId: track.id,
      startTick: column * bar,
      patternId: current?.patternId === pattern.id ? null : pattern.id,
    });
    if (activeTrack?.id !== track.id) select(track.id, pattern.id);
  }

  return (
    <div className="editor-stack">
      <section className="pattern-banks" aria-label="Pattern banks">
        <div className="pattern-banks-header">
          <h3>Patterns</h3>
          {project.tracks.some(({ channel }) => channel === 9) && audio.drumKit}
          <button
            type="button"
            aria-expanded={addingTrack}
            onClick={() => setAddingTrack(!addingTrack)}
          >
            Add track
          </button>
        </div>
        {addingTrack && (
          <AddTrack project={project} edit={edit} close={() => setAddingTrack(false)} />
        )}
        {project.tracks.map((track) => {
          const { bank } = lanes.get(track.id)!;
          const active = track.id === activeTrack?.id;
          return (
            <div
              key={track.id}
              className="pattern-bank"
              role="group"
              aria-label={`${track.name} patterns`}
              data-active={active || undefined}
            >
              <div className="pattern-bank-track">
                <TrackName track={track} edit={edit} />
                <TrackSound track={track} edit={edit} />
              </div>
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
                  aria-label={`New pattern for ${track.name}`}
                  onClick={() => add(track, [])}
                >
                  New
                </button>
                <button
                  type="button"
                  disabled={track.locked}
                  aria-label={`Random pattern for ${track.name}`}
                  onClick={() => randomize(track)}
                >
                  Random
                </button>
              </div>
            </div>
          );
        })}
        {activeTrack && activePattern && (
          <div className="editor-actions" role="group" aria-label="Selected pattern">
            <span>
              {activeTrack.name} · Pattern{' '}
              {lanes.get(activeTrack.id)?.numbers.get(activePattern.id)}
              {!uses && ' · Not in the song'}
            </span>
            <button
              type="button"
              disabled={activeTrack.locked}
              onClick={() =>
                add(
                  activeTrack,
                  activePattern.notes.map((note) => ({ ...note, locked: false })),
                  activePattern.lengthTicks,
                )
              }
            >
              Duplicate pattern
            </button>
            <button
              type="button"
              disabled={activeTrack.locked}
              onClick={() => {
                if (uses && !window.confirm('Delete this pattern from the bank and the song?'))
                  return;
                edit({ type: 'delete-pattern', patternId: activePattern.id });
              }}
            >
              Delete pattern
            </button>
          </div>
        )}
      </section>
      {project.tracks.length > 0 && (
        <section className="pattern-order" aria-label="Song order">
          <div className="pattern-banks-header">
            <h3>Song order</h3>
            <label>
              Song length (bars)
              <input
                key={bars}
                type="number"
                min={1}
                max={999}
                defaultValue={bars}
                onBlur={({ currentTarget: input }) => {
                  if (!input.validity.valid || !Number.isInteger(input.valueAsNumber))
                    input.value = String(bars);
                  else if (input.valueAsNumber !== bars)
                    edit({ type: 'set-song-end', tick: input.valueAsNumber * bar });
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
            </label>
            <button type="button" onClick={() => setLoopBars({ start: 1, end: bars })}>
              Loop whole song
            </button>
          </div>
          <p>
            Select a pattern, then a bar to place it. Select the same bar again to clear it. Select
            a section or bar number to set the loop.
          </p>
          <div ref={region} className="order-scroll" {...panning}>
            <div className="order-grid" style={{ '--bars': bars } as CSSProperties}>
              {project.sections.length > 0 && (
                <div className="order-row">
                  <span className="order-label">Section</span>
                  <div className="order-lane">
                    {project.sections
                      .filter(({ startTick }) => startTick < bars * bar)
                      .map((section) => {
                        const start = Math.floor(section.startTick / bar);
                        const end = Math.min(
                          bars,
                          Math.ceil((section.startTick + section.durationTicks) / bar),
                        );
                        return (
                          <button
                            key={section.id}
                            type="button"
                            className="order-section"
                            title={`Loop ${section.label}`}
                            aria-pressed={loopBars.start === start + 1 && loopBars.end === end}
                            style={{ left: start * CELL, width: (end - start) * CELL }}
                            onClick={() => setLoopBars({ start: start + 1, end })}
                          >
                            <span>{section.label}</span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
              <div className="order-row">
                <span className="order-label">Bar</span>
                <div className="order-lane">
                  {columns.map((column) => (
                    <button
                      key={column}
                      type="button"
                      className="order-bar"
                      style={{ left: column * CELL }}
                      aria-label={`Loop bar ${column + 1}`}
                      aria-current={column + 1 === playhead ? 'location' : undefined}
                      data-loop={
                        (column + 1 >= loopBars.start && column + 1 <= loopBars.end) || undefined
                      }
                      onClick={() => setLoopBars({ start: column + 1, end: column + 1 })}
                    >
                      {column + 1}
                    </button>
                  ))}
                </div>
              </div>
              {project.tracks.map((track) => {
                const { cells, numbers } = lanes.get(track.id)!;
                return (
                  <div className="order-row" key={track.id}>
                    <span className="order-label">{track.name}</span>
                    <div className="order-lane">
                      {columns.map((column) => {
                        const cell = cells[column];
                        const number = cell && numbers.get(cell.patternId);
                        return (
                          <button
                            key={column}
                            type="button"
                            className="order-cell"
                            disabled={track.locked || !selected(track.id)}
                            aria-label={`${track.name}, bar ${column + 1}, ${number ? `pattern ${number}` : 'empty'}`}
                            data-playing={column + 1 === playhead || undefined}
                            style={
                              {
                                left: column * CELL,
                                ...(number && { '--pattern-color': patternColor(number) }),
                              } as CSSProperties
                            }
                            onClick={() => place(track, column)}
                          >
                            {cell ? (cell.first ? number : '–') : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
      {!project.tracks.length && <p>Add a track to start writing patterns.</p>}
    </div>
  );
}
