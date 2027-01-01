import { afterEach, describe, expect, it, vi } from 'vitest';
import { monophonic } from '../../../shared/articulation.js';
import { playsInSteps } from '../../../shared/project.js';
import { measureLoudness } from '../../../shared/loudness.js';
import { controlLane, engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import { NO_LANE } from '../lane-controls.js';
import { engines } from '../registry.js';
import louhi from './engine.js';
import { renderOffline } from './offline.js';
import { DRAWBARS, LOUHI_AUTOMATED } from './params.js';
import { level, note, peak, RATE } from './test-helpers.js';

const param = (id: string) => louhi.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);
const values = (program: string) => engineValues(louhi, { program, values: {} });
const CATEGORIES = ['Bass', 'House', 'Organ', 'Techno'];

afterEach(() => vi.unstubAllGlobals());

describe('Louhi panel', () => {
  it('is an instrument of its own that the registry finds', () => {
    expect(louhi).toMatchObject({ id: 'louhi', label: 'Louhi', order: 27 });
    expect(engines.find(({ id }) => id === 'louhi')).toBe(louhi);
    expect(louhi.lanes).toBeUndefined();
    expect(louhi.lyrics).toBeUndefined();
    expect(playsInSteps('louhi')).toBe(false);
  });

  it('plays chords in Poly and one note at a time in Mono', () => {
    const initial = engineValues(louhi);
    expect(louhi.monophonic!({ ...initial, mode: 0 })).toBe(false);
    expect(louhi.monophonic!({ ...initial, mode: 1 })).toBe(true);
    for (const { id, category } of louhi.programs)
      expect(louhi.monophonic!(values(id)), id).toBe(category === 'Bass');
  });

  it('has an arpeggiator that the host plays', () => {
    const initial = engineValues(louhi);
    const arp = (turned: Record<string, number>) => louhi.arpeggio!({ ...initial, ...turned });
    expect(arp({})).toBeUndefined();
    expect(arp({ arpMode: 1 })).toEqual({ direction: 'up', division: 16, octaves: 1, gate: 60 });
    expect(arp({ arpMode: 3, arpRate: 4, arpOctaves: 3, arpGate: 100 })).toEqual({
      direction: 'up-down',
      division: 24,
      octaves: 3,
      gate: 100,
    });
    expect(arp({ arpMode: 4 })).toEqual(arp({ arpMode: 4 }));
    expect(arp({ arpMode: 4 })?.seed).toBeTypeOf('number');
    expect(
      louhi.programs.filter(({ id }) => louhi.arpeggio!(values(id))).map(({ id }) => id),
    ).toEqual(['glass-sixteenths', 'filtered-run']);
  });

  it('has a panel in short groups', () => {
    expect(new Set(louhi.params.map(({ id }) => id)).size).toBe(louhi.params.length);
    const groups = [...new Set(louhi.params.map(({ group }) => group))];
    expect(groups).toEqual([
      'Drawbars',
      'Percussion',
      'Key',
      'Tone',
      'Movement',
      'Playing',
      'Arp',
      'Output',
    ]);
    const order = louhi.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const group of groups) {
      const controls = louhi.params.filter((candidate) => candidate.group === group);
      // The drawbars stand in one row of nine.
      expect(controls.length, group).toBeLessThanOrEqual(group === 'Drawbars' ? 9 : 8);
      expect(new Set(controls.map(({ label }) => label)).size, group).toBe(controls.length);
    }
    for (const { id, min, max, initial, options, format } of louhi.params) {
      expect(initial, id).toBeGreaterThanOrEqual(min);
      expect(initial, id).toBeLessThanOrEqual(max);
      if (options) expect(options.length, id).toBe(max - min + 1);
      else expect(format, id).toBeTypeOf('function');
    }
    expect(louhi.params.filter(({ group }) => group === 'Drawbars')).toHaveLength(DRAWBARS.length);
  });

  it('shows the controls in real units', () => {
    expect(shown('arpGate', 60)).toBe('60%');
    expect(shown('arpOctaves', 3)).toBe('3');
    expect(shown('arpRate', 3)).toBe('1/16');
    expect(shown('percussionDecay', 0)).toBe('30 ms');
    expect(shown('percussionDecay', 1)).toBe('3.0 s');
    expect(shown('speed', 1)).toBe('Fast');
  });

  it('has lanes for the controls that an organ part moves', () => {
    expect(louhi.automated).toEqual(LOUHI_AUTOMATED);
    expect(controlLane(louhi, 'cutoff')).toBe('louhi.cutoff');
    for (const id of LOUHI_AUTOMATED) expect(param(id), id).toMatchObject({ min: 0, max: 1 });
  });
});

describe('Louhi programs', () => {
  it('has programs by category that are named after their sound', () => {
    const { programs } = louhi;
    expect(programs.length).toBeGreaterThanOrEqual(24);
    expect(new Set(programs.map(({ id }) => id)).size).toBe(programs.length);
    expect(new Set(programs.map(({ name }) => name)).size).toBe(programs.length);
    for (const { id, name } of programs) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      // The name fits the program list of the rack.
      expect(name.length, name).toBeLessThanOrEqual(16);
    }
    const order = programs.map(({ category }) => category);
    expect(order.filter((category, i) => category !== order[i - 1])).toEqual(CATEGORIES);
    expect(engineValues(louhi)).toEqual(values('struck-pipes'));
  });

  it('keeps every value of every program inside the range of its control', () => {
    for (const program of louhi.programs) {
      for (const [id, value] of Object.entries(program.values)) {
        const control = param(id);
        expect(control, `${program.id} ${id}`).toBeDefined();
        expect(value, `${program.id} ${id}`).toBeGreaterThanOrEqual(control.min);
        expect(value, `${program.id} ${id}`).toBeLessThanOrEqual(control.max);
        if (control.options) expect(Number.isInteger(value), `${program.id} ${id}`).toBe(true);
      }
    }
  });

  const basses = louhi.programs.filter(({ category }) => category === 'Bass');
  const others = louhi.programs.filter(({ category }) => category !== 'Bass');

  it.each(basses.map(({ name, id }) => [name, id] as const))(
    'renders %s finite, as loud as the other basses, and lets it end',
    (_, id) => {
      // Two bars at 124 beats a minute with long and short notes and more than one velocity
      const step = 15 / 124;
      const bar = [
        [0, 1.6, 33, 115],
        [2, 1, 33, 96],
        [4, 1, 45, 96],
        [6, 0.8, 33, 96],
        [8, 2, 33, 115],
        [11, 0.8, 40, 96],
        [12, 1.6, 38, 96],
        [14, 1, 33, 60],
      ];
      const notes = [0, 16].flatMap((first) =>
        bar.map(([at, length, pitch, velocity]) =>
          note((first + at) * step, (first + at + length) * step, pitch, velocity / 127),
        ),
      );
      const { left, right, synth } = renderOffline(values(id), notes, 6);
      expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
      expect(Math.max(peak(left), peak(right))).toBeLessThan(0.9);
      const played = [left, right].map((side) => side.subarray(0, Math.round(32 * step * RATE)));
      expect(Math.abs(measureLoudness(played, RATE).integrated + 22)).toBeLessThan(1);
      expect(synth.finished).toBe(true);
      expect(level(left, 5.5, 6)).toBeLessThan(-150);
    },
  );

  it.each(others.map(({ name, id }) => [name, id] as const))(
    'renders a chord with %s finite and below the ceiling, and lets it end',
    (_, id) => {
      const notes = [57, 60, 64, 67].map((pitch) => note(0, 1, pitch, 1));
      const { left, right, synth } = renderOffline(values(id), notes, 8);
      expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
      const loudest = Math.max(peak(left), peak(right));
      expect(loudest).toBeGreaterThan(0.1);
      expect(loudest).toBeLessThan(0.9);
      expect(synth.finished).toBe(true);
      expect(level(left, 7.5, 8)).toBeLessThan(-150);
    },
  );
});

describe('Louhi and the host', () => {
  it('slides where a note overlaps the one before, as the host plays a mono track', () => {
    const written = [
      { tick: 0, duration: 130, pitch: 33, velocity: 96 },
      { tick: 120, duration: 66, pitch: 45, velocity: 115 },
    ];
    expect([...monophonic(written, 1920)]).toMatchObject([
      { tick: 0, duration: 120, pitch: 33 },
      { tick: 120, pitch: 45, slideFrom: 33 },
    ]);
  });

  it('loads its worklet once for a context and sends notes and controls to it', async () => {
    class FakeNode {
      static made: FakeNode[] = [];
      readonly port = {
        postMessage: vi.fn(),
        onmessage: null as ((event: unknown) => void) | null,
      };
      readonly parameters = new Map(
        LOUHI_AUTOMATED.map((name) => [name as string, { value: NO_LANE }]),
      );
      constructor(
        readonly context: unknown,
        readonly name: string,
        readonly options: AudioWorkletNodeOptions,
      ) {
        FakeNode.made.push(this);
      }
    }
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    const settings = engineValues(louhi);

    // Without audio worklets the load fails and there is no voice.
    const old = {} as BaseAudioContext;
    await expect(louhi.load(old)).rejects.toThrow();
    expect(louhi.create(old, settings, 120)).toBeUndefined();

    // A load that failed can be tried again.
    const addModule = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const context = { audioWorklet: { addModule } } as unknown as BaseAudioContext;
    expect(louhi.create(context, settings, 120)).toBeUndefined();
    await expect(louhi.load(context)).rejects.toThrow('offline');
    expect(louhi.create(context, settings, 120)).toBeUndefined();
    await Promise.all([louhi.load(context), louhi.load(context)]);
    await louhi.load(context);
    expect(addModule).toHaveBeenCalledTimes(2);

    const voice = louhi.create(context, settings, 132)!;
    const [node] = FakeNode.made;
    expect(voice.node).toBe(node);
    expect(node.name).toBe('louhi');
    expect(node.options).toMatchObject({
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { values: settings },
    });
    for (const name of LOUHI_AUTOMATED)
      expect(voice.lane!(name as never)).toBe(node.parameters.get(name));
    expect(() => voice.lane!('volume' as never)).toThrow('Unknown lane');
    const sent = () => node.port.postMessage.mock.calls.map(([message]) => message);
    voice.add({ start: 1, end: 2, pitch: 57, velocity: 0.5 });
    voice.add({ start: 2, end: 3, pitch: 59, velocity: 1, slideFrom: 57 });
    voice.set({ ...settings, drive: 1 });
    voice.clear();
    voice.silence();
    expect(sent()).toEqual([
      { type: 'notes', notes: [{ start: 1, end: 2, pitch: 57, velocity: 0.5 }] },
      { type: 'notes', notes: [{ start: 2, end: 3, pitch: 59, velocity: 1, slideFrom: 57 }] },
      { type: 'set', values: { ...settings, drive: 1 } },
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

    // A save to WAV waits until the audio thread has taken the notes.
    const waiting = voice.synced();
    const sync = sent().at(-1) as { type: string; port: MessagePort };
    expect(sync.type).toBe('sync');
    sync.port.postMessage('synced');
    await waiting;
  });

  it('renders on the audio thread, answers a sync and ends its processor after the tail', async () => {
    let Processor!: { parameterDescriptors: { name: string }[] } & (new (options: unknown) => {
      port: {
        onmessage: (event: { data: unknown }) => void;
        postMessage: ReturnType<typeof vi.fn>;
      };
      process(
        inputs: unknown,
        outputs: Float32Array[][],
        parameters: Record<string, Float32Array>,
      ): boolean;
    });
    vi.stubGlobal(
      'AudioWorkletProcessor',
      class {
        readonly port = { onmessage: null, postMessage: vi.fn() };
      },
    );
    vi.stubGlobal('registerProcessor', (name: string, processor: typeof Processor) => {
      expect(name).toBe('louhi');
      Processor = processor;
    });
    vi.stubGlobal('sampleRate', RATE);
    vi.stubGlobal('currentTime', 0);
    await import('./worklet.js');

    const settings = engineValues(louhi);
    expect(Processor.parameterDescriptors.map(({ name }) => name)).toEqual([...LOUHI_AUTOMATED]);
    const lanes = Object.fromEntries(
      LOUHI_AUTOMATED.map((name) => [name as string, Float32Array.of(NO_LANE)]),
    );
    const processor = new Processor({ processorOptions: { values: settings } });
    const send = (data: unknown) => processor.port.onmessage({ data });
    let frame = 0;
    const block = () => {
      const output = [new Float32Array(128), new Float32Array(128)];
      vi.stubGlobal('currentTime', frame / RATE);
      frame += 128;
      return { alive: processor.process([], [output], lanes), output };
    };
    expect(peak(block().output[0])).toBe(0);
    send({ type: 'notes', notes: [{ start: 0.01, end: 0.3, pitch: 45, velocity: 1 }] });
    // The answer to a sync goes to the port that came with it, after the notes before it.
    const answer = { postMessage: vi.fn() };
    send({ type: 'sync', port: answer });
    expect(answer.postMessage).toHaveBeenCalledWith('synced');
    let loudest = 0;
    for (let i = 0; i < 40; i++) {
      const { alive, output } = block();
      expect(alive).toBe(true);
      loudest = Math.max(loudest, peak(output[0]), peak(output[1]));
    }
    expect(loudest).toBeGreaterThan(0.05);

    // A lane turns its knob from the next block on.
    const turned = (cutoff: number) => {
      const other = new Processor({ processorOptions: { values: settings } });
      other.port.onmessage({
        data: { type: 'notes', notes: [{ start: 0, end: 60, pitch: 45, velocity: 1 }] },
      });
      const output = [new Float32Array(128), new Float32Array(128)];
      for (let i = 0; i < 20; i++)
        other.process([], [output], { ...lanes, cutoff: Float32Array.of(cutoff) });
      return output[0];
    };
    expect(turned(0.9)).not.toEqual(turned(0.1));

    // Finish lets the note ring out. Then the processor says so once and stops.
    send({ type: 'finish' });
    expect(block().alive).toBe(true);
    let blocks = 0;
    while (block().alive) expect(++blocks).toBeLessThan(4000);
    expect(blocks).toBeGreaterThan(2);
    expect(processor.port.postMessage.mock.calls).toEqual([['ended']]);

    // Silence cuts a held note, and a processor with one output channel still runs.
    const cut = new Processor({ processorOptions: { values: settings } });
    cut.port.onmessage({
      data: { type: 'notes', notes: [{ start: 0, end: 60, pitch: 45, velocity: 1 }] },
    });
    cut.port.onmessage({ data: { type: 'set', values: { drive: 1 } } });
    const mono = [new Float32Array(128)];
    let heard = 0;
    for (let i = 0; i < 8; i++) {
      expect(cut.process([], [mono], lanes)).toBe(true);
      heard = Math.max(heard, peak(mono[0]));
    }
    expect(heard).toBeGreaterThan(0);
    cut.port.onmessage({ data: { type: 'silence' } });
    cut.port.onmessage({ data: { type: 'finish' } });
    for (let i = 0; i < 4; i++) cut.process([], [mono], lanes);
    expect(peak(mono[0])).toBe(0);
    expect(cut.process([], [mono], lanes)).toBe(false);
    cut.port.onmessage({ data: { type: 'clear' } });
  });
});
