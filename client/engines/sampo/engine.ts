import { SAMPLER_ID } from '../../../shared/sampler.js';
import type { InstrumentEngine } from '../engine.js';
import { loadSampo, SampoVoice } from './node.js';
import { SAMPO_PARAMS } from './params.js';
import { SAMPO_PROGRAMS } from './programs.js';

/**
 * Sampo, a sampler that plays a loop in slices. The name is the mill of the Kalevala that grinds
 * out riches from nothing. See the README in this folder.
 */
const sampo: InstrumentEngine = {
  id: SAMPLER_ID,
  label: 'Sampo',
  order: 40,
  params: SAMPO_PARAMS,
  programs: SAMPO_PROGRAMS,
  load: loadSampo,
  create: (context, values) => SampoVoice.create(context, values),
};

export default sampo;
