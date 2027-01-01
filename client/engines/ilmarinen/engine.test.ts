import { afterEach, describe, expect, it, vi } from 'vitest';
import { monophonic } from '../../../shared/articulation.js';
import { engineValues, formatValue } from '../engine.js';
import type { EngineParam } from '../engine.js';
import { portable } from '../portable.js';
import { engines } from '../registry.js';
import ilmarinen, { ilmarinenMonophonic } from './engine.js';
import { renderOffline } from './offline.js';
import { ILMARINEN_INITIAL } from './params.js';
import { RATE, hz, level, octave, offset, peak } from './test-helpers.js';

const param = (id: string) =>
  ilmarinen.params.find((candidate) => candidate.id === id) as EngineParam;
const shown = (id: string, value: number) => formatValue(param(id), value);
const decibels = (value: number) => 20 * Math.log10(value);
const values = (program: string) => engineValues(ilmarinen, { program, values: {} });
const CATEGORIES = ['Riff', 'Power chord', 'Lead', 'Chords', 'Flanger and wah'];
const E_MINOR = [40, 47, 52, 55, 59, 64];

afterEach(() => vi.unstubAllGlobals());

describe('Ilmarinen panel', () => {
  it('is an instrument of its own that the registry finds', () => {
    expect(ilmarinen).toMatchObject({ id: 'ilmarinen', label: 'Ilmarinen', order: 32 });
    expect(engines.find(({ id }) => id === 'ilmarinen')).toBe(ilmarinen);
    // It has no arpeggiator and speaks no words.
    expect(ilmarinen.arpeggio).toBeUndefined();
    expect(ilmarinen.lyrics).toBeUndefined();
  });

  it('has a panel in short groups', () => {
    expect(new Set(ilmarinen.params.map(({ id }) => id)).size).toBe(ilmarinen.params.length);
    const groups = [...new Set(ilmarinen.params.map(({ group }) => group))];
    expect(groups).toEqual([
      'Pick',
      'Strings',
      'Mute',
      'Amp',
      'Cabinet',
      'Flanger',
      'Wah',
      'Double',
      'Output',
    ]);
    const order = ilmarinen.params.map(({ group }) => groups.indexOf(group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const group of groups) {
      const controls = ilmarinen.params.filter((candidate) => candidate.group === group);
      expect(controls.length, group).toBeLessThan(8);
      expect(new Set(controls.map(({ label }) => label)).size, group).toBe(controls.length);
    }
    for (const { id, min, max, initial, options, format } of ilmarinen.params) {
      expect(initial, id).toBeGreaterThanOrEqual(min);
      expect(initial, id).toBeLessThanOrEqual(max);
      if (options) expect(options.length, id).toBe(max - min + 1);
      else expect(format, id).toBeTypeOf('function');
    }
  });

  it('shows the controls in real units', () => {
    expect(shown('pick', 0.6)).toBe('60%');
    expect(shown('pickTone', 0)).toBe('900 Hz');
    expect(shown('pickTone', 1)).toBe('9.0 kHz');
    expect(shown('glide', 0)).toBe('5.0 ms');
    expect(shown('glide', 1)).toBe('400 ms');
    expect(shown('muteTime', 0)).toBe('20 ms');
    expect(shown('muteTime', 1)).toBe('120 ms');
    expect(shown('tight', 0)).toBe('40 Hz');
    expect(shown('tight', 1)).toBe('800 Hz');
    expect(shown('drive', 0)).toBe('6.0 dB');
    expect(shown('drive', 1)).toBe('54.0 dB');
    expect(shown('lowCut', 0)).toBe('50 Hz');
    expect(shown('lowCut', 1)).toBe('250 Hz');
    expect(shown('voice', 0)).toBe('800 Hz');
    expect(shown('voice', 1)).toBe('2.8 kHz');
    expect(shown('presence', 0.5)).toBe('6.0 dB');
    expect(shown('tone', 0)).toBe('400 Hz');
    expect(shown('tone', 1)).toBe('12.0 kHz');
    expect(shown('cabinet', 0)).toBe('2.5 kHz');
    expect(shown('cabinet', 1)).toBe('8.0 kHz');
    expect(shown('flangerRate', 0)).toBe('0.05 Hz');
    expect(shown('flangerRate', 1)).toBe('12.0 Hz');
    expect(shown('flangerFeedback', 1)).toBe('90%');
    expect(shown('wahPedal', 0)).toBe('280 Hz');
    expect(shown('wahPedal', 1)).toBe('2.8 kHz');
    expect(shown('wahRate', 0)).toBe('0.10 Hz');
    expect(shown('wahRate', 1)).toBe('12.0 Hz');
    expect(shown('detune', 1)).toBe('20.0 ct');
    expect(shown('loose', 1)).toBe('25.0 ms');
    expect(shown('accent', 1)).toBe('+12.0 dB');
    expect(shown('voices', 1)).toBe('Chords');
    expect(shown('chord', 4)).toBe('Fifth + octave');
    expect(shown('muteMode', 2)).toBe('Under 1/16');
    expect(shown('flanger', 1)).toBe('Before drive');
    expect(shown('wah', 2)).toBe('After drive');
  });

  it('starts with a muted note of 50 ms, an accent of 5 dB and no effect', () => {
    expect(shown('muteTime', ILMARINEN_INITIAL.muteTime)).toBe('50 ms');
    expect(shown('accent', ILMARINEN_INITIAL.accent)).toBe('+5.0 dB');
    expect(shown('glide', ILMARINEN_INITIAL.glide)).toBe('60 ms');
    expect(ILMARINEN_INITIAL).toMatchObject({ flanger: 0, wah: 0, voices: 0, chord: 0 });
  });
});

describe('Ilmarinen programs', () => {
  it('has programs by category that are named after their sound', () => {
    const { programs } = ilmarinen;
    expect(programs.length).toBeGreaterThanOrEqual(20);
    expect(new Set(programs.map(({ id }) => id)).size).toBe(programs.length);
    expect(new Set(programs.map(({ name }) => name)).size).toBe(programs.length);
    for (const { id, name } of programs) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      // The name fits the program list of the rack.
      expect(name.length, name).toBeLessThanOrEqual(16);
    }
    const order = programs.map(({ category }) => category);
    expect(order.filter((category, i) => category !== order[i - 1])).toEqual(CATEGORIES);
    for (const category of CATEGORIES) {
      expect(order.filter((item) => item === category).length, category).toBeGreaterThanOrEqual(3);
    }
    // A new track plays the riff sound.
    expect(programs[0]).toMatchObject({ id: 'tight-riff', category: 'Riff' });
    expect(engineValues(ilmarinen)).toEqual(values('tight-riff'));
  });

  it('keeps every value of every program inside the range of its control', () => {
    for (const program of ilmarinen.programs) {
      for (const [id, value] of Object.entries(program.values)) {
        const control = param(id);
        expect(control, `${program.id} ${id}`).toBeDefined();
        expect(value, `${program.id} ${id}`).toBeGreaterThanOrEqual(control.min);
        expect(value, `${program.id} ${id}`).toBeLessThanOrEqual(control.max);
        if (control.options) expect(Number.isInteger(value), `${program.id} ${id}`).toBe(true);
      }
      const all = values(program.id);
      expect(Object.keys(all)).toEqual(ilmarinen.params.map(({ id }) => id));
      for (const { id } of ilmarinen.params) {
        expect(all[id]).toBe(portable(program.values[id] ?? ILMARINEN_INITIAL[id]));
      }
    }
  });

  it('has no two programs that are the same sound with another name', () => {
    const sound = ({ id }: { id: string }) =>
      Object.entries(values(id)).filter(([key]) => key !== 'volume');
    for (const a of ilmarinen.programs) {
      for (const b of ilmarinen.programs) {
        if (a === b) continue;
        const other = Object.fromEntries(sound(b));
        const differing = sound(a).filter(([key, value]) => other[key] !== value);
        expect(differing.length, `${a.id} ${b.id}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('plays what its category says', () => {
    for (const program of ilmarinen.programs) {
      const all = values(program.id);
      const { category, id } = program;
      if (category === 'Riff') expect(all, id).toMatchObject({ voices: 0, chord: 0 });
      if (category === 'Riff') expect(all.muteMode, id).toBeGreaterThan(0);
      if (category === 'Power chord') expect(all.voices, id).toBe(0);
      if (category === 'Power chord') expect(all.chord, id).toBeGreaterThan(0);
      if (category === 'Lead') expect(all, id).toMatchObject({ voices: 0, muteMode: 0 });
      if (category === 'Chords') expect(all, id).toMatchObject({ voices: 1, flanger: 0, wah: 0 });
      if (category === 'Flanger and wah') expect(all.flanger + all.wah, id).toBeGreaterThan(0);
      expect(ilmarinenMonophonic(all), id).toBe(all.voices === 0);
    }
    // The flanger and the wah are both heard before the drive and after it.
    const places = (effect: string) =>
      new Set(ilmarinen.programs.map(({ id }) => values(id)[effect]));
    expect(places('flanger')).toEqual(new Set([0, 1, 2]));
    expect(places('wah')).toEqual(new Set([0, 1, 2]));
  });

  it.each(ilmarinen.programs.map((program) => [program.name, program] as const))(
    'renders %s finite, audible, at a level that sits in a mix, and lets it end',
    (_, program) => {
      const settings = values(program.id);
      const chords = settings.voices === 1;
      // A held note or chord, an accented one, a scrape and a bar of sixteenths
      const pitches = chords ? E_MINOR : [45];
      const strum = (start: number, end: number, velocity: number) =>
        pitches.map((pitch) => ({ start, end, pitch, velocity }));
      const notes = [
        ...strum(0.05, 1, 0.75),
        ...strum(1, 2, 1),
        { start: 2, end: 2.4, pitch: 24, velocity: 0.75 },
        ...Array.from({ length: 16 }, (__, step) =>
          strum(2.5 + step * 0.11, 2.5 + (step + 0.5) * 0.11, 0.75),
        ).flat(),
      ];
      const { left, right, synth } = renderOffline(settings, notes, 8, { bpm: 136 });
      expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
      const loudest = decibels(Math.max(peak(left), peak(right)));
      expect(loudest).toBeLessThan(-3);
      expect(loudest).toBeGreaterThan(-15);
      // The held note, the scrape and the sixteenths are all heard.
      expect(level(left, 0.05, 0.15)).toBeGreaterThan(-45);
      expect(level(left, 2.1, 2.35)).toBeGreaterThan(-55);
      expect(level(left, 2.6, 4)).toBeGreaterThan(-45);
      expect(synth.finished).toBe(true);
      expect(Math.max(peak(left.subarray(7 * RATE)), peak(right.subarray(7 * RATE)))).toBe(0);
    },
  );

  it('plays the same samples every time', () => {
    for (const id of ['tight-riff', 'heavy-double', 'flanger-wall', 'talking-chords']) {
      const notes = [
        ...E_MINOR.map((pitch) => ({ start: 0.05, end: 0.6, pitch, velocity: 0.8 })),
        { start: 0.6, end: 0.9, pitch: 25, velocity: 0.8 },
        { start: 0.9, end: 1.4, pitch: 52, velocity: 1 },
      ];
      const first = renderOffline(values(id), notes, 2);
      const second = renderOffline(values(id), notes, 2, { block: 1024 });
      expect(second.left, id).toEqual(first.left);
      expect(second.right, id).toEqual(first.right);
    }
  });
});

describe('Ilmarinen and the host', () => {
  it('tells the host to play one note at a time in Mono and chords in Chords', () => {
    const base = engineValues(ilmarinen);
    expect(ilmarinenMonophonic({ ...base, voices: 0 })).toBe(true);
    expect(ilmarinenMonophonic({ ...base, voices: 1 })).toBe(false);
    expect(ilmarinen.monophonic).toBe(ilmarinenMonophonic);
    expect(ilmarinenMonophonic(values('singing-lead'))).toBe(true);
    expect(ilmarinenMonophonic(values('open-chords'))).toBe(false);
  });

  it('bends where a note overlaps the one before, as the host plays a mono track', () => {
    // An A3 of a beat and a B3 that starts before it ends: a bend of a whole tone
    const ppq = 480;
    const seconds = 60 / 120 / ppq;
    const written = [
      { tick: 0, duration: 500, pitch: 57, velocity: 96 },
      { tick: 480, duration: 960, pitch: 59, velocity: 96 },
    ];
    const played = [...monophonic(written, 4 * ppq)];
    expect(played).toMatchObject([
      { tick: 0, duration: 480, pitch: 57 },
      { tick: 480, pitch: 59, slideFrom: 57 },
    ]);
    const notes = (source: readonly (typeof played)[number][]) =>
      source.map(({ tick, duration, pitch, velocity, slideFrom }) => ({
        start: 0.05 + tick * seconds,
        end: 0.05 + (tick + duration) * seconds,
        pitch,
        velocity: velocity / 127,
        ...(slideFrom !== undefined && { slideFrom }),
      }));
    const settings = { ...values('tight-riff'), drive: 0, width: 0 };
    const bent = renderOffline(settings, notes(played), 1.6).left;
    expect(Math.abs(offset(bent, hz(59), 0.8, 0.7))).toBeLessThan(2);
    // The same two notes without the overlap are two picks, which is a burst of treble more.
    const picked = renderOffline(
      settings,
      notes(played.map((note) => ({ ...note, slideFrom: undefined }))),
      1.6,
    ).left;
    const burst = (audio: Float32Array) => octave(audio, 4000, 0.5, 0.7);
    expect(burst(bent)).toBeLessThan(burst(picked) - 10);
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
    const settings = engineValues(ilmarinen);

    // Without audio worklets the load fails and there is no voice.
    const old = {} as BaseAudioContext;
    await expect(ilmarinen.load(old)).rejects.toThrow();
    expect(ilmarinen.create(old, settings, 120)).toBeUndefined();

    // A load that failed can be tried again.
    const addModule = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const context = { audioWorklet: { addModule } } as unknown as BaseAudioContext;
    expect(ilmarinen.create(context, settings, 120)).toBeUndefined();
    await expect(ilmarinen.load(context)).rejects.toThrow('offline');
    expect(ilmarinen.create(context, settings, 120)).toBeUndefined();
    await Promise.all([ilmarinen.load(context), ilmarinen.load(context)]);
    await ilmarinen.load(context);
    expect(addModule).toHaveBeenCalledTimes(2);

    const voice = ilmarinen.create(context, settings, 132)!;
    const [node] = FakeNode.made;
    expect(voice.node).toBe(node);
    expect(node.name).toBe('ilmarinen');
    expect(node.options).toMatchObject({
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { values: settings, bpm: 132 },
    });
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
    let Processor!: new (options: unknown) => {
      port: {
        onmessage: (event: { data: unknown }) => void;
        postMessage: ReturnType<typeof vi.fn>;
      };
      process(
        inputs: unknown,
        outputs: Float32Array[][],
        parameters: Record<string, Float32Array>,
      ): boolean;
    };
    vi.stubGlobal(
      'AudioWorkletProcessor',
      class {
        readonly port = { onmessage: null, postMessage: vi.fn() };
      },
    );
    vi.stubGlobal('registerProcessor', (name: string, processor: typeof Processor) => {
      expect(name).toBe('ilmarinen');
      Processor = processor;
    });
    vi.stubGlobal('sampleRate', RATE);
    vi.stubGlobal('currentTime', 0);
    await import('./worklet.js');

    const settings = engineValues(ilmarinen);
    const processor = new Processor({ processorOptions: { values: settings, bpm: 132 } });
    const send = (data: unknown) => processor.port.onmessage({ data });
    let frame = 0;
    const block = () => {
      const output = [new Float32Array(128), new Float32Array(128)];
      vi.stubGlobal('currentTime', frame / RATE);
      frame += 128;
      return { alive: processor.process([], [output], {}), output };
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

    // Finish lets the string ring out. Then the processor says so once and stops.
    send({ type: 'finish' });
    expect(block().alive).toBe(true);
    let blocks = 0;
    while (block().alive) expect(++blocks).toBeLessThan(4000);
    expect(blocks).toBeGreaterThan(10);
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
      expect(cut.process([], [mono], {})).toBe(true);
      heard = Math.max(heard, peak(mono[0]));
    }
    expect(heard).toBeGreaterThan(0);
    cut.port.onmessage({ data: { type: 'silence' } });
    cut.port.onmessage({ data: { type: 'finish' } });
    for (let i = 0; i < 4; i++) cut.process([], [mono], {});
    expect(peak(mono[0])).toBe(0);
    expect(cut.process([], [mono], {})).toBe(false);
    cut.port.onmessage({ data: { type: 'clear' } });
  });
});
