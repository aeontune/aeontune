import workletUrl from './worklet.ts?worker&url';

const ready = new WeakSet<BaseAudioContext>();
const loading = new WeakMap<BaseAudioContext, Promise<void>>();

/**
 * Load the reverb, the compressor, the width and the limiter of the master bus once for a context.
 * Rejects where the browser has no audio worklets. Without them the inserts and the width pass the
 * sound on as it is, and the master bus falls back to a compressor node of the browser.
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
  width: { inputs: 1, outputs: [2, 1] },
  vocal: { inputs: 1, outputs: [2, 1] },
};

/** The processor of an insert or of the width. Undefined until the context has loaded them. */
export function effectNode(context: BaseAudioContext, effect: keyof typeof ports) {
  if (!ready.has(context)) return undefined;
  const { inputs, outputs } = ports[effect];
  return new AudioWorkletNode(context, `channel-${effect}`, {
    numberOfInputs: inputs,
    numberOfOutputs: outputs.length,
    outputChannelCount: outputs,
  });
}

/**
 * The limiter of the master bus, which always hears and gives two channels. Undefined until the
 * context has loaded the effects. With `meter` it reports its loudness and its gain to its port.
 */
export function limiterNode(context: BaseAudioContext, meter: boolean) {
  if (!ready.has(context)) return undefined;
  return new AudioWorkletNode(context, 'master-limiter', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
    processorOptions: { meter },
  });
}

export function setting(node: AudioWorkletNode, name: string) {
  const param = node.parameters.get(name);
  if (!param) throw new Error('Unknown effect setting');
  return param;
}
