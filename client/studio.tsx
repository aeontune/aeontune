import { useEffect, useMemo, useRef, useState } from 'react';
import { composeProject, DEFAULT_BRIEF, GENRES } from '../shared/music.js';
import type { Brief } from '../shared/music.js';
import { exportMidi } from '../shared/midi.js';
import { compileProject } from '../shared/project.js';
import type { Project } from '../shared/project.js';
import {
  commitProjectEdit,
  createProjectHistory,
  redoProjectEdit,
  undoProjectEdit,
} from '../shared/project-edits.js';
import type { ProjectHistory } from '../shared/project-edits.js';
import { ProjectEditor } from './project-editor.js';
import type { EditProject } from './editor-controls.js';
import { editorId } from './editor-controls.js';
import { playExcerpt } from './preview.js';
import {
  createProjectLibrary,
  projectFileJson,
  ProjectConflict,
  readProjectFile,
} from './project-library.js';
import type { ProjectScope, SavedProject } from './project-library.js';

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function newProject(brief: Brief) {
  return composeProject(brief, editorId('project'));
}

function downloadFile(project: Project, extension: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const name = project.title.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'aeontune';
  anchor.href = url;
  anchor.download = name + extension;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const savedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function Studio({ subject }: { subject?: string }) {
  const [brief, setBrief] = useState<Brief>(DEFAULT_BRIEF);
  const [history, setHistory] = useState<ProjectHistory | null>(() =>
    subject === undefined ? createProjectHistory(newProject(DEFAULT_BRIEF)) : null,
  );
  const project = history?.current;
  const [opened, setOpened] = useState(0);
  const [editStatus, setEditStatus] = useState('');
  const [savedJson, setSavedJson] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<SavedProject[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileStatus, setFileStatus] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  const library = useMemo(() => {
    const scope: ProjectScope = subject === undefined ? ['offline'] : ['account', subject];
    return createProjectLibrary(scope);
  }, [subject]);
  const song = useMemo(() => project && compileProject(project), [project]);
  const [status, setStatus] = useState('');
  const [playing, setPlaying] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const playGeneration = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void library.list().then(
      (items) => {
        if (!controller.signal.aborted) setSaved(items);
      },
      () => {
        if (!controller.signal.aborted) setFileStatus('Could not read projects from this browser.');
      },
    );
    return () => controller.abort();
  }, [library]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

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

  async function preview(from?: number) {
    if (!song) return;
    stopPreview();
    const generation = playGeneration.current;
    try {
      setPlaying(true);
      const cancel = await playExcerpt(song, from);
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

  function confirmDiscard() {
    return !dirty || window.confirm('Replace the open project and discard its unsaved changes?');
  }

  function showProject(next: Project, json: string | null) {
    stopPreview();
    setHistory(createProjectHistory(next));
    setOpened((value) => value + 1);
    setEditStatus('');
    setSavedJson(json);
    setDirty(json === null);
    setStatus('');
  }

  function changeArrangement(commit: (previous: ProjectHistory) => ProjectHistory) {
    if (!history || busy) return;
    try {
      const next = commit(history);
      stopPreview();
      setHistory(next);
      setDirty(true);
      setFileStatus('');
      setEditStatus('');
      return next.current;
    } catch (error) {
      setEditStatus(error instanceof Error ? error.message : 'Project edit failed.');
    }
  }

  const edit: EditProject = (change) =>
    changeArrangement((previous) =>
      commitProjectEdit(previous, { ...change, expectedRevision: previous.current.revisionId }),
    );

  function generate(blank: boolean) {
    try {
      const next = newProject(brief);
      if (!confirmDiscard()) return;
      showProject(
        blank
          ? {
              ...next,
              patterns: [],
              clips: [],
              harmony: [],
              sections: next.sections.map((section) => ({ ...section, chordIds: [] })),
            }
          : next,
        null,
      );
      setFileStatus('');
      setStatus(
        blank ? 'Blank arrangement created.' : 'Arrangement created. Save the project to keep it.',
      );
    } catch {
      setStatus('Check the composition fields.');
    }
  }

  async function fileAction(action: (signal: AbortSignal) => Promise<void>, failure: string) {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted) return;
    setBusy(true);
    try {
      await action(signal);
    } catch (error) {
      if (!signal.aborted) {
        const message = error instanceof Error ? error.message : '';
        setFileStatus(
          error instanceof ProjectConflict
            ? 'The saved project changed in another tab. Try saving again.'
            : message === 'Invalid project schema version'
              ? 'This project uses an unsupported schema version.'
              : message === 'Project exceeds the 64 MB file limit.'
                ? message
                : failure,
        );
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function save(signal: AbortSignal, current: Project) {
    let json: string;
    try {
      json = await library.save(current, savedJson);
    } catch (error) {
      if (!(error instanceof ProjectConflict)) throw error;
      if (signal.aborted || !window.confirm('Replace the saved version of this project?')) return;
      json = await library.save(current, error.current);
    }
    if (signal.aborted) return;
    setSavedJson(json);
    setDirty(false);
    setFileStatus('Project saved on this browser.');
    setSelectedId(current.projectId);
    try {
      const items = await library.list();
      if (!signal.aborted) setSaved(items);
    } catch {
      if (!signal.aborted)
        setFileStatus('Project saved. Reload to refresh the saved project list.');
    }
  }

  async function open(signal: AbortSignal, id: string) {
    const { project: next, json } = await library.open(id);
    if (signal.aborted || !confirmDiscard()) return;
    showProject(next, json);
    setFileStatus('Saved project opened.');
  }

  async function importProject(signal: AbortSignal, file: File) {
    const next = await readProjectFile(file);
    if (signal.aborted || !confirmDiscard()) return;
    showProject(next, null);
    setFileStatus('Project imported. Save it to keep a copy in this browser.');
  }

  function exportProject(current: Project) {
    try {
      downloadFile(
        current,
        '.aeontune.json',
        new Blob([projectFileJson(current)], { type: 'application/json' }),
      );
    } catch {
      setFileStatus('Could not export this project as JSON.');
    }
  }

  const openId = saved.some(({ projectId }) => projectId === selectedId)
    ? selectedId
    : (saved[0]?.projectId ?? '');
  const bar = song ? song.ppq * 4 : 0;

  const projectHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (opened) projectHeading.current?.focus();
  }, [opened]);

  return (
    <div className="studio-layout">
      <div className="studio-tools">
        <section className="project-files" aria-labelledby="project-files-heading">
          <h2 id="project-files-heading">Project files</h2>
          <p>
            Projects are saved on this browser. Export JSON to keep a copy or move it to another
            device.
          </p>
          <div className="project-file-actions">
            <button
              type="button"
              className="button-primary"
              disabled={busy || !project}
              onClick={() =>
                project &&
                void fileAction(
                  (signal) => save(signal, project),
                  'Could not save this project in the browser.',
                )
              }
            >
              Save project
            </button>
            <button
              type="button"
              disabled={busy || !project}
              onClick={() => project && exportProject(project)}
            >
              Export project JSON
            </button>
            <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>
              Import project JSON
            </button>
            <input
              ref={inputRef}
              type="file"
              hidden
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file)
                  void fileAction(
                    (signal) => importProject(signal, file),
                    'Could not import a valid AeonTune project. The open project was kept.',
                  );
              }}
            />
          </div>
          {saved.length > 0 && (
            <div className="project-open">
              <label>
                Saved projects
                <select
                  disabled={busy}
                  value={openId}
                  onChange={(event) => setSelectedId(event.target.value)}
                >
                  {saved.map((item) => (
                    <option key={item.projectId} value={item.projectId}>
                      {item.title} · {savedDate.format(item.savedAt)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={busy || !openId}
                onClick={() =>
                  void fileAction(
                    (signal) => open(signal, openId),
                    'Could not open this saved project.',
                  )
                }
              >
                Open project
              </button>
            </div>
          )}
          <p className="project-file-status" role="status">
            {fileStatus}
          </p>
        </section>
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
          <div className="editor-actions">
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => generate(false)}
            >
              Generate offline
            </button>
            <button type="button" disabled={busy} onClick={() => generate(true)}>
              Start blank project
            </button>
          </div>
          <p role="status">{status}</p>
        </section>
      </div>
      {project && song ? (
        <section className="studio-arrangement" aria-labelledby="project-heading">
          <div className="arrangement-title">
            <div>
              <h2 id="project-heading" ref={projectHeading} tabIndex={-1}>
                {project.title}
              </h2>
              <p>
                {song.bpm} BPM · {KEYS[project.key.root]} {project.key.mode} ·{' '}
                {Number((song.duration / bar).toFixed(2))} bars{dirty && ' · Unsaved'}
              </p>
            </div>
            <div className="actions">
              <button
                className="button-primary"
                onClick={playing ? stopPreview : () => void preview()}
              >
                {playing ? 'Stop' : 'Preview 4 bars'}
              </button>
              <button
                onClick={() =>
                  downloadFile(
                    project,
                    '.mid',
                    new Blob([new Uint8Array(exportMidi(project)).buffer], { type: 'audio/midi' }),
                  )
                }
              >
                Export MIDI
              </button>
            </div>
          </div>
          <ProjectEditor
            key={opened}
            project={project}
            edit={edit}
            previewAt={(tick) => void preview(tick)}
            undo={
              history?.past.length
                ? () =>
                    changeArrangement((value) => undoProjectEdit(value, value.current.revisionId))
                : undefined
            }
            redo={
              history?.future.length
                ? () =>
                    changeArrangement((value) => redoProjectEdit(value, value.current.revisionId))
                : undefined
            }
            status={editStatus}
            busy={busy}
          />
        </section>
      ) : (
        <section className="studio-empty">
          <h2>Create or open a project</h2>
          <p>Generate an arrangement, start from a blank project or open one from Project files.</p>
        </section>
      )}
    </div>
  );
}
