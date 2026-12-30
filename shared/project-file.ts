import { parseProjectJson, serializeProject } from './project.js';
import type { AudioAsset, Project, SoundFile } from './project.js';
import { deflate, readZip, zip } from './zip.js';
import type { ZipEntry } from './zip.js';

/*
 * An .aeon file: a ZIP archive with the song in project.json and its sounds in audio/. A sound is
 * found by the SHA-256 of its bytes, so the names in audio/ are for people only.
 * See docs/adr/0014-aeon-file-as-zip-archive.md.
 */
export const PROJECT_FILE_EXTENSION = '.aeon';
export const MAX_PROJECT_JSON_BYTES = 64 * 1024 * 1024;
export const MAX_PROJECT_FILE_BYTES = 1024 * 1024 * 1024;
const SONG = 'project.json';
const SOUNDS = 'audio/';

/** A problem with a project file, in words for the user */
export class ProjectFileError extends Error {}

const TOO_LARGE = 'Projects can be up to 1 GB with their sounds.';
const DAMAGED = 'This file is damaged or is not an AeonTune project.';

export async function sha256(bytes: BufferSource): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function projectJson(project: Project): string {
  const json = serializeProject(project);
  if (new Blob([json]).size > MAX_PROJECT_JSON_BYTES)
    throw new ProjectFileError('The song without its sounds is larger than 64 MB.');
  return json;
}

/** The files that a project plays, each once */
export function soundFiles(project: Project): SoundFile[] {
  return [...new Map((project.audio ?? []).map(({ file }) => [file.sha256, file])).values()];
}

/** Names for the files in the archive: the name of the recording, and a number where it is taken */
function entryNames() {
  const taken = new Set<string>();
  return ({ name, file }: AudioAsset) => {
    const base = name.replace(/[^\p{L}\p{M}\p{N} _.-]+/gu, '-').replace(/^[\s.-]+|[\s.]+$/g, '');
    for (let number = 1; ; number++) {
      const entry = `${base || 'sound'}${number > 1 ? ` ${number}` : ''}.${file.format}`;
      // Some file systems do not tell upper from lower case.
      if (taken.has(entry.toLowerCase())) continue;
      taken.add(entry.toLowerCase());
      return SOUNDS + entry;
    }
  };
}

/** Write an .aeon file. Recordings without a sound at hand stay in the song and are named. */
export async function packProject(
  project: Project,
  sound: (file: SoundFile) => Promise<Uint8Array | undefined>,
  modified?: Date,
): Promise<{ file: Blob; missing: AudioAsset[] }> {
  const json = new TextEncoder().encode(projectJson(project));
  const total = soundFiles(project).reduce((sum, { bytes }) => sum + bytes, json.length);
  if (total > MAX_PROJECT_FILE_BYTES) throw new ProjectFileError(TOO_LARGE);
  const entries: ZipEntry[] = [{ name: SONG, data: json, deflated: await deflate(json) }];
  const missing: AudioAsset[] = [];
  const packed = new Map<string, boolean>();
  const entryName = entryNames();
  for (const asset of project.audio ?? []) {
    const { sha256 } = asset.file;
    if (!packed.has(sha256)) {
      const data = await sound(asset.file);
      packed.set(sha256, !!data);
      if (data) entries.push({ name: entryName(asset), data });
    }
    if (!packed.get(sha256)) missing.push(asset);
  }
  // Not marked as a ZIP archive, because some browsers unpack those after a download.
  const archive = zip(entries, modified);
  return { file: archive.slice(0, archive.size, 'application/octet-stream'), missing };
}

export interface OpenedProjectFile {
  readonly project: Project;
  /** Unpack the wanted sounds one after the other. Damaged and unknown files are left out. */
  sounds(wanted: ReadonlySet<string>): AsyncGenerator<{ sha256: string; bytes: ArrayBuffer }>;
}

export async function openProjectFile(file: Blob): Promise<OpenedProjectFile> {
  if (file.size > MAX_PROJECT_FILE_BYTES + MAX_PROJECT_JSON_BYTES)
    throw new ProjectFileError(TOO_LARGE);
  if ((await file.slice(0, 1).text()) === '{')
    throw new ProjectFileError(
      'This file was made with an older version of AeonTune and can no longer be opened.',
    );
  const files = await readZip(file).catch((): never => {
    throw new ProjectFileError(DAMAGED);
  });
  const song = files.find(({ name }) => name === SONG);
  if (!song || song.size > MAX_PROJECT_JSON_BYTES) throw new ProjectFileError(DAMAGED);
  let project: Project;
  try {
    project = parseProjectJson(new TextDecoder().decode(await song.read()));
  } catch (error) {
    throw new ProjectFileError(
      error instanceof Error && error.message === 'Invalid project schema version'
        ? 'This project was made with another version of AeonTune and cannot be opened.'
        : DAMAGED,
    );
  }
  const known = soundFiles(project);
  if (known.reduce((sum, { bytes }) => sum + bytes, song.size) > MAX_PROJECT_FILE_BYTES)
    throw new ProjectFileError(TOO_LARGE);

  return {
    project,
    async *sounds(wanted) {
      const left = new Map(
        known.filter((item) => wanted.has(item.sha256)).map((item) => [item.sha256, item.bytes]),
      );
      let budget = MAX_PROJECT_FILE_BYTES;
      for (const entry of files) {
        if (!left.size) return;
        // A file of another size cannot be one of the sounds, so it is not unpacked.
        if (!entry.name.startsWith(SOUNDS) || ![...left.values()].includes(entry.size)) continue;
        budget -= entry.size;
        if (budget < 0) throw new ProjectFileError(TOO_LARGE);
        const bytes = await entry.read().catch(() => undefined);
        if (!bytes) continue;
        const hash = await sha256(bytes);
        if (left.delete(hash)) yield { sha256: hash, bytes: bytes.buffer };
      }
    },
  };
}
