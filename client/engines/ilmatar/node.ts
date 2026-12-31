import workletUrl from './worklet.ts?worker&url';
import type { IlmatarMessage, IlmatarOptions } from './worklet.js';
import type { EngineNote, EngineValues, EngineVoice } from '../engine.js';
import { synced } from '../../worklet-sync.js';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the voice once for a context. Rejects where the browser has no audio worklets. */
export function loadIlmatar(context: BaseAudioContext) {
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

export class IlmatarVoice implements EngineVoice {
  readonly node: AudioWorkletNode;

  /** Undefined until the context has loaded the voice */
  static create(context: BaseAudioContext, values: EngineValues) {
    return ready.has(context) ? new IlmatarVoice(context, values) : undefined;
  }

  private constructor(context: BaseAudioContext, values: EngineValues) {
    const processorOptions: IlmatarOptions = { values: { ...values } };
    this.node = new AudioWorkletNode(context, 'ilmatar', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions,
    });
  }

  /** The parameter of a control with a lane. It keeps the value of `set` while no lane moves it. */
  lane(name: string) {
    const param = this.node.parameters.get(name);
    if (!param) throw new Error('Unknown lane of Ilmatar');
    return param;
  }

  private send(message: IlmatarMessage) {
    this.node.port.postMessage(message);
  }
  set(values: EngineValues) {
    this.send({ type: 'set', values: { ...values } });
  }
  add({ start, end, pitch, velocity, slideFrom, lyric }: EngineNote) {
    const note = {
      start,
      end,
      pitch,
      velocity,
      ...(slideFrom !== undefined && { slideFrom }),
      ...(lyric && { lyric }),
    };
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
