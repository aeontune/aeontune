import type { InstrumentEngine } from '../engine.js';
import { loadTurso, TursoVoice } from './node.js';
import { TURSO_AUTOMATED, TURSO_LANES, TURSO_PARAMS } from './params.js';
import { TURSO_PROGRAMS } from './programs.js';

/**
 * Turso, a rhythm bass: a sub, a body and an attack in one instrument, played by the length, the
 * velocity and the accents of its notes. In the Kalevala, Turso is the giant who rises from the
 * sea, and this instrument is the floor of a song. It always plays one note at a time: the host
 * ends a note where the next one starts, and a note that overlaps the one before slides from it.
 */
const turso: InstrumentEngine = {
  id: 'turso',
  label: 'Turso',
  order: 25,
  params: TURSO_PARAMS,
  programs: TURSO_PROGRAMS,
  load: loadTurso,
  create: (context, values, bpm) => TursoVoice.create(context, values, bpm),
  monophonic: () => true,
  lanes: TURSO_LANES,
  automated: TURSO_AUTOMATED,
};

export default turso;
