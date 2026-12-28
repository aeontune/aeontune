import type { Brief } from '../../shared/music.js';

/** Stable inputs for DAW acceptance (#2) and listening reviews (#4). */
export const REFERENCE_BRIEFS: Record<string, Brief> = {
  'progressive-house': {
    title: 'Afterglow',
    genre: 'Progressive House',
    bpm: 124,
    root: 5,
    mode: 'minor',
    barsPerSection: 8,
    chordDegrees: [0, 5, 2, 6],
    motifDegrees: [0, 2, 4, 2, 3, 4, 6, 4],
    seed: 42,
  },
  'melodic-house-techno': {
    title: 'Undertow',
    genre: 'Melodic House & Techno',
    bpm: 123,
    root: 9,
    mode: 'minor',
    barsPerSection: 8,
    chordDegrees: [0, 3, 5, 4],
    motifDegrees: [0, 4, 2, 6, 4, 2, 1, 2],
    seed: 7,
  },
  trance: {
    title: 'Skyline',
    genre: 'Trance',
    bpm: 138,
    root: 2,
    mode: 'minor',
    barsPerSection: 8,
    chordDegrees: [0, 5, 6, 4],
    motifDegrees: [4, 2, 0, 2, 4, 6, 4, 2],
    seed: 2024,
  },
};
