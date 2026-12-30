import workletUrl from './tb303-worklet.ts?worker&url';
import type { Tb303Message } from './tb303-worklet.js';
import type { Tb303Note } from './tb303.js';
import { TB303_KNOBS } from '../shared/tb303-settings.js';
import type { Tb303Settings } from '../shared/tb303-settings.js';
import { synced } from './worklet-sync.js';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the voice once for a context. Playback uses a simpler sound where this fails. */
export async function loadTb303(context: BaseAudioContext) {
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

export class Tb303Voice {
  readonly node: AudioWorkletNode;

  /** Undefined until the context has loaded the voice */
  static create(context: BaseAudioContext, settings: Tb303Settings) {
    return ready.has(context) ? new Tb303Voice(context, settings) : undefined;
  }

  private constructor(
    private readonly context: BaseAudioContext,
    settings: Tb303Settings,
  ) {
    this.node = new AudioWorkletNode(context, 'tb-303', {
      numberOfInputs: 0,
      outputChannelCount: [1],
    });
    for (const [name, value] of this.values(settings)) this.param(name).value = value;
  }

  private values(settings: Tb303Settings) {
    return [
      ...TB303_KNOBS.map((name) => [name, settings[name]] as const),
      ['tuning', settings.tuning] as const,
      ['wave', Number(settings.wave === 'square')] as const,
    ];
  }

  param(name: string) {
    const param = this.node.parameters.get(name);
    if (!param) throw new Error('Unknown TB-303 control');
    return param;
  }

  /** Set the controls that have no automation lane. The transport schedules the five knobs. */
  set(settings: Tb303Settings) {
    for (const [name, value] of this.values(settings)) {
      if (!(TB303_KNOBS as readonly string[]).includes(name))
        this.param(name).setValueAtTime(value, this.context.currentTime);
    }
  }

  private send(message: Tb303Message) {
    this.node.port.postMessage(message);
  }
  add(note: Tb303Note) {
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
