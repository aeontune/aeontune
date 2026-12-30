import { coarsePeaks } from '../../shared/audio-clips.js';
import type { AudioAsset } from '../../shared/project.js';

export const MAX_AUDIO_FILE_BYTES = 64 * 1024 * 1024;
/** Ten minutes. A decoded recording takes about 23 MB of memory for each minute in stereo. */
export const MAX_AUDIO_SECONDS = 10 * 60;
/** The rate that recordings are decoded at before playback has a clock of its own */
export const DEFAULT_DECODE_RATE = 48_000;

const TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/vnd.wave',
];
export const AUDIO_FILE_ACCEPT = '.mp3,.wav,audio/mpeg,audio/wav';

/** Why a file cannot be imported, or nothing when it can be tried */
export function audioFileProblem(file: { name: string; type: string; size: number }) {
  if (!TYPES.includes(file.type.toLowerCase()) && !/\.(mp3|wav)$/i.test(file.name))
    return 'Choose an MP3 or a WAV file.';
  if (!file.size) return 'This file is empty.';
  if (file.size > MAX_AUDIO_FILE_BYTES) return 'Audio files can be up to 64 MB.';
  return undefined;
}

/** The name of a recording from the name of its file */
export function recordingName(fileName: string) {
  const name = fileName
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .trim();
  return name || 'Audio';
}

/** Decode a file. The bytes are copied first, because decoding takes its buffer away. */
export async function decodeAudio(bytes: ArrayBuffer, sampleRate: number): Promise<AudioBuffer> {
  const Offline =
    globalThis.OfflineAudioContext ??
    (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!Offline) throw new Error('This browser cannot decode audio.');
  const context = new Offline(2, 1, sampleRate);
  return context.decodeAudioData(bytes.slice(0));
}

export const bufferChannels = (buffer: AudioBuffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));

/** What the project keeps of a recording */
export function audioAsset(
  id: string,
  name: string,
  recording: { length: number; sampleRate: number },
  channels: readonly ArrayLike<number>[],
): AudioAsset {
  return {
    id,
    name,
    frames: recording.length,
    sampleRate: Math.round(recording.sampleRate),
    channels: channels.length,
    peaks: coarsePeaks(channels),
  };
}
