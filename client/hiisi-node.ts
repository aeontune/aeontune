import workletUrl from './hiisi-worklet.ts?worker&url';
import { hiisiValues } from './engines/hiisi/params.js';
import type { InstrumentMessage, InstrumentOptions } from './engines/instrument-worklet.js';
import { followSignalModel, signalModel } from './engines/signal-model.js';
import type { HiisiNote } from './hiisi.js';
import { TB303_KNOBS } from '../shared/tb303-settings.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import { synced } from './worklet-sync.js';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the voice once for a context. Playback uses a simpler sound where this fails. */
export async function loadHiisi(context: BaseAudioContext) {
  let load = loading.get(context);
  if (!load) {
    load = Promise.resolve(context.audioWorklet?.addModule(workletUrl)).then(() => {
      if (context.audioWorklet) ready.add(context);
    });
    loading.set(context, load);
  }
  try {
    await load;
  } catch {
    loading.delete(context);
  }
}

export class HiisiVoice {
  readonly node: AudioWorkletNode;
  private readonly unfollow: () => void;

  /** Undefined until the context has loaded the voice */
  static create(context: BaseAudioContext, settings: Tb303Settings) {
    return ready.has(context) ? new HiisiVoice(context, settings) : undefined;
  }

  private constructor(
    private readonly context: BaseAudioContext,
    settings: Tb303Settings,
  ) {
    const processorOptions: InstrumentOptions = {
      values: hiisiValues(settings),
      model: signalModel(context, 'acid'),
    };
    this.node = new AudioWorkletNode(context, 'hiisi', {
      numberOfInputs: 0,
      outputChannelCount: [1],
      processorOptions,
    });
    for (const [name, value] of Object.entries(hiisiValues(settings)))
      this.param(name).value = value;
    this.unfollow = followSignalModel(context, 'acid', (model) =>
      this.send({ type: 'model', model }),
    );
  }

  param(name: string) {
    const param = this.node.parameters.get(name);
    if (!param) throw new Error('Unknown Hiisi control');
    return param;
  }

  /** Set the controls that have no automation lane. The transport schedules the five knobs. */
  set(settings: Tb303Settings) {
    for (const [name, value] of Object.entries(hiisiValues(settings))) {
      if (!(TB303_KNOBS as readonly string[]).includes(name))
        this.param(name).setValueAtTime(value, this.context.currentTime);
    }
  }

  private send(message: InstrumentMessage<HiisiNote>) {
    this.node.port.postMessage(message);
  }
  add(note: HiisiNote) {
    this.send({ type: 'notes', notes: [note] });
  }
  clear() {
    this.send({ type: 'clear' });
  }
  silence() {
    this.send({ type: 'silence' });
  }
  /** Let the notes end and free the processor. */
  finish(ended?: () => void) {
    this.unfollow();
    if (ended) this.node.port.onmessage = ended;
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
