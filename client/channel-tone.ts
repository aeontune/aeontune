import { linePoints, nextAutomationPoint } from '../shared/automation.js';
import {
  activeCutoff,
  DEFAULT_EQ,
  DEFAULT_LOW_CUT,
  EQ_BANDS,
  eqActive,
  isBell,
  lowCutHz,
} from '../shared/channel-tone.js';
import type { ChannelTone as ToneSettings, LowCutSlope } from '../shared/channel-tone.js';
import type { AutomationPoint } from '../shared/project.js';
import type { ClipTiming } from './audio-track/clip-player.js';
import { stretches, writeLane } from './lane-schedule.js';
import { NO_POINTS } from './mix-lane.js';

/** Time constant of a switch between the sound as it comes and the sound of a section */
const SWITCH = 0.005;
/** Time constant of a knob of the equalizer */
const SMOOTHING = 0.008;
/** Seconds after which a branch that was switched off is silent */
const SILENT_AFTER = 0.1;

const decibels = (factor: number) => 20 * Math.log10(factor);

/** The filters of a Butterworth highpass in a row, by their resonance in decibels */
export const lowCutResonances = (slope: LowCutSlope) => {
  const order = slope / 6;
  return Array.from({ length: order / 2 }, (_, index) =>
    decibels(1 / (2 * Math.cos((Math.PI * (2 * index + 1)) / (2 * order)))),
  );
};

/** One way through a section: filters in a row, and the gain that lets them be heard */
interface Branch {
  readonly filters: readonly BiquadFilterNode[];
  readonly gain: GainNode;
}

/**
 * A part of the tone that can be switched off. While it is off the sound passes with the samples
 * that it came with, because the filters are then not heard at all.
 */
class Section {
  readonly input: GainNode;
  readonly output: GainNode;
  readonly dry: GainNode;

  constructor(context: BaseAudioContext) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.dry = context.createGain();
    this.input.connect(this.dry).connect(this.output);
  }

  branch(context: BaseAudioContext, filters: readonly BiquadFilterNode[]): Branch {
    const gain = context.createGain();
    gain.gain.value = 0;
    let tail: AudioNode = this.input;
    for (const filter of filters) tail = tail.connect(filter);
    tail.connect(gain).connect(this.output);
    return { filters, gain };
  }

  drop({ filters, gain }: Branch) {
    this.input.disconnect(filters[0]);
    for (const node of [...filters, gain]) node.disconnect();
  }
}

/** Where a lane opens the low cut fully and where it closes it again, as ticks with what follows */
export function openings(
  lane: readonly AutomationPoint[],
  { first, last }: { first: number; last: number },
  base: number,
) {
  const points = linePoints(lane);
  const opens = (index: number) => {
    // Up to the first point the value of the knob applies.
    if (index < 0) return base === 0;
    return points[index].value === 0 && (points[index + 1]?.value ?? 0) === 0;
  };
  const from = nextAutomationPoint(points, first) - 1;
  const changes = [{ tick: first, open: opens(from) }];
  for (let index = from + 1; index < points.length && points[index].tick <= last; index++) {
    const open = opens(index);
    if (open !== changes[changes.length - 1].open) changes.push({ tick: points[index].tick, open });
  }
  return changes;
}

/**
 * The low cut and the equalizer of a channel, between its filter and its inserts. A channel that
 * uses neither has a plain connection, and one that uses them hears no filter while they are
 * neutral, so its samples stay as they are.
 */
export class ChannelTone {
  private cut?: { readonly section: Section; branch: Branch; slope: LowCutSlope };
  /** Branches of another slope that fade out */
  private leaving: { readonly branch: Branch; readonly silent: number }[] = [];
  private eq?: { readonly section: Section; readonly branch: Branch; on: boolean };
  /** What the input plays into */
  private head: AudioNode;
  private started = false;
  private points = NO_POINTS;
  private base = 0;
  private nextCycle?: number;
  /** Set until the low cut has taken its first place, which it does not glide to */
  private fresh = false;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly input: AudioNode,
    private readonly output: AudioNode,
  ) {
    this.head = output;
    input.connect(output);
  }

  /** Take the settings and the lane of the low cut. `schedule` writes the lane. */
  update(tone: ToneSettings | undefined, lane: readonly AutomationPoint[], now: number) {
    const points = tone?.bypass ? NO_POINTS : lane;
    const base = activeCutoff(tone);
    const slope = tone?.lowCut?.slope ?? DEFAULT_LOW_CUT.slope;
    const cuts = base > 0 || points.some(({ value }) => value > 0);
    const moved = base !== this.base || points !== this.points;
    this.base = base;
    this.points = points;
    if (cuts && !this.cut) {
      const section = new Section(this.context);
      this.cut = { section, branch: this.cutBranch(section, slope), slope };
      this.fresh = !this.started;
      this.link();
      this.reset(now);
    } else if (this.cut && slope !== this.cut.slope) {
      const { section, branch } = this.cut;
      branch.gain.gain.cancelScheduledValues(now);
      branch.gain.gain.setTargetAtTime(0, now, SWITCH);
      this.leaving.push({ branch, silent: now + SILENT_AFTER });
      this.cut = { section, branch: this.cutBranch(section, slope), slope };
      this.reset(now);
    } else if (moved) this.reset(now);
    this.updateEq(tone, now);
    this.started = true;
  }

  private cutBranch(section: Section, slope: LowCutSlope) {
    const filters = lowCutResonances(slope).map((resonance) => {
      const filter = this.context.createBiquadFilter();
      filter.type = 'highpass';
      filter.Q.value = resonance;
      return filter;
    });
    return section.branch(this.context, filters);
  }

  private updateEq(tone: ToneSettings | undefined, now: number) {
    const on = eqActive(tone);
    if (!on && !this.eq) return;
    const fresh = !this.eq;
    if (!this.eq) {
      const section = new Section(this.context);
      const filters = EQ_BANDS.map((name) => {
        const filter = this.context.createBiquadFilter();
        filter.type = isBell(name) ? 'peaking' : name === 'low' ? 'lowshelf' : 'highshelf';
        return filter;
      });
      this.eq = { section, branch: section.branch(this.context, filters), on: false };
      this.link();
    }
    const { section, branch } = this.eq;
    const set = (param: AudioParam, value: number, at: boolean, time: number) => {
      if (at) param.value = value;
      else param.setTargetAtTime(value, now, time);
    };
    EQ_BANDS.forEach((name, index) => {
      const { hz, gainDb, q } = { ...DEFAULT_EQ[name], ...tone?.eq?.[name] };
      const filter = branch.filters[index];
      set(filter.frequency, Math.min(hz, this.context.sampleRate * 0.45), fresh, SMOOTHING);
      set(filter.gain, gainDb, fresh, SMOOTHING);
      if (q !== undefined) set(filter.Q, q, fresh, SMOOTHING);
    });
    if (on !== this.eq.on) {
      // A channel starts with its equalizer. While it plays the equalizer fades in.
      set(section.dry.gain, Number(!on), !this.started, SWITCH);
      set(branch.gain.gain, Number(on), !this.started, SWITCH);
      this.eq.on = on;
    }
  }

  /** Put the sections that exist between the input and the output. */
  private link() {
    const sections = [this.cut?.section, this.eq?.section].filter((section) => !!section);
    this.input.disconnect(this.head);
    for (const { output } of sections) output.disconnect();
    this.head = sections[0]?.input ?? this.output;
    this.input.connect(this.head);
    sections.forEach(({ output }, index) =>
      output.connect(sections[index + 1]?.input ?? this.output),
    );
  }

  /** The place, the tempo or the lane is another one: the lane is written again from here. */
  reset(now: number) {
    this.nextCycle = undefined;
    if (!this.cut) return;
    const { section, branch } = this.cut;
    for (const param of [
      section.dry.gain,
      branch.gain.gain,
      ...branch.filters.map(({ frequency }) => frequency),
    ])
      param.cancelScheduledValues(now);
  }

  /** Write the passes that begin before the horizon. */
  schedule(passes: ClipTiming, now: number, horizon: number) {
    if (!this.cut) return;
    const { section, branch } = this.cut;
    this.leaving = this.leaving.filter(({ branch, silent }) => {
      if (now < silent) return true;
      section.drop(branch);
      return false;
    });
    const { points, base } = this;
    // Without points the low cut keeps what the first pass gave it.
    if (this.nextCycle !== undefined && !points.length) return;
    const { secondsPerTick } = passes;
    const hz = (value: number) => Math.min(lowCutHz(value), this.context.sampleRate * 0.45);
    for (const stretch of stretches(passes, this.nextCycle, now, horizon)) {
      const { when, first, cycle } = stretch;
      for (const { frequency } of branch.filters)
        writeLane(frequency, points, stretch, secondsPerTick, base, hz, true);
      for (const { tick, open } of openings(points, stretch, base)) {
        const time = when + (tick - first) * secondsPerTick;
        const switches: [AudioParam, number][] = [
          [section.dry.gain, Number(open)],
          [branch.gain.gain, Number(!open)],
        ];
        for (const [param, value] of switches) {
          if (this.fresh) param.setValueAtTime(value, now);
          else param.setTargetAtTime(value, time, SWITCH);
        }
        this.fresh = false;
      }
      this.nextCycle = cycle + 1;
    }
  }

  /** A song that ends is stopped twice, so taking the tone down again has to do nothing. */
  dispose() {
    this.input.disconnect();
    for (const part of [this.cut, this.eq]) part?.section.output.disconnect();
  }
}
