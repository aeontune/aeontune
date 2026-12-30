/**
 * Builds small REX files for tests, so that no loop of anyone else is in the repository. The
 * encoder is the decoder of `rex.ts` turned around: it keeps the same state and searches the code
 * that gives the wanted sample.
 */
class BitWriter {
  readonly bytes: number[] = [];
  private used = 8;
  bit(bit: number) {
    if (this.used === 8) {
      this.bytes.push(0);
      this.used = 0;
    }
    this.bytes[this.bytes.length - 1] |= bit << (7 - this.used++);
  }
  write(value: number, count: number) {
    for (let bit = count - 1; bit >= 0; bit--) this.bit(Math.floor(value / 2 ** bit) % 2);
  }
}

class Encoder {
  private d = [0, 0, 0, 0, 0];
  private size = [2560, 2560, 2560, 2560, 2560];
  private span = 2;
  private bits = 0;

  write(out: BitWriter, doubled: number) {
    const order = this.size.indexOf(Math.min(...this.size));
    const next = [doubled];
    for (let index = 1; index < 5; index++) next.push(next[index - 1] - this.d[index - 1]);
    const value = next[order];
    let code = value >= 0 ? value : -value - 1;
    let step = (this.size[order] * 3 + 36) >>> 7;
    let left = 7;
    while (code >= step) {
      out.bit(0);
      code -= step;
      if (--left === 0) {
        step *= 4;
        left = 7;
      }
    }
    out.bit(1);
    for (; step >= this.span; this.bits++) this.span *= 2;
    for (; this.span > 1 && step < this.span / 2; this.bits--) this.span /= 2;
    const short = this.span - step;
    if (code < short) out.write(code, Math.max(0, this.bits));
    else {
      out.write((code + short) >> 1, Math.max(0, this.bits));
      out.bit((code + short) & 1);
    }
    this.d = next;
    this.size = this.size.map(
      (size, index) => size + (next[index] ^ (next[index] >> 31)) - (size >>> 5),
    );
  }
}

/** Compress whole-number samples as the SDAT chunk of a REX2 file holds them. */
export function encodeDwop(channels: readonly (readonly number[])[]): Uint8Array {
  const out = new BitWriter();
  const left = new Encoder();
  const right = new Encoder();
  channels[0].forEach((sample, frame) => {
    left.write(out, sample * 2);
    if (channels[1]) right.write(out, (channels[1][frame] - sample) * 2);
  });
  while (out.bytes.length % 4) out.bytes.push(0);
  return Uint8Array.from(out.bytes);
}

const u8 = (value: number) => [value & 255];
const u16 = (value: number) => [(value >> 8) & 255, value & 255];
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value & 0xffff)];
const text = (value: string) => [...value].map((letter) => letter.charCodeAt(0));

function chunk(tag: string, body: readonly number[]) {
  return [...text(tag), ...u32(body.length), ...body, ...(body.length % 2 ? [0] : [])];
}

export interface Rx2Options {
  channels: readonly (readonly number[])[];
  sampleRate?: number;
  bits?: 16 | 24;
  bars?: number;
  beats?: number;
  meter?: [number, number];
  sensitivity?: number;
  gate?: number;
  gain?: number;
  loop?: [number, number];
  slices: readonly { start: number; frames: number; points?: number; flags?: number }[];
}

export function rx2File({
  channels,
  sampleRate = 44_100,
  bits = 16,
  bars = 1,
  beats = 0,
  meter = [4, 4],
  sensitivity = 0,
  gate = 0,
  gain = 1200,
  loop = [0, channels[0].length],
  slices,
}: Rx2Options): Uint8Array {
  const body = [
    ...text('REX2'),
    ...chunk('HEAD', [0x49, 0x0c, 0xf1, 0x8d, 0xbc, 2, ...new Array<number>(23).fill(0)]),
    ...chunk('GLOB', [
      ...u32(slices.length),
      ...u16(bars),
      ...u8(beats),
      ...meter,
      ...u8(sensitivity),
      ...u16(gate),
      ...u16(gain),
      ...u16(1),
      ...u32(120_000),
      1,
      0,
    ]),
    ...chunk('CAT ', [
      ...text('SLCL'),
      ...slices.flatMap(({ start, frames, points = 0x7fff, flags = 0 }) =>
        chunk('SLCE', [...u32(start), ...u32(frames), ...u16(points), ...u8(flags)]),
      ),
    ]),
    ...chunk('SINF', [
      channels.length,
      bits === 16 ? 3 : 5,
      ...u32(sampleRate),
      ...u32(channels[0].length),
      ...u32(loop[0]),
      ...u32(loop[1]),
    ]),
    ...chunk('SDAT', [...encodeDwop(channels)]),
  ];
  return Uint8Array.from([...text('CAT '), ...u32(body.length), ...body]);
}

/** An AIFF file at 44.1 kHz with 16 bits in mono, and a chunk of ReCycle */
export function aiffFile(
  samples: readonly number[],
  app: readonly number[],
  marks: Readonly<Record<string, number>> = {},
): Uint8Array {
  const body = [
    ...text('AIFF'),
    ...chunk('COMM', [
      ...u16(1),
      ...u32(samples.length),
      ...u16(16),
      ...[0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0],
    ]),
    ...chunk('MARK', [
      ...u16(Object.keys(marks).length),
      ...Object.entries(marks).flatMap(([name, place], index) => [
        ...u16(index + 1),
        ...u32(place),
        name.length,
        ...text(name),
        ...(name.length % 2 ? [] : [0]),
      ]),
    ]),
    ...(app.length ? chunk('APPL', app) : []),
    ...chunk('SSND', [...u32(0), ...u32(0), ...samples.flatMap(u16)]),
  ];
  return Uint8Array.from([...text('FORM'), ...u32(body.length), ...body]);
}

/** The chunk of a .rex file. Its ticks count 960 to a quarter note. */
export function rexApp(
  length: number,
  slices: readonly [start: number, frames: number, tick: number][],
) {
  const head = [...u32(0xd1d1d1da), ...u16(0x100), ...u32(length), ...u16(slices.length)];
  return [
    ...text('REX '),
    ...head,
    ...new Array<number>(0x3f8 - head.length).fill(0),
    ...slices.flatMap(([start, frames, tick]) => [...u32(start), ...u32(frames), ...u32(tick)]),
  ];
}

/** The chunk of a .rcy file */
export function rcyApp(
  bars: number,
  sensitivity: number,
  slices: readonly { start: number; points: number; flags?: number }[],
) {
  const app = new Array<number>(0xa0).fill(0);
  app.splice(0, 14, ...u32(0xd1daded0), 1, 0, 4, 4, bars, 0, ...u32(120_000));
  app.splice(0x14, 2, ...u16(sensitivity));
  app.splice(0x9e, 2, ...u16(slices.length));
  return [
    ...text('ReCy'),
    ...app,
    ...slices.flatMap(({ start, points, flags = 0 }) => [flags, ...u32(start), 0, ...u16(points)]),
  ];
}
