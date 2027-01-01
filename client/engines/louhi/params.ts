import type { EngineParam } from '../engine.js';

/**
 * The controls of Louhi and the curves that turn a control position into a physical value. The
 * panel and the signal model both read them from here, so what a knob shows is what it does.
 */

/**
 * The drawbars from low to high: the length of the pipe that would sound the tone, in feet, as
 * organs name them, the harmonic of the lowest one, and its distance from the key in semitones.
 */
export const DRAWBARS = [
  { id: 'bar16', label: '16′', harmonic: 1, semitones: -12 },
  { id: 'bar513', label: '5⅓′', harmonic: 3, semitones: 7 },
  { id: 'bar8', label: '8′', harmonic: 2, semitones: 0 },
  { id: 'bar4', label: '4′', harmonic: 4, semitones: 12 },
  { id: 'bar223', label: '2⅔′', harmonic: 6, semitones: 19 },
  { id: 'bar2', label: '2′', harmonic: 8, semitones: 24 },
  { id: 'bar135', label: '1⅗′', harmonic: 10, semitones: 28 },
  { id: 'bar113', label: '1⅓′', harmonic: 12, semitones: 31 },
  { id: 'bar1', label: '1′', harmonic: 16, semitones: 36 },
] as const;
/** The tones that the percussion can strike, each of them the tone of a drawbar */
export const STRIKES = ['8′', '5⅓′', '4′', '2⅔′'] as const;
/** The drawbar of each of them, as its place in the list above */
export const STRIKE_BARS = [2, 1, 3, 4] as const;
export const STRIKE_MODES = ['Every', 'First'] as const;
export const MOVEMENTS = ['Off', 'Chorus', 'Rotary'] as const;
export const SPEEDS = ['Slow', 'Fast'] as const;
export const ARP_MODES = ['Off', 'Up', 'Down', 'Up-down', 'Random'] as const;
export const ARP_RATES = ['1/4', '1/8', '1/8T', '1/16', '1/16T', '1/32'] as const;
/** Steps in a whole note, by position of the arpeggiator Rate switch */
export const ARP_DIVISIONS = [4, 8, 12, 16, 24, 32] as const;
export const PLAY_MODES = ['Poly', 'Mono'] as const;

/** The velocity at which the knobs stand as they are: a plain note of the step editor */
export const PLAIN_VELOCITY = 96 / 127;
/** Decibels between a silent velocity and a full one at full Velocity */
export const VELOCITY_DECIBELS = 30;
export const DRIVE_DECIBELS = 36;
/** Decibels between two of the eight steps of a drawbar */
export const STEP_DECIBELS = 3;

const log = (value: number, low: number, high: number) =>
  Math.log(value / low) / Math.log(high / low);
/** The gain of a drawbar: 3 dB for each of its eight steps, and down to nothing in the first */
export const barGain = (position: number) => {
  const steps = 8 * position;
  const gain = 10 ** ((STEP_DECIBELS * (Math.max(1, steps) - 8)) / 20);
  return steps < 1 ? gain * Math.max(0, steps) : gain;
};
/** The position of a drawbar for a level in decibels, from -21 to 0 */
export const barPosition = (decibels: number) => 1 + decibels / (8 * STEP_DECIBELS);
/**
 * Seconds in which the percussion falls to a tenth. Organ basses are also played with a strike
 * that hardly falls within a note, so the longest time is well beyond one.
 */
export const strikeSeconds = (position: number) => 0.03 * 100 ** position;
export const strikePosition = (seconds: number) => log(seconds, 0.03, 3);
export const attackSeconds = (position: number) => 0.001 * 500 ** position;
export const attackPosition = (seconds: number) => log(seconds, 0.001, 0.5);
/** Seconds in which the held tone falls to a tenth of the way to its Hold level */
export const fadeSeconds = (position: number) => 0.05 * 80 ** position;
export const fadePosition = (seconds: number) => log(seconds, 0.05, 4);
/** Seconds in which a released note falls to a tenth */
export const releaseSeconds = (position: number) => 0.006 * 200 ** position;
export const releasePosition = (seconds: number) => log(seconds, 0.006, 1.2);
export const clickHz = (position: number) => 500 * 16 ** position;
export const clickPosition = (hz: number) => log(hz, 500, 8000);
/** The corner of the filter, on the scale of the channel filter, as on Turso */
export const cutoffHz = (position: number) => 80 * 250 ** position;
export const cutoffPosition = (hz: number) => log(hz, 80, 20_000);
/** Octaves that the envelope opens the filter at full Env */
export const ENVELOPE_OCTAVES = 6;
/** Octaves between a silent velocity and a full one at full Vel filter */
export const VELOCITY_OCTAVES = 5;
/** Seconds in which the filter envelope falls to a tenth */
export const sweepSeconds = (position: number) => 0.03 * 60 ** position;
export const sweepPosition = (seconds: number) => log(seconds, 0.03, 1.8);
/** Seconds in which a slide covers most of the way to its note */
export const slideSeconds = (position: number) => 0.01 * 40 ** position;
export const slidePosition = (seconds: number) => log(seconds, 0.01, 0.4);

const percent = (value: number) => `${Math.round(value * 100)}%`;
const hertz = (hz: number) =>
  hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(1)} kHz`;
const time = (seconds: number) =>
  seconds < 0.01
    ? `${(seconds * 1000).toFixed(1)} ms`
    : seconds < 1
      ? `${Math.round(seconds * 1000)} ms`
      : `${seconds.toFixed(1)} s`;

const knob = (
  group: string,
  id: string,
  label: string,
  initial: number,
  format: (value: number) => string = percent,
): EngineParam => ({ id, label, group, min: 0, max: 1, initial, format });
const choice = (
  group: string,
  id: string,
  label: string,
  options: readonly string[],
  initial = 0,
  min = 0,
): EngineParam => ({ id, label, group, min, max: min + options.length - 1, initial, options });

/** How far each drawbar is pulled out of itself: 16′, 5⅓′ and 8′, as most organ basses start */
const PULLED: Readonly<Record<string, number>> = { bar16: 1, bar513: 0.75, bar8: 1 };

export const LOUHI_PARAMS: readonly EngineParam[] = [
  ...DRAWBARS.map(({ id, label }) => ({
    ...knob('Drawbars', id, label, PULLED[id] ?? 0, (value) => (8 * value).toFixed(1)),
    drawbar: true,
  })),
  knob('Percussion', 'percussion', 'Level', 0.5),
  choice('Percussion', 'harmonic', 'Harmonic', STRIKES, 3),
  knob('Percussion', 'strike', 'Strike', 0.2),
  knob('Percussion', 'percussionDecay', 'Decay', strikePosition(0.2), (p) =>
    time(strikeSeconds(p)),
  ),
  choice('Percussion', 'percussionMode', 'Plays on', STRIKE_MODES),
  knob('Key', 'click', 'Click', 0.1),
  knob('Key', 'clickTone', 'Click tone', clickPosition(2500), (p) => hertz(clickHz(p))),
  knob('Key', 'attack', 'Attack', attackPosition(0.002), (p) => time(attackSeconds(p))),
  knob('Key', 'fade', 'Fade', fadePosition(0.5), (p) => time(fadeSeconds(p))),
  knob('Key', 'hold', 'Hold', 1),
  knob('Key', 'release', 'Release', releasePosition(0.03), (p) => time(releaseSeconds(p))),
  knob('Tone', 'drive', 'Drive', 0, (p) => `${(DRIVE_DECIBELS * p).toFixed(1)} dB`),
  knob('Tone', 'cutoff', 'Cutoff', 1, (p) => hertz(cutoffHz(p))),
  knob('Tone', 'resonance', 'Resonance', 0),
  knob('Tone', 'envMod', 'Env', 0, (p) => `${(ENVELOPE_OCTAVES * p).toFixed(1)} oct`),
  knob('Tone', 'envDecay', 'Env decay', sweepPosition(0.16), (p) => time(sweepSeconds(p))),
  choice('Movement', 'movement', 'Type', MOVEMENTS),
  knob('Movement', 'depth', 'Depth', 0.7),
  choice('Movement', 'speed', 'Speed', SPEEDS),
  choice('Playing', 'mode', 'Mode', PLAY_MODES),
  knob('Playing', 'slide', 'Slide', slidePosition(0.06), (p) => time(slideSeconds(p))),
  knob('Playing', 'velocityPercussion', 'Vel percussion', 0.3),
  knob('Playing', 'velocityStrike', 'Vel strike', 0),
  knob('Playing', 'velocityFilter', 'Vel filter', 0),
  knob('Playing', 'velocityLevel', 'Vel level', 0.3),
  choice('Arp', 'arpMode', 'Mode', ARP_MODES),
  choice('Arp', 'arpRate', 'Rate', ARP_RATES, 3),
  choice('Arp', 'arpOctaves', 'Octaves', ['1', '2', '3', '4'], 1, 1),
  {
    ...knob('Arp', 'arpGate', 'Gate', 60, (value) => `${Math.round(value)}%`),
    min: 5,
    max: 100,
  },
  knob('Output', 'volume', 'Volume', 0.7),
];

/** The controls with a lane of their own, whose names have the engine in front (ADR 0025) */
export const LOUHI_AUTOMATED = [
  'bar16',
  'bar513',
  'bar8',
  'percussion',
  'percussionDecay',
  'strike',
  'cutoff',
  'speed',
] as const;

/** The value of every control where nothing else is given */
export const LOUHI_INITIAL: Readonly<Record<string, number>> = Object.fromEntries(
  LOUHI_PARAMS.map(({ id, initial }) => [id, initial]),
);
