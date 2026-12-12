import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { composeProject, DEFAULT_BRIEF, GENRES } from '../shared/music.js';
import type { Brief } from '../shared/music.js';
import { exportMidi } from '../shared/midi.js';
import { compileProject } from '../shared/project.js';
import { playExcerpt } from './preview.js';
import { accountRequest } from './account.js';
import { Workspace } from './workspace.js';
import './style.css';

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function newComposition(brief: Brief) {
  const projectId = `project-${crypto.getRandomValues(new Uint32Array(4)).join('-')}`;
  return { project: composeProject(brief, projectId), genre: brief.genre };
}

function LocalStudio() {
  const [brief, setBrief] = useState<Brief>(DEFAULT_BRIEF);
  const [{ project, genre }, setComposition] = useState(() => newComposition(DEFAULT_BRIEF));
  const song = useMemo(() => compileProject(project), [project]);
  const bar = song.ppq * 4;
  const [status, setStatus] = useState('Offline composition ready.');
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
        (16 * 60 * 1000) / song.bpm + 350,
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
    const bytes = exportMidi(project);
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(bytes).buffer], { type: 'audio/midi' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download =
      (project.title.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'aeontune') + '.mid';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main>
      <header>
        <div>
          <h1>AeonTune</h1>
          <p>Composition studio</p>
        </div>
        <span className="tag" title={__BUILD_SHA__ || undefined}>
          {__BUILD_VERSION__}
        </span>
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
          onClick={() => {
            try {
              const next = newComposition(brief);
              stopPreview();
              setComposition(next);
              setStatus('Deterministic arrangement created.');
            } catch {
              setStatus('Check the composition fields.');
            }
          }}
        >
          Generate offline
        </button>
        <div className="ai">
          <p>AI is disabled until Google sign-in and beta access controls are ready.</p>
        </div>
        <p role="status">{status}</p>
      </section>
      <section>
        <div className="arrangement-title">
          <div>
            <h2>{project.title}</h2>
            <p>
              {genre} · {song.bpm} BPM · {KEYS[project.key.root]} {project.key.mode} ·{' '}
              {song.duration / bar} bars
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
            <div className="cell heading" key={s.id}>
              {s.name}
              <small>Bar {s.tick / bar + 1}</small>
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
                  <div key={s.id} className="cell">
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

type Session = { previewPath?: string } & (
  | { authenticated: false; loginAvailable: boolean }
  | { authenticated: true; loginAvailable: true; user: { email: string; subject: string } }
);

function usesCurrentPreview(session: Session) {
  return !__PR_PREVIEW__ || session.previewPath === window.location.pathname;
}

function SessionGate() {
  const [status, setStatus] = useState('Checking session…');
  const [session, setSession] = useState<Session>();

  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const signal = controller.signal;
        const response = await accountRequest('/api/v1/session', { signal, credentials: 'omit' });
        const availability = (await response.json()) as Session;
        if (!availability.loginAvailable) {
          if (!signal.aborted) setStatus('Google sign-in is unavailable.');
          return;
        }
        if (!usesCurrentPreview(availability)) {
          if (!signal.aborted) setStatus('This PR is not the active test preview.');
          return;
        }
        const signedInResponse = await accountRequest('/api/v1/session', { signal });
        const value = (await signedInResponse.json()) as Session;
        if (signal.aborted) return;
        if (!usesCurrentPreview(value)) {
          setStatus('This PR is not the active test preview.');
          return;
        }
        setSession(value);
        setStatus(
          value.loginAvailable ? 'Sign in to open the studio.' : 'Google sign-in is unavailable.',
        );
      } catch {
        if (!controller.signal.aborted) setStatus('Sign-in service unavailable.');
      }
    }
    void check();
    return () => controller.abort();
  }, []);

  if (session?.authenticated) {
    return (
      <Workspace
        user={session.user}
        signOut={() => {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          setSession({ authenticated: false, loginAvailable: true });
          setStatus('Sign in to open the studio.');
        }}
      />
    );
  }

  if (__PUBLIC_LANDING__) {
    return <PublicLanding loginAvailable={session?.loginAvailable === true} />;
  }

  return (
    <main>
      <header>
        <div>
          <h1>AeonTune</h1>
          <p>{__PR_PREVIEW__ ? 'Test studio' : 'Electronic music composition and arrangement.'}</p>
        </div>
        <span className="tag" title={__BUILD_SHA__ || undefined}>
          {__BUILD_VERSION__}
        </span>
      </header>
      <section>
        <h2>Sign-in required</h2>
        <p role="status">{status}</p>
        <button
          disabled={!session?.loginAvailable}
          onClick={() => window.location.assign(__API_URL__ + '/auth/google/start')}
        >
          Sign in with Google
        </button>
        <p>
          <a href="https://previews.aeontune.com/">Development previews</a>
        </p>
        <p>
          <a href="https://github.com/aeontune/aeontune">Source code</a>
        </p>
      </section>
    </main>
  );
}

function PublicLanding({ loginAvailable }: { loginAvailable: boolean }) {
  return (
    <main>
      <header>
        <h1>AeonTune</h1>
        <span className="tag">{__BUILD_VERSION__}</span>
      </header>
      <section aria-label="About AeonTune">
        <p>AeonTune is an electronic music composition and arrangement studio in development.</p>
        {loginAvailable ? (
          <button onClick={() => window.location.assign(__API_URL__ + '/auth/google/start')}>
            Sign in with Google
          </button>
        ) : (
          <p>The studio is currently available in development previews.</p>
        )}
        <p>
          <a href="https://github.com/aeontune/aeontune">Source code</a>
        </p>
      </section>
    </main>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(import.meta.env.DEV ? <LocalStudio /> : <SessionGate />);
