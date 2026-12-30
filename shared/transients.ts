/** Seconds between two looks at the level */
const HOP_SECONDS = 0.0015;
/** Seconds before a moment that its level is compared to */
const PAST_SECONDS = 0.03;
/** Two slices start at least this far apart */
const GAP_SECONDS = 0.045;
/** A rise from below this level, 60 dB under the loudest, is noise and not a hit */
const FLOOR = 1e-6;

/**
 * The frames where the hits of a loop start. A hit is a fast rise of the level, measured on the
 * difference of neighbouring samples, which hears a hi-hat over a long bass note. A sensitivity
 * of 0 finds only the start, and 1 finds rises of about 2 dB.
 */
export function transients(
  channels: readonly ArrayLike<number>[],
  sampleRate: number,
  sensitivity: number,
): number[] {
  const frames = channels[0]?.length ?? 0;
  const hop = Math.max(1, Math.round(HOP_SECONDS * sampleRate));
  const count = Math.floor(frames / hop);
  if (sensitivity <= 0 || count < 3) return [0];
  const levels = new Float64Array(count);
  let loudest = 0;
  for (let index = 0; index < count; index++) {
    let energy = 0;
    for (const channel of channels) {
      for (let frame = Math.max(1, index * hop); frame < (index + 1) * hop; frame++) {
        const step = channel[frame] - channel[frame - 1];
        // A little of the sample itself keeps a deep kick drum audible.
        energy += step * step + 0.001 * channel[frame] * channel[frame];
      }
    }
    levels[index] = energy;
    loudest = Math.max(loudest, energy);
  }
  if (!loudest) return [0];

  const past = Math.max(1, Math.round(PAST_SECONDS / HOP_SECONDS));
  const rises = new Float64Array(count);
  let sum = 0;
  for (let index = 0; index < count; index++) {
    // The level of the next hop too, because a hit may start late in its own.
    const now = Math.max(levels[index], levels[index + 1] ?? 0);
    const before = sum / Math.min(past, Math.max(1, index));
    const floor = loudest * FLOOR;
    rises[index] = 10 * Math.log10((now + floor) / (before + floor));
    // A weak rise in a quiet place counts less than the same rise of a loud hit.
    rises[index] *= Math.min(1, Math.max(0, 1 + Math.log10(now / loudest + 1e-12) / 5));
    sum += levels[index];
    if (index >= past) sum -= levels[index - past];
  }

  const threshold = 2 + 22 * (1 - Math.min(1, sensitivity)) ** 1.5;
  const gap = Math.round(GAP_SECONDS / HOP_SECONDS);
  const starts = [0];
  let last = 0;
  for (let index = 1; index < count; index++) {
    if (rises[index] < threshold || index - last < gap) continue;
    // The strongest rise of the next few hops is the hit.
    let hit = index;
    for (let next = index + 1; next < Math.min(count, index + 4); next++)
      if (rises[next] > rises[hit]) hit = next;
    last = hit;
    starts.push(attack(channels, hit * hop, hop));
  }
  return starts;
}

/** The first frame around a hit where the sound leaves the level that it had before */
function attack(channels: readonly ArrayLike<number>[], around: number, hop: number) {
  const from = Math.max(0, around - hop);
  const to = Math.min(channels[0].length, around + 2 * hop);
  const level = (frame: number) =>
    Math.max(...channels.map((channel) => Math.abs(channel[frame] - (channel[frame - 1] ?? 0))));
  let peak = 0;
  for (let frame = from; frame < to; frame++) peak = Math.max(peak, level(frame));
  for (let frame = from; frame < to; frame++) if (level(frame) >= peak * 0.2) return frame;
  return around;
}
