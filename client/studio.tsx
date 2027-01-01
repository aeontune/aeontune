import { download } from './download.js';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { composeProject, DEFAULT_BRIEF, GENRES } from '../shared/music.js';
import type { Brief, SongPlan } from '../shared/music.js';
import { AI_SONG_VERSION, parseSongProposal } from '../shared/ai-song.js';
import type { SongProposal, SongRequest } from '../shared/ai-song.js';
import { MAX_PROMPT_LENGTH } from '../shared/ai-edit.js';
import { composeRandomAcid, MAX_ACID_SEED } from '../shared/random-acid.js';
import { exportMidi } from '../shared/midi.js';
import { compileProject } from '../shared/project.js';
import type { AudioAsset, Project } from '../shared/project.js';
import {
  commitProjectEdit,
  createProjectHistory,
  redoProjectEdit,
  undoProjectEdit,
} from '../shared/project-edits.js';
import type { ProjectHistory } from '../shared/project-edits.js';
import { AiRefused, askAi } from './ai-request.js';
import { accountRequest } from './api.js';
import type { AiEditing } from './ai-panel.js';
import { EMPTY_HISTORY } from './assistant/chat-history.js';
import { setWorkspaceSizes, useWorkspaceSize } from './workspace-sizes.js';
import type { Proposal } from './ai-versions.js';
import { Icon } from './icons.js';
import { ProjectCards } from './project-cards.js';
import { ProjectEditor } from './project-editor.js';
import { SongOutline } from './song-outline.js';
import type { EditProject } from './editor-controls.js';
import { editorId } from './editor-controls.js';
import { Playback } from './playback.js';
import type { PlaybackControls } from './playback.js';
import {
  openProjectFile,
  packProject,
  PROJECT_FILE_EXTENSION,
  ProjectFileError,
} from '../shared/project-file.js';
import { browserSounds } from './audio-track/store.js';
import { soundUse } from './audio-track/unused-sounds.js';
import {
  createProjectLibrary,
  keepSounds,
  ProjectConflict,
  savedSoundHashes,
} from './project-library.js';
import type { ProjectScope, SavedProject } from './project-library.js';
import { Dropdown } from './dropdown.js';

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** The recordings of a list by name, for a message */
function soundNames(recordings: readonly AudioAsset[]) {
  const names = [...new Set(recordings.map(({ name }) => name))];
  const more = names.length - 3;
  return names.slice(0, 3).join(', ') + (more > 0 ? ` and ${more} more` : '');
}

const megabytes = (bytes: number) =>
  bytes < 100_000 ? 'less than 0.1 MB' : `${(bytes / 1_000_000).toFixed(1)} MB`;

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

function newProject(brief: Brief | SongPlan) {
  const project = composeProject(brief, editorId('project'));
  const [drums, ...instruments] = project.tracks.filter(
    (track, index) => track.channel !== 9 || index === 0,
  );
  const drumTracks = new Set(
    project.tracks.filter((track) => track.channel === 9).map((track) => track.id),
  );
  const merged = new Map<
    number,
    { clip: Project['clips'][number]; pattern: Project['patterns'][number] }
  >();
  const patterns = new Map(project.patterns.map((pattern) => [pattern.id, pattern]));
  for (const clip of project.clips) {
    if (!drumTracks.has(clip.trackId)) continue;
    const pattern = patterns.get(clip.patternId)!;
    patterns.delete(pattern.id);
    const previous = merged.get(clip.startTick);
    if (previous)
      previous.pattern = {
        ...previous.pattern,
        notes: [...previous.pattern.notes, ...pattern.notes],
      };
    else
      merged.set(clip.startTick, {
        clip: { ...clip, trackId: drums.id },
        pattern: { ...pattern, type: 'drums' },
      });
  }
  return {
    ...project,
    tracks: [
      // The drum tracks of a generated song share one drum machine.
      { ...drums, name: 'Drum machine', editor: 'drums' as const },
      ...instruments,
    ],
    clips: [...merged.values()]
      .map((item) => item.clip)
      .concat(project.clips.filter((clip) => !drumTracks.has(clip.trackId))),
    patterns: [...patterns.values(), ...[...merged.values()].map((item) => item.pattern)],
  };
}

export function Studio({
  subject,
  showStudio,
  accountControl,
  projectsOpen,
  onCloseProjects,
  onOpen,
  onUnsavedChange,
}: {
  subject?: string;
  showStudio: boolean;
  accountControl: ReactNode;
  projectsOpen: boolean;
  onCloseProjects: () => void;
  onOpen: () => void;
  onUnsavedChange: (unsaved: boolean) => void;
}) {
  const projectDialog = useRef<HTMLDialogElement>(null);
  const saveMenuId = useId();
  const [creation, setCreation] = useState<'blank' | 'local' | 'acid' | 'describe'>();
  const [brief, setBrief] = useState<Brief>(DEFAULT_BRIEF);
  const [acid, setAcid] = useState(() => ({ title: '', bpm: 120, seed: randomSeed() }));
  const [blankTitle, setBlankTitle] = useState('');
  const [blankBpm, setBlankBpm] = useState(DEFAULT_BRIEF.bpm);
  const [blankBars, setBlankBars] = useState(8);
  const [history, setHistory] = useState<ProjectHistory | null>(null);
  const project = history?.current;
  const latestHistory = useRef(history);
  latestHistory.current = history;
  const [opened, setOpened] = useState(0);
  const [editStatus, setEditStatus] = useState('');
  const [savedJson, setSavedJson] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<SavedProject[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [libraryError, setLibraryError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileStatus, setFileStatus] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  const library = useMemo(() => {
    const scope: ProjectScope = subject === undefined ? ['offline'] : ['account', subject];
    return createProjectLibrary(scope);
  }, [subject]);
  const [aiEdits, setAiEdits] = useState(false);
  const signedIn = subject !== undefined;
  const [aiSongs, setAiSongs] = useState(false);
  const [songPrompt, setSongPrompt] = useState('');
  const [songAnswer, setSongAnswer] = useState<{ request: SongRequest; proposal: SongProposal }>();
  const [askingSong, setAskingSong] = useState(false);
  const songQuestion = useRef<AbortController>(undefined);
  // A proposal belongs to its prompt.
  const songProposal =
    songAnswer?.request.prompt === songPrompt.trim() ? songAnswer.proposal : undefined;
  // The song that plays in the proposal is the one that opens in the studio.
  const proposedSong = useMemo(() => songProposal && newProject(songProposal.plan), [songProposal]);
  const [latestProposals, setProposals] = useState<readonly Proposal[]>([]);
  const [chosenVariation, setChosenVariation] = useState(0);
  const [showProposal, setShowProposal] = useState(false);
  // An edit of the project makes the proposals out of date.
  const proposals = latestProposals.filter(
    ({ plan }) => plan.expectedRevision === project?.revisionId,
  );
  const proposal = proposals.find(({ variation }) => variation === chosenVariation);
  const comparing = !!proposal && showProposal;
  const shown = comparing ? proposal.project : project;
  const song = useMemo(() => shown && compileProject(shown), [shown]);
  const [status, setStatus] = useState('');
  const [loopSelection, setLoopBars] = useState({ start: 1, end: 4 });
  const endBar = song ? Math.ceil(song.duration / (song.ppq * 4)) : 1;
  const loopBars = {
    start: Math.min(loopSelection.start, endBar),
    end: Math.min(loopSelection.end, endBar),
  };
  const [playhead, setPlayhead] = useState(1);
  const playback = useRef<PlaybackControls>(null);
  const assistantOpen = useWorkspaceSize('assistantOpen');
  const assistantWidth = useWorkspaceSize('assistantWidth');
  const assistantToggle = useRef<HTMLButtonElement>(null);
  // The chats of this visit. They are kept in memory only.
  const [chats, setChats] = useState(EMPTY_HISTORY);

  useEffect(() => {
    const dialog = projectDialog.current;
    if (!dialog) return;
    if (projectsOpen && !dialog.open) dialog.showModal();
    if (!projectsOpen && dialog.open) dialog.close();
  }, [projectsOpen]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void library.list().then(
      (items) => {
        if (!controller.signal.aborted) {
          setSaved(items);
          setLoadingLibrary(false);
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setLibraryError('Could not read projects from this browser.');
          setLoadingLibrary(false);
        }
      },
    );
    return () => controller.abort();
  }, [library]);

  useEffect(() => () => songQuestion.current?.abort(), []);

  useEffect(() => soundUse.enter(), []);

  useEffect(() => onUnsavedChange(dirty), [dirty, onUnsavedChange]);

  useEffect(() => {
    const controller = new AbortController();
    void accountRequest('/api/v1/capabilities', {
      // The hosted server tells only allowed users about AI. The local one has no accounts.
      credentials: signedIn ? 'include' : 'omit',
      signal: controller.signal,
    })
      .then((response) => response.json() as Promise<{ mockEdit?: boolean; mockSong?: boolean }>)
      .then(
        ({ mockEdit, mockSong }) => {
          setAiEdits(mockEdit === true);
          setAiSongs(mockSong === true);
        },
        () => {
          // The studio works without the server. It then offers nothing from AI.
        },
      );
    return () => controller.abort();
  }, [signedIn]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  const change = <K extends keyof Brief>(key: K, value: Brief[K]) =>
    setBrief((old) => ({ ...old, [key]: value }));

  function confirmDiscard() {
    return !dirty || window.confirm('Replace the open project and discard its unsaved changes?');
  }

  function showProject(next: Project, json: string | null) {
    playback.current?.stop();
    setLoopBars({ start: 1, end: Math.min(4, Math.ceil(next.durationTicks / (4 * next.ppq))) });
    setPlayhead(1);
    setHistory(createProjectHistory(next));
    setProposals([]);
    setOpened((value) => value + 1);
    setEditStatus('');
    setSavedJson(json);
    setDirty(json === null);
    setStatus('');
    setCreation(undefined);
    onOpen();
  }

  function changeArrangement(commit: (previous: ProjectHistory) => ProjectHistory) {
    if (!history || busy) return;
    if (comparing) {
      setEditStatus('Accept or reject the proposals, or choose Current, before you edit.');
      return;
    }
    try {
      const next = commit(history);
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

  const aiEditing: AiEditing | undefined =
    aiEdits && project
      ? {
          current: project,
          proposals,
          chosen: proposal,
          outdated: latestProposals.length > 0 && !proposals.length,
          shown: comparing,
          ask: (request, signal) => askAi('/api/v1/edit', request, signal, signedIn),
          propose(next, variation) {
            setProposals(next);
            setChosenVariation(variation);
            setShowProposal(true);
            setEditStatus('');
          },
          show(variation) {
            if (variation !== undefined) setChosenVariation(variation);
            setShowProposal(variation !== undefined);
            setEditStatus('');
          },
          accept() {
            if (!proposal || !history) return;
            const { change, expectedRevision } = proposal.plan;
            setHistory(commitProjectEdit(history, { ...change, expectedRevision }));
            setProposals([]);
            setDirty(true);
            setFileStatus('');
            setEditStatus('');
          },
          reject() {
            setProposals([]);
            setEditStatus('');
          },
        }
      : undefined;

  function generate(blank: boolean) {
    try {
      const next = newProject(
        blank
          ? { ...DEFAULT_BRIEF, title: blankTitle.trim() || 'Untitled project', bpm: blankBpm }
          : // A seed of its own gives each song its own instruments and dynamics.
            { ...brief, seed: randomSeed() },
      );
      if (!confirmDiscard()) return;
      showProject(
        blank
          ? {
              ...next,
              durationTicks: next.ppq * 4 * blankBars,
              tracks: [],
              patterns: [],
              clips: [],
              harmony: [],
              sections: [],
            }
          : next,
        null,
      );
      setFileStatus('');
    } catch {
      setStatus('Check the composition fields.');
    }
  }

  function generateAcid() {
    try {
      const title = acid.title.trim() || `Random Acid ${acid.seed}`;
      const next = composeRandomAcid({ ...acid, title }, editorId('project'));
      if (!confirmDiscard()) return;
      showProject(next, null);
      setFileStatus(`Random Acid generated from seed ${acid.seed}.`);
      setAcid((old) => ({ ...old, seed: randomSeed() }));
    } catch {
      setStatus('Check the Random Acid fields.');
    }
  }

  async function askSong(variation: number) {
    songQuestion.current?.abort();
    const controller = new AbortController();
    songQuestion.current = controller;
    const { signal } = controller;
    const request: SongRequest = { version: AI_SONG_VERSION, prompt: songPrompt.trim(), variation };
    setAskingSong(true);
    setStatus('Writing a proposal…');
    try {
      const proposal = parseSongProposal(await askAi('/api/v1/song', request, signal, signedIn));
      if (signal.aborted) return;
      setSongAnswer({ request, proposal });
      setStatus('');
    } catch (error) {
      if (!signal.aborted)
        setStatus(
          error instanceof AiRefused ? error.message : 'Could not get a proposal. Try again.',
        );
    } finally {
      if (songQuestion.current === controller) setAskingSong(false);
    }
  }

  function stopAskingSong() {
    songQuestion.current?.abort();
    setAskingSong(false);
    setStatus('');
  }

  function createSong(next: Project) {
    if (!confirmDiscard()) return;
    showProject(next, null);
    setFileStatus('');
    setSongAnswer(undefined);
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
              ? 'This project was made with an older version of AeonTune and can no longer be opened.'
              : error instanceof ProjectFileError
                ? error.message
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
    try {
      const items = await library.list();
      if (!signal.aborted) {
        setSaved(items);
        setLibraryError('');
      }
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
    const opened = await openProjectFile(file);
    if (signal.aborted || !confirmDiscard()) return;
    const missing = await keepSounds(opened, browserSounds(), signal);
    showProject(opened.project, null);
    setFileStatus(
      'Project imported. Save it to keep a copy in this browser.' +
        (missing.length ? ` The file has no sound for: ${soundNames(missing)}.` : ''),
    );
  }

  async function exportProject(signal: AbortSignal, current: Project) {
    const { file, missing } = await packProject(current, async ({ sha256 }) => {
      const sound = await browserSounds().get(sha256);
      return sound && new Uint8Array(sound.bytes);
    });
    if (signal.aborted) return;
    download(current.title, PROJECT_FILE_EXTENSION, file);
    setFileStatus(
      missing.length
        ? `Exported without the sound of ${soundNames(missing)}, which is not in this browser.`
        : 'Project exported.',
    );
  }

  async function removeUnusedSounds(signal: AbortSignal) {
    const sounds = (count: number, bytes: number) =>
      `${count} unused ${count === 1 ? 'sound' : 'sounds'} (${megabytes(bytes)})`;
    const done = await soundUse.removeUnused(
      browserSounds(),
      {
        saved: savedSoundHashes,
        open() {
          const open = latestHistory.current;
          return open ? [open.current, ...open.past, ...open.future] : [];
        },
      },
      (count, bytes) =>
        !signal.aborted &&
        window.confirm(
          `Remove ${sounds(count, bytes)} from this browser? No saved or open project uses ` +
            'them. This cannot be undone. Files that you exported keep their sounds.',
        ),
    );
    if (signal.aborted) return;
    setFileStatus(
      done.type === 'removed'
        ? `Removed ${sounds(done.count, done.bytes)}.`
        : done.type === 'none'
          ? 'Every sound in this browser is in use.'
          : done.type === 'other-tab'
            ? 'AeonTune is open in another tab, which may use sounds that are not saved. Close it and try again.'
            : '',
    );
  }

  function openSaved(id: string) {
    if (project?.projectId === id) {
      onOpen();
      return;
    }
    void fileAction((signal) => open(signal, id), 'Could not open this saved project.');
  }

  const projectHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (opened && showStudio && !projectsOpen) projectHeading.current?.focus();
  }, [opened, showStudio, projectsOpen]);

  const composeControls = (
    <>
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
          <Dropdown
            value={brief.genre}
            options={GENRES.map((genre) => ({ value: genre, label: genre }))}
            onChange={(genre) => change('genre', genre)}
          />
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
          <Dropdown
            value={brief.root}
            options={KEYS.map((key, root) => ({ value: root, label: key }))}
            onChange={(root) => change('root', root)}
          />
        </label>
        <label>
          Mode
          <Dropdown
            value={brief.mode}
            options={(['minor', 'major'] as const).map((mode) => ({ value: mode, label: mode }))}
            onChange={(mode) => change('mode', mode)}
          />
        </label>
        <label>
          Bars per section
          <Dropdown
            value={brief.barsPerSection}
            options={([8, 16, 32] as const).map((bars) => ({ value: bars, label: String(bars) }))}
            onChange={(bars) => change('barsPerSection', bars)}
          />
        </label>
      </div>
    </>
  );

  return (
    <>
      <dialog
        ref={projectDialog}
        className="project-library project-dialog"
        aria-labelledby="library-heading"
        onCancel={(event) => {
          event.preventDefault();
          onCloseProjects();
        }}
      >
        <div className="project-library-header">
          <div>
            <h2 id="library-heading">Projects</h2>
            <p>Saved on this browser.</p>
          </div>
          <div className="project-file-actions">
            <button
              type="button"
              className="button-primary"
              aria-expanded={!!creation}
              aria-controls="project-creation"
              disabled={busy}
              onClick={() => {
                if (!creation) setBlankTitle('');
                setCreation(creation ? undefined : 'blank');
                setStatus('');
                setFileStatus('');
              }}
            >
              New project
            </button>
            <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>
              Import project
            </button>
            <input
              ref={inputRef}
              type="file"
              hidden
              accept=".aeon"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file)
                  void fileAction(
                    (signal) => importProject(signal, file),
                    'Could not import an AeonTune project. Choose an .aeon file.',
                  );
              }}
            />
            <button
              type="button"
              className="icon-button"
              aria-label="Close projects"
              title="Close projects"
              onClick={onCloseProjects}
            >
              <Icon name="close" />
            </button>
          </div>
        </div>
        {projectsOpen && (
          <div id="project-creation" hidden={!creation}>
            {creation && (
              <form
                className="project-creation"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (creation === 'describe') {
                    if (proposedSong) createSong(proposedSong);
                    else void askSong(0);
                  } else if (creation === 'acid') generateAcid();
                  else generate(creation === 'blank');
                }}
              >
                <fieldset>
                  <legend>Starting point</legend>
                  <div className="project-start-options">
                    <label>
                      <input
                        type="radio"
                        name="creation"
                        checked={creation === 'blank'}
                        onChange={() => {
                          setCreation('blank');
                          setStatus('');
                        }}
                      />{' '}
                      Blank project
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="creation"
                        checked={creation === 'local'}
                        onChange={() => {
                          setCreation('local');
                          setStatus('');
                        }}
                      />{' '}
                      Local generator
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="creation"
                        checked={creation === 'acid'}
                        onChange={() => {
                          setCreation('acid');
                          setStatus('');
                        }}
                      />{' '}
                      Random Acid
                    </label>
                    {aiSongs && (
                      <label>
                        <input
                          type="radio"
                          name="creation"
                          checked={creation === 'describe'}
                          onChange={() => {
                            setCreation('describe');
                            setStatus('');
                          }}
                        />{' '}
                        Describe a song
                      </label>
                    )}
                  </div>
                </fieldset>
                {creation === 'describe' ? (
                  <>
                    <label className="song-prompt">
                      What kind of song?
                      <textarea
                        value={songPrompt}
                        maxLength={MAX_PROMPT_LENGTH}
                        rows={3}
                        required
                        disabled={askingSong}
                        placeholder="Uplifting trance in F# minor, 140 BPM"
                        onChange={(event) => setSongPrompt(event.target.value)}
                      />
                    </label>
                    <p>
                      Test generator. It understands genres, keys, tempo and words such as short,
                      long and calm, and is not AI.
                    </p>
                    {songProposal && proposedSong && (
                      <SongOutline project={proposedSong} summary={songProposal.summary} />
                    )}
                  </>
                ) : creation === 'blank' ? (
                  <div className="fields blank-project-fields">
                    <label>
                      Project name
                      <input
                        value={blankTitle}
                        maxLength={100}
                        placeholder="Untitled project"
                        onChange={(event) => setBlankTitle(event.target.value)}
                      />
                    </label>
                    <label>
                      Tempo (BPM)
                      <input
                        type="number"
                        value={blankBpm}
                        min={100}
                        max={160}
                        required
                        onChange={(event) => setBlankBpm(event.target.valueAsNumber)}
                      />
                    </label>
                    <label>
                      Length
                      <Dropdown
                        value={blankBars}
                        options={[8, 16, 32, 64, 128].map((bars) => ({
                          value: bars,
                          label: `${bars} bars`,
                        }))}
                        onChange={setBlankBars}
                      />
                    </label>
                  </div>
                ) : creation === 'acid' ? (
                  <>
                    <p>
                      Drums, bass and lead patterns with a full arrangement. The same seed recreates
                      the same song.
                    </p>
                    <div className="fields">
                      <label>
                        Project name
                        <input
                          value={acid.title}
                          maxLength={100}
                          placeholder={`Random Acid ${acid.seed}`}
                          onChange={(event) => setAcid({ ...acid, title: event.target.value })}
                        />
                      </label>
                      <label>
                        Tempo (BPM)
                        <input
                          type="number"
                          value={Number.isNaN(acid.bpm) ? '' : acid.bpm}
                          min={100}
                          max={160}
                          required
                          onChange={(event) =>
                            setAcid({ ...acid, bpm: event.target.valueAsNumber })
                          }
                        />
                      </label>
                      <label>
                        Seed
                        <input
                          type="number"
                          value={Number.isNaN(acid.seed) ? '' : acid.seed}
                          min={0}
                          max={MAX_ACID_SEED}
                          required
                          onChange={(event) =>
                            setAcid({ ...acid, seed: event.target.valueAsNumber })
                          }
                        />
                      </label>
                    </div>
                  </>
                ) : (
                  composeControls
                )}
                <div className="editor-actions">
                  <button
                    type="submit"
                    className="button-primary"
                    disabled={
                      busy || (creation === 'describe' && (askingSong || !songPrompt.trim()))
                    }
                  >
                    {creation === 'describe' && !songProposal
                      ? 'Propose'
                      : creation === 'blank' || creation === 'describe'
                        ? 'Create project'
                        : creation === 'acid'
                          ? 'Generate acid'
                          : 'Generate local'}
                  </button>
                  {creation === 'describe' && songAnswer && songProposal && (
                    <button
                      type="button"
                      disabled={askingSong}
                      onClick={() => void askSong(songAnswer.request.variation + 1)}
                    >
                      Another version
                    </button>
                  )}
                  {creation === 'acid' && (
                    <button type="button" onClick={() => setAcid({ ...acid, seed: randomSeed() })}>
                      New seed
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopAskingSong();
                      // Cancel stops a request first and closes the form after that.
                      if (!askingSong) setCreation(undefined);
                    }}
                  >
                    Cancel
                  </button>
                </div>
                {status && <p role="status">{status}</p>}
              </form>
            )}
          </div>
        )}
        {loadingLibrary && <p role="status">Loading projects…</p>}
        {libraryError && <p role="status">{libraryError}</p>}
        {fileStatus && <p role="status">{fileStatus}</p>}
        {!loadingLibrary && !libraryError && !saved.length && <p>No saved projects yet.</p>}
        <ProjectCards projects={saved} busy={busy} open={openSaved} />
        <div className="project-sounds">
          <p>
            Recordings and imported sounds stay in this browser after you remove them from a
            project.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void fileAction(
                removeUnusedSounds,
                'Could not remove unused sounds from this browser.',
              )
            }
          >
            Remove unused sounds
          </button>
        </div>
      </dialog>
      <div
        className="studio-layout"
        hidden={!showStudio}
        data-assistant={(assistantOpen && !!project) || undefined}
        style={{ '--assistant-width': assistantWidth + 'px' } as CSSProperties}
      >
        {project && shown && song ? (
          <section className="studio-arrangement" aria-labelledby="project-heading">
            <Playback
              key={`playback-${opened}`}
              controls={playback}
              loopBars={loopBars}
              playhead={setPlayhead}
              edit={edit}
              song={song}
              project={shown}
              masterGain={shown.masterGain}
              title={
                <div className="project-title">
                  <h2 id="project-heading" ref={projectHeading} tabIndex={-1}>
                    {project.title}
                  </h2>
                  <p role="status">
                    {[dirty && 'Unsaved', showStudio && fileStatus].filter(Boolean).join(' · ')}
                  </p>
                </div>
              }
              keyName={`${KEYS[project.key.root]} ${project.key.mode === 'minor' ? 'min' : 'maj'}`}
              tools={
                <>
                  <div
                    className="button-group project-history"
                    role="group"
                    aria-label="Project history"
                  >
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Undo"
                      title="Undo"
                      disabled={busy || comparing || !history?.past.length}
                      onClick={() =>
                        changeArrangement((value) =>
                          undoProjectEdit(value, value.current.revisionId),
                        )
                      }
                    >
                      <Icon name="undo" />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Redo"
                      title="Redo"
                      disabled={busy || comparing || !history?.future.length}
                      onClick={() =>
                        changeArrangement((value) =>
                          redoProjectEdit(value, value.current.revisionId),
                        )
                      }
                    >
                      <Icon name="redo" />
                    </button>
                  </div>
                  <div
                    className="button-group project-files"
                    role="group"
                    aria-label="Project files"
                  >
                    <a
                      className="button-link icon-button"
                      href="#projects"
                      aria-label="Open projects"
                      title="Open projects"
                      aria-haspopup="dialog"
                    >
                      <Icon name="folder" />
                    </a>
                    <button
                      type="button"
                      className="project-save-button"
                      aria-label="Save and export"
                      title="Save and export"
                      popoverTarget={saveMenuId}
                      data-unsaved={dirty || undefined}
                    >
                      <Icon name="save" />
                      <span>Save</span>
                    </button>
                    <div
                      id={saveMenuId}
                      className="project-save-menu"
                      role="group"
                      aria-label="Save and export"
                      popover="auto"
                    >
                      <button
                        type="button"
                        popoverTarget={saveMenuId}
                        popoverTargetAction="hide"
                        aria-label="Save project"
                        title="Save project"
                        disabled={busy}
                        onClick={() =>
                          void fileAction(
                            (signal) => save(signal, project),
                            'Could not save this project in the browser.',
                          )
                        }
                      >
                        <Icon name="save" /> Save project
                      </button>
                      <button
                        type="button"
                        popoverTarget={saveMenuId}
                        popoverTargetAction="hide"
                        aria-label="Export .aeon"
                        title="Export .aeon"
                        disabled={busy}
                        onClick={() =>
                          void fileAction(
                            (signal) => exportProject(signal, project),
                            'Could not export this project.',
                          )
                        }
                      >
                        <Icon name="download" /> Export .aeon
                      </button>
                      <button
                        type="button"
                        popoverTarget={saveMenuId}
                        popoverTargetAction="hide"
                        aria-label="Export MIDI"
                        title="Export MIDI"
                        onClick={() =>
                          download(
                            project.title,
                            '.mid',
                            new Blob([new Uint8Array(exportMidi(project)).buffer], {
                              type: 'audio/midi',
                            }),
                          )
                        }
                      >
                        <Icon name="download" /> Export MIDI
                      </button>
                      <button
                        type="button"
                        popoverTarget={saveMenuId}
                        popoverTargetAction="hide"
                        aria-label="Save WAV"
                        title="Save WAV"
                        aria-haspopup="dialog"
                        disabled={!project.tracks.length}
                        onClick={() => playback.current?.saveWav()}
                      >
                        <Icon name="download" /> Save WAV
                      </button>
                    </div>
                  </div>
                  <div className="studio-tools">
                    <button
                      ref={assistantToggle}
                      type="button"
                      className="assistant-toggle"
                      aria-label="Assistant"
                      title={assistantOpen ? 'Close the assistant' : 'Open the assistant'}
                      aria-expanded={assistantOpen}
                      aria-controls="assistant"
                      onClick={() => setWorkspaceSizes({ assistantOpen: !assistantOpen })}
                    >
                      <Icon name="chat" /> <span>Assistant</span>
                    </button>
                    {showStudio && accountControl}
                  </div>
                </>
              }
            >
              {(audio) => (
                <ProjectEditor
                  audio={audio}
                  key={`editor-${opened}`}
                  ai={aiEditing}
                  assistant={{
                    open: assistantOpen,
                    close: () => {
                      setWorkspaceSizes({ assistantOpen: false });
                      assistantToggle.current?.focus();
                    },
                    history: chats,
                    setHistory: setChats,
                  }}
                  project={shown}
                  edit={edit}
                  loopBars={loopBars}
                  setLoopBars={setLoopBars}
                  playhead={playhead}
                  status={editStatus}
                  busy={busy}
                />
              )}
            </Playback>
          </section>
        ) : (
          <section className="studio-empty">
            <div className="studio-empty-heading">
              <h2>Studio</h2>
              {showStudio && accountControl}
            </div>
            <a className="button-link" href="#projects" aria-haspopup="dialog">
              Open projects
            </a>
          </section>
        )}
      </div>
    </>
  );
}
