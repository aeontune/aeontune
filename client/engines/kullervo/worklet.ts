/** Runs Kullervo on the audio thread. Loaded as its own module. */
import { Kullervo } from './dsp.js';
import type { KullervoNote, KullervoValues } from './dsp.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type KullervoMessage =
  | { type: 'set'; values: KullervoValues }
  | { type: 'notes'; notes: KullervoNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note and its echoes have faded. */
  | { type: 'finish' }
  | SyncMessage;

export interface KullervoOptions {
  values: KullervoValues;
  bpm: number;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class KullervoProcessor extends AudioWorkletProcessor {
  private readonly synth: Kullervo;
  private finishing = false;
  /** Takes the right side where the output has one channel */
  private spare = new Float32Array(128);

  constructor(options?: { processorOptions?: Partial<KullervoOptions> }) {
    super();
    const { values = {}, bpm = 120 } = options?.processorOptions ?? {};
    this.synth = new Kullervo(sampleRate, bpm, values);
    this.port.onmessage = ({ data }: MessageEvent<KullervoMessage>) => {
      if (data.type === 'set') this.synth.set(data.values);
      else if (data.type === 'notes') this.synth.add(data.notes);
      else if (data.type === 'clear') this.synth.clear();
      else if (data.type === 'silence') this.synth.silence();
      else if (data.type === 'sync') answerSync(data);
      else this.finishing = true;
    };
  }

  process(_: unknown, [[left, right]]: Float32Array[][]) {
    if (!left) return !this.finishing;
    if (!right && this.spare.length !== left.length) this.spare = new Float32Array(left.length);
    this.synth.render(left, right ?? this.spare, currentTime);
    if (!this.finishing || !this.synth.finished) return true;
    this.port.postMessage('ended');
    return false;
  }
}

registerProcessor('kullervo', KullervoProcessor);
