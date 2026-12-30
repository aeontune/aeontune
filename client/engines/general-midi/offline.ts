import { GM_PROGRAM_COUNT } from '../../../shared/general-midi.js';
import { GeneralMidiSynth } from './dsp.js';
import type { GmNote, GmValues } from './dsp.js';
import { GM_TONES } from './tones.js';

export interface OfflineOptions {
  rate?: number;
  /** Frames in a render call, as the audio thread would ask for them */
  block?: number;
  /** Gain of each program, in place of the measured levels */
  levels?: readonly number[];
  /** Called before the block that starts at the given second, to turn controls or cut notes */
  before?: (synth: GeneralMidiSynth, seconds: number) => void;
}

/** Render the instrument without an audio context, for tests and measurements. */
export function renderOffline(
  values: GmValues,
  notes: readonly GmNote[],
  seconds: number,
  { rate = 48_000, block = 128, levels, before }: OfflineOptions = {},
) {
  const synth = new GeneralMidiSynth(rate, values, levels);
  synth.add(notes);
  const frames = Math.round(seconds * rate);
  const output = new Float32Array(frames);
  for (let i = 0; i < frames; i += block) {
    before?.(synth, i / rate);
    synth.render(output.subarray(i, i + block), i / rate);
  }
  return { output, synth };
}

/** Seconds that the note of a level measurement is held: longer than the slowest attack */
export const REFERENCE_SECONDS = 2;
/** The peak that one note of every program is brought to, -12 dBFS */
export const REFERENCE_PEAK = 10 ** (-12 / 20);

/** The note that the level of a program is matched on: its typical pitch at full velocity */
export const referenceNote = (program: number): GmNote => ({
  start: 0,
  end: REFERENCE_SECONDS,
  pitch: GM_TONES[program].note,
  velocity: 1,
});

export function peak(audio: Float32Array, from = 0, to = audio.length) {
  let max = 0;
  for (let i = from; i < to; i++) max = Math.max(max, Math.abs(audio[i]));
  return max;
}

/** The measurement renders this quietly, so the limiter of the output does not touch it. */
const MEASURED_GAIN = 0.05;

/**
 * The gain that brings the reference note of every program to the reference peak. The table in
 * `levels.ts` is this list, written by `tools/write-gm-levels.ts`.
 */
export function measureLevels(rate = 48_000) {
  const quiet = Array.from({ length: GM_PROGRAM_COUNT }, () => MEASURED_GAIN);
  return quiet.map((_, program) => {
    const { output } = renderOffline({ program }, [referenceNote(program)], REFERENCE_SECONDS, {
      rate,
      levels: quiet,
    });
    return Number(((MEASURED_GAIN * REFERENCE_PEAK) / peak(output)).toFixed(4));
  });
}
