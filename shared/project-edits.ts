import { validateProject } from './project.js';
import type { Project, ProjectNote } from './project.js';

type NoteFields = Pick<ProjectNote, 'pitch' | 'velocity' | 'startTick' | 'durationTicks'>;

type NoteChange =
  | { type: 'add'; id: string; fields: NoteFields }
  | { type: 'update'; noteId: string; fields: Partial<NoteFields> }
  | { type: 'delete'; noteId: string }
  | { type: 'set-note-lock'; noteId: string; locked: boolean };

export type ProjectEdit = { expectedRevision: number } & (
  | { type: 'set-track-lock'; trackId: string; locked: boolean }
  | {
      type: 'edit-notes';
      clipId: string;
      source: 'user' | 'generator';
      patternMode?: 'unique' | 'shared';
      changes: readonly NoteChange[];
    }
);

function nextRevision(project: Project, expected: number): number {
  if (project.revisionId !== expected) throw new Error('Project revision conflict');
  if (expected >= Number.MAX_SAFE_INTEGER) throw new Error('Project revision exhausted');
  return expected + 1;
}

function collectIds(project: Project): Set<string> {
  return new Set([
    project.projectId,
    ...project.tracks.map(({ id }) => id),
    ...project.clips.map(({ id }) => id),
    ...project.sections.map(({ id }) => id),
    ...project.harmony.map(({ id }) => id),
    ...project.patterns.flatMap((pattern) => [pattern.id, ...pattern.notes.map(({ id }) => id)]),
  ]);
}

function idAllocator(prefix: string, used: Set<string>): () => string {
  let sequence = 1;
  return () => {
    let id: string;
    do {
      id = `${prefix}-${sequence++}`;
    } while (used.has(id));
    used.add(id);
    return id;
  };
}

/** Apply an edit atomically to the expected revision. A shared pattern forks by default. */
export function applyProjectEdit(project: Project, edit: ProjectEdit): Project {
  const revisionId = nextRevision(project, edit.expectedRevision);
  const source = validateProject(project);
  if (edit.type === 'set-track-lock') {
    if (!source.tracks.some(({ id }) => id === edit.trackId)) throw new Error('Unknown track');
    return validateProject({
      ...source,
      revisionId,
      tracks: source.tracks.map((track) =>
        track.id === edit.trackId ? { ...track, locked: edit.locked } : track,
      ),
    });
  }
  if (
    edit.type !== 'edit-notes' ||
    (edit.source !== 'user' && edit.source !== 'generator') ||
    (edit.patternMode !== undefined &&
      edit.patternMode !== 'unique' &&
      edit.patternMode !== 'shared') ||
    !Array.isArray(edit.changes) ||
    !edit.changes.length
  ) {
    throw new Error('Invalid project edit');
  }
  const clip = source.clips.find(({ id }) => id === edit.clipId);
  if (!clip) throw new Error('Unknown clip');
  const pattern = source.patterns.find(({ id }) => id === clip.patternId)!;
  const references = source.clips.filter(({ patternId }) => patternId === pattern.id);
  const shared = edit.patternMode === 'shared';
  const targetTracks = new Set((shared ? references : [clip]).map(({ trackId }) => trackId));
  if (source.tracks.some(({ id, locked }) => locked && targetTracks.has(id))) {
    throw new Error('Edit would affect a locked track');
  }

  const notes = new Map(pattern.notes.map((note) => [note.id, note]));
  const originalIds = new Set(notes.keys());
  const used = collectIds(source);
  const generator = edit.source === 'generator';
  for (const change of edit.changes as readonly NoteChange[]) {
    if (change.type === 'add') {
      if (used.has(change.id)) throw new Error('Duplicate note ID');
      used.add(change.id);
      notes.set(change.id, {
        ...change.fields,
        id: change.id,
        origin: generator ? 'generated' : 'user',
        locked: false,
      });
      continue;
    }
    const note = notes.get(change.noteId);
    if (!note) throw new Error('Unknown note');
    if (change.type === 'set-note-lock') {
      if (generator) throw new Error('Only users can change a note lock');
      notes.set(note.id, { ...note, locked: change.locked });
      continue;
    }
    if (note.locked || (generator && note.origin === 'user')) {
      throw new Error('Edit would affect a protected note');
    }
    if (change.type === 'delete') {
      notes.delete(note.id);
    } else if (change.type === 'update') {
      const {
        pitch = note.pitch,
        velocity = note.velocity,
        startTick = note.startTick,
        durationTicks = note.durationTicks,
      } = change.fields;
      notes.set(note.id, {
        ...note,
        pitch,
        velocity,
        startTick,
        durationTicks,
        origin: generator ? 'generated' : 'user',
      });
    } else {
      throw new Error('Unknown note operation');
    }
  }

  const edited = { ...pattern, notes: [...notes.values()] };
  if (!shared && references.length > 1) {
    const newPatternId = idAllocator(`pattern-${revisionId}`, used);
    const newNoteId = idAllocator(`note-${revisionId}`, used);
    const copied = {
      ...edited,
      id: newPatternId(),
      notes: edited.notes.map((note) =>
        originalIds.has(note.id) ? { ...note, id: newNoteId() } : note,
      ),
    };
    return validateProject({
      ...source,
      revisionId,
      patterns: [...source.patterns, copied],
      clips: source.clips.map((item) =>
        item.id === clip.id ? { ...item, patternId: copied.id } : item,
      ),
    });
  }
  return validateProject({
    ...source,
    revisionId,
    patterns: source.patterns.map((item) => (item.id === pattern.id ? edited : item)),
  });
}

export interface ProjectHistory {
  readonly current: Project;
  readonly past: readonly Project[];
  readonly future: readonly Project[];
}

export function createProjectHistory(project: Project): ProjectHistory {
  return { current: validateProject(project), past: [], future: [] };
}

export function commitProjectEdit(history: ProjectHistory, edit: ProjectEdit): ProjectHistory {
  return {
    current: applyProjectEdit(history.current, edit),
    past: [...history.past, history.current],
    future: [],
  };
}

export function undoProjectEdit(history: ProjectHistory, expectedRevision: number): ProjectHistory {
  const revisionId = nextRevision(history.current, expectedRevision);
  const previous = history.past.at(-1);
  if (!previous) throw new Error('No project edit to undo');
  return {
    current: { ...previous, revisionId },
    past: history.past.slice(0, -1),
    future: [history.current, ...history.future],
  };
}

export function redoProjectEdit(history: ProjectHistory, expectedRevision: number): ProjectHistory {
  const revisionId = nextRevision(history.current, expectedRevision);
  const next = history.future[0];
  if (!next) throw new Error('No project edit to redo');
  return {
    current: { ...next, revisionId },
    past: [...history.past, history.current],
    future: history.future.slice(1),
  };
}
