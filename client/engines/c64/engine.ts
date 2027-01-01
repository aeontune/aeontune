import type { EngineValues, InstrumentEngine } from '../engine.js';
import { C64Voice, loadC64 } from './node.js';
import { C64_PARAMS, MODE_LEGATO } from './params.js';
import { C64_PROGRAMS } from './programs.js';

/**
 * Mono and Legato play one note at a time and glide between notes that overlap. Poly and the
 * arpeggios take the notes as they are written: the arpeggio of a chord is played by the
 * instrument itself, on its frame clock, which is far faster than the note grid of the host.
 */
export const c64Monophonic = (values: EngineValues) => Math.round(values.mode) <= MODE_LEGATO;

/**
 * Ahjo Kantele, the SID sound chip of the Commodore 64 with the tricks of the music routines that
 * played it: three oscillators, one filter, wave tables and everything in steps of a frame.
 */
const c64: InstrumentEngine = {
  id: 'c64',
  label: 'Ahjo Kantele',
  order: 35,
  params: C64_PARAMS,
  programs: C64_PROGRAMS,
  webAssembly: true,
  load: loadC64,
  create: (context, values, bpm) => C64Voice.create(context, values, bpm),
  monophonic: c64Monophonic,
};

export default c64;
