import { describe, expect, it } from 'vitest';
import type { ProjectTrack } from '../shared/project.js';
import { engineOf } from './engines/registry.js';
import {
  controlName,
  formatPosition,
  laneAt,
  laneChoices,
  laneControl,
  laneOfControl,
  lanePositions,
  laneSteps,
  laneValues,
  trackLanes,
} from './lane-values.js';

const track = (presetId: string, extra: Partial<ProjectTrack> = {}) =>
  ({ presetId, channel: 0, ...extra }) as ProjectTrack;
const TURSO = ['turso.sub', 'turso.wobble', 'turso.wobbleRate'];

describe('lanes of the controls of an instrument', () => {
  it('follow the sound of the track', () => {
    expect(trackLanes(track('turso')).slice(-3)).toEqual(TURSO);
    expect(trackLanes(track('turso'))).toEqual(
      expect.arrayContaining(['cutoff', 'channel.cutoff', 'channel.resonance']),
    );
    expect(trackLanes(track('otava')).some((lane) => lane.includes('.'))).toBe(false);
    // The drum channel plays a kit, whatever the preset says.
    const drums = trackLanes(track('turso', { channel: 9 }));
    expect(drums.some((lane) => lane.startsWith('turso.'))).toBe(false);
  });

  it('name the control that they turn, and the other way round', () => {
    const rate = laneControl(track('turso'), 'turso.wobbleRate')!;
    expect(rate.id).toBe('wobbleRate');
    expect(controlName(track('turso'), 'turso.wobbleRate')).toBe('Wobble rate');
    // Where the sound has the lanes of its filter, both filters say whose they are.
    expect(controlName(track('turso'), 'cutoff')).toBe('Turso cutoff');
    expect(controlName(track('turso'), 'channel.cutoff')).toBe('Filter cutoff');
    expect(controlName(track('acid'), 'resonance')).toBe('TB-303 resonance');
    expect(controlName(track('acid'), 'channel.resonance')).toBe('Filter resonance');
    expect(controlName(track('acid'), 'envMod')).toBeUndefined();
    expect(controlName(track('otava'), 'cutoff')).toBeUndefined();
    // The channel has a filter of its own, whose lane is called Filter cutoff.
    expect(controlName(track('ukko'), 'ukko.cutoff')).toBe('Ukko cutoff');
    expect(controlName(track('ukko'), 'ukko.subLevel')).toBe('Sub');
    expect(controlName(track('ukko'), 'ukko.l1Cut')).toBe('LFO 1 to cutoff');
    expect(laneControl(track('ilmatar'), 'turso.wobbleRate')).toBeUndefined();
    expect(laneControl(track('turso'), 'cutoff')).toBeUndefined();
    const turso = engineOf('turso')!;
    expect(laneOfControl(turso, 'wobble')).toBe('turso.wobble');
    expect(laneOfControl(turso, 'cutoff')).toBe('cutoff');
    expect(laneOfControl(turso, 'drive')).toBeUndefined();
  });

  it('show the values of a control as positions and take them back', () => {
    const rate = laneControl(track('turso'), 'turso.wobbleRate')!;
    const steps = laneSteps(rate)!;
    expect(steps).toBe(rate.options!.length - 1);
    const points = rate.options!.map((_, value) => ({ tick: value * 10, value }));
    const positions = lanePositions(rate, points);
    expect(positions.map(({ value }) => value)).toEqual(points.map(({ value }) => value / steps));
    expect(lanePositions(rate, points)).toBe(positions);
    expect(laneValues(rate, positions)).toEqual(points);
    expect(formatPosition(rate, 1)).toBe(rate.options!.at(-1));
    for (const [sound, lane] of [
      ['ilmatar', 'ilmatar.size'],
      ['vipunen', 'vipunen.formant'],
    ] as const) {
      const knob = laneControl(track(sound), lane)!;
      expect(laneSteps(knob)).toBeUndefined();
      const ends = [
        { tick: 0, value: knob.min },
        { tick: 1, value: knob.max },
      ];
      expect(lanePositions(knob, ends).map(({ value }) => value)).toEqual([0, 1]);
      expect(laneValues(knob, lanePositions(knob, ends))).toEqual(ends);
    }
    const held = [{ tick: 0, value: 2, hold: true as const }];
    expect(lanePositions(rate, held)[0].hold).toBe(true);
    expect(laneValues(rate, lanePositions(rate, held))).toEqual(held);
    // A lane with positions as its values stays as it is.
    expect(lanePositions(undefined, points)).toBe(points);
    expect(laneValues(undefined, points)).toBe(points);
  });

  it('move a switch in steps and a knob on a line', () => {
    const points = [
      { tick: 0, value: 0 },
      { tick: 100, value: 1 },
    ];
    const lane = (name: 'turso.wobble' | 'turso.wobbleRate') => laneControl(track('turso'), name);
    expect(laneAt(lane('turso.wobbleRate'), points, 50, 5)).toBe(0);
    expect(laneAt(lane('turso.wobble'), points, 50, 5)).toBe(0.5);
    expect(laneAt(lane('turso.wobble'), [], 50, 0.3)).toBe(0.3);
  });

  it('stand under their instrument in the menu, with a mark on those that have points', () => {
    const automation = { 'turso.wobble': [{ tick: 0, value: 1 }], pan: [] };
    const choices = laneChoices(track('turso', { automation }), (lane) => lane);
    const group = (name: string) =>
      choices.filter((choice) => choice.group === name).map(({ value }) => value);
    const channel = ['volume', 'pan', 'lowCut', 'channel.cutoff', 'channel.resonance', 'velocity'];
    expect(group('Channel')).toEqual(channel);
    expect(group('Turso').slice(-3)).toEqual(TURSO);
    expect(group('Turso')).toContain('cutoff');
    expect(choices.filter(({ marked }) => marked).map(({ value }) => value)).toEqual([
      'turso.wobble',
    ]);
    const acid = laneChoices(track('acid'), (lane) => lane);
    expect(acid.filter((choice) => choice.group === 'TB-303')).toHaveLength(5);
    expect(acid.filter((choice) => choice.group === 'Channel')).toHaveLength(6);
    // A short list needs no groups.
    for (const choice of laneChoices(track('otava'), (lane) => lane))
      expect(choice).not.toHaveProperty('group');
  });
});
