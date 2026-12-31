/** Runs Sampo on the audio thread. Loaded as its own module. */
import { Sampo } from './dsp.js';
import type { SampoNote, SampoSound, SampoValues } from './dsp.js';
import type { SamplerSlice } from '../../../shared/sampler.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type SampoMessage =
  | { type: 'set'; values: SampoValues }
  /** A recording by a number, for the loops that are cut from it */
  | { type: 'sound'; id: number; sound: SampoSound }
  /** Forget a recording that no loop plays any more. */
  | { type: 'forget'; id: number }
  /** A loop with a recording that was sent before, or without one to take the loop away */
  | { type: 'load'; loop: string; sound?: number; slices: readonly SamplerSlice[] }
  | { type: 'cut'; loop: string; slices: readonly SamplerSlice[] }
  | { type: 'notes'; notes: SampoNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last slice has faded. */
  | { type: 'finish' }
  | SyncMessage;

export interface SampoOptions {
  values: SampoValues;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class SampoProcessor extends AudioWorkletProcessor {
  private readonly sampler: Sampo;
  private readonly sounds = new Map<number, SampoSound>();
  private finishing = false;
  /** Takes the right side where the output has one channel */
  private spare = new Float32Array(128);

  constructor(options?: { processorOptions?: Partial<SampoOptions> }) {
    super();
    this.sampler = new Sampo(sampleRate, options?.processorOptions?.values);
    this.port.onmessage = ({ data }: MessageEvent<SampoMessage>) => {
      if (data.type === 'set') this.sampler.set(data.values);
      else if (data.type === 'sound') this.sounds.set(data.id, data.sound);
      else if (data.type === 'forget') this.sounds.delete(data.id);
      else if (data.type === 'load')
        this.sampler.load(this.sounds.get(data.sound ?? -1), data.slices, data.loop);
      else if (data.type === 'cut') this.sampler.cut(data.slices, data.loop);
      else if (data.type === 'notes') this.sampler.add(data.notes);
      else if (data.type === 'clear') this.sampler.clear();
      else if (data.type === 'silence') this.sampler.silence();
      else if (data.type === 'sync') answerSync(data);
      else this.finishing = true;
    };
  }

  process(_: unknown, [[left, right]]: Float32Array[][]) {
    if (!left) return !this.finishing;
    if (!right && this.spare.length !== left.length) this.spare = new Float32Array(left.length);
    this.sampler.render(left, right ?? this.spare, currentTime);
    if (!this.finishing || !this.sampler.finished) return true;
    this.port.postMessage('ended');
    return false;
  }
}

registerProcessor('sampo', SampoProcessor);
