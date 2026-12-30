import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { composeProject, DEFAULT_BRIEF } from './music.js';
import { serializeProject } from './project.js';
import type { AudioAsset, Project, SoundFormat } from './project.js';
import { MAX_PROJECT_FILE_BYTES, openProjectFile, packProject } from './project-file.js';
import { deflate, readZip, zip } from './zip.js';

const text = (value: string) => new TextEncoder().encode(value);
const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const asset = (
  id: string,
  name: string,
  data: Uint8Array,
  format: SoundFormat = 'wav',
): AudioAsset => ({
  id,
  name,
  file: { sha256: hash(data), bytes: data.length, format },
  frames: 100,
  sampleRate: 48_000,
  channels: 1,
  peaks: [1],
});
const beat = text('CAT the beat');
const voice = text('RIFF the voice');
const project: Project = {
  ...composeProject(DEFAULT_BRIEF, 'packed'),
  audio: [
    asset('one', 'Beat', beat, 'rx2'),
    asset('two', 'Voice/../take', voice),
    // The same file once more, and another file with a name that is taken
    asset('three', 'Beat again', beat, 'rx2'),
    asset('four', 'beat', text('CAT more'), 'rx2'),
  ],
};
const all = [beat, voice, text('CAT more')];
const from = (sounds: Uint8Array[]) => (file: { sha256: string }) =>
  Promise.resolve(sounds.find((data) => hash(data) === file.sha256));
const wanted = new Set(all.map(hash));

async function sounds(file: Blob, hashes: ReadonlySet<string> = wanted) {
  const found: string[] = [];
  for await (const sound of (await openProjectFile(file)).sounds(hashes)) {
    expect(hash(new Uint8Array(sound.bytes))).toBe(sound.sha256);
    found.push(sound.sha256);
  }
  return found;
}
const song = (value: unknown) => ({ name: 'project.json', data: text(JSON.stringify(value)) });

describe('.aeon files', () => {
  it('hold the song and each of its sounds once, with names for people', async () => {
    const { file, missing } = await packProject(project, from(all));
    expect(missing).toEqual([]);
    expect(file.type).toBe('application/octet-stream');
    const files = await readZip(file);
    expect(files.map(({ name }) => name)).toEqual([
      'project.json',
      'audio/Beat.rx2',
      'audio/Voice-..-take.wav',
      'audio/beat 2.rx2',
    ]);
    expect(await files[1].read()).toEqual(beat);
    const opened = await openProjectFile(file);
    expect(serializeProject(opened.project)).toBe(serializeProject(project));
    expect(await sounds(file)).toEqual(all.map(hash));
    // Only what is asked for is unpacked.
    expect(await sounds(file, new Set([hash(voice)]))).toEqual([hash(voice)]);
  });

  it('are written without the sounds that are missing', async () => {
    const { file, missing } = await packProject(project, from([voice]));
    expect(missing.map(({ id }) => id)).toEqual(['one', 'three', 'four']);
    expect(await sounds(file)).toEqual([hash(voice)]);
  });

  it('leave out a sound that is damaged or is another one', async () => {
    const other = Uint8Array.from(beat, (byte) => byte ^ 1);
    const file = zip([
      song(project),
      { name: 'audio/Beat.rx2', data: other },
      // The name does not matter, and a sound outside audio/ is none.
      { name: 'audio/renamed', data: voice },
      { name: 'CAT more.rx2', data: text('CAT more') },
    ]);
    expect(await sounds(file)).toEqual([hash(voice)]);
  });

  it('open after another program packed them again', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'aeon-'));
    try {
      const { file } = await packProject(project, from(all));
      writeFileSync(join(directory, 'a.zip'), new Uint8Array(await file.arrayBuffer()));
      try {
        execFileSync('unzip', ['-q', 'a.zip', '-d', 'song'], { cwd: directory });
        execFileSync('zip', ['-q', '-r', '../b.zip', '.'], { cwd: join(directory, 'song') });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; // Not on this system.
        throw error;
      }
      const again = new Blob([readFileSync(join(directory, 'b.zip'))]);
      expect((await openProjectFile(again)).project).toEqual((await openProjectFile(file)).project);
      expect((await sounds(again)).sort()).toEqual(all.map(hash).sort());
    } finally {
      rmSync(directory, { recursive: true });
    }
  });

  it('are refused with a reason when they cannot be opened', async () => {
    const refused = (file: Blob, reason: string) =>
      expect(openProjectFile(file)).rejects.toThrow(reason);
    await refused(new Blob([]), 'damaged or is not');
    await refused(new Blob(['MThd']), 'damaged or is not');
    await refused(new Blob(['{"schemaVersion":1}']), 'older version');
    await refused(zip([{ name: 'song.json', data: text('{}') }]), 'damaged or is not');
    await refused(zip([{ name: 'project.json', data: text('{') }]), 'damaged or is not');
    await refused(zip([song({ ...project, tracks: 1 })]), 'damaged or is not');
    await refused(zip([song({ ...project, schemaVersion: 99 })]), 'another version');
    const huge = new Blob([]);
    Object.defineProperty(huge, 'size', { value: 2 * MAX_PROJECT_FILE_BYTES });
    await refused(huge, '1 GB');
  });

  it('stay within their limits, whatever they claim', async () => {
    const claims = Array.from({ length: 5 }, (_, index) => ({
      ...asset(`big-${index}`, 'Big', text(String(index))),
      file: { sha256: hash(text(String(index))), bytes: 2 ** 28, format: 'wav' as const },
    }));
    const large = { ...project, audio: claims };
    await expect(openProjectFile(zip([song(large)]))).rejects.toThrow('1 GB');
    await expect(packProject(large, from([]))).rejects.toThrow('1 GB');
    // A song that says it is small and is not
    const data = text(JSON.stringify(project));
    const bytes = await zip([
      { name: 'project.json', data, deflated: await deflate(data) },
    ]).arrayBuffer();
    const view = new DataView(bytes);
    view.setUint32(view.getUint32(bytes.byteLength - 6, true) + 24, 100, true);
    await expect(openProjectFile(new Blob([bytes]))).rejects.toThrow('damaged');
  });
});
