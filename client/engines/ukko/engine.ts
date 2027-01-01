import type { InstrumentEngine } from '../engine.js';
import { ukkoArpeggio } from './arpeggio.js';
import { loadUkko, UkkoVoice } from './node.js';
import { MODE_POLY, UKKO_AUTOMATED, UKKO_PARAMS } from './params.js';
import { UKKO_PROGRAMS } from './programs.js';

/**
 * Ukko, a wavetable synth for wobble basses and for the risers, falls and hits of a build-up.
 * See the README in this folder.
 */
const ukko: InstrumentEngine = {
  id: 'ukko',
  label: 'Ukko',
  order: 20,
  params: UKKO_PARAMS,
  programs: UKKO_PROGRAMS,
  automated: UKKO_AUTOMATED,
  webAssembly: true,
  load: loadUkko,
  create: (context, values, bpm) => UkkoVoice.create(context, values, bpm),
  arpeggio: ukkoArpeggio,
  // In the Legato and Mono modes an overlapping note ends the one before it and glides.
  monophonic: (values) => Math.round(values.mode ?? 0) !== MODE_POLY,
};

export default ukko;
