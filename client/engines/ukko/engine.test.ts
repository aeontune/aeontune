import { afterEach, describe, expect, it, vi } from 'vitest';
import { engineProgram, engineValues, formatValue } from '../engine.js';
import ukko from './engine.js';
import { loadUkko } from './node.js';
import { P, UKKO_PARAMS } from './params.js';
import { note, RATE } from './test-helpers.js';

/** A context that loads worklets and records what its nodes are sent */
function fakeContext() {
  const sent: unknown[] = [];
  const nodes: FakeNode[] = [];
  class FakeNode {
    readonly port = {
      postMessage: (message: unknown) => sent.push(message),
      onmessage: undefined as ((event: unknown) => void) | undefined,
    };
    constructor(
      readonly context: unknown,
      readonly name: string,
      readonly options: AudioWorkletNodeOptions,
    ) {
      nodes.push(this);
    }
  }
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  const addModule = vi.fn((url: string) => (url ? Promise.resolve() : Promise.reject()));
  const context = { audioWorklet: { addModule }, currentTime: 0 } as unknown as BaseAudioContext;
  return { context, addModule, sent, nodes };
}

describe('Ukko engine', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is a synth engine called Ukko', () => {
    expect(ukko.id).toBe('ukko');
    expect(ukko.label).toBe('Ukko');
    expect(ukko.order).toBe(20);
    expect(ukko.params).toBe(UKKO_PARAMS);
  });

  it('has a panel of at most about 72 controls in named groups', () => {
    expect(ukko.params.length).toBeGreaterThan(40);
    expect(ukko.params.length).toBeLessThanOrEqual(72);
    const groups = [...new Set(ukko.params.map(({ group }) => group))];
    expect(groups).toEqual([
      'Osc A',
      'Osc B',
      'Sub/Noise',
      'Filter',
      'Drive',
      'Amp env',
      'Mod env',
      'LFO 1',
      'LFO 2',
      'Ramp',
      'Voice',
      'Space',
      'Arp',
    ]);
    // The controls of a group follow each other.
    const order = ukko.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const group of groups) {
      const size = ukko.params.filter((param) => param.group === group).length;
      expect(size, group).toBeLessThanOrEqual(9);
    }
    expect(new Set(ukko.params.map(({ id }) => id)).size).toBe(ukko.params.length);
    expect(Object.keys(P)).toHaveLength(ukko.params.length);
  });

  it('describes every control with a range, an initial value and real units', () => {
    for (const param of ukko.params) {
      expect(param.id).toMatch(/^[a-z][a-zA-Z0-9]*$/);
      expect(param.label.length).toBeGreaterThan(0);
      expect(param.max).toBeGreaterThan(param.min);
      expect(param.initial).toBeGreaterThanOrEqual(param.min);
      expect(param.initial).toBeLessThanOrEqual(param.max);
      if (param.options) {
        expect(param.options).toHaveLength(param.max - param.min + 1);
        expect(Number.isInteger(param.initial)).toBe(true);
        expect(new Set(param.options).size).toBe(param.options.length);
      } else expect(param.format, param.id).toBeTypeOf('function');
      for (const value of [param.min, param.initial, (param.min + param.max) / 2, param.max]) {
        const shown = formatValue(param, value);
        expect(shown, param.id).not.toMatch(/NaN|undefined|Infinity/);
        expect(shown.length).toBeLessThanOrEqual(10);
      }
    }
    const show = (id: string, value: number) => formatValue(ukko.params[P[id]], value);
    expect(show('cutoff', 0)).toBe('20.0 Hz');
    expect(show('cutoff', 1)).toBe('20.0 kHz');
    expect(show('cutoff', 2 / 3)).toBe('2.00 kHz');
    expect(show('aLevel', 1)).toBe('0.0 dB');
    expect(show('aLevel', 0)).toBe('-inf dB');
    expect(show('aSemi', 6.6)).toBe('+7 st');
    expect(show('aFine', -25)).toBe('-25 ct');
    expect(show('ampA', 0)).toBe('1.0 ms');
    expect(show('ampR', 1)).toBe('10.00 s');
    expect(show('l1Rate', 1)).toBe('40.0 Hz');
    expect(show('l1Sync', 6)).toBe('1/4');
    expect(show('l1Cut', -0.5)).toBe('-2.5 oct');
    expect(show('rPitch', 48)).toBe('+48.0 st');
    expect(show('rLength', 8)).toBe('16 bars');
    expect(show('aTable', 2)).toBe('Vowel');
    expect(show('volume', -6)).toBe('-6.0 dB');
    expect(show('glide', 0.5)).toBe('500 ms');
    expect(show('spaceSize', 1)).toBe('8.00 s');
  });

  it('is monophonic unless its mode is Poly', () => {
    expect(ukko.monophonic?.(engineValues(ukko))).toBe(true);
    expect(ukko.monophonic?.({ ...engineValues(ukko), mode: 1 })).toBe(true);
    expect(ukko.monophonic?.({ ...engineValues(ukko), mode: 2 })).toBe(false);
  });

  it('has an arpeggiator that only its Arp programs switch on', () => {
    const arpeggio = (values: Record<string, number>) =>
      ukko.arpeggio?.({ ...engineValues(ukko), ...values });
    expect(arpeggio({})).toBeUndefined();
    // Values that were saved before there was an arpeggiator
    expect(ukko.arpeggio?.({ cutoff: 1 })).toBeUndefined();
    expect(arpeggio({ arpMode: 1, arpRate: 2, arpOctaves: 2, arpGate: 90 })).toEqual({
      direction: 'up',
      division: 12,
      octaves: 2,
      gate: 90,
    });
    expect(arpeggio({ arpMode: 4 })).toMatchObject({ direction: 'random', seed: 5 });
    for (const { id, category } of ukko.programs) {
      const values = engineValues(ukko, { program: id, values: {} });
      expect(Boolean(ukko.arpeggio?.(values)), id).toBe(category === 'Arp');
    }
  });

  it('rejects the load where audio worklets are missing', async () => {
    const context = {} as BaseAudioContext;
    await expect(ukko.load(context)).rejects.toThrow('audio worklets');
    expect(ukko.create(context, engineValues(ukko), 120)).toBeUndefined();
  });

  it('rejects a load that fails and tries again the next time', async () => {
    const { context, addModule } = fakeContext();
    addModule.mockRejectedValueOnce(new Error('blocked'));
    await expect(ukko.load(context)).rejects.toThrow('blocked');
    expect(ukko.create(context, engineValues(ukko), 120)).toBeUndefined();
    await ukko.load(context);
    expect(addModule).toHaveBeenCalledTimes(2);
    expect(ukko.create(context, engineValues(ukko), 120)).toBeDefined();
  });

  it('creates no voice before the load and loads once for a context', async () => {
    const { context, addModule, nodes } = fakeContext();
    expect(ukko.create(context, engineValues(ukko), 120)).toBeUndefined();
    await Promise.all([ukko.load(context), loadUkko(context)]);
    await ukko.load(context);
    expect(addModule).toHaveBeenCalledTimes(1);
    expect(addModule.mock.calls[0][0]).toMatch(/worklet/);
    const values = engineValues(ukko, { program: 'sub-sine', values: { cutoff: 0.5 } });
    const voice = ukko.create(context, values, 174);
    expect(voice?.node).toBe(nodes[0]);
    expect(nodes[0].name).toBe('ukko');
    expect(nodes[0].options).toMatchObject({
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { bpm: 174, values },
    });
  });

  it('passes notes and controls on to the processor', async () => {
    const { context, sent, nodes } = fakeContext();
    await ukko.load(context);
    const voice = ukko.create(context, engineValues(ukko), 120)!;
    voice.add({ start: 1, end: 2, pitch: 40, velocity: 0.5 });
    voice.add({ start: 2, end: 3, pitch: 43, velocity: 1, slideFrom: 40, beat: 6 });
    voice.set({ ...engineValues(ukko), cutoff: 0.25 });
    voice.clear();
    voice.silence();
    const ended = vi.fn();
    voice.finish(ended);
    expect(sent).toEqual([
      { type: 'notes', notes: [{ start: 1, end: 2, pitch: 40, velocity: 0.5 }] },
      {
        type: 'notes',
        notes: [{ start: 2, end: 3, pitch: 43, velocity: 1, slideFrom: 40, beat: 6 }],
      },
      { type: 'set', values: { ...engineValues(ukko), cutoff: 0.25 } },
      { type: 'clear' },
      { type: 'silence' },
      { type: 'finish' },
    ]);
    expect(ended).not.toHaveBeenCalled();
    nodes[0].port.onmessage?.({ data: 'ended' });
    expect(ended).toHaveBeenCalledOnce();
    sent.length = 0;
    voice.stop();
    expect(sent).toEqual([{ type: 'silence' }, { type: 'finish' }]);
  });

  it('starts a new track with the first program', () => {
    expect(engineProgram(ukko)?.id).toBe('thunder-wobble');
    expect(engineValues(ukko)).toEqual(
      engineValues(ukko, { program: 'thunder-wobble', values: {} }),
    );
  });
});

describe('Ukko processor', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('renders stereo blocks on the audio clock and ends after the last note', async () => {
    const posted: unknown[] = [];
    let registered: (new (options: unknown) => Processor) | undefined;
    interface Processor {
      port: { onmessage?: (event: { data: unknown }) => void };
      process(
        inputs: unknown,
        outputs: Float32Array[][],
        parameters: Record<string, Float32Array>,
      ): boolean;
    }
    vi.stubGlobal(
      'AudioWorkletProcessor',
      class {
        readonly port = { postMessage: (message: unknown) => posted.push(message) };
      },
    );
    vi.stubGlobal('registerProcessor', (name: string, processor: typeof registered) => {
      expect(name).toBe('ukko');
      registered = processor;
    });
    vi.stubGlobal('sampleRate', RATE);
    vi.stubGlobal('currentTime', 0);
    await import('./worklet.js');
    const processor = new registered!({
      processorOptions: {
        bpm: 120,
        values: engineValues(ukko, { program: 'sub-sine', values: {} }),
      },
    });
    const block = () => [[new Float32Array(128), new Float32Array(128)]];
    const run = (from: number, to: number) => {
      let loudest = 0;
      for (let frame = Math.round(from * RATE); frame < to * RATE; frame += 128) {
        vi.stubGlobal('currentTime', frame / RATE);
        const outputs = block();
        if (!processor.process([], outputs, {})) return { loudest, ended: frame / RATE };
        for (const channel of outputs[0])
          for (const x of channel) loudest = Math.max(loudest, Math.abs(x));
      }
      return { loudest };
    };

    expect(run(0, 0.1)).toEqual({ loudest: 0 });
    processor.port.onmessage?.({ data: { type: 'notes', notes: [note(0.2, 0.4, 33)] } });
    expect(run(0.1, 0.19).loudest).toBe(0);
    expect(run(0.19, 0.3).loudest).toBeGreaterThan(0.1);
    processor.port.onmessage?.({ data: { type: 'set', values: { volume: -36 } } });
    expect(run(0.3, 0.35).loudest).toBeGreaterThan(0.1);
    expect(run(0.35, 0.45).loudest).toBeLessThan(0.02);
    // It ends only when it was asked to and the note has faded.
    processor.port.onmessage?.({ data: { type: 'notes', notes: [note(0.5, 0.6, 33)] } });
    processor.port.onmessage?.({ data: { type: 'finish' } });
    expect(posted).toEqual([]);
    const { ended } = run(0.45, 3);
    expect(ended).toBeGreaterThan(0.6);
    expect(ended).toBeLessThan(1);
    expect(posted).toEqual(['ended']);

    // A mono output gets the left channel.
    const mono = new registered!({ processorOptions: { bpm: 120, values: {} } });
    mono.port.onmessage?.({ data: { type: 'notes', notes: [note(0, 1)] } });
    vi.stubGlobal('currentTime', 0);
    const single = [[new Float32Array(128)]];
    expect(mono.process([], single, {})).toBe(true);
    expect(single[0][0].some((x) => x !== 0)).toBe(true);
  });
});
