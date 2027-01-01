import { DEFAULT_DECODE_RATE, decodeSound } from '../client/audio-track/import.js';
import { initialChannel } from '../client/playback.js';
import { engineLoops, loopRecordings } from '../client/sampler/loops.js';
import { heardGroups, heardTracks, missingRecordings, renderWav } from '../client/wav-export.js';
import type { StemMode, WavSource } from '../client/wav-export.js';
import { DEFAULT_MASTER_GAIN, compileProject } from '../shared/project.js';
import type { AutomationPoint, LaneName, Project } from '../shared/project.js';
import { openProjectFile, soundFiles } from '../shared/project-file.js';
import { FIRST_LOOP } from '../shared/sampler.js';
import { groupChannel, silences } from '../shared/track-groups.js';
import { readZip } from '../shared/zip.js';

/*
 * The page that `render-files.ts` opens in a browser without a window. It takes the project from
 * the server of the tool, renders it with the WAV export of the studio and sends the files back.
 */

export interface RenderJob {
  /** Files for each track and group, and how. None without it. */
  stems?: StemMode;
  mix: boolean;
  /** The mix with floats, which keep what is louder than full scale */
  float?: boolean;
  /** Only these tracks and groups sound, by ID or name. All that are not muted without it. */
  only?: string[];
  /** Tracks and groups that are silent, by ID or name */
  mute?: string[];
  /** The song ends here, in bars */
  endBar?: number;
  /** Lanes that replace those of the project, each of a track or a group by its ID */
  lanes?: { owner: string; parameter: LaneName; points: readonly AutomationPoint[] }[];
  /** Renders of single tracks that run at the same time */
  jobs: number;
}

export type RenderMessage =
  | { type: 'alive'; done: number }
  | { type: 'note'; text: string }
  | { type: 'done' }
  | { type: 'failed'; text: string };

const send = (message: RenderMessage) =>
  fetch('/render/message', { method: 'POST', body: JSON.stringify(message) });

async function save(name: string, file: Blob) {
  const answer = await fetch(`/render/file?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    body: file,
  });
  if (!answer.ok) throw new Error(`Could not write ${name}`);
}

function chosen(project: Project, names: readonly string[] | undefined, what: string) {
  const found = new Set<string>();
  for (const name of names ?? []) {
    const tracks = [...project.tracks, ...(project.groups ?? [])].filter(
      (track) => track.id === name || track.name.toLowerCase() === name.toLowerCase(),
    );
    if (!tracks.length) throw new Error(`There is no track or group ${name} to ${what}`);
    for (const { id } of tracks) found.add(id);
  }
  return found;
}

function withLanes(project: Project, lanes: RenderJob['lanes'] = []): Project {
  const moved = <T extends { id: string; automation?: object }>(owner: T): T => {
    const own = lanes.filter((lane) => lane.owner === owner.id);
    if (!own.length) return owner;
    const replaced = Object.fromEntries(own.map(({ parameter, points }) => [parameter, points]));
    return { ...owner, automation: { ...owner.automation, ...replaced } };
  };
  return { ...project, tracks: project.tracks.map(moved), groups: project.groups?.map(moved) };
}

async function run() {
  const job = (await (await fetch('/render/job')).json()) as RenderJob;
  const opened = await openProjectFile(await (await fetch('/render/project')).blob());
  const project = withLanes(opened.project, job.lanes);
  const end = project.songEndTick ?? project.durationTicks;
  const cut = job.endBar === undefined ? end : Math.min(end, job.endBar * project.ppq * 4);
  const song = compileProject({ ...project, songEndTick: cut });

  // Only what sounds before the end is decoded, because a decoded stem takes a lot of memory.
  const needed = new Set(
    song.tracks.flatMap(({ audio }) => audio?.map((clip) => clip.audioId) ?? []),
  );
  // Of a sampler only the loops that a note plays.
  const loops = new Map(
    project.tracks.map((track, index) => {
      const played = new Set(song.tracks[index].notes.map(({ loop = FIRST_LOOP }) => loop));
      const recordings = [...loopRecordings(track)].filter(([loop]) => played.has(loop));
      return [track.id, new Set(recordings.map(([, audioId]) => audioId))];
    }),
  );
  for (const recordings of loops.values()) for (const id of recordings) needed.add(id);
  const only = chosen(project, job.only, 'play alone');
  const mute = chosen(project, job.mute, 'mute');
  // What is chosen plays solo, and neither its own mute nor that of its group is in the way.
  const chosenGroups = new Set(
    project.tracks.flatMap(({ id, groupId }) => (only.has(id) && groupId ? [groupId] : [])),
  );
  const tracks = project.tracks.map((track) => ({
    ...track,
    muted: only.size ? track.muted && !only.has(track.id) : track.muted || mute.has(track.id),
    solo: only.size ? only.has(track.id) : track.solo,
  }));
  const groups = (project.groups ?? []).map((group) => ({
    ...groupChannel(group),
    muted: only.size
      ? group.muted && !only.has(group.id) && !chosenGroups.has(group.id)
      : group.muted || mute.has(group.id),
    solo: only.size ? only.has(group.id) : group.solo,
  }));
  const { unheard } = silences(tracks, groups);
  const quiet = new Set(tracks.filter((_, index) => unheard[index]).map(({ id }) => id));
  const groupOf = new Map(tracks.map(({ id, groupId }) => [id, groupId]));
  for (const { id } of project.audio ?? []) {
    const players = [
      ...(project.audioClips ?? []).filter(({ audioId }) => audioId === id),
      ...project.tracks
        .filter((track) => loops.get(track.id)!.has(id))
        .map((track) => ({ trackId: track.id })),
    ];
    // A silent track can still be what a compressor listens to, alone or through its group.
    const listened = [...tracks, ...groups].some(({ effects }) =>
      effects?.some(
        (effect) =>
          effect.type === 'compressor' &&
          effect.sidechainTrackId !== undefined &&
          players.some(({ trackId }) =>
            [trackId, groupOf.get(trackId)].includes(effect.sidechainTrackId),
          ),
      ),
    );
    if (!listened && players.every(({ trackId }) => quiet.has(trackId))) needed.delete(id);
  }
  const assets = (project.audio ?? []).filter(({ id }) => needed.has(id));
  const wanted = new Set(assets.map(({ file }) => file.sha256));
  const formats = new Map(soundFiles(project).map(({ sha256, format }) => [sha256, format]));
  const audio = new Map<string, AudioBuffer>();
  for await (const { sha256, bytes } of opened.sounds(wanted)) {
    const buffer = await decodeSound(bytes, formats.get(sha256)!, DEFAULT_DECODE_RATE);
    for (const asset of assets) if (asset.file.sha256 === sha256) audio.set(asset.id, buffer);
  }

  const source: WavSource = {
    title: project.title,
    song,
    channels: tracks.map((track) => ({
      ...initialChannel(track),
      loops: engineLoops(track, assets, audio),
    })),
    groups,
    master: project.masterGain ?? DEFAULT_MASTER_GAIN,
    audio,
    loops: project.tracks.map(loopRecordings),
  };
  const missing = missingRecordings(source);
  if (missing) await send({ type: 'note', text: `${missing} recordings are missing and silent` });

  // The files have the number of their track, and the groups go on after the last track.
  const heard = heardTracks(song, source.channels, groups).flatMap((sounds, index) =>
    sounds ? [{ id: song.tracks[index].id, number: index + 1 }] : [],
  );
  if (job.stems !== 'raw')
    for (const { id } of heardGroups(song, source.channels, groups)) {
      const place = groups.findIndex((group) => group.id === id);
      heard.push({ id, number: song.tracks.length + place + 1 });
    }
  const total = Number(job.mix) + (job.stems ? heard.length : 0);
  const progress = new Map<string, number>();
  const timer = setInterval(() => {
    const done = [...progress.values()].reduce((sum, value) => sum + value, 0) / total;
    void send({ type: 'alive', done });
  }, 1000);

  const mix = async () => {
    const file = await renderWav({ kind: 'mix', format: job.float ? 'float32' : 'pcm24' }, source, {
      progress: (done) => progress.set('mix', done),
    });
    await save('mix', file.blob);
  };
  // Each file is a save of its own, so that the memory limit of a multitrack save in the
  // studio is not in the way of a long song.
  const stem = async ({ id, number }: (typeof heard)[number]) => {
    const file = await renderWav({ kind: 'stems', mode: job.stems!, only: id }, source, {
      progress: (done) => progress.set(id, done),
    });
    const [entry] = await readZip(file.blob);
    const name = entry.name.replace(/^\d+ /, '').replace(/\.wav$/, '');
    await save(`${String(number).padStart(2, '0')} ${name}`, new Blob([await entry.read()]));
  };
  const queue = [
    ...(job.mix ? [mix] : []),
    ...(job.stems ? heard.map((one) => () => stem(one)) : []),
  ];
  try {
    const workers = Array.from({ length: Math.max(1, job.jobs) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await next();
    });
    await Promise.all(workers);
  } finally {
    clearInterval(timer);
  }
  await send({ type: 'done' });
}

const failed = (error: unknown) =>
  void send({
    type: 'failed',
    text: error instanceof Error ? (error.stack ?? error.message) : String(error),
  });
addEventListener('error', ({ error, message }) => failed(error ?? message));
addEventListener('unhandledrejection', ({ reason }) => {
  // The client of Vite looks for its live reload, which this server does not have.
  if (reason instanceof Error && reason.stack?.includes('/@vite/client')) return;
  void failed(reason);
});
run().catch(failed);
