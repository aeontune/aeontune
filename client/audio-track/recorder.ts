import workletUrl from './capture-worklet.ts?worker&url';
import type { CaptureMessage } from './capture-worklet.js';
import { masterDelay } from '../master-delay.js';

export interface InputDevice {
  id: string;
  label: string;
}

/** The inputs of this computer. Their names are empty until the browser has allowed one. */
export async function inputDevices(media = navigator.mediaDevices): Promise<InputDevice[]> {
  if (!media?.enumerateDevices) return [];
  const devices = await media.enumerateDevices();
  let unnamed = 0;
  return devices
    .filter(({ kind, deviceId }) => kind === 'audioinput' && deviceId !== 'default')
    .map(({ deviceId, label }) => ({ id: deviceId, label: label || `Input ${++unnamed}` }));
}

/** What to tell the user when an input does not open */
export function inputProblem(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'The browser did not allow the microphone. Allow it in the site settings, then record again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'The chosen input is not connected. Choose another input.';
  if (name === 'NotReadableError')
    return 'The input is in use by another program, or the system does not let the browser use it.';
  return error instanceof Error && error.message
    ? error.message
    : 'Recording could not start in this browser.';
}

/** The constraints of a recording: the input as it is, without the processing of a call */
export function inputConstraints(deviceId: string): MediaStreamConstraints {
  return {
    audio: {
      ...(deviceId && { deviceId: { exact: deviceId } }),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
    video: false,
  };
}

export async function openInput(deviceId: string, media = navigator.mediaDevices) {
  if (!media?.getUserMedia) throw new Error('This browser cannot record audio.');
  return media.getUserMedia(inputConstraints(deviceId));
}

/**
 * The delay between what the player hears and what arrives from the input, in seconds: the way
 * through the master bus, the way out to the speakers and the way in from the input. The clip
 * leaves that much out at its start.
 */
export function roundTripLatency(
  context: { baseLatency?: number; outputLatency?: number },
  /** The settings of the input track, which name its latency in some browsers */
  input: object,
) {
  const { latency = 0 } = input as { latency?: number };
  const seconds =
    masterDelay(context) + (context.baseLatency ?? 0) + (context.outputLatency ?? 0) + latency;
  return Number.isFinite(seconds) ? Math.max(0, Math.min(0.5, seconds)) : 0;
}

export interface Recorded {
  channels: Float32Array<ArrayBuffer>[];
  sampleRate: number;
}

export interface Capture {
  /** The time on the audio clock of the first sample */
  readonly started: Promise<number>;
  /** Seconds recorded so far */
  seconds: () => number;
  /** Read an interval, with the end frame excluded, and release its completed blocks. */
  slice: (from: number, to: number) => Recorded;
  /** End the recording and close the input */
  stop: () => Promise<void>;
}

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

/** Record an input on the clock that plays the song, so that the two line up to the sample. */
export async function startCapture(context: AudioContext, stream: MediaStream): Promise<Capture> {
  if (!context.audioWorklet) throw new Error('This browser cannot record audio.');
  let load = loaded.get(context);
  if (!load) {
    load = context.audioWorklet.addModule(workletUrl);
    loaded.set(context, load);
    load.catch(() => loaded.delete(context));
  }
  await load;
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, 'aeontune-capture', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 2,
    channelCountMode: 'max',
  });
  // The graph only runs nodes that lead to the output, so the capture leads there in silence.
  const silent = context.createGain();
  silent.gain.value = 0;
  source.connect(node).connect(silent).connect(context.destination);

  const blocks: Float32Array[][] = [];
  let frames = 0;
  let discarded = 0;
  let begin: (time: number) => void = () => undefined;
  let end: () => void = () => undefined;
  const started = new Promise<number>((resolve) => {
    begin = resolve;
  });
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  node.port.onmessage = ({ data }: MessageEvent<CaptureMessage>) => {
    if (data.type === 'done') {
      end();
      return;
    }
    if (!frames) begin(data.frame / context.sampleRate);
    blocks.push(data.channels);
    frames += data.channels[0].length;
  };

  function slice(from: number, to: number): Recorded {
    const end = Math.min(to, frames);
    const channels = Array.from(
      { length: blocks[0]?.length ?? 0 },
      () => new Float32Array(Math.max(0, end - from)),
    );
    let offset = discarded;
    let consumed = 0;
    for (const block of blocks) {
      if (offset >= end) break;
      const next = offset + block[0].length;
      if (next > from) {
        const first = Math.max(0, from - offset);
        const last = Math.min(end - offset, block[0].length);
        channels.forEach((channel, index) =>
          channel.set((block[index] ?? block[0]).subarray(first, last), offset + first - from),
        );
      }
      offset = next;
      if (next <= end) {
        consumed++;
        discarded = next;
      }
    }
    blocks.splice(0, consumed);
    return { channels, sampleRate: context.sampleRate };
  }

  return {
    started,
    slice,
    seconds: () => frames / context.sampleRate,
    async stop() {
      node.port.postMessage('stop');
      // A clock that does not run sends no last block.
      await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 500))]);
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      silent.disconnect();
      for (const track of stream.getTracks()) track.stop();
    },
  };
}
