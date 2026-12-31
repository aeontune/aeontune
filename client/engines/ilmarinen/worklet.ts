/** Runs Ilmarinen on the audio thread. Loaded as its own module. */
import { Ilmarinen } from './dsp.js';
import type { IlmarinenNote, IlmarinenValues } from './dsp.js';
import { ILMARINEN_AUTOMATED } from './params.js';
import { LaneControls, laneParameters } from '../lane-controls.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type IlmarinenMessage =
  | { type: 'set'; values: IlmarinenValues }
  | { type: 'notes'; notes: IlmarinenNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note has rung out. */
  | { type: 'finish' }
  | SyncMessage;

export interface IlmarinenOptions {
  values: IlmarinenValues;
  bpm: number;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class IlmarinenProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return laneParameters(ILMARINEN_AUTOMATED);
  }

  private readonly synth: Ilmarinen;
  private readonly controls: LaneControls;
  private finishing = false;
  /** Takes the right side where the output has one channel */
  private spare = new Float32Array(128);

  constructor(options?: { processorOptions?: Partial<IlmarinenOptions> }) {
    super();
    const { values = {}, bpm = 120 } = options?.processorOptions ?? {};
    this.synth = new Ilmarinen(sampleRate, bpm, values);
    this.controls = new LaneControls(ILMARINEN_AUTOMATED, values, (id, value) =>
      this.synth.turn(id, value),
    );
    this.port.onmessage = ({ data }: MessageEvent<IlmarinenMessage>) => {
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
    if (!left) return !this.finishing;
    if (!right && this.spare.length !== left.length) this.spare = new Float32Array(left.length);
    this.controls.read(parameters);
    this.synth.render(left, right ?? this.spare, currentTime);
    if (!this.finishing || !this.synth.finished) return true;
    this.port.postMessage('ended');
    return false;
  }
}

registerProcessor('ilmarinen', IlmarinenProcessor);
