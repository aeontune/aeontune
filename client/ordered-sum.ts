/** Where a sound plays into, given the times of the audio clock between which it is heard */
export type SumInput = (from?: number, until?: number) => AudioNode;

/** Every sound plays straight into the node, and the browser adds them in any order. */
export const anyOrder =
  (node: AudioNode): SumInput =>
  () =>
    node;

/** Seconds that a filter behind a sound may ring on */
const RING_SECONDS = 0.25;

/**
 * Add sounds in the same order every time. A browser may add the inputs of a node in any order,
 * and with more than two of them the rounding depends on it: two renders then differ in the last
 * bits, and a limiter behind them can make more of that. So no more than two sounds meet in one
 * node here. The sounds that overlap play into a row of gains, each of which plays into the one
 * before it, and sounds that follow each other share one.
 */
export function inOrder(context: BaseAudioContext, node: AudioNode): SumInput {
  const row: { gain: GainNode; free: number }[] = [];
  return (from = 0, until = Infinity) => {
    let place = row.find(({ free }) => free <= from);
    if (!place) {
      const gain = context.createGain();
      gain.connect(row.at(-1)?.gain ?? node);
      place = { gain, free: 0 };
      row.push(place);
    }
    place.free = until + RING_SECONDS;
    return place.gain;
  };
}
