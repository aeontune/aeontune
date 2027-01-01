import type { EngineValues, InstrumentEngine } from '../engine.js';
import { IlmarinenVoice, loadIlmarinen } from './node.js';
import { ILMARINEN_AUTOMATED, ILMARINEN_PARAMS } from './params.js';
import { ILMARINEN_PROGRAMS } from './programs.js';

/**
 * Mono plays one note at a time: the host ends a note where the next one starts, and a note that
 * overlaps the one before slides from it, which is how a bend is written.
 */
export const ilmarinenMonophonic = (values: EngineValues) => Math.round(values.voices) === 0;

/**
 * Ilmarinen, a machine guitar: a hard, tight, distorted guitar that is played from notes. In the
 * Kalevala, Ilmarinen is the smith who forged the Sampo, and this instrument is hammered metal.
 */
const ilmarinen: InstrumentEngine = {
  id: 'ilmarinen',
  label: 'Ilmarinen',
  order: 32,
  params: ILMARINEN_PARAMS,
  programs: ILMARINEN_PROGRAMS,
  webAssembly: true,
  load: loadIlmarinen,
  create: (context, values, bpm) => IlmarinenVoice.create(context, values, bpm),
  monophonic: ilmarinenMonophonic,
  automated: ILMARINEN_AUTOMATED,
};

export default ilmarinen;
