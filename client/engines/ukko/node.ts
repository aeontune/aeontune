import workletUrl from './worklet.ts?worker&url';
import type { EngineNote, EngineValues, EngineVoice } from '../engine.js';
import type { InstrumentMessage, InstrumentOptions } from '../instrument-worklet.js';
import { followSignalModel, signalModel } from '../signal-model.js';
import { synced } from '../../worklet-sync.js';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the processor once for a context. Rejects where the browser has no audio worklets. */
export function loadUkko(context: BaseAudioContext) {
  let load = loading.get(context);
  if (!load) {
    load = context.audioWorklet
      ? context.audioWorklet.addModule(workletUrl).then(() => {
          ready.add(context);
        })
      : Promise.reject(new Error('This browser cannot run audio worklets.'));
    loading.set(context, load);
    // A failed load may be tried again.
    load.catch(() => loading.delete(context));
  }
  return load;
}

export class UkkoVoice implements EngineVoice {
  readonly node: AudioWorkletNode;
  private readonly unfollow: () => void;

  /** Undefined until the context has loaded the processor */
  static create(context: BaseAudioContext, values: EngineValues, bpm: number) {
    return ready.has(context) ? new UkkoVoice(context, values, bpm) : undefined;
  }

  private constructor(context: BaseAudioContext, values: EngineValues, bpm: number) {
    const processorOptions: InstrumentOptions = {
      bpm,
      values: { ...values },
      model: signalModel(context, 'ukko'),
    };
    this.node = new AudioWorkletNode(context, 'ukko', {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions,
    });
    this.unfollow = followSignalModel(context, 'ukko', (model) =>
      this.send({ type: 'model', model }),
    );
  }

  /** The parameter of a control with a lane. It keeps the value of `set` while no lane moves it. */
  lane(name: string) {
    const param = this.node.parameters.get(name);
    if (!param) throw new Error('Unknown lane of Ukko');
    return param;
  }

  private send(message: InstrumentMessage) {
    this.node.port.postMessage(message);
  }
  set(values: EngineValues) {
    this.send({ type: 'set', values: { ...values } });
  }
  add({ start, end, pitch, velocity, slideFrom, beat }: EngineNote) {
    this.send({
      type: 'notes',
      notes: [
        {
          start,
          end,
          pitch,
          velocity,
          ...(slideFrom !== undefined && { slideFrom }),
          ...(beat !== undefined && { beat }),
        },
      ],
    });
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
