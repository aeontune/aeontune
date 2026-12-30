/** Frames that one peak of the drawn outline of a recording covers */
export const PEAK_BLOCK = 256;

/** The loudest sample of every block of a recording, over all its channels, 0 to 1 */
export function blockPeaks(
  channels: readonly ArrayLike<number>[],
  block = PEAK_BLOCK,
): Float32Array {
  const frames = channels[0]?.length ?? 0;
  const peaks = new Float32Array(Math.ceil(frames / block));
  for (const channel of channels) {
    for (let index = 0; index < peaks.length; index++) {
      const end = Math.min(frames, (index + 1) * block);
      let peak = peaks[index];
      for (let frame = index * block; frame < end; frame++) {
        const level = Math.abs(channel[frame]);
        if (level > peak) peak = level;
      }
      peaks[index] = peak;
    }
  }
  return peaks;
}

/**
 * The peaks of a stretch of an outline for a number of columns of a drawing. `from` and `to` are
 * places in the outline and may lie between two peaks or outside it, where there is no sound.
 */
export function peakColumns(
  peaks: ArrayLike<number>,
  from: number,
  to: number,
  columns: number,
): number[] {
  const result = new Array<number>(Math.max(0, columns)).fill(0);
  if (!(to > from)) return result;
  const step = (to - from) / columns;
  for (let column = 0; column < columns; column++) {
    const start = from + column * step;
    const first = Math.max(0, Math.floor(start));
    // A column always shows at least the peak that it lies in.
    const last = Math.min(peaks.length, Math.max(first + 1, Math.ceil(start + step)));
    let peak = 0;
    for (let index = first; index < last; index++) if (peaks[index] > peak) peak = peaks[index];
    result[column] = peak;
  }
  return result;
}
