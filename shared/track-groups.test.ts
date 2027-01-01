import { describe, expect, it } from 'vitest';
import { newEffect } from './channel-effects.js';
import type { ChannelEffect } from './channel-effects.js';
import { exportMidi } from './midi.js';
import {
  compileProject,
  parseProjectJson,
  PROJECT_SCHEMA_VERSION,
  serializeProject,
  validateProject,
} from './project.js';
import type { Project, ProjectGroup, ProjectTrack } from './project.js';
import {
  applyProjectEdit,
  commitProjectEdit,
  createProjectHistory,
  undoProjectEdit,
} from './project-edits.js';
import type { ProjectChange } from './project-edits.js';
import { canJoin, canListen, groupFilter, silences } from './track-groups.js';

const track = (id: string, more: Partial<ProjectTrack> = {}): ProjectTrack => ({
  id,
  name: id,
  kind: 'midi',
  role: 'instrument',
  presetId: 'pluck',
  channel: 0,
  muted: false,
  solo: false,
  gain: 1,
  pan: 0,
  locked: false,
  ...more,
});
const group = (id: string, more: Partial<ProjectGroup> = {}): ProjectGroup => ({
  id,
  name: id,
  muted: false,
  solo: false,
  gain: 1,
  pan: 0,
  ...more,
});
const duck = (sidechainTrackId: string, id = `duck-${sidechainTrackId}`) =>
  ({ ...newEffect('compressor', id), sidechainTrackId }) as ChannelEffect;

function song(tracks: readonly ProjectTrack[], groups?: readonly ProjectGroup[]): Project {
  return {
    projectId: 'fixture',
    schemaVersion: PROJECT_SCHEMA_VERSION,
    revisionId: 0,
    title: 'Fixture',
    durationTicks: 1920,
    ppq: 480,
    tempoMap: [{ startTick: 0, bpm: 120 }],
    meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
    key: { root: 0, mode: 'minor' },
    tracks,
    ...(groups && { groups }),
    patterns: [],
    clips: [],
    sections: [],
    harmony: [],
  };
}
const change = (project: Project, edit: ProjectChange) =>
  applyProjectEdit(project, { ...edit, expectedRevision: project.revisionId });
const order = ({ tracks }: Project) =>
  tracks.map(({ id, groupId }) => (groupId ? `${id}@${groupId}` : id)).join(' ');
const letters = (names: string) => names.split('').map((id) => track(id));

describe('groups in a project', () => {
  it('keeps projects without groups as they are', () => {
    const project = validateProject(song(letters('ab')));
    expect(project).not.toHaveProperty('groups');
    expect(project.tracks[0]).not.toHaveProperty('groupId');
    expect(serializeProject(project)).not.toContain('group');
    expect(validateProject(song(letters('ab'), []))).toEqual(project);
  });

  it('round-trips a group with its channel', () => {
    const bass = group('bass', {
      gain: 0.8,
      trimDb: -3.5,
      pan: -0.2,
      filter: { enabled: true, mode: 'highpass', cutoff: 0.2, resonance: 0.1 },
      tone: { lowCut: { cutoff: 0.2, slope: 24 }, width: 120 },
      effects: [newEffect('compressor', 'glue')],
      automation: { cutoff: [{ tick: 0, value: 0.2 }], volume: [{ tick: 480, value: 0.5 }] },
    });
    const project = song(
      [track('sub', { groupId: 'bass' }), track('mid', { groupId: 'bass' })],
      [bass],
    );
    expect(validateProject(project)).toEqual(project);
    expect(parseProjectJson(serializeProject(project))).toEqual(project);
    // Notes know nothing of the mixer.
    const plain = song([track('sub'), track('mid')]);
    expect(compileProject(project)).toEqual(compileProject(plain));
    expect(exportMidi(project)).toEqual(exportMidi(plain));
  });

  it('refuses what is no group', () => {
    const inside = (id: string, more: Partial<ProjectTrack> = {}) =>
      track(id, { groupId: 'g', ...more });
    for (const [tracks, groups, message] of [
      [[inside('a')], [], /track group/],
      [[inside('a'), track('b'), inside('c')], [group('g')], /order of the tracks/],
      [[track('g')], [group('g')], /duplicate ID/],
      [[inside('a')], [group('g', { gain: 2 })], /group gain/],
      [[inside('a')], [group('g', { name: ' ' })], /group name/],
      [[inside('a')], [{ ...group('g'), automation: { velocity: [] } }], /group lane/],
      [[inside('a')], [group('g', { automation: { pan: [{ tick: 0, value: 2 }] } })], /value/],
      [[inside('a')], [group('g', { effects: [duck('g')] })], /sidechain track/],
      [[inside('a')], [group('g', { effects: [duck('nobody')] })], /sidechain track/],
      [[inside('a', { effects: [duck('g')] })], [group('g')], /circle/],
    ] as [ProjectTrack[], ProjectGroup[], RegExp][])
      expect(() => validateProject(song(tracks, groups))).toThrow(message);
  });

  it('finds circles through several groups and lets the rest listen', () => {
    const parts = (a?: string, b?: string, c?: string) => [
      track('a', { groupId: 'x', effects: a ? [duck(a, 'one')] : [] }),
      track('b', { groupId: 'y', effects: b ? [duck(b, 'two')] : [] }),
      track('c', { groupId: 'z', effects: c ? [duck(c, 'three')] : [] }),
      track('d'),
    ];
    const groups = [group('x'), group('y'), group('z')];
    expect(() => validateProject(song(parts('y', 'z', 'x'), groups))).toThrow(/circle/);
    const chain = validateProject(song(parts('y', 'z'), groups));
    expect(canListen(chain, 'c', 'x')).toBe(false);
    expect(canListen(chain, 'c', 'z')).toBe(false);
    expect(canListen(chain, 'c', 'a')).toBe(true);
    expect(canListen(chain, 'a', 'z')).toBe(true);
    // The inserts of a group come after the place where others hear it.
    expect(canListen(chain, 'z', 'x')).toBe(true);
    expect(canListen(chain, 'z', 'c')).toBe(true);
    expect(canListen(chain, 'z', 'z')).toBe(false);
    const both = groups.map((item) => ({
      ...item,
      effects: groups.filter(({ id }) => id !== item.id).map(({ id }) => duck(id, item.id + id)),
    }));
    expect(() => validateProject(song(parts(), both))).not.toThrow();
    const listening = song([...parts(), track('e', { effects: [duck('x')] })], groups);
    expect(canJoin(listening, 'e', 'x')).toBe(false);
    expect(canJoin(listening, 'e', 'y')).toBe(true);
  });
});

describe('editing groups', () => {
  const base = song(letters('abcde'));

  it('puts tracks side by side in one undo step and keeps their colors and channels', () => {
    let history = createProjectHistory(base);
    history = commitProjectEdit(history, {
      type: 'add-group',
      expectedRevision: 0,
      group: group('g'),
      trackIds: ['b', 'd'],
    });
    const { current } = history;
    expect(order(current)).toBe('a b@g d@g c e');
    expect(current.tracks.map(({ color }) => color)).toEqual([0, 1, 3, 2, 4]);
    expect({ ...current.tracks[2], color: undefined, groupId: undefined }).toEqual(track('d'));
    expect(undoProjectEdit(history, 1).current).toEqual({ ...base, revisionId: 2 });
  });

  it('lets a track join, leave and change its group', () => {
    let project = change(base, { type: 'add-group', group: group('g'), trackIds: ['b', 'c'] });
    project = change(project, { type: 'set-track-group', trackId: 'e', groupId: 'g' });
    expect(order(project)).toBe('a b@g c@g e@g d');
    // The first track leaves to a place behind the others.
    project = change(project, { type: 'set-track-group', trackId: 'b' });
    expect(order(project)).toBe('a c@g e@g b d');
    project = change(project, { type: 'add-group', group: group('h'), trackIds: ['a', 'c'] });
    expect(order(project)).toBe('a@h c@h e@g b d');
    project = change(project, { type: 'set-track-group', trackId: 'c', groupId: 'g' });
    expect(order(project)).toBe('a@h e@g c@g b d');
    project = change(project, { type: 'set-track-group', trackId: 'a', groupId: 'g' });
    // The group that nobody plays through stays with its settings.
    expect(order(project)).toBe('e@g c@g a@g b d');
    expect(project.groups).toHaveLength(2);
    project = change(project, { type: 'set-track-group', trackId: 'b', groupId: 'h' });
    expect(order(project)).toBe('e@g c@g a@g b@h d');
    // A new group from the middle of another one stands behind that one.
    project = change(project, { type: 'add-group', group: group('i'), trackIds: ['c'] });
    expect(order(project)).toBe('e@g a@g c@i b@h d');
    for (const [trackId, groupId, message] of [
      ['c', 'i', 'already there'],
      ['d', undefined, 'already there'],
      ['d', 'nobody', 'Unknown group'],
      ['nobody', 'g', 'Unknown track'],
    ] as const)
      expect(() => change(project, { type: 'set-track-group', trackId, groupId })).toThrow(message);
  });

  it('adds a new track to a group', () => {
    const project = change(base, { type: 'add-group', group: group('g'), trackIds: ['b'] });
    const next = change(project, { type: 'add-track', track: track('f', { groupId: 'g' }) });
    expect(order(next)).toBe('a b@g f@g c d e');
  });

  it('moves a track in its group, and the whole group beyond it', () => {
    const project = change(base, { type: 'add-group', group: group('g'), trackIds: ['b', 'c'] });
    const moved = (trackId: string, index: number) =>
      order(change(project, { type: 'move-track', trackId, index }));
    expect(order(project)).toBe('a b@g c@g d e');
    expect(moved('c', 1)).toBe('a c@g b@g d e');
    expect(moved('b', 0)).toBe('b@g c@g a d e');
    expect(moved('c', 3)).toBe('a d b@g c@g e');
    expect(moved('b', 4)).toBe('a d e b@g c@g');
    // Others pass the group as a whole.
    expect(moved('a', 1)).toBe('b@g c@g a d e');
    expect(moved('a', 2)).toBe('b@g c@g a d e');
    expect(moved('d', 2)).toBe('a d b@g c@g e');
    expect(moved('e', 0)).toBe('e a b@g c@g d');
    const two = change(project, { type: 'add-group', group: group('h'), trackIds: ['d', 'e'] });
    expect(order(change(two, { type: 'move-track', trackId: 'e', index: 2 }))).toBe(
      'a d@h e@h b@g c@g',
    );
  });

  it('changes the channel of a group and not its ID', () => {
    const project = change(base, { type: 'add-group', group: group('g'), trackIds: ['b'] });
    const effects = [newEffect('reverb', 'hall')];
    const next = change(project, {
      type: 'set-group',
      groupId: 'g',
      changes: { name: 'Bass', gain: 0.5, effects },
    });
    expect(next.groups).toEqual([group('g', { name: 'Bass', gain: 0.5, effects })]);
    expect(next.tracks).toEqual(project.tracks);
    const trim = (trimDb: number) =>
      change(project, { type: 'set-group', groupId: 'g', changes: { trimDb } }).groups;
    expect(trim(12)).toEqual([group('g', { trimDb: 12 })]);
    expect(trim(0)).toEqual([group('g')]);
    expect(() => trim(25)).toThrow(/group trim/);
    expect(() => change(next, { type: 'set-group', groupId: 'h', changes: {} })).toThrow(
      'Unknown group',
    );
    const renamed = { id: 'h' } as object;
    expect(change(next, { type: 'set-group', groupId: 'g', changes: renamed }).groups![0].id).toBe(
      'g',
    );
  });

  it('sends the tracks of a deleted group back and bypasses what listened to it', () => {
    const project = song(
      [
        track('kick', { groupId: 'drums' }),
        track('snare', { groupId: 'drums' }),
        track('bass', { effects: [duck('drums')], groupId: 'low' }),
        track('pad', { effects: [duck('kick')] }),
      ],
      [group('drums', { gain: 0.5 }), group('low', { effects: [duck('drums', 'more')] })],
    );
    const next = change(project, { type: 'delete-group', groupId: 'drums' });
    expect(order(next)).toBe('kick snare bass@low pad');
    expect(next.tracks[2].effects).toEqual([
      { ...newEffect('compressor', 'duck-drums'), bypass: true },
    ]);
    expect(next.groups).toEqual([
      group('low', { effects: [{ ...newEffect('compressor', 'more'), bypass: true }] }),
    ]);
    expect(next.tracks[3].effects).toEqual(project.tracks[3].effects);
    expect(change(next, { type: 'delete-group', groupId: 'low' })).not.toHaveProperty('groups');

    // A track that a group listens to can leave the project too.
    const listening = song([track('a'), track('b')], [group('g', { effects: [duck('a')] })]);
    expect(change(listening, { type: 'delete-track', trackId: 'a' }).groups).toEqual([
      group('g', { effects: [{ ...newEffect('compressor', 'duck-a'), bypass: true }] }),
    ]);
  });

  it('leaves locked tracks where they are', () => {
    const locked = song(
      [track('a', { locked: true, groupId: 'g' }), track('b', { locked: true }), track('c')],
      [group('g'), group('h')],
    );
    for (const edit of [
      { type: 'set-track-group', trackId: 'a' },
      { type: 'set-track-group', trackId: 'b', groupId: 'g' },
      { type: 'delete-group', groupId: 'g' },
      { type: 'add-group', group: group('i'), trackIds: ['c', 'b'] },
    ] as const)
      expect(() => change(locked, edit)).toThrow('locked track');
    const listener = song(
      [track('a', { groupId: 'g' }), track('b', { locked: true, effects: [duck('g')] })],
      [group('g')],
    );
    expect(() => change(listener, { type: 'delete-group', groupId: 'g' })).toThrow(
      'A compressor of a locked track listens to this group',
    );
  });

  it('refuses to join a group that a compressor of the track listens to', () => {
    const project = song(
      [track('a', { groupId: 'g' }), track('b', { effects: [duck('g')] })],
      [group('g')],
    );
    expect(() => change(project, { type: 'set-track-group', trackId: 'b', groupId: 'g' })).toThrow(
      'would listen to its own group',
    );
  });
});

describe('what a group plays', () => {
  const quiet = { muted: false, solo: false };
  const mute = { muted: true, solo: false };
  const solo = { muted: false, solo: true };
  const heard = (
    kick: typeof quiet,
    snare: typeof quiet,
    bass: typeof quiet,
    drums: typeof quiet,
  ) => {
    const { tracks, groups, unheard } = silences(
      [{ ...kick, groupId: 'drums' }, { ...snare, groupId: 'drums' }, bass],
      [{ ...drums, id: 'drums' }],
    );
    return { tracks, group: groups.get('drums'), heard: unheard.map((silent) => !silent) };
  };

  it('silences its tracks by its mute and plays them all by its solo', () => {
    expect(heard(quiet, quiet, quiet, quiet).heard).toEqual([true, true, true]);
    expect(heard(quiet, quiet, quiet, mute).heard).toEqual([false, false, true]);
    expect(heard(quiet, quiet, quiet, solo).heard).toEqual([true, true, false]);
    expect(heard(mute, quiet, quiet, solo).heard).toEqual([false, true, false]);
    // The solo of the group plays all of it, also beside the solo of one of its tracks.
    expect(heard(solo, quiet, quiet, solo).heard).toEqual([true, true, false]);
  });

  it('is heard with a track that plays solo in it', () => {
    expect(heard(solo, quiet, quiet, quiet)).toEqual({
      tracks: [false, true, true],
      group: false,
      heard: [true, false, false],
    });
    expect(heard(solo, quiet, solo, quiet).heard).toEqual([true, false, true]);
    // A mute stands above a solo, as it does on one track.
    expect(heard(solo, quiet, quiet, mute).heard).toEqual([false, false, false]);
  });

  it('keeps its tracks playing into it while something else plays solo', () => {
    expect(heard(quiet, mute, solo, quiet)).toEqual({
      tracks: [false, true, false],
      group: true,
      heard: [false, false, true],
    });
  });

  it('hears a lane of its filter without a filter', () => {
    const cutoff = [{ tick: 0, value: 0.4 }];
    expect(groupFilter(group('g'))).toBeUndefined();
    expect(groupFilter(group('g', { automation: { cutoff } }))).toMatchObject({ enabled: true });
    const filter = { enabled: false, mode: 'lowpass', cutoff: 1, resonance: 0 } as const;
    expect(groupFilter(group('g', { automation: { cutoff }, filter }))).toBe(filter);
  });
});
