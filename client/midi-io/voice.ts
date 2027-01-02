import type { EngineNote, EngineValues, EngineVoice } from '../engines/engine.js';
import { performanceTimeOf } from './clock.js';
import type { AudioClock } from './clock.js';

/** The part of a MIDI output that a voice uses */
export interface MidiOut {
  send(data: number[], timestamp?: number): void;
}

/** What a voice needs around it: the output of its track, the time and something that wakes it */
export interface VoiceHost {
  /** The output that the track of a slot sends to now, if it has one that is connected */
  output(slot: number): MidiOut | undefined;
  /**
   * Milliseconds that the notes of a channel from 1 to 16 of an output are timed later than the
   * sound of the browser, or earlier below 0
   */
  delay?(out: MidiOut, channel: number): number;
  /** `performance.now()` */
  now(): number;
  /** Whether the page is hidden, where timers run about once a second */
  hidden(): boolean;
  /** Call `flush` of the voice every few milliseconds until it is unwatched. */
  watch(voice: Flushable): void;
  unwatch(voice: Flushable): void;
}

export interface Flushable {
  flush(): void;
}

/**
 * Seconds ahead of its time that a message is handed to the browser. A sent message cannot be
 * taken back, so this is how late a stop, a seek or an edit can still be heard on the gear. It is
 * also how long the page may stall before a note is late.
 */
export const SEND_AHEAD = 0.1;
/** The same for a hidden page, as far ahead as playback itself queues there */
export const HIDDEN_AHEAD = 1.5;
/** Seconds between the note on and the note off of the shortest note */
const SHORTEST = 0.001;
/** Notes of one pitch that start this close together are one note, queued again after an edit */
const SAME_ONSET = 0.0005;

const ALL_NOTES_OFF = 123;

interface Sent {
  readonly out: MidiOut;
  /** From 0 to 15 */
  readonly channel: number;
  /** The stamp of the note on */
  readonly at: number;
}

interface Queued {
  readonly start: number;
  end: number;
  readonly pitch: number;
  readonly velocity: number;
  /** Where the note on went. The note off follows it there, whatever the track has chosen since. */
  sent?: Sent;
  /** The note needs nothing more: its note off is sent, or it was never played. */
  done?: boolean;
}

type ClockContext = AudioClock &
  Pick<BaseAudioContext, 'createGain'> & {
    readonly state?: string;
    addEventListener?: (type: 'statechange', listener: () => void) => void;
    removeEventListener?: (type: 'statechange', listener: () => void) => void;
  };

const byte = (value: number) => Math.min(127, Math.max(0, Math.round(value)));

/**
 * The voice of a MIDI track. It takes the notes that playback gives every engine, on the audio
 * clock, and sends each as a note on and a note off to the output and channel of its track. Its
 * audio node is silent.
 *
 * It keeps every note until a short time before it is due, so that a stop, a seek or an edit can
 * still drop it. A note off always goes to the port and channel of its note on, and a pitch that
 * sounds is ended before it is struck again, so nothing is left hanging.
 */
export class MidiVoice implements EngineVoice, Flushable {
  readonly node: AudioNode;
  private notes: Queued[] = [];
  private channel = 0;
  private slot = -1;
  private muted = false;
  private disposed = false;
  private ended?: () => void;
  /** Ports and channels that got a note, for the All Notes Off of a stop */
  private readonly used = new Map<MidiOut, Set<number>>();
  /** The stamp of the last message of each pitch, so that its messages keep their order */
  private readonly last = new Float64Array(128);

  constructor(
    private readonly context: ClockContext,
    values: EngineValues,
    private readonly host: VoiceHost,
  ) {
    this.node = context.createGain();
    this.set(values);
    context.addEventListener?.('statechange', this.clockChanged);
  }

  /** `channel` from 1 to 16 and `slot`, the track that the voice plays */
  set(values: EngineValues) {
    this.channel = Math.min(15, Math.max(0, Math.round((values.channel ?? 1) - 1)));
    this.slot = values.slot ?? -1;
  }

  /** Seconds before its time at which a note is sent, after which it cannot be taken back */
  get committed() {
    const out = this.host.output(this.slot);
    // Gear that plays earlier gets its notes as much earlier.
    const early = out ? Math.max(0, -this.delayOf(out, this.channel)) / 1000 : 0;
    return (this.host.hidden() ? HIDDEN_AHEAD : SEND_AHEAD) + early;
  }

  /** The fader level of the channel. A MIDI track has no audio to fade, so 0 holds its notes back. */
  level(gain: number) {
    const muted = !(gain > 0);
    if (muted && !this.muted) this.release();
    this.muted = muted;
  }

  add(note: EngineNote) {
    if (this.disposed) return;
    const end = Math.max(note.end, note.start + SHORTEST);
    const pitch = byte(note.pitch);
    const known = this.notes.find(
      (queued) =>
        queued.sent && queued.pitch === pitch && Math.abs(queued.start - note.start) < SAME_ONSET,
    );
    if (known) {
      // Its note on is out already. A note that still sounds takes the new length.
      if (!known.done) known.end = end;
      return;
    }
    this.notes.push({ start: note.start, end, pitch, velocity: note.velocity });
    this.host.watch(this);
    this.flush();
  }

  clear() {
    this.notes = this.notes.filter(({ sent }) => sent);
    this.settle();
  }

  silence() {
    this.release();
    this.notes = [];
    this.settle();
  }

  finish(ended?: () => void) {
    this.ended = ended ?? (() => undefined);
    this.settle();
  }

  /** Its notes stay on this side, so there is nothing to wait for. */
  async synced() {}

  stop() {
    if (this.disposed) return;
    const at = this.release();
    this.notes = [];
    for (const [out, channels] of this.used)
      for (const channel of channels) this.send(out, [0xb0 | channel, ALL_NOTES_OFF, 0], at);
    this.dispose();
  }

  /** Hand over every message that is due within the next moments. */
  flush() {
    if (this.disposed || !this.running()) return;
    const now = this.host.now();
    const stamp = performanceTimeOf(this.context, now);
    const { currentTime } = this.context;
    const horizon = currentTime + this.committed;
    const due: { time: number; note: Queued; on: boolean }[] = [];
    for (const note of this.notes) {
      if (note.done) continue;
      if (!note.sent && note.start <= horizon) due.push({ time: note.start, note, on: true });
      if (note.end <= horizon) due.push({ time: note.end, note, on: false });
    }
    // A note off comes before a note on of the same moment, so a repeated pitch is struck again.
    due.sort((a, b) => a.time - b.time || Number(a.on) - Number(b.on));
    for (const { time, note, on } of due) {
      if (on) this.noteOn(note, stamp(time), currentTime);
      else
        this.noteOff(
          note,
          stamp(time) + (note.sent ? this.delayOf(note.sent.out, note.sent.channel) : 0),
        );
    }
    // A finished note is remembered until its start has passed, so it is not played twice.
    this.notes = this.notes.filter((note) => !note.done || note.start > currentTime);
    this.settle();
  }

  /** `channel` from 0 to 15 */
  private delayOf(out: MidiOut, channel: number) {
    return this.host.delay?.(out, channel + 1) ?? 0;
  }

  private running() {
    const { state } = this.context;
    return state === undefined || state === 'running';
  }

  // A paused clock holds the notes that wait. Those that sound would hang, so they end.
  private clockChanged = () => {
    if (this.disposed) return;
    if (this.running()) this.flush();
    else this.release();
  };

  private noteOn(note: Queued, stamp: number, currentTime: number) {
    const out = this.muted || note.end <= currentTime ? undefined : this.host.output(this.slot);
    if (!out) {
      note.done = true;
      return;
    }
    const { channel } = this;
    for (const other of this.notes) {
      const { sent } = other;
      if (other.done || other.pitch !== note.pitch || !sent) continue;
      if (sent.out === out && sent.channel === channel)
        this.noteOff(other, stamp + this.delayOf(out, channel));
    }
    const at = this.send(
      out,
      [0x90 | channel, note.pitch, Math.max(1, byte(note.velocity * 127))],
      stamp + this.delayOf(out, channel),
      note.pitch,
    );
    note.sent = { out, channel, at };
    const channels = this.used.get(out) ?? new Set();
    this.used.set(out, channels.add(channel));
  }

  private noteOff(note: Queued, stamp: number) {
    const { sent } = note;
    note.done = true;
    if (!sent) return stamp;
    return this.send(
      sent.out,
      [0x80 | sent.channel, note.pitch, 0],
      Math.max(stamp, sent.at),
      note.pitch,
    );
  }

  /** End every note that sounds, now. Returns the stamp of the last note off. */
  private release() {
    const now = this.host.now();
    let latest = now;
    for (const note of this.notes) {
      if (note.sent && !note.done) latest = Math.max(latest, this.noteOff(note, now));
    }
    return latest;
  }

  private send(out: MidiOut, data: number[], stamp: number, pitch?: number) {
    const at = pitch === undefined ? stamp : Math.max(stamp, this.last[pitch]);
    if (pitch !== undefined) this.last[pitch] = at;
    try {
      out.send(data, at);
    } catch {
      // The port went away. The gear ends its own notes when it loses the connection.
    }
    return at;
  }

  /** Stop being woken when nothing waits, and end a voice that was asked to finish. */
  private settle() {
    if (this.disposed) return;
    const waiting = this.notes.some(({ done }) => !done);
    if (waiting) return;
    if (this.ended) {
      const { ended } = this;
      this.dispose();
      ended();
    } else this.host.unwatch(this);
  }

  private dispose() {
    this.disposed = true;
    this.notes = [];
    this.host.unwatch(this);
    this.context.removeEventListener?.('statechange', this.clockChanged);
  }
}

/** Wakes voices every few milliseconds while they hold notes, and at once when the page is hidden */
export class VoicePump {
  private readonly voices = new Set<Flushable>();
  private timer?: ReturnType<typeof setInterval>;

  /** Milliseconds between two rounds. The stamps of the messages give the timing, not this. */
  constructor(private readonly interval = 25) {}

  watch(voice: Flushable) {
    this.voices.add(voice);
    if (this.timer !== undefined) return;
    this.timer = setInterval(this.round, this.interval);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.round);
  }

  unwatch(voice: Flushable) {
    this.voices.delete(voice);
    if (this.voices.size || this.timer === undefined) return;
    clearInterval(this.timer);
    this.timer = undefined;
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.round);
  }

  private round = () => {
    for (const voice of [...this.voices]) voice.flush();
  };
}
