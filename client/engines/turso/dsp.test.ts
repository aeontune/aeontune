import { describe, expect, it } from 'vitest';
import { GHOST_LIMIT, GHOST_VELOCITY } from '../../acid-steps.js';
import { ACCENT_VELOCITY as ACCENT } from '../../preview.js';
import { Turso } from './dsp.js';
import { renderOffline } from './offline.js';
import { ACCENT_VELOCITY, cutoffPosition, GHOST_VELOCITIES } from './params.js';
import { TURSO_PROGRAMS } from './programs.js';
import { above, brightness, hertz, level, note, peak, probe, RATE, sound } from './test-helpers.js';

const SUB_ONLY = { body: 0, click: 0 };
const programs = TURSO_PROGRAMS.map(({ id }) => id);
/** One note of 0.2 seconds, a sixteenth and a half at 120 beats a minute */
const one = (id: string, velocity: number, turned: Record<string, number> = {}, length = 0.2) =>
  renderOffline(sound(id, turned), [note(0.05, 0.05 + length, 33, velocity)], 0.6).left;

describe('Turso signal model', () => {
  it('reads accents and ghosts at the velocities that the studio writes', () => {
    expect(ACCENT_VELOCITY).toBe(ACCENT / 127);
    expect(GHOST_VELOCITIES).toEqual([GHOST_VELOCITY / 127, GHOST_LIMIT / 127]);
  });

  it.each(programs)('makes %s brighter with the velocity', (id) => {
    const [soft, plain, accented] = [0.4, 96 / 127, 115 / 127].map((velocity) =>
      brightness(one(id, velocity), 0.05, 0.25),
    );
    expect(accented - soft).toBeGreaterThan(5);
    expect(plain).toBeGreaterThan(soft);
    expect(accented).toBeGreaterThan(plain);
  });

  it('keeps the sub even at every velocity and pitch', () => {
    const sub = (velocity: number, pitch: number) =>
      level(
        renderOffline(sound('rolling-tide', SUB_ONLY), [note(0, 1, pitch, velocity)], 1).left,
        0.2,
        0.9,
      );
    const reference = sub(96 / 127, 33);
    for (const velocity of [0.3, 0.6, 1]) expect(sub(velocity, 33)).toBeCloseTo(reference, 5);
    for (const pitch of [28, 36, 43, 48])
      expect(Math.abs(sub(0.75, pitch) - reference)).toBeLessThan(0.5);
  });

  it('plays the sub at the pitch of the note, an octave down or within one octave', () => {
    const at = (subOctave: number, pitch: number, heard: number) => {
      const { left } = renderOffline(
        sound('rolling-tide', { ...SUB_ONLY, subWarmth: 0, subOctave }),
        [note(0, 1, pitch)],
        1,
      );
      const strength = (hz: number) => probe(left, hz, 0.1, 0.9);
      const loudest = [heard - 12, heard, heard + 12].map((other) => strength(hertz(other)));
      expect(loudest.indexOf(Math.max(...loudest)), `${subOctave} ${pitch}`).toBe(1);
    };
    at(0, 45, 45);
    at(1, 45, 33);
    at(2, 45, 33);
    at(2, 33, 33);
  });

  it('gives each layer its own level', () => {
    const layers = { sub: 0, body: 0, click: 0 };
    expect(peak(one('rolling-tide', 0.75, layers))).toBe(0);
    for (const layer of ['sub', 'body', 'click'])
      expect(peak(one('rolling-tide', 0.75, { ...layers, [layer]: 0.7 })), layer).toBeGreaterThan(
        0.01,
      );
  });

  it('damps a short note and lets a long one ring', () => {
    // At 120 beats a minute a thirty-second note is 62.5 ms.
    const body = { sub: 0, click: 0, release: 1, muteMode: 2 };
    const fall = (length: number, muteMode: number) => {
      const audio = one('rolling-tide', 0.75, { ...body, muteMode }, length);
      return level(audio, 0.05, 0.06) - level(audio, 0.075, 0.08);
    };
    expect(fall(0.031, 2)).toBeGreaterThan(fall(0.031, 0) + 2);
    expect(fall(0.2, 2)).toBeCloseTo(fall(0.2, 0), 5);
    expect(fall(0.2, 4)).toBeGreaterThan(fall(0.2, 0) + 2);
  });

  it('plays a ghost note soft and dark, with the attack left', () => {
    const turned = { ghost: 1, sub: 0 };
    const ghost = one('slapping-waves', 40 / 127, turned);
    const plain = one('slapping-waves', 96 / 127, turned);
    expect(level(ghost, 0.05, 0.25)).toBeLessThan(level(plain, 0.05, 0.25) - 9);
    const click = { ...turned, body: 0 };
    const drop = (layer: Record<string, number>) =>
      level(one('slapping-waves', 96 / 127, layer), 0.05, 0.08) -
      level(one('slapping-waves', 40 / 127, layer), 0.05, 0.08);
    expect(drop(click)).toBeLessThan(drop({ ...turned, click: 0 }));
  });

  it('opens further with each accent in a row, and cools in between', () => {
    const accents = (gap: number, buildUp: number) => {
      const notes = Array.from({ length: 5 }, (_, index) =>
        note(0.05 + index * gap, 0.05 + index * gap + 0.09, 33, 115 / 127),
      );
      const { left } = renderOffline(
        sound('acid-current', { buildUp, sub: 0, drive: 0 }),
        notes,
        5 * gap + 0.2,
      );
      const of = (index: number) => {
        const start = 0.05 + index * gap;
        return above(left, 800, start, start + 0.09) - level(left, start, start + 0.09);
      };
      return of(4) - of(0);
    };
    expect(accents(0.12, 1)).toBeGreaterThan(1);
    expect(accents(0.12, 1)).toBeGreaterThan(accents(0.12, 0) + 1);
    expect(Math.abs(accents(2, 1))).toBeLessThan(0.5);
  });

  it('slides to a connected note without a new attack', () => {
    const second = (slideFrom?: number) =>
      renderOffline(
        sound('plucked-line'),
        [note(0.05, 0.4, 33), note(0.4, 0.9, 40, 96 / 127, slideFrom)],
        1,
      ).left;
    const slid = second(33);
    expect(above(slid, 1500, 0.4, 0.42)).toBeLessThan(above(second(), 1500, 0.4, 0.42) - 15);
    expect(probe(slid, hertz(40), 0.6, 0.88)).toBeGreaterThan(probe(slid, hertz(33), 0.6, 0.88));
    // Nothing to slide from after a rest: the note is played.
    const late = renderOffline(sound('plucked-line'), [note(0.4, 0.9, 40, 96 / 127, 33)], 1).left;
    expect(above(late, 1500, 0.4, 0.42)).toBeGreaterThan(above(slid, 1500, 0.4, 0.42) + 15);
  });

  it('follows a control that turns for every block, as a lane turns it', () => {
    const swept = (from: number, to: number) =>
      renderOffline(sound('long-swell'), [note(0, 2)], 2, {
        before: (synth, seconds) =>
          synth.turn('cutoff', cutoffPosition(from * (to / from) ** (seconds / 2))),
      }).left;
    const up = swept(150, 4000);
    expect(brightness(up, 1.7, 1.95)).toBeGreaterThan(brightness(up, 0.3, 0.5) + 6);
    // What it cannot turn it leaves alone.
    const synth = new Turso(RATE);
    synth.turn('nothing', 1);
    synth.turn('cutoff', NaN);
    synth.set({ toString: 1, volume: Infinity });
    synth.add([note(0, NaN)]);
    expect(synth.finished).toBe(true);
  });

  it('gives the same samples every time and at any block size', () => {
    const notes = [
      note(0.05, 0.1, 33, 115 / 127),
      note(0.17, 0.4, 36, 40 / 127),
      note(0.4, 0.6, 45, 96 / 127, 36),
    ];
    for (const id of ['slapping-waves', 'growler', 'sea-floor']) {
      const first = renderOffline(sound(id), notes, 1);
      const second = renderOffline(sound(id), notes, 1, { block: 512 });
      expect(second.left, id).toEqual(first.left);
      expect(second.right, id).toEqual(first.right);
    }
  });

  it('starts at a zero of the sub and cuts without a click', () => {
    const steps = (audio: Float32Array) =>
      audio.reduce((most, value, i) => (i ? Math.max(most, Math.abs(value - audio[i - 1])) : 0), 0);
    const line = [note(0.01, 0.3, 33), note(0.3, 0.52, 34), note(0.52, 0.9, 41)];
    const { left, synth } = renderOffline(sound('deep-calm', SUB_ONLY), line, 1, {
      before: (synth, seconds) => {
        if (Math.abs(seconds - 0.7) < 64 / RATE) synth.silence();
      },
    });
    // The steepest slope of the sine alone is 0.004 for each sample.
    expect(steps(left)).toBeLessThan(0.02);
    expect(level(left, 0.72, 1)).toBeLessThan(-150);
    expect(synth.finished).toBe(true);
  });

  it('forgets waiting notes on clear and plays the sounding one to its end', () => {
    const { left } = renderOffline(sound('deep-calm'), [note(0, 0.5), note(0.7, 1)], 1.2, {
      before: (synth, seconds) => {
        if (seconds > 0.2) synth.clear();
      },
    });
    expect(level(left, 0.3, 0.48)).toBeGreaterThan(-30);
    expect(peak(left.subarray(Math.round(0.9 * RATE)))).toBeLessThan(1e-4);
  });
});
