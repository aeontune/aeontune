import type { TrackFilter } from '../shared/project.js';

const MIN_CUTOFF_HZ = 80;
const MAX_CUTOFF_HZ = 20_000;
export const MAX_RESONANCE_DB = 18;

export function filterFrequency(value: number, limit = MAX_CUTOFF_HZ) {
  return MIN_CUTOFF_HZ * (Math.min(MAX_CUTOFF_HZ, limit) / MIN_CUTOFF_HZ) ** value;
}

export function formatCutoff(value: number) {
  const hz = filterFrequency(value);
  return hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(1)} kHz`;
}

export function formatResonance(value: number) {
  return `${(value * MAX_RESONANCE_DB).toFixed(1)} dB`;
}

/** The cutoff that lets everything through */
export function openCutoff(mode: TrackFilter['mode']) {
  return mode === 'highpass' ? 0 : 1;
}

/** Change the mode. An open filter stays open instead of silencing the channel. */
export function withMode(filter: TrackFilter, mode: TrackFilter['mode']): TrackFilter {
  const open = filter.cutoff === openCutoff(filter.mode);
  return { ...filter, mode, cutoff: open ? openCutoff(mode) : filter.cutoff };
}
