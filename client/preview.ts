import { automationValue, laneOfPan } from '../shared/automation.js';
import type { AutomationPoint, ControlParameter } from '../shared/project.js';
import type { Kit } from './drum-kit.js';
import { arpeggiate, monophonic } from '../shared/articulation.js';
import type { PlayedNote } from '../shared/articulation.js';
import { sungLyrics } from '../shared/lyrics.js';
import type { SungLyric } from '../shared/lyrics.js';
import type { CompiledArrangement, ProjectTrack } from '../shared/project.js';
import { drumSound, isHat, shapeSample } from './drum-kit.js';
import type { Samples } from './drum-kit.js';
import { drumVoice, makeNoise, presets, synthVoice } from './instruments.js';
import type { Instrument } from './instruments.js';
import { filterFrequency, MAX_RESONANCE_DB } from './filter-values.js';
import { ChannelAlign } from './channel-align.js';
import { ChannelEffects } from './channel-effects.js';
import { ChannelTone } from './channel-tone.js';
import { setMasterDelay } from './master-delay.js';
import { MasterBus } from './master-bus.js';
import type { MasterReading } from './master-bus.js';
import { stretches, writeLane } from './lane-schedule.js';
import { FADER_SMOOTHING, MixLane, NO_POINTS, panTargets, volumeTarget } from './mix-lane.js';
import { anyOrder, inOrder } from './ordered-sum.js';
import type { SumInput } from './ordered-sum.js';
import { Tb303Voice } from './tb303-node.js';
import type { EngineSample, EngineVoice } from './engines/engine.js';
import { DEFAULT_TB303, TB303_KNOBS } from '../shared/tb303-settings.js';
import { AudioClipPlayer } from './audio-track/clip-player.js';
import type { ClipTiming } from './audio-track/clip-player.js';

/** A TB-303 step is accented or not. The Accent switch of a note compiles to at least 115. */
export const ACCENT_VELOCITY = 110;

export type Channel = Pick<ProjectTrack, 'muted' | 'solo' | 'gain' | 'pan'> &
  Instrument &
  Pick<ProjectTrack, 'filter' | 'automation' | 'tone' | 'effects' | 'drumLevels' | 'drumShapes'> & {
    kit?: Kit;
    /** What the sampler of the track plays */
    sample?: EngineSample;
  };
export type Mix = {
  channels: Channel[];
  master: number;
  kits: ReadonlyMap<Kit, Samples>;
  /** The recordings of the audio clips that are at hand, by their ID */
  audio?: ReadonlyMap<string, AudioBuffer>;
};
export type Range = { start: number; end: number; loop: boolean };

/** Seconds between the making of a transport and its first tick, in which the mixer settles */
export const TRANSPORT_LEAD = 0.05;

/**
 * What an offline render hears: the output behind the master fader and the master bus with its
 * limiter, or one track alone. A track is heard behind its fader and pan, or raw, as its
 * instrument gives it, and before the master bus.
 */
export type Tap = 'master' | { track: number; raw?: boolean };

/** Voices that play or wait at once. The limit guards the audio thread, so a render has none. */
const MAX_VOICES = 256;

/** How the ticks of the played range lie on the audio clock */
export interface Timeline {
  /** The time at which the first tick of the range plays in its first pass */
  readonly anchor: number;
  readonly secondsPerTick: number;
  readonly ppq: number;
  /** The tempo of the project, which the transport plays at unless something steers it */
  readonly bpm: number;
  readonly range: Range;
  /** The tick that playback begins or goes on from, and the time when it sounds */
  readonly entry: { readonly tick: number; readonly time: number };
}

/**
 * What keeps other gear in time with the transport, or the transport in time with other gear. It
 * hears where the song is on the audio clock: when playback starts, when it jumps to another place
 * and when its tempo changes.
 */
export interface TransportSync {
  located(timeline: Timeline, why: 'start' | 'jump' | 'tempo'): void;
  /** Called on every round of the transport, before it queues notes. It may steer the transport. */
  pump?(transport: Transport): void;
  stopped(): void;
}

/** Seconds from a jump to the first sound of the new place */
const JUMP_LEAD = 0.025;
/**
 * Seconds before the place of `align` whose notes are still started, with what is left of them, if
 * they sound for a while yet. A song that joins a running clock would otherwise lose every held
 * note that began just before it joined.
 */
const CHASE_SECONDS = 1;

export function channelLevel(channel: Channel, anySolo: boolean) {
  return silenced(channel, anySolo) ? 0 : channel.gain;
}

/** A muted channel, and one that another solo silences, is silent whatever its lane says. */
const silenced = (channel: Channel, anySolo: boolean) =>
  channel.muted || (anySolo && !channel.solo);

/** The lane that moves the fader of a channel in place of its volume */
export const volumeLane = (channel: Channel, anySolo: boolean) =>
  silenced(channel, anySolo) ? NO_POINTS : (channel.automation?.volume ?? NO_POINTS);

/** Whether a channel is loud at any place of the song */
export function everHeard(channel: Channel, anySolo: boolean) {
  const lane = volumeLane(channel, anySolo);
  const base = channelLevel(channel, anySolo) > 0;
  // The volume of the channel counts only before the first point of its lane.
  return lane.length ? lane.some(({ value }) => value > 0) || (base && lane[0].tick > 0) : base;
}

const panLane = (channel: Channel) => channel.automation?.pan ?? NO_POINTS;

type Event = { track: number; note: PlayedNote; tick: number; lyric?: SungLyric };
/** Controls that the lanes of a track move: a channel filter, or the knobs of a sound */
type Lanes = { params: Partial<Record<ControlParameter, AudioParam>>; nextCycle?: number };
const laneNames = (lanes: Lanes) => Object.keys(lanes.params) as ControlParameter[];
type FilterBus = { node: BiquadFilterNode; wet: GainNode; lanes: Lanes };
type ChannelBus = {
  input: GainNode;
  /** Where the sounds of single notes and clips play in: `input`, or `postFilter` */
  sounds: SumInput;
  filteredSounds: SumInput;
  dry: GainNode;
  postFilter: GainNode;
  /** The low cut and the equalizer, between `postFilter` and `toned` */
  tone: ChannelTone;
  /** What the inserts of the channel and the sidechains of others hear */
  toned: GainNode;
  level: GainNode;
  pan: StereoPannerNode;
  /** The automation of `level` and of `pan` */
  volumeLane: MixLane;
  panLane: MixLane;
  filter?: FilterBus;
  /** Plays every note of a TB-303 track as one voice */
  synth?: { voice: Tb303Voice; lanes: Lanes };
  /** Plays every note of a track whose sound is a synth engine */
  engine?: { id: string; voice: EngineVoice; lanes?: Lanes };
  effects: ChannelEffects;
  /** Waits for the channels whose inserts are late */
  align: ChannelAlign;
  meter?: AnalyserNode;
};

/** Whether the engine of a track plays its chords as an arpeggio */
/** Seconds that a note must still sound to start late, after the page stalled past its start */
const LATE_NOTE_SECONDS = 0.1;

function arpeggiated(channel: Channel | undefined) {
  const { engine, values } = channel?.engine ?? {};
  return !!engine?.arpeggio?.(values!);
}

/** What turns the notes of an engine track into the notes that sound */
function articulation(channel: Channel | undefined) {
  const { engine, values } = channel?.engine ?? {};
  if (!engine) return '';
  return JSON.stringify([engine.arpeggio?.(values!), engine.monophonic?.(values!)]);
}

export function playbackEvents(song: CompiledArrangement, range: Range, channels?: Channel[]) {
  const events: Event[] = [];
  song.tracks.forEach(({ notes, channel }, track) => {
    const sound = channel === 9 ? undefined : channels?.[track];
    const { engine, values } = sound?.engine ?? {};
    const arpeggio = engine?.arpeggio?.(values!);
    const played = arpeggio
      ? arpeggiate(notes, song.ppq, range, arpeggio)
      : (engine ? engine.monophonic?.(values!) : sound?.preset === 'acid')
        ? monophonic(notes, range.end)
        : notes;
    // An engine that speaks gets the words of every onset with the whole word around them.
    const sung = engine?.lyrics && notes.some(({ lyric }) => lyric) ? sungLyrics(notes) : undefined;
    for (const note of played) {
      if (note.tick >= range.end) break;
      if (note.tick < range.start && (channel === 9 || note.tick + note.duration <= range.start))
        continue;
      if (events.length >= 200_000)
        throw new RangeError('Too many notes. Select a shorter playback range.');
      const lyric = sung?.get(note.tick);
      events.push({ track, note, tick: Math.max(range.start, note.tick), ...(lyric && { lyric }) });
    }
  });
  return events.sort((a, b) => a.tick - b.tick);
}

export class Transport {
  private timer?: number;
  private readonly master: GainNode;
  /** What follows the master fader. A render of one track is heard before it and has none. */
  private readonly bus?: MasterBus;
  private masterMeter?: AnalyserNode;
  private readonly meterSamples = new Float32Array(1024);
  private readonly buses: ChannelBus[];
  private readonly sources = new Map<
    AudioScheduledSourceNode,
    { when: number; end: number; hat: boolean; track: number; gain: AudioParam }
  >();
  private lastCycle: number;
  private from = 0;
  private hat?: AudioScheduledSourceNode;
  private readonly noise: AudioBuffer;
  private events: Event[];
  private secondsPerTick: number;
  private length: number;
  private anchor: number;
  private cursor = 0;
  private cycle = 0;
  private ended = false;
  /** The tick that playback begins or goes on from, and the time when it sounds */
  private entry = { tick: 0, time: 0 };
  /** Plays the clips of the audio tracks. It follows the anchor, so `reset` is all a jump needs. */
  private readonly audioClips: AudioClipPlayer;
  private readonly maxVoices: number;
  /** Whether sounds are added in a fixed order, so that a file is the same each time it is saved */
  private readonly ordered: boolean;
  /** Where the channels play into the master */
  private readonly channelSum: SumInput;
  /** Seconds that the inserts of the latest channel need. All channels wait for it. */
  private late = 0;

  constructor(
    private readonly context: BaseAudioContext,
    private song: CompiledArrangement,
    private range: Range,
    private mix: Mix,
    private readonly progress: (tick: number) => void,
    private readonly finished: (error?: string) => void,
    /** The tick of the range that plays first. The range starts over from its start. */
    at = range.start,
    /** Set for an offline render, which calls `queue` in place of `start` */
    tap?: Tap,
    private readonly sync?: TransportSync,
  ) {
    if (song.tracks.length > 128 || (range.loop && range.end - range.start < song.ppq / 4)) {
      throw new Error('Unsupported playback range');
    }
    this.events = playbackEvents(song, range, mix.channels);
    this.lastCycle = range.loop ? Infinity : 0;
    this.secondsPerTick = 60 / song.bpm / song.ppq;
    this.length = (range.end - range.start) * this.secondsPerTick;
    this.noise = makeNoise(context);
    this.ordered = !!tap;
    this.maxVoices = tap ? Infinity : MAX_VOICES;
    this.master = context.createGain();
    this.master.gain.value = mix.master;
    if (!tap || tap === 'master') {
      // Only playback has meters to report to.
      this.bus = new MasterBus(context, !tap);
      this.master.connect(this.bus.input);
      this.bus.output.connect(context.destination);
    }
    this.channelSum = this.sum(this.master);
    this.buses = [];
    this.audioClips = new AudioClipPlayer(context, (track, from, until) =>
      this.buses[track]?.sounds(from, until),
    );
    this.update(mix);
    if (tap && tap !== 'master') {
      const bus = this.buses[tap.track];
      (tap.raw ? bus?.input : bus?.pan)?.connect(context.destination);
    }
    // Shaped drums are rendered before the clock is read, so that the first hit is not late.
    for (const channel of mix.channels)
      for (const pitch of Object.keys(channel.drumShapes ?? {}))
        this.drumSample(channel, Number(pitch));
    const first = Math.max(range.start, Math.min(range.end - 1, at));
    const begin = context.currentTime + TRANSPORT_LEAD;
    this.anchor = begin - (first - range.start) * this.secondsPerTick;
    this.entry = { tick: first, time: begin };
    // Notes before the first tick stay silent.
    if (first > range.start) this.from = begin - this.secondsPerTick / 2;
  }

  private sum(node: AudioNode): SumInput {
    return this.ordered ? inOrder(this.context, node) : anyOrder(node);
  }

  update(mix: Mix, song = this.song) {
    if (song.tracks.length > 128) {
      this.stop();
      this.finished('Playback supports up to 128 tracks.');
      return;
    }
    const previous = this.follow(song);
    const changed =
      song !== this.song ||
      mix.kits !== this.mix.kits ||
      mix.channels.some((ch, index) => {
        const old = previous[index];
        return (
          ch.preset !== old?.preset ||
          ch.engine?.engine !== old.engine?.engine ||
          articulation(ch) !== articulation(old) ||
          ch.kit !== old.kit ||
          ch.automation?.velocity !== old.automation?.velocity ||
          ((!ch.filter || !old.filter) &&
            (Boolean(ch.filter) !== Boolean(old.filter) ||
              ch.automation?.cutoff !== old.automation?.cutoff ||
              ch.automation?.resonance !== old.automation?.resonance))
        );
      });
    this.song = song;
    this.mix = mix;
    const solo = mix.channels.some((channel) => channel.solo);
    const created = this.buses.length;
    // The editor appends tracks and undo can remove them from the end.
    while (this.buses.length < song.tracks.length) {
      const channel = mix.channels[this.buses.length];
      const input = this.context.createGain();
      const dry = this.context.createGain();
      const postFilter = this.context.createGain();
      const level = this.context.createGain();
      const toned = this.context.createGain();
      const pan = this.context.createStereoPanner();
      // A new channel starts at its settings and does not fade to them from unity.
      level.gain.value = channelLevel(channel, solo);
      pan.pan.value = channel.pan;
      input.connect(dry).connect(postFilter);
      level.connect(pan);
      const effects = new ChannelEffects(this.context, toned, level, this.sidechainOf);
      effects.pan(channel.pan);
      const fader = [volumeTarget(level.gain)];
      this.buses.push({
        input,
        sounds: this.sum(input),
        filteredSounds: this.sum(postFilter),
        dry,
        postFilter,
        tone: new ChannelTone(this.context, postFilter, toned),
        toned,
        level,
        pan,
        effects,
        align: new ChannelAlign(this.context, pan, this.channelSum()),
        volumeLane: new MixLane(
          () => fader,
          volumeLane(channel, solo),
          channelLevel(channel, solo),
        ),
        panLane: new MixLane(
          () => panTargets(pan.pan, effects.panTrim),
          panLane(channel),
          laneOfPan(channel.pan),
        ),
      });
    }
    for (const bus of this.buses.splice(song.tracks.length)) {
      bus.synth?.voice.stop();
      bus.engine?.voice.stop();
      bus.tone.dispose();
      bus.effects.dispose();
      bus.align.dispose();
    }
    this.audioClips.update(song, mix.audio);
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(mix.master, now, 0.006);
    // The inserts come first, because the lanes behind them are as late as they are.
    const lateness = this.buses.map(({ effects }) => effects.latency);
    this.buses.forEach((bus, index) => {
      const { effects, tone } = mix.channels[index];
      if (effects !== previous[index]?.effects || effects?.length || tone || previous[index]?.tone)
        bus.effects.update(effects ?? [], undefined, tone, index < created);
    });
    this.alignChannels(created);
    this.buses.forEach((bus, index) => {
      const channel = mix.channels[index];
      const old = previous[index];
      const level = channelLevel(channel, solo);
      const automated = (lane: MixLane, points: readonly AutomationPoint[], base: number) =>
        lane.follow(points, base, this.passes(bus), now, now + this.ahead());
      if (index < created && bus.effects.latency !== lateness[index])
        for (const lane of [bus.volumeLane, bus.panLane])
          lane.rewrite(this.passes(bus), now, now + this.ahead());
      if (!automated(bus.volumeLane, volumeLane(channel, solo), level))
        bus.level.gain.setTargetAtTime(level, now, FADER_SMOOTHING);
      bus.tone.update(channel.tone, channel.automation?.lowCut ?? NO_POINTS, now);
      // A channel that plays already hears the change now, and a new one from its first note on.
      if (index < created) bus.tone.schedule(this.passes(), now, now + this.ahead());
      // The pan also moves what the inserts correct by it.
      if (!automated(bus.panLane, panLane(channel), laneOfPan(channel.pan))) {
        bus.pan.pan.setTargetAtTime(channel.pan, now, FADER_SMOOTHING);
        bus.effects.pan(channel.pan);
      }
      const newFilter = channel.filter && !bus.filter;
      if (channel.filter && !bus.filter) {
        const node = this.context.createBiquadFilter();
        const wet = this.context.createGain();
        wet.gain.value = 0;
        bus.input.connect(node).connect(wet).connect(bus.postFilter);
        bus.filter = {
          node,
          wet,
          lanes: { params: { cutoff: node.frequency, resonance: node.Q } },
        };
        // The filter of a new channel is in place before its first note.
        if (index >= created && channel.filter.enabled) {
          wet.gain.value = 1;
          bus.dry.gain.value = 0;
        }
      }
      if (
        bus.filter &&
        (newFilter ||
          channel.filter !== old?.filter ||
          channel.automation?.cutoff !== old?.automation?.cutoff ||
          channel.automation?.resonance !== old?.automation?.resonance)
      ) {
        if (channel.filter) bus.filter.node.type = channel.filter.mode;
        bus.dry.gain.setTargetAtTime(Number(!channel.filter?.enabled), now, 0.006);
        bus.filter.wet.gain.setTargetAtTime(Number(!!channel.filter?.enabled), now, 0.006);
        this.resetLanes(bus.filter.lanes, now);
      }
      this.updateSynth(bus, index, old, now);
      bus.engine?.voice.level?.(channelLevel(channel, solo));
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

  /**
   * What the sidechain of a compressor hears of a track: its instrument behind the channel filter,
   * the low cut and the equalizer, before its inserts and its fader. So a muted or a turned down kick still ducks, and as no
   * insert is heard here, two channels that listen to each other make no loop.
   */
  private readonly sidechainOf = (trackId: string): AudioNode | undefined =>
    this.buses[this.song.tracks.findIndex(({ id }) => id === trackId)]?.toned;

  /**
   * Tracks that only changed their order keep their buses, so sounding notes, filters and inserts
   * move with the track. Returns the channels from before, in the new order.
   */
  private follow(song: CompiledArrangement) {
    const previous = this.mix.channels;
    const before = this.song.tracks;
    if (song === this.song || song.tracks.length !== before.length) return previous;
    if (song.tracks.every(({ id }, index) => id === before[index].id)) return previous;
    const places = new Map(before.map(({ id }, index) => [id, index]));
    const from = song.tracks.map(({ id }) => places.get(id));
    if (new Set(from).size !== from.length || from.includes(undefined)) return previous;
    const buses = this.buses.slice();
    const to = new Map<number, number>();
    from.forEach((old, index) => {
      if (buses[old!]) this.buses[index] = buses[old!];
      to.set(old!, index);
    });
    for (const voice of this.sources.values()) voice.track = to.get(voice.track) ?? voice.track;
    return from.map((old) => previous[old!]);
  }

  private updateSynth(bus: ChannelBus, index: number, old: Channel | undefined, now: number) {
    const channel = this.mix.channels[index];
    const settings = channel.acid ?? DEFAULT_TB303;
    const drum = this.song.tracks[index].channel === 9;
    // Playback gives a drum track an engine only where the engine plays drums, as MIDI does.
    const sound = channel.engine;
    if (bus.engine && bus.engine.id !== sound?.engine.id) {
      bus.engine.voice.stop();
      bus.engine.voice.node.disconnect();
      bus.engine = undefined;
    }
    if (sound && !bus.engine) {
      const voice = sound.engine.create(this.context, sound.values, this.song.bpm);
      if (voice) {
        voice.node.connect(bus.input);
        const names = sound.engine.lanes;
        bus.engine = {
          id: sound.engine.id,
          voice,
          ...(names && {
            lanes: { params: Object.fromEntries(names.map((name) => [name, voice.lane!(name)])) },
          }),
        };
        voice.sample?.(channel.sample);
      }
    } else if (sound && bus.engine) {
      if (sound.values !== old?.engine?.values) bus.engine.voice.set(sound.values);
      if (channel.sample !== old?.sample) bus.engine.voice.sample?.(channel.sample);
      const { lanes } = bus.engine;
      if (
        lanes &&
        (sound.values !== old?.engine?.values ||
          laneNames(lanes).some((name) => channel.automation?.[name] !== old?.automation?.[name]))
      )
        this.resetLanes(lanes, now);
    }
    if (sound || channel.preset !== 'acid' || drum) {
      bus.synth?.voice.stop();
      bus.synth = undefined;
    } else if (!bus.synth) {
      const voice = Tb303Voice.create(this.context, settings);
      if (!voice) return;
      voice.node.connect(bus.input);
      bus.synth = {
        voice,
        lanes: {
          params: Object.fromEntries(TB303_KNOBS.map((knob) => [knob, voice.param(knob)])),
        },
      };
    } else if (
      channel.acid !== old?.acid ||
      TB303_KNOBS.some((knob) => channel.automation?.[knob] !== old?.automation?.[knob])
    ) {
      bus.synth.voice.set(settings);
      this.resetLanes(bus.synth.lanes, now);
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
    this.jump(position >= start && position < end ? position : start, now);
  }

  /** Play on from another tick of the range. */
  seek(tick: number) {
    const { start, end } = this.range;
    const now = this.context.currentTime;
    const next = Math.max(start, Math.min(end - 1, tick));
    // The passes of the range count from the new place.
    if (this.lastCycle !== Infinity) this.lastCycle = 0;
    // Notes before the tick stay silent, as when playback starts there.
    this.jump(next, now, now + JUMP_LEAD - this.secondsPerTick / 2);
  }

  /**
   * The tempo that the transport plays at from now on. The place that plays now stays where it
   * is, so what follows comes sooner or later. Sounds that were already queued keep their times.
   */
  setTempo(bpm: number) {
    const next = 60 / bpm / this.song.ppq;
    if (!Number.isFinite(next) || next <= 0 || next === this.secondsPerTick) return;
    const now = this.context.currentTime;
    const ratio = next / this.secondsPerTick;
    const moved = (time: number) => now + (time - now) * ratio;
    this.anchor = moved(this.anchor);
    this.from = moved(this.from);
    if (this.entry.time > now) this.entry = { ...this.entry, time: moved(this.entry.time) };
    this.secondsPerTick = next;
    this.length = (this.range.end - this.range.start) * next;
    // The lanes were written on the clock at the tempo before. They are written again from here.
    this.resetFilters(now);
    this.rewriteMix(now);
    this.sync?.located(this.timeline(), 'tempo');
  }

  /** The tempo that plays, which is the tempo of the project unless something steers it */
  get bpm() {
    return 60 / this.secondsPerTick / this.song.ppq;
  }

  /**
   * Ticks that have played since the first pass of the range began, at a time of the audio clock.
   * It is not a whole number, it goes on through the passes of a loop, and a new tempo does not
   * move it.
   */
  elapsed(time: number) {
    return (time - this.anchor) / this.secondsPerTick;
  }

  /**
   * Go on from another place, given as it should have been at a time of the audio clock: so many
   * ticks after the start of the range. The number need not be whole, and a loop wraps it. Notes
   * that began a moment before the new place and still sound are started with what is left of
   * them. A song that should already be over ends.
   */
  align(elapsed: number, at: number) {
    const { start, end, loop } = this.range;
    const span = end - start;
    const now = this.context.currentTime;
    // The jump is heard a moment from now, and the place has moved on by then.
    const place = elapsed + (now + JUMP_LEAD - at) / this.secondsPerTick;
    if (!Number.isFinite(place)) return;
    if (!loop && place >= span) {
      this.stop();
      this.finished();
      return;
    }
    if (this.lastCycle !== Infinity) this.lastCycle = 0;
    const next = start + (loop ? ((place % span) + span) % span : place);
    this.jump(next, now, now - CHASE_SECONDS);
  }

  private timeline(): Timeline {
    return {
      anchor: this.anchor,
      secondsPerTick: this.secondsPerTick,
      ppq: this.song.ppq,
      bpm: this.song.bpm,
      range: this.range,
      entry: this.entry,
    };
  }

  /** Move the playhead and fade what the place before it had scheduled. */
  private jump(next: number, now: number, from = now) {
    this.anchor = now + JUMP_LEAD - (next - this.range.start) * this.secondsPerTick;
    // A place before the range, which `align` can ask for, waits on the first tick.
    this.entry = {
      tick: Math.max(this.range.start, Math.floor(next)),
      time: Math.max(now + JUMP_LEAD, this.anchor),
    };
    this.cursor = 0;
    this.cycle = 0;
    this.from = from;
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
    for (const { synth, engine } of this.buses) {
      synth?.voice.silence();
      engine?.voice.silence();
    }
    this.resetFilters(now);
    this.buses.forEach((bus, index) => {
      const { effects, tone } = this.mix.channels[index];
      bus.effects.reset(effects ?? [], now + JUMP_LEAD, tone);
      const sounds = this.entry.time + bus.effects.latency / this.context.sampleRate;
      bus.volumeLane.jump(now, sounds);
      bus.panLane.jump(now, sounds);
    });
    this.audioClips.reset(now);
    this.sync?.located(this.timeline(), 'jump');
    this.pump();
  }

  setLoop(enabled: boolean) {
    this.lastCycle = enabled ? Infinity : this.currentCycle();
    this.resetFilters(this.context.currentTime);
    this.rewriteMix(this.context.currentTime);
    this.refill();
  }

  private resetLanes(lanes: Lanes, now: number) {
    for (const param of Object.values(lanes.params)) param.cancelScheduledValues(now);
    lanes.nextCycle = undefined;
  }

  /**
   * Let every channel wait for the one whose inserts are the latest, and tell what counts with the
   * delay of the master bus that the whole song is late by that.
   */
  private alignChannels(created: number) {
    const { sampleRate } = this.context;
    const latest = Math.max(0, ...this.buses.map(({ effects }) => effects.latency));
    this.late = latest / sampleRate;
    this.buses.forEach(({ align, effects }, index) =>
      align.set((latest - effects.latency) / sampleRate, index < created),
    );
    if (this.bus) setMasterDelay(this.context, this.bus.delay + this.late);
  }

  /**
   * The passes of the range on the audio clock, for what is written ahead of it. Behind the
   * inserts of a channel they are as late as the inserts are.
   */
  private passes(behind?: ChannelBus): ClipTiming {
    return {
      anchor: this.anchor + (behind ? behind.effects.latency / this.context.sampleRate : 0),
      length: this.length,
      range: this.range,
      secondsPerTick: this.secondsPerTick,
      lastCycle: this.lastCycle,
    };
  }

  private rewriteMix(now: number) {
    for (const bus of this.buses) {
      for (const lane of [bus.volumeLane, bus.panLane])
        lane.rewrite(this.passes(bus), now, now + this.ahead());
    }
  }

  /** The lanes of the filters and of the sounds are written again from here. */
  private resetFilters(now: number) {
    for (const { filter, tone, synth, engine } of this.buses) {
      tone.reset(now);
      if (filter) this.resetLanes(filter.lanes, now);
      if (synth) this.resetLanes(synth.lanes, now);
      if (engine?.lanes) this.resetLanes(engine.lanes, now);
    }
  }

  private currentCycle() {
    return Math.max(0, Math.floor((this.context.currentTime - this.anchor) / this.length));
  }

  // Keep the audio clock and sounding notes. Replace only the unplayed queue.
  private refill(previous = this.mix.channels) {
    const switched = this.mix.channels.map(
      (channel, index) =>
        previous[index] &&
        (previous[index].preset !== channel.preset ||
          previous[index].engine?.engine !== channel.engine?.engine) &&
        this.song.tracks[index].channel !== 9,
    );
    // A track that stops arpeggiating has no note of its held chord sounding.
    const unfolded = this.mix.channels.map(
      (channel, index) => !switched[index] && arpeggiated(previous[index]) && !arpeggiated(channel),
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
    for (const { synth, engine } of this.buses) {
      synth?.voice.clear();
      engine?.voice.clear();
    }
    // A cancelled future hat may have scheduled an early stop on the current one.
    if (this.hat) {
      const current = this.sources.get(this.hat);
      if (current) this.hat.stop(current.end);
    }
    this.cursor = 0;
    this.cycle = this.currentCycle();
    // Audition a new sound immediately on held notes, keeping arps on the grid.
    if (this.from >= this.anchor && (switched.some(Boolean) || unfolded.some(Boolean))) {
      const tick = this.position();
      for (const event of this.events) {
        if (event.tick > tick) break;
        if (
          (switched[event.track] || unfolded[event.track]) &&
          !arpeggiated(this.mix.channels[event.track]) &&
          event.note.tick + event.note.duration > tick &&
          this.sources.size < 256
        ) {
          this.schedule({ ...event, tick }, this.from);
        }
      }
    }
    this.pump();
  }

  /** The sound of a drum as the kit of the channel has it, with the shape of the channel */
  private drumSample({ kit, drumShapes }: Channel, pitch: number) {
    const sample = kit && this.mix.kits.get(kit)?.get(pitch);
    return sample && shapeSample(this.context, kit, pitch, sample, drumShapes?.[drumSound(pitch)]);
  }

  private schedule({ track, tick, note, lyric }: Event, when: number) {
    const drum = this.song.tracks[track].channel === 9;
    const channel = this.mix.channels[track];
    const { preset, automation } = channel;
    const remaining = (this.range.end - tick) * this.secondsPerTick;
    const { synth, engine } = this.buses[track];
    if (engine) {
      engine.voice.add({
        start: when,
        end: when + Math.min(remaining, (note.tick + note.duration - tick) * this.secondsPerTick),
        pitch: note.pitch,
        velocity:
          Math.max(
            1,
            Math.min(
              127,
              note.velocity * 2 * automationValue(automation?.velocity ?? [], tick, 0.5),
            ),
          ) / 127,
        ...(tick === note.tick && note.slideFrom !== undefined && { slideFrom: note.slideFrom }),
        ...(lyric && { lyric }),
      });
      return;
    }
    if (synth) {
      // The TB-303 has no velocity, only accents. A recorded velocity lane still scales the level.
      synth.voice.add({
        start: when,
        end: when + Math.min(remaining, (note.tick + note.duration - tick) * this.secondsPerTick),
        pitch: note.pitch,
        accent: note.velocity >= ACCENT_VELOCITY,
        slide: tick === note.tick && note.slideFrom !== undefined,
        level: 2 * automationValue(automation?.velocity ?? [], tick, 0.5),
      });
      return;
    }
    const sample = drum ? this.drumSample(channel, note.pitch) : undefined;
    const voice = drum
      ? drumVoice(this.context, sample, this.noise, note.pitch, when)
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
    const volume = drum ? (channel.drumLevels?.[drumSound(note.pitch)] ?? 1) : 1;
    const peak = (level * volume * velocity) / 127;
    const sampled = !!sample;
    const attack = Math.min(duration / 4, drum ? 0.001 : presets[preset].attack);
    envelope.gain.setValueAtTime(sampled ? peak : 0, when);
    envelope.gain.linearRampToValueAtTime(peak, when + attack);
    if (sampled || (!drum && preset !== 'pluck')) {
      envelope.gain.setValueAtTime(peak, when + duration - Math.min(duration / 3, 0.025));
    }
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    const bus = this.buses[track];
    if (!channel.filter && (automation?.cutoff?.length || automation?.resonance?.length)) {
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      const last = tick + duration / this.secondsPerTick;
      const stretch = { when, first: tick, last };
      writeLane(
        filter.frequency,
        automation.cutoff ?? [],
        stretch,
        this.secondsPerTick,
        1,
        this.cutoffFrequency,
      );
      writeLane(
        filter.Q,
        automation.resonance ?? [],
        stretch,
        this.secondsPerTick,
        0,
        (value) => value * MAX_RESONANCE_DB,
      );
      output.connect(filter).connect(envelope);
      // These voices already have a legacy filter. Keep their tails out of the channel filter.
      envelope.connect(bus.filteredSounds(when, when + duration));
    } else {
      output.connect(envelope).connect(bus.sounds(when, when + duration));
    }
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

  private cutoffFrequency = (value: number) =>
    Math.min(this.context.sampleRate * 0.45, 80 * 250 ** value);

  private scheduleFilters(now: number, horizon: number) {
    this.buses.forEach(({ filter, tone, synth, engine }, index) => {
      tone.schedule(this.passes(), now, horizon);
      const channel = this.mix.channels[index];
      const { filter: setting, automation, acid = DEFAULT_TB303 } = channel;
      // The lanes of a TB-303, and of an engine that lists them, turn the knobs of the sound and
      // leave the channel filter alone.
      const own = synth?.lanes ?? engine?.lanes;
      const knobs = synth ? acid : channel.engine?.values;
      if (own) this.scheduleLanes(own, automation, knobs ?? {}, now, horizon);
      if (filter && setting?.enabled) {
        const lanes = own ? undefined : automation;
        this.scheduleLanes(filter.lanes, lanes, setting, now, horizon, {
          cutoff: (value) => filterFrequency(value, this.context.sampleRate * 0.45),
          resonance: (value) => value * MAX_RESONANCE_DB,
        });
      }
    });
  }

  private scheduleLanes(
    lanes: Lanes,
    automation: Channel['automation'],
    base: Partial<Record<ControlParameter, number>>,
    now: number,
    horizon: number,
    scale?: { cutoff: (value: number) => number; resonance: (value: number) => number },
  ) {
    const names = laneNames(lanes);
    // Without points the knobs keep the value that the first cycle gave them.
    if (lanes.nextCycle !== undefined && !names.some((name) => automation?.[name]?.length)) return;
    const same = (value: number) => value;
    for (const stretch of stretches(this.passes(), lanes.nextCycle, now, horizon)) {
      for (const name of names) {
        const scaled = name === 'cutoff' || name === 'resonance' ? scale?.[name] : undefined;
        writeLane(
          lanes.params[name]!,
          automation?.[name] ?? [],
          stretch,
          this.secondsPerTick,
          base[name] ?? 0,
          scaled ?? same,
          // A channel filter sweeps its frequency in octaves.
          !!scale && name === 'cutoff',
        );
      }
      lanes.nextCycle = stretch.cycle + 1;
    }
  }

  /** Current peak of a channel after its fader and pan, or of the output after the limiter */
  peak(track: number | 'master') {
    if (track === 'master')
      return this.bus ? this.readPeak((this.masterMeter ??= this.tap(this.bus.output))) : 0;
    const bus = this.buses[track];
    return bus ? this.readPeak((bus.meter ??= this.tap(bus.pan))) : 0;
  }

  /** The loudness of the output and the work of its limiter, once the limiter has reported */
  loudness(): MasterReading | undefined {
    return this.bus?.reading();
  }

  private tap(source: AudioNode) {
    const meter = this.context.createAnalyser();
    meter.fftSize = this.meterSamples.length;
    source.connect(meter);
    return meter;
  }

  private readPeak(meter: AnalyserNode) {
    meter.getFloatTimeDomainData(this.meterSamples);
    let peak = 0;
    for (const sample of this.meterSamples) peak = Math.max(peak, Math.abs(sample));
    return peak;
  }

  position() {
    // Late inserts are heard for a moment after the last tick, where the playhead stays.
    if (this.currentCycle() > this.lastCycle) return this.range.end - 1;
    return this.tickAt(this.context.currentTime);
  }

  /** The tick that plays at a time of the audio clock, for placing what was recorded then */
  tickAt(time: number) {
    // The playhead waits on its tick for the short lead before the first sound.
    if (time < this.entry.time) return this.entry.tick;
    const elapsed = Math.max(0, time - this.anchor);
    const offset = elapsed % this.length;
    return this.range.start + Math.floor(offset / this.secondsPerTick);
  }

  /** Loop pass and tick of the playhead. The end of the song counts as its last tick. */
  place() {
    const cycle = this.currentCycle();
    return cycle > this.lastCycle
      ? { cycle: this.lastCycle, tick: this.range.end - 1 }
      : { cycle, tick: this.position() };
  }

  // Timers refill a short queue. Every onset and loop is anchored to the audio clock.
  private pump = () => {
    const now = this.context.currentTime;
    // The end is heard when the latest channel has played it.
    if (now >= this.anchor + (this.lastCycle + 1) * this.length + this.late) {
      this.stop();
      this.finished();
      return;
    }
    this.sync?.pump?.(this);
    // What steers the transport may have found that the song is over.
    if (this.ended) return;
    this.progress(this.position());
    this.queue(now + this.ahead());
  };

  /** Seconds that are queued ahead. The timer of a hidden page comes less often. */
  private ahead() {
    return typeof document !== 'undefined' && document.hidden ? 1.5 : 0.18;
  }

  /**
   * Schedule what starts before a time of the audio clock. An offline render calls it between
   * the parts that it renders, with no timer.
   */
  queue(horizon: number) {
    const now = this.context.currentTime;
    this.scheduleFilters(now, horizon);
    for (const bus of this.buses) {
      bus.volumeLane.schedule(this.passes(bus), now, horizon);
      bus.panLane.schedule(this.passes(bus), now, horizon);
    }
    this.audioClips.pump(this.passes(), now, horizon);
    // A render goes on behind the last pass for the tails, and nothing starts there.
    if (!this.events.length || this.currentCycle() > this.lastCycle) return;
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
      if (when <= this.from) continue;
      if (when < now - 0.015) {
        this.catchUp(event, when, now);
        continue;
      }
      if (this.sources.size >= this.maxVoices) {
        this.stop();
        this.finished('Too many simultaneous notes. Reduce the number of overlapping clips.');
        return;
      }
      this.schedule(event, when);
    }
  }

  /**
   * Resolves when the audio thread has taken every note that was queued. An offline render waits
   * for it before it goes on.
   */
  async synced() {
    await Promise.all(
      this.buses.flatMap(({ synth, engine }) => [synth?.voice.synced(), engine?.voice.synced()]),
    );
  }

  /**
   * The page stalled past the start of a note. A hit that was missed stays out, and so does a
   * short note, but a note that would still sound for a while starts now with what is left of it.
   */
  private catchUp(event: Event, when: number, now: number) {
    if (this.song.tracks[event.track].channel === 9) return;
    const { note } = event;
    const end = when + (note.tick + note.duration - event.tick) * this.secondsPerTick;
    if (end - now < LATE_NOTE_SECONDS || this.sources.size >= 256) return;
    const tick = Math.round(event.tick + (now - when) / this.secondsPerTick);
    this.schedule({ ...event, tick }, now);
  }

  start() {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.pump);
    this.timer = window.setInterval(this.pump, 30);
    this.sync?.located(this.timeline(), 'start');
    this.pump();
  }

  stop() {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.pump);
    if (!this.ended) this.sync?.stopped();
    this.ended = true;
    this.master.disconnect();
    this.bus?.dispose();
    this.audioClips.stop();
    for (const bus of this.buses) {
      bus.synth?.voice.stop();
      bus.engine?.voice.stop();
      bus.tone.dispose();
      bus.effects.dispose();
    }
    for (const source of this.sources.keys()) source.stop();
    this.sources.clear();
  }
}
