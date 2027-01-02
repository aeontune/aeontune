import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from '../../shared/music.js';
import type { Channel } from '../preview.js';
import { liveProject } from './live-mix.js';
import { beatsLabel, lengthLabel, placeLabel, slotName } from './labels.js';

describe('the mix of a performance', () => {
  it('shows the changes without lanes and leaves the project alone', () => {
    const made = composeProject(DEFAULT_BRIEF, 'live');
    const lane = { volume: [{ tick: 0, value: 0.2 }] };
    const project = {
      ...made,
      tracks: made.tracks.map((track) => ({ ...track, automation: lane })),
      groups: [{ id: 'bus', name: 'Bus', muted: false, solo: false, gain: 0.5, pan: 0 }],
    };
    const before = structuredClone(project);
    const [first, second] = project.tracks;
    const live = liveProject(
      project,
      new Map<string, Partial<Channel>>([
        [first.id, { muted: true, gain: 0.1, preset: 'acid' as const }],
        ['bus', { pan: 0.5 }],
      ]),
    );
    expect(live.tracks[0]).toEqual({ ...first, muted: true, gain: 0.1, automation: undefined });
    expect(live.tracks[1]).toEqual({ ...second, automation: undefined });
    expect(live.groups![0]).toMatchObject({ gain: 0.5, pan: 0.5 });
    expect(project).toEqual(before);
  });
});

describe('the labels of the launch grid', () => {
  it('names slots, lengths, places and waits', () => {
    expect([slotName(3), slotName(undefined)]).toEqual(['Pattern 3', 'Empty']);
    expect([1920, 7680, 120, 1440].map((ticks) => lengthLabel(ticks, 480))).toEqual([
      '1 bar',
      '4 bars',
      '1 step',
      '12 steps',
    ]);
    expect(placeLabel({ position: 1920 * 2 + 5, length: 7680 }, 480)).toBe('3/4');
    expect(placeLabel({ position: 960, length: 1920 }, 480)).toBe('3/4');
    expect([1, 480, 481].map((ticks) => beatsLabel(ticks, 480))).toEqual([
      '1 beat',
      '1 beat',
      '2 beats',
    ]);
  });
});
