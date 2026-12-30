import { isRex, parseRex } from '../../shared/rex.js';
import {
  DEFAULT_SENSITIVITY,
  guessBeats,
  LOOP_PPQ,
  MAX_LOOP_SECONDS,
  MAX_SLICES,
  recutLoop,
} from '../../shared/sampler.js';
import type { SamplerLoop, SliceSource } from '../../shared/sampler.js';
import { transients } from '../../shared/transients.js';
import type { AudioAsset, SoundFormat } from '../../shared/project.js';
import {
  audioAsset,
  audioFileProblem,
  bufferChannels,
  decodeAudio,
  recordingName,
  soundFile,
} from '../audio-track/import.js';
import { encodeWav } from '../audio-track/wav.js';

export const LOOP_FILE_ACCEPT = '.rx2,.rex,.rcy,.mp3,.wav,audio/mpeg,audio/wav';
const REX_NAME = /\.(rx2|rex|rcy)$/i;
export const MAX_REX_FILE_BYTES = 64 * 1024 * 1024;

export interface ImportedLoop {
  asset: AudioAsset;
  /** The file as it was imported, which is what the browser keeps */
  bytes: ArrayBuffer;
  buffer: AudioBuffer;
  loop: SamplerLoop;
  /** What the user should know about a loop that was imported */
  notice?: string;
}

/** Why a file cannot be a loop, or nothing when it can be tried */
export function loopFileProblem(file: { name: string; type: string; size: number }) {
  if (REX_NAME.test(file.name)) {
    if (!file.size) return 'This file is empty.';
    return file.size > MAX_REX_FILE_BYTES ? 'Loop files can be up to 64 MB.' : undefined;
  }
  const problem = audioFileProblem(file);
  return problem?.startsWith('Choose') ? 'Choose a REX, WAV or MP3 file.' : problem;
}

/** REX2 files start as a container of their own. Of the older ones only the name tells the kind. */
function rexFormat(name: string, bytes: ArrayBuffer): SoundFormat {
  if (new TextDecoder('latin1').decode(bytes.slice(0, 4)) === 'CAT ') return 'rx2';
  return /\.rcy$/i.test(name) ? 'rcy' : 'rex';
}

/** Read a file into a loop: a REX file with its own slices, or a sound that is cut at its hits. */
export async function importLoop(
  file: File,
  id: string,
  { rate, bpm }: { rate: number; bpm: number },
): Promise<ImportedLoop> {
  const problem = loopFileProblem(file);
  if (problem) throw new Error(problem);
  const bytes = await file.arrayBuffer();
  const name = recordingName(file.name);
  if (REX_NAME.test(file.name) || isRex(new Uint8Array(bytes))) {
    const { channels, sampleRate, dropped, ...rex } = parseRex(new Uint8Array(bytes));
    return {
      asset: audioAsset(
        id,
        name,
        await soundFile(bytes, rexFormat(file.name, bytes)),
        { length: channels[0].length, sampleRate },
        channels,
      ),
      bytes,
      buffer: await decodeAudio(encodeWav(channels, sampleRate), rate),
      loop: { audioId: id, ...rex, source: 'file', sensitivity: DEFAULT_SENSITIVITY },
      ...(dropped && {
        notice: `The file has ${MAX_SLICES + dropped} slices. The first ${MAX_SLICES} have keys.`,
      }),
    };
  }
  let buffer: AudioBuffer;
  try {
    buffer = await decodeAudio(bytes, rate);
  } catch {
    throw new Error('This file could not be read as a REX, WAV or MP3 file.');
  }
  if (!buffer.length) throw new Error('This file has no sound.');
  if (buffer.duration > MAX_LOOP_SECONDS)
    throw new Error(`Loops can be up to ${MAX_LOOP_SECONDS} seconds long.`);
  const asset = audioAsset(id, name, await soundFile(bytes), buffer, bufferChannels(buffer));
  const whole: SamplerLoop = {
    audioId: id,
    start: 0,
    frames: asset.frames,
    lengthTicks: guessBeats(buffer.duration, bpm) * LOOP_PPQ,
    source: 'transients',
    sensitivity: DEFAULT_SENSITIVITY,
    slices: [],
  };
  return {
    asset,
    bytes,
    buffer,
    loop: cutLoop(whole, asset.sampleRate, buffer, 'transients', DEFAULT_SENSITIVITY),
  };
}

/** Cut a loop anew from its decoded sound. */
export function cutLoop(
  loop: SamplerLoop,
  /** The rate that the loop counts its frames in */
  sampleRate: number,
  buffer: AudioBuffer,
  source: Exclude<SliceSource, 'file'>,
  sensitivity: number,
): SamplerLoop {
  if (source !== 'transients') return recutLoop(loop, source, sensitivity, []);
  const scale = buffer.sampleRate / sampleRate;
  const from = Math.round(loop.start * scale);
  const to = Math.round((loop.start + loop.frames) * scale);
  const channels = bufferChannels(buffer).map((channel) => channel.subarray(from, to));
  const hits = transients(channels, buffer.sampleRate, sensitivity);
  return recutLoop(
    loop,
    source,
    sensitivity,
    hits.map((frame) => frame / scale),
  );
}
