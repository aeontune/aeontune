import type { AudioAsset, AudioClip, CompiledAudioClip, Project } from './project.js';

/*
 * The gain and the fades of an audio clip. A fade belongs to an edge of the clip and is a straight
 * line between silence and the gain of the clip. It is measured in ticks, as the clip is, so that
 * the two fades of a clip always fit into it, whatever the tempo.
 */
export const MIN_CLIP_GAIN_DB = -48;
export const MAX_CLIP_GAIN_DB = 12;

/** What a clip does to the level of its recording. A clip without any of it plays as it is. */
export type AudioClipLevel = Pick<AudioClip, 'gainDb' | 'fadeInTicks' | 'fadeOutTicks'>;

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

export const dbToGain = (db: number) => 10 ** (db / 20);

/**
 * Two fades that fit into a length. Fades that would cross both shrink by the same share, so that
 * they meet and keep their proportion.
 */
export function fitFades(durationTicks: number, fadeInTicks = 0, fadeOutTicks = 0) {
  const total = fadeInTicks + fadeOutTicks;
  if (total <= durationTicks) return { fadeInTicks, fadeOutTicks };
  const start = Math.round((fadeInTicks * durationTicks) / total);
  return { fadeInTicks: start, fadeOutTicks: durationTicks - start };
}

/** A clip after its length changed, with fades that still fit. A clip without fades stays. */
export function withFittingFades<T extends AudioClip>(clip: T): T {
  return clip.fadeInTicks || clip.fadeOutTicks
    ? { ...clip, ...fitFades(clip.durationTicks, clip.fadeInTicks, clip.fadeOutTicks) }
    : clip;
}

/** The longest fade at an edge of a clip: up to where the fade of the other edge begins */
export const longestFade = (clip: AudioClip, edge: 'in' | 'out') =>
  clip.durationTicks - ((edge === 'in' ? clip.fadeOutTicks : clip.fadeInTicks) ?? 0);

/**
 * The gain and fades of a clip as playback and the drawing use them. A recording that is shorter
 * than its clip, as after a slower tempo, ends inside it, and the fade-out then ends with the
 * sound in place of falling into the silence behind it.
 */
export function compiledLevel(
  project: Pick<Project, 'tempoMap' | 'ppq'>,
  asset: Pick<AudioAsset, 'sampleRate' | 'frames'>,
  clip: AudioClip,
): Pick<CompiledAudioClip, 'gain' | 'fadeIn' | 'fadeOut' | 'fadeEnd'> {
  const end = Math.min(
    clip.durationTicks,
    audioTicks(project, asset, asset.frames - clip.offsetFrames),
  );
  const { fadeInTicks, fadeOutTicks } = fitFades(end, clip.fadeInTicks, clip.fadeOutTicks);
  return {
    ...(clip.gainDb ? { gain: dbToGain(clip.gainDb) } : {}),
    ...(fadeInTicks ? { fadeIn: fadeInTicks } : {}),
    ...(fadeOutTicks ? { fadeOut: fadeOutTicks, fadeEnd: end } : {}),
  };
}

/** The level at a place of a clip, in ticks from its start */
export function levelAt(
  { gain = 1, fadeIn = 0, fadeOut = 0, fadeEnd = 0 }: ReturnType<typeof compiledLevel>,
  tick: number,
) {
  const rise = fadeIn ? tick / fadeIn : 1;
  const fall = fadeOut ? (fadeEnd - tick) / fadeOut : 1;
  return gain * Math.max(0, Math.min(1, rise, fall));
}
