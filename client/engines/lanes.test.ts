import { afterEach, describe, expect, it, vi } from 'vitest';
import { isControlLane } from '../../shared/project.js';
import { controlLane, engineValues, limitValue } from './engine.js';
import { LaneControls, laneParameters, NO_LANE } from './lane-controls.js';
import { engines } from './registry.js';
import { renderOffline as ilmarinen } from './ilmarinen/offline.js';
import { renderOffline as ilmatar } from './ilmatar/offline.js';
import { renderOffline as louhi } from './louhi/offline.js';
import { renderOffline as turso } from './turso/offline.js';
import { note, sound } from './turso/test-helpers.js';
import { note as ukkoNote, render as ukko } from './ukko/test-helpers.js';
import { renderOffline as vipunen } from './vipunen/offline.js';

const RATE = 48_000;
const automated = engines.filter((engine) => engine.automated);

/** Every control of an engine at its program, with some of them turned */
const values = (id: string, program?: string, turned: Record<string, number> = {}) =>
  engineValues(
    engines.find((engine) => engine.id === id)!,
    { program, values: turned } as never,
  );

/** The sharpest corner of the wave between two seconds. A click is far above what is around it. */
function corner(audio: Float32Array, from: number, to: number) {
  let sharpest = 0;
  for (let i = Math.round(from * RATE); i < to * RATE; i++) {
    const bend = audio[i + 3] - 3 * audio[i + 2] + 3 * audio[i + 1] - audio[i];
    sharpest = Math.max(sharpest, Math.abs(bend));
  }
  return sharpest;
}
/** A corner this small is about 95 dB below full scale. A sub alone is even smoother. */
const INAUDIBLE = 2e-5;
/** A wobble of Ukko with a sub under a filter that is nearly closed, which hides no click */
const DULL = {
  aLevel: 0.8,
  subLevel: 0.5,
  cutoff: 0.35,
  reso: 0.3,
  l1Sync: 4,
  l1Cut: 0.3,
  l1Rate: 0.6,
  mode: 1,
  fMode: 1,
};
const level = (audio: Float32Array, from: number, to: number) => {
  const part = audio.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return 10 * Math.log10(part.reduce((sum, x) => sum + x * x, 0) / part.length);
};

describe('lanes of an engine', () => {
  it('have names that no lane of a channel filter takes', () => {
    expect(engines.some(({ id }) => id === 'channel')).toBe(false);
  });

  it('are on the six instruments that have them so far', () => {
    expect(automated.map(({ id }) => id).sort()).toEqual([
      'ilmarinen',
      'ilmatar',
      'louhi',
      'turso',
      'ukko',
      'vipunen',
    ]);
  });

  it.each(automated.map((engine) => [engine.id, engine] as const))(
    'of %s turn controls that it has, and none that the studio reads itself',
    (_, engine) => {
      const initial = engineValues(engine);
      for (const id of engine.automated!) {
        const param = engine.params.find((param) => param.id === id)!;
        expect(param, id).toBeDefined();
        expect(param.hidden, id).toBeFalsy();
        expect(isControlLane(controlLane(engine, id)), id).toBe(true);
        expect(engine.lanes ?? [], id).not.toContain(id);
        // The value that means no lane is never one of the control.
        expect(param.min, id).toBeGreaterThan(NO_LANE);
        // The studio reads these of the panel, and a lane would not reach them.
        for (const value of [param.min, param.max]) {
          const turned = { ...initial, [id]: value };
          expect(engine.monophonic?.(turned), id).toEqual(engine.monophonic?.(initial));
          expect(engine.arpeggio?.(turned), id).toEqual(engine.arpeggio?.(initial));
        }
      }
    },
  );

  it('keep a value in the range of its control', () => {
    const knob = { id: 'a', label: 'A', group: 'G', min: -2, max: 2, initial: 0 };
    expect([-9, 0.3, 9].map((value) => limitValue(knob, value))).toEqual([-2, 0.3, 2]);
    expect(limitValue({ ...knob, options: ['a', 'b', 'c', 'd', 'e'] }, 1.6)).toBe(2);
  });

  it('go back to the panel where they end', () => {
    const turn = vi.fn();
    const controls = new LaneControls(['a', 'b'], { a: 0.1, b: 0.2 }, turn);
    const block = (a: number) => {
      turn.mockClear();
      controls.read({ a: Float32Array.of(a), b: Float32Array.of(NO_LANE) });
      return turn.mock.calls;
    };
    expect(block(NO_LANE)).toEqual([]);
    expect(block(0.5)).toEqual([['a', 0.5]]);
    controls.set({ a: 0.3 });
    expect(block(0.5)).toEqual([['a', 0.5]]);
    // Exactly the number of the panel, which a parameter would round to 32 bits
    expect(block(NO_LANE)).toEqual([['a', 0.3]]);
    expect(block(NO_LANE)).toEqual([]);
    expect(laneParameters(['a'])).toMatchObject([{ name: 'a', defaultValue: NO_LANE }]);
  });
});

describe('lanes on the audio thread', () => {
  afterEach(() => vi.unstubAllGlobals());

  type Processor = new (options: unknown) => {
    port: { onmessage: (event: { data: unknown }) => void };
    process(
      inputs: unknown,
      outputs: Float32Array[][],
      parameters: Record<string, Float32Array>,
    ): boolean;
  };

  it.each([
    ['turso', () => import('./turso/worklet.js'), 'wobble', 1],
    ['louhi', () => import('./louhi/worklet.js'), 'bar513', 0.25],
    ['ilmatar', () => import('./ilmatar/worklet.js'), 'bright', 1],
    ['vipunen', () => import('./vipunen/worklet.js'), 'formant', 7],
    ['ilmarinen', () => import('./ilmarinen/worklet.js'), 'tone', 1],
    ['ukko', () => import('./ukko/worklet.js'), 'cutoff', 0.25], // exact in the 32 bits of a parameter
  ] as const)('sound in %s as the control does', async (id, load, control, value) => {
    let Voice!: Processor & { parameterDescriptors: { name: string; defaultValue: number }[] };
    vi.stubGlobal(
      'AudioWorkletProcessor',
      class {
        readonly port = { onmessage: null, postMessage: vi.fn() };
      },
    );
    vi.stubGlobal('registerProcessor', (_: string, processor: typeof Voice) => {
      Voice = processor;
    });
    vi.stubGlobal('sampleRate', RATE);
    vi.resetModules();
    await load();
    const engine = engines.find((engine) => engine.id === id)!;
    const names = Voice.parameterDescriptors.map(({ name }) => name);
    expect(names).toEqual([...(engine.lanes ?? []), ...engine.automated!]);

    const play = (panel: Record<string, number>, lanes: Record<string, number>) => {
      const settings = { ...engineValues(engine), ...panel };
      const processor = new Voice({ processorOptions: { values: settings, bpm: 120 } });
      const at = (name: string) =>
        engine.lanes?.some((lane) => lane === name) ? settings[name] : NO_LANE;
      const parameters = Object.fromEntries(
        names.map((name) => [name, Float32Array.of(lanes[name] ?? at(name))]),
      );
      processor.port.onmessage({
        data: { type: 'notes', notes: [{ start: 0.02, end: 0.4, pitch: 45, velocity: 1 }] },
      });
      const heard: number[] = [];
      for (let block = 0; block < 100; block++) {
        vi.stubGlobal('currentTime', (block * 128) / RATE);
        const output = [new Float32Array(128), new Float32Array(128)];
        processor.process([], [output], parameters);
        heard.push(...output[0]);
      }
      return heard;
    };
    const plain = play({}, {});
    const laned = play({}, { [control]: value });
    expect(laned).not.toEqual(plain);
    // From the first block the lane is the same as the turned control, down to the sample.
    expect(laned).toEqual(play({ [control]: value }, {}));
  });
});

describe('lanes in the sound', () => {
  it('let each note of Turso wobble at its own rate', () => {
    const wobble = (wobbleRate: number) => sound('rolling-tide', { wobble: 1, wobbleRate });
    const rates = [0, 4, 2];
    const notes = rates.map((_, i) => note(i, i + 0.7));
    const moved = turso(wobble(0), notes, 3, {
      // The lane is a block ahead of the note.
      before: (synth, now) =>
        synth.turn('wobbleRate', rates[Math.floor(now + 128 / RATE + 1e-9)] ?? 2),
    }).left;
    rates.forEach((rate, i) => {
      const steady = turso(wobble(rate), notes, 3).left;
      const part = (audio: Float32Array) => audio.subarray(i * RATE, (i + 0.65) * RATE);
      const largest = part(moved).reduce(
        (max, x, at) => Math.max(max, Math.abs(x - part(steady)[at])),
        0,
      );
      expect(largest, `note ${i + 1}`).toBeLessThan(1e-3);
    });
  });

  it('let each note of Ukko wobble at its own rate, with either filter', () => {
    const rates = [4, 9, 6];
    const notes = rates.map((_, i) => ukkoNote(i, i + 0.7, 33));
    for (const fMode of [0, 1]) {
      const wobble = (l1Sync: number) => ({ ...DULL, l1Retrig: 1, fMode, l1Sync });
      const moved = ukko(wobble(rates[0]), notes, 3, {
        before: (synth, now) =>
          synth.turn('l1Sync', rates[Math.floor(now + 128 / RATE + 1e-9)] ?? 6),
      }).left;
      rates.forEach((rate, i) => {
        const steady = ukko(wobble(rate), notes, 3).left;
        const part = (audio: Float32Array) => audio.slice(i * RATE, (i + 0.65) * RATE);
        expect(part(moved), `filter ${fMode}, note ${i + 1}`).toEqual(part(steady));
      });
    }
  });

  it('turn De-ess and Smooth of Vipunen before the note that follows a rest', () => {
    const notes = [0, 2].map((start) => ({
      start,
      end: start + 0.4,
      pitch: 45,
      velocity: 1,
      lyric: { word: 'sister', part: 0 },
    }));
    for (const control of ['deess', 'smooth']) {
      const moved = vipunen({}, notes, 2.5, {
        before: (synth, now) => synth.turn(control, now + 128 / RATE < 2 ? 0 : 0.8),
      }).left;
      const second = (audio: Float32Array) => audio.slice(2 * RATE);
      const steady = vipunen({ [control]: 0.8 }, notes, 2.5).left;
      expect(second(moved), control).toEqual(second(steady));
    }
  });

  it('do not let the notes burst through a hiss when a lane turns De-ess on', () => {
    const word = { word: 'hush', part: 0 };
    const notes = [{ start: 0, end: 0.55, pitch: 45, velocity: 1, lyric: word }];
    for (const at of [0.02, 0.03, 0.04, 0.06]) {
      const moved = vipunen({}, notes, 0.6, {
        before: (synth, now) => synth.turn('deess', now < at ? 0 : 1),
      }).left;
      const still = [0, 1].map((deess) => vipunen({ deess }, notes, 0.6).left);
      const around = Math.max(...still.map((audio) => corner(audio, at, at + 0.03)));
      expect(corner(moved, at, at + 0.03), `at ${at} s`).toBeLessThan(1.2 * around);
    }
  });

  const word = { lyric: { word: 'ah', part: 0 } };
  const held = { start: 0, end: 2, pitch: 45, velocity: 1 };
  /** A held note whose control is turned at one second, all at once */
  const step = (id: string, control: string, from: number, to: number) => {
    const before = (synth: { turn(id: string, value: number): void }, now: number) =>
      synth.turn(control, now < 1 ? from : to);
    const initial = values(id, undefined, { [control]: from });
    if (id === 'turso')
      return turso(sound('rolling-tide', { [control]: from }), [note(0, 2)], 2, { before }).left;
    if (id === 'ukko') {
      // The rate of the knob is heard where the LFO is free of the tempo.
      const free = control === 'l1Rate' && { l1Sync: 0 };
      const sound = { ...DULL, ...free, [control]: from };
      return ukko(sound, [ukkoNote(0, 2, 33)], 2, { before }).left;
    }
    if (id === 'louhi') return louhi(initial, [held], 2, { before }).left;
    if (id === 'ilmatar') return ilmatar(initial, [{ ...held, ...word }], 2, { before }).left;
    if (id === 'vipunen') return vipunen(initial, [{ ...held, ...word }], 2, { before }).left;
    return ilmarinen(initial, [held], 2, { before }).left;
  };

  it.each(
    automated.flatMap(({ id, automated, params }) =>
      automated!.map((control) => {
        const { min, max } = params.find((param) => param.id === control)!;
        return [id, control, min, max] as const;
      }),
    ),
  )('do not click when %s turns %s in a held note', (id, control, min, max) => {
    for (const [from, to] of [
      [min, max],
      [max, min],
    ]) {
      const audio = step(id, control, from, to);
      const around = Math.max(corner(audio, 0.6, 0.98), corner(audio, 1.05, 1.5));
      expect(corner(audio, 0.99, 1.03), `${from} to ${to}`).toBeLessThan(
        Math.max(1.5 * around, INAUDIBLE),
      );
    }
  });

  it('keep a held note of Ilmatar about as loud when its color moves', () => {
    for (const control of ['bright', 'tension', 'size']) {
      const { min, max } = engines
        .find(({ id }) => id === 'ilmatar')!
        .params.find(({ id }) => id === control)!;
      const audio = step('ilmatar', control, min, max);
      const change = level(audio, 1.2, 1.9) - level(audio, 0.4, 0.95);
      expect(Math.abs(change), control).toBeLessThan(5);
    }
  });
});
