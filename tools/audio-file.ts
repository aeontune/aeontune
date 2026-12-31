import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { encodeWav } from '../client/audio-track/wav.js';
import type { WavFormat } from '../client/audio-track/wav.js';

/** Reading and cutting of audio files for the song tools */

export interface Sound {
  rate: number;
  channels: Float32Array[];
}

interface WavChunks {
  code: number;
  count: number;
  rate: number;
  bits: number;
  /** Bytes of one frame */
  frame: number;
  /** Where the samples are */
  from: number;
  size: number;
}

export function wavChunks(bytes: Uint8Array): WavChunks {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const name = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 12 || name(0) !== 'RIFF' || name(8) !== 'WAVE')
    throw new Error('This is not a WAV file');
  let format: Omit<WavChunks, 'from' | 'size'> | undefined;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    if (name(at) === 'fmt ') {
      const code = view.getUint16(at + 8, true);
      format = {
        // The extended format has the real one behind its first fields.
        code: code === 0xfffe ? view.getUint16(at + 32, true) : code,
        count: view.getUint16(at + 10, true),
        rate: view.getUint32(at + 12, true),
        frame: view.getUint16(at + 20, true),
        bits: view.getUint16(at + 22, true),
      };
    }
    if (name(at) === 'data' && format)
      return { ...format, from: at + 8, size: Math.min(size, bytes.length - at - 8) };
    at += 8 + size + (size % 2);
  }
  throw new Error('This WAV file has no sound');
}

/** The samples of a WAV file with 16, 24 or 32 bits or with floats */
export function decodeWav(bytes: Uint8Array): Sound {
  const { code, count, rate, bits, frame, from, size } = wavChunks(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read =
    code === 3 && bits === 32
      ? (at: number) => view.getFloat32(at, true)
      : code === 1 && bits === 16
        ? (at: number) => view.getInt16(at, true) / 0x8000
        : code === 1 && bits === 24
          ? (at: number) => (view.getUint16(at, true) + view.getInt8(at + 2) * 65536) / 0x800000
          : code === 1 && bits === 32
            ? (at: number) => view.getInt32(at, true) / 0x80000000
            : undefined;
  if (!read) throw new Error(`WAV format ${code} with ${bits} bits is not supported`);
  const frames = Math.floor(size / frame);
  const channels = Array.from({ length: count }, () => new Float32Array(frames));
  for (let channel = 0; channel < count; channel++) {
    const to = channels[channel];
    for (let i = 0, at = from + (channel * bits) / 8; i < frames; i++, at += frame)
      to[i] = read(at);
  }
  return { rate, channels };
}

/** A sound file at a rate, in stereo unless one channel is asked for. Not WAV needs ffmpeg. */
export function readSound(path: string, rate = 48_000, count: 1 | 2 = 2): Sound {
  if (/\.wav$/i.test(path)) {
    const bytes = readFileSync(path);
    if (wavChunks(bytes).rate === rate) {
      const { channels } = decodeWav(bytes);
      const [left, right = left] = channels;
      return { rate, channels: count === 1 ? [mono([left, right])] : [left, right] };
    }
  }
  const { stdout, stderr, status, error } = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-ac', String(count), '-ar', String(rate), '-f', 'f32le', '-'],
    { maxBuffer: 2 ** 31 - 1 },
  );
  if (error || status) throw new Error(`Could not read ${path}: ${error?.message ?? stderr}`);
  // A copy, because the bytes of a buffer need not start where a float can.
  const mixed = new Float32Array(new Uint8Array(stdout).buffer);
  if (count === 1) return { rate, channels: [mixed] };
  const frames = mixed.length / 2;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    left[i] = mixed[2 * i];
    right[i] = mixed[2 * i + 1];
  }
  return { rate, channels: [left, right] };
}

export function mono(channels: readonly Float32Array[]): Float32Array {
  const [left, right = left] = channels;
  if (left === right) return left;
  return left.map((value, i) => (value + right[i]) / 2);
}

/** Leave out the start of a WAV file, and all behind `to` seconds, without a change of a sample */
export function cutWav(bytes: Uint8Array, from: number, to = Infinity): Uint8Array {
  const { rate, frame, from: start, size } = wavChunks(bytes);
  const frames = Math.floor(size / frame);
  const first = Math.min(frames, Math.max(0, Math.round(from * rate)));
  const last = Math.min(frames, Math.max(first, to === Infinity ? frames : Math.round(to * rate)));
  const data = bytes.subarray(start + first * frame, start + last * frame);
  const head = bytes.slice(0, start);
  const view = new DataView(head.buffer);
  view.setUint32(4, start - 8 + data.length, true);
  view.setUint32(start - 4, data.length, true);
  const out = new Uint8Array(start + data.length);
  out.set(head);
  out.set(data, start);
  return out;
}

export const wavBytes = ({ rate, channels }: Sound, format: WavFormat = 'pcm24') =>
  new Uint8Array(encodeWav(channels, rate, format));
