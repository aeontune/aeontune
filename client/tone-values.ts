import {
  activeCutoff,
  EQ_BANDS,
  eqActive,
  isBell,
  lowCutHz,
  TONE_LIMITS,
} from '../shared/channel-tone.js';
import type { ChannelTone, EqBandName } from '../shared/channel-tone.js';
import { MAX_TRIM_DB } from '../shared/project.js';

const hertz = (hz: number) =>
  hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(hz < 10_000 ? 2 : 1)} kHz`;

export const formatLowCut = (cutoff: number) => (cutoff === 0 ? 'Open' : hertz(lowCutHz(cutoff)));

/** A setting of the tone on a knob: its place there, and the value that is saved for a place */
interface ToneKnob {
  readonly label: string;
  /** Where the knob begins. It ends at 1. */
  readonly min: number;
  readonly step: number;
  turn(value: number): number;
  read(turned: number): number;
  format(turned: number): string;
}

/** A knob on which every octave, or every doubling, takes the same way */
function octaves(
  label: string,
  { min, max }: { min: number; max: number },
  digits: number,
  show: (value: number) => string,
): ToneKnob {
  const read = (turned: number) => Number((min * (max / min) ** turned).toPrecision(digits));
  return {
    label,
    min: 0,
    step: 0.005,
    turn: (value) => Math.log(value / min) / Math.log(max / min),
    read,
    format: (turned) => show(read(turned)),
  };
}

const percent = (label: string, max: number): ToneKnob => ({
  label,
  min: 0,
  step: 1 / max,
  turn: (value) => value / max,
  read: (turned) => Math.round(turned * max),
  format: (turned) => `${Math.round(turned * max)}%`,
});

/** Half decibels up to a limit on both sides, with 0 in the middle */
const halfDecibels = (label: string, max: number): ToneKnob => ({
  label,
  min: -1,
  step: 0.5 / max,
  turn: (value) => value / max,
  read: (turned) => Math.round(turned * max * 2) / 2 || 0,
  format(turned) {
    const value = this.read(turned);
    return `${value > 0 ? '+' : ''}${value.toFixed(1).replace('-', '−')} dB`;
  },
});

/** The trim of a channel, which the mixer shows beside its pan */
export const trimKnob = halfDecibels('Trim', MAX_TRIM_DB);

export const toneKnobs = {
  hz: octaves('Frequency', TONE_LIMITS.hz, 3, hertz),
  gainDb: halfDecibels('Gain', TONE_LIMITS.gainDb.max),
  q: octaves('Q', TONE_LIMITS.q, 2, (q) => q.toFixed(q < 1 ? 2 : 1)),
  width: percent('Width', TONE_LIMITS.width.max),
  spread: percent('Spread', TONE_LIMITS.spread.max),
};

/** The rate that the drawn curve is worked out for. Others differ a little in the top octave. */
const RATE = 48_000;
const warped = (hz: number) => Math.tan((Math.PI * Math.min(hz, RATE * 0.499)) / RATE);
/** The power of s² a + s b + c at a frequency as a multiple of the one that a filter is set to */
const power = (w: number, a: number, b: number, c: number) => (c - a * w * w) ** 2 + (b * w) ** 2;

function bandDb(name: EqBandName, tone: ChannelTone, hz: number) {
  const band = tone.eq?.[name];
  if (!band?.gainDb) return 0;
  const w = warped(hz) / warped(band.hz);
  const a = 10 ** (band.gainDb / 40);
  if (isBell(name)) {
    const q = band.q ?? 1;
    return 10 * Math.log10(power(w, 1, a / q, 1) / power(w, 1, 1 / (a * q), 1));
  }
  // The shelves of Web Audio have a slope of 1.
  const bend = Math.sqrt(2 * a);
  const flat = 20 * Math.log10(a);
  return name === 'low'
    ? flat + 10 * Math.log10(power(w, 1, bend, a) / power(w, a, bend, 1))
    : flat + 10 * Math.log10(power(w, a, bend, 1) / power(w, 1, bend, a));
}

/** Decibels that the low cut and the equalizer change a frequency by */
export function toneDb(tone: ChannelTone | undefined, hz: number, cutoff = activeCutoff(tone)) {
  let decibels = 0;
  if (cutoff > 0) {
    const order = (tone?.lowCut?.slope ?? 24) / 6;
    decibels -= 10 * Math.log10(1 + (warped(lowCutHz(cutoff)) / warped(hz)) ** (2 * order));
  }
  if (tone && eqActive(tone)) for (const name of EQ_BANDS) decibels += bandDb(name, tone, hz);
  return decibels;
}
