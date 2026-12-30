import {
  MIDI_CHANNEL_CONTROL,
  MIDI_INSTRUMENT_ID,
  MIDI_PROGRAM_ID,
} from '../../../shared/midi-instrument.js';
import { voiceHost } from '../../midi-io/studio.js';
import { MidiVoice } from '../../midi-io/voice.js';
import type { InstrumentEngine } from '../engine.js';

/**
 * MIDI, the instrument that plays external gear through the Web MIDI API. Its voice sends the
 * notes of the track to a MIDI output and makes no sound in the browser. See the README in this
 * folder.
 */
const midi: InstrumentEngine = {
  id: MIDI_INSTRUMENT_ID,
  label: 'MIDI',
  order: 90,
  params: [
    {
      id: MIDI_CHANNEL_CONTROL,
      label: 'Channel',
      group: 'Output',
      min: 1,
      max: 16,
      initial: 1,
      options: Array.from({ length: 16 }, (_, index) => String(index + 1)),
    },
  ],
  programs: [{ id: MIDI_PROGRAM_ID, name: 'External', category: 'MIDI', values: {} }],
  // Nothing runs on the audio thread, so there is nothing to load.
  load: () => Promise.resolve(),
  create: (context, values) => new MidiVoice(context, values, voiceHost),
};

export default midi;
