import { coarsePeaks } from '../../shared/audio-clips.js';
import { sha256 } from '../../shared/project-file.js';
import type { AudioAsset, SoundFile, SoundFormat } from '../../shared/project.js';
import { parseRex } from '../../shared/rex.js';
import { encodeWav } from './wav.js';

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
