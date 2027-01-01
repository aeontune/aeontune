import type { Arpeggio } from '../../shared/articulation.js';
import type { InstrumentPatch } from '../../shared/instrument-patch.js';
import type { SungLyric } from '../../shared/lyrics.js';
import type { ControlLane, ControlParameter } from '../../shared/project.js';
import type { SamplerSlice } from '../../shared/sampler.js';
import { portable } from './portable.js';

/**
 * The contract between the studio and a synth engine. An engine lives in a folder of its own,
 * `client/engines/<id>/`, and its `engine.ts` exports an InstrumentEngine as the default. The
 * registry finds it there, so adding an engine changes no shared file.
 */

/** One control of an engine. The instrument rack draws its panel from these. */
export interface EngineParam {
  readonly id: string;
  readonly label: string;
  /** Controls with the same group share a section of the panel, in the order they are listed */
  readonly group: string;
  readonly min: number;
  readonly max: number;
  readonly initial: number;
  /** Positions of a switch, from min in steps of 1. A control without them is a knob. */
  readonly options?: readonly string[];
  /** The value as the panel shows it, such as "1.2 kHz". Percent of the range without it. */
  readonly format?: (value: number) => string;
  /** Drawn as a drawbar, which is pulled down for more, and not as a knob */
  readonly drawbar?: boolean;
  /**
   * A value that only programs set and the panel does not draw, such as the number of the program
   * for an engine whose sounds are a table and not a position of its knobs.
   */
  readonly hidden?: boolean;
}

/** A named sound: values for some or all controls. The others take their initial value. */
export interface EngineProgram {
  readonly id: string;
  readonly name: string;
  /** Programs with the same category are listed together, such as "Arp", "Bass" or "Riser" */
  readonly category: string;
  readonly values: Readonly<Record<string, number>>;
}

/** A value for every control of the engine */
export type EngineValues = Readonly<Record<string, number>>;

/** A note on the audio clock, in seconds */
export interface EngineNote {
  readonly start: number;
  readonly end: number;
  readonly pitch: number;
  /** From 0 to 1 */
  readonly velocity: number;
  /** The pitch that a legato note glides from */
  readonly slideFrom?: number;
  /** The beat of the song on which it starts, for an engine whose movement follows the bars */
  readonly beat?: number;
  /** What the note says, for an engine that speaks: its piece of the words and their word */
  readonly lyric?: SungLyric;
  /** The loop that the note plays, for a sampler, unless it is the first one of the track */
  readonly loop?: string;
}

/** What an engine that speaks adds to the contract: its notes carry words. */
export interface EngineLyrics {
  /**
   * A line of words as one piece for each note, in the language of these values. A piece that
   * ends in a hyphen is part of a word that the next piece carries on.
   */
  split(text: string, values: EngineValues): readonly string[];
}

/** The recording of a loop of a sampler, with its slices in frames at the rate of the project */
export interface EngineSample {
  readonly buffer: AudioBuffer;
  /** The rate that the slices are counted in, which the decoded recording may not have */
  readonly sampleRate: number;
  readonly slices: readonly SamplerSlice[];
}

/**
 * The loops of a sampler whose sound is at hand by their ID, with the first loop of the track under
 * FIRST_LOOP. Loops can share a recording.
 */
export type EngineLoops = ReadonlyMap<string, EngineSample>;

/**
 * The sound of one track. It plays every note of the track, with as many voices as it needs,
 * and renders on the audio thread. Notes arrive up to 1.5 seconds before they start.
 */
export interface EngineVoice {
  /** Output, mono or stereo. The channel filter, inserts, fader and pan follow it. */
  readonly node: AudioNode;
  /** Turn the controls while notes sound, without clicks. */
  set(values: EngineValues): void;
  /**
   * The fader level of the channel: 0 while the track is muted or another track plays solo. Only
   * for a voice whose sound does not pass through its node, such as one that plays external gear.
   */
  level?(gain: number): void;
  /** Only for a sampler: the loops that it plays, or nothing while no sound is at hand */
  sample?(loops: EngineLoops | undefined): void;
  /**
   * The parameter that a lane of the track moves, for each name in the `lanes` of the engine and
   * each ID in `automated`
   */
  lane?(name: string): AudioParam;
  add(note: EngineNote): void;
  /** Forget the notes that have not started. Sounding notes run to their end. */
  clear(): void;
  /** Cut all sound within a few milliseconds and forget every note. */
  silence(): void;
  /** Let the notes and their tails end, then free the processor and call back. */
  finish(ended?: () => void): void;
  /**
   * Resolves when the audio thread has taken everything that was sent before. An offline render
   * waits for it, because it computes faster than notes travel.
   */
  synced(): Promise<void>;
  /** Silence and free the processor. */
  stop(): void;
}

export interface InstrumentEngine {
  /** The preset ID of the tracks that use the engine. Lowercase letters, digits and hyphens. */
  readonly id: string;
  /** The name in the sound menu and on the panel */
  readonly label: string;
  /** Engines are listed from low to high. */
  readonly order: number;
  readonly params: readonly EngineParam[];
  /** The first program is the sound of a new track. */
  readonly programs: readonly EngineProgram[];
  /** Load the audio worklet once for a context. Rejects where the browser cannot run it. */
  load(context: BaseAudioContext): Promise<void>;
  /** Undefined until the context has loaded the engine. `bpm` is fixed while the voice lives. */
  create(context: BaseAudioContext, values: EngineValues, bpm: number): EngineVoice | undefined;
  /** The arpeggiator of these values, for engines that have one that is switched on */
  arpeggio?(values: EngineValues): Arpeggio | undefined;
  /** True when overlapping notes end the note before them and glide, as on a mono synth */
  monophonic?(values: EngineValues): boolean;
  /**
   * The lanes of a track that turn controls of the engine in place of its channel filter, as they
   * turn the knobs of Hiisi. A lane turns the control with its name as ID, a knob from 0 to 1.
   * `OWN_LANES` in `shared/project.ts` names the same lanes for the code without engines. Songs
   * have lanes for the channel filter, so an engine that is in use cannot start to list them.
   */
  readonly lanes?: readonly ControlParameter[];
  /**
   * IDs of controls that have a lane of their own, named by `controlLane`, whose values are those
   * of the control. The voice reads their parameters with `lane-controls.ts`. The voice itself has
   * to use the control, a knob has to be smoothed there, and a switch must not click. What
   * `arpeggio` and `monophonic` read cannot be here.
   */
  readonly automated?: readonly string[];
  /**
   * The engine has its signal model in WebAssembly and in TypeScript, and its voices follow the
   * choice of `signal-model.ts`.
   */
  readonly webAssembly?: boolean;
  /** For an engine that says the words of its notes. The piano roll then takes a line of words. */
  readonly lyrics?: EngineLyrics;
}

/** The name that the lane of a control has in the project */
export const controlLane = (engine: Pick<InstrumentEngine, 'id'>, id: string): ControlLane =>
  `${engine.id}.${id}`;

/** A value inside the range of its control, and a whole number for a switch */
export function limitValue({ min, max, options }: EngineParam, value: number) {
  const limited = Math.min(max, Math.max(min, value));
  return options ? Math.round(limited) : limited;
}

/** A value for every control: the initial values, then the program, then the turned controls. */
export function engineValues(engine: InstrumentEngine, patch?: InstrumentPatch): EngineValues {
  const program = engine.programs.find(({ id }) => id === patch?.program) ?? engine.programs.at(0);
  return Object.fromEntries(
    engine.params.map((param) => {
      // Rounded as in the Rust versions, so that a program sounds the same on every processor
      const value = patch?.values[param.id] ?? portable(program?.values[param.id] ?? param.initial);
      return [param.id, limitValue(param, Number.isFinite(value) ? value : param.initial)];
    }),
  );
}

/** The program of a patch, or the first one where the patch names none of this engine */
export function engineProgram(engine: InstrumentEngine, patch?: InstrumentPatch) {
  return engine.programs.find(({ id }) => id === patch?.program) ?? engine.programs[0];
}

/** How the panel shows a value */
export function formatValue(param: EngineParam, value: number) {
  if (param.options) return param.options[Math.round(value - param.min)] ?? String(value);
  if (param.format) return param.format(value);
  return `${Math.round(((value - param.min) / (param.max - param.min)) * 100)}%`;
}
