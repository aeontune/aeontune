import { levelAt } from '../../shared/clip-level.js';
import type { CompiledArrangement, CompiledAudioClip } from '../../shared/project.js';

/** A clip of an audio track with the place of its track among the buses */
export type PlayedClip = CompiledAudioClip & { track: number; trackId: string };

/** How the ticks of the played range lie on the audio clock */
export interface ClipTiming {
  /** The time at which the first tick of the range plays in pass 0 */
  anchor: number;
  /** Seconds of one pass over the range */
  length: number;
  range: { start: number; end: number };
  secondsPerTick: number;
  /** The last pass that plays: 0 without a loop, Infinity with one */
  lastCycle: number;
}

export interface ClipStart {
  /** The same for every call while the clip and the pass stay as they are */
  key: string;
  clip: PlayedClip;
  cycle: number;
  /** When the sound starts on the audio clock */
  when: number;
  /** Seconds into the recording where it starts */
  offset: number;
  /** Seconds that it plays, up to the end of the clip or of the played range */
  duration: number;
  /** Ticks into the clip where it starts, which is where its fades stand */
  tick: number;
}

/** A level at a time after the start of a sound. The level moves in a straight line to the next. */
export interface LevelPoint {
  time: number;
  level: number;
}

/**
 * What tells one placement of a clip from another. A clip that changes gets a new one, except
 * for its gain and fades, which a sound that plays can follow.
 */
export const clipSignature = (clip: PlayedClip) =>
  [clip.id, clip.audioId, clip.trackId, clip.tick, clip.duration, clip.offset].join('|');

export function playedClips(song: CompiledArrangement): PlayedClip[] {
  return song.tracks.flatMap(({ id, audio }, track) =>
    (audio ?? []).map((clip) => ({ ...clip, track, trackId: id })),
  );
}

/**
 * The clips that sound between `now` and `horizon`, each with the time and the place in its
 * recording where it starts. A clip that began before `now` starts at `now`, as far into the
 * recording as it would have got: that is how playback begins in the middle of a clip, after a
 * seek, a new loop range or a recording that arrives late. Each pass of a loop starts the clips
 * of the range again, cut to the range.
 */
export function clipStarts(
  clips: readonly PlayedClip[],
  timing: ClipTiming,
  now: number,
  horizon: number,
): ClipStart[] {
  const { anchor, length, range, secondsPerTick, lastCycle } = timing;
  const starts: ClipStart[] = [];
  if (!(length > 0)) return starts;
  for (let cycle = Math.max(0, Math.floor((now - anchor) / length)); cycle <= lastCycle; cycle++) {
    const pass = anchor + cycle * length;
    if (pass >= horizon) break;
    for (const clip of clips) {
      const from = Math.max(clip.tick, range.start);
      const to = Math.min(clip.tick + clip.duration, range.end);
      if (to <= from) continue;
      const start = pass + (from - range.start) * secondsPerTick;
      const end = pass + (to - range.start) * secondsPerTick;
      if (end <= now || start >= horizon) continue;
      const late = Math.max(0, now - start);
      starts.push({
        key: `${clipSignature(clip)}#${cycle}`,
        clip,
        cycle,
        when: start + late,
        offset: clip.offset + (from - clip.tick) * secondsPerTick + late,
        duration: end - start - late,
        tick: from - clip.tick + late / secondsPerTick,
      });
    }
  }
  return starts;
}

/**
 * The level of a sound from its start to its end: the gain and the fades of the clip at the place
 * where the sound starts, inside the short fades that keep every cut from clicking. The clip is
 * cut by its edges and by a seek, a loop or the end of the song, which leave its fades in place.
 */
export function clipLevels(
  { clip, tick }: Pick<ClipStart, 'clip' | 'tick'>,
  duration: number,
  secondsPerTick: number,
): LevelPoint[] {
  const edge = Math.min(FADE, duration / 2);
  const at = (time: number) => ({ time, level: levelAt(clip, tick + time / secondsPerTick) });
  const { fadeIn, fadeOut, fadeEnd = 0 } = clip;
  const corners = [...(fadeIn ? [fadeIn] : []), ...(fadeOut ? [fadeEnd - fadeOut, fadeEnd] : [])];
  return [
    { time: 0, level: 0 },
    at(edge),
    ...corners
      .map((corner) => (corner - tick) * secondsPerTick)
      .filter((time) => time > edge && time < duration - edge)
      .map(at),
    at(duration - edge),
    { time: duration, level: 0 },
  ];
}

/** The level that a sound has at a time after its start */
export function levelBetween(points: readonly LevelPoint[], time: number) {
  const next = points.findIndex((point) => point.time > time);
  if (next < 0) return points[points.length - 1].level;
  if (next === 0) return points[0].level;
  const [from, to] = [points[next - 1], points[next]];
  return from.level + ((to.level - from.level) * (time - from.time)) / (to.time - from.time);
}

/** Let a level follow its points, the first of which it takes at once. */
function schedule(param: AudioParam, start: number, points: readonly LevelPoint[]) {
  points.forEach(({ time, level }, index) => {
    if (index === 0 || level === points[index - 1].level) param.setValueAtTime(level, start + time);
    else param.linearRampToValueAtTime(level, start + time);
  });
}

/** A start that is due this soon begins a moment later, so that it is not late for its place. */
const LEAD = 0.005;
/** Seconds of the fades that keep a cut recording from clicking */
const FADE = 0.004;
/** Seconds in which a sound that plays takes a new gain or new fades */
const GLIDE = 0.01;
const MAX_SOUNDING = 64;

type Sounding = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  signature: string;
  cycle: number;
  when: number;
  end: number;
  start: ClipStart;
  duration: number;
  secondsPerTick: number;
  levels: readonly LevelPoint[];
};

const sameLevel = (a: PlayedClip, b: PlayedClip) =>
  a.gain === b.gain && a.fadeIn === b.fadeIn && a.fadeOut === b.fadeOut && a.fadeEnd === b.fadeEnd;

/**
 * Plays the clips of the audio tracks into the buses of their tracks. `pump` starts whatever is
 * due and is safe to call as often as the transport likes. `reset` forgets what was started, so
 * that the next `pump` starts everything that should sound from the position of the transport on.
 */
export class AudioClipPlayer {
  private clips: PlayedClip[] = [];
  private buffers: ReadonlyMap<string, AudioBuffer> = new Map();
  private readonly sounding = new Map<string, Sounding>();

  constructor(
    private readonly context: BaseAudioContext,
    /** Where the track at a place plays in between two times: the input of its bus */
    private readonly output: (track: number, from: number, until: number) => AudioNode | undefined,
  ) {}

  /**
   * Take the clips of a song. Sounds of clips that changed or went away fade out, and those of
   * clips with another gain or other fades play on and take them.
   */
  update(song: CompiledArrangement, buffers: ReadonlyMap<string, AudioBuffer> = new Map()) {
    this.clips = playedClips(song);
    this.buffers = buffers;
    const current = new Map(this.clips.map((clip) => [clipSignature(clip), clip]));
    const now = this.context.currentTime;
    for (const [key, sound] of this.sounding) {
      const clip = current.get(sound.signature);
      if (clip) {
        if (!sameLevel(clip, sound.start.clip)) this.relevel(sound, clip, now);
        continue;
      }
      this.silence(sound, now);
      this.sounding.delete(key);
    }
  }

  pump(timing: ClipTiming, now: number, horizon: number) {
    for (const [key, sound] of this.sounding) {
      if (sound.cycle > timing.lastCycle) this.silence(sound, now);
      else if (sound.end > now) continue;
      this.sounding.delete(key);
    }
    if (!this.clips.length) return;
    for (const start of clipStarts(this.clips, timing, now + LEAD, horizon)) {
      if (this.sounding.has(start.key) || this.sounding.size >= MAX_SOUNDING) continue;
      const buffer = this.buffers.get(start.clip.audioId);
      // A recording that is not there yet starts when it arrives, as far in as the song has got.
      if (!buffer) continue;
      const duration = Math.min(start.duration, buffer.duration - start.offset);
      if (duration < 0.002) continue;
      const output = this.output(start.clip.track, start.when, start.when + duration);
      if (!output) continue;
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      const { secondsPerTick } = timing;
      const levels = clipLevels(start, duration, secondsPerTick);
      source.buffer = buffer;
      // The first sample can fall just before the first point, where a new node would be at 1.
      gain.gain.value = 0;
      schedule(gain.gain, start.when, levels);
      source.connect(gain).connect(output);
      source.onended = () => gain.disconnect();
      source.start(start.when, start.offset, duration);
      this.sounding.set(start.key, {
        source,
        gain,
        signature: clipSignature(start.clip),
        cycle: start.cycle,
        when: start.when,
        end: start.when + start.duration,
        start,
        duration,
        secondsPerTick,
        levels,
      });
    }
  }

  /** Fade out what sounds and forget what was started. The next `pump` starts from the position. */
  reset(now = this.context.currentTime) {
    for (const sound of this.sounding.values()) this.silence(sound, now);
    this.sounding.clear();
  }

  stop() {
    for (const { source, gain } of this.sounding.values()) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // It never started.
      }
      gain.disconnect();
    }
    this.sounding.clear();
  }

  /** Give a sound the new gain and fades of its clip without starting it again. */
  private relevel(sound: Sounding, clip: PlayedClip, now: number) {
    const { gain, when, duration, secondsPerTick } = sound;
    const before = levelBetween(sound.levels, now - when);
    sound.start = { ...sound.start, clip };
    sound.levels = clipLevels(sound.start, duration, secondsPerTick);
    if (when > now) {
      gain.gain.cancelScheduledValues(0);
      schedule(gain.gain, when, sound.levels);
      return;
    }
    const soon = now - when + GLIDE;
    if (soon >= duration) return;
    sound.levels = [
      { time: now - when, level: before },
      { time: soon, level: levelBetween(sound.levels, soon) },
      ...sound.levels.filter(({ time }) => time > soon),
    ];
    gain.gain.cancelScheduledValues(now);
    schedule(gain.gain, when, sound.levels);
  }

  private silence({ source, gain, when, levels }: Sounding, now: number) {
    try {
      if (when > now) {
        source.stop();
        return;
      }
      gain.gain.cancelScheduledValues(now);
      // Without the rest of a fade the level would jump back to where the fade began.
      gain.gain.setValueAtTime(levelBetween(levels, now - when), now);
      gain.gain.setTargetAtTime(0, now, 0.003);
      source.stop(now + 0.02);
    } catch {
      // It has already ended.
    }
  }
}
