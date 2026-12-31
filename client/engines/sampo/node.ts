import workletUrl from './worklet.ts?worker&url';
import type { SampoMessage, SampoOptions } from './worklet.js';
import type { SamplerSlice } from '../../../shared/sampler.js';
import type {
  EngineLoops,
  EngineNote,
  EngineSample,
  EngineValues,
  EngineVoice,
} from '../engine.js';
import { synced } from '../../worklet-sync.js';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the voice once for a context. Rejects where the browser has no audio worklets. */
export function loadSampo(context: BaseAudioContext) {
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

/**
 * The slices in frames of the decoded recording. The browser may have decoded it at another rate
 * than the one that the project counts in.
 */
export function decodedSlices(
  slices: readonly SamplerSlice[],
  sampleRate: number,
  buffer: Pick<AudioBuffer, 'sampleRate' | 'length'>,
): SamplerSlice[] {
  const scale = buffer.sampleRate / sampleRate;
  return slices.map((slice) => {
    const start = Math.min(buffer.length - 1, Math.round(slice.start * scale));
    const end = Math.min(buffer.length, Math.round((slice.start + slice.frames) * scale));
    return { ...slice, start, frames: Math.max(1, end - start) };
  });
}

export class SampoVoice implements EngineVoice {
  readonly node: AudioWorkletNode;
  /** The loops as the audio thread has them */
  private loops: EngineLoops = new Map<string, EngineSample>();
  /** The recordings on the audio thread and their numbers */
  private readonly sounds = new Map<AudioBuffer, number>();
  private sent = 0;

  /** Undefined until the context has loaded the voice */
  static create(context: BaseAudioContext, values: EngineValues) {
    return ready.has(context) ? new SampoVoice(context, values) : undefined;
  }

  private constructor(context: BaseAudioContext, values: EngineValues) {
    const processorOptions: SampoOptions = { values: { ...values } };
    this.node = new AudioWorkletNode(context, 'sampo', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions,
    });
  }

  private send(message: SampoMessage, transfer: Transferable[] = []) {
    this.node.port.postMessage(message, transfer);
  }
  /**
   * A recording goes to the audio thread once, however many loops are cut from it. A change of the
   * slices sends only them, and only those of the loop that changed.
   */
  sample(loops: EngineLoops = new Map<string, EngineSample>()) {
    const before = this.loops;
    this.loops = loops;
    for (const loop of before.keys())
      if (!loops.has(loop)) this.send({ type: 'load', loop, slices: [] });
    for (const [loop, { buffer, sampleRate, slices }] of loops) {
      const old = before.get(loop);
      const same = old?.buffer === buffer;
      if (same && old.slices === slices && old.sampleRate === sampleRate) continue;
      const decoded = decodedSlices(slices, sampleRate, buffer);
      if (same) this.send({ type: 'cut', loop, slices: decoded });
      else this.send({ type: 'load', loop, sound: this.sound(buffer), slices: decoded });
    }
    const played = new Set([...loops.values()].map(({ buffer }) => buffer));
    for (const [buffer, id] of this.sounds) {
      if (played.has(buffer)) continue;
      this.sounds.delete(buffer);
      this.send({ type: 'forget', id });
    }
  }
  /** The number of a recording, which is sent when it is new */
  private sound(buffer: AudioBuffer) {
    const known = this.sounds.get(buffer);
    if (known !== undefined) return known;
    const id = this.sent++;
    this.sounds.set(buffer, id);
    // Copies, because the studio draws and plays the decoded recording too.
    const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, index) =>
      buffer.getChannelData(index).slice(),
    );
    this.send(
      { type: 'sound', id, sound: { channels, sampleRate: buffer.sampleRate } },
      channels.map((channel) => channel.buffer),
    );
    return id;
  }
  set(values: EngineValues) {
    this.send({ type: 'set', values: { ...values } });
  }
  add({ start, end, pitch, velocity, loop }: EngineNote) {
    this.send({ type: 'notes', notes: [{ start, end, pitch, velocity, ...(loop && { loop }) }] });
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
