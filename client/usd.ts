/** Show millionths of a US dollar. Costs are rounded up, so a small cost never looks free. */
export function usd(micros: number) {
  return `$${(Math.ceil(micros / 10_000) / 100).toFixed(2)}`;
}
