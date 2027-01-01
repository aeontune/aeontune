import { newEffect } from './channel-effects.js';
import type { ChannelEffect } from './channel-effects.js';
import { DEFAULT_TB303 } from './tb303-settings.js';
import { describe, expect, it } from 'vitest';
import { exportMidi } from './midi.js';
import { compose, composeProject, DEFAULT_BRIEF, GENRES } from './music.js';
import {
  AUDIO_PRESET_ID,
  automationParameters,
  compileProject,
  DEFAULT_TRACK_FILTER,
  filterLanes,
  MAX_LANE_POINTS,
  parseProjectJson,
  PROJECT_SCHEMA_VERSION,
  serializeProject,
  trackFilter,
  validateProject,
} from './project.js';
import type { Project, ProjectTrack, TrackAutomation } from './project.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  redoProjectEdit,
  undoProjectEdit,
} from './project-edits.js';
import type { ProjectEdit, TrackKind } from './project-edits.js';

function projectFixture(): Project {
  const track = (id: string, channel: number): ProjectTrack => ({
    id,
    channel,
    name: id,
    kind: 'midi',
    role: 'bass',
    presetId: 'pluck',
    muted: false,
    solo: false,
    gain: 1,
    pan: 0,
    locked: false,
  });
  return {
    projectId: 'fixture',
    schemaVersion: PROJECT_SCHEMA_VERSION,
    revisionId: 0,
    title: 'Fixture',
    durationTicks: 1_920,
    ppq: 480,
    tempoMap: [{ startTick: 0, bpm: 124 }],
    meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
    key: { root: 5, mode: 'minor' },
    tracks: [track('track-a', 0), track('track-b', 9)],
    harmony: [
      {
        id: 'chord-a',
        startTick: 0,
        durationTicks: 480,
        root: 5,
        quality: 'minor',
        extensions: [],
        inversion: 0,
      },
    ],
    sections: [
      {
        id: 'section-a',
        label: 'Intro',
        role: 'intro',
        startTick: 0,
        durationTicks: 960,
        energy: 0.5,
        chordIds: ['chord-a'],
      },
    ],
    patterns: [
      {
        id: 'pattern-a',
        lengthTicks: 480,
        notes: [
          {
            id: 'note-a',
            pitch: 60,
            velocity: 100,
            startTick: 0,
            durationTicks: 120,
            origin: 'generated',
            locked: false,
          },
          {
            id: 'note-b',
            pitch: 61,
            velocity: 80,
            startTick: 420,
            durationTicks: 60,
            origin: 'user',
            locked: true,
          },
        ],
      },
    ],
    clips: [
      {
        id: 'clip-a',
        trackId: 'track-a',
        patternId: 'pattern-a',
        startTick: 240,
        durationTicks: 550,
        repeat: true,
        transpose: 2,
      },
      {
        id: 'clip-b',
        trackId: 'track-b',
        patternId: 'pattern-a',
        startTick: 960,
        durationTicks: 960,
        repeat: false,
        transpose: 0,
      },
    ],
  };
}

const noteEdit = {
  type: 'edit-notes',
  expectedRevision: 0,
  clipId: 'clip-a',
  source: 'user',
  changes: [{ type: 'update', noteId: 'note-a', fields: { pitch: 65 } }],
} satisfies ProjectEdit;

describe('TB-303 settings', () => {
  it('saves the knobs of a track and rejects values outside the panel', () => {
    const project = composeProject(DEFAULT_BRIEF, 'panel');
    const trackId = project.tracks[1].id;
    const change = { type: 'set-track-tb303', expectedRevision: 0, trackId } as const;
    const tb303 = { ...DEFAULT_TB303, wave: 'square', tuning: -0.5 } as const;
    const saved = applyProjectEdit(project, { ...change, tb303 });
    expect(parseProjectJson(serializeProject(saved)).tracks[1].tb303).toEqual(tb303);
    expect(saved.tracks[0]).toEqual(project.tracks[0]);
    for (const patch of [{ cutoff: 1.1 }, { decay: NaN }, { wave: 'sine' as 'saw' }])
      expect(() => applyProjectEdit(project, { ...change, tb303: { ...tb303, ...patch } })).toThrow(
        'TB-303',
      );
  });
});

describe('kind of an empty track', () => {
  const empty: ProjectTrack = {
    id: 'new',
    name: 'Track 5',
    kind: 'midi',
    role: 'instrument',
    editor: 'piano',
    presetId: 'otava',
    channel: 4,
    muted: false,
    solo: false,
    gain: 1,
    pan: 0,
    locked: false,
  };

  it('changes between drums and notes with its sound while it has no patterns', () => {
    const project = composeProject(DEFAULT_BRIEF, 'kind');
    const added = applyProjectEdit(project, {
      type: 'add-track',
      expectedRevision: 0,
      track: empty,
    });
    const sound = (source: Project, trackId: string, presetId: string, kind?: TrackKind) =>
      applyProjectEdit(source, {
        type: 'set-track-sound',
        expectedRevision: source.revisionId,
        trackId,
        presetId,
        ...(kind === undefined ? {} : { kind }),
      });
    const drums = sound(added, 'new', 'tr-909', 'drums');
    expect(drums.tracks.at(-1)).toMatchObject({
      presetId: 'tr-909',
      channel: 9,
      role: 'drums',
      editor: 'drums',
    });
    const back = sound(drums, 'new', 'ukko', 'notes');
    const { channel } = back.tracks.at(-1)!;
    expect(back.tracks.at(-1)).toMatchObject({
      presetId: 'ukko',
      role: 'instrument',
      editor: 'piano',
    });
    expect(channel).not.toBe(9);
    expect(project.tracks.some((track) => track.channel === channel)).toBe(false);
    // The same kind, and an edit that does not say the kind, leave the track as it was.
    expect(sound(added, 'new', 'ukko', 'notes').tracks.at(-1)).toMatchObject({ channel: 4 });
    expect(sound(added, 'new', 'tr-909').tracks.at(-1)).toMatchObject({ channel: 4 });
    // A track with patterns keeps its kind, and the other tracks stay as they were.
    const melodic = project.tracks.find((track) => track.channel !== 9)!;
    expect(() => sound(project, melodic.id, 'tr-909', 'drums')).toThrow('keeps its kind');
    expect(drums.tracks.slice(0, -1)).toEqual(project.tracks);
  });

  it('takes the step sequencer with the TB-303 while it is empty and gives it back after', () => {
    const project = composeProject(DEFAULT_BRIEF, 'kind');
    const added = applyProjectEdit(project, {
      type: 'add-track',
      expectedRevision: 0,
      track: empty,
    });
    const sound = (source: Project, trackId: string, presetId: string, kind?: TrackKind) =>
      applyProjectEdit(source, {
        type: 'set-track-sound',
        expectedRevision: source.revisionId,
        trackId,
        presetId,
        ...(kind === undefined ? {} : { kind }),
      });
    const acid = sound(added, 'new', 'acid', 'notes');
    expect(acid.tracks.at(-1)).toMatchObject({ presetId: 'acid', editor: 'mono', channel: 4 });
    expect(sound(acid, 'new', 'kullervo', 'notes').tracks.at(-1)).toMatchObject({
      presetId: 'kullervo',
      editor: 'piano',
    });
    // From drums straight to the TB-303
    const turso = sound(added, 'new', 'turso', 'notes');
    expect(turso.tracks.at(-1)).toMatchObject({ presetId: 'turso', editor: 'mono' });
    expect(sound(turso, 'new', 'kullervo', 'notes').tracks.at(-1)).toMatchObject({
      editor: 'piano',
    });
    const fromDrums = sound(sound(added, 'new', 'tr-909', 'drums'), 'new', 'acid', 'notes');
    expect(fromDrums.tracks.at(-1)).toMatchObject({ presetId: 'acid', editor: 'mono' });
    // A track with patterns keeps the editor that it has.
    const melodic = project.tracks.find(
      (track) => track.channel !== 9 && track.presetId !== 'acid',
    )!;
    const before = melodic.editor;
    const changed = sound(project, melodic.id, 'acid', 'notes');
    expect(changed.tracks.find(({ id }) => id === melodic.id)!.editor).toBe(before);
  });

  it('becomes an audio track, which names no instrument and has no editor', () => {
    const project = composeProject(DEFAULT_BRIEF, 'kind');
    const added = applyProjectEdit(project, {
      type: 'add-track',
      expectedRevision: 0,
      track: empty,
    });
    const change = (source: Project, presetId: string, kind?: TrackKind) =>
      applyProjectEdit(source, {
        type: 'set-track-sound',
        expectedRevision: source.revisionId,
        trackId: 'new',
        presetId,
        ...(kind && { kind }),
      });
    const audio = change(added, AUDIO_PRESET_ID, 'audio');
    const track = audio.tracks.at(-1)!;
    expect(track).toMatchObject({ kind: 'audio', presetId: 'audio', role: 'audio', channel: 4 });
    expect(track.editor).toBeUndefined();
    expect(track.workflow).toBeUndefined();
    expect(parseProjectJson(serializeProject(audio)).tracks.at(-1)).toEqual(track);
    // From drums the track moves off the drum channel.
    const fromDrums = change(change(added, 'tr-909', 'drums'), AUDIO_PRESET_ID, 'audio');
    expect(fromDrums.tracks.at(-1)!.channel).not.toBe(9);
    // An instrument on an audio track, or audio on a track of notes, is not a project.
    expect(() => change(added, AUDIO_PRESET_ID)).toThrow('audio track');
    expect(() => change(audio, 'ukko')).toThrow('audio track');
    expect(change(audio, 'ukko', 'notes').tracks.at(-1)).toMatchObject({
      kind: 'midi',
      presetId: 'ukko',
      editor: 'piano',
    });
    for (const bad of [
      { type: 'set-track-editor', trackId: 'new', editor: 'piano' },
      { type: 'set-track-workflow', trackId: 'new', workflow: 'pattern' },
    ] as const)
      expect(() =>
        applyProjectEdit(audio, { ...bad, expectedRevision: audio.revisionId }),
      ).toThrow();
  });
});

describe('instrument patches', () => {
  it('saves the program and controls of a track and drops them with its sound', () => {
    const project = composeProject(DEFAULT_BRIEF, 'patch');
    const trackId = project.tracks[1].id;
    const change = { type: 'set-track-patch', expectedRevision: 0, trackId } as const;
    const patch = { program: 'wide-pluck', values: { cutoff: 0.4, detune: 12 } };
    const saved = applyProjectEdit(project, { ...change, patch });
    expect(parseProjectJson(serializeProject(saved)).tracks[1].patch).toEqual(patch);
    expect(saved.tracks[0]).toEqual(project.tracks[0]);
    const other = applyProjectEdit(saved, {
      type: 'set-track-sound',
      expectedRevision: saved.revisionId,
      trackId,
      presetId: 'pluck',
    });
    expect(other.tracks[1].patch).toBeUndefined();
    for (const bad of [
      { program: '', values: {} },
      { program: 'a', values: { cutoff: NaN } },
      { program: 'a', values: { 'bad key': 1 } },
      {
        program: 'a',
        values: Object.fromEntries(Array.from({ length: 129 }, (_, i) => ['v' + i, 0])),
      },
    ])
      expect(() => applyProjectEdit(project, { ...change, patch: bad })).toThrow('Invalid project');
  });
});

describe('reverb and compressor', () => {
  const reverb = { ...newEffect('reverb', 'room'), decayMs: 2400 } as ChannelEffect;
  const squeeze = newEffect('compressor', 'squeeze');
  const duck = (sidechainTrackId: string) =>
    ({ ...newEffect('compressor', 'duck'), sidechainTrackId }) as ChannelEffect;
  const base = composeProject(DEFAULT_BRIEF, 'effects');
  const [kick, pad, other] = base.tracks;
  const withEffects = (effects: readonly ChannelEffect[], trackId = pad.id) =>
    applyProjectEdit(base, { type: 'set-track-effects', expectedRevision: 0, trackId, effects });

  it('saves them, undoes them and leaves the notes and other projects as they are', () => {
    const effects = [reverb, squeeze, duck(kick.id)];
    const saved = withEffects(effects);
    expect(saved.schemaVersion).toBe(base.schemaVersion);
    const read = parseProjectJson(serializeProject(saved));
    expect(read.tracks[1].effects).toEqual(effects);
    // A compressor of its own channel has no field for a sidechain.
    expect(read.tracks[1].effects![1]).not.toHaveProperty('sidechainTrackId');
    expect(compileProject(saved)).toEqual(compileProject(base));
    let history = createProjectHistory(base);
    history = commitProjectEdit(history, {
      type: 'set-track-effects',
      expectedRevision: 0,
      trackId: pad.id,
      effects,
    });
    expect(undoProjectEdit(history, 1).current.tracks).toEqual(base.tracks);
  });

  it('saves a vocal processor with its key and refuses what it does not know', () => {
    const vocal = { ...newEffect('vocal', 'voice'), root: 9, scale: 'minor' } as ChannelEffect;
    const saved = withEffects([vocal]);
    expect(parseProjectJson(serializeProject(saved)).tracks[1].effects).toEqual([vocal]);
    for (const [patch, message] of [
      [{ root: 12 }, /vocal key/],
      [{ scale: 'blues' }, /vocal scale/],
      [{ tune: 101 }, /Tune/],
      [{ speedMs: -5 }, /Speed/],
      [{ deEss: 0.5 }, /De-ess/],
      [{ compress: undefined }, /Compress/],
      [{ double: 200 }, /Double/],
    ] as [object, RegExp][])
      expect(() => withEffects([{ ...vocal, ...patch } as ChannelEffect])).toThrow(message);
  });

  it('refuses settings outside their range and sidechains that lead nowhere', () => {
    for (const [effect, message] of [
      [{ ...reverb, decayMs: 100 }, /Decay/],
      [{ ...reverb, damping: 101 }, /Damping/],
      [{ ...reverb, preDelayMs: undefined }, /Pre-delay/],
      [{ ...squeeze, thresholdDb: 1 }, /Threshold/],
      [{ ...squeeze, ratio: 2.5 }, /Ratio/],
      [{ ...squeeze, attackMs: 0 }, /Attack/],
      [{ ...squeeze, releaseMs: 5000 }, /Release/],
      [{ ...squeeze, makeupDb: -1 }, /Make-up/],
      [duck('nobody'), /sidechain/],
      [duck(pad.id), /sidechain/],
      [duck('not an ID'), /ID/],
      [{ ...reverb, type: 'chorus' }, /effect type/],
    ] as [ChannelEffect, RegExp][])
      expect(() => withEffects([effect])).toThrow(message);
    // Two channels can listen to each other: each one hears the other before its inserts.
    const both = applyProjectEdit(withEffects([duck(kick.id)]), {
      type: 'set-track-effects',
      expectedRevision: 1,
      trackId: kick.id,
      effects: [{ ...duck(pad.id), id: 'back' }],
    });
    expect(both.tracks[0].effects).toHaveLength(1);
  });

  it('bypasses a compressor whose source is deleted and brings both back on undo', () => {
    const project = withEffects([reverb, duck(kick.id)]);
    let history = createProjectHistory(project);
    history = commitProjectEdit(history, {
      type: 'delete-track',
      expectedRevision: 1,
      trackId: kick.id,
    });
    expect(history.current.tracks[0].effects).toEqual([
      reverb,
      { ...newEffect('compressor', 'duck'), bypass: true },
    ]);
    expect(undoProjectEdit(history, 2).current.tracks).toEqual(project.tracks);
    // A compressor that listens to another track keeps it.
    const kept = applyProjectEdit(project, {
      type: 'delete-track',
      expectedRevision: 1,
      trackId: other.id,
    });
    expect(kept.tracks[1].effects).toEqual(project.tracks[1].effects);

    const locked = applyProjectEdit(project, {
      type: 'set-track-lock',
      expectedRevision: 1,
      trackId: pad.id,
      locked: true,
    });
    expect(() =>
      applyProjectEdit(locked, { type: 'delete-track', expectedRevision: 2, trackId: kick.id }),
    ).toThrow('A compressor of a locked track listens to this track');
  });
});

describe('deleting a track', () => {
  it('takes the track away with its clips and patterns and brings them back on undo', () => {
    const project = composeProject(DEFAULT_BRIEF, 'delete');
    const [first, second] = project.tracks;
    let history = createProjectHistory(project);
    history = commitProjectEdit(history, {
      type: 'delete-track',
      expectedRevision: 0,
      trackId: first.id,
    });
    const without = history.current;
    expect(without.tracks.map(({ id }) => id)).toEqual(project.tracks.slice(1).map(({ id }) => id));
    expect(without.clips).toEqual(project.clips.filter(({ trackId }) => trackId !== first.id));
    // Only the patterns of the other tracks are left, and every one of them is played.
    const played = new Set(without.clips.map(({ patternId }) => patternId));
    expect(without.patterns.every(({ id }) => played.has(id))).toBe(true);
    expect(without.patterns.length).toBeLessThan(project.patterns.length);
    // The others keep the color that their old place gave them.
    expect(without.tracks[0].color).toBe(1);
    expect(without.tracks.find(({ id }) => id === second.id)).toEqual({ ...second, color: 1 });
    const undone = undoProjectEdit(history, 1).current;
    expect(undone.tracks).toEqual(project.tracks);
    expect(undone.clips).toEqual(project.clips);
    expect(undone.patterns).toEqual(project.patterns);
  });

  it('keeps a pattern that another track plays and gives up the bank of the track', () => {
    const base = composeProject(DEFAULT_BRIEF, 'shared');
    const melodic = base.tracks.filter(({ channel }) => channel !== 9);
    const [owner, other] = melodic;
    const clip = base.clips.find(({ trackId }) => trackId === owner.id)!;
    const project = validateProject({
      ...base,
      patterns: base.patterns.map((pattern) =>
        pattern.id === clip.patternId ? { ...pattern, trackId: owner.id } : pattern,
      ),
      clips: [...base.clips, { ...clip, id: 'clip-shared', trackId: other.id }].filter(
        (item) => item.id === 'clip-shared' || item.trackId !== other.id,
      ),
    });
    const without = applyProjectEdit(project, {
      type: 'delete-track',
      expectedRevision: 0,
      trackId: owner.id,
    });
    const kept = without.patterns.find(({ id }) => id === clip.patternId)!;
    expect(kept.notes).toEqual(project.patterns.find(({ id }) => id === clip.patternId)!.notes);
    expect(kept.trackId).toBeUndefined();
    expect(without.clips.some(({ id }) => id === 'clip-shared')).toBe(true);
  });

  it('leaves a locked track and a track with locked notes alone', () => {
    const project = composeProject(DEFAULT_BRIEF, 'locks');
    const [first] = project.tracks;
    const locked = applyProjectEdit(project, {
      type: 'set-track-lock',
      expectedRevision: 0,
      trackId: first.id,
      locked: true,
    });
    expect(() =>
      applyProjectEdit(locked, { type: 'delete-track', expectedRevision: 1, trackId: first.id }),
    ).toThrow('locked track');
    const clip = project.clips.find(({ trackId }) => trackId === first.id)!;
    const note = project.patterns.find(({ id }) => id === clip.patternId)!.notes[0];
    const noteLocked = validateProject({
      ...project,
      patterns: project.patterns.map((pattern) =>
        pattern.id === clip.patternId
          ? {
              ...pattern,
              notes: pattern.notes.map((item) =>
                item.id === note.id ? { ...item, locked: true } : item,
              ),
            }
          : pattern,
      ),
    });
    expect(() =>
      applyProjectEdit(noteLocked, {
        type: 'delete-track',
        expectedRevision: 0,
        trackId: first.id,
      }),
    ).toThrow('locked notes');
    expect(() =>
      applyProjectEdit(project, { type: 'delete-track', expectedRevision: 0, trackId: 'nobody' }),
    ).toThrow('Unknown track');
  });
});

describe('track order', () => {
  it('moves a track with undo and keeps its music, color, channel and lock', () => {
    const project = composeProject(DEFAULT_BRIEF, 'order');
    const ids = project.tracks.map(({ id }) => id);
    const [first, second] = ids;
    const locked = applyProjectEdit(project, {
      type: 'set-track-lock',
      expectedRevision: 0,
      trackId: first,
      locked: true,
    });
    let history = createProjectHistory(locked);
    history = commitProjectEdit(history, {
      type: 'move-track',
      expectedRevision: 1,
      trackId: first,
      index: ids.length - 1,
    });
    const moved = history.current;
    expect(moved.tracks.map(({ id }) => id)).toEqual([...ids.slice(1), first]);
    // Every track keeps the color that its old place gave it.
    expect(moved.tracks.map(({ color }) => color)).toEqual([
      ...ids.slice(1).map((_, index) => index + 1),
      0,
    ]);
    for (const track of locked.tracks)
      expect(moved.tracks.find(({ id }) => id === track.id)).toEqual({
        ...track,
        color: locked.tracks.indexOf(track),
      });
    expect(moved.clips).toEqual(locked.clips);
    expect(moved.patterns).toEqual(locked.patterns);
    expect(parseProjectJson(serializeProject(moved))).toEqual(moved);

    // The compiled song and the MIDI file follow the order, and every track keeps its notes.
    const before = compileProject(locked);
    const after = compileProject(moved);
    expect(after.tracks.map(({ id }) => id)).toEqual(moved.tracks.map(({ id }) => id));
    for (const track of before.tracks)
      expect(after.tracks.find(({ id }) => id === track.id)).toEqual(track);
    expect(exportMidi(moved)).toHaveLength(exportMidi(locked).length);
    const names = (midi: Uint8Array) => {
      const text = new TextDecoder('latin1').decode(midi);
      return locked.tracks
        .map(({ name }) => ({ name, at: text.indexOf(name) }))
        .sort((a, b) => a.at - b.at)
        .map(({ name }) => name);
    };
    expect(names(exportMidi(moved))).toEqual(moved.tracks.map(({ name }) => name));

    // An edit that names a track still finds it.
    const renamed = applyProjectEdit(moved, {
      type: 'rename-track',
      expectedRevision: 2,
      trackId: second,
      name: 'Renamed',
    });
    expect(renamed.tracks[0]).toMatchObject({ id: second, name: 'Renamed' });

    const undone = undoProjectEdit(history, 2);
    expect(undone.current.tracks).toEqual(locked.tracks);
    expect(redoProjectEdit(undone, 3).current.tracks).toEqual(moved.tracks);
  });

  it('rejects unknown tracks, places outside the project and moves that change nothing', () => {
    const project = composeProject(DEFAULT_BRIEF, 'order');
    const trackId = project.tracks[1].id;
    const move = (id: string, index: number) =>
      applyProjectEdit(project, { type: 'move-track', expectedRevision: 0, trackId: id, index });
    expect(() => move('missing', 0)).toThrow('Unknown track');
    for (const index of [-1, 0.5, project.tracks.length, NaN])
      expect(() => move(trackId, index)).toThrow('Unknown place');
    expect(() => move(trackId, 1)).toThrow('already there');
    expect(move(trackId, 0).tracks.map(({ id }) => id)).toEqual([
      trackId,
      project.tracks[0].id,
      ...project.tracks.slice(2).map(({ id }) => id),
    ]);
  });
});

describe('versioned projects', () => {
  it('round-trips the native JSON and preserves stable identities', () => {
    const project = projectFixture();
    const json = serializeProject(project);
    expect(parseProjectJson(json)).toEqual(project);
    expect(serializeProject(parseProjectJson(json))).toBe(json);
    const generated = composeProject(DEFAULT_BRIEF, 'realized');
    expect(composeProject(DEFAULT_BRIEF, 'realized')).toEqual(generated);
    expect(parseProjectJson(serializeProject(generated))).toEqual(generated);
    expect(generated.sections[0].chordIds[0]).toBe(generated.harmony[0].id);
  });

  it('rejects unknown schema versions and non-integer placement', () => {
    const project = projectFixture();
    expect(() => parseProjectJson('{')).toThrow();
    expect(() => validateProject({ ...project, schemaVersion: 1 })).toThrow(/schema version/);
    expect(() => validateProject({ ...project, durationTicks: 1.5 })).toThrow(/duration/);
    expect(() => validateProject({ ...project, tempoMap: [] })).toThrow(/tempo/);
    expect(() =>
      validateProject({ ...project, meterMap: [{ startTick: 0, numerator: 3, denominator: 4 }] }),
    ).toThrow(/meter/);
    expect(() =>
      validateProject({ ...project, clips: [{ ...project.clips[0], startTick: 0.5 }] }),
    ).toThrow(/clip start/);
  });

  it('rejects broken references, duplicate IDs and invalid note and clip boundaries', () => {
    const project = projectFixture();
    const validateClip = (clip: object) =>
      validateProject({ ...project, clips: [{ ...project.clips[0], ...clip }] });
    expect(() => validateClip({ trackId: 'missing' })).toThrow(/clip reference/);
    expect(() => validateClip({ patternId: 'missing' })).toThrow(/clip reference/);
    expect(() => validateClip({ id: project.tracks[0].id })).toThrow(/duplicate ID/);
    expect(() => validateClip({ durationTicks: project.durationTicks })).toThrow(/clip duration/);
    expect(() => validateClip({ transpose: 70 })).toThrow(/transposed pitch/);
    const validateNote = (note: object) =>
      validateProject({
        ...project,
        patterns: [
          { ...project.patterns[0], notes: [{ ...project.patterns[0].notes[0], ...note }] },
        ],
      });
    expect(() => validateNote({ pitch: 128 })).toThrow(/pitch/);
    expect(() => validateNote({ velocity: 0 })).toThrow(/velocity/);
    expect(() => validateNote({ startTick: 479, durationTicks: 2 })).toThrow(/note duration/);
    expect(() =>
      validateProject({
        ...project,
        sections: [{ ...project.sections[0], chordIds: ['missing'] }],
      }),
    ).toThrow(/section chord reference/);
    expect(() =>
      validateProject({ ...project, harmony: [{ ...project.harmony[0], startTick: 900 }] }),
    ).toThrow(/section chord reference/);
  });

  it('expands reusable patterns, clips repeated note tails and transposes without changing the source', () => {
    const project = projectFixture();
    const before = serializeProject(project);
    const output = compileProject(project);
    expect(output.tracks[0].notes).toEqual([
      { pitch: 62, velocity: 100, tick: 240, duration: 120 },
      { pitch: 63, velocity: 80, tick: 660, duration: 60 },
      { pitch: 62, velocity: 100, tick: 720, duration: 70 },
    ]);
    expect(output.tracks[1].notes.map(({ tick }) => tick)).toEqual([960, 1_380]);
    expect(output.sections[0]).toEqual({ id: 'section-a', name: 'Intro', tick: 0, duration: 960 });
    expect(serializeProject(project)).toBe(before);
  });

  it.each(GENRES)('keeps existing Standard MIDI bytes for %s', (genre) => {
    for (const barsPerSection of [8, 16, 32] as const) {
      const brief = { ...DEFAULT_BRIEF, genre, barsPerSection, root: 11 };
      expect(
        Buffer.from(exportMidi(composeProject(brief, 'legacy-parity'))).equals(
          exportMidi(compose(brief)),
        ),
      ).toBe(true);
    }
  });
});

describe('project transactions', () => {
  it('preserves ordered channel inserts through project files and validates edits', () => {
    const project = projectFixture();
    const trackId = project.tracks[0].id;
    const delay = {
      id: 'echo',
      type: 'delay',
      timeMs: 333,
      feedback: 45,
      mix: 60,
      bypass: false,
    } as const;
    const drive = { id: 'drive', type: 'overdrive', driveDb: 12, mix: 20, bypass: true } as const;
    const change = {
      type: 'set-track-effects',
      expectedRevision: 0,
      trackId,
      effects: [drive, delay],
    } as const;
    const saved = applyProjectEdit(project, change);
    expect(parseProjectJson(serializeProject(saved)).tracks[0].effects).toEqual([drive, delay]);
    expect(saved.tracks[1]).toEqual(project.tracks[1]);
    expect(compileProject(saved)).toEqual(compileProject(project));
    expect(
      applyProjectEdit(saved, { ...change, expectedRevision: 1, effects: [] }).tracks[0].effects,
    ).toBeUndefined();
    expect(() => applyProjectEdit(project, { ...change, effects: [delay, delay] })).toThrow(
      /duplicate ID/,
    );
    expect(() =>
      applyProjectEdit(project, { ...change, effects: [{ ...delay, feedback: 100 }] }),
    ).toThrow(/Feedback/);
    const locked = applyProjectEdit(project, {
      type: 'set-track-lock',
      expectedRevision: 0,
      trackId,
      locked: true,
    });
    expect(() => applyProjectEdit(locked, { ...change, expectedRevision: 1 })).toThrow(
      /locked track/,
    );
  });

  it('opens the sounds of the first sound set with the programs that took their place', () => {
    const project = projectFixture();
    const [first, second] = project.tracks;
    const opened = (track: Partial<ProjectTrack>) =>
      validateProject({ ...project, tracks: [{ ...first, ...track }, second] }).tracks[0];
    expect(opened({ presetId: 'sub' })).toMatchObject({
      presetId: 'ukko',
      patch: { program: 'sub-bass', values: {} },
    });
    expect(opened({ presetId: 'deep' }).patch?.program).toBe('sub-sine');
    expect(opened({ presetId: 'arp' })).toMatchObject({
      presetId: 'otava',
      patch: { program: 'bright-arp' },
    });
    expect(opened({ presetId: 'pad' }).patch?.program).toBe('warm-pad');
    // A track without a sound played one by its role.
    expect(opened({ presetId: null, role: 'bass' })).toMatchObject({
      presetId: 'ukko',
      patch: { program: 'sub-bass' },
    });
    expect(opened({ presetId: null, role: 'chords' }).presetId).toBe('otava');
    expect(opened({ presetId: null, role: 'lead' }).presetId).toBeNull();
    // Drum tracks and other sounds stay as they are, and opening twice changes nothing more.
    expect(opened({ presetId: null, role: 'bass', channel: 9 }).presetId).toBeNull();
    expect(opened({ presetId: 'acid' }).patch).toBeUndefined();
    const once = opened({ presetId: 'sub' });
    expect(opened(once)).toEqual(once);
  });

  it('saves a lane for every knob of the TB-303 and plays them only on a TB-303 track', () => {
    const project = projectFixture();
    const trackId = project.tracks[0].id;
    const automation = {
      envMod: [{ tick: 0, value: 0.2 }],
      decay: [
        { tick: 0, value: 0.1 },
        { tick: 480, value: 0.9 },
      ],
      accent: [{ tick: 240, value: 1 }],
    };
    const automated = applyProjectEdit(project, {
      type: 'set-track-automation',
      expectedRevision: 0,
      trackId,
      automation,
    });
    expect(parseProjectJson(serializeProject(automated)).tracks[0].automation).toEqual(automation);
    expect(() =>
      applyProjectEdit(project, {
        type: 'set-track-automation',
        expectedRevision: 0,
        trackId,
        automation: { accent: [{ tick: 0, value: 1.5 }] },
      }),
    ).toThrow(/automation value/);
    expect(automationParameters({ presetId: 'acid' })).toEqual([
      'volume',
      'pan',
      'lowCut',
      'channel.cutoff',
      'channel.resonance',
      'cutoff',
      'resonance',
      'envMod',
      'decay',
      'accent',
      'velocity',
    ]);
    expect(automationParameters({ presetId: 'turso' })).toEqual(
      automationParameters({ presetId: 'acid' }),
    );
    expect(automationParameters({ presetId: 'toString' })).toHaveLength(6);
    expect(automationParameters({ presetId: 'otava' })).toEqual([
      'volume',
      'pan',
      'lowCut',
      'cutoff',
      'resonance',
      'velocity',
    ]);
  });

  it('saves points that hold, and says what is wrong with a lane that is too long', () => {
    const project = projectFixture();
    const track = project.tracks[0];
    const edit = (lane: string, points: readonly unknown[]) =>
      applyProjectEdit(project, {
        type: 'set-track-automation',
        expectedRevision: project.revisionId,
        trackId: track.id,
        automation: { [lane]: points } as TrackAutomation,
      });
    const held = [
      { tick: 0, value: 0.2, hold: true },
      { tick: 120, value: 0.6 },
    ];
    const saved = parseProjectJson(serializeProject(edit('cutoff', held)));
    expect(saved.tracks[0].automation).toEqual({ cutoff: held });
    // A point that does not hold has no field, as in every project from before.
    expect(edit('cutoff', [{ tick: 0, value: 0.2, hold: false }]).tracks[0].automation).toEqual({
      cutoff: [{ tick: 0, value: 0.2 }],
    });
    expect(() => edit('cutoff', [{ tick: 0, value: 0.2, hold: 1 }])).toThrow(/automation hold/);
    const many = (count: number) =>
      Array.from({ length: count }, (_, tick) => ({ tick, value: 0.5 }));
    const long = { ...project, durationTicks: 10_000 };
    const withLane = (count: number) =>
      validateProject({
        ...long,
        tracks: [{ ...track, automation: { cutoff: many(count) } }, ...project.tracks.slice(1)],
      });
    expect(withLane(MAX_LANE_POINTS).tracks[0].automation?.cutoff).toHaveLength(MAX_LANE_POINTS);
    expect(() => withLane(MAX_LANE_POINTS + 1)).toThrow(
      `the lane cutoff of ${track.name} has 4097 points, and a lane takes up to 4096`,
    );
  });

  it('has lanes for the channel filter beside those of the filter of the sound', () => {
    const points = [{ tick: 0, value: 0.5 }];
    expect(filterLanes({ presetId: 'turso' }).cutoff).toBe('channel.cutoff');
    expect(filterLanes({ presetId: 'otava' }).cutoff).toBe('cutoff');
    expect(filterLanes().resonance).toBe('resonance');
    // The filter opens for its lane, and only where the sound leaves it no other.
    const automation = { 'channel.cutoff': points };
    expect(trackFilter({ presetId: 'acid', automation })?.enabled).toBe(true);
    expect(trackFilter({ presetId: 'otava', automation })).toBeUndefined();
    expect(trackFilter({ presetId: 'acid', automation: { cutoff: points } })).toBeUndefined();
    const off = { ...DEFAULT_TRACK_FILTER, cutoff: 0.3 };
    expect(trackFilter({ presetId: 'acid', automation, filter: off })).toBe(off);

    const project = projectFixture();
    const edit = (value: number) =>
      applyProjectEdit(project, {
        type: 'set-track-automation',
        expectedRevision: project.revisionId,
        trackId: project.tracks[0].id,
        automation: { 'channel.cutoff': [{ tick: 0, value }] },
      });
    expect(edit(1).tracks[0].automation).toEqual({ 'channel.cutoff': [{ tick: 0, value: 1 }] });
    // These are positions, unlike the lanes of an engine.
    expect(() => edit(1.5)).toThrow(/automation value/);
  });

  it('saves and validates the tone of a channel, and a track without one has no field', () => {
    const project = projectFixture();
    const trackId = project.tracks[0].id;
    const tone = {
      lowCut: { cutoff: 0.3, slope: 48 },
      eq: { lowMid: { hz: 300, gainDb: -4.5, q: 2 }, high: { hz: 9000, gainDb: 2 } },
      width: 140,
      spread: 20,
    } as const;
    const change = { type: 'set-track-tone', expectedRevision: 0, trackId, tone } as const;
    const toned = applyProjectEdit(project, change);
    expect(parseProjectJson(serializeProject(toned)).tracks[0].tone).toEqual(tone);
    expect(toned.tracks[1]).toEqual(project.tracks[1]);
    const cleared = applyProjectEdit(toned, { ...change, expectedRevision: 1, tone: {} });
    expect(cleared.tracks[0]).toEqual(project.tracks[0]);
    expect('tone' in cleared.tracks[0]).toBe(false);
    const wrong = (value: object) => () =>
      applyProjectEdit(project, { ...change, tone: value as typeof tone });
    expect(wrong({ lowCut: { cutoff: 0.3, slope: 18 } })).toThrow(/slope/);
    expect(wrong({ lowCut: { cutoff: 1.1, slope: 12 } })).toThrow(/low cut/);
    expect(wrong({ eq: { lowMid: { hz: 300, gainDb: 1 } } })).toThrow(/channel q/);
    expect(wrong({ eq: { low: { hz: 10, gainDb: 1 } } })).toThrow(/channel hz/);
    expect(wrong({ eq: { middle: { hz: 300, gainDb: 1, q: 1 } } })).toThrow(/equalizer band/);
    expect(wrong({ width: 250 })).toThrow(/channel width/);
  });

  it('saves lanes with the values of the controls of an engine', () => {
    const project = projectFixture();
    const trackId = project.tracks[0].id;
    const edit = (automation: unknown) =>
      applyProjectEdit(project, {
        type: 'set-track-automation',
        expectedRevision: 0,
        trackId,
        automation: automation as TrackAutomation,
      });
    const automation = {
      cutoff: [{ tick: 0, value: 0.5 }],
      'turso.wobbleRate': [
        { tick: 0, value: 6 },
        { tick: 480, value: 0 },
      ],
      // The shared code does not know the engines, so a lane of another sound stays in the file.
      'general-midi.shift': [{ tick: 0, value: -12.5 }],
    };
    const saved = (project: Project) =>
      parseProjectJson(serializeProject(project)).tracks[0].automation;
    expect(saved(edit(automation))).toEqual(automation);
    for (const name of [
      'wobble',
      'turso.',
      '.wobble',
      'Turso.wobble',
      'turso.wobble.rate',
      'a b.c',
    ])
      expect(saved(edit({ [name]: [{ tick: 0, value: 0 }] })), name).toBeUndefined();
    const point = (value: unknown, tick = 0) => ({ 'turso.wobble': [{ tick, value }] });
    expect(() => edit(point(1e7))).toThrow(/automation value/);
    expect(() => edit(point('1'))).toThrow(/automation value/);
    expect(() => edit(point(1, 0.5))).toThrow(/automation tick/);
    const many = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`turso.knob${i}`, [{ tick: 0, value: 0 }]]),
      );
    expect(Object.keys(saved(edit(many(64)))!)).toHaveLength(64);
    expect(() => edit(many(65))).toThrow(/automation lanes/);
  });

  it('saves and validates channel filters without changing existing automation or other tracks', () => {
    const project = projectFixture();
    const trackId = project.tracks[0].id;
    const automated = applyProjectEdit(project, {
      type: 'set-track-automation',
      expectedRevision: 0,
      trackId,
      automation: { resonance: [{ tick: 0, value: 0.3 }] },
    });
    const change = {
      type: 'set-track-filter',
      expectedRevision: 1,
      trackId,
      filter: { enabled: true, mode: 'highpass', cutoff: 0.35, resonance: 0.1 },
    } as const;
    const filtered = applyProjectEdit(automated, change);
    expect(automated.tracks[0].filter).toBeUndefined();
    expect(parseProjectJson(serializeProject(filtered)).tracks).toEqual(filtered.tracks);
    expect(filtered.tracks[0].filter).toEqual(change.filter);
    expect(filtered.tracks[0].automation).toEqual(automated.tracks[0].automation);
    expect(filtered.tracks[1]).toEqual(automated.tracks[1]);
    expect(() =>
      applyProjectEdit(automated, { ...change, filter: { ...change.filter, cutoff: 1.1 } }),
    ).toThrow(/filter cutoff/);
    const locked = applyProjectEdit(automated, {
      type: 'set-track-lock',
      expectedRevision: 1,
      trackId,
      locked: true,
    });
    expect(() => applyProjectEdit(locked, { ...change, expectedRevision: 2 })).toThrow(
      /locked track/,
    );
  });

  it('saves mixer changes with undo and keeps the level and pan of locked tracks', () => {
    const project = composeProject(DEFAULT_BRIEF, 'mix');
    const trackId = project.tracks[0].id;
    let history = createProjectHistory(project);
    history = commitProjectEdit(history, {
      type: 'set-track-mix',
      expectedRevision: 0,
      trackId,
      mix: { gain: 0.4, pan: -0.5 },
    });
    history = commitProjectEdit(history, {
      type: 'set-master-gain',
      expectedRevision: 1,
      gain: 0.55,
    });
    expect(history.current.tracks[0]).toEqual({ ...project.tracks[0], gain: 0.4, pan: -0.5 });
    expect(history.current.tracks[1]).toEqual(project.tracks[1]);
    expect(parseProjectJson(serializeProject(history.current))).toEqual(history.current);
    expect(exportMidi(history.current)).toEqual(exportMidi(project));
    const undone = undoProjectEdit(history, 2).current;
    expect(undone.masterGain).toBeUndefined();
    expect(undone.tracks[0].gain).toBe(0.4);

    const locked = applyProjectEdit(project, {
      type: 'set-track-lock',
      expectedRevision: 0,
      trackId,
      locked: true,
    });
    const mix = (mix: object) =>
      applyProjectEdit(locked, { type: 'set-track-mix', expectedRevision: 1, trackId, mix });
    expect(() => mix({ gain: 0.2 })).toThrow(/locked track/);
    expect(mix({ muted: true, solo: true }).tracks[0]).toMatchObject({ muted: true, solo: true });
    expect(() =>
      applyProjectEdit(project, { type: 'set-master-gain', expectedRevision: 0, gain: 1.1 }),
    ).toThrow(/master gain/);
  });

  it('raises and lowers a track by its trim and leaves a neutral one out', () => {
    const project = composeProject(DEFAULT_BRIEF, 'trim');
    const trackId = project.tracks[0].id;
    const trim = (source: Project, trimDb: number) =>
      applyProjectEdit(source, {
        type: 'set-track-mix',
        expectedRevision: source.revisionId,
        trackId,
        mix: { trimDb },
      });
    const raised = trim(project, 14.5);
    expect(raised.tracks[0]).toEqual({ ...project.tracks[0], trimDb: 14.5 });
    expect(raised.schemaVersion).toBe(project.schemaVersion);
    expect(parseProjectJson(serializeProject(raised))).toEqual(raised);
    expect(exportMidi(raised)).toEqual(exportMidi(project));
    expect(trim(raised, 0).tracks[0]).toEqual(project.tracks[0]);
    for (const limit of [-24, 24]) expect(trim(project, limit).tracks[0].trimDb).toBe(limit);
    for (const beyond of [-24.5, 24.5, NaN]) expect(() => trim(project, beyond)).toThrow(/trim/);

    const locked = applyProjectEdit(raised, {
      type: 'set-track-lock',
      expectedRevision: 1,
      trackId,
      locked: true,
    });
    expect(() => trim(locked, 3)).toThrow(/locked track/);
  });

  it('forks a shared pattern by default and preserves unrelated tracks and source identities', () => {
    const project = projectFixture();
    const before = serializeProject(project);
    const edited = applyProjectEdit(project, noteEdit);
    expect(applyProjectEdit(project, noteEdit)).toEqual(edited);
    expect(edited.revisionId).toBe(1);
    expect(edited.tracks).toEqual(project.tracks);
    expect(edited.clips[1]).toEqual(project.clips[1]);
    expect(edited.patterns[0]).toEqual(project.patterns[0]);
    expect(edited.clips[0].patternId).toBe(edited.patterns[1].id);
    expect(edited.patterns[1].notes[0]).toMatchObject({ pitch: 65, origin: 'user' });
    expect(edited.patterns[1].notes[0].id).not.toBe(project.patterns[0].notes[0].id);
    expect(edited.patterns[1].notes[1]).toMatchObject({ pitch: 61, locked: true, origin: 'user' });
    expect(compileProject(edited).tracks[1]).toEqual(compileProject(project).tracks[1]);
    expect(serializeProject(project)).toBe(before);
  });

  it('edits a shared pattern only by explicit request and protects all locked tracks', () => {
    const project = projectFixture();
    const shared = applyProjectEdit(project, { ...noteEdit, patternMode: 'shared' });
    expect(shared.patterns).toHaveLength(1);
    expect(shared.patterns[0].notes[0].id).toBe('note-a');
    expect(compileProject(shared).tracks[1].notes[0].pitch).toBe(65);
    const locked = applyProjectEdit(project, {
      type: 'set-track-lock',
      expectedRevision: 0,
      trackId: 'track-b',
      locked: true,
    });
    expect(() =>
      applyProjectEdit(locked, { ...noteEdit, expectedRevision: 1, patternMode: 'shared' }),
    ).toThrow(/locked track/);
    expect(() =>
      applyProjectEdit(locked, { ...noteEdit, expectedRevision: 1, clipId: 'clip-b' }),
    ).toThrow(/locked track/);
    expect(applyProjectEdit(locked, { ...noteEdit, expectedRevision: 1 }).clips[1]).toEqual(
      locked.clips[1],
    );
  });

  it('protects locked notes and protects manual notes from generation after unlock', () => {
    const project = projectFixture();
    const deletion = { type: 'delete', noteId: 'note-b' } as const;
    expect(() => applyProjectEdit(project, { ...noteEdit, changes: [deletion] })).toThrow(
      /protected note/,
    );
    const unlocked = applyProjectEdit(project, {
      ...noteEdit,
      patternMode: 'shared',
      changes: [{ type: 'set-note-lock', noteId: 'note-b', locked: false }],
    });
    expect(() =>
      applyProjectEdit(unlocked, {
        ...noteEdit,
        expectedRevision: 1,
        source: 'generator',
        changes: [deletion],
      }),
    ).toThrow(/protected note/);
    expect(
      applyProjectEdit(unlocked, {
        ...noteEdit,
        expectedRevision: 1,
        patternMode: 'shared',
        changes: [deletion],
      }).patterns[0].notes.map(({ id }) => id),
    ).toEqual(['note-a']);
  });

  it('rejects stale edits and rolls back an invalid operation atomically', () => {
    const project = projectFixture();
    const before = serializeProject(project);
    expect(() => applyProjectEdit(project, { ...noteEdit, expectedRevision: 1 })).toThrow(
      /revision conflict/,
    );
    expect(() =>
      applyProjectEdit(project, {
        ...noteEdit,
        changes: [
          ...noteEdit.changes,
          {
            type: 'add',
            id: 'new-note',
            fields: { pitch: 60, velocity: 100, startTick: 480, durationTicks: 1 },
          },
        ],
      }),
    ).toThrow(/note start/);
    expect(serializeProject(project)).toBe(before);
  });

  it('undoes and redoes changes without reusing revisions and clears redo after a new edit', () => {
    const initial = createProjectHistory(projectFixture());
    const changed = commitProjectEdit(initial, noteEdit);
    const undone = undoProjectEdit(changed, 1);
    expect(undone.current).toEqual({ ...initial.current, revisionId: 2 });
    expect(() => redoProjectEdit(undone, 1)).toThrow(/revision conflict/);
    const redone = redoProjectEdit(undone, 2);
    expect(redone.current).toEqual({ ...changed.current, revisionId: 3 });
    const newEdit = commitProjectEdit(undone, { ...noteEdit, expectedRevision: 2 });
    expect(newEdit.future).toEqual([]);
    expect(() => redoProjectEdit(newEdit, 3)).toThrow(/No project edit/);
  });
});

describe('arrangement and harmony transactions', () => {
  it('places a new pattern, reuses it on a second track and preserves its data when removing a clip', () => {
    const original = projectFixture();
    const pattern = { id: 'new-pattern', lengthTicks: 480, notes: [] };
    const clip = {
      id: 'new-clip',
      patternId: pattern.id,
      trackId: 'track-a',
      startTick: 0,
      durationTicks: 480,
      repeat: false,
      transpose: 0,
    };
    const history = createProjectHistory(original);
    const placed = commitProjectEdit(history, {
      type: 'add-clip',
      clip,
      pattern,
      expectedRevision: 0,
    });
    const copied = commitProjectEdit(placed, {
      type: 'add-clip',
      clip: { ...clip, id: 'second-placement', trackId: 'track-b' },
      expectedRevision: 1,
    });
    const moved = commitProjectEdit(copied, {
      type: 'update-clip',
      clipId: clip.id,
      expectedRevision: 2,
      placement: {
        trackId: 'track-b',
        startTick: 480,
        durationTicks: 120,
        repeat: true,
        transpose: 0,
      },
    });
    expect(moved.current.clips.find(({ id }) => id === clip.id)).toMatchObject({
      startTick: 480,
      durationTicks: 120,
      trackId: 'track-b',
      patternId: pattern.id,
    });
    const removed = commitProjectEdit(moved, {
      type: 'delete-clip',
      clipId: clip.id,
      expectedRevision: 3,
    });
    expect(removed.current.patterns).toEqual(placed.current.patterns);
    expect(removed.current.clips.find(({ id }) => id === 'second-placement')).toBeDefined();
    const undone = undoProjectEdit(removed, 4);
    expect(undone.current.clips).toEqual(moved.current.clips);
    expect(redoProjectEdit(undone, 5).current.clips).toEqual(removed.current.clips);
  });

  it('rejects unknown placements, out-of-bounds movement and edits affecting locked music', () => {
    const original = projectFixture();
    expect(() =>
      applyProjectEdit(original, {
        type: 'delete-clip',
        expectedRevision: 0,
        clipId: 'clip-a',
      }),
    ).toThrow(/locked notes/);
    const unlocked = {
      ...original,
      patterns: original.patterns.map((pattern) => ({
        ...pattern,
        notes: pattern.notes.map((note) => ({ ...note, locked: false })),
      })),
    };
    const placement = {
      trackId: 'track-a',
      startTick: 1800,
      durationTicks: 480,
      repeat: false,
      transpose: 0,
    };
    expect(() =>
      applyProjectEdit(unlocked, {
        type: 'update-clip',
        expectedRevision: 0,
        clipId: 'clip-a',
        placement,
      }),
    ).toThrow(/clip duration/);
    const locked = applyProjectEdit(unlocked, {
      type: 'set-track-lock',
      expectedRevision: 0,
      trackId: 'track-b',
      locked: true,
    });
    expect(() =>
      applyProjectEdit(locked, {
        type: 'update-clip',
        expectedRevision: 1,
        clipId: 'clip-a',
        placement: { ...placement, trackId: 'track-b' },
      }),
    ).toThrow(/locked track/);
    expect(() =>
      applyProjectEdit(locked, {
        type: 'add-clip',
        expectedRevision: 1,
        clip: { ...original.clips[1], id: 'blocked-clip' },
      }),
    ).toThrow(/locked track/);
    expect(() =>
      applyProjectEdit(unlocked, {
        type: 'add-clip',
        expectedRevision: 0,
        clip: { ...original.clips[1], id: 'missing-pattern', patternId: 'unknown' },
      }),
    ).toThrow(/clip reference/);
    expect(original.clips[0].startTick).toBe(240);
  });

  it('updates and removes section chord references without modifying existing notes', () => {
    const fixture = projectFixture();
    const original = {
      ...fixture,
      sections: [
        ...fixture.sections,
        { ...fixture.sections[0], id: 'section-b', startTick: 960, chordIds: [] },
      ],
    };
    const chord = { ...original.harmony[0], id: 'second-chord', startTick: 480 };
    const added = applyProjectEdit(original, {
      type: 'add-chord',
      expectedRevision: 0,
      chord,
      sectionId: 'section-a',
    });
    expect(added.sections[0].chordIds).toEqual(['chord-a', chord.id]);
    const moved = applyProjectEdit(added, {
      type: 'update-chord',
      expectedRevision: 1,
      chord: { ...chord, startTick: 960, quality: 'major', inversion: 1 },
    });
    expect(moved.sections.map(({ chordIds }) => chordIds)).toEqual([['chord-a'], [chord.id]]);
    const removed = applyProjectEdit(moved, {
      type: 'delete-chord',
      expectedRevision: 2,
      chordId: chord.id,
    });
    expect(removed.sections.map(({ chordIds }) => chordIds)).toEqual([['chord-a'], []]);
    expect(exportMidi(removed)).toEqual(exportMidi(original));
  });
});
