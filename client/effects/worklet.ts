/**
 * Runs the reverb, the detector of the compressor, the vocal processor, the width of a channel and
 * the limiter of the master bus on the audio thread, as its own module.
 */
import { LoudnessSteps } from '../../shared/loudness.js';
import { Compressor } from './compressor.js';
import { DEFAULT_CEILING_DB, Limiter } from './limiter.js';
import type { LimiterReport } from './limiter.js';
import { Reverb } from './reverb.js';
import { VOCAL_SCALE_IDS } from '../../shared/vocal.js';
import { VocalProcessor } from './vocal/vocal.js';
import { Width } from './width.js';

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  constructor(options?: { processorOptions?: Record<string, unknown> });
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

/** Whether a mono sound comes in. A silent input says nothing, so the last answer stays. */
class MonoInput {
  private mono = 0;

  read(input: Float32Array[]) {
    // Between two sounds the input is one silent channel or none.
    if (input.some((channel) => channel.some(Boolean))) this.mono = Number(input.length === 1);
    return this.mono;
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
  private readonly mono = new MonoInput();

  process(
    [input, now]: Float32Array[][],
    [[left, right], [mono]]: Float32Array[][],
    { decay, damping }: Parameters,
  ) {
    this.reverb.process(input, left, right, decay[0], damping[0]);
    mono.fill(this.mono.read(now));
    return this.running;
  }
}

/** Outputs: the channel in stereo with its new width, and 1 while it plays a mono sound, else 0. */
class WidthProcessor extends EffectProcessor {
  static get parameterDescriptors() {
    return [parameter('width', 1, 0, 2), parameter('spread', 0, 0, 1)];
  }
  private readonly width = new Width(sampleRate);
  private readonly mono = new MonoInput();

  process(
    [input]: Float32Array[][],
    [[left, right], [mono]]: Float32Array[][],
    { width, spread }: Parameters,
  ) {
    this.width.process(input, left, right, width[0], spread[0]);
    mono.fill(this.mono.read(input));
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

/** Outputs: the treated voice in stereo, and 1 while a mono sound comes in, else 0. */
class VocalInsertProcessor extends EffectProcessor {
  static get parameterDescriptors() {
    return [
      parameter('root', 0, 0, 11),
      parameter('scale', 0, 0, VOCAL_SCALE_IDS.length - 1),
      ...['tune', 'deEss', 'compress', 'double'].map((name) => parameter(name, 0, 0, 100)),
      parameter('speedMs', 0, 0, 1000),
    ];
  }
  private readonly vocal = new VocalProcessor(sampleRate);
  private readonly mono = new MonoInput();

  process([input]: Float32Array[][], [[left, right], [mono]]: Float32Array[][], now: Parameters) {
    // A knob that glides to its place never quite gets there.
    const read = (name: string) => Math.round(now[name][0] * 100) / 100;
    this.vocal.process(input, left, right, {
      root: Math.round(now.root[0]),
      scale: VOCAL_SCALE_IDS[Math.round(now.scale[0])],
      tune: read('tune'),
      speedMs: read('speedMs'),
      deEss: read('deEss'),
      compress: read('compress'),
      double: read('double'),
    });
    mono.fill(this.mono.read(input));
    return this.running;
  }
}

/**
 * Input: the mix behind the master fader. Output: the mix behind the limiter, in stereo. With the
 * `meter` option it reports the loudness of its output and its lowest gain every 100 ms.
 */
class MasterLimiterProcessor extends EffectProcessor {
  static get parameterDescriptors() {
    return [parameter('gain', 0, -60, 60), parameter('ceiling', DEFAULT_CEILING_DB, -60, 0)];
  }
  private readonly limiter = new Limiter(sampleRate);
  private readonly steps?: LoudnessSteps;
  private lowest = 1;

  constructor(options?: { processorOptions?: Record<string, unknown> }) {
    super();
    if (options?.processorOptions?.meter) this.steps = new LoudnessSteps(sampleRate);
  }

  process([input]: Float32Array[][], [output]: Float32Array[][], { gain, ceiling }: Parameters) {
    this.limiter.process(input, output, { gainDb: gain[0], ceilingDb: ceiling[0] });
    if (this.steps) {
      this.lowest = Math.min(this.lowest, this.limiter.gain);
      this.steps.add(output, (energy) => {
        const report: LimiterReport = { energy, gain: this.lowest };
        this.port.postMessage(report);
        this.lowest = 1;
      });
    }
    return this.running;
  }
}

registerProcessor('channel-reverb', ReverbProcessor);
registerProcessor('channel-compressor', CompressorProcessor);
registerProcessor('channel-width', WidthProcessor);
registerProcessor('channel-vocal', VocalInsertProcessor);
registerProcessor('master-limiter', MasterLimiterProcessor);
