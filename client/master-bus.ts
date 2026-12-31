import { loudnessOfSteps, SHORT_TERM_STEP_COUNT, stepFrames } from '../shared/loudness.js';
import { limiterLatency } from './effects/limiter.js';
import type { LimiterReport } from './effects/limiter.js';
import { limiterNode, setting } from './effects/node.js';
import { setMasterDelay } from './master-delay.js';

/**
 * Decibels that the master bus turns the mix up by before its limiter. Up to version 0.1.95 the
 * limiter was a compressor node of the browser, which adds this make-up gain to everything below
 * its threshold. The gain stays, so that the songs from before keep their level. See ADR 0020.
 */
export const MASTER_GAIN_DB = 3.233;

/** Reports of the limiter that the reading of its gain looks back over: one second */
const GAIN_REPORTS = 10;

export interface MasterReading {
  /** The loudness of the last 3 seconds in LUFS, or of what has played if that is less */
  readonly shortTerm: number;
  /** Decibels that the limiter turned the sound down by at most in the last second: 0 or less */
  readonly reduction: number;
}

/**
 * What the mix plays through behind the master fader: a fixed gain and a limiter whose ceiling
 * is -1 dBTP (`client/effects/limiter.ts`). Playback and an offline render run the same code.
 * Where the processors of the effects are not loaded it is the compressor node from before.
 */
export class MasterBus {
  /** Where the master fader plays in */
  readonly input: AudioNode;
  readonly output: AudioNode;
  /** Seconds by which the output is behind the input, as the page counts with them */
  readonly delay: number;
  private readonly limiter?: AudioWorkletNode;
  private readonly frames: number;
  private readonly steps: number[] = [];
  private readonly gains: number[] = [];

  constructor(context: BaseAudioContext, meter = false) {
    this.frames = stepFrames(context.sampleRate);
    this.limiter = limiterNode(context, meter);
    if (this.limiter) {
      setting(this.limiter, 'gain').value = MASTER_GAIN_DB;
      this.delay = limiterLatency(context.sampleRate) / context.sampleRate;
      if (meter)
        this.limiter.port.onmessage = ({ data }: MessageEvent<LimiterReport>) => this.heard(data);
      this.input = this.output = this.limiter;
    } else {
      const native = context.createDynamicsCompressor();
      native.threshold.value = -8;
      native.knee.value = 6;
      native.ratio.value = 12;
      native.attack.value = 0.003;
      native.release.value = 0.12;
      // This node delays the sound by 6 ms, which nothing ever counted. The fallback stays so.
      this.delay = 0;
      this.input = this.output = native;
    }
    setMasterDelay(context, this.delay);
  }

  private heard({ energy, gain }: LimiterReport) {
    this.steps.push(energy);
    if (this.steps.length > SHORT_TERM_STEP_COUNT) this.steps.shift();
    this.gains.push(gain);
    if (this.gains.length > GAIN_REPORTS) this.gains.shift();
  }

  /** What the meters of the limiter read now. Undefined before its first report and without it. */
  reading(): MasterReading | undefined {
    if (!this.steps.length) return undefined;
    return {
      shortTerm: loudnessOfSteps(this.steps, this.frames),
      reduction: Math.min(0, 20 * Math.log10(Math.max(1e-6, Math.min(...this.gains)))),
    };
  }

  dispose() {
    this.output.disconnect();
    if (this.limiter) {
      this.limiter.port.onmessage = null;
      this.limiter.port.postMessage('finish');
    }
  }
}
