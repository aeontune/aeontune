import { Compressor } from '../client/effects/compressor.js';
import { Limiter } from '../client/effects/limiter.js';
import { Reverb } from '../client/effects/reverb.js';
import { VocalProcessor } from '../client/effects/vocal/vocal.js';
import { Width } from '../client/effects/width.js';
import { measureLoudness, measurePeaks } from '../shared/loudness.js';
import { engineValues, formatValue } from '../client/engines/engine.js';
import type { InstrumentEngine } from '../client/engines/engine.js';
import c64 from '../client/engines/c64/engine.js';
import ilmarinen from '../client/engines/ilmarinen/engine.js';
import kullervo from '../client/engines/kullervo/engine.js';
import louhi from '../client/engines/louhi/engine.js';
import otava from '../client/engines/otava/engine.js';
import ukko from '../client/engines/ukko/engine.js';
import { DRUM_KNOBS } from '../client/drum-knobs.js';
import { drumControls, KITS } from '../client/drum-sounds.js';
import { DRUM_CONTROLS, DRUM_SETTINGS } from '../shared/drum-shapes.js';
import { groupColumns, knobValue, panelGroups } from '../client/rack/patch.js';

/*
 * What the effects of the web version make of known sounds. The player in
 * `native/crates/aeon-play` has to give the same samples, and its tests read these cases.
 */

const RATE = 48_000;
const BLOCK = 128;
const BLOCKS = 190;
const FRAMES = BLOCKS * BLOCK;
/** One frame in so many is kept, which is enough to notice any other one. */
const EVERY = 29;

/** Positions of a knob whose text is a case */
const TEXTS = 40;

/** Without the last digits, in which processors differ */
const steady = (value: number) => Math.round(value * 1e9) / 1e9;

/** What the knobs of an engine say: all over their range, and at the values of its programs */
function texts(engine: InstrumentEngine) {
  const knobs = engine.params.filter((param) => !param.options);
  return knobs.map((param) => {
    const places = Array.from({ length: TEXTS + 1 }, (_, at) => knobValue(param, at / TEXTS));
    const programs = engine.programs.map(({ values }) => values[param.id] ?? param.initial);
    const values = [...new Set([...places, ...programs].map(steady))];
    return {
      id: param.id,
      drawbar: param.drawbar ?? false,
      texts: values.map((value) => [value, formatValue(param, value)]),
    };
  });
}

/** What the knobs of a drum machine make of their places, and which sounds have them */
const drums = () => ({
  knobs: DRUM_CONTROLS.map((id) => {
    const { label, step, place, amount, format } = DRUM_KNOBS[id];
    const at = Array.from({ length: TEXTS + 1 }, (_, turn) => turn / TEXTS);
    return {
      id,
      label,
      step,
      initial: DRUM_SETTINGS[id].initial,
      turns: at.map((turn) => [
        turn,
        amount(turn),
        format(amount(turn)),
        steady(place(amount(turn))),
      ]),
    };
  }),
  kits: KITS.map((kit) => ({
    id: kit,
    controls: [35, 36, 38, 39, 42, 44, 46].map((pitch) => [pitch, drumControls(kit, pitch)]),
  })),
});

/** The engines that the player has. A new one gets a line here and in `instruments.rs`. */
const ENGINES: readonly InstrumentEngine[] = [otava, ukko, louhi, kullervo, ilmarinen, c64];

function randomNoise(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2_147_483_648 - 1;
  };
}

/** Hits of noise that fall silent, other ones on each side. Above full scale at their start. */
export function hits() {
  const noise = randomNoise(7);
  const left = new Float32Array(FRAMES);
  const right = new Float32Array(FRAMES);
  for (let frame = 0; frame < FRAMES; frame++) {
    const fall = Math.max(0, 1 - (frame % 6000) / 2500);
    left[frame] = 1.3 * fall * fall * noise();
    right[frame] = 0.9 * fall * fall * noise();
  }
  return [left, right];
}

/** A voice that glides around notes, with an S and a pause */
export function voice() {
  const noise = randomNoise(9);
  const sound = new Float32Array(FRAMES);
  let phase = 0;
  for (let frame = 0; frame < FRAMES; frame++) {
    const swing = Math.abs(((frame / 5000) % 2) - 1);
    phase += (196 + 30 * swing) / RATE;
    phase -= Math.floor(phase);
    const hiss = noise();
    if (frame < 9000 || frame >= 14_000) sound[frame] = 0.3 * (2 * phase - 1);
    else if (frame < 12_000) sound[frame] = 0.2 * hiss;
  }
  return [sound, sound];
}

type Sound = readonly Float32Array[];

/** Run an effect over a sound block by block and keep some of its frames. */
function run(input: Sound, process: (input: Float32Array[], output: Float32Array[]) => void) {
  const output = [new Float32Array(FRAMES), new Float32Array(FRAMES)];
  for (let from = 0; from < FRAMES; from += BLOCK) {
    const part = (sound: Sound) => sound.map((channel) => channel.subarray(from, from + BLOCK));
    process(part(input), part(output));
  }
  return output.map((channel) => Array.from(channel).filter((_, frame) => frame % EVERY === 0));
}

/** Three seconds and more in parts of different levels, one of them below each gate */
function parts() {
  const levels = [0.5, 0.0001, 0.02, 0.8, 0.3, 0.5, 0.002];
  return hits().map((side) =>
    Float32Array.from(levels.flatMap((x) => Array.from(side, (y) => x * y))),
  );
}

const loudness = (sound: Sound) => [
  measureLoudness(sound, RATE).integrated,
  measurePeaks(sound).truePeak,
];

const compression = { thresholdDb: -24, ratio: 4, attack: 0.01, release: 0.15 };
const sung = { root: 2, scale: 'minor', tune: 100, speedMs: 0 } as const;
const treated = { root: 0, scale: 'major', tune: 60, speedMs: 120 } as const;

export function playerCases() {
  const compressor = new Compressor(RATE);
  const reverb = new Reverb(RATE);
  const width = new Width(RATE);
  const limiter = new Limiter(RATE);
  const vocal = (settings: Parameters<VocalProcessor['process']>[3]) => {
    const processor = new VocalProcessor(RATE);
    return run(voice(), (input, [left, right]) => processor.process(input, left, right, settings));
  };
  return {
    every: EVERY,
    compressor: run(hits(), (input, [change]) => compressor.process(input, change, compression))[0],
    reverb: run(hits(), (input, [left, right]) => reverb.process(input, left, right, 1.8, 0.5)),
    width: run(hits(), (input, [left, right]) => width.process(input, left, right, 1.4, 0.6)),
    limiter: run(hits(), (input, output) =>
      limiter.process(input, output, { gainDb: 3.233, ceilingDb: -1 }),
    ),
    loudness: [hits(), voice(), parts()].map(loudness),
    vocalHard: vocal({ ...sung, deEss: 50, compress: 60, double: 15 }),
    vocalSoft: vocal({ ...treated, deEss: 0, compress: 0, double: 0 }),
    drums: drums(),
    engines: ENGINES.map((engine) => ({
      id: engine.id,
      automated: engine.automated ?? [],
      panel: panelGroups(engine.params).map(({ group, params }) => [
        group,
        groupColumns(params),
        params.length,
      ]),
      knobs: texts(engine),
      programs: engine.programs.map(({ id }) => {
        const values = engineValues(engine, { program: id, values: {} });
        return {
          id,
          values: engine.params.map((param) => values[param.id]),
          arpeggio: engine.arpeggio?.(values) ?? null,
          monophonic: engine.monophonic?.(values) ?? false,
        };
      }),
    })),
  };
}
