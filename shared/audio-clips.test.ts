import { describe, expect, it } from 'vitest';
import {
  audioFrames,
  audioTicks,
  coarsePeaks,
  movedAudioClip,
  trimAudioClip,
  wholeAudioClip,
} from './audio-clips.js';
import { exportMidi } from './midi.js';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { patternSong } from './pattern-workflow.js';
import { applyProjectEdit, emptyTrack } from './project-edits.js';
import type { ProjectChange } from './project-edits.js';
import {
  AUDIO_PRESET_ID,
  compileProject,
  MAX_AUDIO_PEAKS,
  parseProjectJson,
  serializeProject,
  validateProject,
} from './project.js';
import type { AudioAsset, AudioClip, Project, ProjectTrack } from './project.js';
import { rangeNotes } from './range-edits.js';

const RATE = 48_000;
/** Ten seconds of sound */
const take: AudioAsset = {
  id: 'take',
  name: 'Vocal take',
  file: { sha256: 'a'.repeat(64), bytes: 1000, format: 'wav' },
  frames: RATE * 10,
  sampleRate: RATE,
  channels: 2,
  peaks: [0, 128, 255, 64],
};
const audioTrack: ProjectTrack = {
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

const change = (project: Project, edit: ProjectChange) =>
  applyProjectEdit(project, { ...edit, expectedRevision: project.revisionId });

/** A generated song at 120 BPM with an empty audio track: a tick is 1/960 of a second. */
function song() {
  const project = composeProject({ ...DEFAULT_BRIEF, bpm: 120 }, 'audio');
  expect(project.ppq).toBe(480);
  return change(project, { type: 'add-track', track: audioTrack });
}
const BAR = 480 * 4;
const clipAt = (startTick: number, id = 'clip'): AudioClip => ({
  id,
  trackId: 'voice',
  audioId: 'take',
  startTick,
  durationTicks: BAR,
  offsetFrames: 0,
});
const withClip = (startTick = BAR) =>
  change(song(), { type: 'add-audio-clip', clip: clipAt(startTick), audio: take });

describe('audio tracks in the project', () => {
  it('deletes an audio track with its clips and the recordings that nothing else plays', () => {
    const project = withClip();
    const without = change(project, { type: 'delete-track', trackId: 'voice' });
    expect(without.tracks.some(({ id }) => id === 'voice')).toBe(false);
    expect(without.audio ?? []).toEqual([]);
    expect(without.audioClips ?? []).toEqual([]);
    expect(without.clips).toEqual(project.clips);
    expect(without.patterns).toEqual(project.patterns);
  });

  it('keeps recordings as references and opens projects without them as before', () => {
    const plain = composeProject(DEFAULT_BRIEF, 'plain');
    expect('audio' in plain || 'audioClips' in plain).toBe(false);
    expect(serializeProject(plain)).not.toContain('audio');

    const project = withClip();
    const saved = serializeProject(project);
    expect(parseProjectJson(saved)).toEqual(project);
    expect(project.audio).toEqual([take]);
    expect(project.audioClips).toEqual([clipAt(BAR)]);
    // Only names, sizes and the short outline: nothing that could hold sound.
    expect(Object.keys(project.audio![0]).sort()).toEqual(
      ['channels', 'file', 'frames', 'id', 'name', 'peaks', 'sampleRate'].sort(),
    );
  });

  it('rejects clips and tracks that do not fit together', () => {
    const project = withClip();
    const bad = (patch: object) => () => validateProject({ ...project, ...patch });
    const clip = project.audioClips![0];
    const melodic = project.tracks.find((track) => track.channel !== 9 && track.kind === 'midi')!;
    expect(bad({ audioClips: [{ ...clip, audioId: 'other' }] })).toThrow('audio clip reference');
    expect(bad({ audioClips: [{ ...clip, trackId: melodic.id }] })).toThrow('audio clip reference');
    expect(bad({ audioClips: [{ ...clip, offsetFrames: take.frames }] })).toThrow('offset');
    expect(bad({ audioClips: [{ ...clip, offsetFrames: 0.5 }] })).toThrow('offset');
    expect(bad({ audioClips: [{ ...clip, startTick: project.durationTicks }] })).toThrow();
    expect(bad({ audio: [{ ...take, peaks: new Array(MAX_AUDIO_PEAKS + 1).fill(0) }] })).toThrow(
      'outline',
    );
    expect(bad({ audio: [{ ...take, peaks: [256] }] })).toThrow('outline');
    expect(bad({ audio: [{ ...take, frames: 0 }] })).toThrow('length');
    const file = (change: object) =>
      bad({ audio: [{ ...take, file: { ...take.file, ...change } }] });
    expect(file({ sha256: 'A'.repeat(64) })).toThrow('hash');
    expect(file({ sha256: '../../etc/passwd' })).toThrow('hash');
    expect(file({ format: 'flac' })).toThrow('format');
    expect(file({ bytes: 0 })).toThrow('size');
    expect(file({ bytes: 200 * 2 ** 20 })).not.toThrow();
    expect(file({ bytes: 257 * 2 ** 20 })).toThrow('size');
    expect(file({ bytes: 65 * 2 ** 20, format: 'rx2' })).toThrow('size');
    expect(bad({ audio: [take, take] })).toThrow('duplicate ID');
    // A pattern has no place on an audio track, and an audio track is not a drum track.
    const pattern = project.patterns[0];
    expect(
      bad({ patterns: [{ ...pattern, trackId: 'voice' }, ...project.patterns.slice(1)] }),
    ).toThrow('pattern on an audio track');
    expect(bad({ clips: [{ ...project.clips[0], trackId: 'voice' }] })).toThrow(
      'pattern on an audio track',
    );
    const tracks = (track: object) => ({
      tracks: project.tracks.map((item) => (item.id === 'voice' ? { ...item, ...track } : item)),
    });
    expect(bad(tracks({ channel: 9 }))).toThrow('audio track');
    expect(bad(tracks({ workflow: 'pattern' }))).toThrow('audio track');
    expect(bad(tracks({ editor: 'piano' }))).toThrow('audio track');
    expect(bad(tracks({ presetId: 'ukko' }))).toThrow('audio track');
    expect(bad(tracks({ kind: 'sampler' }))).toThrow('track kind');
  });
});

describe('edits of audio clips', () => {
  it('adds, moves, trims and removes a clip, and leaves the rest of the project alone', () => {
    const before = song();
    const added = withClip();
    expect(added.tracks).toEqual(before.tracks);
    expect(added.clips).toEqual(before.clips);
    expect(added.patterns).toEqual(before.patterns);
    expect(emptyTrack(before, audioTrack)).toBe(true);
    expect(emptyTrack(added, audioTrack)).toBe(false);

    // A second clip of the same recording does not add the recording again.
    const twice = change(added, {
      type: 'add-audio-clip',
      clip: clipAt(4 * BAR, 'again'),
      audio: take,
    });
    expect(twice.audio).toHaveLength(1);
    expect(twice.audioClips).toHaveLength(2);

    const moved = change(twice, {
      type: 'update-audio-clip',
      clipId: 'clip',
      placement: { trackId: 'voice', startTick: 2 * BAR, durationTicks: 480, offsetFrames: 24_000 },
    });
    expect(moved.audioClips![0]).toEqual({
      ...clipAt(2 * BAR),
      durationTicks: 480,
      offsetFrames: 24_000,
    });
    expect(moved.audioClips![1]).toEqual(twice.audioClips![1]);

    const one = change(moved, { type: 'delete-audio-clip', clipId: 'clip' });
    expect(one.audio).toEqual([take]);
    const none = change(one, { type: 'delete-audio-clip', clipId: 'again' });
    // The recording leaves the project with its last clip.
    expect(none.audio).toBeUndefined();
    expect(none.audioClips).toBeUndefined();
    expect(none.tracks).toEqual(before.tracks);
  });

  it('refuses edits on a locked track, to a track of notes and of unknown clips', () => {
    const project = withClip();
    const locked = change(project, { type: 'set-track-lock', trackId: 'voice', locked: true });
    const placement = { trackId: 'voice', startTick: 0, durationTicks: BAR, offsetFrames: 0 };
    for (const edit of [
      { type: 'add-audio-clip', clip: clipAt(0, 'more') },
      { type: 'update-audio-clip', clipId: 'clip', placement },
      { type: 'delete-audio-clip', clipId: 'clip' },
    ] as const)
      expect(() => change(locked, edit)).toThrow('locked track');
    expect(locked.audioClips).toEqual(project.audioClips);

    // A second audio track that is locked does not take a clip either.
    const two = change(project, {
      type: 'add-track',
      track: { ...audioTrack, id: 'other', name: 'Other', locked: true },
    });
    expect(() =>
      change(two, {
        type: 'update-audio-clip',
        clipId: 'clip',
        placement: { ...placement, trackId: 'other' },
      }),
    ).toThrow('locked track');

    const melodic = project.tracks.find((track) => track.channel !== 9 && track.kind === 'midi')!;
    expect(() =>
      change(project, {
        type: 'update-audio-clip',
        clipId: 'clip',
        placement: { ...placement, trackId: melodic.id },
      }),
    ).toThrow('audio clip reference');
    expect(() => change(project, { type: 'delete-audio-clip', clipId: 'nope' })).toThrow(
      'Unknown audio clip',
    );
    expect(() =>
      change(project, {
        type: 'add-audio-clip',
        clip: { ...clipAt(0, 'more'), audioId: 'new' },
        audio: take,
      }),
    ).toThrow('new recording');
    // A track with a recording keeps its kind.
    expect(() =>
      change(project, {
        type: 'set-track-sound',
        trackId: 'voice',
        presetId: 'ukko',
        kind: 'notes',
      }),
    ).toThrow('keeps its kind');
  });
});

describe('audio tracks in what is made from the project', () => {
  it('compiles clips to seconds into their recordings, cut at the end of the song', () => {
    const project = change(withClip(), {
      type: 'update-audio-clip',
      clipId: 'clip',
      placement: { trackId: 'voice', startTick: BAR, durationTicks: 2 * BAR, offsetFrames: 12_000 },
    });
    const compiled = compileProject(project);
    expect(compiled.tracks).toHaveLength(project.tracks.length);
    const track = compiled.tracks.at(-1)!;
    expect(track.notes).toEqual([]);
    expect(track.audio).toEqual([
      { id: 'clip', audioId: 'take', tick: BAR, duration: 2 * BAR, offset: 0.25 },
    ]);
    // The other tracks have no list of recordings at all.
    expect(compiled.tracks.slice(0, -1).every((item) => item.audio === undefined)).toBe(true);

    const short = compileProject(change(project, { type: 'set-song-end', tick: 2 * BAR }));
    expect(short.tracks.at(-1)!.audio).toEqual([
      { id: 'clip', audioId: 'take', tick: BAR, duration: BAR, offset: 0.25 },
    ]);
    const before = compileProject(change(project, { type: 'set-song-end', tick: BAR }));
    expect(before.tracks.at(-1)!.audio).toEqual([]);
  });

  it('leaves audio tracks out of MIDI files and out of a pattern that plays alone', () => {
    const project = withClip();
    const without = { ...project, tracks: project.tracks.slice(0, -1) };
    const plain = validateProject({ ...without, audio: undefined, audioClips: undefined });
    expect(exportMidi(project)).toEqual(exportMidi(plain));

    const clip = project.clips[0];
    const alone = patternSong(project, clip.trackId, clip.patternId)!;
    expect(alone.tracks.at(-1)!.audio).toEqual([]);
  });

  it('has no notes for an edit of a range to read', () => {
    const project = withClip();
    expect(() =>
      rangeNotes(project, { trackId: 'voice', startTick: 0, durationTicks: BAR }),
    ).toThrow('An audio track has no notes');
  });
});

describe('places of audio clips', () => {
  it('measures a recording in ticks at the tempo of the project', () => {
    const project = song();
    // 120 BPM at 480 PPQ: 960 ticks a second, 50 frames a tick.
    expect(audioTicks(project, take, RATE)).toBe(960);
    expect(audioTicks(project, take, RATE + 1)).toBe(961);
    expect(audioTicks(project, take, 1)).toBe(1);
    expect(audioFrames(project, take, 960)).toBe(RATE);
    const fast = { ...project, tempoMap: [{ startTick: 0, bpm: 240 }] as const };
    expect(audioTicks(fast, take, RATE)).toBe(1920);
  });

  it('makes a clip of a whole recording, cut where the project ends', () => {
    const project = song();
    const place = { id: 'clip', trackId: 'voice', startTick: BAR };
    expect(wholeAudioClip(project, take, place)).toEqual({
      ...place,
      audioId: 'take',
      durationTicks: 9600,
      offsetFrames: 0,
    });
    // A take that leaves out its first half second for the latency of the input.
    expect(wholeAudioClip(project, take, place, 24_000)).toMatchObject({
      durationTicks: 9600 - 480,
      offsetFrames: 24_000,
    });
    const late = { ...place, startTick: project.durationTicks - 100 };
    expect(wholeAudioClip(project, take, late).durationTicks).toBe(100);
    expect(() =>
      wholeAudioClip(project, take, { ...place, startTick: project.durationTicks }),
    ).toThrow('after the end');
  });

  it('cuts a clip at either end without moving its recording on the timeline', () => {
    const project = song();
    const clip = { ...clipAt(BAR), durationTicks: 4800, offsetFrames: 0 };
    // A start one beat later leaves out the half second that the beat took.
    expect(trimAudioClip(project, clip, take, 'start', BAR + 480)).toEqual({
      trackId: 'voice',
      startTick: BAR + 480,
      durationTicks: 4800 - 480,
      offsetFrames: 24_000,
    });
    const later = { ...clip, ...trimAudioClip(project, clip, take, 'start', BAR + 480) };
    // Back to the start of the recording, and no further.
    expect(trimAudioClip(project, later, take, 'start', 0)).toEqual({
      trackId: 'voice',
      startTick: BAR,
      durationTicks: 4800,
      offsetFrames: 0,
    });
    expect(trimAudioClip(project, clip, take, 'start', 99_999).durationTicks).toBe(1);
    // The end reaches as far as the recording has sound: ten seconds are 9600 ticks.
    expect(trimAudioClip(project, clip, take, 'end', 99_999).durationTicks).toBe(9600);
    expect(trimAudioClip(project, later, take, 'end', 99_999).durationTicks).toBe(9600 - 480);
    expect(trimAudioClip(project, clip, take, 'end', 0).durationTicks).toBe(1);
    expect(trimAudioClip(project, clip, take, 'end', BAR + 960)).toMatchObject({
      startTick: BAR,
      durationTicks: 960,
      offsetFrames: 0,
    });
  });

  it('moves a clip inside the project', () => {
    const project = song();
    const clip = clipAt(BAR);
    expect(movedAudioClip(project, clip, 'voice', -50).startTick).toBe(0);
    expect(movedAudioClip(project, clip, 'other', 3 * BAR)).toEqual({
      trackId: 'other',
      startTick: 3 * BAR,
      durationTicks: BAR,
      offsetFrames: 0,
    });
    const end = movedAudioClip(project, clip, 'voice', project.durationTicks - 10);
    expect(end).toMatchObject({ startTick: project.durationTicks - 10, durationTicks: 10 });
  });

  it('draws a coarse outline from every channel', () => {
    const left = new Float32Array(1000);
    const right = new Float32Array(1000);
    left[10] = 0.5;
    right[990] = -1;
    left[500] = 2;
    const peaks = coarsePeaks([left, right], 4);
    expect(peaks).toEqual([128, 0, 255, 255]);
    expect(coarsePeaks([left, right]).length).toBe(MAX_AUDIO_PEAKS / 2);
    expect(coarsePeaks([new Float32Array(3)], 100)).toEqual([0, 0, 0]);
    expect(coarsePeaks([], 4)).toEqual([0]);
  });
});

describe('audio takes', () => {
  it('selects a new take or layers it while retaining every take on save', () => {
    const first = change(withClip(), {
      type: 'add-audio-clip',
      clip: { ...clipAt(2 * BAR, 'first'), takeGroupId: 'vocal-loop' },
      selectTake: true,
    });
    const second = change(first, {
      type: 'add-audio-clip',
      clip: { ...clipAt(2 * BAR, 'second'), takeGroupId: 'vocal-loop' },
      selectTake: true,
    });
    const third = change(second, {
      type: 'add-audio-clip',
      clip: { ...clipAt(2 * BAR, 'third'), takeGroupId: 'vocal-loop' },
    });
    const playing = (project: Project) =>
      compileProject(project)
        .tracks.find(({ id }) => id === 'voice')!
        .audio!.map(({ id }) => id);
    expect(playing(second)).toEqual(['clip', 'second']);
    expect(playing(third)).toEqual(['clip', 'second', 'third']);
    const edit = { type: 'set-audio-takes', trackId: 'voice', takeGroupId: 'vocal-loop' } as const;
    const picked = change(third, { ...edit, enabledClipIds: ['first', 'third'] });
    const saved = parseProjectJson(serializeProject(picked));
    expect(saved).toEqual(picked);
    expect(saved.audioClips).toHaveLength(4);
    expect(playing(saved)).toEqual(['clip', 'first', 'third']);
    expect(playing(change(saved, { ...edit, enabledClipIds: [] }))).toEqual(['clip']);
    expect(() => change(saved, { ...edit, enabledClipIds: ['clip'] })).toThrow(
      'Unknown audio take',
    );
  });
});
