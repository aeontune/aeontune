import workletUrl from './worklet.ts?worker&url';
import type { GmMessage, GmOptions } from './worklet.js';
import type { EngineNote, EngineValues, EngineVoice } from '../engine.js';
import { synced } from '../../worklet-sync.js';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the voice once for a context. Rejects where the browser has no audio worklets. */
export function loadGeneralMidi(context: BaseAudioContext) {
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

export class GeneralMidiVoice implements EngineVoice {
  readonly node: AudioWorkletNode;

  /** Undefined until the context has loaded the voice */
  static create(context: BaseAudioContext, values: EngineValues) {
    return ready.has(context) ? new GeneralMidiVoice(context, values) : undefined;
  }

  private constructor(context: BaseAudioContext, values: EngineValues) {
    const processorOptions: GmOptions = { values: { ...values } };
    // One channel: the voice is mono, and the pan of the track places it.
    this.node = new AudioWorkletNode(context, 'general-midi', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions,
    });
  }

  private send(message: GmMessage) {
    this.node.port.postMessage(message);
  }
  set(values: EngineValues) {
    this.send({ type: 'set', values: { ...values } });
  }
  add({ start, end, pitch, velocity }: EngineNote) {
    this.send({ type: 'notes', notes: [{ start, end, pitch, velocity }] });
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
