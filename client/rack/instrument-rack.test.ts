import { describe, expect, it } from 'vitest';
import type { ProjectTrack } from '../../shared/project.js';
import type { Channel } from '../preview.js';
import { badgeOf } from './badge.js';
import { audible, moduleKind, moduleModel } from './instrument-rack.js';

const track = (channel: number, presetId: string | null) => ({ channel, presetId }) as ProjectTrack;
const channel = (preset: string, engine?: { id: string; label: string }) =>
  ({ preset, engine: engine && { engine, values: {} } }) as unknown as Channel;

describe('model of a rack module', () => {
  it('names a drum module after its drum machine', () => {
    expect(moduleModel(track(9, 'cr-78'), channel('pluck'))).toEqual({
      id: 'cr-78',
      name: 'CR-78',
    });
    expect(moduleModel(track(9, null), channel('pluck'))).toEqual({ id: 'tr-808', name: 'TR-808' });
  });

  it('names an engine module after its engine and others after their sound', () => {
    const ukko = moduleModel(track(1, 'ukko'), channel('pluck', { id: 'ukko', label: 'Ukko' }));
    expect(ukko).toEqual({ id: 'ukko', name: 'Ukko' });
    expect(badgeOf(ukko.id)).toBe('bolt');
    expect(moduleModel(track(1, 'acid'), channel('acid'))).toEqual({ id: 'acid', name: 'TB-303' });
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

describe('lamp of a rack module', () => {
  const plain = { muted: false, solo: false };
  const muted = { muted: true, solo: false };
  const solo = { muted: false, solo: true };

  it('is lit for a track that sounds', () => {
    expect(audible(plain, [plain, muted])).toBe(true);
    expect(audible(muted, [plain, muted])).toBe(false);
  });

  it('is lit for the solo tracks alone while a track plays solo', () => {
    expect(audible(plain, [plain, solo])).toBe(false);
    expect(audible(solo, [plain, solo])).toBe(true);
    expect(audible({ muted: true, solo: true }, [plain, solo])).toBe(false);
  });
});
