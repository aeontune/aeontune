import { describe, expect, it } from 'vitest';
import type { ProjectTrack } from '../../shared/project.js';
import type { Channel } from '../preview.js';
import { badgeOf } from './badge.js';
import { moduleKind, moduleModel } from './instrument-rack.js';
import { landing } from './reorder.js';

const track = (channel: number, presetId: string | null) => ({ channel, presetId }) as ProjectTrack;
const channel = (preset: string, engine?: { id: string; label: string }) =>
  ({ preset, engine: engine && { engine, values: {} } }) as unknown as Channel;

describe('model of a rack module', () => {
  it('names a drum module after its drum machine', () => {
    expect(moduleModel(track(9, 'cr-78'), channel('pluck'))).toEqual({
      id: 'cr-78',
      name: 'Mielikki',
    });
    expect(moduleModel(track(9, null), channel('pluck'))).toEqual({ id: 'tr-808', name: 'Tuoni' });
  });

  it('names an engine module after its engine and others after their sound', () => {
    const ukko = moduleModel(track(1, 'ukko'), channel('pluck', { id: 'ukko', label: 'Ukko' }));
    expect(ukko).toEqual({ id: 'ukko', name: 'Ukko' });
    expect(badgeOf(ukko.id)).toBe('bolt');
    expect(moduleModel(track(1, 'acid'), channel('acid'))).toEqual({ id: 'acid', name: 'Hiisi' });
    const pluck = moduleModel(track(2, 'pluck'), channel('pluck'));
    expect(pluck.name).toBe('Glass pluck');
    expect(badgeOf(pluck.id)).toBe('bars');
  });
});

describe('module of an audio track', () => {
  it('is an audio module with a badge of its own, whatever its channel plays', () => {
    const audio = { ...track(3, 'audio'), kind: 'audio' } as ProjectTrack;
    expect(moduleKind(audio, channel('pluck'))).toBe('audio');
    const model = moduleModel(audio, channel('pluck'));
    expect(model).toEqual({ id: 'audio', name: 'Audio' });
    expect(badgeOf(model.id)).toBe(badgeOf('audio'));
    expect(badgeOf('audio')).not.toBe(badgeOf('unknown'));
  });
});

describe('place of a dragged module', () => {
  const tracks = [
    { id: 'kick', groupId: 'drums' },
    { id: 'hats', groupId: 'drums' },
    { id: 'bass' },
    { id: 'lead' },
  ] as ProjectTrack[];
  const lands = (id: string, place: number) => landing(tracks, { id, place });

  it('is before the next module, or after the last one', () => {
    expect(lands('bass', 2)).toEqual({});
    expect(lands('lead', 2)).toEqual({ before: 'bass' });
    expect(lands('bass', 3)).toEqual({ after: 'lead' });
  });

  it('is beside a group and not in it, and a track takes its group along', () => {
    expect(lands('lead', 1)).toEqual({ before: 'kick' });
    expect(lands('hats', 0)).toEqual({ before: 'kick' });
    expect(lands('kick', 2)).toEqual({ before: 'lead' });
    expect(lands('hats', 3)).toEqual({ after: 'lead' });
  });
});
