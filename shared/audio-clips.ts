import { MAX_AUDIO_PEAKS } from './project.js';
import type { AudioAsset, AudioClip, Project } from './project.js';
import type { AudioClipPlacement } from './project-edits.js';

/** A recording plays at its own speed, so its length in ticks follows the tempo of the project. */
export const secondsPerTick = (project: Pick<Project, 'tempoMap' | 'ppq'>) =>
  60 / project.tempoMap[0].bpm / project.ppq;

/** The ticks that a number of frames of a recording takes, rounded up to a whole tick */
export function audioTicks(
  project: Pick<Project, 'tempoMap' | 'ppq'>,
  asset: Pick<AudioAsset, 'sampleRate'>,
  frames: number,
) {
  return Math.max(1, Math.ceil(frames / asset.sampleRate / secondsPerTick(project) - 1e-9));
}

/** The frames of a recording that a number of ticks takes */
export function audioFrames(
  project: Pick<Project, 'tempoMap' | 'ppq'>,
  asset: Pick<AudioAsset, 'sampleRate'>,
  ticks: number,
) {
  return Math.round(ticks * secondsPerTick(project) * asset.sampleRate);
}

/**
 * The loudest sample of each slice of a recording, 0 to 255. Every channel counts, so a sound on
 * one side shows as well.
 */
export function coarsePeaks(
  channels: readonly ArrayLike<number>[],
  count = MAX_AUDIO_PEAKS / 2,
): number[] {
  const frames = channels[0]?.length ?? 0;
  const slices = Math.max(1, Math.min(count, MAX_AUDIO_PEAKS, frames));
  const peaks = new Array<number>(slices).fill(0);
  for (const channel of channels) {
    for (let slice = 0; slice < slices; slice++) {
      const end = Math.floor(((slice + 1) * frames) / slices);
      let peak = 0;
      for (let frame = Math.floor((slice * frames) / slices); frame < end; frame++) {
        const level = Math.abs(channel[frame]);
        if (level > peak) peak = level;
      }
      peaks[slice] = Math.max(peaks[slice], Math.min(255, Math.round(peak * 255)));
    }
  }
  return peaks;
}

/**
 * A clip of a whole recording from a tick on. It ends with the recording, or with the project
 * where the recording is longer.
 */
export function wholeAudioClip(
  project: Project,
  asset: AudioAsset,
  place: Pick<AudioClip, 'id' | 'trackId' | 'startTick'>,
  offsetFrames = 0,
): AudioClip {
  if (place.startTick < 0 || place.startTick >= project.durationTicks)
    throw new Error('The recording starts after the end of the project.');
  const offset = Math.max(0, Math.min(asset.frames - 1, Math.round(offsetFrames)));
  return {
    ...place,
    audioId: asset.id,
    durationTicks: Math.min(
      audioTicks(project, asset, asset.frames - offset),
      project.durationTicks - place.startTick,
    ),
    offsetFrames: offset,
  };
}

/**
 * Move an edge of a clip. The recording stays where it is on the timeline: a later start leaves
 * out more of it, and the clip never shows more than the recording has.
 */
export function trimAudioClip(
  project: Project,
  clip: AudioClip,
  asset: AudioAsset,
  edge: 'start' | 'end',
  tick: number,
): AudioClipPlacement {
  const end = clip.startTick + clip.durationTicks;
  const { trackId } = clip;
  if (edge === 'end') {
    const longest = audioTicks(project, asset, asset.frames - clip.offsetFrames);
    const next = Math.max(
      clip.startTick + 1,
      Math.min(tick, clip.startTick + longest, project.durationTicks),
    );
    return {
      trackId,
      startTick: clip.startTick,
      durationTicks: next - clip.startTick,
      offsetFrames: clip.offsetFrames,
    };
  }
  // The tick where the recording itself starts, which may be before the project does.
  const origin =
    clip.startTick - Math.floor(clip.offsetFrames / asset.sampleRate / secondsPerTick(project));
  const startTick = Math.max(0, origin, Math.min(tick, end - 1));
  const offsetFrames = Math.max(
    0,
    Math.min(
      asset.frames - 1,
      clip.offsetFrames + audioFrames(project, asset, startTick - clip.startTick),
    ),
  );
  return { trackId, startTick, durationTicks: end - startTick, offsetFrames };
}

/** A clip at another start, on its track or on another audio track, inside the project */
export function movedAudioClip(
  project: Project,
  clip: AudioClip,
  trackId: string,
  tick: number,
): AudioClipPlacement {
  const startTick = Math.max(0, Math.min(project.durationTicks - 1, tick));
  return {
    trackId,
    startTick,
    durationTicks: Math.min(clip.durationTicks, project.durationTicks - startTick),
    offsetFrames: clip.offsetFrames,
  };
}
