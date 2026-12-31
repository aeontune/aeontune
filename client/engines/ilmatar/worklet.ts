/** Runs Ilmatar on the audio thread. Loaded as its own module. */
import { Ilmatar } from './dsp.js';
import type { IlmatarNote, IlmatarValues } from './dsp.js';
import { glottis } from './glottis.js';
import { ILMATAR_AUTOMATED } from './params.js';
import { LaneControls, laneParameters } from '../lane-controls.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type IlmatarMessage =
  | { type: 'set'; values: IlmatarValues }
  | { type: 'notes'; notes: IlmatarNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note has faded. */
  | { type: 'finish' }
  | SyncMessage;

export interface IlmatarOptions {
  values: IlmatarValues;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class IlmatarProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return laneParameters(ILMATAR_AUTOMATED);
  }

  private readonly synth: Ilmatar;
  private readonly controls: LaneControls;
  private finishing = false;
  /** Takes the right side where the output has one channel */
  private spare = new Float32Array(128);

  constructor(options?: { processorOptions?: Partial<IlmatarOptions> }) {
    super();
    const { values = {} } = options?.processorOptions ?? {};
    this.synth = new Ilmatar(sampleRate, values);
    this.controls = new LaneControls(ILMATAR_AUTOMATED, values, (id, value) =>
      this.synth.turn(id, value),
    );
    this.port.onmessage = ({ data }: MessageEvent<IlmatarMessage>) => {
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

// The tables of the vocal folds take some milliseconds, which the first note must not wait for.
glottis();

registerProcessor('ilmatar', IlmatarProcessor);
