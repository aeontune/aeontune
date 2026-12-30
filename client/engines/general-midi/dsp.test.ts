import { describe, expect, it } from 'vitest';
import { GeneralMidiSynth, MAX_VOICES } from './dsp.js';
import type { GmNote } from './dsp.js';
import { peak, renderOffline } from './offline.js';
import {
  brightness,
  decibels,
  hertz,
  lastSound,
  maxStep,
  pitchAt,
  RATE,
  rms,
} from './test-helpers.js';

const ORGAN = 16;
const PIANO = 0;
const STRINGS = 48;
const SQUARE = 80;
const XYLOPHONE = 13;
const note = (start: number, end: number, pitch = 60, velocity = 1): GmNote => ({
  start,
  end,
  pitch,
  velocity,
});
const render = (
  values: Record<string, number>,
  notes: readonly GmNote[],
  seconds: number,
  options?: Parameters<typeof renderOffline>[3],
) => renderOffline(values, notes, seconds, options).output;

describe('General MIDI voice', () => {
  it('starts a note on its sample and is silent before it', () => {
    for (const start of [0.01, 0.0100104, 0.25]) {
      const output = render({ program: SQUARE }, [note(start, start + 0.1)], 0.4);
      const first = output.findIndex((sample) => sample !== 0);
      expect(Math.abs(first - Math.ceil(start * RATE - 0.5))).toBeLessThanOrEqual(1);
    }
  });

  it('renders the same samples every time and in blocks of any size', () => {
    // A program with noise, so the seed matters, and notes that overlap
    const notes = [note(0.011, 0.3, 60), note(0.07, 0.4, 67, 0.6), note(0.2, 0.25, 72)];
    const reference = render({ program: 83 }, notes, 0.8);
    expect(render({ program: 83 }, notes, 0.8)).toEqual(reference);
    // The audio thread asks for 128 frames. Any multiple of the inner grid gives the same samples.
    for (const block of [16, 128, 512, 4096]) {
      expect(render({ program: 83 }, notes, 0.8, { block })).toEqual(reference);
    }
    // Other sizes move the points where pitch and filter are updated, by less than can be heard.
    for (const block of [1, 100]) {
      const other = render({ program: 83 }, notes, 0.8, { block });
      const difference = other.map((sample, index) => sample - reference[index]);
      expect(decibels(peak(difference) / peak(reference))).toBeLessThan(-40);
    }
  });

  it('plays the pitch of the note', () => {
    for (const pitch of [45, 57, 69, 81]) {
      const output = render({ program: SQUARE }, [note(0, 0.5, pitch)], 0.5);
      const found = pitchAt(output, 0.05, 0.3, hertz(pitch) * 0.94, hertz(pitch) * 1.06);
      expect(Math.abs(1200 * Math.log2(found / hertz(pitch)))).toBeLessThan(4);
    }
  });

  it('plays softer notes quieter and darker', () => {
    const levels = [1, 0.75, 0.5, 0.25].map((velocity) =>
      decibels(peak(render({ program: ORGAN }, [note(0, 0.5, 60, velocity)], 0.5))),
    );
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
    // Half the velocity is about 10 dB down.
    expect(levels[2] - levels[0]).toBeGreaterThan(-12);
    expect(levels[2] - levels[0]).toBeLessThan(-8);
    const loud = render({ program: PIANO }, [note(0, 0.5, 60, 1)], 0.5);
    const soft = render({ program: PIANO }, [note(0, 0.5, 60, 0.3)], 0.5);
    expect(brightness(soft, 0, 0.2)).toBeLessThan(0.8 * brightness(loud, 0, 0.2));
  });

  it('sums a chord without leaving full scale', () => {
    const one = peak(render({ program: STRINGS }, [note(0, 1.5, 60)], 1.5));
    const chord = [48, 55, 60, 64, 67, 72].map((pitch) => note(0, 1.5, pitch));
    const six = peak(render({ program: STRINGS }, chord, 1.5));
    expect(six).toBeGreaterThan(one);
    expect(six).toBeLessThan(1);
    // Sixteen loud notes at once bend into the limiter and stay inside it.
    const cluster = Array.from({ length: 16 }, (_, index) => note(0, 1, 40 + index * 3));
    const loud = render({ program: SQUARE, volume: 6 }, cluster, 1);
    expect(loud.every(Number.isFinite)).toBe(true);
    expect(peak(loud)).toBeLessThanOrEqual(1);
    expect(peak(loud)).toBeGreaterThan(0.7);
  });

  it('plays sixteen notes at once and lets the quietest tail give way to a new note', () => {
    expect(MAX_VOICES).toBe(16);
    // The late notes are the low ones, so that they add little slope of their own.
    const held = Array.from({ length: 24 }, (_, index) => note(0.01 * index, 2, 84 - index * 2));
    // Quiet enough to stay under the limiter, which would hide a click
    const quiet = { program: ORGAN, volume: -24 };
    const { output, synth } = renderOffline(quiet, held, 1);
    expect(synth.sounding).toBe(16);
    expect(output.every(Number.isFinite)).toBe(true);
    // A voice that gives way fades in a few milliseconds and does not click.
    const sixteen = renderOffline(quiet, held.slice(0, 16), 1).output;
    expect(maxStep(output, 0.15, 0.3)).toBeLessThan(1.2 * maxStep(sixteen, 0.15, 0.3));
    // Tails of released notes go before held notes do.
    const tails = Array.from({ length: 16 }, (_, index) => note(0, 0.1, 40 + index));
    const late = renderOffline(
      { program: STRINGS, release: 1 },
      [note(0, 1, 30), ...tails, note(0.2, 1, 90)],
      0.5,
    );
    expect(late.synth.sounding).toBe(16);
    expect(pitchAt(late.output, 0.3, 0.5, hertz(30) * 0.9, hertz(30) * 1.1)).toBeGreaterThan(0);
    expect(rms(render({ program: STRINGS }, [note(0, 1, 30)], 0.5), 0.3, 0.5)).toBeGreaterThan(0);
  });

  it('adds a note that already sounds only once and takes its new end', () => {
    const once = render({ program: ORGAN }, [note(0.01, 0.3)], 0.6);
    const { synth, output } = renderOffline({ program: ORGAN }, [note(0.01, 0.3)], 0.6, {
      before: (voice, seconds) => {
        // The host sends the note again while it sounds, as after an edit.
        if (seconds > 0.1 && seconds < 0.11) voice.add([note(0.01, 0.3)]);
      },
    });
    expect(output).toEqual(once);
    expect(synth.finished).toBe(true);
    const longer = renderOffline({ program: ORGAN }, [note(0.01, 0.3)], 0.6, {
      before: (voice, seconds) => {
        if (seconds > 0.1 && seconds < 0.11) voice.add([note(0.01, 0.45)]);
      },
    }).output;
    expect(rms(longer, 0.35, 0.44)).toBeGreaterThan(10 * rms(once, 0.35, 0.44));
    expect(lastSound(longer)).toBeGreaterThan(lastSound(once) + 0.1);
  });

  it('frees a struck note that fades under its key and does not strike it again', () => {
    const held = note(0.01, 3, 72);
    let sounding = -1;
    const { output, synth } = renderOffline({ program: XYLOPHONE }, [held], 2.5, {
      before: (voice, seconds) => {
        if (seconds > 1.5 && seconds < 1.51) {
          sounding = voice.sounding;
          voice.add([held]);
        }
      },
    });
    expect(sounding).toBe(0);
    expect(peak(output, 1.5 * RATE)).toBe(0);
    // The key is still down, so the voice is not finished until the note ends.
    expect(synth.sounding).toBe(0);
  });

  it('forgets waiting notes on clear and fades everything on silence', () => {
    const notes = [note(0, 1), note(0.5, 1, 67)];
    const cleared = renderOffline({ program: ORGAN }, notes, 1.2, {
      before: (voice, seconds) => {
        if (seconds > 0.2 && seconds < 0.21) voice.clear();
      },
    });
    expect(cleared.output).toEqual(render({ program: ORGAN }, [note(0, 1)], 1.2));

    let cut = 0;
    const silenced = renderOffline({ program: ORGAN }, notes, 1.2, {
      before: (voice, seconds) => {
        if (seconds > 0.2 && !cut) {
          cut = seconds;
          voice.silence();
        }
      },
    });
    expect(rms(silenced.output, 0.1, 0.2)).toBeGreaterThan(0.01);
    expect(peak(silenced.output, Math.round((cut + 0.004) * RATE))).toBe(0);
    expect(silenced.synth.finished).toBe(true);
    // The fade has no step larger than the sound itself had.
    expect(maxStep(silenced.output, 0.19, 0.3)).toBeLessThan(
      1.5 * maxStep(silenced.output, 0, 0.19),
    );

    // A note that arrives right after the cut still plays.
    const after = renderOffline({ program: ORGAN }, [note(0, 1)], 0.6, {
      before: (voice, seconds) => {
        if (seconds > 0.2 && seconds < 0.21) {
          voice.silence();
          voice.add([note(seconds + 0.001, 0.5, 72)]);
        }
      },
    });
    expect(rms(after.output, 0.3, 0.45)).toBeGreaterThan(0.01);
    expect(after.synth.finished).toBe(true);
  });

  it('plays a new program from the next note on', () => {
    const notes = [note(0, 0.3), note(1, 1.3)];
    const switched = renderOffline({ program: ORGAN }, notes, 1.8, {
      before: (voice, seconds) => {
        if (seconds > 0.1 && seconds < 0.11) voice.set({ program: SQUARE });
      },
    }).output;
    const organ = render({ program: ORGAN }, [notes[0]], 1.8);
    const square = render({ program: SQUARE }, [notes[1]], 1.8);
    // The note that sounds keeps its program, and the next one has the new program.
    expect(switched.subarray(0, RATE)).toEqual(organ.subarray(0, RATE));
    expect(switched.subarray(RATE)).toEqual(square.subarray(RATE));
    // Numbers outside the table and values that are no numbers do no harm.
    for (const program of [-5, 400, Number.NaN, 12.4]) {
      const output = render({ program }, [note(0, 0.2)], 0.4);
      expect(output.every(Number.isFinite)).toBe(true);
      expect(peak(output)).toBeGreaterThan(0.05);
    }
    expect(render({ program: 12.4 }, [note(0, 0.2)], 0.4)).toEqual(
      render({ program: 12 }, [note(0, 0.2)], 0.4),
    );
  });

  it('ignores notes that are not numbers and keeps a long queue bounded', () => {
    const synth = new GeneralMidiSynth(RATE, { program: ORGAN });
    synth.add([
      { start: Number.NaN, end: 1, pitch: 60, velocity: 1 },
      { start: 0, end: 1, pitch: Number.POSITIVE_INFINITY, velocity: 1 },
    ]);
    expect(synth.finished).toBe(true);
    synth.add(Array.from({ length: 6000 }, (_, index) => note(10 + index, 11 + index)));
    const output = new Float32Array(128);
    synth.render(output, 0);
    expect(peak(output)).toBe(0);
    expect(synth.finished).toBe(false);
    synth.clear();
    expect(synth.finished).toBe(true);
  });
});

describe('General MIDI controls', () => {
  it('sets the level with Volume and turns it without a click', () => {
    const full = render({ program: ORGAN }, [note(0, 0.5)], 0.5);
    const half = render({ program: ORGAN, volume: -6 }, [note(0, 0.5)], 0.5);
    expect(decibels(peak(half) / peak(full))).toBeCloseTo(-6, 1);
    const turned = renderOffline({ program: ORGAN }, [note(0, 0.5)], 0.5, {
      before: (voice, seconds) => {
        if (seconds > 0.2) voice.set({ volume: -24 });
      },
    }).output;
    expect(decibels(rms(turned, 0.4, 0.5) / rms(full, 0.4, 0.5))).toBeCloseTo(-24, 0);
    expect(maxStep(turned, 0.19, 0.3)).toBeLessThan(1.1 * maxStep(full));
  });

  it('opens and closes the filter with Bright', () => {
    const at = (bright: number) =>
      brightness(render({ program: STRINGS, bright }, [note(0, 1)], 1), 0.5, 1);
    expect(at(1)).toBeGreaterThan(1.5 * at(0));
    expect(at(-1)).toBeLessThan(0.7 * at(0));
  });

  it('stretches the rise with Attack and the tail with Release', () => {
    const start = (attack: number) =>
      rms(render({ program: STRINGS, attack }, [note(0, 1)], 1), 0, 0.1);
    expect(start(1)).toBeLessThan(0.5 * start(0));
    expect(start(-1)).toBeGreaterThan(1.5 * start(0));
    const tail = (release: number) =>
      lastSound(render({ program: STRINGS, release }, [note(0, 0.3)], 4)) - 0.3;
    expect(tail(1)).toBeGreaterThan(2.5 * tail(0));
    expect(tail(-1)).toBeLessThan(0.5 * tail(0));
    // The longest release of the slowest program still ends.
    const sea = renderOffline({ program: 122, release: 1 }, [note(0, 0.5)], 14);
    expect(sea.synth.finished).toBe(true);
    expect(lastSound(sea.output)).toBeGreaterThan(3);
  });

  it('adds vibrato with Vibrato', () => {
    const swing = (vibrato: number) => {
      const output = render({ program: SQUARE, vibrato }, [note(0, 0.6, 69)], 0.6);
      // The pitch in short spans across one cycle of the vibrato
      const pitches = Array.from({ length: 10 }, (_, index) =>
        pitchAt(output, 0.02 + index * 0.02, 0.06 + index * 0.02, 415, 466, 0.5),
      );
      return 1200 * Math.log2(Math.max(...pitches) / Math.min(...pitches));
    };
    expect(swing(0)).toBeLessThan(8);
    expect(swing(1)).toBeGreaterThan(50);
  });
});
