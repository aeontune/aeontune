import { automationValue, nextAutomationPoint } from '../shared/automation.js';
import type { AutomationPoint, TrackAutomation } from '../shared/project.js';
import type { Kit } from './drum-kit.js';
import { arpeggiate, defaultArpeggio, monophonic } from '../shared/articulation.js';
import type { PlayedNote } from '../shared/articulation.js';
import type { CompiledArrangement, ProjectTrack } from '../shared/project.js';
import { isHat } from './drum-kit.js';
import type { Samples } from './drum-kit.js';
import { drumVoice, makeNoise, presets, synthVoice } from './instruments.js';
import type { Instrument } from './instruments.js';

export type Channel = Pick<ProjectTrack, 'muted' | 'solo' | 'gain' | 'pan'> &
  Instrument & { kit?: Kit; automation?: TrackAutomation };
export type Mix = {
  channels: Channel[];
  master: number;
  samples: Samples;
  kits?: ReadonlyMap<Kit, Samples>;
};
export type Range = { start: number; end: number; loop: boolean };

export function channelLevel(channel: Channel, anySolo: boolean) {
  return channel.muted || (anySolo && !channel.solo) ? 0 : channel.gain;
}

type Event = { track: number; note: PlayedNote; tick: number };

export function playbackEvents(song: CompiledArrangement, range: Range, channels?: Channel[]) {
  const events: Event[] = [];
  song.tracks.forEach(({ notes, channel }, track) => {
    const sound = channel === 9 ? undefined : channels?.[track];
    const played =
      sound?.preset === 'arp'
        ? arpeggiate(notes, song.ppq, range, sound.arp ?? defaultArpeggio)
        : sound?.preset === 'acid'
          ? monophonic(notes, range.end)
          : notes;
    for (const note of played) {
      if (note.tick >= range.end) break;
      if (note.tick < range.start && (channel === 9 || note.tick + note.duration <= range.start))
        continue;
      if (events.length >= 200_000)
        throw new RangeError('Too many notes. Select a shorter playback range.');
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
  private readonly sources = new Map<
    AudioScheduledSourceNode,
    { when: number; end: number; hat: boolean; track: number; gain: AudioParam }
  >();
  private lastCycle: number;
  private from = 0;
  private hat?: AudioScheduledSourceNode;
  private readonly noise: AudioBuffer;
  private events: Event[];
  private readonly secondsPerTick: number;
  private length: number;
  private anchor: number;
  private cursor = 0;
  private cycle = 0;

  constructor(
    private readonly context: AudioContext,
    private song: CompiledArrangement,
    private range: Range,
    private mix: Mix,
    private readonly progress: (tick: number) => void,
    private readonly finished: (error?: string) => void,
  ) {
    if (song.tracks.length > 128 || (range.loop && range.end - range.start < song.ppq / 4)) {
      throw new Error('Unsupported playback range');
    }
    this.events = playbackEvents(song, range, mix.channels);
    this.lastCycle = range.loop ? Infinity : 0;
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
    this.buses = [];
    this.update(mix);
    this.anchor = context.currentTime + 0.05;
  }

  update(mix: Mix, song = this.song) {
    if (song.tracks.length > 128) {
      this.stop();
      this.finished('Playback supports up to 128 tracks.');
      return;
    }
    const previous = this.mix.channels;
    const changed =
      song !== this.song ||
      mix.samples !== this.mix.samples ||
      mix.kits !== this.mix.kits ||
      mix.channels.some((ch, index) => {
        const old = previous[index];
        return (
          ch.preset !== old?.preset ||
          ch.arp !== old.arp ||
          ch.acid !== old.acid ||
          ch.kit !== old.kit ||
          ch.automation !== old.automation
        );
      });
    this.song = song;
    this.mix = mix;
    // The editor appends tracks and undo can remove them from the end.
    while (this.buses.length < song.tracks.length) {
      const level = this.context.createGain();
      const pan = this.context.createStereoPanner();
      level.connect(pan).connect(this.master);
      this.buses.push({ level, pan });
    }
    for (const bus of this.buses.splice(song.tracks.length)) bus.pan.disconnect();
    const solo = mix.channels.some((channel) => channel.solo);
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(mix.master, now, 0.006);
    this.buses.forEach(({ level, pan }, index) => {
      const channel = mix.channels[index];
      level.gain.setTargetAtTime(channelLevel(channel, solo), now, 0.006);
      pan.pan.setTargetAtTime(channel.pan, now, 0.006);
    });
    if (changed) {
      try {
        this.events = playbackEvents(song, this.range, mix.channels);
      } catch {
        this.stop();
        this.finished('Too many notes. Select a shorter playback range.');
        return;
      }
      this.refill(previous);
    }
  }

  changeLoopRange(start: number, end: number, loop = true) {
    if (start === this.range.start && end === this.range.end && loop === this.range.loop) return;
    if (end <= start || (loop && end - start < this.song.ppq / 4)) return;
    const position = this.position();
    const now = this.context.currentTime;
    const range = { start, end, loop };
    this.events = playbackEvents(this.song, range, this.mix.channels);
    this.range = range;
    this.length = (end - start) * this.secondsPerTick;
    this.lastCycle = loop ? Infinity : 0;
    // Keep the playhead inside the new range. Fade voices scheduled for the old range.
    const next = position >= start && position < end ? position : start;
    this.anchor = now + 0.025 - (next - start) * this.secondsPerTick;
    this.cursor = 0;
    this.cycle = 0;
    this.from = now;
    this.hat = undefined;
    for (const [source, voice] of this.sources) {
      if (voice.when > now || voice.end <= now) source.stop();
      else {
        voice.gain.cancelScheduledValues(now);
        voice.gain.setTargetAtTime(0, now, 0.002);
        source.stop(Math.min(voice.end, now + 0.012));
      }
    }
    this.sources.clear();
    this.pump();
  }

  setLoop(enabled: boolean) {
    this.lastCycle = enabled ? Infinity : this.currentCycle();
    this.refill();
  }

  private currentCycle() {
    return Math.max(0, Math.floor((this.context.currentTime - this.anchor) / this.length));
  }

  // Keep the audio clock and sounding notes. Replace only the unplayed queue.
  private refill(previous = this.mix.channels) {
    const switched = this.mix.channels.map(
      (channel, index) =>
        previous[index] &&
        previous[index].preset !== channel.preset &&
        this.song.tracks[index].channel !== 9,
    );
    this.from = this.context.currentTime;
    this.hat = undefined;
    for (const [source, voice] of this.sources) {
      if (voice.when > this.from || voice.track >= this.buses.length) {
        source.stop();
        this.sources.delete(source);
      } else if (switched[voice.track] && voice.end > this.from) {
        voice.gain.cancelScheduledValues(this.from);
        voice.gain.setTargetAtTime(0, this.from, 0.002);
        source.stop(Math.min(voice.end, this.from + 0.01));
      } else if (voice.hat && voice.end > this.from) {
        this.hat = source;
      }
    }
    // A cancelled future hat may have scheduled an early stop on the current one.
    if (this.hat) {
      const current = this.sources.get(this.hat);
      if (current) this.hat.stop(current.end);
    }
    this.cursor = 0;
    this.cycle = this.currentCycle();
    // Audition a new sound immediately on held notes, keeping arps on the grid.
    if (this.from >= this.anchor && switched.some(Boolean)) {
      const tick = this.position();
      for (const event of this.events) {
        if (event.tick > tick) break;
        if (
          switched[event.track] &&
          this.mix.channels[event.track].preset !== 'arp' &&
          event.note.tick + event.note.duration > tick &&
          this.sources.size < 256
        ) {
          this.schedule({ ...event, tick }, this.from);
        }
      }
    }
    this.pump();
  }

  private schedule({ track, tick, note }: Event, when: number) {
    const drum = this.song.tracks[track].channel === 9;
    const channel = this.mix.channels[track];
    const { preset, automation } = channel;
    const samples = (channel.kit && this.mix.kits?.get(channel.kit)) || this.mix.samples;
    const remaining = (this.range.end - tick) * this.secondsPerTick;
    const voice = drum
      ? drumVoice(this.context, samples, this.noise, note.pitch, when)
      : synthVoice(
          this.context,
          this.mix.channels[track],
          tick === note.tick ? note : { ...note, slideFrom: undefined },
          when,
          (note.tick + note.duration - tick) * this.secondsPerTick,
        );
    const { source, output, level } = voice;
    const duration = Math.min(remaining, voice.duration);
    const envelope = this.context.createGain();
    const velocity = Math.max(
      1,
      Math.min(127, note.velocity * 2 * automationValue(automation?.velocity ?? [], tick, 0.5)),
    );
    const peak = (level * velocity) / 127;
    const sampled = drum && samples.has(note.pitch);
    const attack = Math.min(duration / 4, drum ? 0.001 : presets[preset].attack);
    envelope.gain.setValueAtTime(sampled ? peak : 0, when);
    envelope.gain.linearRampToValueAtTime(peak, when + attack);
    if (sampled || (!drum && preset !== 'pluck' && preset !== 'arp')) {
      envelope.gain.setValueAtTime(peak, when + duration - Math.min(duration / 3, 0.025));
    }
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    if (automation?.cutoff?.length || automation?.resonance?.length) {
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      const last = tick + duration / this.secondsPerTick;
      this.scheduleAutomation(
        filter.frequency,
        automation.cutoff ?? [],
        tick,
        last,
        when,
        1,
        (value) => Math.min(this.context.sampleRate * 0.45, 80 * 250 ** value),
      );
      this.scheduleAutomation(
        filter.Q,
        automation.resonance ?? [],
        tick,
        last,
        when,
        0,
        (value) => value * 18,
      );
      output.connect(filter).connect(envelope);
    } else output.connect(envelope);
    envelope.connect(this.buses[track].level);
    if (drum && isHat(note.pitch)) {
      const previous = this.hat && this.sources.get(this.hat);
      if (previous && previous.end > when) this.hat?.stop(when);
      this.hat = source;
    }
    this.sources.set(source, {
      when,
      end: when + duration,
      hat: drum && isHat(note.pitch),
      track,
      gain: envelope.gain,
    });
    source.onended = () => {
      this.sources.delete(source);
      if (source === this.hat) this.hat = undefined;
    };
    source.start(when);
    source.stop(when + duration);
  }

  private scheduleAutomation(
    param: AudioParam,
    points: readonly AutomationPoint[],
    first: number,
    last: number,
    when: number,
    fallback: number,
    scale: (value: number) => number,
  ) {
    let index = nextAutomationPoint(points, first);
    param.setValueAtTime(scale(automationValue(points, first, fallback)), when);
    const ramp = (tick: number, value: number) =>
      param.linearRampToValueAtTime(scale(value), when + (tick - first) * this.secondsPerTick);
    if (index === 0 && points[0]?.tick <= last) {
      param.setValueAtTime(
        scale(points[0].value),
        when + (points[0].tick - first) * this.secondsPerTick,
      );
      index++;
    }
    while (index < points.length && points[index].tick <= last) {
      const point = points[index++];
      ramp(point.tick, point.value);
    }
    if (index > 0 && index < points.length) ramp(last, automationValue(points, last, fallback));
  }

  position() {
    const elapsed = Math.max(0, this.context.currentTime - this.anchor);
    const offset = elapsed % this.length;
    return this.range.start + Math.floor(offset / this.secondsPerTick);
  }

  // Timers refill a short queue. Every onset and loop is anchored to the audio clock.
  private pump = () => {
    const now = this.context.currentTime;
    if (now >= this.anchor + (this.lastCycle + 1) * this.length) {
      this.stop();
      this.finished();
      return;
    }
    this.progress(this.position());
    if (!this.events.length) return;
    const horizon = now + (typeof document !== 'undefined' && document.hidden ? 1.5 : 0.12);
    if (this.cycle < this.currentCycle()) {
      this.cycle = this.currentCycle();
      this.cursor = 0;
    }
    while (true) {
      if (this.cursor === this.events.length) {
        if (this.cycle >= this.lastCycle) return;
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
      if (when <= this.from || when < now - 0.015) continue;
      if (this.sources.size >= 256) {
        this.stop();
        this.finished('Too many simultaneous notes. Reduce the number of overlapping clips.');
        return;
      }
      this.schedule(event, when);
    }
  };
  start() {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.pump);
    this.timer = window.setInterval(this.pump, 30);
    this.pump();
  }

  stop() {
    window.clearInterval(this.timer);
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.pump);
    this.master.disconnect();
    this.limiter.disconnect();
    for (const source of this.sources.keys()) source.stop();
    this.sources.clear();
  }
}
