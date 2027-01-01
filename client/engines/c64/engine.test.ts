import { afterEach, describe, expect, it, vi } from 'vitest';
import { monophonic } from '../../../shared/articulation.js';
import { engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import { portable } from '../portable.js';
import { groupColumns, panelGroups } from '../../rack/patch.js';
import c64, { c64Monophonic } from './engine.js';
import { renderOffline } from './offline.js';
import { C64_INITIAL, MODES } from './params.js';
import { WAVE_TABLES } from './tables.js';

const RATE = 48_000;
const param = (id: string) => c64.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);
const decibels = (level: number) => 20 * Math.log10(level);
const peak = (...sides: Float32Array[]) =>
  sides.reduce((max, side) => side.reduce((top, x) => Math.max(top, Math.abs(x)), max), 0);
const values = (program: string) => engineValues(c64, { program, values: {} });

afterEach(() => vi.unstubAllGlobals());

describe('Ahjo Kantele panel', () => {
  it('is an instrument of its own, after the three synths', () => {
    expect(c64).toMatchObject({ id: 'c64', label: 'Ahjo Kantele', order: 35 });
    expect(c64.arpeggio).toBeUndefined();
    expect(new Set(c64.params.map(({ id }) => id)).size).toBe(c64.params.length);
  });

  it('has the controls that SID synths are known for, in short groups', () => {
    const groups = [...new Set(c64.params.map(({ group }) => group))];
    expect(groups).toEqual([
      'Osc 1',
      'Env 1',
      'Osc 2',
      'Env 2',
      'Osc 3',
      'Env 3',
      'Filter',
      'Vibrato',
      'PWM',
      'LFO',
      'Pitch',
      'Table',
      'Voice',
      'Chip',
    ]);
    // The controls of a group are listed together, and no group needs more than two rows.
    const order = c64.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const { group, params } of panelGroups(c64.params)) {
      expect(params.length, group).toBeLessThanOrEqual(8);
      expect(groupColumns(params), group).toBeLessThanOrEqual(5);
    }
    expect(c64.params.length).toBe(69);
    // Every oscillator has the same controls, and its envelope is the four rates of the chip.
    for (const n of [1, 2, 3]) {
      const ids = c64.params.filter(({ group }) => group === `Osc ${n}`).map(({ id }) => id);
      expect(ids).toEqual(
        ['Wave', 'Tune', 'Fine', 'Pw', 'Sync', 'Ring', 'Filter'].map((id) => `o${n}${id}`),
      );
      for (const stage of ['Attack', 'Decay', 'Sustain', 'Release']) {
        expect(param(`o${n}${stage}`)).toMatchObject({ group: `Env ${n}`, min: 0, max: 15 });
      }
    }
    for (const { id, min, max, initial, options, format } of c64.params) {
      expect(initial, id).toBeGreaterThanOrEqual(min);
      expect(initial, id).toBeLessThanOrEqual(max);
      if (options) expect(options.length, id).toBe(max - min + 1);
      else expect(format, id).toBeTypeOf('function');
    }
    expect(param('table').options).toEqual(WAVE_TABLES.map(({ name }) => name));
    expect(param('mode').options).toEqual(MODES);
  });

  it('shows registers as the chip counts them and the rest in real units', () => {
    expect(shown('o1Wave', 6)).toBe('Tri+Pulse');
    expect(shown('o1Tune', -12.2)).toBe('-12 st');
    expect(shown('o2Fine', 9)).toBe('+9.0 ct');
    expect(shown('o1Pw', 0.25)).toBe('25%');
    expect(shown('o1Sync', 1)).toBe('On');
    expect(shown('o1Attack', 0)).toBe('0 · 2.0 ms');
    expect(shown('o1Attack', 9)).toBe('9 · 250 ms');
    expect(shown('o1Decay', 9.4)).toBe('9 · 750 ms');
    expect(shown('o3Release', 15)).toBe('15 · 24.0 s');
    expect(shown('o1Sustain', 10)).toBe('10');
    expect(shown('o2Delay', 4)).toBe('4 fr');
    expect(shown('filterMode', 4)).toBe('Notch');
    expect(shown('cutoff', 1023.6)).toBe('1024');
    expect(shown('resonance', 15)).toBe('15');
    expect(shown('fEnv', -0.5)).toBe('-1023');
    expect(shown('fAttack', 0)).toBe('0.0 ms');
    expect(shown('fDecay', 1)).toBe('8.00 s');
    expect(shown('vibRate', 0.5)).toBe('4.00 Hz');
    expect(shown('vibDepth', 0.5)).toBe('±50 ct');
    expect(shown('vibDelay', 0.5)).toBe('500 ms');
    expect(shown('pwmRate', 1)).toBe('20.0 Hz');
    expect(shown('pwmDepth', 1)).toBe('±48%');
    expect(shown('lfoSync', 5)).toBe('1/8T');
    expect(shown('lfoPitch', 1)).toBe('±24.0 st');
    expect(shown('lfoPitch', 0.1)).toBe('±24 ct');
    expect(shown('lfoCutoff', 0.5)).toBe('±512');
    expect(shown('pitchEnv', -24)).toBe('-24 st');
    expect(shown('pitchTime', 1)).toBe('3.00 s');
    expect(shown('pitchTarget', 2)).toBe('Osc 2');
    expect(shown('glide', 0)).toBe('0.0 ms');
    expect(shown('table', 1)).toBe('Octave blip');
    expect(shown('tableSpeed', 3)).toBe('3 fr');
    expect(shown('mode', 3)).toBe('Arp up');
    expect(shown('arpOctaves', 3)).toBe('3');
    expect(shown('octave', -2)).toBe('-2');
    expect(shown('model', 0)).toBe('Early');
    expect(shown('model', 1)).toBe('Late');
    expect(shown('speed', 2)).toBe('4×');
    expect(shown('hardRestart', 1)).toBe('On');
    expect(shown('level', -3)).toBe('-3.0 dB');
  });
});

describe('Ahjo Kantele programs', () => {
  it('has the classic sounds of the machine by category', () => {
    const { programs } = c64;
    expect(programs.length).toBeGreaterThanOrEqual(50);
    expect(new Set(programs.map(({ id }) => id)).size).toBe(programs.length);
    expect(new Set(programs.map(({ name }) => name)).size).toBe(programs.length);
    for (const { id } of programs) expect(id).toMatch(/^[a-z0-9-]+$/);
    const count = (category: string) =>
      programs.filter((program) => program.category === category).length;
    expect([...new Set(programs.map(({ category }) => category))]).toEqual([
      'Lead',
      'Bass',
      'Arp',
      'Keys',
      'Pad',
      'Drums',
      'FX',
    ]);
    for (const category of ['Lead', 'Bass', 'Arp'])
      expect(count(category)).toBeGreaterThanOrEqual(8);
    for (const category of ['Keys', 'Pad', 'Drums', 'FX']) {
      expect(count(category)).toBeGreaterThanOrEqual(5);
    }
    // A new track plays the pulse-width lead.
    expect(programs[0]).toMatchObject({ id: 'pwm-lead', category: 'Lead' });
    expect(engineValues(c64)).toEqual(values('pwm-lead'));
  });

  it('uses both chips, the wave tables and every way of sharing the voices', () => {
    const all = c64.programs.map(({ id }) => values(id));
    expect(new Set(all.map(({ model }) => model))).toEqual(new Set([0, 1]));
    expect(new Set(all.map(({ mode }) => mode))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    expect(new Set(all.map(({ table }) => table)).size).toBeGreaterThanOrEqual(12);
    expect(new Set(all.map(({ filterMode }) => filterMode))).toEqual(new Set([0, 1, 2, 3, 4]));
    expect(all.some(({ o1Sync }) => o1Sync === 1)).toBe(true);
    expect(all.some(({ o1Ring }) => o1Ring === 1)).toBe(true);
    // No two are the same sound with another name.
    const sound = (id: string) => Object.entries(values(id)).filter(([key]) => key !== 'level');
    for (const a of c64.programs) {
      for (const b of c64.programs) {
        if (a === b) continue;
        const other = Object.fromEntries(sound(b.id));
        const differing = sound(a.id).filter(([key, value]) => other[key] !== value);
        expect(differing.length, `${a.id} ${b.id}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('keeps every value of every program inside the range of its control', () => {
    for (const program of c64.programs) {
      for (const [id, value] of Object.entries(program.values)) {
        const control = param(id);
        expect(control, `${program.id} ${id}`).toBeDefined();
        expect(value, `${program.id} ${id}`).toBeGreaterThanOrEqual(control.min);
        expect(value, `${program.id} ${id}`).toBeLessThanOrEqual(control.max);
        if (control.options) expect(Number.isInteger(value), `${program.id} ${id}`).toBe(true);
      }
      const all = values(program.id);
      expect(Object.keys(all)).toEqual(c64.params.map(({ id }) => id));
      for (const { id } of c64.params) {
        expect(all[id]).toBe(portable(program.values[id] ?? C64_INITIAL[id]));
      }
    }
  });

  it.each(c64.programs.map((program) => [program.name, program] as const))(
    'renders %s finite, audible and at a level that sits in a mix',
    (_, program) => {
      const settings = values(program.id);
      const root = program.category === 'Bass' ? 43 : 60;
      // Two seconds, so that the slow pads have risen
      const note = (pitch: number) => ({ start: 0.05, end: 2, pitch, velocity: 1 });
      const one = renderOffline(settings, [note(root)], 5, { bpm: 128 });
      const chord = [0, 4, 7, 11].map((interval) => note(root + interval));
      const four = renderOffline(settings, chord, 5, { bpm: 128 });
      for (const side of [one.left, four.left]) expect(side.every(Number.isFinite)).toBe(true);
      expect(one.right).toEqual(one.left);
      // One note at full velocity peaks near -12 dBFS and a chord stays clear of full scale.
      const single = decibels(peak(one.left));
      expect(single).toBeGreaterThan(-13.5);
      expect(single).toBeLessThan(-10.5);
      expect(decibels(peak(four.left))).toBeLessThan(-3);
      expect(decibels(peak(four.left))).toBeGreaterThanOrEqual(single - 2.5);
      // A soft note is still heard.
      const soft = renderOffline(settings, [{ ...note(root), velocity: 0.3 }], 2, { bpm: 128 });
      expect(decibels(peak(soft.left))).toBeGreaterThan(-45);
      expect(peak(soft.left)).toBeLessThan(peak(one.left));
    },
  );

  it('lets the tail of every program end', () => {
    for (const program of c64.programs) {
      const note = { start: 0, end: 0.5, pitch: 60, velocity: 1 };
      const { synth, left } = renderOffline(values(program.id), [note], 30, { bpm: 128 });
      expect(synth.finished, program.id).toBe(true);
      expect(peak(left.subarray(29 * RATE)), program.id).toBe(0);
    }
    // Half a minute of sound for each of the programs is more than the default five seconds on CI.
  }, 60_000);
});

describe('Ahjo Kantele and the host', () => {
  it('tells the host to play one note at a time in Mono and Legato only', () => {
    const base = engineValues(c64);
    expect(MODES.map((_, mode) => c64Monophonic({ ...base, mode }))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(c64.monophonic).toBe(c64Monophonic);
    expect(c64Monophonic(values('twin-pulse'))).toBe(true);
    expect(c64Monophonic(values('chord-arp'))).toBe(false);
    expect(c64Monophonic(values('pulse-pluck'))).toBe(false);
  });

  it('plays a legato line as the host prepares it', () => {
    const settings = values('glide-lead');
    const ppq = 480;
    const seconds = 60 / 120 / ppq;
    const written = [
      { tick: 0, duration: 600, pitch: 57, velocity: 100 },
      { tick: 480, duration: 480, pitch: 64, velocity: 100 },
    ];
    const played = [...monophonic(written, 4 * ppq)];
    expect(played.map(({ duration, slideFrom }) => [duration, slideFrom])).toEqual([
      [480, undefined],
      [480, 57],
    ]);
    const notes = played.map(({ tick, duration, pitch, velocity, slideFrom }) => ({
      start: 0.1 + tick * seconds,
      end: 0.1 + (tick + duration) * seconds,
      pitch,
      velocity: velocity / 127,
      ...(slideFrom !== undefined && { slideFrom }),
    }));
    const { left, synth } = renderOffline(settings, notes, 3, { bpm: 120 });
    expect(left.every(Number.isFinite)).toBe(true);
    // The second note takes over without a gap.
    const around = left.subarray(Math.round(0.55 * RATE), Math.round(0.65 * RATE));
    expect(peak(around)).toBeGreaterThan(0.02);
    expect(synth.finished).toBe(true);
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
    const settings = engineValues(c64);

    // Without audio worklets the load fails and there is no voice.
    const old = {} as BaseAudioContext;
    await expect(c64.load(old)).rejects.toThrow();
    expect(c64.create(old, settings, 120)).toBeUndefined();

    // A load that failed can be tried again.
    const addModule = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const context = { audioWorklet: { addModule } } as unknown as BaseAudioContext;
    expect(c64.create(context, settings, 120)).toBeUndefined();
    await expect(c64.load(context)).rejects.toThrow('offline');
    expect(c64.create(context, settings, 120)).toBeUndefined();
    await Promise.all([c64.load(context), c64.load(context)]);
    await c64.load(context);
    expect(addModule).toHaveBeenCalledTimes(2);

    const voice = c64.create(context, settings, 138)!;
    const [node] = FakeNode.made;
    expect(voice.node).toBe(node);
    expect(node.name).toBe('c64');
    expect(node.options).toMatchObject({
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { values: settings, bpm: 138 },
    });
    const sent = () => node.port.postMessage.mock.calls.map(([message]) => message);
    voice.add({ start: 1, end: 2, pitch: 60, velocity: 0.5 });
    voice.add({ start: 2, end: 3, pitch: 64, velocity: 1, slideFrom: 60 });
    voice.set({ ...settings, cutoff: 800 });
    voice.clear();
    voice.silence();
    expect(sent()).toEqual([
      { type: 'notes', notes: [{ start: 1, end: 2, pitch: 60, velocity: 0.5 }] },
      { type: 'notes', notes: [{ start: 2, end: 3, pitch: 64, velocity: 1, slideFrom: 60 }] },
      { type: 'set', values: { ...settings, cutoff: 800 } },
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
      expect(name).toBe('c64');
      Processor = processor;
    });
    vi.stubGlobal('sampleRate', RATE);
    vi.stubGlobal('currentTime', 0);
    await import('./worklet.js');

    const settings = engineValues(c64);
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
    cut.port.onmessage({ data: { type: 'set', values: { cutoff: 800 } } });
    const mono = [new Float32Array(128)];
    for (let i = 0; i < 3; i++) expect(cut.process([], [mono])).toBe(true);
    expect(peak(mono[0])).toBeGreaterThan(0);
    cut.port.onmessage({ data: { type: 'silence' } });
    cut.port.onmessage({ data: { type: 'finish' } });
    for (let i = 0; i < 4; i++) cut.process([], [mono]);
    expect(peak(mono[0])).toBe(0);
    expect(cut.process([], [mono])).toBe(false);
    cut.port.onmessage({ data: { type: 'clear' } });
  });
});
