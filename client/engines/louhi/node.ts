import workletUrl from './worklet.ts?worker&url';
import type { EngineNote, EngineValues, EngineVoice } from '../engine.js';
import type { InstrumentMessage, InstrumentOptions } from '../instrument-worklet.js';
import { followSignalModel, signalModel } from '../signal-model.js';
import { synced } from '../../worklet-sync.js';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the voice once for a context. Rejects where the browser has no audio worklets. */
export function loadLouhi(context: BaseAudioContext) {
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

export class LouhiVoice implements EngineVoice {
  readonly node: AudioWorkletNode;
  private readonly unfollow: () => void;

  /** Undefined until the context has loaded the voice */
  static create(context: BaseAudioContext, values: EngineValues) {
    return ready.has(context) ? new LouhiVoice(context, values) : undefined;
  }

  private constructor(context: BaseAudioContext, values: EngineValues) {
    const processorOptions: InstrumentOptions = {
      values: { ...values },
      model: signalModel(context, 'louhi'),
    };
    this.node = new AudioWorkletNode(context, 'louhi', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions,
    });
    this.unfollow = followSignalModel(context, 'louhi', (model) =>
      this.send({ type: 'model', model }),
    );
  }

  /** The controls with lanes keep the values of `set` while no lane moves them. */
  lane(name: string) {
    const param = this.node.parameters.get(name);
    if (!param) throw new Error('Unknown lane of Louhi');
    return param;
  }

  private send(message: InstrumentMessage) {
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
    this.unfollow();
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
