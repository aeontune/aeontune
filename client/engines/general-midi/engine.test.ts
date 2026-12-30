import { describe, expect, it } from 'vitest';
import {
  GM_ENGINE_ID,
  GM_FAMILIES,
  GM_PROGRAMS,
  gmProgramNumber,
} from '../../../shared/general-midi.js';
import { panelGroups } from '../../rack/patch.js';
import { engineProgram, engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import { engineOf, engines } from '../registry.js';
import generalMidi from './engine.js';
import { GM_LEVELS } from './levels.js';
import { measureLevels, peak, REFERENCE_SECONDS, referenceNote, renderOffline } from './offline.js';
import { GM_INITIAL } from './params.js';
import { brightness, decibels, hertz, lastSound, loudest, rms, tone } from './test-helpers.js';
import { GM_TONES } from './tones.js';

const param = (id: string) =>
  generalMidi.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);
const numbers = Array.from({ length: 128 }, (_, number) => number);
const named = numbers.map((number) => [GM_PROGRAMS[number].name, number] as const);
const family = (name: string) => numbers.filter((number) => GM_PROGRAMS[number].family === name);
/** One note of a program at its typical pitch, held for two seconds, and what follows it */
const play = (program: number, { pitch = GM_TONES[program].note, tail = 4, hold = 2 } = {}) =>
  renderOffline({ program }, [{ ...referenceNote(program), pitch, end: hold }], hold + tail);

describe('General MIDI instrument', () => {
  it('is an engine of the studio, listed after the synths', () => {
    expect(generalMidi).toMatchObject({ id: 'general-midi', label: 'General MIDI' });
    expect(generalMidi.id).toBe(GM_ENGINE_ID);
    expect(engineOf('general-midi')).toBe(generalMidi);
    expect(engines).toContain(generalMidi);
    expect(engines.map(({ order }) => order)).toEqual(
      [...engines].map(({ order }) => order).sort((a, b) => a - b),
    );
    expect(engines.findIndex(({ id }) => id === 'general-midi')).toBeGreaterThan(
      engines.findIndex(({ id }) => id === 'ukko'),
    );
    // It plays chords, and the host neither arpeggiates nor glides its notes.
    expect(generalMidi.arpeggio).toBeUndefined();
    expect(generalMidi.monophonic).toBeUndefined();
  });

  it('has a panel of five knobs and carries the program as a value that is not drawn', () => {
    expect(
      panelGroups(generalMidi.params).map(({ group, params }) => [
        group,
        params.map(({ id }) => id),
      ]),
    ).toEqual([['Sound', ['volume', 'vibrato', 'bright', 'attack', 'release']]]);
    expect(generalMidi.params.filter(({ hidden }) => hidden).map(({ id }) => id)).toEqual([
      'program',
    ]);
    expect(param('program')).toMatchObject({ min: 0, max: 127, initial: 0 });
    expect(param('program').options).toHaveLength(128);
    for (const { id, min, max, initial, label, hidden } of generalMidi.params) {
      expect(initial, id).toBeGreaterThanOrEqual(min);
      expect(initial, id).toBeLessThanOrEqual(max);
      expect(initial, id).toBe(0);
      // Short enough for the label of a knob
      if (!hidden) expect(label.length, id).toBeLessThanOrEqual(8);
    }
    expect(shown('volume', 0)).toBe('0.0 dB');
    expect(shown('volume', -6)).toBe('-6.0 dB');
    expect(shown('volume', 6)).toBe('+6.0 dB');
    expect(shown('vibrato', 0.5)).toBe('±30 ct');
    expect(shown('bright', -1)).toBe('-2.0 oct');
    expect(shown('bright', 0.5)).toBe('+1.0 oct');
    expect(shown('attack', 0)).toBe('×1.00');
    expect(shown('attack', 1)).toBe('×4.00');
    expect(shown('release', -1)).toBe('×0.25');
    expect(shown('program', 73)).toBe('Flute');
  });

  it('offers the 128 programs of General MIDI in their families', () => {
    const { programs } = generalMidi;
    expect(programs).toHaveLength(128);
    expect(programs.map(({ id }) => id)).toEqual(GM_PROGRAMS.map(({ id }) => id));
    expect(programs.map(({ name }) => name)).toEqual(GM_PROGRAMS.map(({ name }) => name));
    expect(programs.map(({ id }) => gmProgramNumber(id))).toEqual(numbers);
    // Sixteen categories of eight, in the order of the standard
    const categories = programs.map(({ category }) => category);
    expect(categories.filter((category, index) => category !== categories[index - 1])).toEqual([
      ...GM_FAMILIES,
    ]);
    for (const name of GM_FAMILIES) expect(family(name)).toHaveLength(8);
    for (const [number, program] of programs.entries()) {
      expect(program.values).toEqual({ program: number });
      const values = engineValues(generalMidi, { program: program.id, values: {} });
      expect(values).toEqual({ ...GM_INITIAL, program: number });
      // A turned knob keeps the program and stays inside its range.
      const turned = engineValues(generalMidi, { program: program.id, values: { volume: -99 } });
      expect(turned).toEqual({ ...GM_INITIAL, program: number, volume: -24 });
    }
    // A new track plays the piano, as a General MIDI player does after a reset.
    expect(engineProgram(generalMidi)?.id).toBe('gm-001-acoustic-grand-piano');
    expect(engineValues(generalMidi).program).toBe(0);
    expect(engineProgram(generalMidi, { program: 'plough-pluck', values: {} })?.id).toBe(
      'gm-001-acoustic-grand-piano',
    );
  });

  it('has a sound and a level for every program, and no two sounds alike', () => {
    expect(GM_TONES).toHaveLength(128);
    expect(GM_LEVELS).toHaveLength(128);
    const seen = new Set<string>();
    for (const number of numbers) {
      const sound = GM_TONES[number];
      for (const [key, value] of Object.entries(sound)) {
        expect(Number.isFinite(value), `${number} ${key}`).toBe(true);
      }
      expect(sound.tone + sound.noise, String(number)).toBeGreaterThan(0);
      expect(sound.mix).toBeGreaterThanOrEqual(0);
      expect(sound.mix).toBeLessThanOrEqual(1);
      expect(sound.width).toBeGreaterThan(0.05);
      expect(sound.width).toBeLessThanOrEqual(0.5);
      expect(sound.attack).toBeGreaterThan(0);
      expect(sound.attack).toBeLessThanOrEqual(1.5);
      expect(sound.decay).toBeGreaterThan(0);
      expect(sound.release).toBeGreaterThan(0);
      expect(sound.release).toBeLessThanOrEqual(2);
      expect(sound.envDecay).toBeGreaterThan(0);
      expect(sound.bendTime).toBeGreaterThan(0);
      expect(sound.cutoff).toBeGreaterThanOrEqual(200);
      expect(sound.note).toBeGreaterThanOrEqual(36);
      expect(sound.note).toBeLessThanOrEqual(84);
      seen.add(JSON.stringify({ ...sound, note: 0 }));
      expect(GM_LEVELS[number]).toBeGreaterThan(0.05);
      expect(GM_LEVELS[number]).toBeLessThan(1);
    }
    expect(seen.size).toBe(128);
  });

  it('keeps the table of levels as the voice measures it', () => {
    expect(measureLevels()).toEqual([...GM_LEVELS]);
  });
});

describe('General MIDI programs', () => {
  it.each(named)('renders %s finite, audible and at a level that sits in a mix', (_, number) => {
    const { output, synth } = play(number);
    expect(output.every(Number.isFinite)).toBe(true);
    // One note at full velocity peaks at -12 dBFS, and nowhere near full scale.
    const top = decibels(peak(output));
    expect(top).toBeGreaterThan(-12.2);
    expect(top).toBeLessThan(-11.8);
    expect(decibels(loudest(output))).toBeGreaterThan(-33);
    // An octave up or down stays in the same region.
    for (const shift of [-12, 12]) {
      const other = play(number, { pitch: GM_TONES[number].note + shift, tail: 0 });
      expect(other.output.every(Number.isFinite)).toBe(true);
      expect(decibels(peak(other.output)), `${shift} semitones`).toBeGreaterThan(-18);
      expect(decibels(peak(other.output)), `${shift} semitones`).toBeLessThan(-6);
    }
    // The note ends in silence, and the voice has nothing left to play.
    expect(lastSound(output)).toBeLessThan(REFERENCE_SECONDS + 3);
    expect(peak(output, (REFERENCE_SECONDS + 3) * 48_000)).toBe(0);
    expect(synth.finished).toBe(true);
    expect(synth.sounding).toBe(0);
  });

  it('keeps the level within 3 dB at other sample rates', () => {
    for (const rate of [44_100, 96_000]) {
      for (const number of numbers) {
        const { output } = renderOffline({ program: number }, [referenceNote(number)], 2.2, {
          rate,
        });
        expect(output.every(Number.isFinite)).toBe(true);
        expect(decibels(peak(output)), `${number} at ${rate}`).toBeGreaterThan(-15);
        expect(decibels(peak(output)), `${number} at ${rate}`).toBeLessThan(-9);
      }
    }
  });

  it('plays the extremes of the keyboard and the softest note without trouble', () => {
    for (const number of numbers) {
      for (const pitch of [0, 21, 108, 127]) {
        const { output } = renderOffline(
          { program: number },
          [{ start: 0, end: 0.2, pitch, velocity: 1 }],
          0.3,
        );
        expect(output.every(Number.isFinite), `${number} note ${pitch}`).toBe(true);
        expect(peak(output), `${number} note ${pitch}`).toBeLessThan(0.9);
      }
      const soft = renderOffline(
        { program: number },
        [{ ...referenceNote(number), velocity: 1 / 127 }],
        2,
      ).output;
      expect(soft.every(Number.isFinite)).toBe(true);
      expect(decibels(peak(soft)), String(number)).toBeLessThan(-60);
    }
  });
});

describe('General MIDI families', () => {
  const level = (number: number, from: number, to: number, hold = 2) =>
    decibels(rms(play(number, { hold, tail: 0 }).output, from, to));

  it('lets a piano fade while its key is held', () => {
    for (const number of family('Piano')) {
      expect(level(number, 1.5, 2) - level(number, 0, 0.25), String(number)).toBeLessThan(-8);
    }
  });

  it('holds an organ at one level until the key is released', () => {
    for (const number of family('Organ')) {
      expect(
        Math.abs(level(number, 1.4, 1.9) - level(number, 0.3, 0.8)),
        String(number),
      ).toBeLessThan(2);
      // The sound is over soon after the key.
      expect(lastSound(play(number).output)).toBeLessThan(2.6);
    }
  });

  it('lets bowed strings and ensembles swell', () => {
    for (const number of [40, 41, 42, 43, 48, 49, 50, 51]) {
      expect(level(number, 0, 0.02) - level(number, 0.6, 1), String(number)).toBeLessThan(-6);
    }
    // A pizzicato is over while the bow would still be rising.
    expect(level(45, 1, 2) - level(45, 0, 0.1)).toBeLessThan(-40);
  });

  it('plays basses low and without a long tail', () => {
    for (const number of family('Bass')) {
      expect(GM_TONES[number].note).toBe(36);
      const { output } = play(number);
      expect(lastSound(output), String(number)).toBeLessThan(2.3);
      // Most of the sound is the bottom of the spectrum.
      expect(brightness(output, 0.5, 1.5), String(number)).toBeLessThan(800);
    }
    // An oboe at its own pitch is several times brighter.
    expect(brightness(play(68).output, 0.5, 1.5)).toBeGreaterThan(1600);
  });

  it('plays a flute as a soft tone that is nearly a sine', () => {
    const { output } = play(73, { tail: 0 });
    const fundamental = tone(output, hertz(72), 0.12, 0.3) / Math.SQRT2;
    expect(fundamental / rms(output, 0.12, 0.3)).toBeGreaterThan(0.95);
    // A saw lead at the same pitch has most of its level above the fundamental.
    const lead = play(81, { pitch: 72, tail: 0 }).output;
    expect(tone(lead, hertz(72), 0.12, 0.3) / Math.SQRT2 / rms(lead, 0.12, 0.3)).toBeLessThan(0.9);
  });

  it('makes struck and plucked sounds short and held ones long', () => {
    for (const number of numbers) {
      const sound = GM_TONES[number];
      const { output, synth } = play(number, { hold: 6, tail: 0 });
      const early = loudest(output.subarray(0, 48_000 * 2));
      const late = rms(output, 5.5, 6);
      if (sound.sustain === 0) {
        // It fades under the held key, by 40 dB or to silence.
        expect(decibels(late / early), String(number)).toBeLessThan(-40);
      } else if (sound.tremolo === 0) {
        expect(decibels(late / early), String(number)).toBeGreaterThan(-16);
        expect(synth.sounding).toBe(1);
      }
    }
    // The shortest ones are over well before a second has passed.
    for (const number of [13, 45, 115]) {
      const { output, synth } = play(number, { hold: 2, tail: 0 });
      expect(lastSound(output), String(number)).toBeLessThan(1);
      expect(synth.sounding).toBe(0);
    }
  });

  it('gives the percussive and the effect programs a sound of their own', () => {
    // A tom falls in pitch as it starts.
    const tom = play(117, { tail: 0 }).output;
    const crossings = (from: number, to: number) => {
      let count = 0;
      for (let i = Math.round(from * 48_000) + 1; i < to * 48_000; i++)
        if (tom[i - 1] <= 0 && tom[i] > 0) count++;
      return count / (to - from);
    };
    expect(crossings(0, 0.02)).toBeGreaterThan(1.2 * crossings(0.15, 0.25));
    // Noise programs have no pitch: their brightness follows the filter and not the key.
    for (const number of [119, 122, 126]) {
      const { output } = play(number, { tail: 0 });
      expect(tone(output, hertz(GM_TONES[number].note), 1, 2), String(number)).toBeLessThan(
        0.2 * rms(output, 1, 2),
      );
    }
    // The reverse cymbal grows until the key is released.
    expect(level(119, 0.7, 0.9) - level(119, 0.1, 0.3)).toBeGreaterThan(6);
    // The telephone rings in bursts.
    const ring = play(124, { tail: 0 }).output;
    const bursts = Array.from({ length: 40 }, (_, index) =>
      rms(ring, 0.5 + index / 400, 0.5025 + index / 400),
    );
    expect(Math.min(...bursts) / Math.max(...bursts)).toBeLessThan(0.2);
  });
});
