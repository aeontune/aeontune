import { describe, expect, it } from 'vitest';
import { audioTrackImports, movedAudioClip, trimAudioClip } from './audio-clips.js';
import { compiledLevel, fitFades, levelAt, longestFade, withFittingFades } from './clip-level.js';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';
import type { ProjectChange } from './project-edits.js';
import {
  AUDIO_PRESET_ID,
  compileProject,
  parseProjectJson,
  PROJECT_SCHEMA_VERSION,
  serializeProject,
  validateProject,
} from './project.js';
import type { AudioAsset, AudioClip, Project, ProjectTrack } from './project.js';

const RATE = 48_000;
const BAR = 480 * 4;
/** Ten seconds of sound: 9600 ticks at 120 BPM */
const take: AudioAsset = {
  id: 'take',
  name: 'Take',
  file: { sha256: 'a'.repeat(64), bytes: 1000, format: 'wav' },
  frames: RATE * 10,
  sampleRate: RATE,
  channels: 2,
  peaks: [0, 255],
};
const track: ProjectTrack = {
  id: 'voice',
  name: 'Voice',
  kind: 'audio',
  role: 'audio',
  presetId: AUDIO_PRESET_ID,
  channel: 5,
  muted: false,
  solo: false,
  gain: 1,
  pan: 0,
  locked: false,
};
const clip: AudioClip = {
  id: 'clip',
  trackId: 'voice',
  audioId: 'take',
  startTick: BAR,
  durationTicks: 2 * BAR,
  offsetFrames: 0,
};
const change = (project: Project, edit: ProjectChange) =>
  applyProjectEdit(project, { ...edit, expectedRevision: project.revisionId });
const empty = () =>
  change(composeProject({ ...DEFAULT_BRIEF, bpm: 120 }, 'levels'), { type: 'add-track', track });
const song = (patch: Partial<AudioClip> = {}) =>
  change(empty(), { type: 'add-audio-clip', clip: { ...clip, ...patch }, audio: take });
const only = (project: Project) => project.audioClips![0];
const compiled = (project: Project) =>
  compileProject(project).tracks.find(({ id }) => id === 'voice')!.audio![0];

describe('the gain and fades of a clip in the project', () => {
  it('leaves a clip without them as it was, in the project and in playback', () => {
    const project = song();
    expect(only(project)).toEqual(clip);
    expect(Object.keys(only(project))).toHaveLength(6);
    expect(Object.keys(compiled(project)).sort()).toEqual(
      ['audioId', 'duration', 'id', 'offset', 'tick'].sort(),
    );
    // Values that change nothing are left out, so that there is one way to write such a clip.
    expect(only(song({ gainDb: 0, fadeInTicks: 0, fadeOutTicks: 0 }))).toEqual(clip);
    expect(PROJECT_SCHEMA_VERSION).toBe(2);
  });

  it('keeps them in a saved project', () => {
    const level = { gainDb: -4.5, fadeInTicks: 480, fadeOutTicks: 960 };
    const project = song(level);
    expect(only(project)).toEqual({ ...clip, ...level });
    expect(parseProjectJson(serializeProject(project))).toEqual(project);
  });

  it('rejects what is out of range and fades that cross', () => {
    const project = song();
    const bad = (patch: object) => () =>
      validateProject({ ...project, audioClips: [{ ...clip, ...patch }] });
    for (const gainDb of [12.1, -48.1, Number.NaN, Infinity, '3', null])
      expect(bad({ gainDb })).toThrow('audio clip gain');
    for (const ticks of [-1, 0.5, 2 * BAR + 1, '1', null]) {
      expect(bad({ fadeInTicks: ticks })).toThrow('audio clip fade');
      expect(bad({ fadeOutTicks: ticks })).toThrow('audio clip fade');
    }
    expect(bad({ fadeInTicks: BAR, fadeOutTicks: BAR + 1 })).toThrow('audio clip fades');
    expect(bad({ gainDb: 12, fadeInTicks: BAR, fadeOutTicks: BAR })).not.toThrow();
    expect(bad({ gainDb: -48, fadeInTicks: 2 * BAR })).not.toThrow();
  });

  it('changes what an edit names and nothing else, and not on a locked track', () => {
    const project = song({ fadeInTicks: 100 });
    const edit = (level: object, from = project) =>
      change(from, { type: 'set-audio-clip-level', clipId: 'clip', level });
    const louder = edit({ gainDb: 3 });
    expect(only(louder)).toEqual({ ...clip, fadeInTicks: 100, gainDb: 3 });
    expect(only(edit({ fadeOutTicks: 50 }, louder))).toMatchObject({
      gainDb: 3,
      fadeInTicks: 100,
      fadeOutTicks: 50,
    });
    expect(only(edit({ gainDb: 0, fadeInTicks: 0 }, louder))).toEqual(clip);
    expect(louder.audio).toEqual(project.audio);
    expect(louder.tracks).toEqual(project.tracks);
    expect(() => edit({ fadeOutTicks: 2 * BAR })).toThrow('audio clip fades');
    const locked = change(project, { type: 'set-track-lock', trackId: 'voice', locked: true });
    expect(() => edit({ gainDb: 3 }, locked)).toThrow('locked track');
    expect(() =>
      change(project, { type: 'set-audio-clip-level', clipId: 'nope', level: { gainDb: 1 } }),
    ).toThrow('Unknown audio clip');
  });
});

describe('fades of a clip that is moved or cut', () => {
  const place = (project: Project, placement: ReturnType<typeof trimAudioClip>) =>
    change(project, { type: 'update-audio-clip', clipId: 'clip', placement });
  const faded = song({ gainDb: -6, fadeInTicks: 480, fadeOutTicks: 960 });

  it('go with the clip and stay at its edges', () => {
    const moved = place(faded, movedAudioClip(faded, only(faded), 'voice', 3 * BAR));
    expect(only(moved)).toEqual({ ...only(faded), startTick: 3 * BAR });
    // A cut inside the fade-in: the sound still rises from silence, at the new start.
    const cut = place(faded, trimAudioClip(faded, only(faded), take, 'start', BAR + 240));
    expect(only(cut)).toMatchObject({ gainDb: -6, fadeInTicks: 480, fadeOutTicks: 960 });
    expect(levelAt(compiled(cut), 0)).toBe(0);
    const ended = place(faded, trimAudioClip(faded, only(faded), take, 'end', 2 * BAR));
    expect(only(ended)).toMatchObject({ durationTicks: BAR, fadeInTicks: 480, fadeOutTicks: 960 });
    const level = compiled(ended);
    expect(levelAt(level, BAR)).toBe(0);
    expect(levelAt(level, BAR - 960)).toBeCloseTo(10 ** (-6 / 20));
  });

  it('shrink together when the clip gets too short for both', () => {
    const short = place(faded, trimAudioClip(faded, only(faded), take, 'end', BAR + 720));
    expect(only(short)).toMatchObject({ durationTicks: 720, fadeInTicks: 240, fadeOutTicks: 480 });
    expect(fitFades(100, 60, 40)).toEqual({ fadeInTicks: 60, fadeOutTicks: 40 });
    expect(fitFades(100, 300, 0)).toEqual({ fadeInTicks: 100, fadeOutTicks: 0 });
    expect(fitFades(100, 0, 300)).toEqual({ fadeInTicks: 0, fadeOutTicks: 100 });
    for (let ticks = 1; ticks < 50; ticks++) {
      const { fadeInTicks, fadeOutTicks } = fitFades(ticks, 77, 131);
      expect(fadeInTicks + fadeOutTicks).toBe(ticks);
    }
    // A clip without fades is not touched.
    expect(withFittingFades(clip)).toBe(clip);
  });

  it('end where the other fade begins', () => {
    expect(longestFade(clip, 'in')).toBe(2 * BAR);
    expect(longestFade({ ...clip, fadeOutTicks: 1000 }, 'in')).toBe(2 * BAR - 1000);
    expect(longestFade({ ...clip, fadeInTicks: 1000 }, 'out')).toBe(2 * BAR - 1000);
  });
});

describe('the level of a clip in playback', () => {
  it('rises, holds the gain and falls in straight lines', () => {
    const level = compiled(song({ gainDb: 6, fadeInTicks: 480, fadeOutTicks: 960 }));
    const gain = 10 ** (6 / 20);
    expect(level).toMatchObject({ fadeIn: 480, fadeOut: 960, fadeEnd: 2 * BAR });
    expect(level.gain).toBeCloseTo(gain);
    const at = (tick: number) => levelAt(level, tick) / gain;
    expect([0, 240, 480, 1000].map(at)).toEqual([0, 0.5, 1, 1]);
    expect([2 * BAR - 960, 2 * BAR - 480, 2 * BAR, 3 * BAR].map(at)).toEqual([1, 0.5, 0, 0]);
    // Fades that meet reach the gain in one place.
    const peak = { fadeIn: 100, fadeOut: 100, fadeEnd: 200 };
    expect([50, 100, 150].map((tick) => levelAt(peak, tick))).toEqual([0.5, 1, 0.5]);
    expect(levelAt({}, 5)).toBe(1);
  });

  it('keeps the fade-out at the end of the clip when the song ends inside it', () => {
    const project = change(song({ fadeOutTicks: 960 }), { type: 'set-song-end', tick: 2 * BAR });
    expect(compiled(project)).toMatchObject({ duration: BAR, fadeOut: 960, fadeEnd: 2 * BAR });
  });

  it('ends the fade-out with a recording that is shorter than its clip', () => {
    const slow = { ppq: 480, tempoMap: [{ startTick: 0, bpm: 60 }] } as const;
    // At 60 BPM the ten seconds are 4800 ticks, and the clip was made for 9600.
    const long = { ...clip, durationTicks: 9600, fadeInTicks: 480, fadeOutTicks: 960 };
    expect(compiledLevel(slow, take, long)).toEqual({ fadeIn: 480, fadeOut: 960, fadeEnd: 4800 });
    const wide = { ...long, fadeInTicks: 4800, fadeOutTicks: 4800 };
    expect(compiledLevel(slow, take, wide)).toEqual({ fadeIn: 2400, fadeOut: 2400, fadeEnd: 4800 });
  });
});

describe('an import of several recordings', () => {
  const stem = (name: string): AudioAsset => ({ ...take, id: `stem-${name}`, name });
  const stems = [stem('Drums'), stem('Bass'), stem('Pad')];
  const ids = () => {
    let next = 0;
    return (prefix: string) => `${prefix}-new-${next++}`;
  };

  it('gives each a track with its name, from one start, in one step', () => {
    const before = empty();
    const imports = audioTrackImports(before, 'voice', stems, BAR, ids());
    const history = commitProjectEdit(createProjectHistory(before), {
      type: 'import-audio-tracks',
      imports,
      expectedRevision: before.revisionId,
    });
    const after = history.current;
    // The empty track that the files were chosen for takes the first one and keeps its settings.
    expect(after.tracks).toHaveLength(before.tracks.length + 2);
    expect(after.tracks.slice(-3).map(({ name }) => name)).toEqual(['Drums', 'Bass', 'Pad']);
    expect(after.tracks.at(-3)).toEqual({ ...track, name: 'Drums' });
    expect(after.tracks.slice(0, -3)).toEqual(before.tracks.slice(0, -1));
    expect(after.tracks.every(({ kind, channel }) => kind === 'midi' || channel !== 9)).toBe(true);
    expect(after.audio).toEqual(stems);
    expect(after.audioClips!.map(({ startTick }) => startTick)).toEqual([BAR, BAR, BAR]);
    expect(after.audioClips!.map(({ trackId }) => trackId)).toEqual(
      after.tracks.slice(-3).map(({ id }) => id),
    );
    const undone = undoProjectEdit(history, after.revisionId).current;
    expect(undone.tracks).toEqual(before.tracks);
    expect(undone.audio).toBeUndefined();
    expect(undone.audioClips).toBeUndefined();
  });

  it('leaves a track that plays something alone', () => {
    const before = song();
    const imports = audioTrackImports(before, 'voice', stems, 0, ids());
    const after = change(before, { type: 'import-audio-tracks', imports });
    expect(after.tracks).toHaveLength(before.tracks.length + 3);
    expect(after.tracks.slice(0, -3)).toEqual(before.tracks);
    expect(only(after)).toEqual(only(before));
  });

  it('refuses a track that is taken, locked or named twice', () => {
    const imports = audioTrackImports(empty(), 'voice', stems, 0, ids());
    const add = (project: Project, items = imports) =>
      change(project, { type: 'import-audio-tracks', imports: items });
    expect(() => add(song())).toThrow('empty audio track');
    expect(() =>
      add(change(empty(), { type: 'set-track-lock', trackId: 'voice', locked: true })),
    ).toThrow('locked track');
    expect(() => add(empty(), [])).toThrow('No recordings');
    expect(() => add(empty(), [imports[0], { ...imports[0], audio: stems[1] }])).toThrow();
    const wrong = { ...imports[1], clip: { ...imports[1].clip, trackId: 'voice' } };
    expect(() => add(empty(), [wrong])).toThrow('on its track');
    const notes = empty().tracks.find(({ kind }) => kind === 'midi')!;
    expect(() =>
      add(empty(), [
        { ...imports[1], track: notes, clip: { ...imports[1].clip, trackId: notes.id } },
      ]),
    ).toThrow('empty audio track');
  });
});
