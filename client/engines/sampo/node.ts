import workletUrl from './worklet.ts?worker&url';
import type { SampoMessage, SampoOptions } from './worklet.js';
import type { SamplerSlice } from '../../../shared/sampler.js';
import type { EngineNote, EngineSample, EngineValues, EngineVoice } from '../engine.js';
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
  private buffer?: AudioBuffer;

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
  /** The sound goes to the audio thread once. A change of the slices sends only them. */
  sample(sample: EngineSample | undefined) {
    const buffer = sample?.buffer;
    const slices = buffer ? decodedSlices(sample.slices, sample.sampleRate, buffer) : [];
    if (buffer === this.buffer) {
      this.send({ type: 'cut', slices });
      return;
    }
    this.buffer = buffer;
    if (!buffer) {
      this.send({ type: 'load', slices });
      return;
    }
    // Copies, because the studio draws and plays the decoded recording too.
    const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, index) =>
      buffer.getChannelData(index).slice(),
    );
    this.send(
      { type: 'load', sound: { channels, sampleRate: buffer.sampleRate }, slices },
      channels.map((channel) => channel.buffer),
    );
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
