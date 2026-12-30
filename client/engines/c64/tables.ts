/**
 * Wave tables: the trick that gives the sounds of the machine their attack. A music routine on
 * the C-64 writes a new waveform and pitch to a voice on every frame of the screen, 50 times a
 * second, from a short table: a frame of noise before the tone, an octave leap, the notes of a
 * chord in turn, or a drum made of noise and a falling pulse.
 *
 * The position of a table in the list is saved in projects, so tables are added at the end.
 */

export interface TableStep {
  /** Waveform bits of the control register, in place of the waveform of the oscillator */
  readonly wave?: number;
  /** Semitones above the played note */
  readonly semi?: number;
  /** A fixed pitch as a MIDI note, whatever note is played */
  readonly fixed?: number;
}

export interface WaveTable {
  readonly name: string;
  readonly steps: readonly TableStep[];
  /** The step that follows the last one. Without it the last step stays. */
  readonly loop?: number;
}

const TRIANGLE = 0x10;
const SAW = 0x20;
const PULSE = 0x40;
const NOISE = 0x80;

const chord = (name: string, ...semitones: number[]): WaveTable => ({
  name,
  steps: semitones.map((semi) => ({ semi })),
  loop: 0,
});

export const WAVE_TABLES: readonly WaveTable[] = [
  { name: 'Off', steps: [{}] },
  { name: 'Octave blip', steps: [{ semi: 12 }, {}] },
  { name: 'Fifth blip', steps: [{ semi: 7 }, {}] },
  { name: 'Noise click', steps: [{ wave: NOISE, fixed: 108 }, {}] },
  { name: 'Pulse start', steps: [{ wave: PULSE }, { wave: PULSE }, {}] },
  { name: 'Saw start', steps: [{ wave: SAW }, { wave: SAW }, {}] },
  chord('Major', 0, 4, 7),
  chord('Minor', 0, 3, 7),
  chord('Sus 4', 0, 5, 7),
  chord('Diminished', 0, 3, 6),
  chord('Seventh', 0, 4, 7, 10),
  chord('Minor 7th', 0, 3, 7, 10),
  chord('Octaves', 0, 12),
  chord('Fifths', 0, 7, 12),
  {
    name: 'Kick',
    steps: [
      { wave: NOISE, fixed: 104 },
      { wave: PULSE, semi: 14 },
      { wave: PULSE, semi: 8 },
      { wave: PULSE, semi: 3 },
      { wave: TRIANGLE, semi: 0 },
      { wave: TRIANGLE, semi: -3 },
      { wave: TRIANGLE, semi: -5 },
    ],
  },
  {
    name: 'Snare',
    steps: [
      { wave: NOISE, fixed: 106 },
      { wave: PULSE, semi: 7 },
      { wave: PULSE, semi: 2 },
      { wave: NOISE, fixed: 100 },
      { wave: NOISE, fixed: 96 },
      { wave: NOISE, fixed: 92 },
    ],
  },
  {
    name: 'Tom',
    steps: [
      { wave: NOISE, fixed: 96 },
      { wave: TRIANGLE, semi: 5 },
      { wave: TRIANGLE, semi: 3 },
      { wave: TRIANGLE, semi: 1 },
      { wave: TRIANGLE, semi: 0 },
    ],
  },
];

/** The step of a table that plays on a frame, counted from the start of the note */
export function tableStep(table: WaveTable, frame: number): TableStep {
  const { steps, loop } = table;
  if (frame < steps.length) return steps[Math.max(0, frame)];
  if (loop === undefined || loop >= steps.length) return steps[steps.length - 1];
  return steps[loop + ((frame - steps.length) % (steps.length - loop))];
}
