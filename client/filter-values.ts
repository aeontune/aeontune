export const MIN_CUTOFF_HZ = 80;
export const MAX_CUTOFF_HZ = 20_000;
export const MAX_RESONANCE_DB = 18;

export function filterFrequency(value: number, limit = MAX_CUTOFF_HZ) {
  return MIN_CUTOFF_HZ * (Math.min(MAX_CUTOFF_HZ, limit) / MIN_CUTOFF_HZ) ** value;
}

export function cutoffPosition(hz: number) {
  return Math.log(hz / MIN_CUTOFF_HZ) / Math.log(MAX_CUTOFF_HZ / MIN_CUTOFF_HZ);
}
