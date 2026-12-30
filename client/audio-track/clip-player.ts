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
}

/** What tells one placement of a clip from another. A clip that changes gets a new one. */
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
      });
    }
  }
  return starts;
}

/** A start that is due this soon begins a moment later, so that it is not late for its place. */
const LEAD = 0.005;
/** Seconds of the fades that keep a cut recording from clicking */
const FADE = 0.004;
const MAX_SOUNDING = 64;

type Sounding = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  signature: string;
  cycle: number;
  when: number;
  end: number;
};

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
    /** Where the track at a place plays in: the input of its bus */
    private readonly output: (track: number) => AudioNode | undefined,
  ) {}

  /** Take the clips of a song. Sounds of clips that changed or went away fade out. */
  update(song: CompiledArrangement, buffers: ReadonlyMap<string, AudioBuffer> = new Map()) {
    this.clips = playedClips(song);
    this.buffers = buffers;
    const current = new Set(this.clips.map(clipSignature));
    const now = this.context.currentTime;
    for (const [key, sound] of this.sounding) {
      if (current.has(sound.signature)) continue;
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
      const output = this.output(start.clip.track);
      // A recording that is not there yet starts when it arrives, as far in as the song has got.
      if (!buffer || !output) continue;
      const duration = Math.min(start.duration, buffer.duration - start.offset);
      if (duration < 0.002) continue;
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      const fade = Math.min(FADE, duration / 2);
      source.buffer = buffer;
      gain.gain.setValueAtTime(0, start.when);
      gain.gain.linearRampToValueAtTime(1, start.when + fade);
      gain.gain.setValueAtTime(1, start.when + duration - fade);
      gain.gain.linearRampToValueAtTime(0, start.when + duration);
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

  private silence({ source, gain, when }: Sounding, now: number) {
    try {
      if (when > now) {
        source.stop();
        return;
      }
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, 0.003);
      source.stop(now + 0.02);
    } catch {
      // It has already ended.
    }
  }
}
