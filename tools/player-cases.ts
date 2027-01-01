import mixerSong from '../native/crates/aeon-play/tests/mixer-song.json' with { type: 'json' };
import type { ChannelOwner } from '../client/channel-owner.js';
import { Compressor } from '../client/effects/compressor.js';
import { Limiter } from '../client/effects/limiter.js';
import { Reverb } from '../client/effects/reverb.js';
import { VocalProcessor } from '../client/effects/vocal/vocal.js';
import { Width } from '../client/effects/width.js';
import {
  LoudnessSteps,
  loudnessOfSteps,
  measureLoudness,
  measurePeaks,
  SHORT_TERM_STEP_COUNT,
} from '../shared/loudness.js';
import { engineValues, formatValue } from '../client/engines/engine.js';
import type { InstrumentEngine } from '../client/engines/engine.js';
import c64 from '../client/engines/c64/engine.js';
import ilmarinen from '../client/engines/ilmarinen/engine.js';
import kullervo from '../client/engines/kullervo/engine.js';
import louhi from '../client/engines/louhi/engine.js';
import otava from '../client/engines/otava/engine.js';
import ukko from '../client/engines/ukko/engine.js';
import { effectKnob } from '../client/effect-values.js';
import {
  controlName,
  formatPosition,
  laneAt,
  laneChoices,
  laneControl,
  lanePositions,
  laneSteps,
  trackLanes,
} from '../client/lane-values.js';
import { lanePoints } from '../client/channel-owner.js';
import { formatCutoff, formatResonance, openCutoff } from '../client/filter-values.js';
import { formatLowCut, toneDb, toneKnobs } from '../client/tone-values.js';
import {
  EFFECT_SETTINGS,
  EFFECT_TYPES,
  MAX_CHANNEL_EFFECTS,
  newEffect,
} from '../shared/channel-effects.js';
import { DEFAULT_EQ, EQ_BANDS, toneTurned } from '../shared/channel-tone.js';
import type { ChannelTone } from '../shared/channel-tone.js';
import { VOCAL_PRESETS } from '../shared/vocal.js';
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

/** What a knob makes of its places: a value, its words and the place of that value */
function turns(knob: {
  label: string;
  min?: number;
  step: number;
  turn: (value: number) => number;
  read: (turned: number) => number;
  format: (turned: number) => string;
}) {
  const { label, min = 0, step } = knob;
  const places = Array.from({ length: TEXTS + 1 }, (_, at) =>
    steady(min + ((1 - min) * at) / TEXTS),
  );
  return {
    label,
    min,
    step: steady(step),
    turns: places.map((place) => {
      const value = steady(knob.read(place));
      const back = knob.turn(value);
      return [place, value, knob.format(back), steady(back)];
    }),
  };
}

const TONES: readonly ChannelTone[] = [
  {},
  { lowCut: { cutoff: 0.4, slope: 48 } },
  { lowCut: { cutoff: 0.6, slope: 12 }, bypass: true },
  {
    eq: {
      low: { hz: 120, gainDb: 6 },
      lowMid: { hz: 400, gainDb: -9, q: 2.5 },
      highMid: { hz: 2500, gainDb: 4.5, q: 0.5 },
      high: { hz: 9000, gainDb: -12 },
    },
  },
  { width: 100, spread: 0, eq: { low: { hz: 50, gainDb: 0 } } },
  { spread: 20 },
  { width: 60 },
];

/** The knobs of a channel, the curve of its tone, and its effects as they are added */
function channel() {
  const same = (value: number) => value;
  const share = (label: string, format: (value: number) => string) =>
    turns({ label, step: 0.01, turn: same, read: same, format });
  const tone = (id: keyof typeof toneKnobs) => {
    const knob = toneKnobs[id];
    return turns({ ...knob, format: (turned) => knob.format(turned) });
  };
  const hz = Array.from({ length: 25 }, (_, at) => steady(20 * 1000 ** (at / 24)));
  return {
    knobs: {
      cutoff: share('Cutoff', formatCutoff),
      resonance: share('Resonance', formatResonance),
      lowCut: share('Cutoff', formatLowCut),
      hz: tone('hz'),
      gainDb: tone('gainDb'),
      q: tone('q'),
      width: tone('width'),
      spread: tone('spread'),
    },
    open: [openCutoff('lowpass'), openCutoff('highpass')],
    bands: EQ_BANDS.map((name) => DEFAULT_EQ[name]),
    tones: TONES.map((tone) => ({
      tone,
      turned: toneTurned(tone),
      curve: hz.map((hz) => [hz, steady(toneDb(tone, hz))]),
    })),
    maxEffects: MAX_CHANNEL_EFFECTS,
    effects: EFFECT_TYPES.map((type) => {
      const effect = newEffect(type, 'new');
      const settings = Object.keys(EFFECT_SETTINGS) as (keyof typeof EFFECT_SETTINGS)[];
      return {
        effect,
        knobs: settings
          .filter((id) => id in effect)
          .map((id) => ({ id, ...turns(effectKnob(id)) })),
      };
    }),
    vocalPresets: VOCAL_PRESETS.map(({ name, values }) => ({ name, values })),
  };
}

/** The loudness of the last 3 seconds after each part of a sound, as the master meter reads it */
function shortTerm(sound: Sound) {
  const meter = new LoudnessSteps(RATE, 2);
  const steps: number[] = [];
  return Array.from({ length: 7 }, (_, part) => {
    const from = part * FRAMES;
    meter.add(
      sound.map((side) => side.subarray(from, from + FRAMES)),
      (energy) => {
        steps.push(energy);
        if (steps.length > SHORT_TERM_STEP_COUNT) steps.shift();
      },
    );
    return loudnessOfSteps(steps, meter.frames);
  });
}

/** The engines that the player has. A new one gets a line here and in `instruments.rs`. */
/** The lanes of the tracks and groups of a song: their names, and where they stand */
function lanes() {
  const owners = [...mixerSong.tracks, ...mixerSong.groups] as unknown as readonly ChannelOwner[];
  const basses = ['acid', 'turso'].map(
    (presetId) => ({ ...owners[2], presetId }) as unknown as ChannelOwner,
  );
  const organ = { ...owners[0], presetId: 'louhi', patch: undefined } as unknown as ChannelOwner;
  const drums = { ...owners[7], channel: 9 } as unknown as ChannelOwner;
  return [...owners, ...basses, organ, drums].map((owner) => ({
    owner,
    lanes: trackLanes(owner).map((lane) => {
      const control = laneControl(owner, lane);
      const points = lanePositions(control, lanePoints(owner, lane) ?? []);
      return {
        lane,
        name: controlName(owner, lane) ?? null,
        steps: laneSteps(control) ?? null,
        texts: control ? [0, 0.3, 0.5, 1].map((at) => formatPosition(control, at)) : null,
        at: points.length
          ? [1000, 2000, 7000].map((tick) => steady(laneAt(control, points, tick, 0)))
          : null,
      };
    }),
    // The names of the lanes that every track has stand in the interface.
    choices: laneChoices(owner, (lane) => controlName(owner, lane) ?? lane),
  }));
}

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
    shortTerm: shortTerm(parts()),
    vocalHard: vocal({ ...sung, deEss: 50, compress: 60, double: 15 }),
    vocalSoft: vocal({ ...treated, deEss: 0, compress: 0, double: 0 }),
    channel: channel(),
    lanes: lanes(),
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
