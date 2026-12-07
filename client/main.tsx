import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { compose, DEFAULT_BRIEF, GENRES, validateBrief, BAR } from '../shared/music.js';
import type { Brief, Song } from '../shared/music.js';
import { exportMidi } from '../shared/midi.js';
import { playExcerpt } from './preview.js';
import './style.css';

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function App() {
  const [brief, setBrief] = useState<Brief>(DEFAULT_BRIEF);
  const [song, setSong] = useState<Song>(() => compose(DEFAULT_BRIEF));
  const [prompt, setPrompt] = useState('');
  const [token, setToken] = useState('');
  const [status, setStatus] = useState('Offline composition ready.');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const playGeneration = useRef(0);

  const stopPreview = () => {
    playGeneration.current++;
    stop.current?.();
    stop.current = null;
    setPlaying(false);
  };
  useEffect(
    () => () => {
      playGeneration.current++;
      stop.current?.();
    },
    [],
  );
  const change = <K extends keyof Brief>(key: K, value: Brief[K]) =>
    setBrief((old) => ({ ...old, [key]: value }));

  async function generateAI() {
    setBusy(true);
    setStatus('Requesting AI composition…');
    try {
      const response = await fetch(__API_URL__ + '/api/v1/compose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ prompt }),
        signal: AbortSignal.timeout(55000),
      });
      if (!response.ok) throw new Error('AI request failed (HTTP ' + response.status + ')');
      const result = await response.json();
      const next = validateBrief(result.brief);
      stopPreview();
      setBrief(next);
      setSong(compose(next));
      setStatus('AI brief compiled into a MIDI arrangement.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'AI generation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function preview() {
    stopPreview();
    const generation = playGeneration.current;
    try {
      setPlaying(true);
      const cancel = await playExcerpt(song);
      if (playGeneration.current !== generation) {
        cancel();
        return;
      }
      const timer = window.setTimeout(
        () => {
          if (playGeneration.current === generation) {
            stop.current = null;
            setPlaying(false);
          }
        },
        ((((4 * BAR) / song.ppq) * 60) / song.brief.bpm) * 1000 + 350,
      );
      stop.current = () => {
        window.clearTimeout(timer);
        cancel();
      };
    } catch {
      if (playGeneration.current === generation) {
        setPlaying(false);
        setStatus('Audio playback unavailable.');
      }
    }
  }

  function download() {
    const bytes = exportMidi(song);
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(bytes).buffer], { type: 'audio/midi' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download =
      (song.brief.title.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'aeontune') +
      '.mid';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main>
      <header>
        <div>
          <h1>AeonTune</h1>
          <p>Composition studio · Foundation 0.1.0</p>
        </div>
        <span className="tag">Prototype</span>
      </header>
      <section>
        <h2>Compose</h2>
        <div className="fields">
          <label>
            Title
            <input
              maxLength={100}
              value={brief.title}
              onChange={(e) => change('title', e.target.value)}
            />
          </label>
          <label>
            Genre
            <select
              value={brief.genre}
              onChange={(e) => change('genre', e.target.value as Brief['genre'])}
            >
              {GENRES.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
          <label>
            BPM
            <input
              type="number"
              min={100}
              max={160}
              value={brief.bpm}
              onChange={(e) => change('bpm', Number(e.target.value))}
            />
          </label>
          <label>
            Key
            <select value={brief.root} onChange={(e) => change('root', Number(e.target.value))}>
              {KEYS.map((k, i) => (
                <option key={k} value={i}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label>
            Mode
            <select
              value={brief.mode}
              onChange={(e) => change('mode', e.target.value as Brief['mode'])}
            >
              <option>minor</option>
              <option>major</option>
            </select>
          </label>
          <label>
            Bars per section
            <select
              value={brief.barsPerSection}
              onChange={(e) =>
                change('barsPerSection', Number(e.target.value) as Brief['barsPerSection'])
              }
            >
              {[8, 16, 32].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            try {
              const next = compose(brief);
              stopPreview();
              setSong(next);
              setStatus('Deterministic arrangement created.');
            } catch {
              setStatus('Check the composition fields.');
            }
          }}
        >
          Generate offline
        </button>
        <div className="ai">
          <label>
            AI prompt
            <textarea
              maxLength={4000}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="A melancholic progressive house track, 124 BPM, F minor…"
            />
          </label>
          <label>
            API access token
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          <button disabled={busy || !prompt.trim() || !token} onClick={() => void generateAI()}>
            {busy ? 'Composing…' : 'Generate with AI'}
          </button>
          <p>AI requires a configured backend. The access token stays in memory.</p>
        </div>
        <p role="status">{status}</p>
      </section>
      <section>
        <div className="arrangement-title">
          <div>
            <h2>{song.brief.title}</h2>
            <p>
              {song.brief.genre} · {song.brief.bpm} BPM · {KEYS[song.brief.root]} {song.brief.mode}{' '}
              · {song.duration / BAR} bars
            </p>
          </div>
          <div className="actions">
            <button onClick={playing ? stopPreview : () => void preview()}>
              {playing ? 'Stop' : 'Preview 4 bars'}
            </button>
            <button onClick={download}>Export MIDI</button>
          </div>
        </div>
        <div
          className="timeline"
          role="table"
          aria-label="Arrangement"
          style={{
            gridTemplateColumns:
              'minmax(100px, 1fr) repeat(' + song.sections.length + ', minmax(90px, 2fr))',
          }}
        >
          <div className="cell heading">Track</div>
          {song.sections.map((s) => (
            <div className="cell heading" key={s.tick}>
              {s.name}
              <small>Bar {s.tick / BAR + 1}</small>
            </div>
          ))}
          {song.tracks.map((t, i) => (
            <React.Fragment key={t.id}>
              <div className="cell track">{t.name}</div>
              {song.sections.map((s) => {
                const count = t.notes.filter(
                  (n) => n.tick >= s.tick && n.tick < s.tick + s.duration,
                ).length;
                return (
                  <div key={s.tick} className="cell">
                    <div className={count ? 'clip color-' + i : 'empty'}>
                      {count ? count + ' notes' : '—'}
                    </div>
                  </div>
                );
              })}
            </React.Fragment>
          ))}
        </div>
        <p className="muted">
          Foundation preview uses basic synthesized placeholders. Full note editing, owner-supplied
          drum samples and high-quality presets are planned.
        </p>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
