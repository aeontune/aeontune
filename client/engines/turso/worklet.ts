/** Runs Turso on the audio thread. Loaded as its own module. */
import { Turso } from './dsp.js';
import type { TursoNote, TursoValues } from './dsp.js';
import { TURSO_AUTOMATED, TURSO_LANES } from './params.js';
import { LaneControls, laneParameters } from '../lane-controls.js';
import { answerSync } from '../../worklet-sync.js';
import type { SyncMessage } from '../../worklet-sync.js';

export type TursoMessage =
  | { type: 'set'; values: TursoValues }
  | { type: 'notes'; notes: TursoNote[] }
  /** Forget the notes that have not started. */
  | { type: 'clear' }
  | { type: 'silence' }
  /** End the processor when the last note has rung out. */
  | { type: 'finish' }
  | SyncMessage;

export interface TursoOptions {
  values: TursoValues;
  bpm: number;
}

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class TursoProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const knob = { defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' };
    return [...TURSO_LANES.map((name) => ({ ...knob, name })), ...laneParameters(TURSO_AUTOMATED)];
  }

  private readonly synth: Turso;
  private readonly controls: LaneControls;
  private finishing = false;
  /** Takes the right side where the output has one channel */
  private spare = new Float32Array(128);

  constructor(options?: { processorOptions?: Partial<TursoOptions> }) {
    super();
    const { values = {}, bpm = 120 } = options?.processorOptions ?? {};
    this.synth = new Turso(sampleRate, bpm, values);
    this.controls = new LaneControls(TURSO_AUTOMATED, values, (id, value) =>
      this.synth.turn(id, value),
    );
    this.port.onmessage = ({ data }: MessageEvent<TursoMessage>) => {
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
    for (const name of TURSO_LANES) this.synth.turn(name, parameters[name][0]);
    this.controls.read(parameters);
    this.synth.render(left, right ?? this.spare, currentTime);
    if (!this.finishing || !this.synth.finished) return true;
    this.port.postMessage('ended');
    return false;
  }
}

registerProcessor('turso', TursoProcessor);
