import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { audioAsset, MAX_DECODED_BYTES, soundFile } from '../client/audio-track/import.js';
import { MAX_SOUND_BYTES } from '../shared/project.js';
import type { AudioAsset, Project } from '../shared/project.js';
import { openProjectFile, packProject } from '../shared/project-file.js';
import { cutWav, decodeWav, mono } from './audio-file.js';
import { checkSounds } from './aeon-file.js';
import type { Transcription } from './example-song-kit.js';
import { studioSounds } from './studio-sounds.js';

/** The files of a song that is written with `example-song-kit.ts`: recordings and the .aeon file */

const sounds = new Map<string, Uint8Array>();

export interface RecordingOptions {
  name?: string;
  /** Seconds of the file to keep. The samples between them are not changed. */
  from?: number;
  to?: number;
}

/**
 * Read a WAV file as a recording of the project. The whole file goes into the project, or the
 * part from `from` to `to`, and a clip counts its offset from the start of that part.
 */
export async function readRecording(
  id: string,
  path: string,
  { name = basename(path).replace(/\.wav$/i, ''), from = 0, to }: RecordingOptions = {},
): Promise<AudioAsset> {
  const whole = new Uint8Array(readFileSync(path));
  const bytes = from > 0 || to !== undefined ? cutWav(whole, from, to) : whole;
  if (bytes.length > MAX_SOUND_BYTES.wav) throw new Error(`${path} is larger than 256 MB`);
  const { rate, channels } = decodeWav(bytes);
  if (!channels[0]?.length) throw new Error(`${path} has no sound from ${from} s on`);
  const file = await soundFile(new Uint8Array(bytes).buffer, 'wav');
  sounds.set(file.sha256, bytes);
  const recording = { length: channels[0].length, sampleRate: rate };
  return audioAsset(id, name, file, recording, channels);
}

export const readTranscription = (path: string) =>
  JSON.parse(readFileSync(path, 'utf8')) as Transcription;

/**
 * Write the project with its recordings as an .aeon file and open it again as the studio does.
 * Every version that somebody has heard keeps its file, so a file is not replaced unless asked.
 */
export async function writeSong(
  project: Project,
  path: string,
  { overwrite = false }: { overwrite?: boolean } = {},
) {
  if (existsSync(path) && !overwrite)
    throw new Error(`${path} exists. Give the song a new number, or set overwrite.`);
  const { problems, warnings } = checkSounds(project, await studioSounds());
  if (problems.length) throw new Error(`Unknown sounds: ${problems.join('. ')}`);
  const decoded = (project.audio ?? []).reduce(
    (sum, { frames, sampleRate, channels }) =>
      sum + (frames / sampleRate) * 48_000 * 4 * Math.min(2, channels),
    0,
  );
  if (decoded > MAX_DECODED_BYTES)
    throw new Error('The recordings take more than 3 GB of memory. Cut them, or leave some out.');
  const { file, missing } = await packProject(project, async ({ sha256 }) => sounds.get(sha256));
  if (missing.length)
    throw new Error(`Recordings without a file: ${missing.map(({ name }) => name).join(', ')}`);
  const opened = await openProjectFile(file);
  const wanted = new Set((project.audio ?? []).map((asset) => asset.file.sha256));
  for await (const { sha256 } of opened.sounds(new Set(wanted))) wanted.delete(sha256);
  if (wanted.size) throw new Error('A recording does not come back out of the file.');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, new Uint8Array(await file.arrayBuffer()));
  return { path, bytes: file.size, tracks: project.tracks.length, decoded, warnings };
}

export interface Phrase {
  /** Seconds in the recording */
  from: number;
  to: number;
  /** The level of the loudest 50 ms in dBFS */
  peakDb: number;
}

export interface PhraseOptions {
  /** What is below this level for `gap` seconds is silence */
  floorDb?: number;
  gap?: number;
  /** Seconds that are kept around a phrase */
  before?: number;
  after?: number;
  /** Shorter sounds are left out */
  shortest?: number;
}

/** The parts of a recording that sound, such as the phrases of a singer, cut at zero crossings */
export function findPhrases(
  channels: readonly Float32Array[],
  rate: number,
  { floorDb = -45, gap = 0.5, before = 0.05, after = 0.15, shortest = 0.1 }: PhraseOptions = {},
): Phrase[] {
  const sound = mono(channels);
  const hop = Math.round(rate / 100);
  const frames = Math.floor(sound.length / hop);
  const levels = Array.from({ length: frames }, (_, frame) => {
    let sum = 0;
    for (let i = frame * hop; i < (frame + 1) * hop; i++) sum += sound[i] ** 2;
    return Math.sqrt(sum / hop);
  });
  const floor = 10 ** (floorDb / 20);
  const spans: [number, number][] = [];
  levels.forEach((level, frame) => {
    if (level < floor) return;
    const last = spans.at(-1);
    if (last && frame - last[1] <= gap * 100) last[1] = frame + 1;
    else spans.push([frame, frame + 1]);
  });
  const crossing = (seconds: number) => {
    const at = Math.max(0, Math.min(sound.length - 1, Math.round(seconds * rate)));
    for (let away = 0; away < rate / 200; away++)
      for (const i of [at - away, at + away])
        if (i > 0 && i < sound.length && sound[i - 1] <= 0 && sound[i] >= 0) return i / rate;
    return at / rate;
  };
  return spans
    .filter(([from, to]) => to - from >= shortest * 100)
    .map(([from, to], index, all) => {
      // The margins of two phrases do not cross.
      const start = Math.max(from / 100 - before, index ? all[index - 1][1] / 100 : 0);
      const end = Math.min(
        to / 100 + after,
        all[index + 1]?.[0] !== undefined ? all[index + 1][0] / 100 : sound.length / rate,
      );
      let loudest = 0;
      for (let frame = from; frame < to; frame++)
        loudest = Math.max(
          loudest,
          levels.slice(frame, frame + 5).reduce((sum, level) => sum + level ** 2, 0) / 5,
        );
      return {
        from: crossing(start),
        to: crossing(end),
        peakDb: 10 * Math.log10(Math.max(loudest, 1e-12)),
      };
    });
}
