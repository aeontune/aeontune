import { LOOP_PPQ, MAX_LOOP_BEATS, MAX_LOOP_SECONDS, MAX_SLICES } from './sampler.js';
import type { SamplerSlice } from './sampler.js';

/**
 * Reads the sliced loops of ReCycle: REX2 files (.rx2), whose sound is compressed, and the older
 * .rex and .rcy files, which are AIFF files with an extra chunk. It is written from the public
 * descriptions of the format in VelociLoops (Unlicense) and schwung-rex (MIT) and contains no
 * code of the maker. See docs/adr/0011-slice-sampler.md.
 */
export interface RexLoop {
  readonly channels: Float32Array[];
  readonly sampleRate: number;
  /** The part of the sound that the loop takes */
  readonly start: number;
  readonly frames: number;
  readonly lengthTicks: number;
  readonly slices: SamplerSlice[];
  /** Slices at the end of the file that have no key left */
  readonly dropped: number;
}

const DAMAGED = 'This REX file is damaged or incomplete.';
const damaged = (): never => {
  throw new Error(DAMAGED);
};

/** A boundary as a file stores it. A length of 1 or less marks a place that may not be used. */
interface Boundary {
  start: number;
  frames: number;
  /** How strong its transient is, up to 0x7fff */
  points: number;
  muted: boolean;
  /** Placed or kept by the user, so it counts at every sensitivity */
  kept: boolean;
}

export function isRex(bytes: Uint8Array) {
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  return (tag(0) === 'CAT ' && tag(8) === 'REX2') || (tag(0) === 'FORM' && tag(8) === 'AIFF');
}

export function parseRex(bytes: Uint8Array): RexLoop {
  if (bytes.length < 12) damaged();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = tagAt(view, 0) + tagAt(view, 8);
  if (type === 'CAT REX2') return parseRex2(view, bytes);
  if (type === 'FORMAIFF') return parseAiff(view, bytes);
  throw new Error('This is not a REX file.');
}

function tagAt(view: DataView, offset: number) {
  let tag = '';
  for (let index = 0; index < 4; index++) tag += String.fromCharCode(view.getUint8(offset + index));
  return tag;
}

/** Call back for every chunk of a container, and of the CAT containers inside it. */
function eachChunk(
  view: DataView,
  start: number,
  end: number,
  visit: (tag: string, offset: number, size: number) => void,
  depth = 0,
) {
  let offset = start;
  while (offset + 8 <= end) {
    const tag = tagAt(view, offset);
    const size = view.getUint32(offset + 4);
    offset += 8;
    if (offset + size > end) damaged();
    if (tag === 'CAT ' && size >= 4) {
      if (depth > 8) damaged();
      eachChunk(view, offset + 4, offset + size, visit, depth + 1);
    } else visit(tag, offset, size);
    offset += size + (size % 2);
  }
}

function checkSound(channels: number, sampleRate: number, frames: number) {
  if (channels !== 1 && channels !== 2) damaged();
  if (sampleRate < 8000 || sampleRate > 192_000 || !frames) damaged();
  if (frames > sampleRate * MAX_LOOP_SECONDS)
    throw new Error(`Loops can be up to ${MAX_LOOP_SECONDS} seconds long.`);
}

function parseRex2(view: DataView, bytes: Uint8Array): RexLoop {
  const boundaries: Boundary[] = [];
  let global: { beats: number; tempo: number; sensitivity: number; gate: number; gain: number };
  let sound: {
    channels: number;
    bits: number;
    sampleRate: number;
    frames: number;
    start: number;
    end: number;
  };
  let data: Uint8Array | undefined;
  eachChunk(view, 12, Math.min(view.byteLength, 8 + view.getUint32(4)), (tag, at, size) => {
    if (tag === 'HEAD') {
      if (size < 6 || view.getUint32(at) !== 0x490cf18d || view.getUint8(at + 4) !== 0xbc)
        damaged();
      if (view.getUint8(at + 5) > 3) throw new Error('This REX file is of a newer version.');
    } else if (tag === 'GLOB') {
      if (size < 20) damaged();
      const numerator = view.getUint8(at + 7) || 4;
      const denominator = view.getUint8(at + 8) || 4;
      const count = view.getUint16(at + 4) * numerator + view.getUint8(at + 6);
      global = {
        beats: (count * 4) / denominator,
        sensitivity: view.getUint8(at + 9),
        gate: view.getUint16(at + 10),
        gain: view.getUint16(at + 12) / 1200,
        tempo: view.getUint32(at + 16) / 1000,
      };
    } else if (tag === 'SINF') {
      if (size < 18) damaged();
      const bits = { 3: 16, 5: 24 }[view.getUint8(at + 1)];
      if (!bits) throw new Error('This REX file has a sample format that cannot be read.');
      sound = {
        channels: view.getUint8(at),
        bits,
        sampleRate: view.getUint32(at + 2),
        frames: view.getUint32(at + 6),
        start: view.getUint32(at + 10),
        end: view.getUint32(at + 14),
      };
    } else if (tag === 'SLCE' && size >= 10) {
      if (boundaries.length >= 4096) damaged();
      const flags = size > 10 ? view.getUint8(at + 10) : 0;
      boundaries.push({
        start: view.getUint32(at),
        frames: view.getUint32(at + 4),
        points: view.getUint16(at + 8),
        muted: (flags & 3) === 1,
        kept: (flags & 7) !== 0,
      });
    } else if (tag === 'SDAT') data ??= bytes.subarray(at, at + size);
  });
  if (!global! || !sound! || !data) return damaged();
  checkSound(sound.channels, sound.sampleRate, sound.frames);
  // Every sample takes at least one bit, so a short file cannot ask for a long decode.
  if (sound.frames * sound.channels > data.length * 8) damaged();
  const channels = decodeDwop(data, sound.frames, sound.channels, sound.bits);
  amplify(channels, global.gain);

  const looped = sound.end > sound.start && sound.end <= sound.frames;
  const start = looped ? sound.start : 0;
  const end = looped ? sound.end : sound.frames;
  const visible = 0x7fff - Math.ceil((Math.min(global.sensitivity, 99) * 0x7fff) / 99);
  const used = boundaries.filter(
    (item) => item.start < end && (item.frames > 1 || item.kept || item.points > visible),
  );
  const gate = global.gate
    ? Math.max(1, Math.round((global.gate * sound.sampleRate) / 9000))
    : Infinity;
  const beats = global.beats || ((end - start) / sound.sampleRate / 60) * global.tempo;
  return loopOf(channels, sound.sampleRate, beats, start, end, used, gate);
}

/** Put slices on the boundaries. A slice ends at the next boundary, or earlier with a gate. */
function loopOf(
  channels: Float32Array[],
  sampleRate: number,
  beats: number,
  start: number,
  end: number,
  boundaries: readonly Boundary[],
  gate: number,
): RexLoop {
  const lengthTicks = loopTicks(beats);
  const sorted = [...boundaries].sort((a, b) => a.start - b.start || b.frames - a.frames);
  const unique = sorted
    .map((item) => ({ ...item, start: Math.max(start, item.start) }))
    .filter((item, index, list) => item.start !== list[index - 1]?.start);
  // The part before the first boundary is a slice too.
  if (unique[0]?.start !== start)
    unique.unshift({ start, frames: 0, points: 0, muted: false, kept: true });
  const slices = unique.map(({ start: first, frames, muted }, index): SamplerSlice => {
    const whole = (unique[index + 1]?.start ?? end) - first;
    const own = gate === Infinity ? whole : Math.min(whole, frames > 1 ? frames : gate);
    return {
      start: first,
      frames: own,
      tick: Math.min(lengthTicks - 1, Math.round(((first - start) / (end - start)) * lengthTicks)),
      ...(muted && { level: 0 }),
    };
  });
  return limited(channels, sampleRate, start, end - start, lengthTicks, slices);
}

function loopTicks(beats: number) {
  if (!(beats > 0)) damaged();
  if (beats > MAX_LOOP_BEATS)
    throw new Error(`Loops can be up to ${MAX_LOOP_BEATS / 4} bars of 4/4 long.`);
  return Math.max(1, Math.round(beats * LOOP_PPQ));
}

const limited = (
  channels: Float32Array[],
  sampleRate: number,
  start: number,
  frames: number,
  lengthTicks: number,
  slices: SamplerSlice[],
): RexLoop => ({
  channels,
  sampleRate,
  start,
  frames,
  lengthTicks,
  slices: slices.slice(0, MAX_SLICES),
  dropped: Math.max(0, slices.length - MAX_SLICES),
});

/** Apply the gain of the file as far as the sound stays within full scale. */
function amplify(channels: Float32Array[], gain: number) {
  if (!(gain > 0)) return;
  let peak = 0;
  for (const channel of channels)
    for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
  const applied = peak ? Math.min(gain, Math.max(1, 1 / peak)) : 1;
  if (applied === 1) return;
  for (const channel of channels)
    for (let frame = 0; frame < channel.length; frame++) channel[frame] *= applied;
}

/** The state of one channel of the decoder */
class DwopChannel {
  /** The sample and its first four differences, all doubled */
  private readonly d = new Int32Array(5);
  /** Running sizes of the five, which choose the one that the next code stands for */
  private readonly size = new Uint32Array(5).fill(2560);
  private span = 2;
  private bits = 0;

  /** The next sample, doubled */
  next(input: BitReader): number {
    const { d, size } = this;
    let order = 0;
    for (let index = 1; index < 5; index++) if (size[index] < size[order]) order = index;

    // A prefix of zeros counts steps, which grow four times wider after every seven.
    let step = (Math.imul(size[order], 3) + 36) >>> 7;
    let code = 0;
    let left = 7;
    while (!input.bit()) {
      code = (code + step) >>> 0;
      if (--left === 0) {
        step = (step << 2) >>> 0;
        left = 7;
      }
    }
    // The rest is a number below the step, in as few bits as its range needs.
    if (step >= this.span) {
      while (step >= this.span) {
        this.span *= 2;
        this.bits++;
      }
    } else {
      while (this.span > 1 && step < this.span / 2) {
        this.span /= 2;
        this.bits--;
      }
    }
    let rest = input.read(this.bits);
    const short = this.span - step;
    if (rest >= short) rest = rest * 2 - short + input.bit();
    code = (code + rest) >>> 0;
    const value = (code ^ -(code & 1)) | 0;

    // The code replaces the difference of its order. Those below add up, those above follow.
    const [d0, d1, d2, d3] = d;
    const old = [d0, d1, d2, d3];
    d[order] = value;
    for (let index = order - 1; index >= 0; index--) d[index] = old[index] + d[index + 1];
    for (let index = order + 1; index < 5; index++) d[index] = d[index - 1] - old[index - 1];
    for (let index = 0; index < 5; index++)
      size[index] = size[index] + (d[index] ^ (d[index] >> 31)) - (size[index] >>> 5);
    return d[0];
  }
}

class BitReader {
  private at = 0;
  constructor(private readonly data: Uint8Array) {}

  bit(): number {
    const byte = this.data[this.at >> 3];
    if (byte === undefined) return damaged();
    return (byte >> (7 - (this.at++ & 7))) & 1;
  }
  read(count: number): number {
    let value = 0;
    for (let index = 0; index < count; index++) value = value * 2 + this.bit();
    return value;
  }
}

/** Decode the sound of a REX2 file. A second channel is stored as its difference from the first. */
export function decodeDwop(
  data: Uint8Array,
  frames: number,
  channelCount: number,
  bits: number,
): Float32Array[] {
  const input = new BitReader(data);
  const scale = 1 / 2 ** (bits - 1);
  const left = new Float32Array(frames);
  const first = new DwopChannel();
  if (channelCount === 1) {
    for (let frame = 0; frame < frames; frame++) left[frame] = (first.next(input) >> 1) * scale;
    return [left];
  }
  const right = new Float32Array(frames);
  const second = new DwopChannel();
  for (let frame = 0; frame < frames; frame++) {
    const sample = first.next(input);
    left[frame] = (sample >> 1) * scale;
    right[frame] = ((sample + second.next(input)) >> 1) * scale;
  }
  return [left, right];
}

/** The 80-bit float that AIFF keeps its sample rate in */
function extended(view: DataView, offset: number) {
  const exponent = (view.getUint16(offset) & 0x7fff) - 16_383 - 31;
  return Math.round(view.getUint32(offset + 2) * 2 ** exponent);
}

function parseAiff(view: DataView, bytes: Uint8Array): RexLoop {
  let format: { channels: number; frames: number; bits: number; sampleRate: number } | undefined;
  let sound: { at: number; size: number } | undefined;
  let app: { id: string; at: number; size: number } | undefined;
  const marks = new Map<string, number>();
  eachChunk(view, 12, Math.min(view.byteLength, 8 + view.getUint32(4)), (tag, at, size) => {
    if (tag === 'COMM') {
      if (size < 18) damaged();
      format = {
        channels: view.getUint16(at),
        frames: view.getUint32(at + 2),
        bits: view.getUint16(at + 6),
        sampleRate: extended(view, at + 8),
      };
    } else if (tag === 'SSND') {
      if (size < 8) damaged();
      const skipped = 8 + view.getUint32(at);
      if (skipped > size) damaged();
      sound = { at: at + skipped, size: size - skipped };
    } else if (tag === 'MARK' && size >= 2) {
      let offset = at + 2;
      for (let count = view.getUint16(at); count > 0 && offset + 7 <= at + size; count--) {
        const length = view.getUint8(offset + 6);
        if (offset + 7 + length > at + size) break;
        const name = String.fromCharCode(...bytes.subarray(offset + 7, offset + 7 + length));
        marks.set(name, view.getUint32(offset + 2));
        // The name with the byte of its length takes an even number of bytes.
        offset += 7 + length + ((length + 1) % 2);
      }
    } else if (tag === 'APPL' && size >= 8) {
      const id = tagAt(view, at);
      if (id === 'REX ' || id === 'ReCy') app = { id, at: at + 4, size: size - 4 };
    }
  });
  if (!app) throw new Error('This AIFF file has no slices of ReCycle.');
  if (!format || !sound) return damaged();
  const { channels: count, bits, sampleRate } = format;
  if (![8, 16, 24, 32].includes(bits)) damaged();
  const width = bits / 8;
  const frames = Math.min(format.frames, Math.floor(sound.size / (width * count)) || 0);
  checkSound(count, sampleRate, frames);
  const channels = Array.from({ length: count }, () => new Float32Array(frames));
  const { at } = sound;
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < count; channel++) {
      const offset = at + (frame * count + channel) * width;
      channels[channel][frame] =
        width === 1
          ? view.getInt8(offset) / 0x80
          : width === 2
            ? view.getInt16(offset) / 0x8000
            : width === 3
              ? ((view.getInt16(offset) << 8) | view.getUint8(offset + 2)) / 0x800000
              : view.getInt32(offset) / 0x80000000;
    }
  }
  return app.id === 'REX '
    ? rexSlices(view, app, channels, sampleRate)
    : recycleSlices(view, app, channels, sampleRate, marks);
}

/** The slices of a .rex file, which knows the musical place of each */
function rexSlices(
  view: DataView,
  { at, size }: { at: number; size: number },
  channels: Float32Array[],
  sampleRate: number,
): RexLoop {
  const table = 0x3f8;
  if (size < table || view.getUint32(at) !== 0xd1d1d1da) damaged();
  // The file counts in ticks of 960 to a quarter note.
  const unit = LOOP_PPQ / 960;
  const length = view.getUint32(at + 6);
  const count = view.getUint16(at + 10);
  if (!length || !count || size < table + count * 12) damaged();
  const lengthTicks = loopTicks(length / 960);
  const slices: SamplerSlice[] = [];
  for (let index = 0; index < count; index++) {
    const entry = at + table + index * 12;
    const start = view.getUint32(entry);
    const frames = Math.min(view.getUint32(entry + 4), channels[0].length - start);
    const tick = view.getUint32(entry + 8);
    if (tick > length) damaged();
    if (frames > 0) slices.push({ start, frames, tick: Math.min(tick * unit, lengthTicks - 1) });
  }
  if (!slices.length) damaged();
  slices.sort((a, b) => a.tick - b.tick || a.start - b.start);
  return limited(channels, sampleRate, 0, channels[0].length, lengthTicks, slices);
}

/** The slices of a .rcy file, a project of ReCycle with its loop between two markers */
function recycleSlices(
  view: DataView,
  { at, size }: { at: number; size: number },
  channels: Float32Array[],
  sampleRate: number,
  marks: ReadonlyMap<string, number>,
): RexLoop {
  const table = 0xa0;
  if (size < table || view.getUint32(at) !== 0xd1daded0) damaged();
  if (!view.getUint16(at + 8)) throw new Error('This ReCycle file has no loop length.');
  const visible = 0x7fff - Math.ceil((Math.min(view.getUint16(at + 0x14), 1000) * 0x7fff) / 1000);
  const count = view.getUint16(at + 0x9e);
  if (size < table + count * 8) damaged();
  const frames = channels[0].length;
  const first = marks.get('Loop start') ?? 0;
  const start = first < frames ? first : 0;
  const last = marks.get('Loop end') ?? frames;
  const end = last > start && last <= frames ? last : frames;
  const boundaries: Boundary[] = [];
  for (let index = 0; index < count; index++) {
    const entry = at + table + index * 8;
    const flags = view.getUint8(entry);
    const points = view.getUint16(entry + 6);
    const state = flags & 0x7f;
    const place = view.getUint32(entry + 1);
    // Other than in REX2, a state of its own does not keep a boundary. Only a selection does.
    if (place >= end || !(flags & 0x80 || (state === 0 && points > visible))) continue;
    boundaries.push({ start: place, frames: 0, points, muted: state === 2, kept: true });
  }
  const [numerator, denominator, bars, rest] = [6, 7, 8, 9].map((byte) => view.getUint8(at + byte));
  const beats = ((bars * (numerator || 4) + rest) * 4) / (denominator || 4);
  return loopOf(channels, sampleRate, beats, start, end, boundaries, Infinity);
}
