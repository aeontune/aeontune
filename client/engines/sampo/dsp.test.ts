import { afterEach, describe, expect, it, vi } from 'vitest';
import { slicesAt } from '../../../shared/sampler.js';
import type { SamplerSlice } from '../../../shared/sampler.js';
import { engineValues } from '../engine.js';
import { MAX_VOICES, Sampo } from './dsp.js';
import type { SampoNote } from './dsp.js';
import sampo from './engine.js';
import { decodedSlices, loadSampo, SampoVoice } from './node.js';
import { renderOffline } from './offline.js';

const RATE = 48_000;
/** Half a second of 480 Hz and then of 960 Hz */
const tones = Float32Array.from({ length: RATE }, (_, frame) =>
  Math.sin((2 * Math.PI * (frame < RATE / 2 ? 480 : 960) * frame) / RATE),
);
const sound = { channels: [tones], sampleRate: RATE };
const slices = slicesAt([0, RATE / 2], RATE, 2);
const note = (pitch: number, start = 0, end = start + 0.5): SampoNote => ({
  start,
  end,
  pitch,
  velocity: 1,
});
const play = (
  notes: SampoNote[],
  values: Record<string, number> = {},
  seconds = 1,
  cut: readonly SamplerSlice[] = slices,
) => renderOffline(sound, cut, values, notes, seconds);
const peak = (side: Float32Array, from = 0, to = side.length / RATE) =>
  side
    .subarray(Math.round(from * RATE), Math.round(to * RATE))
    .reduce((top, x) => Math.max(top, Math.abs(x)), 0);
/** Frequency from the upward crossings of zero */
function hertz(side: Float32Array, from: number, to: number) {
  let crossings = 0;
  for (let frame = Math.round(from * RATE) + 1; frame < to * RATE; frame++)
    if (side[frame - 1] < 0 && side[frame] >= 0) crossings++;
  return crossings / (to - from);
}

describe('Sampo', () => {
  it('plays the slice of a key at the pitch of the recording', () => {
    expect(hertz(play([note(36)]).left, 0.05, 0.45)).toBeCloseTo(480, -1);
    expect(hertz(play([note(37)]).left, 0.05, 0.45)).toBeCloseTo(960, -1);
    expect(peak(play([note(35), note(38)]).left)).toBe(0);
  });

  it('is the recording sample for sample without changes of pitch and level', () => {
    const { left } = play([note(36)], { velocity: 0 });
    for (let frame = 0; frame < RATE * 0.45; frame += 97)
      expect(left[frame]).toBeCloseTo(tones[frame] * 0.7, 5);
  });

  it('starts notes on their own sample, whatever the block', () => {
    const at = 1000 / RATE;
    const click = { channels: [new Float32Array(4000).fill(1)], sampleRate: RATE };
    const { left } = renderOffline(click, slicesAt([0], 4000, 1), {}, [note(36, at)], 0.05);
    expect(left.findIndex((sample) => sample > 0)).toBe(1000);
  });

  it('transposes the loop and single slices without moving the notes', () => {
    const late = [note(36, 0.25, 0.6)];
    const up = play(late, { transpose: 12, tail: 0.6 }).left;
    expect(hertz(up, 0.3, 0.45)).toBeCloseTo(960, -1);
    expect(up.findIndex((sample) => sample !== 0)).toBeLessThan(0.25 * RATE + 3);
    expect(peak(up, 0, 0.249)).toBe(0);
    const own = slices.map((slice) => ({ ...slice, pitch: -12 }));
    expect(hertz(play(late, {}, 1, own).left, 0.3, 0.55)).toBeCloseTo(240, -1);
    expect(hertz(play(late, { transpose: 12 }, 1, own).left, 0.3, 0.55)).toBeCloseTo(480, -1);
  });

  it('plays a recording of another rate at its own pitch', () => {
    const half = { channels: [tones.filter((_, frame) => frame % 2 === 0)], sampleRate: RATE / 2 };
    const cut = slicesAt([0], RATE / 4, 1);
    const { left } = renderOffline(half, cut, {}, [note(36)], 0.5);
    expect(hertz(left, 0.05, 0.45)).toBeCloseTo(480, -1);
  });

  it('fills a note that is longer than its slice with a tail that fades', () => {
    const long = [note(36, 0, 1.4)];
    const { left } = play(long, { tail: 0.6 }, 1.5);
    expect(peak(left, 0.55, 0.6)).toBeGreaterThan(0.2);
    expect(peak(left, 1.2, 1.3)).toBeLessThan(peak(left, 0.55, 0.6));
    // The turns are at peaks, so the wave has no steps.
    let step = 0;
    for (let frame = 1; frame < 1.3 * RATE; frame++)
      step = Math.max(step, Math.abs(left[frame] - left[frame - 1]));
    expect(step).toBeLessThan(0.7 * 2 * Math.PI * (480 / RATE) * 1.3);
    expect(peak(play(long, { tail: 0 }, 1.5).left, 0.501)).toBe(0);
  });

  it('cuts a slice with its note, or plays it whole', () => {
    const short = [note(36, 0, 0.1)];
    expect(peak(play(short).left, 0.15)).toBe(0);
    expect(peak(play(short, { mode: 1 }).left, 0.3, 0.45)).toBeGreaterThan(0.5);
  });

  it('plays backwards', () => {
    const ramp = {
      channels: [Float32Array.from({ length: 4800 }, (_, i) => i / 4800)],
      sampleRate: RATE,
    };
    const { left } = renderOffline(
      ramp,
      slicesAt([0], 4800, 1),
      { direction: 1, tail: 0 },
      [note(36)],
      0.1,
    );
    expect(left[100]).toBeGreaterThan(left[2400]);
    expect(left[2400]).toBeGreaterThan(left[4000]);
  });

  it('places slices to the side and changes their level', () => {
    const set = slices.map((slice) => ({ ...slice, pan: -1, level: 0.5 }));
    const { left, right } = play([note(36)], {}, 0.5, set);
    expect(peak(left)).toBeCloseTo(0.35, 2);
    expect(peak(right)).toBe(0);
  });

  it('filters, and stays bounded at full resonance', () => {
    const low = play([note(37)], { filterType: 1, cutoff: 0.4 }).left;
    expect(peak(low, 0.1, 0.4)).toBeLessThan(0.1);
    for (const filterType of [1, 2, 3])
      expect(
        peak(play([note(36)], { filterType, resonance: 1, cutoff: 0.46, envDepth: 1 }).left),
      ).toBeLessThan(20);
  });

  it('ends after its notes, forgets notes and cuts them', () => {
    const { sampler } = play([note(36), note(37, 0.2)], {}, 1.2);
    expect(sampler.finished).toBe(true);
    const cut = new Sampo(RATE);
    cut.load(sound, slices);
    cut.add([note(36), note(37, 5)]);
    const block = [new Float32Array(128), new Float32Array(128)] as const;
    cut.render(...block, 0);
    cut.clear();
    expect(cut.finished).toBe(false);
    cut.silence();
    cut.render(...block, 128 / RATE);
    cut.render(...block, 256 / RATE);
    expect(cut.finished).toBe(true);
  });

  it('gives the oldest slice up when too many sound', () => {
    const crowd = Array.from({ length: MAX_VOICES * 3 }, (_, index) => note(36, index * 0.001));
    const { left } = play(crowd, {}, 0.3);
    expect(left.every(Number.isFinite)).toBe(true);
  });

  it('every program is audible and within the range of its controls', () => {
    const known = new Map(sampo.params.map((param) => [param.id, param]));
    for (const program of sampo.programs) {
      for (const [id, value] of Object.entries(program.values)) {
        expect(value, `${program.id} ${id}`).toBeGreaterThanOrEqual(known.get(id)!.min);
        expect(value, `${program.id} ${id}`).toBeLessThanOrEqual(known.get(id)!.max);
      }
      const values = engineValues(sampo, { program: program.id, values: {} });
      const level = peak(play([note(36), note(37, 0.5)], { ...values }).left);
      expect(level, program.id).toBeGreaterThan(0.02);
      expect(level, program.id).toBeLessThan(1.5);
    }
  });
});

describe('several loops', () => {
  /** Drums by a seeded generator: a decaying tone with noise on every hit */
  function drums(seed: number, hits: readonly number[]) {
    let state = seed;
    const noise = () => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return state / 2 ** 31 - 1;
    };
    const channels = [0, 1].map(() => {
      const out = new Float32Array(RATE);
      for (const [index, at] of hits.entries())
        for (let frame = Math.round(at * RATE); frame < RATE; frame++) {
          const time = frame / RATE - at;
          const tone = Math.sin(2 * Math.PI * (60 + 90 * index) * time);
          out[frame] += 0.3 * (tone + 0.5 * noise()) * Math.exp(-time * 14);
        }
      return out;
    });
    return {
      sound: { channels, sampleRate: RATE },
      slices: slicesAt(
        hits.map((at) => at * RATE),
        RATE,
        2,
      ),
    };
  }
  const groove = drums(1, [0, 0.25, 0.5, 0.75]);
  const fill = drums(2, [0, 0.125, 0.25, 0.375, 0.5]);
  const ending = drums(3, [0, 0.4]);
  const parts = [
    { ...groove, loop: undefined },
    { ...fill, loop: 'fill' },
    { ...ending, loop: 'ending' },
  ];
  const values = { filterType: 1, cutoff: 0.8, resonance: 0.4, tail: 0.5, transpose: 1 };
  /** Every slice of each part, one part after another at a distance in seconds */
  const notes = (distance: number) =>
    parts.map(({ slices, loop }, part) =>
      slices.map(({ start }, index): SampoNote => {
        const at = part * distance + start / RATE;
        return { ...note(36 + index, at, at + 0.15), ...(loop && { loop }) };
      }),
    );
  const together = (distance: number) =>
    renderOffline(groove.sound, groove.slices, values, notes(distance).flat(), 5, {
      more: { fill, ending },
    });
  const apart = (distance: number) =>
    notes(distance).map((own, part) =>
      renderOffline(
        parts[part].sound,
        parts[part].slices,
        values,
        own.map((note) => ({ ...note, loop: undefined })),
        5,
      ),
    );

  it('sound on one track as they do on three, sample for sample', () => {
    const one = together(1.5);
    const three = apart(1.5);
    for (const side of ['left', 'right'] as const) {
      expect(peak(one[side])).toBeGreaterThan(0.1);
      expect(one[side]).toEqual(
        three[0][side].map(
          (sample, frame) => sample + three[1][side][frame] + three[2][side][frame],
        ),
      );
    }
  });

  it('sound at once as they do on three tracks', () => {
    const one = together(0.05);
    const three = apart(0.05);
    let error = 0;
    one.left.forEach((sample, frame) => {
      const sum = three.reduce((sum, { left }) => sum + left[frame], 0);
      error = Math.max(error, Math.abs(sample - sum));
    });
    // The sums are rounded in another order.
    expect(error).toBeLessThan(1e-6);
  });

  it('are loaded, cut and taken away without a change to the others', () => {
    const block = () => [new Float32Array(128), new Float32Array(128)] as const;
    const sampler = new Sampo(RATE);
    sampler.load(groove.sound, groove.slices);
    sampler.load(fill.sound, fill.slices, 'fill');
    sampler.add([note(36), { ...note(36), loop: 'fill' }]);
    sampler.render(...block(), 0);
    const alone = new Sampo(RATE);
    alone.load(groove.sound, groove.slices);
    alone.add([note(36)]);
    alone.render(...block(), 0);
    sampler.load(undefined, [], 'fill');
    const [heard, expected] = [block(), block()];
    sampler.render(...heard, 128 / RATE);
    alone.render(...expected, 128 / RATE);
    expect(heard).toEqual(expected);
    // A note of a loop that is not there is silent.
    const silent = new Sampo(RATE);
    silent.load(groove.sound, groove.slices);
    silent.add([{ ...note(36), loop: 'fill' }]);
    const quiet = block();
    silent.render(...quiet, 0);
    expect(peak(quiet[0])).toBe(0);
    expect(silent.finished).toBe(true);
  });
});

describe('the voice of a track', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a recording once for all of its loops, and then only what changes', async () => {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'AudioWorkletNode',
      class {
        port = { postMessage: (message: Record<string, unknown>) => sent.push(message) };
      },
    );
    const context = {
      audioWorklet: { addModule: () => Promise.resolve() },
    } as unknown as BaseAudioContext;
    await loadSampo(context);
    const voice = SampoVoice.create(context, {})!;
    const buffer = (length: number) =>
      ({
        length,
        sampleRate: RATE,
        numberOfChannels: 1,
        getChannelData: () => new Float32Array(length),
      }) as unknown as AudioBuffer;
    const [first, second] = [buffer(RATE), buffer(RATE)];
    const loop = (buffer: AudioBuffer) => ({
      buffer,
      sampleRate: RATE,
      slices: slicesAt([0], RATE, 2),
    });
    const types = () =>
      sent.splice(0).map(({ type, loop, id }) => [type, loop ?? id].join(' ').trim());
    const loops = new Map([
      ['', loop(first)],
      ['a', loop(first)],
      ['b', loop(second)],
    ]);
    voice.sample(loops);
    expect(types()).toEqual(['sound 0', 'load', 'load a', 'sound 1', 'load b']);
    voice.sample(new Map(loops));
    expect(types()).toEqual([]);
    voice.sample(new Map(loops).set('a', loop(first)));
    expect(types()).toEqual(['cut a']);
    voice.sample(new Map([['', loops.get('')!]]));
    expect(types()).toEqual(['load a', 'load b', 'forget 1']);
    voice.sample(undefined);
    expect(types()).toEqual(['load', 'forget 0']);
    voice.add({ start: 0, end: 1, pitch: 36, velocity: 1, loop: 'a' });
    expect(sent).toEqual([
      { type: 'notes', notes: [{ start: 0, end: 1, pitch: 36, velocity: 1, loop: 'a' }] },
    ]);
  });
});

describe('slices of a decoded recording', () => {
  it('follow the rate that the browser decoded it at', () => {
    const cut = decodedSlices(slicesAt([0, 22_050], 44_100, 2), 44_100, {
      sampleRate: 48_000,
      length: 48_000,
    });
    expect(cut.map(({ start, frames }) => [start, frames])).toEqual([
      [0, 24_000],
      [24_000, 24_000],
    ]);
  });
});
