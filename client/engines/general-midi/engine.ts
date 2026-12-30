import { GM_ENGINE_ID } from '../../../shared/general-midi.js';
import type { InstrumentEngine } from '../engine.js';
import { GeneralMidiVoice, loadGeneralMidi } from './node.js';
import { GM_PARAMS } from './params.js';
import { GM_ENGINE_PROGRAMS } from './programs.js';

/**
 * General MIDI, a compatibility layer: the 128 programs of General MIDI Level 1 as plain
 * synthesised approximations, so that a track can name a standard sound that a MIDI file carries
 * to any other player. See the README in this folder.
 */
const generalMidi: InstrumentEngine = {
  id: GM_ENGINE_ID,
  label: 'General MIDI',
  order: 80,
  params: GM_PARAMS,
  programs: GM_ENGINE_PROGRAMS,
  load: loadGeneralMidi,
  create: (context, values) => GeneralMidiVoice.create(context, values),
};

export default generalMidi;
