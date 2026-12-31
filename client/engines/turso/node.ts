import workletUrl from './worklet.ts?worker&url';
import type { TursoMessage, TursoOptions } from './worklet.js';
import type { EngineNote, EngineValues, EngineVoice } from '../engine.js';
import { TURSO_LANES } from './params.js';
import { synced } from '../../worklet-sync.js';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the voice once for a context. Rejects where the browser has no audio worklets. */
export function loadTurso(context: BaseAudioContext) {
  let load = loading.get(context);
  if (!load) {
    load = context.audioWorklet
      ? context.audioWorklet.addModule(workletUrl).then(() => {
          ready.add(context);
        })
      : Promise.reject(new Error('This browser cannot run audio worklets'));
    loading.set(context, load);
    // A failed load may be tried again.
    load.catch(() => loading.delete(context));
  }
  return load;
}

export class TursoVoice implements EngineVoice {
  readonly node: AudioWorkletNode;

  /** Undefined until the context has loaded the voice */
  static create(context: BaseAudioContext, values: EngineValues, bpm: number) {
    return ready.has(context) ? new TursoVoice(context, values, bpm) : undefined;
  }

  private constructor(context: BaseAudioContext, values: EngineValues, bpm: number) {
    const processorOptions: TursoOptions = { values: { ...values }, bpm };
    this.node = new AudioWorkletNode(context, 'turso', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions,
    });
    for (const name of TURSO_LANES) this.lane(name).value = values[name];
  }

  /**
   * The lanes of the filter and the knobs that they turn go one way, as parameters on the audio
   * clock. The transport writes the value of the knob where such a lane has no points. The other
   * controls with lanes keep the values of `set` while no lane moves them.
   */
  lane(name: string) {
    const param = this.node.parameters.get(name);
    if (!param) throw new Error('Unknown lane of Turso');
    return param;
  }

  private send(message: TursoMessage) {
    this.node.port.postMessage(message);
  }
  set(values: EngineValues) {
    this.send({ type: 'set', values: { ...values } });
  }
  add({ start, end, pitch, velocity, slideFrom }: EngineNote) {
    const note = { start, end, pitch, velocity, ...(slideFrom !== undefined && { slideFrom }) };
    this.send({ type: 'notes', notes: [note] });
  }
  clear() {
    this.send({ type: 'clear' });
  }
  silence() {
    this.send({ type: 'silence' });
  }
  finish(ended?: () => void) {
    if (ended) this.node.port.onmessage = () => ended();
    this.send({ type: 'finish' });
  }
  synced() {
    return synced(this.node.port);
  }
  stop() {
    this.silence();
    this.finish();
  }
}
