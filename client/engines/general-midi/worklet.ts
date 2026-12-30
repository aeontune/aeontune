/** Runs the General MIDI instrument on the audio thread. Loaded as its own module. */
import { GeneralMidiSynth } from './dsp.js';
import type { GmNote, GmValues } from './dsp.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type GmMessage =
  | { type: 'set'; values: GmValues }
  | { type: 'notes'; notes: GmNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note has faded. */
  | { type: 'finish' }
  | SyncMessage;

export interface GmOptions {
  values: GmValues;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class GeneralMidiProcessor extends AudioWorkletProcessor {
  private readonly synth: GeneralMidiSynth;
  private finishing = false;

  constructor(options?: { processorOptions?: Partial<GmOptions> }) {
    super();
    this.synth = new GeneralMidiSynth(sampleRate, options?.processorOptions?.values);
    this.port.onmessage = ({ data }: MessageEvent<GmMessage>) => {
      if (data.type === 'set') this.synth.set(data.values);
      else if (data.type === 'notes') this.synth.add(data.notes);
      else if (data.type === 'clear') this.synth.clear();
      else if (data.type === 'silence') this.synth.silence();
      else if (data.type === 'sync') answerSync(data);
      else this.finishing = true;
    };
  }

  process(_: unknown, [[output]]: Float32Array[][]) {
    if (!output) return !this.finishing;
    this.synth.render(output, currentTime);
    if (!this.finishing || !this.synth.finished) return true;
    this.port.postMessage('ended');
    return false;
  }
}

registerProcessor('general-midi', GeneralMidiProcessor);
