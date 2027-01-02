import { automationValue } from '../shared/automation.js';
import { CHANNEL_FILTER_LANES } from '../shared/project.js';
import type { ControlParameter } from '../shared/project.js';
import type { Kit } from './drum-kit.js';
import { arpeggiate, monophonic } from '../shared/articulation.js';
import type { PlayedNote } from '../shared/articulation.js';
import { sungLyrics } from '../shared/lyrics.js';
import type { SungLyric } from '../shared/lyrics.js';
import type { CompiledArrangement, ProjectGroup, ProjectTrack } from '../shared/project.js';
import { silences } from '../shared/track-groups.js';
import { UNCHANGED } from '../shared/pattern-play.js';
import type { PatternPlay, Slot } from '../shared/pattern-play.js';
import { drumSound, isHat, shapeSample } from './drum-kit.js';
import type { Samples } from './drum-kit.js';
import { drumVoice, makeNoise, presets, synthVoice } from './instruments.js';
import type { Instrument } from './instruments.js';
import { MAX_RESONANCE_DB } from './filter-values.js';
import { ChannelStrip } from './channel-strip.js';
import type { LaneWindow } from './channel-strip.js';
import { setMasterDelay } from './master-delay.js';
import { MasterBus } from './master-bus.js';
import type { MasterReading } from './master-bus.js';
import { ControlLanes } from './control-lanes.js';
import { stretches, writeLane } from './lane-schedule.js';
import { anyOrder, inOrder } from './ordered-sum.js';
import type { SumInput } from './ordered-sum.js';
import { HiisiVoice } from './hiisi-node.js';
import type { EngineLoops, EngineVoice } from './engines/engine.js';
import { DEFAULT_TB303, TB303_KNOBS } from '../shared/tb303-settings.js';
import { AudioClipPlayer } from './audio-track/clip-player.js';
import type { ClipTiming } from './audio-track/clip-player.js';

/** A step of Hiisi is accented or not. The Accent switch of a note compiles to at least 115. */
export const ACCENT_VELOCITY = 110;

export type Channel = Pick<ProjectTrack, 'muted' | 'solo' | 'gain' | 'trimDb' | 'pan' | 'groupId'> &
  Instrument &
  Pick<ProjectTrack, 'filter' | 'automation' | 'tone' | 'effects' | 'drumLevels' | 'drumShapes'> & {
    kit?: Kit;
    /** The loops that the sampler of the track plays */
    loops?: EngineLoops;
  };
export type Mix = {
  channels: Channel[];
  /** The groups that channels play through, each as `groupChannel` gives it */
  groups?: readonly ProjectGroup[];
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
 * limiter, or one track or group alone. A track is heard behind its fader and pan and before its
 * group, or raw, as its instrument gives it. A group is heard behind its fader and pan. Neither
 * goes through the master bus.
 */
export type Tap = 'master' | { track: number; raw?: boolean } | { group: string };

/** Whose level a meter shows: a track by its place, a group by its ID, or the output */
export type Metered = number | { group: string } | 'master';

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
  /** Seconds that the first sound waits for, so that gear that plays earlier gets it in time */
  lead?(): number;
  /** Finish captures before an external clock relocates the transport. */
  beforeAlign?(): void;
}

/** Patterns that are launched while the transport runs, in place of the notes of a song */
export interface LivePatterns {
  readonly play: PatternPlay;
  /** One pattern from tick 0 as its track plays it, or undefined where it is gone */
  readonly pattern: (trackId: string, patternId: string) => CompiledArrangement | undefined;
  /**
   * A pattern for the cycle that starts at a tick, where it is known to change by then. The
   * start of a cycle is queued before the pass in front of it ends and is written.
   */
  readonly upcoming?: (
    trackId: string,
    patternId: string,
    tick: number,
  ) => CompiledArrangement | undefined;
  /** Whether a click sounds on the beat at a tick of the transport */
  readonly click?: (tick: number) => boolean;
}

/** A range without an end, for patterns that are launched live. It lasts for years. */
export const LIVE_RANGE: Range = { start: 0, end: 2 ** 40, loop: false };

/** Seconds before its time up to which a launch can still change what plays */
const LAUNCH_LEAD = 0.02;

/** Seconds from a jump to the first sound of the new place */
const JUMP_LEAD = 0.025;
/**
 * Seconds before the place of `align` whose notes are still started, with what is left of them, if
 * they sound for a while yet. A song that joins a running clock would otherwise lose every held
 * note that began just before it joined.
 */
const CHASE_SECONDS = 1;

/** Whether the fader of a channel, or the lane that moves it, is open at any place of the song */
export function everOpen({ gain, automation }: Pick<Channel, 'gain' | 'automation'>) {
  const lane = automation?.volume;
  // The volume of the channel counts only before the first point of its lane.
  return lane?.length
    ? lane.some(({ value }) => value > 0) || (gain > 0 && lane[0].tick > 0)
    : gain > 0;
}

type Event = { track: number; note: PlayedNote; tick: number; lyric?: SungLyric };
/** Controls that the lanes of a track move: the knobs of its sound */
type Lanes = { params: Partial<Record<ControlParameter, AudioParam>>; nextCycle?: number };
const laneNames = (lanes: Lanes) => Object.keys(lanes.params) as ControlParameter[];
type ChannelBus = {
  /** From the filter to the pan. What plays into it is below. */
  strip: ChannelStrip;
  /** Plays every note of a Hiisi track as one voice */
  synth?: { voice: HiisiVoice; lanes: Lanes };
  /** Plays every note of a track whose sound is a synth engine */
  engine?: { id: string; voice: EngineVoice; lanes?: Lanes; controls: ControlLanes };
  /** The last hi-hat of a drum track, which the next one of the track cuts */
  hat?: AudioScheduledSourceNode;
  meter?: AnalyserNode;
};
/** The channel of a group, which the strips of its tracks play into */
type GroupBus = {
  readonly strip: ChannelStrip;
  readonly input: SumInput;
  /** Seconds that its latest track is late by, and with it all that reaches the group */
  late: number;
  /** What its compressors listen to, waiting until the tracks of the group are there */
  readonly heard: Map<string, { source: AudioNode; seconds: number; wait: DelayNode }>;
  meter?: AnalyserNode;
};
/** Seconds after which no track plays into a group any more that is gone, and in which it fades */
const GROUP_LEAVES = 0.04;
const GROUP_FADES = 0.1;

/** Seconds that a note must still sound to start late, after the page stalled past its start */
const LATE_NOTE_SECONDS = 0.1;

/** Whether the engine of a track plays its chords as an arpeggio */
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
  private readonly groups = new Map<string, GroupBus>();
  /** Groups that were taken away and still fade out */
  private readonly leaving = new Set<GroupBus>();
  /** Which channels mute and solo silence */
  private silent = silences([]);
  private readonly sources = new Map<
    AudioScheduledSourceNode,
    { when: number; end: number; hat: boolean; track: number; gain: AudioParam }
  >();
  private lastCycle: number;
  private from = 0;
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
  /** The notes of the live patterns by track and pattern, with ticks of the pattern */
  private readonly liveEvents = new Map<string, Event[]>();
  /** The tick up to which the live patterns of a track are queued, where it is not `liveFrom` */
  private readonly liveQueued = new Map<string, number>();
  private liveFrom = 0;
  /** The tick up to which the clicks are queued, and those that have not ended, by their start */
  private clicked = 0;
  private readonly clicks = new Map<OscillatorNode, number>();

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
    /** Plays launched patterns in place of the notes of the song. The range is LIVE_RANGE. */
    private readonly live?: LivePatterns,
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
      this.buses[track]?.strip.sounds(from, until),
    );
    this.update(mix);
    if (tap && tap !== 'master') {
      const strip =
        'group' in tap ? this.groups.get(tap.group)?.strip : this.buses[tap.track]?.strip;
      ('track' in tap && tap.raw ? strip?.input : strip?.output)?.connect(context.destination);
    }
    // Shaped drums are rendered before the clock is read, so that the first hit is not late.
    for (const channel of mix.channels)
      for (const pitch of Object.keys(channel.drumShapes ?? {}))
        this.drumSample(channel, Number(pitch));
    const first = Math.max(range.start, Math.min(range.end - 1, at));
    const begin = context.currentTime + TRANSPORT_LEAD + (sync?.lead?.() ?? 0);
    this.anchor = begin - (first - range.start) * this.secondsPerTick;
    this.entry = { tick: first, time: begin };
    // Notes before the first tick stay silent.
    if (first > range.start) this.from = begin - this.secondsPerTick / 2;
  }

  /** Seconds from a jump to the first sound of the new place, with what early gear needs */
  private get jumpLead() {
    return JUMP_LEAD + (this.sync?.lead?.() ?? 0);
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
    const groups = mix.groups ?? [];
    this.silent = silences(mix.channels, groups);
    const made = this.makeGroups(groups);
    this.dropGroups(groups);
    // The editor appends tracks and undo can remove them from the end.
    while (this.buses.length < song.tracks.length) {
      const channel = mix.channels[this.buses.length];
      const strip = new ChannelStrip(
        this.context,
        channel,
        { silent: this.silent.tracks[this.buses.length] },
        this.destinationOf(channel),
        (node) => this.sum(node),
        this.sidechainOf,
      );
      this.buses.push({ strip });
    }
    for (const bus of this.buses.splice(song.tracks.length)) {
      bus.synth?.voice.stop();
      bus.engine?.voice.stop();
      bus.strip.dispose();
    }
    this.audioClips.update(song, mix.audio);
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(mix.master, now, 0.006);
    this.buses.forEach((bus, index) => {
      const channel = mix.channels[index];
      const old = previous[index];
      bus.strip.update(channel, { silent: this.silent.tracks[index] }, this.window(now));
      this.updateSynth(bus, index, old, now);
      bus.engine?.voice.level?.(this.silent.unheard[index] ? 0 : channel.gain);
    });
    this.updateGroups(groups, now);
    this.alignChannels();
    // Tracks that play already are heard through a new group at once.
    if (this.entry.time) for (const bus of made) bus.strip.schedule(this.groupWindow(bus, now));
    if (changed) {
      try {
        this.events = playbackEvents(song, this.range, mix.channels);
      } catch {
        this.stop();
        this.finished('Too many notes. Select a shorter playback range.');
        return;
      }
      this.liveEvents.clear();
      this.live?.play.refresh(new Set(song.tracks.map(({ id }) => id)), this.changeable());
      this.refill(previous);
    }
  }

  /**
   * What the sidechain of a compressor hears of a track or a group: what plays into its channel,
   * behind the filter, the low cut, the equalizer and the trim, before its inserts and its fader.
   * So a muted or a turned down kick still ducks, and as no insert is heard here, two tracks that
   * listen to each other make no loop. A project has no loop through its groups.
   */
  private readonly sidechainOf = (id: string): AudioNode | undefined =>
    (this.groups.get(id) ?? this.buses[this.song.tracks.findIndex((track) => track.id === id)])
      ?.strip.toned;

  /** Where a channel plays into: its group, or the master */
  private destinationOf({ groupId }: Pick<Channel, 'groupId'>): SumInput {
    return (groupId !== undefined && this.groups.get(groupId)?.input) || this.channelSum;
  }

  /** Make the channels of new groups, before the tracks that play into them. */
  private makeGroups(groups: readonly ProjectGroup[]) {
    return groups.flatMap((group) => {
      if (this.groups.has(group.id)) return [];
      const heard: GroupBus['heard'] = new Map();
      const strip = new ChannelStrip(
        this.context,
        group,
        { silent: this.silent.groups.get(group.id)! },
        this.channelSum,
        (node) => this.sum(node),
        (id) => this.heardByGroup(group.id, heard, id),
      );
      const bus: GroupBus = { strip, input: this.sum(strip.input), late: 0, heard };
      this.groups.set(group.id, bus);
      return [bus];
    });
  }

  /**
   * What the sidechain of a group hears. The tracks of the group can be late, and then the kick
   * that ducks them has to wait as long.
   */
  private heardByGroup(group: string, heard: GroupBus['heard'], id: string) {
    const source = this.sidechainOf(id);
    const seconds = (this.groups.get(group)?.late ?? 0) - (this.groups.get(id)?.late ?? 0);
    const known = heard.get(id);
    if (known && known.source === source && known.seconds === seconds) return known.wait;
    if (known) {
      heard.delete(id);
      known.source.disconnect(known.wait);
    }
    if (!source || seconds <= 0) return source;
    const wait = this.context.createDelay(1);
    wait.delayTime.value = seconds;
    source.connect(wait);
    heard.set(id, { source, seconds, wait });
    return wait;
  }

  /** The tracks have their inserts, so it is known how late each group hears them. */
  private updateGroups(groups: readonly ProjectGroup[], now: number) {
    const moved = groups.filter(({ id }) => {
      const bus = this.groups.get(id)!;
      const before = bus.late;
      bus.late = this.latestInto(bus.input);
      return bus.late !== before;
    });
    for (const group of groups) {
      const bus = this.groups.get(group.id)!;
      const window = this.groupWindow(bus, now);
      bus.strip.update(group, { silent: this.silent.groups.get(group.id)! }, window);
      if (!this.entry.time || !moved.includes(group)) continue;
      // All that the group hears comes at another time now, so its lanes do too.
      bus.strip.resetSound(now);
      bus.strip.rewriteMix(window);
      bus.strip.schedule(window);
    }
  }

  /** Seconds that the latest of the tracks that play into a place is late by */
  private latestInto(input: SumInput) {
    const { channels } = this.mix;
    return Math.max(
      0,
      ...this.buses.flatMap(({ strip }, index) =>
        this.destinationOf(channels[index]) === input ? strip.late : [],
      ),
    );
  }

  /** Let groups that are gone fade out once their tracks have faded to another place. */
  private dropGroups(groups: readonly ProjectGroup[]) {
    const kept = new Set(groups.map(({ id }) => id));
    for (const [id, bus] of this.groups) {
      if (kept.has(id)) continue;
      this.groups.delete(id);
      this.leaving.add(bus);
      setTimeout(() => {
        if (!this.leaving.has(bus)) return;
        bus.strip.close(this.window(this.context.currentTime));
        setTimeout(() => {
          if (!this.leaving.delete(bus)) return;
          bus.strip.dispose();
          for (const { source, wait } of bus.heard.values()) source.disconnect(wait);
        }, GROUP_FADES * 1000);
      }, GROUP_LEAVES * 1000);
    }
  }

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
        voice.node.connect(bus.strip.input);
        const names = sound.engine.lanes;
        bus.engine = {
          id: sound.engine.id,
          voice,
          controls: new ControlLanes(sound.engine, voice, this.context.sampleRate),
          ...(names && {
            lanes: { params: Object.fromEntries(names.map((name) => [name, voice.lane!(name)])) },
          }),
        };
        voice.sample?.(channel.loops);
      }
    } else if (sound && bus.engine) {
      if (sound.values !== old?.engine?.values) bus.engine.voice.set(sound.values);
      if (channel.loops !== old?.loops) bus.engine.voice.sample?.(channel.loops);
      const { lanes } = bus.engine;
      if (
        lanes &&
        (sound.values !== old?.engine?.values ||
          laneNames(lanes).some((name) => channel.automation?.[name] !== old?.automation?.[name]))
      )
        this.resetLanes(lanes, now);
      const { controls } = bus.engine;
      if (
        sound.values !== old?.engine?.values ||
        controls.differ(channel.automation, old?.automation)
      ) {
        controls.reset(channel.automation, now);
        this.scheduleControls(bus, channel, now, now + this.ahead());
      }
    }
    if (sound || channel.preset !== 'acid' || drum) {
      bus.synth?.voice.stop();
      bus.synth = undefined;
    } else if (!bus.synth) {
      const voice = HiisiVoice.create(this.context, settings);
      if (!voice) return;
      voice.node.connect(bus.strip.input);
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
    this.jump(next, now, now + this.jumpLead - this.secondsPerTick / 2);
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
    const place = elapsed + (now + this.jumpLead - at) / this.secondsPerTick;
    if (!Number.isFinite(place)) return;
    this.sync?.beforeAlign?.();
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
    this.anchor = now + this.jumpLead - (next - this.range.start) * this.secondsPerTick;
    // A place before the range, which `align` can ask for, waits on the first tick.
    this.entry = {
      tick: Math.max(this.range.start, Math.floor(next)),
      time: Math.max(now + this.jumpLead, this.anchor),
    };
    this.cursor = 0;
    this.cycle = 0;
    this.from = from;
    this.restartLive(Math.ceil(next));
    this.buses.forEach((_, track) => this.cut(track, now));
    this.resetFilters(now);
    for (const { strip } of this.buses) strip.jump(now, now + this.jumpLead, this.entry.time);
    for (const { strip, late } of this.groups.values())
      strip.jump(now, now + this.jumpLead + late, this.entry.time + late);
    this.audioClips.reset(now);
    this.sync?.located(this.timeline(), 'jump');
    this.pump();
  }

  /** Fade what a track sounds and drop what it has queued. */
  private cut(track: number, now: number) {
    const bus = this.buses[track];
    bus.hat = undefined;
    for (const [source, voice] of this.sources) {
      if (voice.track !== track) continue;
      if (voice.when > now || voice.end <= now) source.stop();
      else {
        voice.gain.cancelScheduledValues(now);
        voice.gain.setTargetAtTime(0, now, 0.002);
        source.stop(Math.min(voice.end, now + 0.012));
      }
      this.sources.delete(source);
    }
    bus.synth?.voice.silence();
    bus.engine?.voice.silence();
  }

  /** Choose what a track of the live patterns plays when its cycle ends, or on the next bar. */
  launch(trackId: string, slot: Slot) {
    this.relaunch(trackId, (play, from) => play.launch(trackId, slot, from));
  }

  /** Take back the live pattern that waits on a track. */
  cancelLaunch(trackId: string) {
    this.relaunch(trackId, (play, from) => play.cancel(trackId, from));
  }

  /** End the live pattern of a track now, and what waits on it. The transport goes on. */
  stopTrack(trackId: string) {
    const track = this.song.tracks.findIndex(({ id }) => id === trackId);
    if (!this.live || this.ended || track < 0) return;
    this.live.play.stop(trackId);
    this.cut(track, this.context.currentTime);
  }

  private relaunch(trackId: string, choose: (play: PatternPlay, from: number) => number) {
    const track = this.song.tracks.findIndex(({ id }) => id === trackId);
    if (!this.live || this.ended || track < 0) return;
    const changed = choose(this.live.play, this.changeable(track));
    if (changed === UNCHANGED) return;
    const now = this.context.currentTime;
    // The queue has the start of a cycle that no longer plays, so the track is queued again.
    if (changed < (this.liveQueued.get(trackId) ?? this.liveFrom)) {
      this.withdraw(track, now);
      this.liveQueued.set(trackId, this.tickAfter(now));
    }
    this.queue(now + this.ahead());
  }

  /** The first tick that a launch can still change, on a track or on every one */
  private changeable(track?: number) {
    const buses = track === undefined ? this.buses : [this.buses[track]];
    const lead = Math.max(LAUNCH_LEAD, ...buses.map(({ engine }) => engine?.voice.committed ?? 0));
    return Math.max(0, Math.ceil(this.elapsed(this.context.currentTime + lead)));
  }

  /** The first tick after a time. A tick at the time itself has started. */
  private tickAfter(time: number) {
    return Math.max(0, Math.floor(this.elapsed(time) + 1e-6) + 1);
  }

  /** Queue the live patterns anew from a tick. */
  private restartLive(tick: number) {
    this.liveFrom = Math.max(0, tick);
    this.liveQueued.clear();
    this.clicked = this.liveFrom;
    for (const [source, when] of this.clicks) {
      if (when <= this.context.currentTime) continue;
      source.stop();
      this.clicks.delete(source);
    }
  }

  /** Drop the notes of a track that have not started. What sounds runs to its end. */
  private withdraw(track: number, now: number) {
    const bus = this.buses[track];
    bus.hat = undefined;
    for (const [source, voice] of this.sources) {
      if (voice.track !== track) continue;
      if (voice.when > now) {
        source.stop();
        this.sources.delete(source);
      } else if (voice.hat && voice.end > now) bus.hat = source;
    }
    bus.synth?.voice.clear();
    bus.engine?.voice.clear();
    // A cancelled future hat may have scheduled an early stop on the one that sounds.
    const current = bus.hat && this.sources.get(bus.hat);
    if (current) bus.hat?.stop(current.end);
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
   * delay of the master bus that the whole song is late by that. The tracks of a group wait for
   * each other in front of it, and the group waits with the tracks that have none.
   */
  private alignChannels() {
    const groups = [...this.groups.values()];
    this.late = Math.max(
      this.latestInto(this.channelSum),
      ...groups.map(({ strip, late }) => late + strip.late),
    );
    for (const { strip, late } of groups) strip.playInto(this.channelSum, this.late - late);
    this.buses.forEach(({ strip }, index) => {
      const place = this.destinationOf(this.mix.channels[index]);
      const group = groups.find(({ input }) => input === place);
      strip.playInto(place, group ? group.late : this.late);
    });
    if (this.bus) setMasterDelay(this.context, this.bus.delay + this.late);
  }

  /** The passes of the range on the audio clock, for what is written ahead of it */
  private passes(): ClipTiming {
    return {
      anchor: this.anchor,
      length: this.length,
      range: this.range,
      secondsPerTick: this.secondsPerTick,
      lastCycle: this.lastCycle,
    };
  }

  /** What is written ahead of the clock while the song plays */
  private window(now: number, horizon = now + this.ahead()): LaneWindow {
    return { passes: this.passes(), now, horizon };
  }

  /** The same for a group, which hears its tracks as late as the latest of them is */
  private groupWindow({ late }: GroupBus, now: number, horizon?: number): LaneWindow {
    const window = this.window(now, horizon);
    return { ...window, passes: { ...window.passes, anchor: window.passes.anchor + late } };
  }

  private rewriteMix(now: number) {
    for (const { strip } of this.buses) strip.rewriteMix(this.window(now));
    for (const bus of this.groups.values()) bus.strip.rewriteMix(this.groupWindow(bus, now));
  }

  /** The lanes of the filters and of the sounds are written again from here. */
  private resetFilters(now: number) {
    this.buses.forEach(({ strip, synth, engine }, index) => {
      strip.resetSound(now);
      if (synth) this.resetLanes(synth.lanes, now);
      if (engine?.lanes) this.resetLanes(engine.lanes, now);
      engine?.controls.reset(this.mix.channels[index].automation, now);
    });
    for (const { strip } of this.groups.values()) strip.resetSound(now);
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
    for (const bus of this.buses) bus.hat = undefined;
    for (const [source, voice] of this.sources) {
      if (voice.when > this.from || voice.track >= this.buses.length) {
        source.stop();
        this.sources.delete(source);
      } else if (switched[voice.track] && voice.end > this.from) {
        voice.gain.cancelScheduledValues(this.from);
        voice.gain.setTargetAtTime(0, this.from, 0.002);
        source.stop(Math.min(voice.end, this.from + 0.01));
      } else if (voice.hat && voice.end > this.from) {
        this.buses[voice.track].hat = source;
      }
    }
    for (const { synth, engine } of this.buses) {
      synth?.voice.clear();
      engine?.voice.clear();
    }
    // A cancelled future hat may have scheduled an early stop on the current one of its track.
    for (const { hat } of this.buses) {
      const current = hat && this.sources.get(hat);
      if (current) hat.stop(current.end);
    }
    this.cursor = 0;
    this.cycle = this.currentCycle();
    this.restartLive(this.tickAfter(this.from));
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
        beat: tick / this.song.ppq,
        ...(tick === note.tick && note.slideFrom !== undefined && { slideFrom: note.slideFrom }),
        ...(lyric && { lyric }),
        ...(note.loop && { loop: note.loop }),
      });
      return;
    }
    if (synth) {
      // Hiisi has no velocity, only accents. A recorded velocity lane still scales the level.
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
      envelope.connect(bus.strip.filteredSounds(when, when + duration));
    } else {
      output.connect(envelope).connect(bus.strip.sounds(when, when + duration));
    }
    if (drum && isHat(note.pitch)) {
      const previous = bus.hat && this.sources.get(bus.hat);
      if (previous && previous.end > when) bus.hat?.stop(when);
      bus.hat = source;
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
      if (source === bus.hat) bus.hat = undefined;
    };
    source.start(when);
    source.stop(when + duration);
  }

  private cutoffFrequency = (value: number) =>
    Math.min(this.context.sampleRate * 0.45, 80 * 250 ** value);

  private scheduleControls({ engine }: ChannelBus, channel: Channel, now: number, horizon: number) {
    const values = channel.engine?.values ?? {};
    engine?.controls.schedule(channel.automation, values, this.passes(), now, horizon);
  }

  /** Write the lanes of the sounds and of the strips up to the horizon. */
  private scheduleChannels(now: number, horizon: number) {
    this.buses.forEach((bus, index) => {
      const { strip, synth, engine } = bus;
      const channel = this.mix.channels[index];
      this.scheduleControls(bus, channel, now, horizon);
      const { automation, acid = DEFAULT_TB303 } = channel;
      // The lanes of Hiisi, and of an engine that lists them, turn the knobs of the sound, and
      // the channel filter has lanes of its own.
      const own = synth?.lanes ?? engine?.lanes;
      const knobs = synth ? acid : channel.engine?.values;
      if (own) this.scheduleLanes(own, automation, knobs ?? {}, now, horizon);
      strip.schedule(this.window(now, horizon), own && CHANNEL_FILTER_LANES);
    });
    for (const bus of this.groups.values()) bus.strip.schedule(this.groupWindow(bus, now, horizon));
  }

  private scheduleLanes(
    lanes: Lanes,
    automation: Channel['automation'],
    base: Partial<Record<ControlParameter, number>>,
    now: number,
    horizon: number,
  ) {
    const names = laneNames(lanes);
    // Without points the knobs keep the value that the first cycle gave them.
    if (lanes.nextCycle !== undefined && !names.some((name) => automation?.[name]?.length)) return;
    const same = (value: number) => value;
    for (const stretch of stretches(this.passes(), lanes.nextCycle, now, horizon)) {
      for (const name of names) {
        writeLane(
          lanes.params[name]!,
          automation?.[name] ?? [],
          stretch,
          this.secondsPerTick,
          base[name] ?? 0,
          same,
          false,
        );
      }
      lanes.nextCycle = stretch.cycle + 1;
    }
  }

  /**
   * Current peak of a channel after its fader and pan, or of the output after the limiter. A track
   * whose group is silent is not heard, so it shows nothing.
   */
  peak(place: Metered) {
    if (place === 'master')
      return this.bus ? this.readPeak((this.masterMeter ??= this.tap(this.bus.output))) : 0;
    if (typeof place === 'number' && this.silent.unheard[place]) return 0;
    const bus = typeof place === 'number' ? this.buses[place] : this.groups.get(place.group);
    return bus ? this.readPeak((bus.meter ??= this.tap(bus.strip.output))) : 0;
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

  /** Position for capture, including the exclusive end tick and exact audio-clock loop boundary. */
  capturePlace(time = this.context.currentTime) {
    const { start, end, loop } = this.range;
    const at = Math.max(time, this.entry.time);
    let cycle = Math.max(0, Math.min(this.lastCycle, Math.floor((at - this.anchor) / this.length)));
    // Compare with the same boundary time used by the scheduler. Dividing the elapsed time
    // can round down to the prior cycle when the clock is exactly on that boundary.
    const boundaryOf = (index: number) => this.anchor + index * this.length;
    if (cycle < this.lastCycle && at >= boundaryOf(cycle + 1)) cycle++;
    else if (cycle > 0 && at < boundaryOf(cycle)) cycle--;
    const boundary = boundaryOf(cycle);
    const latest = cycle < this.lastCycle ? end - 1 : end;
    const tick = Math.max(
      start,
      Math.min(latest, start + Math.floor((at - boundary) / this.secondsPerTick + 1e-8)),
    );
    return { cycle, tick, start, end, loop, boundary, period: this.length };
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
    this.scheduleChannels(now, horizon);
    this.audioClips.pump(this.passes(), now, horizon);
    if (this.live) {
      this.queueLive(this.live, now, horizon);
      return;
    }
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
      if (!this.startNote(event, when, now)) return;
    }
  }

  /** Play a note at its time. Returns whether playback goes on. */
  private startNote(event: Event, when: number, now: number) {
    if (when < now - 0.015) {
      this.catchUp(event, when, now);
      return true;
    }
    if (this.sources.size >= this.maxVoices) {
      this.stop();
      this.finished('Too many simultaneous notes. Reduce the number of overlapping clips.');
      return false;
    }
    this.schedule(event, when);
    return true;
  }

  /**
   * Schedule the launched patterns up to the horizon. Each track goes through its ticks once, in
   * the cycles that it has from its own launch on.
   */
  private queueLive({ play, upcoming }: LivePatterns, now: number, horizon: number) {
    const to = Math.ceil(this.elapsed(horizon));
    for (const [track, { id }] of this.song.tracks.entries()) {
      const queued = this.liveQueued.get(id) ?? this.liveFrom;
      if (to <= queued) continue;
      this.liveQueued.set(id, to);
      for (const { patternId, base, from, to: last } of play.parts(id, queued, to)) {
        const next = from === 0 ? upcoming?.(id, patternId, base) : undefined;
        for (const event of this.eventsOf(track, patternId, next)) {
          if (event.tick >= last) break;
          if (event.tick < from) continue;
          const tick = base + event.tick;
          const when = this.anchor + tick * this.secondsPerTick;
          const note = { ...event.note, tick };
          if (!this.startNote({ ...event, tick, note }, when, now)) return;
        }
      }
    }
    play.prune(Math.floor(this.elapsed(now)));
    this.queueClicks(to, now);
  }

  /** Put the clicks up to a tick on the audio clock, higher on the first beat of a bar. */
  private queueClicks(to: number, now: number) {
    const click = this.live?.click;
    const { ppq } = this.song;
    for (let tick = Math.ceil(this.clicked / ppq) * ppq; click && tick < to; tick += ppq) {
      if (!click(tick)) continue;
      // It goes past the channels, so it waits as long as the latest of them.
      const when = Math.max(now, this.anchor + tick * this.secondsPerTick + this.late);
      const source = this.context.createOscillator();
      const level = this.context.createGain();
      source.frequency.value = tick % (ppq * 4) ? 1000 : 1500;
      level.gain.setValueAtTime(0.25, when);
      level.gain.exponentialRampToValueAtTime(0.001, when + 0.04);
      source.connect(level).connect(this.master);
      source.onended = () => {
        this.clicks.delete(source);
        level.disconnect();
      };
      source.start(when);
      source.stop(when + 0.05);
      this.clicks.set(source, when);
    }
    this.clicked = Math.max(this.clicked, to);
  }

  /** The notes of a live pattern as the sound of its track plays them, which end with its cycle */
  private eventsOf(track: number, patternId: string, next?: CompiledArrangement) {
    const { id } = this.song.tracks[track];
    const key = JSON.stringify([id, patternId]);
    let events = next ? undefined : this.liveEvents.get(key);
    if (!events) {
      const song = next ?? this.live?.pattern(id, patternId);
      const end = song?.duration ?? 0;
      events = song
        ? playbackEvents(song, { start: 0, end, loop: true }, this.mix.channels).map((event) => ({
            ...event,
            track,
            note: { ...event.note, duration: Math.min(event.note.duration, end - event.tick) },
          }))
        : [];
      this.liveEvents.set(key, events);
    }
    return events;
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
      bus.strip.dispose();
    }
    for (const { strip } of [...this.groups.values(), ...this.leaving]) strip.dispose();
    this.leaving.clear();
    for (const source of this.sources.keys()) source.stop();
    this.sources.clear();
    for (const source of this.clicks.keys()) source.stop();
    this.clicks.clear();
  }
}
