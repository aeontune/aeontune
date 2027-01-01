/**
 * The processor of an instrument that has its signal model in WebAssembly and in TypeScript. The
 * `worklet.ts` of each instrument starts it, on the audio thread.
 */
import { LaneControls, laneParameters } from './lane-controls.js';
import type { SignalModel } from './signal-model.js';
import { SwitchSynth } from './switch-synth.js';
import type { Synth, SynthNote } from './wasm-synth.js';
import { answerSync } from '../worklet-sync.js';
import type { SyncMessage } from '../worklet-sync.js';

export type InstrumentMessage<Note = SynthNote> =
  | { type: 'set'; values: Readonly<Record<string, number>> }
  | { type: 'notes'; notes: Note[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** Play the notes that have not started with the other version of the signal model. */
  | { type: 'model'; model: SignalModel }
  /** End the processor when the last note and its tail have faded. */
  | { type: 'finish' }
  | SyncMessage;

export interface InstrumentOptions {
  bpm?: number;
  values: Readonly<Record<string, number>>;
  /** The version of the signal model. TypeScript plays where WebAssembly does not run. */
  model: SignalModel;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

export interface InstrumentParts<Note = SynthNote> {
  /** The name of the processor, which is the ID of the engine */
  id: string;
  label: string;
  /** IDs of the controls that lanes of the track turn */
  automated?: readonly string[];
  /** Compute what the version in TypeScript needs before it can play. */
  prepare?: () => void;
  /** Ready the version in WebAssembly. Throws where the browser does not run it. */
  load: () => unknown;
  wasm: (rate: number, bpm: number) => Synth<Note>;
  typescript: (rate: number, bpm: number) => Synth<Note>;
}

/**
 * Register the processor. Both versions are made ready here, while the module loads. A change to
 * the other one would otherwise compute its tables between two blocks of sound, which leaves a gap.
 */
export function startInstrument<Note extends { readonly start: number } = SynthNote>(
  parts: InstrumentParts<Note>,
) {
  const { id, label, automated = [], prepare, load, wasm, typescript } = parts;
  prepare?.();
  let runs = true;
  try {
    load();
  } catch (error) {
    runs = false;
    console.warn(`${label} plays without WebAssembly`, error);
  }

  class InstrumentProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return laneParameters(automated);
    }

    private readonly synth: SwitchSynth<Note>;
    private readonly controls: LaneControls;
    private finishing = false;
    /** Takes the right side where the output has one channel */
    private spare = new Float32Array(128);

    constructor(options?: { processorOptions?: Partial<InstrumentOptions> }) {
      super();
      const { bpm = 120, values = {}, model = 'wasm' } = options?.processorOptions ?? {};
      this.synth = new SwitchSynth<Note>(
        (next) => (runs && next === 'wasm' ? wasm : typescript)(sampleRate, bpm),
        model,
        sampleRate,
      );
      this.synth.set(values);
      this.controls = new LaneControls(automated, values, (control, value) =>
        this.synth.turn(control, value),
      );
      this.port.onmessage = ({ data }: MessageEvent<InstrumentMessage<Note>>) => {
        if (data.type === 'set') {
          this.synth.set(data.values);
          this.controls.set(data.values);
        } else if (data.type === 'notes') this.synth.add(data.notes);
        else if (data.type === 'clear') this.synth.clear();
        else if (data.type === 'silence') this.synth.silence();
        else if (data.type === 'model') this.synth.use(data.model);
        else if (data.type === 'sync') answerSync(data);
        else this.finishing = true;
      };
    }

    process(
      _: unknown,
      [[left, right]]: Float32Array[][],
      parameters: Record<string, Float32Array>,
    ) {
      if (!left) return !this.finishing;
      if (!right && this.spare.length !== left.length) this.spare = new Float32Array(left.length);
      this.controls.read(parameters);
      this.synth.render(left, right ?? this.spare, currentTime);
      if (!this.finishing || !this.synth.finished) return true;
      this.synth.free();
      this.port.postMessage('ended');
      return false;
    }
  }

  registerProcessor(id, InstrumentProcessor);
}
