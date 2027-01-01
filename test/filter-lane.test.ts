import { describe, expect, it } from 'vitest';
import { TURSO_PARAMS } from '../client/engines/turso/params.js';
import { TURSO_PROGRAMS } from '../client/engines/turso/programs.js';
import { renderOffline } from '../client/engines/turso/offline.js';
import type { TursoValues } from '../client/engines/turso/dsp.js';
import { Hiisi } from '../client/hiisi.js';
import { automationValue } from '../shared/automation.js';
import type { AutomationPoint } from '../shared/project.js';
import {
  fitLane,
  laneSteps,
  laneWith,
  partReport,
  stepRanges,
  stepSounds,
  swingOf,
} from '../tools/filter-lane.js';
import type { StepSound } from '../tools/filter-lane.js';
import { catalogValues } from '../tools/engine-catalog.js';

const RATE = 48_000;
const BPM = 130;
const SECOND = 240 / BPM / 1920;
const BARS = 1;
const DURATION = BARS * 1920;

/** A note on every sixteenth but the silent ones, with a swing */
const PITCHES = [36, 36, 48, 36, 39, 36, 46, 36];
const line = (swing: number, silent: readonly number[] = []) =>
  laneSteps({ from: 1, to: BARS }, { swing }).flatMap(({ tick, ticks }, index) =>
    silent.includes(index)
      ? []
      : [
          {
            start: tick * SECOND,
            end: (tick + ticks * 0.8) * SECOND,
            pitch: PITCHES[index % PITCHES.length],
            velocity: 0.8,
          },
        ],
  );
type Line = ReturnType<typeof line>;

function acid(notes: Line, lane: readonly AutomationPoint[], envMod = 0.2) {
  const synth = new Hiisi(RATE);
  synth.set({ wave: 0, cutoff: 0.5, resonance: 0.3, envMod });
  synth.add(notes.map((note) => ({ accent: false, slide: false, level: 1, ...note })));
  const out = new Float32Array(Math.ceil(DURATION * SECOND * RATE));
  for (let i = 0; i < out.length; i += 128) {
    synth.turn('cutoff', automationValue(lane, i / RATE / SECOND, 0.5));
    const block = out.subarray(i, i + 128);
    synth.render(block, block, i / RATE);
  }
  return out;
}

const program = catalogValues(
  { id: 'turso', params: TURSO_PARAMS, programs: TURSO_PROGRAMS },
  TURSO_PROGRAMS[0].id,
  { envMod: 0.1, resonance: 0.1, wobble: 0 },
) as unknown as TursoValues;
function turso(notes: Line, lane: readonly AutomationPoint[]) {
  const { left } = renderOffline(program, notes, DURATION * SECOND, {
    rate: RATE,
    bpm: BPM,
    before: (synth, seconds) => {
      synth.turn('cutoff', automationValue(lane, seconds / SECOND, 0.5));
    },
  });
  return left;
}

/** A movement from step to step that no two neighbours share */
const MOVES = Array.from({ length: BARS * 16 }, (_, i) => 0.2 + 0.6 * ((i * 7) % 16) * (1 / 15));
const steps = (swing = 0) => laneSteps({ from: 1, to: BARS }, { swing });
const lane = (values: readonly (number | undefined)[], swing = 0, silent: boolean[] = []) =>
  laneWith([], 0.5, steps(swing), values, silent, DURATION);
const measure = (sound: Float32Array, swing = 0) =>
  stepSounds(
    sound,
    RATE,
    steps(swing).map(({ tick, ticks }) => [tick * SECOND, (tick + ticks) * SECOND] as const),
  );
const player =
  (synth: (lane: readonly AutomationPoint[]) => Float32Array, swing = 0) =>
  (lanes: (number | undefined)[][]): Promise<StepSound[][]> =>
    Promise.resolve(lanes.map((values) => measure(synth(lane(values, swing)), swing)));
const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

// The synths are rendered a dozen times for each lane, which takes a slow computer some seconds.
describe('the filter lane of a recording', { timeout: 30_000 }, () => {
  it.each([
    ['Hiisi', acid, 0],
    ['Hiisi with a swing', acid, 24],
    ['Turso', turso, 0],
  ] as const)('finds a known movement of a %s', async (_, synth, swing) => {
    const notes = line(swing);
    // The recording is quieter, because only its spectrum counts.
    const stem = synth(notes, lane(MOVES, swing)).map((value) => value * 0.2);
    const wanted = measure(stem, swing);
    const play = player((points) => synth(notes, points), swing);
    const [before] = await play([MOVES.map(() => undefined)]);
    const fit = await fitLane(wanted, play);
    expect(fit.states.every((state) => state === 'written')).toBe(true);
    const report = partReport(
      { name: 'All', from: 1, to: BARS },
      steps(swing),
      wanted,
      before,
      fit,
    )!;
    expect(report.before.off).toBeGreaterThan(2);
    expect(report.after.off).toBeLessThan(0.3);
    expect(report.after.moves / report.stem.moves).toBeCloseTo(1, 1);
    expect(report.before.together).toBeLessThan(0.5);
    expect(report.after.together).toBeGreaterThan(0.99);
    // Not only as bright, but with the filter where it was.
    const apart = fit.values.map((value, step) => Math.abs(value! - MOVES[step]));
    expect(mean(apart)).toBeLessThan(0.04);
    // The rounds help.
    expect(Math.min(...fit.rounds)).toBeLessThan(fit.rounds[0]);
  });

  it('leaves silent steps and steps out of reach alone, and lists them', async () => {
    const silent = [4, 5, 12];
    const bright = [8, 9];
    const notes = line(0);
    const open = acid(notes, [{ tick: 0, value: 1 }], 1);
    const stem = acid(line(0, silent), lane(MOVES));
    // Two steps of white noise, which is brighter than the filter can make the line
    const noise = (i: number) => (Math.sin(i * 12.9898) * 43758.5453) % 1;
    for (const step of bright)
      for (let i = 0; i < 120 * SECOND * RATE; i++) {
        const at = Math.round(step * 120 * SECOND * RATE) + i;
        stem[at] = 0.3 * noise(i);
      }
    expect(open.length).toBe(stem.length);
    const wanted = measure(stem);
    const play = player((points) => acid(notes, points));
    const fit = await fitLane(wanted, play, { rounds: 1 });
    expect(fit.states.flatMap((state, i) => (state === 'stem silent' ? [i] : []))).toEqual(silent);
    expect(fit.states.flatMap((state, i) => (state === 'too bright' ? [i] : []))).toEqual(bright);
    for (const step of [...silent, ...bright]) expect(fit.values[step]).toBeUndefined();
    expect(stepRanges(bright.map((step) => step * 120))).toBe('1.9-10');
    // Left alone is the value of the knob, which the lane had none for.
    const points = lane(fit.values);
    for (const step of [...silent, ...bright])
      expect(automationValue(points, step * 120 + 60, 0)).toBe(0.5);
    // As far as it goes, when asked to
    const nearest = await fitLane(wanted, play, { rounds: 1, nearest: true });
    expect(nearest.states[8]).toBe('too bright');
    expect(nearest.values[8]).toBeGreaterThan(0.8);
  });

  it('joins equal neighbours, also over a silent step', async () => {
    const values = MOVES.map((_, i) => (i < 8 ? 0.3 : 0.7));
    const notes = line(0, [6]);
    const wanted = measure(acid(notes, lane(values)));
    const fit = await fitLane(
      wanted,
      player((points) => acid(notes, points)),
      { tolerance: 0.03 },
    );
    const silent = fit.states.map((state) => state === 'silent');
    expect(silent.indexOf(true)).toBe(6);
    expect(lane(fit.values, 0, silent).length).toBeLessThan(8);
  });
});

describe('the points of a filter lane', () => {
  const before: AutomationPoint[] = [
    { tick: 0, value: 0 },
    { tick: 7680, value: 1 },
  ];
  const second = laneSteps({ from: 2, to: 2 });

  it('leave the lane as it was outside the bars', () => {
    const points = laneWith(
      before,
      0.5,
      second,
      second.map(() => 0.9),
      [],
      7681,
    );
    for (const tick of [0, 600, 1800, 1919, 3840, 5000, 7680])
      expect(automationValue(points, tick, 0.5)).toBeCloseTo(automationValue(before, tick, 0.5), 9);
    for (const tick of [1920, 3000, 3838]) expect(automationValue(points, tick, 0.5)).toBe(0.9);
    // One for the bar, and two that keep the line around it
    expect(points).toHaveLength(5);
  });

  it('keep the old lane on steps that are left alone', () => {
    const values = second.map((_, step) => (step === 3 ? undefined : 0.9));
    const points = laneWith(before, 0.5, second, values, [], 7681);
    for (const tick of [2280, 2340, 2399])
      expect(automationValue(points, tick, 0.5)).toBeCloseTo(automationValue(before, tick, 0.5), 9);
    expect(automationValue(points, 2400, 0.5)).toBe(0.9);
  });

  it('go back to the knob after the bars of a lane without points', () => {
    const points = laneWith(
      [],
      0.4,
      second,
      second.map(() => 0.9),
      [],
      7680,
    );
    expect(points).toEqual([
      { tick: 1920, value: 0.9, hold: true },
      { tick: 3840, value: 0.4 },
    ]);
  });

  it('follow the swing of the notes', () => {
    expect(swingOf([0, 140, 240, 380, 480, 621, 860])).toBe(20);
    expect(swingOf([0, 240, 480])).toBe(0);
    expect(laneSteps({ from: 1, to: 1 }, { swing: 20 }).slice(0, 3)).toEqual([
      { tick: 0, ticks: 140 },
      { tick: 140, ticks: 100 },
      { tick: 240, ticks: 140 },
    ]);
  });
});
