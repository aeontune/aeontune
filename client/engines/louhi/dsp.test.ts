import { describe, expect, it } from 'vitest';
import { HIGHEST_TONE, LOWEST_TONE, Louhi, MAX_VOICES } from './dsp.js';
import { renderOffline } from './offline.js';
import { barGain, barPosition, DRAWBARS, strikePosition } from './params.js';
import { LOUHI_PROGRAMS } from './programs.js';
import { hertz, level, note, peak, PLAIN, plain, probe, RATE, sound } from './test-helpers.js';

const programs = LOUHI_PROGRAMS.map(({ id }) => id);
const basses = LOUHI_PROGRAMS.filter(({ category }) => category === 'Bass').map(({ id }) => id);
const render = (values: Record<string, number>, notes: ReturnType<typeof note>[], seconds = 1) =>
  renderOffline(values, notes, seconds).left;
const only = (bar: number) => DRAWBARS.map((_, index) => (index === bar ? '8' : '0')).join('');

describe('Louhi drawbars', () => {
  it.each([0, 1])('sounds each drawbar at its pitch and at one level, in mode %i', (mode) => {
    const levels = DRAWBARS.map(({ harmonic, semitones }, bar) => {
      const audio = render(plain(only(bar), { mode }), [note(0, 1, 48)]);
      // Mono has the harmonics of one note, and Poly the tempered tones of its wheels.
      const hz = mode ? harmonic * hertz(36) : hertz(48 + semitones);
      const heard = probe(audio, hz, 0.2, 0.9);
      expect(heard, DRAWBARS[bar].label).toBeGreaterThan(probe(audio, 2 * hz, 0.2, 0.9) + 80);
      expect(heard).toBeCloseTo(level(audio, 0.2, 0.9) + 3.01, 1);
      return heard;
    });
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(0.1);
  });

  it('turns a drawbar down by 3 dB a step, and off', () => {
    const of = (step: number) => level(render(plain(`00${step}000000`), [note(0, 1)]), 0.2, 0.9);
    for (let step = 2; step <= 8; step++) expect(of(step) - of(step - 1)).toBeCloseTo(3, 1);
    expect(of(0)).toBeLessThan(-190);
    expect(20 * Math.log10(barGain(barPosition(-7.5)))).toBeCloseTo(-7.5, 5);
  });

  it('holds its level for as long as the key is down', () => {
    for (const mode of [0, 1]) {
      const audio = render(plain('888000000', { mode }), [note(0, 4, 40)], 4);
      for (const hz of [hertz(28), hertz(40)])
        expect(probe(audio, hz, 3.5, 3.9)).toBeCloseTo(probe(audio, hz, 0.1, 0.5), 1);
    }
  });

  it('brings tones outside its wheels an octave nearer', () => {
    const low = render(plain('800000000'), [note(0, 1, LOWEST_TONE + 11)]);
    expect(probe(low, hertz(LOWEST_TONE + 11), 0.2, 0.9)).toBeGreaterThan(
      probe(low, hertz(LOWEST_TONE - 1), 0.2, 0.9) + 60,
    );
    const pitch = HIGHEST_TONE - 35;
    const high = render(plain('000000008'), [note(0, 1, pitch)]);
    expect(probe(high, hertz(pitch + 24), 0.2, 0.9)).toBeGreaterThan(
      probe(high, hertz(pitch + 36), 0.2, 0.9) + 60,
    );
  });

  it('never cancels a tone that two keys share, whenever the second one is struck', () => {
    const shared = (start: number) => {
      const audio = render(plain('008800000'), [note(0, 1, 48), note(start, 1, 60)]);
      return probe(audio, hertz(60), 0.5, 0.95);
    };
    const alone = probe(render(plain('008800000'), [note(0, 1, 48)]), hertz(60), 0.5, 0.95);
    for (const start of [0, 0.1003, 0.1017, 0.1029, 0.2])
      expect(shared(start) - alone).toBeCloseTo(6.02, 1);
  });
});

describe('Louhi percussion', () => {
  const struck = (turned: Record<string, number>, notes = [note(0, 1)], seconds = 1) =>
    render(
      plain('000000000', { strike: 0.8, strikeTone: 3, strikeBright: 0, ...turned }),
      notes,
      seconds,
    );

  it.each([0, 1, 2, 3])('strikes a pure tone of its own, at position %i', (strikeTone) => {
    const hz = hertz(48 + [0, 7, 12, 19][strikeTone]);
    const audio = struck({ strikeTone });
    expect(probe(audio, hz, 0, 0.1)).toBeGreaterThan(-30);
    for (const overtone of [2, 3])
      expect(probe(audio, overtone * hz, 0, 0.1)).toBeLessThan(probe(audio, hz, 0, 0.1) - 40);
  });

  it('falls to a tenth in the time of Decay, and leaves the drawbars alone', () => {
    for (const seconds of [0.1, 0.3]) {
      const values = { strikeDecay: strikePosition(seconds) };
      const audio = struck(values);
      const fall = level(audio, 0.02, 0.04) - level(audio, 0.02 + seconds, 0.04 + seconds);
      expect(fall).toBeCloseTo(20, 0);
    }
    const held = (strike: number) =>
      probe(render(plain('808000000', { strike }), [note(0, 1)]), hertz(48), 0.1, 0.9);
    expect(held(0.8)).toBeCloseTo(held(0), 1);
  });

  it('goes from a pure tone to a strike of overtones with Brightness', () => {
    const root = hertz(67);
    const of = (strikeBright: number, overtone: number) =>
      probe(struck({ strikeBright }), overtone * root, 0, 0.08);
    for (const overtone of [2, 3, 4, 5])
      expect(of(0.8, overtone), String(overtone)).toBeGreaterThan(of(0.2, overtone) + 6);
    expect(of(0.8, 2)).toBeGreaterThan(of(0.8, 1) + 12);
    expect(of(0.2, 1)).toBeGreaterThan(of(0.2, 2) + 6);
  });

  it('strikes with every note, or only with the first of connected notes', () => {
    const line = [note(0, 0.5, 48), note(0.4, 1, 52), note(1, 1.5, 48)];
    const at = (strikeMode: number, start: number) =>
      level(struck({ strikeMode }, line, 1.5), start + 0.005, start + 0.05);
    expect(at(0, 0.4)).toBeCloseTo(at(0, 0), 0);
    expect(at(1, 0.4)).toBeLessThan(at(1, 0) - 15);
    // Every key was up at one second, so the percussion is ready again.
    expect(at(1, 1)).toBeCloseTo(at(1, 0), 0);
    // All notes of a chord get it.
    const chord = (strikeMode: number) =>
      struck({ strikeMode }, [note(0, 0.5, 48), note(0, 0.5, 52), note(0, 0.5, 55)]);
    expect(chord(1)).toEqual(chord(0));
  });

  it('follows the velocity apart from the drawbars, or not at all', () => {
    const at = (velocity: number, turned: Record<string, number>) =>
      level(
        struck({ velocityStrike: 0, velocityLevel: 0, ...turned }, [note(0, 1, 48, velocity)]),
        0,
        0.1,
      );
    expect(at(1, {})).toBe(at(0.3, {}));
    expect(at(1, { velocityLevel: 1 })).toBe(at(0.3, { velocityLevel: 1 }));
    expect(at(1, { velocityStrike: 0.5 })).toBeGreaterThan(at(0.3, { velocityStrike: 0.5 }) + 8);
  });
});

describe('Louhi as a bass', () => {
  it('keeps the low notes at one level and in tune', () => {
    const values = sound('struck-pipes', { velocityLevel: 0 });
    const levels = [];
    for (let pitch = 35; pitch <= 53; pitch += 3) {
      const audio = render(values, [note(0, 1, pitch)]);
      const root = hertz(pitch - 12);
      levels.push(probe(audio, root, 0.3, 0.95));
      for (const off of [0.985, 1.015])
        expect(probe(audio, off * root, 0.3, 0.95)).toBeLessThan(levels.at(-1)!);
    }
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(0.5);
  });

  it('strikes every note of a line alike', () => {
    for (const id of basses) {
      const step = 0.1145;
      const line = Array.from({ length: 12 }, (_, i) => note(i * step, (i + 1) * step, 38));
      const audio = render(sound(id), line, 1.5);
      const levels = line.map(({ start }) => level(audio, start, start + 0.11));
      expect(Math.max(...levels) - Math.min(...levels), id).toBeLessThan(0.7);
    }
  });

  it('keeps the lows in the middle while the speaker turns', () => {
    for (const speaker of [0, 1]) {
      const values = plain('888000000', { speaker, motion: 1, speed: 1 });
      const { left, right } = renderOffline(values, [note(0, 2, 36)], 2);
      const side = left.map((value, i) => (value - right[i]) / 2);
      const middle = left.map((value, i) => (value + right[i]) / 2);
      for (const hz of [hertz(24), hertz(36)])
        expect(probe(side, hz, 0.2, 1.9), `${speaker} ${hz}`).toBeLessThan(
          probe(middle, hz, 0.2, 1.9) - 24,
        );
      const turning = renderOffline(
        plain('008888888', { speaker, motion: 1, speed: 1 }),
        [note(0, 2, 72)],
        2,
      );
      const wide = turning.left.map((value, i) => (value - turning.right[i]) / 2);
      expect(level(wide, 0.2, 1.9)).toBeGreaterThan(level(turning.left, 0.2, 1.9) - 20);
    }
  });

  it('slides to a connected note without a new percussion', () => {
    const line = (slideFrom?: number) =>
      render(sound('struck-pipes'), [note(0, 0.5, 38), note(0.5, 1, 45, PLAIN, slideFrom)], 1);
    const strike = (audio: Float32Array) => probe(audio, 6 * hertz(33), 0.53, 0.6);
    expect(strike(line(38))).toBeLessThan(strike(line()) - 10);
    expect(probe(line(38), hertz(33), 0.7, 0.98)).toBeCloseTo(
      probe(line(), hertz(33), 0.7, 0.98),
      1,
    );
    // Nothing to slide from after a rest: the note is struck.
    const late = render(sound('struck-pipes'), [note(0.5, 1, 45, PLAIN, 38)], 1);
    expect(strike(late)).toBeCloseTo(strike(line()), 0);
  });
});

describe('Louhi as an instrument', () => {
  it.each(programs)('plays %s below full scale and ends', (id) => {
    const chord = [60, 64, 67, 72].map((pitch) => note(0, 0.6, pitch, 1));
    const { left, right, synth } = renderOffline(sound(id), chord, 3);
    for (const audio of [left, right]) {
      expect(audio.every(Number.isFinite)).toBe(true);
      expect(peak(audio)).toBeLessThan(10 ** (-3 / 20));
      expect(peak(audio)).toBeGreaterThan(0.1);
      expect(peak(audio.subarray(2.9 * RATE))).toBe(0);
    }
    expect(synth.finished).toBe(true);
  });

  it('gives the same samples every time and at any block size', () => {
    const notes = [note(0.05, 0.3, 48), note(0.17, 0.4, 55, 0.4), note(0.4, 0.6, 60, 1, 55)];
    for (const id of programs) {
      const first = renderOffline(sound(id), notes, 1);
      const second = renderOffline(sound(id), notes, 1, { block: 512 });
      expect(second.left, id).toEqual(first.left);
      expect(second.right, id).toEqual(first.right);
    }
  });

  it('keeps what the drive adds on the harmonics', () => {
    // The loudest place between the harmonics of a high note is what folds back from above.
    const values = plain('008800000', { mode: 1, drive: 0.7 });
    const audio = render(values, [note(0, 1, 93)]);
    const root = hertz(93);
    let between = -200;
    for (let hz = 0.3 * root; hz < 20_000; hz += 97)
      if (Math.abs(hz / root - Math.round(hz / root)) > 0.05)
        between = Math.max(between, probe(audio, hz, 0.2, 0.9));
    expect(between).toBeLessThan(probe(audio, root, 0.2, 0.9) - 60);
  });

  it('changes the tone and not the level of a plain note with the drive', () => {
    const at = (drive: number) => render(plain('888000000', { drive }), [note(0, 1, 48)]);
    const clean = at(0);
    const dirty = at(0.6);
    expect(Math.abs(level(dirty, 0.2, 0.9) - level(clean, 0.2, 0.9))).toBeLessThan(3);
    const fifth = 5 * hertz(36);
    expect(probe(dirty, fifth, 0.2, 0.9)).toBeGreaterThan(probe(clean, fifth, 0.2, 0.9) + 30);
  });

  it('turns its controls without a step', () => {
    const steps = (audio: Float32Array) =>
      audio.reduce((most, value, i) => (i ? Math.max(most, Math.abs(value - audio[i - 1])) : 0), 0);
    const still = render(plain('808000000'), [note(0, 1, 36)]);
    const turned = renderOffline(plain('808000000'), [note(0, 1, 36)], 1, {
      before: (synth, seconds) => {
        synth.turn('bar8', seconds > 0.3 && seconds < 0.6 ? 0 : 1);
        synth.turn('speed', seconds > 0.5 ? 1 : 0);
      },
    }).left;
    expect(steps(turned)).toBeLessThan(1.3 * steps(still));
  });

  it('cuts without a click and forgets waiting notes', () => {
    const { left, synth } = renderOffline(plain('808000000'), [note(0, 1, 36), note(0.8, 1)], 1, {
      before: (synth, seconds) => {
        if (Math.abs(seconds - 0.5) < 64 / RATE) synth.silence();
      },
    });
    expect(level(left, 0.52, 1)).toBeLessThan(-150);
    expect(synth.finished).toBe(true);
    const cleared = renderOffline(plain('808000000'), [note(0, 0.5), note(0.7, 1)], 1.2, {
      before: (synth, seconds) => {
        if (seconds > 0.2) synth.clear();
      },
    }).left;
    expect(level(cleared, 0.3, 0.48)).toBeGreaterThan(-40);
    expect(peak(cleared.subarray(0.9 * RATE))).toBeLessThan(1e-4);
  });

  it('lets the oldest key give way and leaves alone what it cannot read', () => {
    const many = Array.from({ length: MAX_VOICES + 6 }, (_, i) => note(0.01 * i, 1, 40 + i));
    const audio = render(plain('004000000'), many, 1.5);
    expect(probe(audio, hertz(40), 0.5, 0.95)).toBeLessThan(-60);
    expect(probe(audio, hertz(40 + many.length - 1), 0.5, 0.95)).toBeGreaterThan(-60);
    expect(peak(audio.subarray(1.4 * RATE))).toBe(0);
    const synth = new Louhi(RATE);
    synth.turn('nothing', 1);
    synth.turn('tone', NaN);
    synth.set({ toString: 1, volume: Infinity });
    synth.add([note(0, NaN)]);
    expect(synth.finished).toBe(true);
  });
});
