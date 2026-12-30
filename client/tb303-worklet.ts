/** Runs the TB-303 voice on the audio thread. Loaded as its own module. */
import { Tb303 } from './tb303.js';
import type { Tb303Note } from './tb303.js';
import { TB303_KNOBS } from '../shared/tb303-settings.js';
import { answerSync } from './worklet-sync.js';
import type { SyncMessage } from './worklet-sync.js';

export type Tb303Message =
  | { type: 'notes'; notes: Tb303Note[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note has faded. */
  | { type: 'finish' }
  | SyncMessage;

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class Tb303Processor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const knob = { defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' };
    return [
      ...[...TB303_KNOBS, 'wave'].map((name) => ({ ...knob, name })),
      { ...knob, name: 'tuning', defaultValue: 0, minValue: -1 },
    ];
  }

  private readonly synth = new Tb303(sampleRate);
  private finishing = false;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<Tb303Message>) => {
      if (data.type === 'notes') this.synth.add(data.notes);
      else if (data.type === 'clear') this.synth.clear();
      else if (data.type === 'silence') this.synth.silence();
      else if (data.type === 'sync') answerSync(data);
      else this.finishing = true;
    };
  }

  process(_: unknown, [[output]]: Float32Array[][], parameters: Record<string, Float32Array>) {
    const { synth } = this;
    for (const knob of TB303_KNOBS) synth.knobs[knob] = parameters[knob][0];
    synth.knobs.tuning = parameters.tuning[0];
    synth.knobs.wave = parameters.wave[0] < 0.5 ? 'saw' : 'square';
    synth.render(output, currentTime);
    if (!this.finishing || !synth.finished) return true;
    this.port.postMessage('ended');
    return false;
  }
}

registerProcessor('tb-303', Tb303Processor);
