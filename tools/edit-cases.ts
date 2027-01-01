import {
  commitProjectEdit,
  createProjectHistory,
  redoProjectEdit,
  undoProjectEdit,
} from '../shared/project-edits.js';
import type { NoteFields, ProjectChange, ProjectHistory } from '../shared/project-edits.js';
import { newEffect } from '../shared/channel-effects.js';
import type { ChannelEffect } from '../shared/channel-effects.js';
import { validateProject } from '../shared/project.js';
import type { AudioAsset, Pattern, Project, ProjectTrack } from '../shared/project.js';
import { FIRST_LOOP, loopPattern, trackLoops } from '../shared/sampler.js';
import type { SamplerLoop } from '../shared/sampler.js';
import { seededRandom } from '../shared/seeded-random.js';
import { song } from './project-cases.js';

/*
 * Long random chains of edits, for the port of `shared/project-edits.ts` in
 * `native/crates/aeon-project`. Each step has the edit and what came of it: the words of the
 * refusal, or a hash of each part of the project that changed. The same seeds give the same edits.
 * `npm run cases:project` writes the file.
 */

export const EDIT_CASES_FILE = new URL(
  '../native/crates/aeon-project/tests/edits.json',
  import.meta.url,
);

const CHAINS = 10;
const STEPS = 220;

type Step =
  | { edit: ProjectChange | 'undo' | 'redo'; refused: string }
  | { edit: ProjectChange | 'undo' | 'redo'; parts: Record<string, number> };

const bytes = new DataView(new ArrayBuffer(8));
const encoder = new TextEncoder();

/** A hash (FNV-1a) that does not depend on the order of fields or on how numbers are written */
export function hashOf(value: unknown, hash = 0x811c9dc5): number {
  const byte = (x: number) => {
    hash = Math.imul(hash ^ x, 0x01000193) >>> 0;
  };
  if (Array.isArray(value)) {
    byte(1);
    for (const item of value) hash = hashOf(item, hash);
    byte(2);
  } else if (value && typeof value === 'object') {
    byte(3);
    for (const [key, item] of Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (item === undefined) continue;
      hash = hashOf(item, hashOf(key, hash));
    }
    byte(4);
  } else if (typeof value === 'number') {
    byte(5);
    bytes.setFloat64(0, value);
    for (let at = 0; at < 8; at++) byte(bytes.getUint8(at));
  } else if (typeof value === 'string') {
    byte(6);
    encoder.encode(value).forEach(byte);
    byte(0);
  } else byte(value === null ? 7 : value ? 8 : 9);
  return hash;
}

const partsOf = (project: Project): Record<string, number> =>
  Object.fromEntries(
    Object.entries(project)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, hashOf(value)]),
  );

/** The parts that changed. One that left has 0. */
function changedParts(before: Record<string, number>, after: Record<string, number>) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Object.fromEntries(
    [...keys]
      .filter((key) => before[key] !== after[key])
      .sort()
      .map((key) => [key, after[key] ?? 0]),
  );
}

/** Draws edits for a project. Most fit, and some do not. */
function editor(random: () => number) {
  let ids = 0;
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const chance = (share: number) => random() < share;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const share = () => int(0, 100) / 100;
  const newId = (kind: string) => `${kind}-x${++ids}`;
  /** The ID of one of these, or now and then of none */
  const idOf = (items: readonly { id: string }[] = []) =>
    items.length && !chance(0.02) ? pick(items).id : 'nobody';

  const fields = (length: number, drums = false): NoteFields => {
    const startTick = int(0, Math.max(0, length - 1));
    return {
      pitch: drums ? pick([36, 38, 42]) : int(36, 84),
      velocity: int(1, 127),
      startTick,
      durationTicks: int(1, Math.max(1, length - startTick)),
      ...(chance(0.2) && { slide: chance(0.5) }),
      ...(chance(0.2) && { accent: chance(0.5) }),
      ...(chance(0.2) && { lyric: pick(['la', 'yö-', 'hey']) }),
    };
  };
  const pattern = (track: ProjectTrack | undefined, bar: number): Pattern => {
    const lengthTicks = pick([bar, bar, 2 * bar, bar / 2, 700]);
    const drums = track?.channel === 9;
    return {
      id: newId('pattern'),
      lengthTicks,
      type: drums ? 'drums' : 'piano',
      ...(track && { trackId: track.id }),
      notes: Array.from({ length: int(0, 3) }, () => ({
        ...fields(lengthTicks, drums),
        id: newId('note'),
        origin: pick(['user', 'generated'] as const),
        locked: chance(0.05),
      })),
    };
  };
  const recording = (): AudioAsset => ({
    id: newId('audio'),
    name: pick(['Kitara', 'Vocals']),
    file: { sha256: 'a'.repeat(64), bytes: int(1, 9999), format: 'wav' },
    frames: 96_000,
    sampleRate: 48_000,
    channels: 1,
    peaks: [0, 255, 7],
  });
  const loop = (audioId: string): SamplerLoop => {
    const count = int(1, 5);
    return {
      audioId,
      start: 0,
      frames: 50 * count,
      lengthTicks: 15_360 * int(1, 8),
      source: 'transients',
      sensitivity: share(),
      slices: Array.from({ length: count }, (_, index) => ({
        start: 50 * index,
        frames: 50,
        tick: Math.floor((15_360 * index) / count),
        ...(chance(0.3) && { pitch: int(-5, 5) }),
      })),
    };
  };
  const newTrack = (kind: 'notes' | 'drums' | 'audio', channel: number): ProjectTrack => ({
    id: newId('track'),
    name: pick(['New', 'Uusi ääni']),
    kind: kind === 'audio' ? 'audio' : 'midi',
    role: kind,
    channel: kind === 'drums' ? 9 : channel,
    presetId: kind === 'audio' ? 'audio' : kind === 'drums' ? 'tr-909' : pick(['ukko', 'acid']),
    muted: false,
    solo: false,
    gain: share(),
    pan: 0,
    locked: false,
  });
  const clipFields = (project: Project) => {
    const bar = project.ppq * 4;
    const startTick = int(0, project.durationTicks / bar - (chance(0.1) ? 0 : 1)) * bar;
    return { startTick, durationTicks: pick([bar, 2 * bar, 700]) };
  };

  type Makers = {
    [Type in ProjectChange['type']]: (
      project: Project,
    ) => Omit<Extract<ProjectChange, { type: Type }>, 'type'>;
  };
  const loopOwner = ({ tracks }: Project) => tracks.find(({ sampler }) => sampler) ?? tracks[0];
  const anyPattern = (project: Project) =>
    chance(0.6) && project.clips.length
      ? { clipId: idOf(project.clips) }
      : { patternId: idOf(project.patterns) };
  const line = (project: Project, startTick = int(0, project.durationTicks - 2)) => ({
    id: newId('line'),
    text: pick(['Hei vaan', 'one two three']),
    startTick,
    durationTicks: int(1, Math.min(900, project.durationTicks - startTick)),
  });

  const makers: Makers = {
    'add-track': ({ groups }) => ({
      track: {
        ...newTrack(pick(['notes', 'drums', 'audio']), int(0, 8)),
        ...(groups && chance(0.4) && { groupId: idOf(groups) }),
      },
    }),
    'move-track': ({ tracks }) => ({ trackId: idOf(tracks), index: int(0, tracks.length) }),
    'delete-track': ({ tracks }) => ({ trackId: idOf(tracks) }),
    'rename-track': ({ tracks }) => ({
      trackId: idOf(tracks),
      name: pick(['Basso', 'Lead 2', ' ']),
    }),
    'add-group': ({ tracks }) => ({
      group: { id: newId('group'), name: 'Ryhmä', muted: false, solo: false, gain: 1, pan: 0 },
      trackIds: [...new Set(Array.from({ length: int(0, 3) }, () => idOf(tracks)))],
    }),
    'set-group': ({ groups, tracks }) => ({
      groupId: idOf(groups),
      changes: pick([
        { gain: share(), muted: chance(0.5) },
        { trimDb: int(-3, 3), name: 'Bus' },
        { filter: { enabled: true, mode: 'lowpass' as const, cutoff: share(), resonance: 0 } },
        { effects: [{ ...newEffect('compressor', newId('fx')), sidechainTrackId: idOf(tracks) }] },
      ]),
    }),
    'delete-group': ({ groups }) => ({ groupId: idOf(groups) }),
    'set-track-group': ({ tracks, groups }) => ({
      trackId: idOf(tracks),
      ...(chance(0.7) && { groupId: idOf(groups) }),
    }),
    'set-track-editor': ({ tracks }) => ({
      trackId: idOf(tracks),
      editor: pick(['drums', 'piano', 'mono', 'chords'] as const),
    }),
    'set-song-end': ({ durationTicks, ppq }) => ({
      tick: pick([durationTicks - ppq * 4, durationTicks, Math.min(durationTicks + 1920, 30_720)]),
    }),
    'set-section-marker': (project) => ({
      id: chance(0.5) ? newId('section') : idOf(project.sections),
      label: 'Kertosäe',
      tick: clipFields(project).startTick,
      ...(chance(0.5) && { role: pick(['verse', 'drop'] as const) }),
    }),
    'remove-section-marker': ({ sections }) => ({ id: idOf(sections) }),
    'resize-section': ({ sections }) => ({ id: idOf(sections), durationTicks: int(1, 5000) }),
    'resize-clip': ({ clips }) => ({
      clipId: idOf(clips),
      durationTicks: pick([480, 700, 1920, 3840]),
    }),
    'duplicate-clip': (project) => ({
      clipId: idOf(project.clips),
      startTick: clipFields(project).startTick,
    }),
    'set-track-sound': ({ tracks }) => ({
      trackId: idOf(tracks),
      ...pick([
        { presetId: 'ukko' },
        { presetId: 'acid', kind: 'notes' as const },
        { presetId: 'otava', kind: 'notes' as const },
        { presetId: 'tr-808', kind: 'drums' as const },
        { presetId: 'audio', kind: 'audio' as const },
      ]),
    }),
    'add-audio-clip': (project) => {
      const audio = chance(0.5) ? recording() : undefined;
      const tracks = project.tracks.filter(({ kind }) => kind === 'audio');
      return {
        clip: {
          id: newId('take'),
          trackId: idOf(tracks),
          audioId: audio && !chance(0.05) ? audio.id : idOf(project.audio),
          ...clipFields(project),
          offsetFrames: int(0, 500),
          ...(chance(0.5) && { fadeInTicks: 400, fadeOutTicks: 300 }),
        },
        ...(audio && { audio }),
      };
    },
    'update-audio-clip': (project) => ({
      clipId: idOf(project.audioClips),
      placement: {
        trackId: idOf(project.tracks.filter(({ kind }) => kind === 'audio')),
        startTick: int(0, 5000),
        durationTicks: int(1, 900),
        offsetFrames: int(0, 1000),
      },
    }),
    'delete-audio-clip': ({ audioClips }) => ({ clipId: idOf(audioClips) }),
    'set-audio-clip-level': ({ audioClips }) => ({
      clipId: idOf(audioClips),
      level: pick([{ gainDb: int(-6, 6) }, { fadeInTicks: int(0, 400) }, { fadeOutTicks: 0 }]),
    }),
    'import-audio-tracks': (project) => ({
      imports: Array.from({ length: int(0, 2) }, () => {
        const audio = recording();
        const empty = project.tracks.find(({ kind }) => kind === 'audio');
        const track = chance(0.4) && empty ? empty : newTrack('audio', int(0, 8));
        const place = { startTick: 0, durationTicks: 1000, offsetFrames: 0 };
        return {
          audio,
          track: { ...track, name: audio.name },
          clip: { id: newId('take'), trackId: track.id, audioId: audio.id, ...place },
        };
      }),
    }),
    'edit-lyrics': (project) => {
      const lines = project.lyrics ?? [];
      const lineId = idOf(lines);
      const tick = lines.find(({ id }) => id === lineId)?.startTick ?? 0;
      return {
        change: pick([
          () => ({ type: 'add' as const, line: line(project) }),
          () => ({
            type: 'update' as const,
            lineId,
            fields: pick([
              { text: 'uusi rivi' },
              { startTick: int(0, 5000) },
              { durationTicks: int(1, 2000) },
            ]),
          }),
          () => ({ type: 'shift' as const, lineId, ticks: int(-300, 600) }),
          () => ({
            type: 'split' as const,
            lineId,
            newId: newId('line'),
            at: int(0, 6),
            tick: tick + int(0, 400),
          }),
          () => ({ type: 'delete' as const, lineId }),
          () => ({ type: 'replace' as const, lines: [line(project, 2000), line(project, 100)] }),
        ])(),
        ...(chance(0.2) && {
          sections: [0, 1].map((at) => ({
            id: newId('section'),
            label: 'Verse 1',
            role: 'verse' as const,
            startTick: at * 1920,
          })),
        }),
      };
    },
    'set-track-automation': (project) => ({
      trackId: idOf(project.tracks),
      automation: {
        [pick(['volume', 'cutoff', 'ukko.cutoff'])]: [
          { tick: 0, value: share() },
          { tick: int(1, 3000), value: share(), ...(chance(0.5) && { hold: true as const }) },
        ],
      },
      ...(chance(0.3) && {
        filter: { enabled: true, mode: 'highpass' as const, cutoff: share(), resonance: 0.1 },
      }),
    }),
    'set-track-filter': ({ tracks }) => ({
      trackId: idOf(tracks),
      filter: { enabled: chance(0.5), mode: 'lowpass', cutoff: share(), resonance: share() },
    }),
    'set-track-tone': ({ tracks }) => ({
      trackId: idOf(tracks),
      tone: pick([
        {},
        { width: 120, spread: 5 },
        { lowCut: { cutoff: share(), slope: 24 as const } },
      ]),
    }),
    'set-drum-levels': ({ tracks }) => ({ trackId: idOf(tracks), levels: { 36: share(), 38: 1 } }),
    'set-drum-shapes': ({ tracks }) => ({
      trackId: idOf(tracks),
      shapes: { 36: { tune: int(-3, 3), length: 1 }, 42: { tone: int(0, 3) } },
    }),
    'set-track-effects': ({ tracks, groups = [] }) => ({
      trackId: idOf(tracks),
      effects: pick([
        [],
        [newEffect('reverb', newId('fx')), newEffect('vocal', newId('fx'))],
        [
          {
            ...newEffect('compressor', newId('fx')),
            sidechainTrackId: idOf([...tracks, ...groups]),
          },
        ],
      ]),
    }),
    'set-track-tb303': ({ tracks }) => ({
      trackId: idOf(tracks),
      tb303: {
        wave: 'saw',
        tuning: 0,
        cutoff: share(),
        resonance: share(),
        envMod: 0.5,
        decay: 0.5,
        accent: 0.5,
      },
    }),
    'set-track-patch': ({ tracks }) => ({
      trackId: idOf(tracks),
      patch: { program: 'init', values: { cutoff: share(), drive: int(0, 9) } },
    }),
    'set-track-sampler': (project) => {
      const track = loopOwner(project);
      const loops = trackLoops(track);
      const loopId = chance(0.4) ? newId('loop') : pick([...loops.keys(), FIRST_LOOP]);
      const known = loops.get(loopId);
      const audio = known || chance(0.3) ? undefined : recording();
      const sampler =
        known && chance(0.4)
          ? { ...known, name: 'Luuppi' }
          : loop(audio?.id ?? known?.audioId ?? idOf(project.audio));
      return {
        trackId: track.id,
        sampler: { ...sampler, id: undefined },
        ...(loopId && { loopId }),
        ...(audio && { audio }),
        ...(chance(0.6) && {
          place: {
            pattern: loopPattern(
              sampler,
              project,
              track.id,
              (kind) => newId(kind),
              loopId || undefined,
            ),
            startTick: clipFields(project).startTick,
          },
        }),
      };
    },
    'remove-track-loop': (project) => {
      const track = loopOwner(project);
      const loopId = pick([...trackLoops(track).keys(), FIRST_LOOP]);
      return {
        trackId: track.id,
        ...(loopId && { loopId }),
        ...(chance(0.7) && { withPatterns: true }),
      };
    },
    'set-pattern-loop': (project) => {
      const track = loopOwner(project);
      const loopId = pick([...trackLoops(track).keys(), FIRST_LOOP]);
      const clips = project.clips.filter(({ trackId }) => trackId === track.id);
      const clip = clips.length ? pick(clips) : undefined;
      const target =
        clip && !chance(0.1)
          ? chance(0.5)
            ? { clipId: clip.id }
            : { patternId: clip.patternId }
          : anyPattern(project);
      return { ...target, ...(loopId && { loopId }) };
    },
    'set-track-mix': ({ tracks }) => ({
      trackId: idOf(tracks),
      mix: pick([
        { gain: share() },
        { trimDb: int(-2, 2), pan: share() },
        { muted: chance(0.5) },
        { solo: chance(0.5), gain: 1.5 },
      ]),
    }),
    'set-track-workflow': ({ tracks }) => ({
      trackId: idOf(tracks),
      workflow: pick(['pattern', 'timeline'] as const),
    }),
    'set-track-color': ({ tracks }) => ({ trackId: idOf(tracks), color: int(0, 12) }),
    'add-pattern': ({ tracks, ppq }) => ({
      pattern: pattern(chance(0.05) ? undefined : pick(tracks), ppq * 4),
    }),
    'delete-pattern': ({ patterns }) => ({ patternId: idOf(patterns) }),
    'set-pattern-length': ({ patterns, ppq }) => {
      const patternId = idOf(patterns);
      const lengthTicks = pick([1, 2, 3, 0.5]) * ppq * 4;
      return {
        patternId,
        lengthTicks,
        ...(chance(0.4) && {
          restored: [
            { ...fields(lengthTicks), id: newId('note'), origin: 'user' as const, locked: false },
          ],
        }),
      };
    },
    'place-pattern': (project) => {
      const track = pick(project.tracks);
      const fresh = chance(0.3) ? pattern(track, project.ppq * 4) : undefined;
      const same = project.patterns.filter(
        ({ type }) => (type === 'drums') === (track.channel === 9),
      );
      return {
        trackId: track.id,
        startTick: clipFields(project).startTick + (chance(0.03) ? 1 : 0),
        patternId: fresh ? fresh.id : chance(0.25) ? null : idOf(same),
        ...(fresh && { pattern: fresh }),
      };
    },
    'repeat-pattern': ({ clips }) => ({ clipId: idOf(clips), repeats: int(0, 5) }),
    'replace-range': (project) => {
      const bar = project.ppq * 4;
      const durationTicks = int(1, 3) * bar;
      const startTick = int(0, project.durationTicks / bar - 1) * bar;
      const playing = project.tracks.filter(({ kind, locked }) => kind === 'midi' && !locked);
      const tracks = Array.from({ length: chance(0.05) ? 0 : int(1, 2) }, () =>
        pick(playing.length && !chance(0.1) ? playing : project.tracks),
      );
      return {
        startTick,
        durationTicks,
        tracks: tracks.map(({ id, channel }) => {
          // The same bar again and again, so that the pattern workflow finds equal ones
          const {
            pitch,
            velocity,
            startTick: at,
            durationTicks: length,
            accent,
          } = fields(bar, channel === 9);
          const bars = Array.from({ length: durationTicks / bar }, (_, index) => index * bar);
          return {
            trackId: id,
            notes: bars.map((start) => ({
              pitch,
              velocity,
              startTick: start + at,
              durationTicks: length,
              ...(accent !== undefined && { accent }),
            })),
          };
        }),
        ...(chance(0.5) && {
          chords: [0, 1].map((at) => ({
            startTick: at * 960,
            durationTicks: 960,
            root: int(0, 2),
            quality: 'minor',
          })),
        }),
      };
    },
    'set-master-gain': () => ({ gain: int(0, 102) / 100 }),
    'add-clip': (project) => {
      const track = pick(project.tracks);
      const fresh = chance(0.5) ? pattern(undefined, project.ppq * 4) : undefined;
      return {
        clip: {
          id: newId('clip'),
          trackId: track.id,
          patternId: fresh && !chance(0.05) ? fresh.id : idOf(project.patterns),
          ...clipFields(project),
          repeat: chance(0.5),
          transpose: int(-2, 2),
        },
        ...(fresh && { pattern: fresh }),
      };
    },
    'update-clip': (project) => ({
      clipId: idOf(project.clips),
      placement: {
        trackId: idOf(project.tracks),
        ...clipFields(project),
        repeat: chance(0.5),
        transpose: int(-12, 12),
      },
    }),
    'delete-clip': ({ clips }) => ({ clipId: idOf(clips) }),
    'add-chord': ({ sections, durationTicks }) => ({
      chord: {
        id: newId('chord'),
        startTick: int(0, durationTicks / 480 - 1) * 480,
        durationTicks: 480,
        root: int(0, 11),
        quality: 'major',
        extensions: [7],
        inversion: 0,
      },
      ...(chance(0.5) && { sectionId: idOf(sections) }),
    }),
    'update-chord': ({ harmony, durationTicks }) => {
      const chord = harmony.length
        ? pick(harmony)
        : { id: 'nobody', root: 0, quality: 'major', extensions: [], inversion: 0 };
      const startTick = int(0, durationTicks / 480 - 1) * 480;
      return {
        chord: {
          startTick,
          durationTicks: 480,
          ...chord,
          ...(chance(0.7) && { startTick, durationTicks: 480 }),
          root: int(0, 11),
        },
      };
    },
    'delete-chord': ({ harmony }) => ({ chordId: idOf(harmony) }),
    'set-track-lock': ({ tracks }) => ({
      trackId: idOf(tracks),
      // Locks do not pile up until nothing can change any more.
      locked: tracks.filter(({ locked }) => locked).length < 2 && chance(0.5),
    }),
    'edit-notes': (project) => {
      const target = anyPattern(project);
      const clip = project.clips.find(({ id }) => id === target.clipId);
      const edited = project.patterns.find(
        ({ id }) => id === (clip?.patternId ?? target.patternId),
      );
      const length = edited?.lengthTicks ?? 1;
      const source = pick(['user', 'user', 'generator'] as const);
      return {
        ...target,
        source,
        ...(chance(0.4) && { patternMode: pick(['unique', 'shared'] as const) }),
        changes: Array.from({ length: int(chance(0.03) ? 0 : 1, 3) }, () => {
          const noteId = idOf(edited?.notes);
          return pick([
            () => ({
              type: 'add' as const,
              id: newId('note'),
              fields: fields(length, edited?.type === 'drums'),
            }),
            () => ({
              type: 'update' as const,
              noteId,
              fields: pick([
                { pitch: int(36, 60) },
                { velocity: int(0, 127) },
                { lyric: pick(['', 'oo']), slide: true },
                { startTick: 0, durationTicks: 1, accent: false },
              ]),
            }),
            () => ({ type: 'delete' as const, noteId }),
            () => ({ type: 'set-note-lock' as const, noteId, locked: chance(0.3) }),
          ])();
        }),
      };
    },
  };
  const types = Object.keys(makers) as ProjectChange['type'][];
  /** Edits with many ways through them come more often. */
  const often = [
    ...types,
    ...(['edit-notes', 'replace-range', 'place-pattern', 'set-track-sampler'] as const).flatMap(
      (type) => [type, type, type],
    ),
  ];
  return (project: Project): ProjectChange | 'undo' | 'redo' => {
    if (chance(0.06)) return 'undo';
    if (chance(0.04)) return 'redo';
    const type = pick(often);
    return { type, ...makers[type](project) } as ProjectChange;
  };
}

function step(history: ProjectHistory, edit: ProjectChange | 'undo' | 'redo'): ProjectHistory {
  const expectedRevision = history.current.revisionId;
  if (edit === 'undo') return undoProjectEdit(history, expectedRevision);
  if (edit === 'redo') return redoProjectEdit(history, expectedRevision);
  return commitProjectEdit(history, { ...edit, expectedRevision });
}

/** The project as a file holds it, which every other chain starts with unlocked and in patterns */
function start(seed: number): Project {
  const project = validateProject(song);
  if (seed % 2) return project;
  return validateProject({
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      locked: false,
      ...(track.kind !== 'audio' && { workflow: 'pattern' }),
    })),
  });
}

const bars = { startTick: 1920, durationTicks: 1920 };
const listener = (sidechainTrackId: string): ChannelEffect =>
  ({ ...newEffect('compressor', 'fx-listener'), sidechainTrackId }) as ChannelEffect;
const chord = { startTick: 1800, durationTicks: 480, root: 0, quality: 'major' };
const added = { pitch: 90, velocity: 80, startTick: 0, durationTicks: 1 };
/** What chance seldom finds, for the songs without locked tracks */
const rare: readonly ProjectChange[] = [
  {
    type: 'set-track-effects',
    trackId: 'loops',
    effects: [listener('band')],
  },
  { type: 'set-track-group', trackId: 'loops', groupId: 'band' },
  { type: 'add-chord', chord: { ...chord, id: 'across', extensions: [], inversion: 0 } },
  { type: 'replace-range', ...bars, tracks: [], chords: [] },
  { type: 'delete-chord', chordId: 'across' },
  { type: 'replace-range', ...bars, tracks: [], chords: [chord, { ...chord, startTick: 1700 }] },
  {
    type: 'replace-range',
    ...bars,
    tracks: [{ trackId: 'lead', notes: [{ ...added, startTick: 1920 }] }],
  },
  // The words on the notes of the user stay.
  {
    type: 'edit-notes',
    patternId: 'melody',
    source: 'user',
    changes: [
      { type: 'set-note-lock', noteId: 'm3', locked: false },
      { type: 'update', noteId: 'm3', fields: { lyric: 'maa' } },
    ],
  },
  { type: 'replace-range', ...bars, tracks: [{ trackId: 'lead', notes: [added] }] },
  {
    type: 'edit-notes',
    patternId: 'melody',
    source: 'user',
    changes: [{ type: 'set-note-lock', noteId: 'm3', locked: true }],
  },
  { type: 'set-pattern-length', patternId: 'melody', lengthTicks: 960 },
];

function chain(seed: number): Step[] {
  const draw = editor(seededRandom(seed));
  const fixed = seed % 2 ? [] : rare;
  let history = createProjectHistory(start(seed));
  let before = partsOf(history.current);
  return Array.from({ length: STEPS }, (_, at) => {
    const edit = fixed[at] ?? draw(history.current);
    try {
      history = step(history, edit);
    } catch (error) {
      return { edit, refused: (error as Error).message };
    }
    const after = partsOf(history.current);
    const parts = changedParts(before, after);
    before = after;
    return { edit, parts };
  });
}

export function editChains() {
  return Array.from({ length: CHAINS }, (_, index) => {
    const seed = index + 1;
    return { song: start(seed), steps: chain(seed) };
  });
}

/** One step on a line, so that a change of the cases can be read */
export function editCases(): string {
  const chains = editChains().map(
    ({ song: first, steps }) =>
      `{"song":${JSON.stringify(first)},"steps":[\n${steps.map((x) => JSON.stringify(x)).join(',\n')}\n]}`,
  );
  return `[${chains.join(',\n')}]\n`;
}
