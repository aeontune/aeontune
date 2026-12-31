/** Runs Vipunen on the audio thread. Loaded as its own module. */
import { Vipunen } from './dsp.js';
import type { VipunenNote, VipunenValues } from './dsp.js';
import { VIPUNEN_AUTOMATED } from './params.js';
import { LaneControls, laneParameters } from '../lane-controls.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type VipunenMessage =
  | { type: 'set'; values: VipunenValues }
  | { type: 'notes'; notes: VipunenNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note has faded. */
  | { type: 'finish' }
  | SyncMessage;

export interface VipunenOptions {
  values: VipunenValues;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class VipunenProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return laneParameters(VIPUNEN_AUTOMATED);
  }

  private readonly synth: Vipunen;
  private readonly controls: LaneControls;
  private finishing = false;
  /** Takes the right side where the output has one channel */
  private spare = new Float32Array(128);

  constructor(options?: { processorOptions?: Partial<VipunenOptions> }) {
    super();
    const { values = {} } = options?.processorOptions ?? {};
    this.synth = new Vipunen(sampleRate, values);
    this.controls = new LaneControls(VIPUNEN_AUTOMATED, values, (id, value) =>
      this.synth.turn(id, value),
    );
    this.port.onmessage = ({ data }: MessageEvent<VipunenMessage>) => {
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

registerProcessor('vipunen', VipunenProcessor);
