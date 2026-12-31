import type { InstrumentEngine } from '../engine.js';
import { LANGUAGES, lyricPieces } from '../vipunen/text.js';
import { IlmatarVoice, loadIlmatar } from './node.js';
import { ILMATAR_AUTOMATED, ILMATAR_PARAMS } from './params.js';
import { ILMATAR_PROGRAMS } from './programs.js';

/**
 * Ilmatar, a voice that hums and sings the words of its notes. In the Kalevala, Ilmatar is the
 * maiden of the air, who came down to the sea and shaped the world, and this voice is made of air
 * and of the shape around it. Vipunen speaks like a machine, and Ilmatar sings.
 */
const ilmatar: InstrumentEngine = {
  id: 'ilmatar',
  label: 'Ilmatar',
  order: 46,
  params: ILMATAR_PARAMS,
  programs: ILMATAR_PROGRAMS,
  load: loadIlmatar,
  create: (context, values) => IlmatarVoice.create(context, values),
  lyrics: {
    split: (text, values) => lyricPieces(text, LANGUAGES[Math.round(values.language)] ?? 'en'),
  },
  automated: ILMATAR_AUTOMATED,
};

export default ilmatar;
