import { laneOfPan } from '../shared/automation.js';
import { dbToGain } from '../shared/clip-level.js';
import { CHANNEL_FILTER_LANES, filterLanes } from '../shared/project.js';
import type { AutomationPoint, LaneName, ProjectTrack } from '../shared/project.js';
import type { ClipTiming } from './audio-track/clip-player.js';
import { ChannelAlign } from './channel-align.js';
import { ChannelEffects } from './channel-effects.js';
import { ChannelTone } from './channel-tone.js';
import { filterFrequency, MAX_RESONANCE_DB } from './filter-values.js';
import { stretches, writeLane } from './lane-schedule.js';
import { FADER_SMOOTHING, MixLane, NO_POINTS, panTargets, volumeTarget } from './mix-lane.js';
import type { SumInput } from './ordered-sum.js';

/** What a channel strip needs to know. Nothing here says what plays into it. */
export type StripSettings = Pick<
  ProjectTrack,
  'gain' | 'trimDb' | 'pan' | 'filter' | 'automation' | 'tone' | 'effects'
>;

/** The part of the audio clock that lanes are written for */
export interface LaneWindow {
  readonly passes: ClipTiming;
  readonly now: number;
  readonly horizon: number;
}

/** How a strip is heard: a silent one, by a mute or the solo of another, ignores its volume lane */
export interface StripState {
  readonly silent: boolean;
}

/** Every lane that can move the filter */
const FILTER_LANES: readonly LaneName[] = [
  ...Object.values(filterLanes()),
  ...Object.values(CHANNEL_FILTER_LANES),
];

const levelOf = ({ gain }: StripSettings, { silent }: StripState) => (silent ? 0 : gain);
const trimOf = ({ trimDb = 0 }: StripSettings) => dbToGain(trimDb);
const volumePoints = ({ automation }: StripSettings, { silent }: StripState) =>
  silent ? NO_POINTS : (automation?.volume ?? NO_POINTS);
const panPoints = ({ automation }: StripSettings) => automation?.pan ?? NO_POINTS;

/**
 * The chain of a channel: filter, low cut, equalizer, trim, inserts, width, fader and pan, with
 * their settings and lanes. It takes whatever is connected to `input` and does not know its
 * source, so it serves the instrument of a track and a group, which takes the outputs of other
 * strips.
 */
export class ChannelStrip {
  readonly input: GainNode;
  /** Where the sounds of single notes and clips play in: at the input, or behind the filter */
  readonly sounds: SumInput;
  readonly filteredSounds: SumInput;
  /** Behind the equalizer, with the trim as its gain. Inserts and sidechains hear this. */
  readonly toned: GainNode;
  /** The end of the strip, behind the fader and the pan */
  readonly output: StereoPannerNode;
  private readonly dry: GainNode;
  private readonly postFilter: GainNode;
  private readonly level: GainNode;
  private readonly tone: ChannelTone;
  private readonly effects: ChannelEffects;
  private readonly align: ChannelAlign;
  private readonly volumeLane: MixLane;
  private readonly panLane: MixLane;
  private filter?: { node: BiquadFilterNode; wet: GainNode; nextCycle?: number };
  private settings?: StripSettings;
  private placed = false;

  constructor(
    private readonly context: BaseAudioContext,
    settings: StripSettings,
    state: StripState,
    /** What the strip plays into, until `playInto` names another place */
    private destination: SumInput,
    sum: (node: AudioNode) => SumInput,
    sidechainOf: (id: string) => AudioNode | undefined,
  ) {
    this.input = context.createGain();
    this.dry = context.createGain();
    this.postFilter = context.createGain();
    this.level = context.createGain();
    this.toned = context.createGain();
    this.output = context.createStereoPanner();
    // A new strip starts at its settings and does not fade to them from unity.
    this.level.gain.value = levelOf(settings, state);
    this.toned.gain.value = trimOf(settings);
    this.output.pan.value = settings.pan;
    this.input.connect(this.dry).connect(this.postFilter);
    this.level.connect(this.output);
    this.align = new ChannelAlign(context, this.output, destination());
    const effects = new ChannelEffects(context, this.toned, this.level, sidechainOf);
    effects.pan(settings.pan);
    this.effects = effects;
    this.sounds = sum(this.input);
    this.filteredSounds = sum(this.postFilter);
    this.tone = new ChannelTone(context, this.postFilter, this.toned);
    const fader = [volumeTarget(this.level.gain)];
    this.volumeLane = new MixLane(
      () => fader,
      volumePoints(settings, state),
      levelOf(settings, state),
    );
    this.panLane = new MixLane(
      () => panTargets(this.output.pan, effects.panTrim),
      panPoints(settings),
      laneOfPan(settings.pan),
    );
  }

  /** Seconds that the inserts are late by */
  get late() {
    return this.effects.latency / this.context.sampleRate;
  }

  /**
   * Play into a place, as late as the latest one of the strips that play into it. A new strip is
   * there at once, and one that plays already fades from its old place to the new one.
   */
  playInto(destination: SumInput, latest: number) {
    const moves = destination !== this.destination;
    this.destination = destination;
    this.align.set(latest - this.late, this.placed, moves ? destination() : undefined);
    this.placed = true;
  }

  /** The fader and the pan stand behind the inserts, so their lanes are as late as those are. */
  private behindInserts({ passes, now, horizon }: LaneWindow): LaneWindow {
    return { passes: { ...passes, anchor: passes.anchor + this.late }, now, horizon };
  }

  /** Take new settings. A strip that plays already hears them at once. */
  update(settings: StripSettings, state: StripState, { passes, now, horizon }: LaneWindow) {
    const old = this.settings;
    this.settings = settings;
    const { late } = this;
    // The inserts come first, because the lanes behind them are as late as they are.
    if (
      settings.effects !== old?.effects ||
      settings.effects?.length ||
      settings.tone ||
      old?.tone
    ) {
      this.effects.update(settings.effects ?? [], undefined, settings.tone, !!old);
    }
    const behind = this.behindInserts({ passes, now, horizon });
    const automated = (lane: MixLane, points: readonly AutomationPoint[], base: number) =>
      lane.follow(points, base, behind.passes, now, horizon);
    const level = levelOf(settings, state);
    if (!automated(this.volumeLane, volumePoints(settings, state), level))
      this.level.gain.setTargetAtTime(level, now, FADER_SMOOTHING);
    this.tone.update(settings.tone, settings.automation?.lowCut ?? NO_POINTS, now);
    // Left alone without a change, so that a channel without a trim keeps its samples.
    if (old && trimOf(settings) !== trimOf(old))
      this.toned.gain.setTargetAtTime(trimOf(settings), now, FADER_SMOOTHING);
    // A new strip writes the lane with its first notes.
    if (old) this.tone.schedule(passes, now, horizon);
    // After the inserts, because the pan also moves what they correct by it.
    if (!automated(this.panLane, panPoints(settings), laneOfPan(settings.pan))) {
      this.output.pan.setTargetAtTime(settings.pan, now, FADER_SMOOTHING);
      this.effects.pan(settings.pan);
    }
    if (old && late !== this.late) this.rewriteMix({ passes, now, horizon });
    this.updateFilter(settings, old, now);
  }

  private updateFilter(settings: StripSettings, old: StripSettings | undefined, now: number) {
    const { filter, automation } = settings;
    const made = !!filter && !this.filter;
    if (filter && !this.filter) {
      const node = this.context.createBiquadFilter();
      const wet = this.context.createGain();
      wet.gain.value = 0;
      this.input.connect(node).connect(wet).connect(this.postFilter);
      this.filter = { node, wet };
      // The filter of a new strip is in place before its first note.
      if (!old && filter.enabled) {
        wet.gain.value = 1;
        this.dry.gain.value = 0;
      }
    }
    if (
      this.filter &&
      (made ||
        filter !== old?.filter ||
        FILTER_LANES.some((lane) => automation?.[lane] !== old?.automation?.[lane]))
    ) {
      if (filter) this.filter.node.type = filter.mode;
      this.dry.gain.setTargetAtTime(Number(!filter?.enabled), now, 0.006);
      this.filter.wet.gain.setTargetAtTime(Number(!!filter?.enabled), now, 0.006);
      this.resetFilter(now);
    }
  }

  /**
   * Write the lanes up to the horizon. The `cutoff` and `resonance` lanes move the filter, unless
   * they belong to the sound that plays into the strip. The filter then has lanes of its own.
   */
  schedule({ passes, now, horizon }: LaneWindow, names = filterLanes()) {
    this.tone.schedule(passes, now, horizon);
    this.scheduleFilter({ passes, now, horizon }, names);
    const behind = this.behindInserts({ passes, now, horizon });
    this.volumeLane.schedule(behind.passes, now, horizon);
    this.panLane.schedule(behind.passes, now, horizon);
  }

  private scheduleFilter(
    { passes, now, horizon }: LaneWindow,
    names: ReturnType<typeof filterLanes>,
  ) {
    const { filter } = this;
    const setting = this.settings?.filter;
    if (!filter || !setting?.enabled) return;
    const lanes = this.settings?.automation;
    const cutoff = lanes?.[names.cutoff] ?? NO_POINTS;
    const resonance = lanes?.[names.resonance] ?? NO_POINTS;
    // Without points the filter keeps the values that the first cycle gave it.
    if (filter.nextCycle !== undefined && !cutoff.length && !resonance.length) return;
    const highest = this.context.sampleRate * 0.45;
    for (const stretch of stretches(passes, filter.nextCycle, now, horizon)) {
      writeLane(
        filter.node.frequency,
        cutoff,
        stretch,
        passes.secondsPerTick,
        setting.cutoff,
        (value) => filterFrequency(value, highest),
        // The filter sweeps its frequency in octaves.
        true,
      );
      writeLane(
        filter.node.Q,
        resonance,
        stretch,
        passes.secondsPerTick,
        setting.resonance,
        (value) => value * MAX_RESONANCE_DB,
        false,
      );
      filter.nextCycle = stretch.cycle + 1;
    }
  }

  private resetFilter(now: number) {
    if (!this.filter) return;
    this.filter.node.frequency.cancelScheduledValues(now);
    this.filter.node.Q.cancelScheduledValues(now);
    this.filter.nextCycle = undefined;
  }

  /** The lanes of the filter and of the low cut are written again from here. */
  resetSound(now: number) {
    this.tone.reset(now);
    this.resetFilter(now);
  }

  /** The lanes of the fader and of the pan are written again from here. */
  rewriteMix(window: LaneWindow) {
    const { passes, now, horizon } = this.behindInserts(window);
    this.volumeLane.rewrite(passes, now, horizon);
    this.panLane.rewrite(passes, now, horizon);
  }

  /** Another place of the song plays from `entry` on. The inserts open again at `opens`. */
  jump(now: number, opens: number, entry: number) {
    this.effects.reset(this.settings?.effects ?? [], opens, this.settings?.tone);
    this.volumeLane.jump(now, entry + this.late);
    this.panLane.jump(now, entry + this.late);
  }

  /** Fade out for good, tails included. `dispose` follows when it is silent. */
  close(window: LaneWindow) {
    const { passes, now, horizon } = window;
    if (!this.volumeLane.follow(NO_POINTS, 0, passes, now, horizon))
      this.level.gain.setTargetAtTime(0, now, FADER_SMOOTHING);
  }

  dispose() {
    this.tone.dispose();
    this.effects.dispose();
    this.align.dispose();
  }
}
