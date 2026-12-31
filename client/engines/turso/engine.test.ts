import { afterEach, describe, expect, it, vi } from 'vitest';
import { monophonic } from '../../../shared/articulation.js';
import { ownLanes, playsInSteps } from '../../../shared/project.js';
import { measureLoudness } from '../../../shared/loudness.js';
import { engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import { engines } from '../registry.js';
import turso from './engine.js';
import { renderOffline } from './offline.js';
import { TURSO_AUTOMATED, TURSO_LANES } from './params.js';
import { level, note, peak, RATE } from './test-helpers.js';

const param = (id: string) => turso.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);
const values = (program: string) => engineValues(turso, { program, values: {} });
const CATEGORIES = ['Rolling', 'Offbeat', 'Plucked', 'Funk', 'Distorted', 'Deep'];

afterEach(() => vi.unstubAllGlobals());

describe('Turso panel', () => {
  it('is a mono instrument of its own that the registry finds', () => {
    expect(turso).toMatchObject({ id: 'turso', label: 'Turso', order: 25 });
    expect(engines.find(({ id }) => id === 'turso')).toBe(turso);
    expect(turso.monophonic!(engineValues(turso))).toBe(true);
    expect(turso.arpeggio).toBeUndefined();
    expect(turso.lyrics).toBeUndefined();
    expect(playsInSteps('turso')).toBe(true);
  });

  it('has a panel in short groups', () => {
    expect(new Set(turso.params.map(({ id }) => id)).size).toBe(turso.params.length);
    const groups = [...new Set(turso.params.map(({ group }) => group))];
    expect(groups).toEqual([
      'Sub',
      'Body',
      'Attack',
      'Filter',
      'Drive',
      'Playing',
      'Envelope',
      'Wobble',
      'Output',
    ]);
    const order = turso.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const group of groups) {
      const controls = turso.params.filter((candidate) => candidate.group === group);
      expect(controls.length, group).toBeLessThanOrEqual(8);
      expect(new Set(controls.map(({ label }) => label)).size, group).toBe(controls.length);
    }
    for (const { id, min, max, initial, options, format } of turso.params) {
      expect(initial, id).toBeGreaterThanOrEqual(min);
      expect(initial, id).toBeLessThanOrEqual(max);
      if (options) expect(options.length, id).toBe(max - min + 1);
      else expect(format, id).toBeTypeOf('function');
    }
  });

  it('shows the controls in real units', () => {
    expect(shown('sub', 0.7)).toBe('70%');
    expect(shown('subOctave', 2)).toBe('Steady');
    expect(shown('cutoff', 0)).toBe('80 Hz');
    expect(shown('cutoff', 1)).toBe('20.0 kHz');
    expect(shown('envMod', 0.5)).toBe('3.0 oct');
    expect(shown('decay', 0)).toBe('30 ms');
    expect(shown('decay', 1)).toBe('1.8 s');
    expect(shown('drive', 1)).toBe('42.0 dB');
    expect(shown('detune', 1)).toBe('50.0 ct');
    expect(shown('clickLength', 0)).toBe('4.0 ms');
    expect(shown('muteMode', 2)).toBe('Under 1/32');
  });

  it('lists the lanes that the shared code names, for this engine and no other', () => {
    for (const { id, lanes } of engines) expect(ownLanes({ presetId: id }), id).toEqual(lanes);
    expect(turso.lanes).toEqual(['cutoff', 'resonance', 'envMod', 'decay', 'accent']);
    // A lane goes from 0 to 1, so its control does too.
    for (const id of turso.lanes!) expect(param(id), id).toMatchObject({ min: 0, max: 1 });
  });
});

describe('Turso programs', () => {
  it('has programs by category that are named after their sound', () => {
    const { programs } = turso;
    expect(programs.length).toBeGreaterThanOrEqual(15);
    expect(new Set(programs.map(({ id }) => id)).size).toBe(programs.length);
    expect(new Set(programs.map(({ name }) => name)).size).toBe(programs.length);
    for (const { id, name } of programs) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      // The name fits the program list of the rack.
      expect(name.length, name).toBeLessThanOrEqual(16);
    }
    const order = programs.map(({ category }) => category);
    expect(order.filter((category, i) => category !== order[i - 1])).toEqual(CATEGORIES);
    expect(engineValues(turso)).toEqual(values('rolling-tide'));
  });

  it('keeps every value of every program inside the range of its control', () => {
    for (const program of turso.programs) {
      for (const [id, value] of Object.entries(program.values)) {
        const control = param(id);
        expect(control, `${program.id} ${id}`).toBeDefined();
        expect(value, `${program.id} ${id}`).toBeGreaterThanOrEqual(control.min);
        expect(value, `${program.id} ${id}`).toBeLessThanOrEqual(control.max);
        if (control.options) expect(Number.isInteger(value), `${program.id} ${id}`).toBe(true);
      }
    }
  });

  it.each(turso.programs.map(({ name, id }) => [name, id] as const))(
    'renders %s finite, as loud as the others, and lets it end',
    (_, id) => {
      // Two bars at 124 beats a minute with accents, ghosts and long notes among the plain ones
      const step = 15 / 124;
      const bar = [
        [0, 1, 33, 115],
        [2, 0.55, 33, 96],
        [3, 0.55, 33, 45],
        [4, 1, 45, 96],
        [6, 0.55, 33, 96],
        [7, 0.4, 36, 45],
        [8, 2, 33, 115],
        [11, 0.55, 40, 96],
        [12, 1.6, 38, 96],
        [14, 0.55, 33, 50],
        [15, 1, 45, 115],
      ];
      const notes = [0, 16].flatMap((first) =>
        bar.map(([at, length, pitch, velocity]) =>
          note((first + at) * step, (first + at + length) * step, pitch, velocity / 127),
        ),
      );
      const { left, right, synth } = renderOffline(values(id), notes, 6, { bpm: 124 });
      expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
      expect(Math.max(peak(left), peak(right))).toBeLessThan(0.9);
      const played = [left, right].map((side) => side.subarray(0, Math.round(32 * step * RATE)));
      expect(Math.abs(measureLoudness(played, RATE).integrated + 21)).toBeLessThan(1.5);
      expect(synth.finished).toBe(true);
      expect(level(left, 5.5, 6)).toBeLessThan(-150);
    },
  );
});

describe('Turso and the host', () => {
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
      readonly parameters = new Map(TURSO_LANES.map((name) => [name, { value: 0.5 }]));
      constructor(
        readonly context: unknown,
        readonly name: string,
        readonly options: AudioWorkletNodeOptions,
      ) {
        FakeNode.made.push(this);
      }
    }
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    const settings = engineValues(turso);

    // Without audio worklets the load fails and there is no voice.
    const old = {} as BaseAudioContext;
    await expect(turso.load(old)).rejects.toThrow();
    expect(turso.create(old, settings, 120)).toBeUndefined();

    // A load that failed can be tried again.
    const addModule = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const context = { audioWorklet: { addModule } } as unknown as BaseAudioContext;
    expect(turso.create(context, settings, 120)).toBeUndefined();
    await expect(turso.load(context)).rejects.toThrow('offline');
    expect(turso.create(context, settings, 120)).toBeUndefined();
    await Promise.all([turso.load(context), turso.load(context)]);
    await turso.load(context);
    expect(addModule).toHaveBeenCalledTimes(2);

    const voice = turso.create(context, settings, 132)!;
    const [node] = FakeNode.made;
    expect(voice.node).toBe(node);
    expect(node.name).toBe('turso');
    expect(node.options).toMatchObject({
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { values: settings, bpm: 132 },
    });
    // The lanes start at the knobs that they turn.
    for (const name of TURSO_LANES) {
      expect(voice.lane!(name)).toBe(node.parameters.get(name));
      expect(voice.lane!(name).value, name).toBe(settings[name]);
    }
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
      expect(name).toBe('turso');
      Processor = processor;
    });
    vi.stubGlobal('sampleRate', RATE);
    vi.stubGlobal('currentTime', 0);
    await import('./worklet.js');

    const settings = engineValues(turso);
    expect(Processor.parameterDescriptors.map(({ name }) => name)).toEqual([
      ...TURSO_LANES,
      ...TURSO_AUTOMATED,
    ]);
    const lanes = Object.fromEntries(
      TURSO_LANES.map((name) => [name, Float32Array.of(settings[name])]),
    );
    const processor = new Processor({ processorOptions: { values: settings, bpm: 132 } });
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
      const other = new Processor({ processorOptions: { values: settings, bpm: 132 } });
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
    const cut = new Processor({ processorOptions: { values: settings, bpm: 132 } });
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
