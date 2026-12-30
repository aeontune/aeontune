import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../shared/project.js';
import { rangeChords } from '../shared/range-edits.js';
import { chordNames, PITCH_NAMES } from './editor-controls.js';
import { Icon } from './icons.js';
import { SongPreview } from './song-preview.js';
import type { SongPreviewState } from './song-preview.js';

/** What a proposed song would be and how it sounds, before it opens in the studio */
export function SongOutline({ project, summary }: { project: Project; summary: string }) {
  const { title, ppq, key, sections, durationTicks } = project;
  const { bpm } = project.tempoMap[0];
  const bar = ppq * 4;
  const chords = useMemo(
    () => chordNames(rangeChords(project, { startTick: 0, durationTicks: bar * 4 })),
    [project, bar],
  );
  const bars = durationTicks / bar;
  const seconds = Math.round((bars * 4 * 60) / bpm);

  const [state, setState] = useState<SongPreviewState>({ mode: 'stopped' });
  const preview = useRef<SongPreview>(undefined);
  // Another proposal, a closed form and a page change all end the sound of this one.
  useEffect(() => {
    const player = new SongPreview(setState);
    preview.current = player;
    const leave = () => player.stop();
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      player.dispose();
      setState({ mode: 'stopped' });
    };
  }, [project]);

  const on = state.mode !== 'stopped';
  const label = on ? 'Stop' : 'Hear the song';
  return (
    <section className="song-outline" aria-labelledby="song-outline-title">
      <div className="song-outline-title">
        <button
          type="button"
          className="icon-button preview-button"
          aria-label={label}
          title={label}
          data-on={on || undefined}
          onClick={() => (on ? preview.current?.stop() : void preview.current?.play(project))}
        >
          <Icon name={on ? 'stop' : 'play'} />
        </button>
        <h3 id="song-outline-title">{title}</h3>
      </div>
      <p role="status">{summary}</p>
      <p>
        {bpm} BPM, {PITCH_NAMES[key.root]} {key.mode}, {bars} bars, {Math.floor(seconds / 60)}:
        {String(seconds % 60).padStart(2, '0')}. Chords <strong>{chords}</strong>
      </p>
      <ol>
        {sections.map(({ id, label: name, startTick, durationTicks: length }) => (
          <li key={id} style={{ flexGrow: length / bar }}>
            <button
              type="button"
              title={`Hear from ${name}`}
              aria-current={
                (on && state.tick >= startTick && state.tick < startTick + length) || undefined
              }
              onClick={() => void preview.current?.play(project, startTick)}
            >
              <strong>{name}</strong> {length / bar} bars
            </button>
          </li>
        ))}
      </ol>
      {state.mode === 'loading' && <p role="status">Loading audio…</p>}
      {state.mode === 'stopped' && state.error && <p role="alert">{state.error}</p>}
    </section>
  );
}
