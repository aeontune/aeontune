import { describe, expect, it } from 'vitest';
import { DEFAULT_TRACK_FILTER } from '../shared/project.js';
import { formatCutoff, formatResonance, withMode } from './filter-values.js';

describe('filter knob values', () => {
  it('shows the cutoff in Hz or kHz and the resonance in dB', () => {
    expect([0, 0.5, 1].map(formatCutoff)).toEqual(['80 Hz', '1.3 kHz', '20.0 kHz']);
    expect([0, 0.5, 1].map(formatResonance)).toEqual(['0.0 dB', '9.0 dB', '18.0 dB']);
  });

  it('keeps an open filter open when the mode changes', () => {
    const highpass = withMode(DEFAULT_TRACK_FILTER, 'highpass');
    expect(highpass).toMatchObject({ mode: 'highpass', cutoff: 0 });
    expect(withMode(highpass, 'lowpass')).toEqual(DEFAULT_TRACK_FILTER);
    expect(withMode({ ...DEFAULT_TRACK_FILTER, cutoff: 0.4 }, 'highpass').cutoff).toBe(0.4);
  });
});
