import { afterEach, describe, expect, it, vi } from 'vitest';
import { arpeggiate } from '../../../shared/articulation.js';
import { engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import { portable } from '../portable.js';
import kullervo, { kullervoArpeggio, kullervoMonophonic } from './engine.js';
import { renderOffline } from './offline.js';
import { attackPosition, decayPosition, KULLERVO_INITIAL } from './params.js';
import { brightness } from './test-helpers.js';

const RATE = 48_000;
const param = (id: string) =>
  kullervo.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);
const decibels = (level: number) => 20 * Math.log10(level);
const peak = (...sides: Float32Array[]) =>
  sides.reduce((max, side) => side.reduce((top, x) => Math.max(top, Math.abs(x)), max), 0);
const values = (program: string) => engineValues(kullervo, { program, values: {} });
const correlation = (left: Float32Array, right: Float32Array) => {
  let same = 0;
  let a = 0;
  let b = 0;
  for (let i = 0; i < left.length; i++) {
    same += left[i] * right[i];
    a += left[i] * left[i];
    b += right[i] * right[i];
  }
  return same / Math.sqrt(a * b);
};
/** Quick envelopes, for the tests that count blocks */
const FAST = {
  aAttack: attackPosition(0.005),
  aRelease: decayPosition(0.05),
  fAttack: attackPosition(0.005),
};
const CATEGORIES = ['Pad', 'Brass', 'Strings', 'Sweep', 'Arp', 'Bass', 'Lead', 'Keys'];

afterEach(() => vi.unstubAllGlobals());

describe('Kullervo panel', () => {
  it('is an instrument of its own with a panel in short groups', () => {
    expect(kullervo).toMatchObject({ id: 'kullervo', label: 'Kullervo', order: 30 });
    expect(kullervo.params.length).toBeLessThanOrEqual(50);
    expect(new Set(kullervo.params.map(({ id }) => id)).size).toBe(kullervo.params.length);
    const groups = [...new Set(kullervo.params.map(({ group }) => group))];
    expect(groups).toEqual([
      'Oscillators',
      'Mix',
      'Filter',
      'Filter env',
      'Amp env',
      'LFO',
      'Voice',
      'Arp',
      'Effects',
    ]);
    // The controls of a group are listed together, and no group is longer than a row of knobs.
    const order = kullervo.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const group of groups) {
      const controls = kullervo.params.filter((candidate) => candidate.group === group);
      expect(controls.length, group).toBeLessThan(8);
      // Two controls of a group never share a label.
      expect(new Set(controls.map(({ label }) => label)).size, group).toBe(controls.length);
    }
    for (const { id, min, max, initial, options, format } of kullervo.params) {
      expect(initial, id).toBeGreaterThanOrEqual(min);
      expect(initial, id).toBeLessThanOrEqual(max);
      if (options) expect(options.length, id).toBe(max - min + 1);
      else expect(format, id).toBeTypeOf('function');
    }
  });

  it('shows the controls in real units', () => {
    expect(shown('cutoff', 0)).toBe('20.0 Hz');
    expect(shown('cutoff', 0.5)).toBe('632 Hz');
    expect(shown('cutoff', 1)).toBe('20.0 kHz');
    expect(shown('highPass', 0)).toBe('Off');
    expect(shown('highPass', 1)).toBe('2.00 kHz');
    expect(shown('drive', 0.5)).toBe('+12.0 dB');
    expect(shown('envDepth', -1)).toBe('-8.0 oct');
    expect(shown('envDepth', 0.5)).toBe('+4.0 oct');
    expect(shown('pulseWidth', 0.5)).toBe('50%');
    expect(shown('osc2Semi', 7.2)).toBe('+7 st');
    expect(shown('osc2Semi', -12)).toBe('-12 st');
    expect(shown('osc2Fine', -8)).toBe('-8.0 ct');
    expect(shown('balance', 0.25)).toBe('75:25');
    expect(shown('level', -3)).toBe('-3.0 dB');
    expect(shown('fAttack', 0)).toBe('1.0 ms');
    expect(shown('aAttack', 1)).toBe('10.0 s');
    expect(shown('fDecay', 0)).toBe('5.0 ms');
    expect(shown('aRelease', 1)).toBe('20.0 s');
    expect(shown('lfoRate', 0)).toBe('0.05 Hz');
    expect(shown('lfoRate', 1)).toBe('20.0 Hz');
    expect(shown('lfoFade', 0)).toBe('0.0 ms');
    expect(shown('lfoFade', 1)).toBe('5.00 s');
    expect(shown('lfoPitch', 0.1)).toBe('±12 ct');
    expect(shown('lfoPitch', 1)).toBe('±12.0 st');
    expect(shown('lfoPw', 1)).toBe('±45%');
    expect(shown('lfoFilter', 0.5)).toBe('±2.0 oct');
    expect(shown('detune', 0.4)).toBe('±9.6 ct');
    expect(shown('detune', 1)).toBe('±60.0 ct');
    expect(shown('glide', 0)).toBe('0.0 ms');
    expect(shown('glide', 1)).toBe('2.00 s');
    expect(shown('arpGate', 55)).toBe('55%');
    expect(shown('delayFeedback', 1)).toBe('90%');
    expect(shown('reverbTime', 0)).toBe('800 ms');
    expect(shown('reverbTime', 1)).toBe('12.0 s');
    expect(shown('osc1Wave', 1)).toBe('Pulse');
    expect(shown('lfoSync', 5)).toBe('1/8T');
    expect(shown('unison', 4)).toBe('4');
    expect(shown('arpOctaves', 3)).toBe('3');
    expect(shown('octave', -2)).toBe('-2');
    expect(shown('voiceMode', 2)).toBe('Legato');
    expect(shown('ensembleType', 2)).toBe('Ens');
    expect(shown('delayTime', 3)).toBe('1/8D');
  });
});

describe('Kullervo programs', () => {
  it('has many programs by category, and pads and brass most of all', () => {
    const { programs } = kullervo;
    expect(programs.length).toBeGreaterThanOrEqual(36);
    expect(new Set(programs.map(({ id }) => id)).size).toBe(programs.length);
    expect(new Set(programs.map(({ name }) => name)).size).toBe(programs.length);
    for (const { id, name } of programs) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      // The name fits the program list of the rack.
      expect(name.length, name).toBeLessThanOrEqual(16);
    }
    const count = (category: string) =>
      programs.filter((program) => program.category === category).length;
    // The programs of a category are listed together, in this order.
    const order = programs.map(({ category }) => category);
    expect(order.filter((category, i) => category !== order[i - 1])).toEqual(CATEGORIES);
    expect(count('Pad')).toBeGreaterThanOrEqual(12);
    expect(count('Brass')).toBeGreaterThanOrEqual(6);
    expect(count('Strings')).toBeGreaterThanOrEqual(15);
    expect(count('Sweep')).toBeGreaterThanOrEqual(8);
    expect(count('Arp')).toBeGreaterThanOrEqual(20);
    for (const category of CATEGORIES) expect(count(category), category).toBeGreaterThanOrEqual(5);
    // A new track plays the signature pad.
    expect(programs[0]).toMatchObject({ id: 'kullervo-dawn', category: 'Pad' });
    expect(engineValues(kullervo)).toEqual(values('kullervo-dawn'));
  });

  it('keeps every value of every program inside the range of its control', () => {
    for (const program of kullervo.programs) {
      for (const [id, value] of Object.entries(program.values)) {
        const control = param(id);
        expect(control, `${program.id} ${id}`).toBeDefined();
        expect(value, `${program.id} ${id}`).toBeGreaterThanOrEqual(control.min);
        expect(value, `${program.id} ${id}`).toBeLessThanOrEqual(control.max);
        if (control.options) expect(Number.isInteger(value), `${program.id} ${id}`).toBe(true);
      }
      const all = values(program.id);
      expect(Object.keys(all)).toEqual(kullervo.params.map(({ id }) => id));
      for (const { id, min, max } of kullervo.params) {
        expect(all[id], `${program.id} ${id}`).toBeGreaterThanOrEqual(min);
        expect(all[id], `${program.id} ${id}`).toBeLessThanOrEqual(max);
        expect(all[id]).toBe(portable(program.values[id] ?? KULLERVO_INITIAL[id]));
      }
    }
  });

  it('sets the arpeggiator of every Arp program and of no other', () => {
    const arps = kullervo.programs.filter(({ category }) => category === 'Arp');
    for (const program of kullervo.programs) {
      const arpeggio = kullervoArpeggio(values(program.id));
      if (program.category === 'Arp') expect(arpeggio, program.id).toBeDefined();
      else expect(arpeggio, program.id).toBeUndefined();
    }
    const settings = arps.map(({ id }) => kullervoArpeggio(values(id))!);
    expect(new Set(settings.map(({ direction }) => direction))).toEqual(
      new Set(['up', 'down', 'up-down', 'random']),
    );
    // Every rate from quarter notes to thirty-seconds and every range of octaves is in use.
    expect(new Set(settings.map(({ division }) => division))).toEqual(
      new Set([4, 8, 12, 16, 24, 32]),
    );
    expect(new Set(settings.map(({ octaves }) => octaves))).toEqual(new Set([1, 2, 3, 4]));
    expect(new Set(settings.map(({ gate }) => gate)).size).toBeGreaterThanOrEqual(6);
  });

  it.each(
    kullervo.programs
      .filter(({ category }) => category === 'Arp')
      .map((program) => [program.name, program] as const),
  )('plays the line of %s with its echoes under -6 dBFS', (_, program) => {
    const settings = values(program.id);
    // Two bars of A minor at 110 BPM, as the transport would send them
    const ppq = 480;
    const seconds = 60 / 110 / ppq;
    const held = [57, 60, 64].map((pitch) => ({
      pitch,
      tick: 0,
      duration: 8 * ppq,
      velocity: 110,
    }));
    const range = { start: 0, end: 8 * ppq };
    const notes = [...arpeggiate(held, ppq, range, kullervoArpeggio(settings)!)].map(
      ({ tick, duration, pitch, velocity }) => ({
        start: 0.1 + tick * seconds,
        end: 0.1 + (tick + duration) * seconds,
        pitch,
        velocity: velocity / 127,
      }),
    );
    const { left, right } = renderOffline(settings, notes, 8 * ppq * seconds, { bpm: 110 });
    expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
    const line = decibels(peak(left, right));
    expect(line).toBeLessThan(-6);
    expect(line).toBeGreaterThan(-16);
  });

  it('plays basses and leads one note at a time and the rest in chords', () => {
    for (const program of kullervo.programs) {
      const mono = program.category === 'Bass' || program.category === 'Lead';
      expect(kullervoMonophonic(values(program.id)), program.id).toBe(mono);
    }
  });

  it('has plain analog strings: two saws through the filter with no effect', () => {
    expect(values('raw-saw-strings')).toMatchObject({
      osc1Wave: 0,
      osc2Wave: 0,
      osc2Semi: 0,
      unison: 1,
      ensemble: 0,
      delayMix: 0,
      reverb: 0,
    });
    // A string machine is the opposite: all of its sound comes through the ensemble.
    expect(values('ensemble-74')).toMatchObject({ ensembleType: 2, ensemble: 1 });
  });

  it.each(
    kullervo.programs
      .filter(({ category }) => category === 'Sweep')
      .map((program) => [program.name, program] as const),
  )('moves the filter of %s while its note is held', (_, program) => {
    const note = { start: 0.01, end: 12, pitch: 60, velocity: 1 };
    const { left } = renderOffline(values(program.id), [note], 12);
    const tone: number[] = [];
    for (let from = 0.5; from < 11.5; from += 0.25) tone.push(brightness(left, from, from + 0.25));
    expect(Math.max(...tone) / Math.min(...tone)).toBeGreaterThan(2);
  });

  it('holds the tone of plain strings still, unlike a sweep', () => {
    const note = { start: 0.01, end: 12, pitch: 60, velocity: 1 };
    const { left } = renderOffline(values('raw-saw-strings'), [note], 12);
    const tone: number[] = [];
    for (let from = 1; from < 11; from += 1) tone.push(brightness(left, from, from + 1));
    expect(Math.max(...tone) / Math.min(...tone)).toBeLessThan(1.3);
  });

  it('has no two programs that are the same sound with another name', () => {
    // They differ in several controls of the sound itself, apart from the arpeggiator and the
    // level trim.
    const sound = ({ id }: { id: string }) =>
      Object.entries(values(id)).filter(([key]) => !key.startsWith('arp') && key !== 'level');
    for (const a of kullervo.programs) {
      for (const b of kullervo.programs) {
        if (a === b) continue;
        const other = Object.fromEntries(sound(b));
        const differing = sound(a).filter(([key, value]) => other[key] !== value);
        expect(differing.length, `${a.id} ${b.id}`).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it.each(kullervo.programs.map((program) => [program.name, program] as const))(
    'renders %s finite, audible and at a level that sits in a mix',
    (_, program) => {
      const settings = values(program.id);
      const root = program.category === 'Bass' ? 43 : 60;
      // Four seconds, so that the slowest pads and swells have risen
      const note = (pitch: number) => ({ start: 0.01, end: 4, pitch, velocity: 1 });
      const one = renderOffline(settings, [note(root)], 8);
      const chord = [0, 4, 7, 11].map((interval) => note(root + interval));
      const four = renderOffline(settings, chord, 8);
      for (const side of [one.left, one.right, four.left, four.right]) {
        expect(side.every(Number.isFinite)).toBe(true);
      }
      // One note at full velocity peaks near -12 dBFS and four notes stay clear of full scale.
      // The keys whose four notes strike together sit a little lower to leave that room.
      const single = decibels(peak(one.left, one.right));
      expect(single).toBeGreaterThan(-15.5);
      expect(single).toBeLessThan(-11);
      expect(decibels(peak(four.left, four.right))).toBeLessThan(-3);
      expect(decibels(peak(four.left, four.right))).toBeGreaterThanOrEqual(single - 1.5);
      // A soft note is still heard, and is softer.
      const soft = renderOffline(settings, [{ ...note(root), velocity: 0.3 }], 5);
      expect(decibels(peak(soft.left, soft.right))).toBeGreaterThan(-45);
      expect(peak(soft.left, soft.right)).toBeLessThan(peak(one.left, one.right));
    },
  );

  it.each(kullervo.programs.map((program) => [program.name, program] as const))(
    'lets the tail of %s end',
    (_, program) => {
      const note = { start: 0, end: 0.5, pitch: 60, velocity: 1 };
      const { synth, left, right } = renderOffline(values(program.id), [note], 24);
      expect(synth.finished).toBe(true);
      expect(peak(left.subarray(23 * RATE), right.subarray(23 * RATE))).toBe(0);
    },
  );

  it('plays the first program as a wide pad that rises slowly and rings on', () => {
    const settings = engineValues(kullervo);
    expect(kullervoArpeggio(settings)).toBeUndefined();
    expect(settings).toMatchObject({ unison: 2, ensembleType: 2 });
    // A chord of six notes held for four seconds
    const chord = [48, 55, 60, 64, 67, 72].map((pitch) => ({
      start: 0.01,
      end: 4,
      pitch,
      velocity: 0.8,
    }));
    const { left, right, synth } = renderOffline(settings, chord, 9);
    expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
    const window = (from: number, to: number) =>
      peak(left.subarray(from * RATE, to * RATE), right.subarray(from * RATE, to * RATE));
    // It swells: the first tenth of a second is far under the second second.
    expect(window(0, 0.1)).toBeLessThan(0.4 * window(1, 2));
    expect(decibels(window(0, 9))).toBeLessThan(-1);
    expect(decibels(window(0, 9))).toBeGreaterThan(-9);
    // The two sides are different signals.
    expect(correlation(left.subarray(RATE, 4 * RATE), right.subarray(RATE, 4 * RATE))).toBeLessThan(
      0.6,
    );
    // Two seconds after the keys are up it still sounds, from its release and its reverb.
    expect(decibels(window(6, 6.5))).toBeGreaterThan(-50);
    expect(window(6, 6.5)).toBeLessThan(0.5 * window(3, 4));
    expect(synth.sounding).toBe(6);
  });

  it('plays an Arp program as the host arpeggiates it', () => {
    const settings = values('hollow-pulse');
    const arpeggio = kullervoArpeggio(settings)!;
    expect(arpeggio).toEqual({ direction: 'up', division: 16, octaves: 2, gate: 55 });
    // A bar of A minor at 110 BPM, as the transport would send it
    const ppq = 480;
    const seconds = 60 / 110 / ppq;
    const held = [57, 60, 64].map((pitch) => ({
      pitch,
      tick: 0,
      duration: 4 * ppq,
      velocity: 110,
    }));
    const steps = [...arpeggiate(held, ppq, { start: 0, end: 4 * ppq }, arpeggio)];
    expect(steps.map(({ pitch }) => pitch).slice(0, 7)).toEqual([57, 60, 64, 69, 72, 76, 57]);
    const notes = steps.map(({ tick, duration, pitch, velocity }) => ({
      start: 0.1 + tick * seconds,
      end: 0.1 + (tick + duration) * seconds,
      pitch,
      velocity: velocity / 127,
    }));
    const { left, right, synth } = renderOffline(settings, notes, 4, { bpm: 110 });
    expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
    // Every step is heard, and the line stays under -6 dBFS with its echoes.
    for (const { start } of notes) {
      const from = Math.round(start * RATE);
      expect(
        peak(left.subarray(from, from + 2400), right.subarray(from, from + 2400)),
      ).toBeGreaterThan(0.02);
    }
    expect(decibels(peak(left, right))).toBeLessThan(-6);
    expect(synth.sounding).toBeLessThanOrEqual(8);
  });
});

describe('Kullervo and the host', () => {
  it('maps the Arp controls to the arpeggio that the host plays', () => {
    const base = engineValues(kullervo);
    expect(kullervoArpeggio({ ...base, arpMode: 0 })).toBeUndefined();
    expect(
      kullervoArpeggio({ ...base, arpMode: 2, arpRate: 0, arpOctaves: 1, arpGate: 100 }),
    ).toEqual({
      direction: 'down',
      division: 4,
      octaves: 1,
      gate: 100,
    });
    expect(
      kullervoArpeggio({ ...base, arpMode: 3, arpRate: 2, arpOctaves: 4, arpGate: 5 }),
    ).toEqual({
      direction: 'up-down',
      division: 12,
      octaves: 4,
      gate: 5,
    });
    expect(
      kullervoArpeggio({ ...base, arpMode: 4, arpRate: 5, arpOctaves: 3, arpGate: 42.4 }),
    ).toEqual({
      direction: 'random',
      division: 32,
      octaves: 3,
      gate: 42,
      seed: 11,
    });
    expect(kullervoArpeggio({ ...base, arpMode: 1, arpRate: 4 })?.division).toBe(24);
    expect(kullervo.arpeggio).toBe(kullervoArpeggio);
  });

  it('tells the host to play one note at a time in Mono and Legato', () => {
    const base = engineValues(kullervo);
    expect(kullervoMonophonic({ ...base, voiceMode: 0 })).toBe(false);
    expect(kullervoMonophonic({ ...base, voiceMode: 1 })).toBe(true);
    expect(kullervoMonophonic({ ...base, voiceMode: 2 })).toBe(true);
    expect(kullervo.monophonic).toBe(kullervoMonophonic);
    expect(kullervoMonophonic(values('solar-glide'))).toBe(true);
    expect(kullervoMonophonic(values('ladder-bass'))).toBe(true);
    expect(kullervoMonophonic(values('kullervo-dawn'))).toBe(false);
  });

  it('loads its worklet once for a context and sends notes and controls to it', async () => {
    class FakeNode {
      static made: FakeNode[] = [];
      readonly port = {
        postMessage: vi.fn(),
        onmessage: null as ((event: unknown) => void) | null,
      };
      constructor(
        readonly context: unknown,
        readonly name: string,
        readonly options: AudioWorkletNodeOptions,
      ) {
        FakeNode.made.push(this);
      }
    }
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    const settings = engineValues(kullervo);

    // Without audio worklets the load fails and there is no voice.
    const old = {} as BaseAudioContext;
    await expect(kullervo.load(old)).rejects.toThrow();
    expect(kullervo.create(old, settings, 120)).toBeUndefined();

    // A load that failed can be tried again.
    const addModule = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const context = { audioWorklet: { addModule } } as unknown as BaseAudioContext;
    expect(kullervo.create(context, settings, 120)).toBeUndefined();
    await expect(kullervo.load(context)).rejects.toThrow('offline');
    expect(kullervo.create(context, settings, 120)).toBeUndefined();
    await Promise.all([kullervo.load(context), kullervo.load(context)]);
    await kullervo.load(context);
    expect(addModule).toHaveBeenCalledTimes(2);

    const voice = kullervo.create(context, settings, 138)!;
    const [node] = FakeNode.made;
    expect(voice.node).toBe(node);
    expect(node.name).toBe('kullervo');
    expect(node.options).toMatchObject({
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { values: settings, bpm: 138 },
    });
    const sent = () => node.port.postMessage.mock.calls.map(([message]) => message);
    voice.add({ start: 1, end: 2, pitch: 60, velocity: 0.5 });
    voice.add({ start: 2, end: 3, pitch: 64, velocity: 1, slideFrom: 60 });
    voice.set({ ...settings, cutoff: 1 });
    voice.clear();
    voice.silence();
    expect(sent()).toEqual([
      { type: 'notes', notes: [{ start: 1, end: 2, pitch: 60, velocity: 0.5 }] },
      { type: 'notes', notes: [{ start: 2, end: 3, pitch: 64, velocity: 1, slideFrom: 60 }] },
      { type: 'set', values: { ...settings, cutoff: 1 } },
      { type: 'clear' },
      { type: 'silence' },
    ]);
    const ended = vi.fn();
    voice.finish(ended);
    expect(sent().at(-1)).toEqual({ type: 'finish' });
    expect(ended).not.toHaveBeenCalled();
    node.port.onmessage?.({ data: 'ended' });
    expect(ended).toHaveBeenCalledTimes(1);
    voice.stop();
    expect(sent().slice(-2)).toEqual([{ type: 'silence' }, { type: 'finish' }]);
  });

  it('renders on the audio thread and ends its processor after the tail', async () => {
    let Processor!: new (options: unknown) => {
      port: {
        onmessage: (event: { data: unknown }) => void;
        postMessage: ReturnType<typeof vi.fn>;
      };
      process(inputs: unknown, outputs: Float32Array[][]): boolean;
    };
    vi.stubGlobal(
      'AudioWorkletProcessor',
      class {
        readonly port = { onmessage: null, postMessage: vi.fn() };
      },
    );
    vi.stubGlobal('registerProcessor', (name: string, processor: typeof Processor) => {
      expect(name).toBe('kullervo');
      Processor = processor;
    });
    vi.stubGlobal('sampleRate', RATE);
    vi.stubGlobal('currentTime', 0);
    await import('./worklet.js');

    const settings = { ...engineValues(kullervo), ...FAST, delayMix: 0, ensemble: 0, reverb: 0 };
    const processor = new Processor({ processorOptions: { values: settings, bpm: 138 } });
    const send = (data: unknown) => processor.port.onmessage({ data });
    let frame = 0;
    const block = () => {
      const output = [new Float32Array(128), new Float32Array(128)];
      vi.stubGlobal('currentTime', frame / RATE);
      frame += 128;
      return { alive: processor.process([], [output]), output };
    };
    expect(peak(...block().output)).toBe(0);
    send({ type: 'notes', notes: [{ start: 0.01, end: 0.1, pitch: 60, velocity: 1 }] });
    let loudest = 0;
    for (let i = 0; i < 20; i++) {
      const { alive, output } = block();
      expect(alive).toBe(true);
      loudest = Math.max(loudest, peak(...output));
    }
    expect(loudest).toBeGreaterThan(0.05);

    // Finish lets the release end. Then the processor says so once and stops.
    send({ type: 'finish' });
    expect(block().alive).toBe(true);
    let blocks = 0;
    while (block().alive) expect(++blocks).toBeLessThan(2000);
    expect(blocks).toBeGreaterThan(10);
    expect(processor.port.postMessage.mock.calls).toEqual([['ended']]);

    // Silence cuts a held note, and a processor with one output channel still runs.
    const cut = new Processor({ processorOptions: { values: settings, bpm: 138 } });
    cut.port.onmessage({
      data: { type: 'notes', notes: [{ start: 0, end: 60, pitch: 60, velocity: 1 }] },
    });
    cut.port.onmessage({ data: { type: 'set', values: { cutoff: 1 } } });
    const mono = [new Float32Array(128)];
    expect(cut.process([], [mono])).toBe(true);
    expect(peak(mono[0])).toBeGreaterThan(0);
    cut.port.onmessage({ data: { type: 'silence' } });
    cut.port.onmessage({ data: { type: 'finish' } });
    for (let i = 0; i < 4; i++) cut.process([], [mono]);
    expect(peak(mono[0])).toBe(0);
    expect(cut.process([], [mono])).toBe(false);
    cut.port.onmessage({ data: { type: 'clear' } });
  });
});
