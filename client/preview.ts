import type { CompiledArrangement, ProjectTrack } from '../shared/project.js';
import { isHat } from './drum-kit.js';
import type { Samples } from './drum-kit.js';
import { drumVoice, makeNoise, presets, synthVoice } from './instruments.js';
import type { Preset } from './instruments.js';

export type Channel = Pick<ProjectTrack, 'muted' | 'solo' | 'gain' | 'pan'> & { preset: Preset };
export type Mix = { channels: Channel[]; master: number; samples: Samples };
export type Range = { start: number; end: number; loop: boolean };

export function channelLevel(channel: Channel, anySolo: boolean) {
  return channel.muted || (anySolo && !channel.solo) ? 0 : channel.gain;
}

type Note = CompiledArrangement['tracks'][number]['notes'][number];
type Event = { track: number; note: Note; tick: number };

export function playbackEvents(song: CompiledArrangement, range: Range) {
  const events: Event[] = [];
  song.tracks.forEach(({ notes, channel }, track) => {
    for (const note of notes) {
      if (note.tick >= range.end) break;
      if (note.tick < range.start && (channel === 9 || note.tick + note.duration <= range.start))
        continue;
      events.push({ track, note, tick: Math.max(range.start, note.tick) });
    }
  });
  return events.sort((a, b) => a.tick - b.tick);
}

export class Transport {
  private timer?: number;
  private readonly master: GainNode;
  private readonly limiter: DynamicsCompressorNode;
  private readonly buses: { level: GainNode; pan: StereoPannerNode }[];
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private hat?: AudioScheduledSourceNode;
  private readonly noise: AudioBuffer;
  private readonly events: Event[];
  private readonly secondsPerTick: number;
  private readonly length: number;
  private readonly anchor: number;
  private cursor = 0;
  private cycle = 0;

  constructor(
    private readonly context: AudioContext,
    private readonly song: CompiledArrangement,
    private readonly range: Range,
    private mix: Mix,
    private readonly progress: (tick: number) => void,
    private readonly finished: (error?: string) => void,
  ) {
    if (song.tracks.length > 128 || (range.loop && range.end - range.start < song.ppq / 4)) {
      throw new Error('Unsupported playback range');
    }
    this.events = playbackEvents(song, range);
    this.secondsPerTick = 60 / song.bpm / song.ppq;
    this.length = (range.end - range.start) * this.secondsPerTick;
    this.noise = makeNoise(context);
    this.master = context.createGain();
    const limiter = context.createDynamicsCompressor();
    this.limiter = limiter;
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    this.master.connect(limiter).connect(context.destination);
    this.buses = song.tracks.map(() => {
      const level = context.createGain();
      const pan = context.createStereoPanner();
      level.connect(pan).connect(this.master);
      return { level, pan };
    });
    this.update(mix);
    this.anchor = context.currentTime + 0.05;
  }

  update(mix: Mix) {
    this.mix = mix;
    const solo = mix.channels.some((channel) => channel.solo);
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(mix.master, now, 0.006);
    this.buses.forEach(({ level, pan }, index) => {
      const channel = mix.channels[index];
      level.gain.setTargetAtTime(channelLevel(channel, solo), now, 0.006);
      pan.pan.setTargetAtTime(channel.pan, now, 0.006);
    });
  }

  private schedule({ track, tick, note }: Event, when: number) {
    const drum = this.song.tracks[track].channel === 9;
    const preset = this.mix.channels[track].preset;
    const remaining = (this.range.end - tick) * this.secondsPerTick;
    const voice = drum
      ? drumVoice(this.context, this.mix.samples, this.noise, note.pitch, when)
      : synthVoice(
          this.context,
          preset,
          note.pitch,
          when,
          (note.tick + note.duration - tick) * this.secondsPerTick,
        );
    const { source, output, level } = voice;
    const duration = Math.min(remaining, voice.duration);
    const envelope = this.context.createGain();
    const peak = (level * note.velocity) / 127;
    const sampled = drum && this.mix.samples.has(note.pitch);
    const attack = Math.min(duration / 4, drum ? 0.001 : presets[preset].attack);
    envelope.gain.setValueAtTime(sampled ? peak : 0, when);
    envelope.gain.linearRampToValueAtTime(peak, when + attack);
    if (sampled || (!drum && preset !== 'pluck')) {
      envelope.gain.setValueAtTime(peak, when + duration - Math.min(duration / 3, 0.025));
    }
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    output.connect(envelope).connect(this.buses[track].level);
    if (drum && isHat(note.pitch)) {
      this.hat?.stop(when);
      this.hat = source;
    }
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      if (source === this.hat) this.hat = undefined;
    };
    source.start(when);
    source.stop(when + duration);
  }

  position() {
    const elapsed = Math.max(0, this.context.currentTime - this.anchor);
    const offset = this.range.loop ? elapsed % this.length : Math.min(this.length, elapsed);
    return this.range.start + Math.floor(offset / this.secondsPerTick);
  }

  // Timers refill a short queue. Every onset and loop is anchored to the audio clock.
  start() {
    const pump = () => {
      const now = this.context.currentTime;
      if (!this.range.loop && now >= this.anchor + this.length) {
        this.stop();
        this.finished();
        return;
      }
      this.progress(this.position());
      if (!this.events.length) return;
      const horizon = now + 0.12;
      if (this.range.loop && now > this.anchor + (this.cycle + 1) * this.length) {
        this.cycle = Math.floor((now - this.anchor) / this.length);
        this.cursor = 0;
      }
      while (true) {
        if (this.cursor === this.events.length) {
          if (!this.range.loop) return;
          this.cursor = 0;
          this.cycle++;
        }
        const event = this.events[this.cursor];
        const when =
          this.anchor +
          this.cycle * this.length +
          (event.tick - this.range.start) * this.secondsPerTick;
        if (when >= horizon) return;
        this.cursor++;
        if (when < now - 0.015) continue;
        if (this.sources.size >= 256) {
          this.stop();
          this.finished('Too many simultaneous notes. Reduce the number of overlapping clips.');
          return;
        }
        this.schedule(event, when);
      }
    };
    this.timer = window.setInterval(pump, 30);
    pump();
  }

  stop() {
    window.clearInterval(this.timer);
    this.master.disconnect();
    this.limiter.disconnect();
    for (const source of this.sources) source.stop();
    this.sources.clear();
  }
}
