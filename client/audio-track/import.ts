import { coarsePeaks } from '../../shared/audio-clips.js';
import { MAX_SOUND_BYTES } from '../../shared/project.js';
import { MAX_PROJECT_FILE_BYTES, sha256 } from '../../shared/project-file.js';
import type { AudioAsset, SoundFile, SoundFormat } from '../../shared/project.js';
import { parseRex } from '../../shared/rex.js';
import { encodeWav } from './wav.js';

/** Ten minutes. A decoded recording takes about 23 MB of memory for each minute in stereo. */
export const MAX_AUDIO_SECONDS = 10 * 60;
/**
 * The most memory that the decoded recordings of a project may take when one is imported. That is
 * 27 stereo stems of five minutes at 48 kHz. A page that runs out of memory closes, and unsaved
 * work goes with it, so an import stops before.
 */
export const MAX_DECODED_BYTES = 3 * 1024 ** 3;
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
  const format = /\.mp3$/i.test(file.name) || /mpeg|mp3/i.test(file.type) ? 'mp3' : 'wav';
  const limit = MAX_SOUND_BYTES[format];
  if (file.size > limit)
    return `${format === 'mp3' ? 'MP3' : 'WAV'} files can be up to ${limit / 1024 ** 2} MB.`;
  return undefined;
}

/**
 * The length of a WAV file by its header, or nothing where the header does not tell. A small file
 * at a low rate can be hours long, which is known here before it is decoded into gigabytes.
 */
export function wavSeconds(bytes: ArrayBuffer): number | undefined {
  const view = new DataView(bytes);
  const name = (at: number) => String.fromCharCode(...new Uint8Array(bytes, at, 4));
  if (view.byteLength < 12 || name(0) !== 'RIFF' || name(8) !== 'WAVE') return undefined;
  let rate = 0;
  for (let at = 12; at + 8 <= view.byteLength;) {
    const size = view.getUint32(at + 4, true);
    if (name(at) === 'fmt ' && at + 20 <= view.byteLength) rate = view.getUint32(at + 16, true);
    // A file that was written as a stream does not know the size of its data.
    if (name(at) === 'data')
      return rate ? Math.min(size, view.byteLength - at - 8) / rate : undefined;
    at += 8 + size + (size % 2);
  }
  return undefined;
}

/** Why the project has no room for another recording, or nothing when it has */
export function roomProblem(
  sounds: readonly { file: Pick<SoundFile, 'bytes'>; decoded: number }[],
): string | undefined {
  const total = (count: (sound: (typeof sounds)[number]) => number) =>
    sounds.reduce((sum, sound) => sum + count(sound), 0);
  if (total(({ file }) => file.bytes) > MAX_PROJECT_FILE_BYTES)
    return 'With this file the project would be larger than 1 GB, which is the most that an .aeon file can hold.';
  if (total(({ decoded }) => decoded) > MAX_DECODED_BYTES)
    return `With this file the recordings of the project would take more than ${MAX_DECODED_BYTES / 1024 ** 3} GB of memory.`;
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

/** Decode a sound of a project: its file may also be a REX file, which no browser knows. */
export function decodeSound(bytes: ArrayBuffer, format: SoundFormat, sampleRate: number) {
  if (format === 'wav' || format === 'mp3') return decodeAudio(bytes, sampleRate);
  const rex = parseRex(new Uint8Array(bytes));
  return decodeAudio(encodeWav(rex.channels, rex.sampleRate), sampleRate);
}

/** What the project keeps of a file. A sound that is not REX is WAV by its first bytes, or MP3. */
export async function soundFile(
  bytes: ArrayBuffer,
  format: SoundFormat = new TextDecoder('latin1').decode(bytes.slice(0, 4)) === 'RIFF'
    ? 'wav'
    : 'mp3',
): Promise<SoundFile> {
  return { sha256: await sha256(bytes), bytes: bytes.byteLength, format };
}

export const bufferChannels = (buffer: AudioBuffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));

/** What the project keeps of a recording */
export function audioAsset(
  id: string,
  name: string,
  file: SoundFile,
  recording: { length: number; sampleRate: number },
  channels: readonly ArrayLike<number>[],
): AudioAsset {
  return {
    id,
    name,
    file,
    frames: recording.length,
    sampleRate: Math.round(recording.sampleRate),
    channels: channels.length,
    peaks: coarsePeaks(channels),
  };
}
