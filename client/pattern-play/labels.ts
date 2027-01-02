/** How the launch grid names slots, lengths and places. A beat is a quarter note. */

/** The name of the pattern with a number, or of the silent slot */
export const slotName = (number: number | undefined) =>
  number === undefined ? 'Empty' : `Pattern ${number}`;

const counted = (count: number, name: string) => `${count} ${name}${count === 1 ? '' : 's'}`;

/** The length of a pattern in bars, or in steps where it ends inside a bar */
export function lengthLabel(ticks: number, ppq: number) {
  const bars = ticks / (ppq * 4);
  if (Number.isInteger(bars)) return counted(bars, 'bar');
  return counted(Number((ticks / (ppq / 4)).toFixed(2)), 'step');
}

/** The bar of the cycle that plays, or its beat where the pattern is no longer than a bar */
export function placeLabel(
  { position, length }: { position: number; length: number },
  ppq: number,
) {
  const unit = length > ppq * 4 ? ppq * 4 : ppq;
  return `${Math.floor(position / unit) + 1}/${Math.ceil(length / unit)}`;
}

/** The time to a switch in whole beats, which is never shown as none */
export const beatsLabel = (ticks: number, ppq: number) =>
  counted(Math.max(1, Math.ceil(ticks / ppq)), 'beat');
