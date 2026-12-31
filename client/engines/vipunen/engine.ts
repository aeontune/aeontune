import type { InstrumentEngine } from '../engine.js';
import { loadVipunen, VipunenVoice } from './node.js';
import { VIPUNEN_AUTOMATED, VIPUNEN_PARAMS } from './params.js';
import { VIPUNEN_PROGRAMS } from './programs.js';
import { LANGUAGES, lyricPieces } from './text.js';

/**
 * Vipunen, a machine voice that speaks and sings the words of its notes through a vocoder. In
 * the Kalevala, Antero Vipunen is the giant who knows every word, and Väinämöinen goes to him
 * for the ones he lacks.
 */
const vipunen: InstrumentEngine = {
  id: 'vipunen',
  label: 'Vipunen',
  order: 45,
  params: VIPUNEN_PARAMS,
  programs: VIPUNEN_PROGRAMS,
  load: loadVipunen,
  create: (context, values) => VipunenVoice.create(context, values),
  lyrics: {
    split: (text, values) => lyricPieces(text, LANGUAGES[Math.round(values.language)] ?? 'en'),
  },
  automated: VIPUNEN_AUTOMATED,
};

export default vipunen;
