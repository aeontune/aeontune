/**
 * Which pattern each track plays while patterns are launched live, in whole ticks of the transport.
 * It holds no clock and no notes: whoever plays tells it from which tick on a choice can still be
 * heard, and asks it what a stretch of ticks plays. Every track counts from the tick of its own
 * launch, so loops of any lengths run side by side and none of them resets another.
 */

/** What a slot plays: the ID of a pattern, or null for Empty, a silent loop of one bar */
export type Slot = string | null;

/** A slot that plays, or that will, from its launch on */
interface Launch {
  slot: Slot;
  /** The tick at which its first cycle begins */
  start: number;
  /** Ticks of one cycle */
  length: number;
  /** The tick at which the next launch takes over. Infinity while none waits. */
  end: number;
}

export interface SlotState {
  /** The slot that plays, with the tick of its cycle and the length of that */
  readonly playing?: { readonly slot: Slot; readonly position: number; readonly length: number };
  /** The slot that waits, with the tick of the transport at which it starts */
  readonly next?: { readonly slot: Slot; readonly at: number };
}

/** A part of one cycle of a pattern */
export interface CyclePart {
  readonly patternId: string;
  /** The tick of the transport at which the cycle begins */
  readonly base: number;
  /** Ticks of the pattern, without the last one */
  readonly from: number;
  readonly to: number;
}

/** No tick changed */
export const UNCHANGED = Infinity;

const cycleStart = ({ start, length }: Launch, tick: number) =>
  start + Math.floor((tick - start) / length) * length;

/** The end of the cycle that plays at a tick, or the tick itself where a cycle ends there */
const cycleEnd = ({ start, length }: Launch, tick: number) =>
  start + Math.max(1, Math.ceil((tick - start) / length)) * length;

export class PatternPlay {
  /** In the order of their starts. The last one plays until something replaces it. */
  private readonly tracks = new Map<string, Launch[]>();
  private readonly listeners = new Set<() => void>();
  private changes = 0;
  private readonly bar: number;

  constructor(
    ppq: number,
    /** The length of a pattern in ticks, or undefined for one that is gone */
    private readonly lengthOf: (patternId: string) => number | undefined,
  ) {
    this.bar = ppq * 4;
  }

  /** Hear of every choice. What only time changes is in `state`. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** A number that grows with every choice */
  version = () => this.changes;

  /** Whether any track plays or waits */
  get active() {
    return this.tracks.size > 0;
  }

  /**
   * Choose what a track plays next. It starts where the cycle that plays ends, and on the next bar
   * where the track plays nothing. It takes the place of a choice that waits. `from` is the first
   * tick that can still change. Returns the first tick that plays something else than before.
   */
  launch(trackId: string, slot: Slot, from: number): number {
    const launches = this.tracks.get(trackId) ?? [];
    const waiting = launches.find(({ start }) => start >= from);
    const kept = launches.filter(({ start }) => start < from);
    const current = kept.at(-1);
    // The pattern that plays starts over by itself, so choosing it takes back what waits.
    if (current?.slot === slot) return this.cancel(trackId, from);
    const start = current ? cycleEnd(current, from) : Math.ceil(from / this.bar) * this.bar;
    if (waiting?.slot === slot && waiting.start === start) return UNCHANGED;
    if (current) current.end = start;
    const { slot: played, length } = this.resolve(slot);
    this.tracks.set(trackId, [...kept, { slot: played, start, length, end: Infinity }]);
    this.changed();
    return Math.min(start, waiting?.start ?? start);
  }

  /** Take back the choice that waits. What plays goes on. Returns the first tick that changed. */
  cancel(trackId: string, from: number): number {
    const launches = this.tracks.get(trackId) ?? [];
    const waiting = launches.find(({ start }) => start >= from);
    if (!waiting) return UNCHANGED;
    const kept = launches.filter(({ start }) => start < from);
    const current = kept.at(-1);
    if (current) {
      current.end = Infinity;
      this.tracks.set(trackId, kept);
    } else this.tracks.delete(trackId);
    this.changed();
    return waiting.start;
  }

  /** End the loop of a track and what waits on it. */
  stop(trackId: string) {
    if (this.tracks.delete(trackId)) this.changed();
  }

  /** End every loop and everything that waits. */
  stopAll() {
    if (!this.tracks.size) return;
    this.tracks.clear();
    this.changed();
  }

  /**
   * Follow an edit of the project. A pattern with a new length goes on from the start of its
   * cycle, one that is gone leaves its track Empty, and a track that is gone stops.
   */
  refresh(trackIds: ReadonlySet<string>, from: number) {
    let changed = false;
    for (const [trackId, launches] of this.tracks) {
      if (!trackIds.has(trackId)) {
        this.tracks.delete(trackId);
        changed = true;
        continue;
      }
      let resized = false;
      for (const launch of launches) {
        const { slot, length } = this.resolve(launch.slot);
        if (slot === launch.slot && length === launch.length) continue;
        if (launch.start < from) launch.start = cycleStart(launch, from);
        launch.slot = slot;
        launch.length = length;
        resized = true;
      }
      if (!resized) continue;
      changed = true;
      const waiting = launches.find(({ start }) => start >= from);
      const current = launches.filter(({ start }) => start < from).at(-1);
      if (waiting && current) waiting.start = current.end = cycleEnd(current, from);
    }
    if (changed) this.changed();
  }

  /** What a track plays at a tick. Before playback begins, at any tick below 0, all of it waits. */
  state(trackId: string, tick: number): SlotState {
    const launches = this.tracks.get(trackId) ?? [];
    const playing = launches.find(({ start, end }) => start <= tick && tick < end);
    const next = launches.find(({ start }) => start > tick);
    return {
      ...(playing && {
        playing: {
          slot: playing.slot,
          position: tick - cycleStart(playing, tick),
          length: playing.length,
        },
      }),
      ...(next && { next: { slot: next.slot, at: next.start } }),
    };
  }

  /** The parts of the cycles of a track between two ticks, without the last one. Empty has none. */
  *parts(trackId: string, from: number, to: number): Generator<CyclePart> {
    for (const launch of this.tracks.get(trackId) ?? []) {
      if (launch.slot === null) continue;
      const last = Math.min(to, launch.end);
      let tick = Math.max(from, launch.start);
      while (tick < last) {
        const base = cycleStart(launch, tick);
        const end = Math.min(base + launch.length, last);
        yield { patternId: launch.slot, base, from: tick - base, to: end - base };
        tick = end;
      }
    }
  }

  /** Forget what ended more than a bar before a tick. */
  prune(tick: number) {
    for (const [trackId, launches] of this.tracks) {
      if (launches[0].end + this.bar > tick) continue;
      this.tracks.set(
        trackId,
        launches.filter(({ end }) => end + this.bar > tick),
      );
    }
  }

  private resolve(slot: Slot): Pick<Launch, 'slot' | 'length'> {
    const length = slot === null ? undefined : this.lengthOf(slot);
    return length === undefined ? { slot: null, length: this.bar } : { slot, length };
  }

  private changed() {
    this.changes++;
    for (const listener of [...this.listeners]) listener();
  }
}
