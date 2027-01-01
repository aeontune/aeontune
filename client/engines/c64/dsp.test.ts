import { describe, expect, it } from 'vitest';
import { PAL_CLOCK, PAL_FRAME, SidChip } from './chip.js';
import { HARD_RESTART_SECONDS, MAX_VOICES } from './dsp.js';
import type { CountedSynth } from '../wasm-synth.js';
import type { C64Note, C64Values } from './dsp.js';
import { renderOffline } from './offline.js';
import type { OfflineOptions } from './offline.js';
import {
  filterDecayPosition,
  glidePosition,
  lfoPosition,
  MODES,
  pitchPosition,
  vibratoDelayPosition,
  vibratoDepth,
  vibratoPosition,
} from './params.js';
import { tableStep, WAVE_TABLES } from './tables.js';

const RATE = 48_000;
/** Seconds of one frame of the player at its lowest speed */
const FRAME = PAL_FRAME / PAL_CLOCK;
const note = (start: number, end: number, pitch = 69, extra: Partial<C64Note> = {}) => ({
  start,
  end,
  pitch,
  velocity: 1,
  ...extra,
});
const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const decibels = (ratio: number) => 20 * Math.log10(ratio);
const tableOf = (name: string) => WAVE_TABLES.findIndex((table) => table.name === name);
const modeOf = (name: (typeof MODES)[number]) => MODES.indexOf(name);

/**
 * One saw of the new chip at a steady level, which has neither the offset nor the uneven steps
 * of the old one, so that a measurement is of the player and not of the chip
 */
const PLAIN: C64Values = {
  model: 1,
  o1Wave: 2,
  o1Attack: 0,
  o1Decay: 0,
  o1Sustain: 15,
  o1Release: 0,
  velocity: 0,
};

const render = (
  values: C64Values,
  notes: readonly C64Note[],
  seconds: number,
  options?: OfflineOptions,
) => renderOffline(values, notes, seconds, options);

/** Calls back once, before the first block that starts at or after a time */
const once = (time: number, action: (synth: CountedSynth) => void) => {
  let done = false;
  return (synth: CountedSynth, seconds: number) => {
    if (done || seconds < time) return;
    done = true;
    action(synth);
  };
};
const both =
  (...calls: ((synth: CountedSynth, seconds: number) => void)[]) =>
  (synth: CountedSynth, seconds: number) =>
    calls.forEach((call) => call(synth, seconds));

const slice = (samples: Float32Array, from: number, to: number) =>
  samples.subarray(Math.round(from * RATE), Math.round(to * RATE));
const peak = (samples: Float32Array) =>
  samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
const rms = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / (samples.length || 1));
const finite = (samples: Float32Array) => samples.every(Number.isFinite);

/** Hertz of a tone between two times, from its rising zero crossings */
function pitchOf(samples: Float32Array, from: number, to: number) {
  const part = slice(samples, from, to);
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = 1; i < part.length; i++) {
    if (part[i - 1] < 0 && part[i] >= 0) {
      const at = i - 1 - part[i - 1] / (part[i] - part[i - 1]);
      if (first < 0) first = at;
      last = at;
      count++;
    }
  }
  return ((count - 1) * RATE) / (last - first);
}

/** The level of one frequency between two times */
function levelAt(samples: Float32Array, hertz: number, from: number, to: number) {
  const part = slice(samples, from, to);
  let re = 0;
  let im = 0;
  for (let i = 0; i < part.length; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / part.length);
    const angle = (2 * Math.PI * hertz * i) / RATE;
    re += part[i] * window * Math.cos(angle);
    im += part[i] * window * Math.sin(angle);
  }
  return (4 * Math.hypot(re, im)) / part.length;
}

/** Seconds from a time to the first sample above a level */
function onset(samples: Float32Array, from: number, level = 0.01) {
  for (let i = Math.round(from * RATE); i < samples.length; i++) {
    if (Math.abs(samples[i]) > level) return i / RATE - from;
  }
  return Infinity;
}

describe('Ahjo Kantele notes', () => {
  it('plays a note at its pitch, from its start to its end', () => {
    const { left, right, synth } = render(PLAIN, [note(0.1, 0.6)], 1.2);
    expect(finite(left)).toBe(true);
    expect(right).toEqual(left);
    expect(peak(slice(left, 0, 0.1))).toBe(0);
    // The chip answers a third of a millisecond after its registers are written.
    expect(onset(left, 0.1)).toBeLessThan(0.001);
    expect(new SidChip(RATE).latency).toBeLessThan(0.00035);
    expect(Math.abs(cents(pitchOf(left, 0.2, 0.55), 440))).toBeLessThan(0.3);
    expect(rms(slice(left, 0.62, 0.7))).toBeLessThan(rms(slice(left, 0.3, 0.5)) / 50);
    expect(synth.finished).toBe(true);
    expect(peak(slice(left, 1, 1.2))).toBe(0);
  });

  it('tunes each oscillator in semitones and cents, and the instrument in octaves', () => {
    const heard = (values: C64Values) =>
      pitchOf(render({ ...PLAIN, ...values }, [note(0.05, 1)], 1).left, 0.2, 0.9);
    expect(Math.abs(cents(heard({ o1Tune: 7 }), hz(76)))).toBeLessThan(0.5);
    expect(Math.abs(cents(heard({ o1Tune: -12, o1Fine: 25 }), hz(57)) - 25)).toBeLessThan(0.8);
    expect(Math.abs(cents(heard({ octave: -2 }), 110))).toBeLessThan(1);
    expect(Math.abs(cents(heard({ octave: 2 }), 1760))).toBeLessThan(0.5);
  });

  it('stacks the three oscillators on one note', () => {
    const { left } = render(
      { ...PLAIN, o2Wave: 1, o2Tune: 12, o3Wave: 3, o3Tune: -12, o2Sustain: 15, o3Sustain: 15 },
      [note(0.05, 1)],
      1,
    );
    for (const hertz of [220, 440, 880]) {
      expect(levelAt(left, hertz, 0.3, 0.9)).toBeGreaterThan(0.03);
    }
    // A triangle an octave up has no partial where the saw has its third.
    expect(levelAt(left, 1320, 0.3, 0.9)).toBeGreaterThan(0.01);
  });

  it('brings in an oscillator late by its Delay, counted in frames', () => {
    const { left } = render(
      { ...PLAIN, o1Wave: 1, o2Wave: 2, o2Tune: 12, o2Sustain: 15, o2Delay: 10 },
      [note(0.05, 1)],
      1,
    );
    const octave = (from: number) => levelAt(left, 1760, from, from + 0.1);
    expect(octave(0.06)).toBeLessThan(octave(0.4) / 20);
    expect(octave(0.05 + 11 * FRAME)).toBeGreaterThan(octave(0.4) / 2);
  });

  it('keeps an oscillator that is off silent but running, as a modulator', () => {
    const silent = render({ ...PLAIN, o1Wave: 0 }, [note(0.05, 0.5)], 0.6);
    expect(peak(silent.left)).toBe(0);
    // Oscillator 1 restarts with oscillator 3, which is off and an octave down.
    const { left } = render(
      { ...PLAIN, o1Sync: 1, o1Tune: 5, o3Wave: 0, o3Tune: -12 },
      [note(0.05, 1)],
      1,
    );
    expect(levelAt(left, 220, 0.3, 0.9)).toBeGreaterThan(5 * levelAt(left, hz(74), 0.3, 0.9));
  });

  it('scales the level with velocity by the Velocity amount', () => {
    const level = (velocity: number, amount: number) =>
      rms(
        slice(
          render({ ...PLAIN, velocity: amount }, [note(0.05, 0.6, 69, { velocity })], 0.6).left,
          0.2,
          0.5,
        ),
      );
    expect(level(0.5, 0) / level(1, 0)).toBeCloseTo(1, 3);
    // Half the velocity is a quarter of the level at full amount.
    expect(level(0.5, 1) / level(1, 1)).toBeCloseTo(0.25, 2);
    expect(level(0.5, 0.5) / level(1, 0.5)).toBeCloseTo(0.625, 2);
    expect(decibels(level(1, 0.5) / level(1, 0))).toBeCloseTo(0, 1);
  });

  it('follows the Level control in decibels', () => {
    const level = (decibel: number) =>
      rms(slice(render({ ...PLAIN, level: decibel }, [note(0.05, 0.6)], 0.6).left, 0.2, 0.5));
    expect(decibels(level(-6) / level(0))).toBeCloseTo(-6, 1);
    expect(decibels(level(-12) / level(0))).toBeCloseTo(-12, 1);
  });
});

describe('Ahjo Kantele hard restart', () => {
  // The envelope runs out during the first note. Its slow release then leaves the rate counter
  // of the chip anywhere, and the fast attack of the next note has to wait for it.
  const values: C64Values = { ...PLAIN, o1Decay: 0, o1Sustain: 0, o1Release: 14 };
  const notes = [note(0.1, 0.3), note(0.5, 0.7)];

  it('starts every note on time when the voice is cut two frames ahead', () => {
    const { left } = render({ ...values, hardRestart: 1 }, notes, 1);
    expect(onset(left, 0.1)).toBeLessThan(0.001);
    expect(onset(left, 0.5)).toBeLessThan(0.001);
    expect(HARD_RESTART_SECONDS).toBeCloseTo(2 * FRAME, 9);
  });

  it('starts a note late without it, as the chip does', () => {
    const { left } = render({ ...values, hardRestart: 0 }, notes, 1);
    expect(onset(left, 0.1)).toBeLessThan(0.001);
    const late = onset(left, 0.5);
    expect(late).toBeGreaterThan(0.004);
    expect(late).toBeLessThan(0.034);
  });

  it('cuts a held note two frames before the next one', () => {
    const held = [note(0.1, 0.5), note(0.5, 0.9, 72)];
    const on = render({ ...PLAIN, hardRestart: 1 }, held, 1).left;
    const off = render({ ...PLAIN, hardRestart: 0 }, held, 1).left;
    const gap = slice(on, 0.5 - HARD_RESTART_SECONDS + 0.01, 0.499);
    expect(rms(gap)).toBeLessThan(rms(slice(off, 0.47, 0.499)) / 30);
    expect(Math.abs(cents(pitchOf(on, 0.6, 0.85), hz(72)))).toBeLessThan(0.5);
  });
});

describe('Ahjo Kantele wave tables', () => {
  it('steps through a table once a frame and stays on its last step', () => {
    const blip = WAVE_TABLES[tableOf('Octave blip')];
    expect(tableStep(blip, 0)).toEqual({ semi: 12 });
    expect(tableStep(blip, 1)).toEqual({});
    expect(tableStep(blip, 50)).toEqual({});
    const { left } = render({ ...PLAIN, table: tableOf('Octave blip') }, [note(0.1, 0.6)], 0.7);
    expect(Math.abs(cents(pitchOf(left, 0.102, 0.1 + FRAME - 0.001), 880))).toBeLessThan(15);
    expect(Math.abs(cents(pitchOf(left, 0.1 + FRAME + 0.002, 0.5), 440))).toBeLessThan(1);
  });

  it('loops the notes of a chord, slower with Speed', () => {
    const major = WAVE_TABLES[tableOf('Major')];
    expect([0, 1, 2, 3, 4, 5, 6].map((frame) => tableStep(major, frame).semi)).toEqual([
      0, 4, 7, 0, 4, 7, 0,
    ]);
    const pitches = (speed: number) => {
      const { left } = render(
        { ...PLAIN, table: tableOf('Major'), tableSpeed: speed },
        [note(0.1, 1)],
        1,
      );
      const step = speed * FRAME;
      return [0, 1, 2, 3].map((index) =>
        Math.round(
          69 +
            cents(
              pitchOf(left, 0.1 + index * step + 0.003, 0.1 + (index + 1) * step - 0.002),
              440,
            ) /
              100,
        ),
      );
    };
    expect(pitches(1)).toEqual([69, 73, 76, 69]);
    expect(pitches(3)).toEqual([69, 73, 76, 69]);
  });

  it('plays a drum from noise and a falling tone, whatever waveform the oscillator has', () => {
    const { left, synth } = render(
      { ...PLAIN, table: tableOf('Kick'), o1Decay: 6, o1Sustain: 0, o1Release: 6, octave: -2 },
      [note(0.1, 0.4, 60)],
      1.5,
    );
    // The first frame is noise, with much more treble than the tone that follows it.
    const treble = (from: number, to: number) => {
      const part = slice(left, from, to);
      let sum = 0;
      for (let i = 1; i < part.length; i++) sum += (part[i] - part[i - 1]) ** 2;
      return Math.sqrt(sum / part.length) / rms(part);
    };
    expect(treble(0.101, 0.1 + FRAME)).toBeGreaterThan(
      3 * treble(0.1 + 4 * FRAME, 0.1 + 8 * FRAME),
    );
    expect(peak(slice(left, 0.1, 0.2))).toBeGreaterThan(0.1);
    expect(synth.finished).toBe(true);
  });

  it('names every table once and keeps the first one empty', () => {
    expect(WAVE_TABLES[0]).toEqual({ name: 'Off', steps: [{}] });
    expect(new Set(WAVE_TABLES.map(({ name }) => name)).size).toBe(WAVE_TABLES.length);
    for (const { steps, loop } of WAVE_TABLES) {
      expect(steps.length).toBeGreaterThan(0);
      if (loop !== undefined) expect(loop).toBeLessThan(steps.length);
    }
  });
});

describe('Ahjo Kantele voices', () => {
  const chord = [note(0.1, 0.9, 60), note(0.1, 0.9, 64), note(0.1, 0.9, 67)];
  /** The note that sounds in each of the first frames after the chord starts */
  const frames = (values: C64Values, count: number, frame = FRAME) => {
    const { left } = render({ ...PLAIN, ...values }, chord, 1);
    return Array.from({ length: count }, (_, index) =>
      Math.round(
        69 +
          cents(
            pitchOf(left, 0.1 + index * frame + 0.003, 0.1 + (index + 1) * frame - 0.002),
            440,
          ) /
            100,
      ),
    );
  };

  it('plays a chord as an arpeggio of one note a frame', () => {
    expect(frames({ mode: modeOf('Arp up') }, 7)).toEqual([60, 64, 67, 60, 64, 67, 60]);
    expect(frames({ mode: modeOf('Arp down') }, 4)).toEqual([67, 64, 60, 67]);
    expect(frames({ mode: modeOf('Arp up-down') }, 6)).toEqual([60, 64, 67, 64, 60, 64]);
    expect(frames({ mode: modeOf('Arp up'), arpOctaves: 2 }, 7)).toEqual([
      60, 64, 67, 72, 76, 79, 60,
    ]);
    expect(frames({ mode: modeOf('Arp up'), arpSpeed: 2 }, 3, 2 * FRAME)).toEqual([60, 64, 67]);
  });

  it('runs its frames faster with Speed', () => {
    // Frames of 10 ms hold only a few cycles of these notes, so the chord is an octave up.
    expect(frames({ mode: modeOf('Arp up'), speed: 1, octave: 1 }, 5, FRAME / 2)).toEqual([
      72, 76, 79, 72, 76,
    ]);
  });

  it('holds an arpeggio while a note of its chord is held, and follows a new chord', () => {
    const notes = [note(0.1, 0.5, 60), note(0.1, 0.3, 64), note(0.6, 0.9, 62), note(0.6, 0.9, 65)];
    const { left, synth } = render(
      { ...PLAIN, mode: modeOf('Arp up'), hardRestart: 0 },
      notes,
      1.2,
    );
    // After the upper note ends, only the lower one is left.
    expect(Math.abs(cents(pitchOf(left, 0.35, 0.48), hz(60)))).toBeLessThan(1);
    expect(rms(slice(left, 0.53, 0.59))).toBeLessThan(rms(slice(left, 0.35, 0.48)) / 50);
    const first = pitchOf(left, 0.603, 0.6 + FRAME - 0.002);
    const second = pitchOf(left, 0.6 + FRAME + 0.003, 0.6 + 2 * FRAME - 0.002);
    expect(Math.abs(cents(first, hz(62)))).toBeLessThan(20);
    expect(Math.abs(cents(second, hz(65)))).toBeLessThan(20);
    expect(synth.finished).toBe(true);
  });

  it('plays three notes at once in Poly, with the sound of oscillator 1', () => {
    expect(MAX_VOICES).toBe(3);
    const { left, synth } = render(
      { ...PLAIN, mode: modeOf('Poly'), o1Wave: 1, o2Wave: 2, o3Wave: 4 },
      chord,
      0.8,
    );
    expect(synth.sounding).toBe(3);
    for (const pitch of [60, 64, 67]) {
      expect(levelAt(left, hz(pitch), 0.3, 0.8)).toBeGreaterThan(0.05);
    }
    // Three triangles: none of the saw or the noise of the other oscillators is heard.
    expect(levelAt(left, 2 * hz(60), 0.3, 0.8)).toBeLessThan(levelAt(left, hz(60), 0.3, 0.8) / 30);
  });

  it('gives a fourth note the voice of the oldest', () => {
    const notes = [note(0.1, 2, 60), note(0.2, 2, 64), note(0.3, 2, 67), note(0.5, 2, 72)];
    const { left, synth } = render(
      { ...PLAIN, mode: modeOf('Poly'), o1Wave: 1, hardRestart: 0 },
      notes,
      1,
    );
    expect(synth.sounding).toBe(3);
    const level = (pitch: number, from: number) => levelAt(left, hz(pitch), from, from + 0.15);
    expect(level(60, 0.32)).toBeGreaterThan(0.05);
    expect(level(60, 0.7)).toBeLessThan(level(60, 0.32) / 20);
    for (const pitch of [64, 67, 72]) expect(level(pitch, 0.7)).toBeGreaterThan(0.05);
  });

  it('glides to a legato note without starting the envelope again', () => {
    const values: C64Values = {
      ...PLAIN,
      o1Wave: 1,
      o1Decay: 9,
      o1Sustain: 4,
      mode: modeOf('Legato'),
      glide: glidePosition(0.2),
      hardRestart: 0,
    };
    const notes = [note(0.1, 0.6, 57), note(0.6, 1.2, 69, { slideFrom: 57 })];
    const { left } = render(values, notes, 1.3);
    // Halfway through the glide the pitch is halfway up the octave, in semitones.
    const middle = pitchOf(left, 0.68, 0.72);
    expect(Math.abs(cents(middle, hz(63)))).toBeLessThan(120);
    expect(Math.abs(cents(pitchOf(left, 0.9, 1.15), 440))).toBeLessThan(1);
    // The level stays at the sustain: no new attack at the second note.
    expect(peak(slice(left, 0.6, 1.1))).toBeLessThan(0.6 * peak(slice(left, 0.1, 0.2)));

    // Mono starts the envelope again and glides all the same.
    const mono = render({ ...values, mode: modeOf('Mono') }, notes, 1.3).left;
    expect(peak(slice(mono, 0.6, 0.7))).toBeGreaterThan(0.9 * peak(slice(mono, 0.1, 0.2)));
    expect(Math.abs(cents(pitchOf(mono, 0.68, 0.72), hz(63)))).toBeLessThan(120);
    // Without a glide time the note is there at once.
    const direct = render({ ...values, glide: 0 }, notes, 1.3).left;
    expect(Math.abs(cents(pitchOf(direct, 0.63, 0.75), 440))).toBeLessThan(1);
  });

  it('lets what sounds fade when the way of sharing the voices changes', () => {
    const { left, synth } = render(PLAIN, [note(0.05, 2)], 1, {
      before: once(0.5, (voice) => voice.set({ mode: modeOf('Poly') })),
    });
    expect(peak(slice(left, 0.2, 0.45))).toBeGreaterThan(0.1);
    expect(peak(slice(left, 0.8, 1))).toBe(0);
    expect(synth.sounding).toBe(0);
  });
});

describe('Ahjo Kantele modulation', () => {
  it('sweeps the pulse width', () => {
    const second = (depth: number) => {
      const { left } = render(
        { ...PLAIN, o1Wave: 3, o1Pw: 0.5, pwmRate: lfoPosition(1), pwmDepth: depth },
        [note(0.05, 2.2)],
        2.2,
      );
      // The second harmonic is absent from a square and present in every other width.
      return [0.2, 0.45, 0.7, 0.95].map((from) => levelAt(left, 880.06, from, from + 0.1));
    };
    const still = second(0);
    const swept = second(0.8);
    expect(Math.max(...still)).toBeLessThan(0.004);
    expect(Math.max(...swept)).toBeGreaterThan(0.05);
    expect(Math.max(...swept) / Math.min(...swept)).toBeGreaterThan(1.5);
  });

  it('adds a vibrato after its delay', () => {
    const { left } = render(
      {
        ...PLAIN,
        o1Wave: 1,
        vibRate: vibratoPosition(6),
        vibDepth: vibratoDepth(50),
        vibDelay: vibratoDelayPosition(0.5),
      },
      [note(0.1, 1.6)],
      1.6,
    );
    const spread = (from: number, to: number) => {
      const heard = [];
      for (let at = from; at + 0.02 <= to; at += 0.02) heard.push(pitchOf(left, at, at + 0.02));
      return cents(Math.max(...heard), Math.min(...heard));
    };
    expect(spread(0.2, 0.55)).toBeLessThan(4);
    expect(spread(0.7, 1.5)).toBeGreaterThan(60);
    expect(spread(0.7, 1.5)).toBeLessThan(110);
  });

  it('bends the pitch into a note with the pitch envelope, on one oscillator if asked', () => {
    const values: C64Values = { ...PLAIN, pitchEnv: 24, pitchTime: pitchPosition(0.3) };
    const { left } = render(values, [note(0.1, 1)], 1);
    expect(pitchOf(left, 0.105, 0.125)).toBeGreaterThan(2.5 * 440);
    expect(Math.abs(cents(pitchOf(left, 0.7, 0.95), 440))).toBeLessThan(15);
    // Aimed at oscillator 2, it leaves oscillator 1 alone.
    const aimed = render({ ...values, pitchTarget: 2 }, [note(0.1, 1)], 1).left;
    expect(Math.abs(cents(pitchOf(aimed, 0.105, 0.125), 440))).toBeLessThan(8);
  });

  it('moves the pitch and the cutoff with the LFO, free or in time with the song', () => {
    const { left } = render(
      { ...PLAIN, o1Wave: 1, lfoWave: 2, lfoRate: lfoPosition(2), lfoPitch: Math.sqrt(12 / 24) },
      [note(0.1, 1.2)],
      1.2,
    );
    // A square LFO of 2 Hz: an octave up for a quarter of a second, then an octave down.
    const heard = [0.15, 0.4, 0.65, 0.9].map((from) => pitchOf(left, from, from + 0.15));
    const ratios = heard.map((hertz) => Math.round(cents(hertz, 440) / 100));
    expect(new Set(ratios)).toEqual(new Set([12, -12]));
    expect(ratios[0]).not.toBe(ratios[1]);

    // In time with the song: a cycle every eighth note at 120 BPM, a quarter of a second.
    const bright = (at: number, values: C64Values) => {
      const { left: swept } = render(
        { ...PLAIN, filterMode: 1, cutoff: 500, lfoSync: 4, lfoCutoff: 0.4, ...values },
        [note(0.1, 1.5, 45)],
        1.5,
        { bpm: 120 },
      );
      return levelAt(swept, 20 * 110, at, at + 0.05);
    };
    const peaks = [0.0625, 0.3125].map((at) => bright(0.1 + at - 0.025, {}));
    const troughs = [0.1875, 0.4375].map((at) => bright(0.1 + at - 0.025, {}));
    expect(Math.min(...peaks)).toBeGreaterThan(2.5 * Math.max(...troughs));
  });

  it('sweeps the filter with its envelope and follows the keys with Key track', () => {
    const { left } = render(
      {
        ...PLAIN,
        filterMode: 1,
        cutoff: 100,
        fEnv: 0.5,
        fDecay: filterDecayPosition(0.3),
        fSustain: 0,
      },
      [note(0.1, 1.2, 45)],
      1.2,
    );
    const treble = (from: number) => levelAt(left, 30 * 110, from, from + 0.06);
    expect(treble(0.1)).toBeGreaterThan(10 * treble(0.9));
    // A slow attack opens the filter instead.
    const rising = render(
      { ...PLAIN, filterMode: 1, cutoff: 100, fEnv: 0.5, fAttack: 0.9, fSustain: 1 },
      [note(0.1, 1.2, 45)],
      1.2,
    ).left;
    const late = (samples: Float32Array, from: number) =>
      levelAt(samples, 30 * 110, from, from + 0.06);
    expect(late(rising, 1)).toBeGreaterThan(10 * late(rising, 0.1));

    const tracked = (pitch: number, keyTrack: number) => {
      const out = render(
        { ...PLAIN, filterMode: 1, cutoff: 300, keyTrack },
        [note(0.1, 0.8, pitch)],
        0.8,
      ).left;
      return levelAt(out, 6 * hz(pitch), 0.3, 0.7) / levelAt(out, hz(pitch), 0.3, 0.7);
    };
    // Two octaves up, the sixth harmonic is far above a cutoff that stays, and passes one that follows.
    expect(tracked(84, 1)).toBeGreaterThan(3 * tracked(84, 0));
  });

  it('routes each oscillator through the filter or past it', () => {
    const treble = (routed: number) => {
      const { left } = render(
        { ...PLAIN, filterMode: 1, cutoff: 60, o1Filter: routed },
        [note(0.1, 0.8, 45)],
        0.8,
      );
      return levelAt(left, 30 * 110, 0.3, 0.7);
    };
    expect(treble(0)).toBeGreaterThan(20 * treble(1));
    // With the filter off, a routed oscillator is still heard.
    const { left } = render({ ...PLAIN, filterMode: 0, o1Filter: 1 }, [note(0.1, 0.8)], 0.8);
    expect(peak(left)).toBeGreaterThan(0.1);
  });

  it('sounds different on the two chips', () => {
    const values: C64Values = { ...PLAIN, filterMode: 1, cutoff: 700, resonance: 12 };
    const old = render({ ...values, model: 0 }, [note(0.1, 0.8, 45)], 0.8).left;
    const late = render({ ...values, model: 1 }, [note(0.1, 0.8, 45)], 0.8).left;
    expect(finite(old) && finite(late)).toBe(true);
    // The same cutoff value is a few hundred hertz on the 6581 and several kilohertz on the 8580.
    const treble = (samples: Float32Array) => levelAt(samples, 30 * 110, 0.3, 0.7);
    expect(treble(late)).toBeGreaterThan(5 * treble(old));
  });
});

describe('Ahjo Kantele and time', () => {
  it('renders the same sound whatever the size of the blocks', () => {
    const values: C64Values = {
      model: 0,
      o1Wave: 3,
      o2Wave: 2,
      o2Fine: 9,
      filterMode: 1,
      cutoff: 900,
      resonance: 10,
      fEnv: 0.2,
      pwmDepth: 0.6,
      vibDepth: 0.4,
      table: tableOf('Noise click'),
    };
    const notes = [note(0.0101, 0.4, 57), note(0.4, 0.8, 64, { slideFrom: 57 })];
    const a = render(values, notes, 1.5, { block: 128 }).left;
    const b = render(values, notes, 1.5, { block: 1024 }).left;
    const c = render(values, notes, 1.5, { block: 37 }).left;
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(peak(a)).toBeGreaterThan(0.1);
  });

  it('takes a new end for a note that sounds or waits', () => {
    const { left } = render(PLAIN, [note(0.1, 2)], 1, {
      before: once(0.3, (voice) => voice.add([note(0.1, 0.5)])),
    });
    expect(peak(slice(left, 0.3, 0.45))).toBeGreaterThan(0.1);
    expect(peak(slice(left, 0.9, 1))).toBe(0);

    const waiting = render(PLAIN, [note(0.5, 2)], 1.2, {
      before: once(0.48, (voice) => voice.add([note(0.5, 0.6)])),
    }).left;
    expect(peak(slice(waiting, 0.52, 0.58))).toBeGreaterThan(0.1);
    expect(peak(slice(waiting, 1.1, 1.2))).toBe(0);
  });

  it('forgets waiting notes on clear and lets the sounding one end', () => {
    const { left, synth } = render(PLAIN, [note(0.1, 0.4), note(0.6, 0.9)], 1.2, {
      before: once(0.2, (voice) => voice.clear()),
    });
    expect(peak(slice(left, 0.25, 0.38))).toBeGreaterThan(0.1);
    expect(peak(slice(left, 0.6, 0.7))).toBeLessThan(1e-6);
    expect(peak(slice(left, 0.7, 1.2))).toBe(0);
    expect(synth.finished).toBe(true);
  });

  it('cuts everything within a few milliseconds on silence, and plays again after it', () => {
    const { left, synth } = render(
      { ...PLAIN, o1Release: 12 },
      [note(0.1, 5), note(0.3, 5, 72)],
      0.8,
      {
        before: both(
          once(0.2, (voice) => voice.silence()),
          once(0.5, (voice) => voice.add([note(0.55, 0.7, 64)])),
        ),
      },
    );
    expect(peak(slice(left, 0.15, 0.2))).toBeGreaterThan(0.1);
    expect(peak(slice(left, 0.21, 0.5))).toBe(0);
    expect(Math.abs(cents(pitchOf(left, 0.58, 0.69), hz(64)))).toBeLessThan(1);
    expect(synth.finished).toBe(false);
  });

  it('ignores notes and controls that are not numbers', () => {
    const { left, synth } = render(
      { ...PLAIN, cutoff: Number.NaN, nonsense: 3 },
      [note(Number.NaN, 1), note(0.1, 0.3, 69, { velocity: Number.POSITIVE_INFINITY })],
      0.6,
    );
    expect(peak(left)).toBe(0);
    expect(synth.finished).toBe(true);
  });
});

describe('Ahjo Kantele cost', () => {
  it('renders three oscillators through the filter many times faster than real time', () => {
    const values: C64Values = {
      model: 0,
      o1Wave: 3,
      o2Wave: 2,
      o3Wave: 6,
      filterMode: 1,
      cutoff: 900,
      resonance: 12,
      pwmDepth: 0.5,
      vibDepth: 0.3,
    };
    const started = performance.now();
    const { synth, left } = render(values, [note(0, 10, 45)], 4);
    const speed = 4000 / (performance.now() - started);
    expect(synth.sounding).toBe(1);
    expect(finite(left)).toBe(true);
    // About 30 on the machine it was written on: the chip runs a million cycles a second. The
    // bound only catches a model that has become far slower, and leaves room for a slow runner.
    expect(speed).toBeGreaterThan(4);
  });
});
