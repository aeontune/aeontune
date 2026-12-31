import type { EngineProgram } from '../engine.js';

/*
 * The programs set the machine that speaks, not what it says: the words are on the notes. One
 * note at full velocity peaks between -8 and -17 dBFS in each of them. Only Clear lead trims
 * `level`: its compressor leaves room under the peaks, and the voice takes it.
 */

const SAW = 0;
const PULSE = 1;
const BANDS = { 8: 0, 12: 1, 16: 2, 24: 3 };

const program = (
  id: string,
  name: string,
  category: string,
  values: Record<string, number>,
): EngineProgram => ({ id, name, category, values });

export const VIPUNEN_PROGRAMS: readonly EngineProgram[] = [
  program('speaking-machine', 'Speaking machine', 'Robot', { wave: SAW }),
  program('old-computer', 'Old computer', 'Robot', {
    wave: PULSE,
    bands: BANDS[8],
    detune: 0,
    vibrato: 0,
    response: 0.15,
    spread: 0,
    sibilance: 0.4,
  }),
  program('deep-machine', 'Deep machine', 'Robot', {
    octave: -1,
    formant: -4,
    detune: 0.2,
    vibrato: 0.05,
    response: 0.4,
  }),
  program('small-machine', 'Small machine', 'Robot', {
    wave: PULSE,
    octave: 1,
    formant: 5,
    bands: BANDS[12],
    detune: 0.1,
    response: 0.25,
  }),
  program('radio-voice', 'Radio voice', 'Robot', {
    bands: BANDS[12],
    speech: 0.5,
    detune: 0.15,
    vibrato: 0,
    spread: 0.2,
  }),
  program('machine-choir', 'Machine choir', 'Choir', {
    bands: BANDS[24],
    detune: 0.6,
    vibrato: 0.3,
    response: 0.55,
    spread: 0.8,
    attack: 0.5,
    release: 0.65,
  }),
  program('glass-choir', 'Glass choir', 'Choir', {
    wave: PULSE,
    bands: BANDS[24],
    formant: 3,
    detune: 0.45,
    vibrato: 0.2,
    response: 0.5,
    spread: 1,
    attack: 0.45,
    release: 0.7,
  }),
  program('whisper', 'Whisper', 'Effect', {
    noise: 1,
    bands: BANDS[24],
    response: 0.3,
    spread: 0.6,
    vibrato: 0,
  }),
  program('slow-tongue', 'Slow tongue', 'Effect', {
    speed: 0.6,
    response: 0.8,
    detune: 0.4,
    release: 0.6,
  }),
  program('clear-lead', 'Clear lead', 'Lead', {
    triangle: 0.2,
    pink: 0.35,
    detune: 0.15,
    vibrato: 0.1,
    sibilance: 1,
    bands: BANDS[24],
    response: 0.15,
    spread: 0.15,
    compress: 0.7,
    level: 4,
  }),
  program('warm-lead', 'Warm lead', 'Lead', {
    triangle: 0.8,
    pink: 0.1,
    detune: 0.15,
    response: 0.3,
    spread: 0.2,
    compress: 0.5,
  }),
  program('air-choir', 'Air choir', 'Choir', {
    triangle: 0.4,
    pink: 0.7,
    detune: 0.5,
    vibrato: 0.25,
    bands: BANDS[24],
    response: 0.5,
    spread: 0.9,
    attack: 0.45,
    release: 0.65,
    compress: 0.25,
  }),
];
