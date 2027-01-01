/** Runs Louhi on the audio thread. Loaded as its own module. */
import { Louhi } from './dsp.js';
import type { LouhiNote, LouhiValues } from './dsp.js';
import { LOUHI_AUTOMATED } from './params.js';
import { LaneControls, laneParameters } from '../lane-controls.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type LouhiMessage =
  | { type: 'set'; values: LouhiValues }
  | { type: 'notes'; notes: LouhiNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note and the speaker have faded. */
  | { type: 'finish' }
  | SyncMessage;

export interface LouhiOptions {
  values: LouhiValues;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class LouhiProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return laneParameters(LOUHI_AUTOMATED);
  }

  private readonly synth: Louhi;
  private readonly controls: LaneControls;
  private finishing = false;
  /** Takes the right side where the output has one channel */
  private spare = new Float32Array(128);

  constructor(options?: { processorOptions?: Partial<LouhiOptions> }) {
    super();
    const { values = {} } = options?.processorOptions ?? {};
    this.synth = new Louhi(sampleRate, values);
    this.controls = new LaneControls(LOUHI_AUTOMATED, values, (id, value) =>
      this.synth.turn(id, value),
    );
    this.port.onmessage = ({ data }: MessageEvent<LouhiMessage>) => {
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

registerProcessor('louhi', LouhiProcessor);
