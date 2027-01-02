import type { Timeline, Transport, TransportSync } from '../preview.js';
import { audioTimeOf } from './clock.js';
import type { PausableClock } from './clock.js';
import {
  CLOCK,
  CONTINUE,
  PULSES_PER_BEAT,
  PULSES_PER_SIXTEENTH,
  SONG_POSITION,
  START,
  STOP,
} from './sync-out.js';

/** Clocks that the tempo is measured over: two quarter notes */
const TEMPO_WINDOW = 2 * PULSES_PER_BEAT + 1;
/** Clocks that the place between two clocks is measured over, to even out their jitter */
const PHASE_WINDOW = 12;
/** Clocks before a tempo is told. Fewer would make a tempo of the jitter of two messages. */
const FIRST_TEMPO = 4;
/** Milliseconds between two clocks at 400 and at 20 beats a minute. Anything else is no tempo. */
const SHORTEST = 60_000 / PULSES_PER_BEAT / 400;
const LONGEST = 60_000 / PULSES_PER_BEAT / 20;
/** A clock that is silent for this long is lost, in milliseconds or in clocks of its tempo */
const LOST_AFTER = 250;
const LOST_PULSES = 4;

/** What a device asks of the transport */
export interface ClockEvents {
  /** Play from a place of the song, in clocks from its beginning. The place sounds now. */
  begin(pulses: number): void;
  stop(): void;
}

/** What the studio shows of the clock that it follows */
export interface ClockReading {
  /** The tempo of the clock in beats a minute, to one decimal. Undefined without a clock. */
  readonly bpm?: number;
  /** Whether the device plays */
  readonly running: boolean;
}

const NO_CLOCK: ClockReading = { running: false };

/**
 * The clock of another device, as its MIDI messages tell it: the tempo from the time between its
 * clocks, and the place of the song from Start, Continue, Stop, the song position and the count
 * of the clocks since. It asks the transport to begin and to stop, and tells where the device is
 * at any time in between two clocks.
 */
export class ClockIn {
  /** When the last clocks arrived, in milliseconds of `performance.now()` */
  private stamps: number[] = [];
  /** Milliseconds between two clocks */
  private interval?: number;
  /** The place of the last clock while the device plays, and else the place that it plays from */
  private pulses = 0;
  /** Start or Continue came, and the next clock is the first of the song */
  private waiting = false;
  private playing = false;
  private reading = NO_CLOCK;
  private events?: ClockEvents;
  private readonly watchers = new Set<() => void>();

  /** Hear what the device asks of the transport. The returned function stops listening. */
  listen(events: ClockEvents) {
    this.events = events;
    return () => {
      if (this.events === events) this.events = undefined;
    };
  }

  subscribe = (watcher: () => void) => {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  };

  snapshot = () => this.reading;

  /** The tempo of the clock in beats a minute */
  get bpm() {
    return this.interval === undefined ? undefined : 60_000 / PULSES_PER_BEAT / this.interval;
  }

  /** A message of the device, with the `performance.now()` time at which it arrived */
  receive(data: ArrayLike<number>, at: number) {
    switch (data[0]) {
      case CLOCK:
        this.clock(at);
        break;
      case START:
        this.pulses = 0;
        this.playing = false;
        this.waiting = true;
        break;
      case CONTINUE:
        if (!this.playing) this.waiting = true;
        break;
      case STOP:
        this.playing = false;
        this.waiting = false;
        this.events?.stop();
        break;
      case SONG_POSITION:
        if (data.length < 3) break;
        this.pulses = ((data[1] & 0x7f) | ((data[2] & 0x7f) << 7)) * PULSES_PER_SIXTEENTH;
        // A device that moves while it plays goes on from the new place.
        if (this.playing) this.events?.begin(this.pulses);
        break;
    }
    this.publish();
  }

  /**
   * The place of the device at a time of `performance.now()`, in clocks from the beginning of its
   * song and with the part of a clock that has passed. Undefined while it does not play, before
   * its tempo is known and after its clock is lost.
   */
  positionAt(now: number) {
    const { interval, stamps } = this;
    if (!this.playing || interval === undefined || !stamps.length) return undefined;
    if (now - stamps[stamps.length - 1] > this.lostAfter()) return undefined;
    // A line through the last clocks. Each of them arrives a little early or late.
    const recent = stamps.slice(-PHASE_WINDOW);
    const middle = recent.reduce((sum, stamp) => sum + stamp, 0) / recent.length;
    return this.pulses - (recent.length - 1) / 2 + (now - middle) / interval;
  }

  /** Notice a clock that went silent. Call it now and then while the reading is shown. */
  check(now: number) {
    const last = this.stamps[this.stamps.length - 1];
    if (last === undefined || now - last <= this.lostAfter()) return;
    this.stamps = [];
    this.interval = undefined;
    this.publish();
  }

  /** Forget the device, as when another input gives the clock. */
  reset() {
    this.stamps = [];
    this.interval = undefined;
    this.pulses = 0;
    this.waiting = false;
    this.playing = false;
    this.publish();
  }

  private clock(at: number) {
    const last = this.stamps[this.stamps.length - 1];
    // After a silence the tempo is measured anew.
    if (last !== undefined && (at < last || at - last > this.lostAfter())) {
      this.stamps = [];
      this.interval = undefined;
    }
    this.stamps.push(at);
    if (this.stamps.length > TEMPO_WINDOW) this.stamps.shift();
    const count = this.stamps.length;
    if (count >= FIRST_TEMPO) {
      const interval = (at - this.stamps[0]) / (count - 1);
      this.interval = interval >= SHORTEST && interval <= LONGEST ? interval : undefined;
    }
    if (this.waiting) {
      this.waiting = false;
      this.playing = true;
      this.events?.begin(this.pulses);
    } else if (this.playing) this.pulses++;
  }

  private lostAfter() {
    return Math.max(LOST_AFTER, LOST_PULSES * (this.interval ?? 0));
  }

  private publish() {
    const { bpm } = this;
    const shown = bpm === undefined ? undefined : Math.round(bpm * 10) / 10;
    if (shown === this.reading.bpm && this.playing === this.reading.running) return;
    this.reading = { ...(shown !== undefined && { bpm: shown }), running: this.playing };
    for (const watcher of [...this.watchers]) watcher();
  }
}

/** Milliseconds between two looks at the clock. The lanes of a song are written anew each time. */
const STEER_EVERY = 100;
/** Seconds off the clock beyond which the song jumps to its place in place of catching up */
const JUMP_BEYOND = 0.05;
/** Seconds off the clock that are left alone, which is less than its jitter */
const CLOSE_ENOUGH = 0.0005;
/** Seconds in which the song closes most of a small distance to the clock */
const SETTLE = 0.5;
/** The most that the song plays faster or slower than the clock to catch up */
const MAX_PULL = 0.08;
/** A change of tempo below this part of it is not worth writing the lanes again */
const SAME_TEMPO = 0.0003;

export interface FollowHost {
  /** `performance.now()` */
  now(): number;
  /** Whether an input gives the clock. Without one the transport keeps the tempo of the project. */
  following(): boolean;
  /** Milliseconds that the studio plays later than the clock, or earlier below 0 */
  delay?(): number;
}

/**
 * Keeps a transport on the clock of another device. It never queues a note: it sets the tempo of
 * the transport to that of the clock, a little faster or slower while the song is behind or ahead
 * of it, and makes the song jump where it is far off, as it is right after the device started it.
 * The notes stay on the audio clock.
 *
 * A song that the device started plays the place of the device. A song that was started or moved
 * in the studio keeps its own place and takes only the tempo and the beat of the device.
 */
export class ClockFollower implements TransportSync {
  private timeline?: Timeline;
  /** A place of the device and the place of the song that belongs to it */
  private link?: { pulses: number; elapsed: number };
  private steering = false;
  private steered = -Infinity;
  /** The tempo that the transport was last given */
  private tempo?: number;

  constructor(
    private readonly context: PausableClock,
    private readonly clock: ClockIn,
    private readonly host: FollowHost,
    /** The place of the device that started this song, in clocks, where it did */
    private begin?: number,
  ) {}

  located(timeline: Timeline, why: 'start' | 'jump' | 'tempo') {
    this.timeline = timeline;
    if (why === 'tempo') return;
    this.link =
      why === 'start' && this.begin !== undefined
        ? { pulses: this.begin, elapsed: timeline.entry.tick - timeline.range.start }
        : undefined;
    this.begin = undefined;
  }

  pump(transport: Transport) {
    const { timeline, context } = this;
    if (!timeline || this.steering) return;
    if (context.state !== undefined && context.state !== 'running') return;
    if (!this.host.following()) {
      this.link = undefined;
      if (this.tempo === undefined) return;
      this.tempo = undefined;
      transport.setTempo(timeline.bpm);
      return;
    }
    const now = this.host.now();
    if (now - this.steered < STEER_EVERY) return;
    const place = this.clock.positionAt(now);
    const { bpm } = this.clock;
    // Without a clock the song plays on in the tempo that it has.
    if (place === undefined || bpm === undefined) return;
    const pulses = place - ((this.host.delay?.() ?? 0) * bpm * PULSES_PER_BEAT) / 60_000;
    this.steered = now;
    const { ppq } = timeline;
    const ticksPerPulse = ppq / PULSES_PER_BEAT;
    const secondsPerTick = 60 / bpm / ppq;
    // Where the song is for the listener now, which is a little behind what is being queued
    const heard = audioTimeOf(context, now)(now);
    const ours = transport.elapsed(heard);
    // A song with a place of its own moves by less than half a beat to be on the beat.
    this.link ??= {
      pulses: 0,
      elapsed: Math.round((ours - pulses * ticksPerPulse) / ppq) * ppq,
    };
    const wanted = this.link.elapsed + (pulses - this.link.pulses) * ticksPerPulse;
    const off = (wanted - ours) * secondsPerTick;
    if (Math.abs(off) > JUMP_BEYOND) {
      this.steering = true;
      try {
        this.turn(transport, bpm);
        transport.align(wanted, heard);
      } finally {
        this.steering = false;
      }
      return;
    }
    const pull =
      Math.abs(off) < CLOSE_ENOUGH ? 0 : Math.max(-MAX_PULL, Math.min(MAX_PULL, off / SETTLE));
    this.turn(transport, bpm * (1 + pull));
  }

  stopped() {}

  private turn(transport: Transport, bpm: number) {
    if (this.tempo !== undefined && Math.abs(bpm - this.tempo) < this.tempo * SAME_TEMPO) return;
    this.tempo = bpm;
    transport.setTempo(bpm);
  }
}
