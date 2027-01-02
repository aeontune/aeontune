import type { Timeline, TransportSync } from '../preview.js';
import { audioTimeOf, performanceTimeOf } from './clock.js';
import type { PausableClock } from './clock.js';
import { HIDDEN_AHEAD, SEND_AHEAD } from './voice.js';
import type { Flushable, MidiOut } from './voice.js';

/** A MIDI clock ticks this often in a quarter note */
export const PULSES_PER_BEAT = 24;
/** The song position counts sixteenth notes, each of this many clocks */
export const PULSES_PER_SIXTEENTH = 6;

export const CLOCK = 0xf8;
export const START = 0xfa;
export const CONTINUE = 0xfb;
export const STOP = 0xfc;
export const SONG_POSITION = 0xf2;
/** The last sixteenth that a song position can name: 14 bits */
const MAX_POSITION = 0x3fff;
/** Milliseconds between Start or Continue and the clock that the gear counts from */
const BEFORE_CLOCK = 1;
/**
 * Milliseconds that Start, Continue, Stop and the song position of one output lie apart at least.
 * A sent message cannot be taken back, and a Stop that follows a Start which is still on its way
 * must not overtake it.
 */
const APART = 0.25;

/** What a clock sender needs around it: the outputs, the time and something that wakes it */
export interface SyncHost {
  /** The connected outputs that get the clock now */
  outputs(): readonly MidiOut[];
  /** Milliseconds that an output is timed later than the sound of the browser, or earlier below 0 */
  delay?(out: MidiOut): number;
  /** `performance.now()` */
  now(): number;
  /** Whether the page is hidden, where timers run about once a second */
  hidden(): boolean;
  /** Call `flush` of the sender every few milliseconds until it is unwatched. */
  watch(sender: Flushable): void;
  unwatch(sender: Flushable): void;
  /**
   * The stamp of the last clock that any sender of the page handed over. A sent message cannot be
   * taken back, so the clock of a new place begins after it and no two clocks fall on each other.
   */
  readonly sent: { until: number };
}

const pulseSeconds = ({ secondsPerTick, ppq }: Timeline) =>
  (secondsPerTick * ppq) / PULSES_PER_BEAT;

/**
 * Sends the MIDI clock of a transport to the chosen outputs, so that drum machines, sequencers
 * and arpeggiators play in its tempo and from its place.
 *
 * The clocks lie on the grid of the song, 24 to a quarter note, and each gets the
 * `performance.now()` time at which the listener hears its place, as the notes of a MIDI track do.
 * A timer only hands them over. An output is told to play on a sixteenth note: with Start at the
 * beginning of the song, and elsewhere with the song position and Continue. So it joins in the
 * right place after a seek, after a pause and when it is chosen while the song plays. Stop goes
 * out at once. The passes of a loop send no position: the clock runs on and the gear with it.
 */
export class ClockOut implements TransportSync, Flushable {
  private timeline?: Timeline;
  /** The next clock to hand over, counted from the first tick of the range in its first pass */
  private next = 0;
  /** The outputs that were told to play, which a stop must reach */
  private readonly playing = new Set<MidiOut>();
  /** The stamp of the last message other than a clock, for each output */
  private readonly told = new Map<MidiOut, number>();
  /** The stamp of the last clock of each output. A new delay must not turn their order. */
  private readonly ticked = new Map<MidiOut, number>();
  private disposed = false;

  constructor(
    private readonly context: PausableClock,
    private readonly host: SyncHost,
  ) {
    context.addEventListener?.('statechange', this.clockChanged);
  }

  located(timeline: Timeline, why: 'start' | 'jump' | 'tempo') {
    if (this.disposed) return;
    const moved = why !== 'tempo' || !this.timeline;
    this.timeline = timeline;
    if (moved) {
      // The gear stops where it is, and plays on from the new place at its next sixteenth.
      this.halt();
      this.enter(timeline.entry.time);
    }
    this.host.watch(this);
    this.flush();
  }

  stopped() {
    if (this.disposed) return;
    this.halt();
    this.disposed = true;
    this.host.unwatch(this);
    this.context.removeEventListener?.('statechange', this.clockChanged);
  }

  /** Hand over every clock that is due within the next moments. */
  flush() {
    const { timeline } = this;
    if (this.disposed || !timeline || !this.running()) return;
    const pulse = pulseSeconds(timeline);
    const outputs = this.host.outputs();
    const delays = new Map(outputs.map((out) => [out, this.host.delay?.(out) ?? 0]));
    // An output that plays earlier gets its clock as much earlier.
    const early = Math.max(0, ...[...delays.values()].map((delay) => -delay)) / 1000;
    const horizon =
      this.context.currentTime + (this.host.hidden() ? HIDDEN_AHEAD : SEND_AHEAD) + early;
    // Without an output the clocks pass unsent, and the two clocks of the browser are not read.
    if (!outputs.length && !this.playing.size) {
      this.next = Math.max(this.next, Math.floor((horizon - timeline.anchor) / pulse) + 1);
      return;
    }
    const now = this.host.now();
    const stamp = performanceTimeOf(this.context, now);
    // An output that no longer gets the clock would wait for it for ever.
    for (const out of [...this.playing]) {
      if (outputs.includes(out)) continue;
      this.tell(out, [STOP], now);
      this.playing.delete(out);
    }
    for (; timeline.anchor + this.next * pulse <= horizon; this.next++) {
      const at = Math.max(stamp(timeline.anchor + this.next * pulse), this.host.sent.until);
      const place = this.place(timeline, this.next);
      if (place >= 0 && place % PULSES_PER_SIXTEENTH === 0) {
        for (const out of outputs) {
          if (!this.playing.has(out))
            this.begin(out, place / PULSES_PER_SIXTEENTH, now, at + delays.get(out)!);
        }
      }
      for (const out of outputs) {
        const stamp = Math.max(at + delays.get(out)!, this.ticked.get(out) ?? -Infinity);
        this.ticked.set(out, stamp);
        this.send(out, [CLOCK], stamp);
      }
      this.host.sent.until = at;
    }
  }

  /** The place of a clock in the song, in clocks from its beginning */
  private place({ range, ppq }: Timeline, index: number) {
    const perTick = PULSES_PER_BEAT / ppq;
    const span = Math.round((range.end - range.start) * perTick);
    const within = range.loop && span > 0 ? ((index % span) + span) % span : index;
    return Math.round(range.start * perTick) + within;
  }

  /** Tell an output to play from a sixteenth of the song, at the clock with the stamp `at`. */
  private begin(out: MidiOut, sixteenth: number, now: number, at: number) {
    if (sixteenth === 0) this.tell(out, [START], at - BEFORE_CLOCK);
    else {
      // The gear gets its place as early as it can, since some of it takes a while to find it.
      if (sixteenth <= MAX_POSITION)
        this.tell(out, [SONG_POSITION, sixteenth & 0x7f, sixteenth >> 7], now);
      this.tell(out, [CONTINUE], at - BEFORE_CLOCK);
    }
    this.playing.add(out);
  }

  /** The first clock of a place: not before the place sounds, and after every clock that is out */
  private enter(from: number) {
    const { timeline } = this;
    if (!timeline) return;
    const pulse = pulseSeconds(timeline);
    const sent = audioTimeOf(this.context, this.host.now())(this.host.sent.until);
    const first = Math.max(from, sent + pulse / 2);
    this.next = Math.ceil((first - timeline.anchor) / pulse - 1e-6);
  }

  /** Stop the gear that plays, now. */
  private halt() {
    const now = this.host.now();
    for (const out of this.playing) this.tell(out, [STOP], now);
    this.playing.clear();
  }

  private running() {
    const { state } = this.context;
    return state === undefined || state === 'running';
  }

  // A paused audio clock stops the gear. After a resume it gets its place again and plays on.
  private clockChanged = () => {
    if (this.disposed || !this.timeline) return;
    if (!this.running()) {
      this.halt();
      return;
    }
    this.enter(this.context.currentTime);
    this.flush();
  };

  /** Send Start, Continue, Stop or the song position, after what the output was told before. */
  private tell(out: MidiOut, data: number[], stamp: number) {
    const at = Math.max(stamp, (this.told.get(out) ?? -Infinity) + APART);
    this.told.set(out, at);
    this.send(out, data, at);
  }

  private send(out: MidiOut, data: number[], stamp: number) {
    try {
      out.send(data, stamp);
    } catch {
      // The port went away.
    }
  }
}
