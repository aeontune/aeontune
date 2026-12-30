import workletUrl from './worklet.ts?worker&url';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/**
 * Load the reverb and the compressor once for a context. Rejects where the browser has no audio
 * worklets. Without them those inserts pass the sound on as it is.
 */
export function loadEffects(context: BaseAudioContext) {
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

const ports = {
  reverb: { inputs: 2, outputs: [2, 1] },
  compressor: { inputs: 1, outputs: [1] },
};

/** The processor of an insert. Undefined until the context has loaded them. */
export function effectNode(context: BaseAudioContext, effect: 'reverb' | 'compressor') {
  if (!ready.has(context)) return undefined;
  const { inputs, outputs } = ports[effect];
  return new AudioWorkletNode(context, `channel-${effect}`, {
    numberOfInputs: inputs,
    numberOfOutputs: outputs.length,
    outputChannelCount: outputs,
  });
}

export function setting(node: AudioWorkletNode, name: string) {
  const param = node.parameters.get(name);
  if (!param) throw new Error('Unknown effect setting');
  return param;
}
