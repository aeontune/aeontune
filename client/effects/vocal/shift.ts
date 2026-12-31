import { nearestScaleNote } from '../../../shared/vocal.js';
import type { VocalScale } from '../../../shared/vocal.js';
import { vocalDelays } from './latency.js';
import { PitchDetector, ringFrames } from './pitch.js';

/** Seconds between the grains of a sound without a pitch, which plays as it came in */
const UNVOICED = 0.005;
/** A note is left when another one is nearer by this many semitones. */
const HOLD = 0.2;
/** The choice of the note looks past a vibrato for at most so many seconds. */
const STEADY = 0.06;
/** A voice that pauses for longer than this starts a new note. In seconds. */
const PAUSE = 0.04;
/** Semitones that a pitch is ever moved by: half of the widest gap in a scale, and some room */
const FARTHEST = 3;
/** The doubles: cents away from the voice, seconds behind it and the side that each leans to */
const DOUBLES = [
  { cents: 9, behind: 0.011, side: 1 },
  { cents: -8, behind: 0.017, side: -1 },
];

const TAPS = 16;
const PHASES = 256;
/** Windowed sinc filters that read a sound between its samples */
const between = Float32Array.from({ length: (PHASES + 1) * TAPS }, (_, index) => {
  const x = (index % TAPS) - (TAPS / 2 - 1) - Math.floor(index / TAPS) / PHASES;
  if (x === 0) return 1;
  if (Math.abs(x) >= TAPS / 2) return 0;
  return (Math.sin(Math.PI * x) / (Math.PI * x)) * Math.cos((Math.PI * x) / TAPS) ** 2;
});

const MARKS = 256;

/** Places in the incoming sound, one period apart in a voice */
class Marks {
  count = 0;
  readonly at = new Float64Array(MARKS);
  readonly period = new Float64Array(MARKS);
  /** Semitones that the pitch is moved by there */
  readonly shift = new Float64Array(MARKS);
  readonly voiced = new Uint8Array(MARKS);

  add(at: number, period: number, shift: number, voiced: boolean) {
    const place = this.count++ % MARKS;
    this.at[place] = at;
    this.period[place] = period;
    this.shift[place] = shift;
    this.voiced[place] = Number(voiced);
  }
  /** The place in the arrays of the mark that is nearest to a moment and after another one */
  nearest(moment: number, after = -Infinity) {
    let best = -1;
    for (let index = this.count - 1; index >= Math.max(0, this.count - MARKS); index--) {
      const place = index % MARKS;
      if (this.at[place] <= after) break;
      if (best >= 0 && Math.abs(this.at[place] - moment) >= Math.abs(this.at[best] - moment)) break;
      best = place;
    }
    return best;
  }
}

/** Puts the periods of a voice together again at another distance: one copy of the sound */
class Copy {
  private readonly sums: Float64Array[];
  private readonly weights: Float64Array;
  /** The middle of the last grain, and where the next one is due */
  private at = -Infinity;
  private next = 0;
  private due = 0;
  private wasVoiced = false;

  constructor(
    private readonly sound: readonly Float32Array[],
    private readonly mask: number,
    private readonly marks: Marks,
    private readonly cents = 0,
  ) {
    this.sums = sound.map(() => new Float64Array(mask + 1));
    this.weights = new Float64Array(mask + 1);
  }

  reset() {
    for (const sum of this.sums) sum.fill(0);
    this.weights.fill(0);
    this.at = -Infinity;
    this.next = this.due = 0;
    this.wasVoiced = false;
  }

  /** Lay down the grains that reach the frame that is played next. */
  advance(frame: number) {
    // A double that was off joins in where the sound is now.
    if (frame - this.next > this.mask) {
      this.next = this.due = frame;
      this.wasVoiced = false;
    }
    while (frame >= this.due) this.place(frame);
  }

  private place(frame: number) {
    const { marks } = this;
    let mark = marks.nearest(this.next);
    if (mark < 0) {
      this.due = frame + 1;
      return;
    }
    let middle = this.next;
    if (!marks.voiced[mark] || !this.wasVoiced) {
      // Outside a voice, and where one begins, the sound stays exactly where it was.
      const later = marks.nearest(this.next, this.at + 1);
      if (later >= 0) {
        mark = later;
        middle = marks.at[mark];
      }
    }
    const period = marks.period[mark];
    this.add(frame, middle, marks.at[mark], period);
    this.wasVoiced = !!marks.voiced[mark];
    this.at = middle;
    this.next =
      middle +
      (this.wasVoiced ? period * 2 ** (-(marks.shift[mark] + this.cents / 100) / 12) : period);
    this.due = Math.max(frame + 1, Math.ceil(this.next - 1.1 * period));
  }

  private add(frame: number, middle: number, source: number, half: number) {
    const { sound, sums, weights, mask } = this;
    const before = Math.min(half, middle - frame + 1);
    const moved = source - middle;
    const whole = Math.floor(moved);
    const row = Math.round((moved - whole) * PHASES) * TAPS;
    const first = Math.max(frame, Math.ceil(middle - before));
    const last = Math.floor(middle + half);
    for (let index = first; index <= last; index++) {
      const reach = index < middle ? before : half;
      const weight = 0.5 + 0.5 * Math.cos((Math.PI * (index - middle)) / reach);
      const place = index & mask;
      weights[place] += weight;
      for (let channel = 0; channel < sound.length; channel++) {
        const from = sound[channel];
        let value = 0;
        if (row === 0) value = from[(index + whole) & mask];
        else {
          const start = index + whole - (TAPS / 2 - 1);
          for (let tap = 0; tap < TAPS; tap++)
            value += from[(start + tap) & mask] * between[row + tap];
        }
        sums[channel][place] += weight * value;
      }
    }
  }

  /** The mean of the grains at a frame. It is read once, and its place is made free. */
  read(frame: number, into: Float64Array) {
    const place = frame & this.mask;
    const weight = this.weights[place];
    for (let channel = 0; channel < this.sums.length; channel++) {
      into[channel] = weight > 1e-9 ? this.sums[channel][place] / weight : 0;
      this.sums[channel][place] = 0;
    }
    this.weights[place] = 0;
  }
}

export interface ShiftSettings {
  readonly root: number;
  readonly scale: VocalScale;
  /** From 0 to 1 */
  readonly tune: number;
  /** Seconds */
  readonly speed: number;
  /** Whether the doubles are needed */
  readonly double: boolean;
}

/**
 * Moves one voice to the notes of a scale and keeps its vowels. Two periods around each place in
 * the sound are laid down again at the distance of the wanted pitch: K. Lent, "An Efficient
 * Method for Pitch Shifting Digitally Sampled Sounds", CMJ 13 (4), 1989, and E. Moulines and
 * F. Charpentier, "Pitch-synchronous waveform processing techniques for text-to-speech synthesis
 * using diphones", Speech Communication 9, 1990. Sounds without a pitch pass unchanged.
 *
 * It follows the sound frame by frame, so the size of the blocks changes nothing, and nothing in
 * it runs on a clock of its own: the same sound always gives the same samples.
 */
export class VocalShifter {
  readonly latency: number;
  /** Whether the frame that `process` wrote last came from a voice */
  readonly voiced: Uint8Array;
  private readonly detector: PitchDetector;
  private readonly sound: Float32Array[];
  private readonly middle: Float32Array[];
  private readonly mask: number;
  private readonly marks = new Marks();
  private readonly lead: Copy;
  private readonly doubles: { copy: Copy; behind: number; side: number }[];
  private readonly heard = new Float64Array(2);
  private readonly doubled = new Float64Array(1);
  private frame = 0;

  /** Readings of the detector and the correction at each */
  private readonly periods = new Float64Array(MARKS);
  private readonly shifts = new Float64Array(MARKS);
  private readings = 0;
  private nextMark = 0;
  private markPeriod = 0;
  private markVoiced = false;
  private readonly unvoiced: number;

  private shift = 0;
  private steady = NaN;
  private note = NaN;
  private silent = Infinity;
  /** Frames of digital silence so far. With more than fit in the memory it rests. */
  private quiet: number;
  private key = '';

  constructor(
    private readonly rate: number,
    block = 128,
  ) {
    this.latency = vocalDelays(rate).shift;
    this.detector = new PitchDetector(rate);
    this.unvoiced = Math.round(UNVOICED * rate);
    this.markPeriod = this.unvoiced;
    const frames = ringFrames(rate, 0.12);
    this.mask = frames - 1;
    this.quiet = frames;
    this.sound = [new Float32Array(frames), new Float32Array(frames)];
    this.middle = [new Float32Array(frames)];
    this.lead = new Copy(this.sound, this.mask, this.marks);
    this.doubles = DOUBLES.map(({ cents, behind, side }) => ({
      copy: new Copy(this.middle, this.mask, this.marks, cents),
      behind: Math.round(behind * rate),
      side,
    }));
    this.voiced = new Uint8Array(block);
  }

  /**
   * Start over after a silence. The readings and the grains then begin with the next sound, so it
   * comes out the same wherever on the clock it begins, in playback and in a file.
   */
  private reset() {
    this.detector.reset();
    this.lead.reset();
    for (const { copy } of this.doubles) copy.reset();
    for (const ring of [...this.sound, ...this.middle]) ring.fill(0);
    this.marks.count = 0;
    this.frame = this.readings = this.nextMark = 0;
    this.periods.fill(0);
    this.markPeriod = this.unvoiced;
    this.markVoiced = false;
    this.silent = Infinity;
    this.shift = 0;
    this.note = this.steady = NaN;
  }

  /** The pitch that is heard now, in semitones as MIDI counts them, or nothing */
  get pitch() {
    const period = this.readings ? this.periods[(this.readings - 1) % MARKS] : 0;
    return period ? semitones(this.rate / period) : undefined;
  }

  /**
   * @param side What the doubles add to the left and take from the right. Their sum is unchanged.
   */
  process(
    input: readonly Float32Array[],
    left: Float32Array,
    right: Float32Array,
    side: Float32Array,
    settings: ShiftSettings,
  ) {
    const key = `${settings.scale} ${settings.root}`;
    if (key !== this.key) this.note = NaN;
    this.key = key;
    const [inputLeft, inputRight = inputLeft] = input;
    const { sound, middle, mask, heard, doubled, detector } = this;
    for (let index = 0; index < left.length; index++) {
      const l = inputLeft ? inputLeft[index] : 0;
      const r = inputLeft ? inputRight[index] : 0;
      if (l || r) this.quiet = 0;
      else if (++this.quiet > mask) {
        // The first silent frame after that ends what was played, and the rest cost nothing.
        if (this.frame) this.reset();
        left[index] = right[index] = side[index] = this.voiced[index] = 0;
        continue;
      }
      const { frame } = this;
      const mono = (l + r) / 2;
      sound[0][frame & mask] = l;
      sound[1][frame & mask] = r;
      middle[0][frame & mask] = mono;
      if (detector.hear(mono)) this.listen(settings);
      this.mark();

      const played = frame - this.latency;
      this.lead.advance(played);
      this.lead.read(played, heard);
      left[index] = heard[0];
      right[index] = heard[1];
      let wide = 0;
      if (settings.double)
        for (const { copy, behind, side } of this.doubles) {
          copy.advance(played - behind);
          copy.read(played - behind, doubled);
          wide += side * doubled[0];
        }
      side[index] = wide * Math.SQRT1_2;
      const reading = this.readingAt(played);
      this.voiced[index] = Number(this.periods[reading] > 0);
      this.frame++;
    }
  }

  /** The place of the newest reading for a moment that is not after it */
  private readingAt(moment: number) {
    const { hop, delay } = this.detector;
    const index = Math.round((moment + 1 + delay) / hop) - 1;
    return Math.max(0, Math.min(this.readings - 1, index)) % MARKS;
  }

  /** Take a reading of the pitch and decide how far it is moved. */
  private listen({ root, scale, tune, speed }: ShiftSettings) {
    const period = this.detector.read();
    const seconds = this.detector.hop / this.rate;
    if (period) {
      const pitch = semitones(this.rate / period);
      if (this.silent > PAUSE) {
        this.shift = 0;
        this.note = this.steady = NaN;
      }
      this.silent = 0;
      const follow = (time: number) => (time > 0 ? 1 - Math.exp(-seconds / time) : 1);
      // An octave that is misread, or a leap, is no vibrato to look past.
      if (Number.isNaN(this.steady) || Math.abs(pitch - this.steady) > 1.5) this.steady = pitch;
      else this.steady += (pitch - this.steady) * follow(Math.min(speed, STEADY));
      const nearest = nearestScaleNote(this.steady, root, scale);
      const away = (note: number) => Math.abs(note - this.steady);
      if (!(away(this.note) - away(nearest) <= HOLD)) {
        this.note = nearest;
        // The error of the last note says nothing about this one, so a slow correction starts anew.
        this.shift = 0;
      }
      const wanted = Math.max(-FARTHEST, Math.min(FARTHEST, this.note - pitch)) * tune;
      this.shift += (wanted - this.shift) * follow(speed);
    } else this.silent += seconds;
    const place = this.readings++ % MARKS;
    this.periods[place] = period;
    this.shifts[place] = this.shift;
  }

  /** Set the marks that the sound has reached. A mark needs its whole grain and a reading. */
  private mark() {
    const { detector, marks, frame } = this;
    const wait = Math.max(this.markPeriod * 1.1 + TAPS, detector.delay + detector.hop);
    while (this.readings && this.nextMark + wait <= frame) {
      const reading = this.readingAt(this.nextMark);
      const period = this.periods[reading];
      if (period) {
        if (!this.markVoiced) this.nextMark = this.pulse(this.nextMark, period);
        marks.add(this.nextMark, period, this.shifts[reading], true);
        this.nextMark += period;
      } else {
        this.nextMark = Math.round(this.nextMark);
        marks.add(this.nextMark, this.unvoiced, 0, false);
        this.nextMark += this.unvoiced;
      }
      this.markVoiced = period > 0;
      this.markPeriod = period || this.unvoiced;
    }
  }

  /** The strongest sample within a period, where the grains of a new voice are centered */
  private pulse(around: number, period: number) {
    const [sound] = this.middle;
    const from = Math.round(around - this.unvoiced / 2);
    const to = Math.min(from + period, this.frame - period - TAPS);
    let best = Math.round(around);
    let peak = 0;
    for (let index = from; index < to; index++) {
      const value = Math.abs(sound[index & this.mask]);
      if (value > peak) {
        peak = value;
        best = index;
      }
    }
    return best;
  }
}

const semitones = (hz: number) => 69 + 12 * Math.log2(hz / 440);
