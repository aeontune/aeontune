/** Runs the reverb and the detector of the compressor on the audio thread, as its own module. */
import { Compressor } from './compressor.js';
import { Reverb } from './reverb.js';

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

type Parameters = Record<string, Float32Array>;
const parameter = (name: string, defaultValue: number, minValue: number, maxValue: number) => ({
  name,
  defaultValue,
  minValue,
  maxValue,
  automationRate: 'k-rate',
});

/** Runs until the insert is removed. Any message says that it was. */
class EffectProcessor extends AudioWorkletProcessor {
  protected running = true;
  constructor() {
    super();
    this.port.onmessage = () => {
      this.running = false;
    };
  }
}

/**
 * Inputs: the channel behind the pre-delay, and the channel as it plays now. Outputs: the tail in
 * stereo, and 1 while the channel plays a mono sound, else 0.
 */
class ReverbProcessor extends EffectProcessor {
  static get parameterDescriptors() {
    return [parameter('decay', 1.8, 0.05, 20), parameter('damping', 0.5, 0, 1)];
  }
  private readonly reverb = new Reverb(sampleRate);
  private mono = 0;

  process(
    [input, now]: Float32Array[][],
    [[left, right], [mono]]: Float32Array[][],
    { decay, damping }: Parameters,
  ) {
    // Between two sounds the input is one silent channel or none, which says nothing about it.
    if (now.some((channel) => channel.some(Boolean))) this.mono = Number(now.length === 1);
    this.reverb.process(input, left, right, decay[0], damping[0]);
    mono.fill(this.mono);
    return this.running;
  }
}

/** Input: what the compressor listens to. Output: the change of the gain, for an AudioParam. */
class CompressorProcessor extends EffectProcessor {
  static get parameterDescriptors() {
    return [
      parameter('threshold', -24, -100, 0),
      parameter('ratio', 4, 1, 100),
      parameter('attack', 0.01, 0.0001, 1),
      parameter('release', 0.15, 0.001, 5),
    ];
  }
  private readonly compressor = new Compressor(sampleRate);

  process([key]: Float32Array[][], [[change]]: Float32Array[][], parameters: Parameters) {
    this.compressor.process(key, change, {
      thresholdDb: parameters.threshold[0],
      ratio: parameters.ratio[0],
      attack: parameters.attack[0],
      release: parameters.release[0],
    });
    return this.running;
  }
}

registerProcessor('channel-reverb', ReverbProcessor);
registerProcessor('channel-compressor', CompressorProcessor);
