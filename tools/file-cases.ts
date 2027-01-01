import { createHash } from 'node:crypto';
import { openProjectFile, soundFiles } from '../shared/project-file.js';
import { zip } from '../shared/zip.js';
import type { ZipEntry } from '../shared/zip.js';

/*
 * .aeon files that open and others that do not, with the answer of the web version. The native app
 * has a reader of its own in `desktop/files`, whose tests open the same files. `npm run cases:files`
 * writes them.
 */

export const FILE_CASES = new URL('../desktop/files/tests/cases.json', import.meta.url);

const text = (value: string) => new TextEncoder().encode(value);
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Deflate without compressing, so that every version of Node writes the same file. */
function packed(data: Uint8Array) {
  const head = [
    1,
    data.length & 255,
    data.length >> 8,
    ~data.length & 255,
    (~data.length >> 8) & 255,
  ];
  return Uint8Array.from([...head, ...data]);
}

const kick = text('the bytes of a kick');
const snare = text('the bytes of a snare, a little longer');

const recording = (id: string, data: Uint8Array, bytes = data.length) => ({
  id,
  name: id,
  file: { sha256: hash(data), bytes, format: 'wav' },
  frames: 4,
  sampleRate: 48_000,
  channels: 1,
  peaks: [1, 2],
});

const song = (more: object = {}) => ({
  schemaVersion: 2,
  projectId: 'song',
  title: 'Ääni',
  revisionId: 0,
  ppq: 480,
  durationTicks: 7680,
  tempoMap: [{ startTick: 0, bpm: 120 }],
  meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
  key: { root: 0, mode: 'minor' },
  tracks: [],
  patterns: [],
  clips: [],
  sections: [],
  harmony: [],
  ...more,
});

const withSounds = song({ audio: [recording('kick', kick), recording('snare', snare)] });

const entry = (name: string, data: Uint8Array, deflated = false): ZipEntry => ({
  name,
  data,
  ...(deflated && { deflated: packed(data) }),
});
const json = (value: unknown, deflated = true) =>
  entry('project.json', text(JSON.stringify(value)), deflated);

const archive = async (...entries: ZipEntry[]) =>
  new Uint8Array(await zip(entries, new Date(2027, 0, 1, 12)).arrayBuffer());

/** Where the records of an archive begin */
function places(file: Uint8Array) {
  const view = new DataView(file.buffer);
  const end = file.length - 22;
  return { view, end, directory: view.getUint32(end + 16, true) };
}

/** An archive with something else in it than it should have */
async function broken(change: (at: ReturnType<typeof places>) => void, deflated = true) {
  const file = await archive(json(song(), deflated));
  change(places(file));
  return file;
}

const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));

async function files(): Promise<Record<string, Uint8Array>> {
  const good = await archive(json(song()));
  const comment = join(good, text('a comment'));
  new DataView(comment.buffer).setUint16(good.length - 2, 9, true);
  const large = Array.from({ length: 12 }, (_, index) =>
    recording(`r${index}`, text(`${index}`), 100_000_000),
  );
  return {
    deflated: good,
    stored: await archive(json(song(), false)),
    'with a comment': comment,
    'with a byte order mark': await archive(
      entry('project.json', join(Uint8Array.of(0xef, 0xbb, 0xbf), text(JSON.stringify(song())))),
    ),
    'with sounds': await archive(
      json(withSounds),
      entry('audio/kick.wav', kick),
      entry('audio/snare.wav', snare, true),
    ),
    'with sounds under other names': await archive(
      entry('audio/one', snare),
      entry('audio/two', kick),
      json(withSounds),
    ),
    'with a sound outside of its folder': await archive(
      json(withSounds),
      entry('kick.wav', kick),
      entry('audio/snare.wav', snare),
    ),
    'with a sound twice': await archive(
      json(withSounds),
      entry('audio/kick.wav', kick),
      entry('audio/kick 2.wav', kick),
    ),
    'with another sound of the same size': await archive(
      json(withSounds),
      entry(
        'audio/kick.wav',
        kick.map((byte) => byte ^ 1),
      ),
      entry('audio/snare.wav', snare),
    ),
    'with a damaged sound': await archive(
      json(withSounds),
      entry('audio/kick.wav', kick),
      entry('audio/snare.wav', snare),
    ).then((file) => {
      file[30 + 'project.json'.length + file[18] + file[19] * 256 + 30 + 14 + 3] ^= 1;
      return file;
    }),
    'with more sounds than allowed': await archive(json(song({ audio: large }))),
    empty: new Uint8Array(0),
    'another kind of file': text('RIFF and so on, which is no archive at all'),
    'an old project': text(JSON.stringify(song())),
    'without a song': await archive(entry('song.json', text('{}'))),
    'an archive without files': await archive(),
    'broken JSON': await archive(entry('project.json', text('{"title"'))),
    'another version': await archive(json(song({ schemaVersion: 3 }))),
    'a song with a fault': await archive(json(song({ ppq: 100 }))),
    'cut in the middle': good.slice(0, good.length >> 1),
    'cut at the end': good.slice(0, -1),
    'cut at the start': good.slice(10),
    'a wrong checksum': await broken(({ view, directory }) =>
      view.setUint32(directory + 16, 1, true),
    ),
    'a smaller size than it has': await broken(({ view, directory }) =>
      view.setUint32(directory + 24, view.getUint32(directory + 24, true) - 1, true),
    ),
    'a larger size than it has': await broken(({ view, directory }) =>
      view.setUint32(directory + 24, view.getUint32(directory + 24, true) + 1, true),
    ),
    'stored with two sizes': await broken(
      ({ view, directory }) =>
        view.setUint32(directory + 24, view.getUint32(directory + 24, true) - 1, true),
      false,
    ),
    'deflated bytes that end too soon': await broken(({ view, directory }) =>
      view.setUint32(directory + 20, view.getUint32(directory + 20, true) - 1, true),
    ),
    encrypted: await broken(({ view, directory }) => view.setUint16(directory + 8, 0x801, true)),
    'another method': await broken(({ view, directory }) =>
      view.setUint16(directory + 10, 12, true),
    ),
    'a song larger than 64 MB': await broken(({ view, directory }) =>
      view.setUint32(directory + 24, 64 * 1024 * 1024 + 1, true),
    ),
    'a file at the wrong place': await broken(({ view, directory }) =>
      view.setUint32(directory + 42, 5, true),
    ),
    'a file behind the end': await broken(({ view, directory }) =>
      view.setUint32(directory + 42, 0xffffff00, true),
    ),
    'a directory behind the end': await broken(({ view, end }) =>
      view.setUint32(end + 16, 0xffffff00, true),
    ),
    'a directory with more files than it has': await broken(({ view, end }) =>
      view.setUint16(end + 10, 2, true),
    ),
    'too many files': await broken(({ view, end }) => view.setUint16(end + 10, 2049, true)),
    'a name longer than the directory': await broken(({ view, directory }) =>
      view.setUint16(directory + 28, 500, true),
    ),
  };
}

async function answer(file: Uint8Array) {
  try {
    const opened = await openProjectFile(new Blob([file as BlobPart]));
    const wanted = new Set(soundFiles(opened.project).map(({ sha256 }) => sha256));
    const sounds = [];
    for await (const { sha256 } of opened.sounds(wanted)) sounds.push(sha256);
    return { title: opened.project.title, sounds };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export async function fileCases() {
  const cases = [];
  for (const [name, file] of Object.entries(await files()))
    cases.push({ name, answer: await answer(file), file: Buffer.from(file).toString('hex') });
  return `[\n${cases.map((item) => JSON.stringify(item)).join(',\n')}\n]\n`;
}
