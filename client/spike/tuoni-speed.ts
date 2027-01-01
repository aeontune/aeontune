// The speed of Tuoni as a recording and as a model, measured in the browser that opens the
// listening page: what loading the kit costs, how long the page stands still for it, and what a
// knob that turns costs. It belongs to the spike for issue 227 and goes away with it.
import { decodeKit, shapeSample, voices } from '../drum-kit.js';
import type { Kit, Samples } from '../drum-kit.js';
import { clearRenders } from '../drum-synth/index.js';
import { DRUM_SETTINGS, SHAPED_DRUMS } from '../../shared/drum-shapes.js';
import type { DrumControl, DrumShape } from '../../shared/drum-shapes.js';

/** Hz of the context that is measured in: that of the studio on most machines */
export const SPEED_RATE = 48_000;
/** Loads after the first, and values of each knob from one end of its range to the other */
const AGAIN = 5;
const STEPS = 6;

export const median = (values: readonly number[]) =>
  values.length ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] : 0;

/**
 * The values of a knob that a turn from end to end asks for. None of them is the value at which
 * the knob changes nothing, because a sound as it is costs nothing.
 */
export function turns(control: DrumControl, steps = STEPS): number[] {
  const { min, max, initial } = DRUM_SETTINGS[control];
  return Array.from({ length: steps }, (_, step) => {
    const value = min + ((max - min) * (step + 0.5)) / steps;
    return value === initial ? value + (max - min) / (4 * steps) : value;
  });
}

export interface KitSpeed {
  /** Milliseconds until the kit can play: the first load of this page, and the median of later ones */
  first: number;
  again: number;
  /** The longest that the page did not answer during a later load, in milliseconds */
  stall: number;
  /** Megabytes of the audio buffers of the loaded kit */
  kept: number;
  /** Milliseconds for one turned sound by the name of the sound: the median and the slowest */
  turned: Record<string, { median: number; slowest: number }>;
}

/**
 * Runs work and listens to the page meanwhile: a message goes round as fast as the page answers,
 * and the longest wait between two of them is how long the page stood still.
 */
async function watched<T>(work: () => Promise<T>) {
  const { port1, port2 } = new MessageChannel();
  let stall = 0;
  let last = performance.now();
  let running = true;
  port1.onmessage = () => {
    const now = performance.now();
    stall = Math.max(stall, now - last);
    last = now;
    if (running) port2.postMessage(0);
  };
  port2.postMessage(0);
  const start = performance.now();
  const result = await work();
  const ms = performance.now() - start;
  // What ran in one piece right up to the end is seen by the next message only
  await new Promise((resolve) => setTimeout(resolve));
  stall = Math.max(stall, performance.now() - last);
  running = false;
  port1.close();
  port2.close();
  return { result, ms, stall };
}

const megabytes = (samples: Samples) =>
  [...new Set([...samples.values()].map(({ buffer }) => buffer))].reduce(
    (sum, buffer) => sum + buffer.length * buffer.numberOfChannels * 4,
    0,
  ) / 1e6;

function turned(context: BaseAudioContext, kit: Kit, samples: Samples) {
  const result: KitSpeed['turned'] = {};
  for (const [pitch, controls] of Object.entries(SHAPED_DRUMS)) {
    const sample = samples.get(Number(pitch));
    const voice = voices.find(({ pitches }) => pitches.includes(Number(pitch)));
    if (!sample || !voice) continue;
    const times: number[] = [];
    for (const control of controls)
      for (const value of turns(control)) {
        const shape: DrumShape = { [control]: value };
        const start = performance.now();
        shapeSample(context, kit, Number(pitch), sample, shape);
        times.push(performance.now() - start);
      }
    result[voice.name] = { median: median(times), slowest: Math.max(...times) };
  }
  return result;
}

/** The speed of one kit. `fresh` forgets what a model has rendered, so that each load is whole. */
export async function kitSpeed(kit: Kit, fresh: boolean): Promise<KitSpeed> {
  const context = () => new OfflineAudioContext(1, 1, SPEED_RATE);
  const load = () => {
    if (fresh) clearRenders();
    return watched(() => decodeKit(kit, context()));
  };
  const first = await load();
  const later = [];
  for (let run = 0; run < AGAIN; run++) later.push(await load());
  const { result: samples } = later[later.length - 1];
  return {
    first: first.ms,
    again: median(later.map(({ ms }) => ms)),
    stall: median(later.map(({ stall }) => stall)),
    kept: megabytes(samples),
    turned: turned(context(), kit, samples),
  };
}
