import { afterEach, describe, expect, it, vi } from 'vitest';
import { arpeggiate } from '../../../shared/articulation.js';
import { engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import { portable } from '../portable.js';
import otava, { otavaArpeggio, otavaMonophonic } from './engine.js';
import { renderOffline } from './offline.js';
import { OTAVA_INITIAL } from './params.js';

const RATE = 48_000;
const param = (id: string) => otava.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);
const decibels = (level: number) => 20 * Math.log10(level);
const peak = (...sides: Float32Array[]) =>
  sides.reduce((max, side) => side.reduce((top, x) => Math.max(top, Math.abs(x)), max), 0);
const values = (program: string) => engineValues(otava, { program, values: {} });

afterEach(() => vi.unstubAllGlobals());

describe('Otava panel', () => {
  it('is an instrument of its own with a panel in short groups', () => {
    expect(otava).toMatchObject({ id: 'otava', label: 'Otava', order: 10 });
    expect(otava.params.length).toBeLessThanOrEqual(48);
    expect(new Set(otava.params.map(({ id }) => id)).size).toBe(otava.params.length);
    const groups = [...new Set(otava.params.map(({ group }) => group))];
    expect(groups).toEqual([
      'Osc 1',
      'Osc 2',
      'Mix',
      'Filter',
      'Filter env',
      'Amp env',
      'LFO',
      'Arp',
      'Effects',
      'Voice',
    ]);
    // The controls of a group are listed together, and no group is longer than a row of knobs.
    const order = otava.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const group of groups) {
      expect(otava.params.filter((candidate) => candidate.group === group).length).toBeLessThan(8);
    }
    for (const { id, min, max, initial, options, format } of otava.params) {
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
    expect(shown('detune', 0)).toBe('±1.2 ct');
    expect(shown('detune', 1)).toBe('±196.2 ct');
    expect(shown('pulseWidth', 0.5)).toBe('50%');
    expect(shown('osc2Semi', 7.2)).toBe('+7 st');
    expect(shown('osc2Semi', -12)).toBe('-12 st');
    expect(shown('osc2Fine', -8)).toBe('-8.0 ct');
    expect(shown('balance', 0.25)).toBe('75:25');
    expect(shown('level', -3)).toBe('-3.0 dB');
    expect(shown('envDepth', 0.5)).toBe('+4.0 oct');
    expect(shown('fAttack', 0)).toBe('0.5 ms');
    expect(shown('aDecay', 1)).toBe('12.0 s');
    expect(shown('aRelease', 0.5)).toBe('190 ms');
    expect(shown('lfoRate', 1)).toBe('20.0 Hz');
    expect(shown('lfoPitch', 0.1)).toBe('±12 ct');
    expect(shown('lfoPitch', 1)).toBe('±12.0 st');
    expect(shown('lfoFilter', 0.5)).toBe('±2.0 oct');
    expect(shown('arpGate', 55)).toBe('55%');
    expect(shown('delayFeedback', 1)).toBe('90%');
    expect(shown('glide', 0)).toBe('0.0 ms');
    expect(shown('chorusRate', 0)).toBe('0.10 Hz');
    expect(shown('osc1Wave', 0)).toBe('Super saw');
    expect(shown('filterType', 3)).toBe('HP');
    expect(shown('lfoSync', 5)).toBe('1/8T');
    expect(shown('arpOctaves', 3)).toBe('3');
    expect(shown('octave', -2)).toBe('-2');
    expect(shown('voiceMode', 2)).toBe('Legato');
  });
});

describe('Otava programs', () => {
  it('has many programs by category, and arpeggios most of all', () => {
    const { programs } = otava;
    expect(programs.length).toBeGreaterThanOrEqual(28);
    expect(new Set(programs.map(({ id }) => id)).size).toBe(programs.length);
    expect(new Set(programs.map(({ name }) => name)).size).toBe(programs.length);
    for (const { id } of programs) expect(id).toMatch(/^[a-z0-9-]+$/);
    const count = (category: string) =>
      programs.filter((program) => program.category === category).length;
    expect(new Set(programs.map(({ category }) => category))).toEqual(
      new Set(['Arp', 'Lead', 'Pad', 'Bass', 'Stab']),
    );
    expect(count('Arp')).toBeGreaterThanOrEqual(14);
    for (const category of ['Lead', 'Pad', 'Bass', 'Stab']) {
      expect(count(category)).toBeGreaterThanOrEqual(4);
    }
    // A new track plays the signature arpeggio.
    expect(programs[0]).toMatchObject({ id: 'plough-pluck', category: 'Arp' });
    expect(engineValues(otava)).toEqual(values('plough-pluck'));
  });

  it('keeps every value of every program inside the range of its control', () => {
    for (const program of otava.programs) {
      for (const [id, value] of Object.entries(program.values)) {
        const control = param(id);
        expect(control, `${program.id} ${id}`).toBeDefined();
        expect(value, `${program.id} ${id}`).toBeGreaterThanOrEqual(control.min);
        expect(value, `${program.id} ${id}`).toBeLessThanOrEqual(control.max);
        if (control.options) expect(Number.isInteger(value), `${program.id} ${id}`).toBe(true);
      }
      const all = values(program.id);
      expect(Object.keys(all)).toEqual(otava.params.map(({ id }) => id));
      for (const { id, min, max } of otava.params) {
        expect(all[id], `${program.id} ${id}`).toBeGreaterThanOrEqual(min);
        expect(all[id], `${program.id} ${id}`).toBeLessThanOrEqual(max);
        expect(all[id]).toBe(portable(program.values[id] ?? OTAVA_INITIAL[id]));
      }
    }
  });

  it('sets the arpeggiator of every Arp program and of no other', () => {
    const arps = otava.programs.filter(({ category }) => category === 'Arp');
    for (const program of otava.programs) {
      const arpeggio = otavaArpeggio(values(program.id));
      if (program.category === 'Arp') expect(arpeggio, program.id).toBeDefined();
      else expect(arpeggio, program.id).toBeUndefined();
    }
    const settings = arps.map(({ id }) => otavaArpeggio(values(id))!);
    expect(new Set(settings.map(({ direction }) => direction))).toEqual(
      new Set(['up', 'down', 'up-down', 'random']),
    );
    expect(new Set(settings.map(({ division }) => division)).size).toBeGreaterThanOrEqual(5);
    expect(new Set(settings.map(({ octaves }) => octaves)).size).toBeGreaterThanOrEqual(3);
    // No two are the same sound with another name: they differ in several controls of the
    // sound itself, apart from the arpeggiator and the level trim.
    const sound = ({ id }: { id: string }) =>
      Object.entries(values(id)).filter(([key]) => !key.startsWith('arp') && key !== 'level');
    for (const a of arps) {
      for (const b of arps) {
        if (a === b) continue;
        const other = Object.fromEntries(sound(b));
        const differing = sound(a).filter(([key, value]) => other[key] !== value);
        expect(differing.length, `${a.id} ${b.id}`).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it.each(otava.programs.map((program) => [program.name, program] as const))(
    'renders %s finite, audible and at a level that sits in a mix',
    (_, program) => {
      const settings = values(program.id);
      const root = program.category === 'Bass' ? 43 : 60;
      // Two seconds, so that the slow pads have risen
      const note = (pitch: number) => ({ start: 0.01, end: 2, pitch, velocity: 1 });
      const one = renderOffline(settings, [note(root)], 5, { bpm: 128 });
      const chord = [0, 4, 7, 11].map((interval) => note(root + interval));
      const four = renderOffline(settings, chord, 5, { bpm: 128 });
      for (const side of [one.left, one.right, four.left, four.right]) {
        expect(side.every(Number.isFinite)).toBe(true);
      }
      // One note at full velocity peaks near -12 dBFS and four notes stay clear of full scale.
      const single = decibels(peak(one.left, one.right));
      expect(single).toBeGreaterThan(-15);
      expect(single).toBeLessThan(-10);
      expect(decibels(peak(four.left, four.right))).toBeLessThan(-3);
      expect(decibels(peak(four.left, four.right))).toBeGreaterThanOrEqual(single - 1.5);
      // A soft note is still heard.
      const soft = renderOffline(settings, [{ ...note(root), velocity: 0.3 }], 2, { bpm: 128 });
      expect(decibels(peak(soft.left))).toBeGreaterThan(-45);
      expect(peak(soft.left)).toBeLessThan(peak(one.left));
    },
  );

  it('lets the tail of every program end', () => {
    for (const program of otava.programs) {
      const note = { start: 0, end: 0.5, pitch: 60, velocity: 1 };
      const { synth, left } = renderOffline(values(program.id), [note], 30, { bpm: 128 });
      expect(synth.finished, program.id).toBe(true);
      expect(peak(left.subarray(29 * RATE)), program.id).toBe(0);
    }
  });

  it('plays the first program as the host arpeggiates it', () => {
    const settings = engineValues(otava);
    const arpeggio = otavaArpeggio(settings)!;
    expect(arpeggio).toEqual({ direction: 'up', division: 16, octaves: 2, gate: 55 });
    // A bar of A minor at 138 BPM, as the transport would send it
    const ppq = 480;
    const seconds = 60 / 138 / ppq;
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
    const { left, right, synth } = renderOffline(settings, notes, 4, { bpm: 138 });
    expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
    // Every step is heard, and the line stays under -6 dBFS with its echoes.
    for (const { start } of notes) {
      const from = Math.round(start * RATE);
      expect(peak(left.subarray(from, from + 2400))).toBeGreaterThan(0.03);
    }
    expect(decibels(peak(left, right))).toBeLessThan(-6);
    expect(synth.sounding).toBeLessThanOrEqual(8);
  });
});

describe('Otava and the host', () => {
  it('maps the Arp controls to the arpeggio that the host plays', () => {
    const base = engineValues(otava);
    expect(otavaArpeggio({ ...base, arpMode: 0 })).toBeUndefined();
    expect(otavaArpeggio({ ...base, arpMode: 2, arpRate: 0, arpOctaves: 1, arpGate: 100 })).toEqual(
      {
        direction: 'down',
        division: 4,
        octaves: 1,
        gate: 100,
      },
    );
    expect(otavaArpeggio({ ...base, arpMode: 3, arpRate: 2, arpOctaves: 4, arpGate: 5 })).toEqual({
      direction: 'up-down',
      division: 12,
      octaves: 4,
      gate: 5,
    });
    expect(
      otavaArpeggio({ ...base, arpMode: 4, arpRate: 5, arpOctaves: 3, arpGate: 42.4 }),
    ).toEqual({
      direction: 'random',
      division: 32,
      octaves: 3,
      gate: 42,
      seed: 7,
    });
    expect(otavaArpeggio({ ...base, arpMode: 1, arpRate: 4 })?.division).toBe(24);
    expect(otava.arpeggio).toBe(otavaArpeggio);
  });

  it('tells the host to play one note at a time in Mono and Legato', () => {
    const base = engineValues(otava);
    expect(otavaMonophonic({ ...base, voiceMode: 0 })).toBe(false);
    expect(otavaMonophonic({ ...base, voiceMode: 1 })).toBe(true);
    expect(otavaMonophonic({ ...base, voiceMode: 2 })).toBe(true);
    expect(otava.monophonic).toBe(otavaMonophonic);
    expect(otavaMonophonic(values('north-lead'))).toBe(true);
    expect(otavaMonophonic(values('seven-sisters'))).toBe(false);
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
    const settings = engineValues(otava);

    // Without audio worklets the load fails and there is no voice.
    const old = {} as BaseAudioContext;
    await expect(otava.load(old)).rejects.toThrow();
    expect(otava.create(old, settings, 120)).toBeUndefined();

    // A load that failed can be tried again.
    const addModule = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const context = { audioWorklet: { addModule } } as unknown as BaseAudioContext;
    expect(otava.create(context, settings, 120)).toBeUndefined();
    await expect(otava.load(context)).rejects.toThrow('offline');
    expect(otava.create(context, settings, 120)).toBeUndefined();
    await Promise.all([otava.load(context), otava.load(context)]);
    await otava.load(context);
    expect(addModule).toHaveBeenCalledTimes(2);

    const voice = otava.create(context, settings, 138)!;
    const [node] = FakeNode.made;
    expect(voice.node).toBe(node);
    expect(node.name).toBe('otava');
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
      expect(name).toBe('otava');
      Processor = processor;
    });
    vi.stubGlobal('sampleRate', RATE);
    vi.stubGlobal('currentTime', 0);
    await import('./worklet.js');

    const settings = { ...engineValues(otava), delayMix: 0, chorus: 0 };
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
