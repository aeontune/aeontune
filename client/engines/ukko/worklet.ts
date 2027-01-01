/** Runs the voices of Ukko on the audio thread. Loaded as its own module. */
import { Ukko } from './dsp.js';
import type { UkkoNote } from './dsp.js';
import { UKKO_AUTOMATED } from './params.js';
import { wavetables } from './tables.js';
import { createUkkoWasm, loadUkkoWasm } from './wasm.js';
import { LaneControls, laneParameters } from '../lane-controls.js';
import { WasmSynth } from '../wasm-synth.js';
import type { Synth } from '../wasm-synth.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type UkkoMessage =
  | { type: 'set'; values: Readonly<Record<string, number>> }
  | { type: 'notes'; notes: UkkoNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note and its tail have faded. */
  | { type: 'finish' }
  | SyncMessage;

export interface UkkoOptions {
  bpm: number;
  values: Readonly<Record<string, number>>;
  /** Play the signal model in TypeScript, to compare the two by ear */
  dsp?: 'ts';
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: UkkoOptions }) => AudioWorkletProcessor,
): void;

// Compute the tables while the module loads, before anything plays. Where the browser does not run
// WebAssembly, the signal model in TypeScript plays in its place. They sound the same.
let wasm = true;
try {
  loadUkkoWasm();
} catch (error) {
  wasm = false;
  console.warn('Ukko plays without WebAssembly', error);
  wavetables();
}

class UkkoProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return laneParameters(UKKO_AUTOMATED);
  }

  private readonly synth: Synth;
  private readonly controls: LaneControls;
  private finishing = false;

  constructor(options: { processorOptions: UkkoOptions }) {
    super();
    const { bpm, values, dsp } = options.processorOptions;
    this.synth = wasm && dsp !== 'ts' ? createUkkoWasm(sampleRate, bpm) : new Ukko(sampleRate, bpm);
    this.synth.set(values);
    this.controls = new LaneControls(UKKO_AUTOMATED, values, (id, value) =>
      this.synth.turn(id, value),
    );
    this.port.onmessage = ({ data }: MessageEvent<UkkoMessage>) => {
      if (data.type === 'set') {
        this.synth.set(data.values);
        this.controls.set(data.values);
      } else if (data.type === 'notes') this.synth.add(data.notes);
      else if (data.type === 'clear') this.synth.clear();
      else if (data.type === 'silence') this.synth.silence();
      else if (data.type === 'sync') answerSync(data);
      else this.finishing = true;
    };
  }

  process(_: unknown, [[left, right]]: Float32Array[][], parameters: Record<string, Float32Array>) {
    this.controls.read(parameters);
    this.synth.render(left, right ?? left, currentTime);
    if (!this.finishing || !this.synth.finished) return true;
    if (this.synth instanceof WasmSynth) this.synth.free();
    this.port.postMessage('ended');
    return false;
  }
}

registerProcessor('ukko', UkkoProcessor);
