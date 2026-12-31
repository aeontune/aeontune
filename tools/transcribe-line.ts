import type { Transcription } from './example-song-kit.js';
import { bandBins, eachSpectrum, Fft, logEdges, median, percentile } from './spectrum.js';
import { findPatterns, orderText, TICKS_PER_BAR } from './transcription.js';
import type { Grid, HeardNote, Unit } from './transcription.js';

/*
 * One voice to notes: a bass, a lead or the line of a TB-303. The pitch is followed every 5 ms,
 * and then every step of the grid gets a note, the note before it, or silence.
 */

/** The rate that the samples have to have */
export const LINE_RATE = 16_000;
const HOP = 80;
const HOP_SECONDS = HOP / LINE_RATE;

export interface LineOptions {
  /** The lowest and highest pitch to look for */
  low?: number;
  high?: number;
  /** Sound this far below the loud notes is silence, in dB */
  floorDb?: number;
  merge?: number;
}

export interface LineTranscription extends Transcription {
  kind: 'line';
  bpm: number;
  offsetMs: number;
  swingTicks: number;
  /** The share of the sounding time that has a clear pitch. Below 0.7 it is not one voice. */
  clear: number;
  /** Cents that the notes are above concert pitch */
  tuning: number;
  /** Every note at its place, in ticks from bar 1, as it was heard before patterns were merged */
  heard: HeardNote[];
}

interface Track {
  /** Pitch in fractions of a semitone, or 0 */
  pitch: Float32Array;
  level: Float32Array;
  /** How much of the sound is new, from 0 to about 1 */
  attack: Float32Array;
}

/**
 * The pitch by the method of YIN: the delay after which the sound looks most like itself. The
 * best path through the candidates of all frames keeps it from jumping between octaves.
 */
export function followPitch(samples: Float32Array, low: number, high: number): Track {
  const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
  const longest = Math.ceil(LINE_RATE / hz(low - 1));
  const shortest = Math.max(2, Math.floor(LINE_RATE / hz(high + 1)));
  // Two periods of the lowest note, and no less than 25 ms
  const window = Math.max(Math.round(1.6 * longest), 400);
  const size = 2 ** Math.ceil(Math.log2(window + longest + 2));
  const fft = new Fft(size);
  const frames = Math.floor(samples.length / HOP);
  const level = new Float32Array(frames);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const difference = new Float64Array(longest + 2);
  interface Candidate {
    pitch: number;
    cost: number;
    /** The cheapest way here, and where it came from */
    total: number;
    from: number;
  }
  const rows: Candidate[][] = [];
  const UNVOICED = 0.42;
  for (let frame = 0; frame < frames; frame++) {
    const from = frame * HOP - ((window + longest) >> 1);
    re.fill(0);
    im.fill(0);
    let energy = 0;
    // The window goes into the real part and the longer piece into the imaginary part.
    for (let i = 0; i < window + longest; i++) {
      const value = samples[from + i] ?? 0;
      im[i] = value;
      if (i < window) {
        re[i] = value;
        energy += value * value;
      }
    }
    level[frame] = 0;
    const row: Candidate[] = [{ pitch: 0, cost: UNVOICED, total: 0, from: -1 }];
    rows.push(row);
    if (energy / window < 1e-9) continue;
    fft.run(re, im);
    // The product of the two spectra, for the correlation of the window with the piece
    const x = new Float64Array(size);
    const y = new Float64Array(size);
    for (let k = 0; k < size; k++) {
      const j = (size - k) % size;
      const ar = (re[k] + re[j]) / 2;
      const ai = (im[k] - im[j]) / 2;
      const br = (im[k] + im[j]) / 2;
      const bi = (re[j] - re[k]) / 2;
      // conj(a) * b, and conjugated again so that the forward transform inverts it
      x[k] = ar * br + ai * bi;
      y[k] = -(ar * bi - ai * br);
    }
    fft.run(x, y);
    let moving = energy;
    let sum = 0;
    difference[0] = 1;
    for (let lag = 1; lag <= longest + 1; lag++) {
      const out = samples[from + lag - 1] ?? 0;
      const into = samples[from + lag + window - 1] ?? 0;
      moving += into * into - out * out;
      const value = Math.max(0, energy + moving - (2 * x[lag]) / size);
      sum += value;
      difference[lag] = sum ? (value * lag) / sum : 1;
    }
    const found: { lag: number; depth: number }[] = [];
    for (let lag = Math.max(2, shortest); lag <= longest; lag++) {
      const [a, b, c] = [difference[lag - 1], difference[lag], difference[lag + 1]];
      if (b > a || b >= c || b > 0.6) continue;
      const bend = a - 2 * b + c;
      const part = bend > 0 ? (0.5 * (a - c)) / bend : 0;
      found.push({ lag: lag + part, depth: Math.max(0, b - 0.25 * (a - c) * part) });
    }
    found.sort((a, b) => a.depth + a.lag / longest / 8 - (b.depth + b.lag / longest / 8));
    for (const { lag, depth } of found.slice(0, 6))
      row.push({
        pitch: 69 + 12 * Math.log2(LINE_RATE / lag / 440),
        // A period fits twice into its double, so the shorter one wins when both fit.
        cost: depth + 0.06 * Math.log2(lag / shortest) * 0.5,
        total: 0,
        from: -1,
      });
  }
  for (let frame = 0; frame < rows.length; frame++)
    for (const candidate of rows[frame]) {
      const before = rows[frame - 1];
      let best = before ? Infinity : 0;
      before?.forEach((other, index) => {
        const jump =
          !candidate.pitch !== !other.pitch
            ? 0.08
            : Math.min(0.35, 0.05 * Math.abs(candidate.pitch - other.pitch));
        if (other.total + jump < best) {
          best = other.total + jump;
          candidate.from = index;
        }
      });
      candidate.total = best + candidate.cost;
    }
  const pitch = new Float32Array(frames);
  const last = rows.at(-1) ?? [];
  let at = last.reduce((best, { total }, i) => (total < last[best].total ? i : best), 0);
  for (let frame = frames - 1; frame >= 0; frame--) {
    pitch[frame] = rows[frame][at].pitch;
    at = Math.max(0, rows[frame][at].from);
  }

  // The level over 25 ms, so that one period of a bass does not look like a tremolo
  const half = Math.round((0.0125 * LINE_RATE) / HOP);
  const energies = Float64Array.from({ length: frames }, (_, frame) => {
    let sum = 0;
    for (let i = frame * HOP; i < (frame + 1) * HOP; i++) sum += samples[i] ** 2;
    return sum / HOP;
  });
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    let count = 0;
    for (let t = Math.max(0, frame - half); t <= Math.min(frames - 1, frame + half); t++) {
      sum += energies[t];
      count++;
    }
    level[frame] = Math.sqrt(sum / count);
  }
  return { pitch, level, attack: attackOf(samples) };
}

/** The share of the sound that was not there 20 ms before, in bands of equal pitch */
function attackOf(samples: Float32Array) {
  const size = 512;
  const bins = bandBins(logEdges(60, 7500, 24), size, LINE_RATE);
  const rows: Float64Array[] = [];
  eachSpectrum(samples, samples, size, HOP, (_, power) => {
    const row = new Float64Array(24);
    for (let band = 0; band < 24; band++) {
      let sum = 0;
      for (let k = bins[band]; k < bins[band + 1]; k++) sum += power[k];
      // Between amplitude and loudness, so that the bright start of a dull note counts
      row[band] = sum ** 0.25;
    }
    rows.push(row);
  });
  const out = new Float32Array(rows.length);
  for (let t = 5; t < rows.length; t++) {
    let more = 0;
    let all = 1e-3;
    for (let band = 0; band < 24; band++) {
      more += Math.max(0, rows[t][band] - rows[t - 5][band]);
      all += rows[t][band];
    }
    out[t] = more / all;
  }
  return out;
}

/** Where the attacks are against the even and the odd steps, in steps */
function timing(attack: Float32Array, grid: Grid) {
  const step = 240 / grid.bpm / grid.steps;
  const floor = Math.max(0.12, percentile(attack, 0.9));
  return [0, 1].map((side) => {
    const found: number[] = [];
    for (let slot = side; slot < grid.bars * grid.steps; slot += 2) {
      const from = Math.round((grid.bar1 + (slot - 0.35) * step) / HOP_SECONDS);
      const to = Math.round((grid.bar1 + (slot + 0.45) * step) / HOP_SECONDS);
      let best = from;
      for (let t = from; t <= to; t++) if ((attack[t] ?? 0) > (attack[best] ?? 0)) best = t;
      if ((attack[best] ?? 0) > floor && best !== from && best !== to)
        found.push((best * HOP_SECONDS - grid.bar1) / step - slot);
    }
    return { at: found.length ? median(found) : 0, count: found.length };
  });
}

export function transcribeLine(
  samples: Float32Array,
  grid: Grid,
  { low = 28, high = 84, floorDb = 26, merge = 0.12 }: LineOptions = {},
): LineTranscription {
  const { pitch, level, attack } = followPitch(samples, low, high);
  const step = 240 / grid.bpm / grid.steps;
  const stepTicks = TICKS_PER_BAR / grid.steps;
  const loud = percentile(level, 0.9);
  const floor = Math.max(loud * 10 ** (-floorDb / 20), 1e-4);
  const [even, odd] = timing(attack, grid);
  const swings = grid.steps === 16 && odd.count > 8 && odd.count > 0.1 * even.count;
  const swing = swings ? Math.round((odd.at - even.at) * stepTicks) : 0;
  const swingTicks = Math.abs((swing / stepTicks) * step) < 0.01 ? 0 : swing;
  // The attack is the loudest about 10 ms after the note starts.
  const late = even.count ? Math.max(-0.2, Math.min(0.2, even.at)) : 0;
  const slotTime = (slot: number) =>
    grid.bar1 + (slot + late + (slot % 2 ? swingTicks / stepTicks : 0)) * step;

  const voiced: number[] = [];
  for (let t = 0; t < pitch.length; t++)
    if (pitch[t] && level[t] > floor) {
      voiced.push(pitch[t] - Math.round(pitch[t]));
    }
  // The middle of the angles, because 0.49 and -0.49 are the same tuning.
  const tuning =
    Math.atan2(
      voiced.reduce((sum, value) => sum + Math.sin(2 * Math.PI * value), 0),
      voiced.reduce((sum, value) => sum + Math.cos(2 * Math.PI * value), 0),
    ) /
    (2 * Math.PI);
  let sounding = 0;
  for (const value of level) if (value > floor) sounding++;

  interface Open extends HeardNote {
    slot: number;
    loud: number;
    end: number;
    slots: number;
  }
  const notes: Open[] = [];
  let current: Open | undefined;
  const total = grid.bars * grid.steps;
  const close = (slot: number, seconds: number) => {
    if (!current) return;
    current.end = Math.max(seconds, slotTime(current.slot) + 0.25 * step);
    current.slots = Math.max(1, slot - current.slot);
    notes.push(current);
    current = undefined;
  };
  for (let slot = 0; slot < total; slot++) {
    const start = slotTime(slot);
    const frame = (part: number) => Math.round((start + part * step) / HOP_SECONDS);
    const end = Math.round(slotTime(slot + 1) / HOP_SECONDS);
    // The note of the step: the middle pitch behind its attack and a glide into it
    const heard: number[] = [];
    let first = -1;
    let sounds = 0;
    let peak = 0;
    for (let t = frame(0.1); t < end - 1; t++) {
      if ((level[t] ?? 0) <= floor) continue;
      sounds++;
      peak = Math.max(peak, level[t]);
      if (!pitch[t]) continue;
      if (first < 0) first = t;
      if (t >= frame(0.4)) heard.push(pitch[t] - tuning);
    }
    if (heard.length < 0.12 * (end - frame(0)))
      for (let t = first; first >= 0 && t < frame(0.4); t++)
        if (pitch[t]) heard.push(pitch[t] - tuning);
    const length = end - frame(0);
    if (sounds < 0.2 * length || heard.length < 0.12 * length) {
      // The note before may ring a little into this step.
      let t = frame(0);
      while (t < end && (level[t] ?? 0) > floor && pitch[t]) t++;
      close(slot, t * HOP_SECONDS);
      continue;
    }
    // A glide that takes most of the step has its note at the end. A jump there is the next note.
    const settled = median(heard.slice(-Math.ceil(heard.length / 3)));
    const between = heard.filter(
      (value) => Math.abs(value - settled) > 0.3 && Math.abs(value - heard[0]) > 0.3,
    );
    const value = Math.round(between.length > 0.2 * heard.length ? settled : median(heard));
    let strength = 0;
    for (let t = frame(-0.18); t <= frame(0.3); t++) strength = Math.max(strength, attack[t] ?? 0);
    // How far the level falls before the step and rises behind it
    let dip = Infinity;
    for (let t = frame(-0.3); t <= frame(0.05); t++) dip = Math.min(dip, level[t] ?? 0);
    let after = 0;
    for (let t = frame(0.05); t <= frame(0.4); t++) after = Math.max(after, level[t] ?? 0);
    const rise = after / Math.max(dip, 1e-6);
    const struck = strength > 0.3 || (strength > 0.16 && rise > 1.25) || rise > 1.9;
    if (current && !struck && value === current.pitch) {
      current.loud = Math.max(current.loud, peak);
    } else {
      // Not struck and another pitch: the note before glides into this one.
      const slides = !!current && !struck && dip > floor * 1.5;
      if (current && slides) current.slide = true;
      close(slot, start);
      current = {
        slot,
        tick: 0,
        ticks: 0,
        pitch: value,
        velocity: 0,
        loud: peak,
        end: 0,
        slots: 0,
      };
    }
    // A gate that closes inside of the step
    let t = end - 1;
    while (t > frame(0.2) && (level[t] ?? 0) <= floor) t--;
    if (t < end - Math.max(3, 0.12 * length)) close(slot + 1, t * HOP_SECONDS);
  }
  close(total, slotTime(total));

  const typical = median(notes.map((note) => note.loud)) || 1;
  const heard = notes.map((note, index): HeardNote & { slot: number } => {
    const tick = Math.round(note.slot * stepTicks) + (note.slot % 2 ? swingTicks : 0);
    const next = notes[index + 1];
    const nextTick = next
      ? Math.round(next.slot * stepTicks) + (next.slot % 2 ? swingTicks : 0)
      : total * stepTicks;
    const seconds = note.end - slotTime(note.slot);
    let ticks = (seconds / step) * stepTicks;
    // A note that ends where the next one starts, or on a step, ends there exactly.
    const whole = note.slots * stepTicks;
    if (note.slide || Math.abs(ticks - whole) < 0.15 * stepTicks) ticks = whole;
    const relative = note.loud / typical;
    return {
      slot: note.slot,
      tick,
      ticks: Math.max(30, Math.min(Math.round(ticks), nextTick - tick)),
      pitch: note.pitch,
      velocity: Math.max(20, Math.min(127, Math.round(96 * relative))),
      ...(note.slide && { slide: true }),
      ...(relative > 1.4 && { accent: true }),
    };
  });

  // Bars that a note crosses belong to one unit.
  const units: Unit[] = [];
  for (let bar = 0; bar < grid.bars; bar++) {
    const inside = heard.filter(({ slot }) => Math.floor(slot / grid.steps) === bar);
    const previous = units.at(-1);
    const from = previous && (previous.bar - 1) * TICKS_PER_BAR;
    const crosses = previous?.notes.some(
      ({ tick, ticks }) => from! + tick + ticks > bar * TICKS_PER_BAR + stepTicks / 4,
    );
    const place = crosses ? previous! : { bar: bar + 1, bars: 0, notes: [] };
    if (!crosses) units.push(place);
    place.bars++;
    for (const note of inside)
      place.notes.push({ ...withoutSlot(note), tick: note.tick - (place.bar - 1) * TICKS_PER_BAR });
  }
  return {
    kind: 'line',
    bpm: grid.bpm,
    // An attack is seen about 8 ms after its note starts.
    offsetMs: even.count ? Number((late * step * 1000 - 8).toFixed(1)) : 0,
    swingTicks,
    clear: Number((voiced.length / Math.max(1, sounding)).toFixed(2)),
    tuning: Math.round(tuning * 100),
    heard: heard.map(withoutSlot),
    ...findPatterns(units, merge),
  };
}

function withoutSlot(note: HeardNote & { slot?: number }): HeardNote {
  const out = { ...note };
  delete out.slot;
  return out;
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (pitch: number) =>
  NAMES[((pitch % 12) + 12) % 12] + (Math.floor(pitch / 12) - 1);

export function lineTable(result: LineTranscription, steps = 16) {
  const { patterns, order, heard, clear, tuning, offsetMs, swingTicks } = result;
  const step = TICKS_PER_BAR / steps;
  const pitches = heard.map(({ pitch }) => pitch);
  const range = pitches.length
    ? `${noteName(Math.min(...pitches))} to ${noteName(Math.max(...pitches))}`
    : 'nothing';
  return [
    `${heard.length} notes, ${range}. Clear pitch in ${Math.round(clear * 100)} % of the sound` +
      (clear < 0.7 ? ': this may be more than one voice.' : '.'),
    `Tuning ${tuning} cents. Attacks are ${offsetMs.toFixed(0)} ms behind the grid. Swing ${swingTicks} ticks.`,
    '',
    `${patterns.length} patterns. A note is its step from 1, its name, its length in steps, ! accent, ~ slide`,
    ...patterns.map(({ name, bars, notes }) => {
      const count = order.filter(({ pattern }) => pattern === name).length;
      return (
        `${name} (${count} × ${bars} ${bars === 1 ? 'bar' : 'bars'})  ` +
        notes
          .map(({ tick, ticks, pitch, slide, accent }) => {
            const at = Math.floor((tick + step * 0.35) / step) + 1;
            return `${at}:${noteName(pitch)}/${Number((ticks / step).toFixed(1))}${accent ? '!' : ''}${slide ? '~' : ''}`;
          })
          .join(' ')
      );
    }),
    '',
    `Order: ${orderText(result)}`,
  ].join('\n');
}
