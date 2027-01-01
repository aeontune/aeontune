import { describe, expect, it, vi } from 'vitest';
import { GM_KIT_ID, GM_PERCUSSION_FIRST, GM_PERCUSSION_LAST } from '../shared/general-midi.js';
import {
  decodeKit,
  drumRows,
  drumSound,
  hasTwoVersions,
  isHat,
  isKitId,
  KITS,
  shapeSample,
  trackKit,
  voices,
} from './drum-kit.js';
import type { Kit } from './drum-kit.js';
import { randomSteps } from './drum-steps.js';
import { PEAK } from './drum-synth/dsp.js';
import { isSynthKit, renderDrum, SYNTH_KITS } from './drum-synth/index.js';
import { rms } from './drum-synth/spectrum.js';
import { loadKalevaWasm } from './engines/kaleva/wasm.js';
import { chooseSignalModel } from './engines/signal-model.js';
import { decodeWav } from '../tools/audio-file.js';

const SAMPLED: readonly Kit[] = ['tr-808', 'tr-909'];
const synthesised = KITS.filter((kit) => !SAMPLED.includes(kit));
const kitVoices = (kit: Kit) => voices.filter(({ levels }) => levels[kit] !== undefined);

/** Enough of a Web Audio context to build buffers in Node */
function fakeContext(sampleRate: number) {
  const created: { length: number; sampleRate: number; data: Float32Array }[] = [];
  const context = {
    sampleRate,
    createBuffer(channels: number, length: number, rate: number) {
      expect(channels).toBe(1);
      const data = new Float32Array(length);
      created.push({ length, sampleRate: rate, data });
      return { length, sampleRate: rate, duration: length / rate, getChannelData: () => data };
    },
  };
  return { context: context as unknown as BaseAudioContext, created };
}

describe('drum machines', () => {
  it('lists the sampled kits first and stores each kit as a lower-case sound', () => {
    expect(KITS).toEqual([
      'tr-808',
      'tr-909',
      'cr-78',
      'tr-606',
      'chip',
      'sid',
      'hex',
      'kohina',
      'gm',
    ]);
    expect(KITS).toContain(GM_KIT_ID);
    for (const kit of KITS) {
      expect(kit).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(isKitId(kit)).toBe(true);
      expect(trackKit({ presetId: kit })).toBe(kit);
    }
    expect(new Set(KITS).size).toBe(KITS.length);
    expect(isKitId('CR-78')).toBe(false);
    expect(isKitId('Mielikki')).toBe(false);
    expect(isKitId('cr78')).toBe(false);
    expect(isKitId(null)).toBe(false);
    expect(trackKit({ presetId: 'unknown' })).toBe('tr-808');
    expect(trackKit({ presetId: null })).toBe('tr-808');
    // Every kit that has no recordings has a synthesiser, and no other kit does
    expect(synthesised).toEqual(Object.keys(SYNTH_KITS));
    for (const kit of SAMPLED) expect(isSynthKit(kit)).toBe(false);
  });

  it('keeps Tuoni and Kaleva as they were', () => {
    const table = (kit: Kit) =>
      kitVoices(kit).map(({ id, name, pitches, levels }) => [id, name, pitches, levels[kit]]);
    expect(table('tr-808')).toEqual([
      ['BD', 'Kick', [36, 35], 0.48],
      ['SD', 'Snare', [38, 40], 0.82],
      ['CP', 'Clap', [39], 0.64],
      ['CH', 'Closed hi-hat', [42, 44], 0.72],
      ['OH', 'Open hi-hat', [46], 0.25],
      ['RS', 'Rim', [37], 0.48],
      ['LT', 'Low tom', [41, 43], 0.43],
      ['MT', 'Mid tom', [45, 47], 0.46],
      ['HT', 'High tom', [48, 50], 0.44],
      ['CY', 'Crash', [49, 57], 0.34],
      ['CB', 'Cowbell', [56], 0.38],
      ['HC', 'High conga', [62], 0.41],
      ['MC', 'Mid conga', [63], 0.5],
      ['LC', 'Low conga', [64], 0.36],
      ['MA', 'Maracas', [70], 0.37],
      ['CL', 'Claves', [75], 0.44],
    ]);
    expect(table('tr-909')).toEqual([
      ['BD', 'Kick', [36, 35], 1.32],
      ['SD', 'Snare', [38, 40], 0.9],
      ['CP', 'Clap', [39], 0.92],
      ['CH', 'Closed hi-hat', [42, 44], 0.92],
      ['OH', 'Open hi-hat', [46], 1.14],
      ['RS', 'Rim', [37], 0.55],
      ['LT', 'Low tom', [41, 43], 0.95],
      ['MT', 'Mid tom', [45, 47], 0.94],
      ['HT', 'High tom', [48, 50], 0.92],
      ['CY', 'Crash', [49, 57], 1.62],
      ['RD', 'Ride', [51, 53, 59], 2.2],
    ]);
    expect([...drumRows('tr-808', [{ pitch: 60 }, { pitch: 81 }])].slice(16)).toEqual([
      [60, 'High bongo'],
      [81, 'Open triangle'],
    ]);
    // Pitches that had no sound of their own before still name themselves
    for (const pitch of [54, 60, 61, 73, 74, 80, 81]) expect(drumSound(pitch)).toBe(pitch);
    expect(drumSound(35)).toBe(36);
    expect(drumSound(44)).toBe(42);
  });

  it('gives every sound its own General MIDI pitches', () => {
    const pitches = voices.flatMap((voice) => voice.pitches);
    expect(new Set(pitches).size).toBe(pitches.length);
    expect(new Set(voices.map(({ id }) => id)).size).toBe(voices.length);
    for (const pitch of pitches) {
      expect(pitch).toBeGreaterThanOrEqual(35);
      expect(pitch).toBeLessThanOrEqual(81);
    }
    const pitch = (id: string) => voices.find((voice) => voice.id === id)?.pitches[0];
    expect(['TB', 'HB', 'LB', 'LC', 'GU', 'MA', 'CB', 'CL'].map(pitch)).toEqual([
      54, 60, 61, 64, 73, 70, 56, 75,
    ]);
  });

  it.each(synthesised)('has a sound and a level for every row of %s', (kit) => {
    const sounds = kitVoices(kit);
    expect(sounds.map(({ id }) => id).sort()).toEqual(Object.keys(SYNTH_KITS[kit]).sort());
    for (const { id, levels } of sounds) {
      const level = levels[kit]!;
      expect(level).toBeGreaterThan(0.1);
      expect(level).toBeLessThan(0.7);
      // As loud at its loudest as the same kind of sound of the recorded kits, within a few dB
      const samples = renderDrum(kit, id, 48000);
      let loudest = 0;
      for (let start = 0; start + 2400 <= samples.length; start += 240)
        loudest = Math.max(loudest, rms(samples, start, start + 2400));
      expect(level * loudest).toBeGreaterThan(0.035);
      expect(level * loudest).toBeLessThan(0.21);
      expect(level * PEAK).toBeLessThan(0.62);
    }
  });

  it.each(synthesised)('shows %s in the step editor with the usual first rows', (kit) => {
    const rows = [...drumRows(kit, [])];
    expect(rows).toHaveLength(Object.keys(SYNTH_KITS[kit]).length);
    const names = rows.map(([, name]) => name);
    expect(names.slice(0, 2)).toEqual(['Kick', 'Snare']);
    expect(names.indexOf('Closed hi-hat')).toBeLessThanOrEqual(3);
    expect(names.indexOf('Open hi-hat')).toBe(names.indexOf('Closed hi-hat') + 1);
    const pitches = rows.map(([pitch]) => pitch);
    expect(new Set(pitches).size).toBe(pitches.length);
    // The pitches that the random drum bar writes its typical parts for
    for (const pitch of [36, 38, 42, 46]) {
      expect(pitches).toContain(pitch);
      expect(randomSteps(pitch, () => 0.5).length).toBeGreaterThan(0);
    }
    // Notes of sounds that the kit lacks keep their rows below
    const extra = [...drumRows(kit, [{ pitch: 36 }, { pitch: 58 }, { pitch: 79 }, { pitch: 90 }])];
    expect(extra.slice(rows.length)).toEqual(
      kit === 'gm'
        ? [[90, 'Note 90']]
        : [
            [58, 'Vibraslap'],
            [79, 'Open cuíca'],
            [90, 'Note 90'],
          ],
    );
  });

  it('has a sound in the GM kit for every key of the General MIDI percussion map', async () => {
    const { context } = fakeContext(48000);
    const samples = await decodeKit('gm', context);
    const keys = Array.from(
      { length: GM_PERCUSSION_LAST - GM_PERCUSSION_FIRST + 1 },
      (_, index) => GM_PERCUSSION_FIRST + index,
    );
    expect([GM_PERCUSSION_FIRST, GM_PERCUSSION_LAST]).toEqual([35, 81]);
    expect([...samples.keys()].sort((a, b) => a - b)).toEqual(keys);
    for (const key of keys) {
      expect(drumRows('gm', []).has(drumSound(key)), `key ${key}`).toBe(true);
      expect(samples.get(key)!.buffer.length).toBeGreaterThan(0);
    }
    // No other kit has all of them.
    for (const kit of KITS.filter((other) => other !== 'gm')) {
      expect(kitVoices(kit).flatMap(({ pitches }) => pitches).length).toBeLessThan(keys.length);
    }
    // The drum set comes first, and the rows carry the names of General MIDI where they differ.
    const rows = [...drumRows('gm', [])];
    expect(rows).toHaveLength(38);
    expect(rows.slice(0, 12)).toEqual([
      [36, 'Kick'],
      [38, 'Snare'],
      [39, 'Clap'],
      [42, 'Closed hi-hat'],
      [46, 'Open hi-hat'],
      [37, 'Rim'],
      [41, 'Low tom'],
      [45, 'Mid tom'],
      [48, 'High tom'],
      [49, 'Crash'],
      [51, 'Ride'],
      [56, 'Cowbell'],
    ]);
    const names = new Map(rows);
    expect(names.get(62)).toBe('Mute high conga');
    expect(names.get(63)).toBe('Open high conga');
    expect(names.get(73)).toBe('Short güiro');
    expect(names.get(74)).toBe('Long güiro');
    expect(names.get(80)).toBe('Mute triangle');
    expect(names.get(81)).toBe('Open triangle');
    // The other kits keep their names for the same keys.
    expect(new Map(drumRows('tr-808', [])).get(63)).toBe('Mid conga');
    expect(new Map(drumRows('cr-78', [])).get(81)).toBe('Metallic beat');
    // Sounds that the kit borrows are the samples of the machine they come from.
    expect(renderDrum('gm', 'BD', 48000)).toEqual(renderDrum('hex', 'BD', 48000));
    expect(renderDrum('gm', 'CH', 48000)).toEqual(renderDrum('tr-606', 'CH', 48000));
    expect(renderDrum('gm', 'LC', 48000)).toEqual(renderDrum('cr-78', 'LC', 48000));
    expect(renderDrum('gm', 'MB', 48000)).not.toEqual(renderDrum('cr-78', 'MB', 48000));
  });

  it('names the rows of Mielikki', () => {
    expect([...drumRows('cr-78', [])]).toEqual([
      [36, 'Kick'],
      [38, 'Snare'],
      [42, 'Closed hi-hat'],
      [46, 'Open hi-hat'],
      [37, 'Rim'],
      [49, 'Crash'],
      [56, 'Cowbell'],
      [60, 'High bongo'],
      [61, 'Low bongo'],
      [64, 'Low conga'],
      [70, 'Maracas'],
      [75, 'Claves'],
      [54, 'Tambourine'],
      [73, 'Güiro'],
      [81, 'Metallic beat'],
    ]);
    expect([...drumRows('tr-606', [])].map(([pitch]) => pitch)).toEqual([
      36, 38, 42, 46, 41, 48, 49,
    ]);
  });

  it.each(synthesised)('renders %s into buffers at the rate of the context', async (kit) => {
    for (const sampleRate of [44100, 48000]) {
      const { context, created } = fakeContext(sampleRate);
      const samples = await decodeKit(kit, context);
      const sounds = kitVoices(kit);
      expect(created).toHaveLength(sounds.length);
      expect([...samples.keys()].sort()).toEqual(sounds.flatMap(({ pitches }) => pitches).sort());
      for (const { id, pitches, levels } of sounds) {
        const rendered = renderDrum(kit, id, sampleRate);
        for (const pitch of pitches) {
          const sample = samples.get(pitch)!;
          expect(sample.level).toBe(levels[kit]);
          expect(sample.buffer).toBe(samples.get(pitches[0])!.buffer);
          expect(sample.buffer.sampleRate).toBe(sampleRate);
          expect(sample.buffer.length).toBe(rendered.length);
          expect(sample.buffer.getChannelData(0)).toEqual(rendered);
        }
      }
      // A closed and an open hat that choke each other, with the pedal hat as the closed one
      for (const pitch of [42, 44, 46]) {
        expect(isHat(pitch)).toBe(true);
        expect(samples.has(pitch)).toBe(true);
      }
      expect(samples.get(44)!.buffer).toBe(samples.get(42)!.buffer);
      expect(samples.get(46)!.buffer.length).toBeGreaterThan(samples.get(42)!.buffer.length);
    }
  });

  it('shapes a sound for one track and leaves the kit as it is', async () => {
    const { context, created } = fakeContext(48000);
    const kit = await decodeKit('hex', context);
    const kick = kit.get(36)!;
    const before = kick.buffer.getChannelData(0).slice();
    // Without a turned control it is the very sound of the kit.
    expect(shapeSample(context, 'hex', 36, kick, undefined)).toBe(kick);
    expect(shapeSample(context, 'hex', 36, kick, {})).toBe(kick);
    expect(shapeSample(context, 'hex', 36, kick, { tune: 0, length: 1 })).toBe(kick);
    const count = created.length;
    const long = shapeSample(context, 'hex', 36, kick, { length: 2 });
    expect(long.level).toBe(kick.level);
    expect(long.buffer.length).toBeGreaterThan(kick.buffer.length * 1.5);
    expect(long.buffer.sampleRate).toBe(48000);
    // The next hit, also on the other key of the kick, takes the buffer that is there.
    expect(shapeSample(context, 'hex', 35, kit.get(35)!, { length: 2 }).buffer).toBe(long.buffer);
    expect(created).toHaveLength(count + 1);
    // A knob that turns for long does not fill the memory.
    for (let step = 0; step < 40; step++)
      shapeSample(context, 'hex', 36, kick, { tune: step / 10 + 0.1 });
    expect(shapeSample(context, 'hex', 36, kick, { length: 2 }).buffer).not.toBe(long.buffer);
    expect(kick.buffer.getChannelData(0)).toEqual(before);
  });

  it('shapes Kaleva in the version that is chosen, and the recording alone in none', async () => {
    const { context } = fakeContext(44_100);
    const decode = async (bytes: ArrayBuffer) => {
      const [samples] = decodeWav(new Uint8Array(bytes)).channels;
      const buffer = context.createBuffer(1, samples.length, 44_100);
      buffer.getChannelData(0).set(samples);
      return buffer;
    };
    const kit = await decodeKit('tr-909', Object.assign(context, { decodeAudioData: decode }));
    const kick = kit.get(36)!;
    const inRust = vi.spyOn(loadKalevaWasm(), 'reshape');
    const shape = { tune: 4, body: 3 };
    try {
      chooseSignalModel('wasm');
      const rust = shapeSample(context, 'tr-909', 36, kick, shape).buffer;
      expect(inRust).toHaveBeenCalledTimes(1);
      expect(shapeSample(context, 'tr-909', 36, kick, shape).buffer).toBe(rust);
      chooseSignalModel('ts');
      const typescript = shapeSample(context, 'tr-909', 36, kick, shape).buffer;
      expect(inRust).toHaveBeenCalledTimes(1);
      expect(typescript).not.toBe(rust);
      expect(typescript.length).toBe(rust.length);
    } finally {
      chooseSignalModel('wasm');
      inRust.mockRestore();
    }
    expect(hasTwoVersions('tr-909', { 36: shape })).toBe(true);
    expect(hasTwoVersions('tr-909', { 36: { tune: 0 } })).toBe(false);
    expect(hasTwoVersions('tr-909', undefined)).toBe(false);
    expect(hasTwoVersions('tr-808', { 36: shape })).toBe(false);
  });
});
