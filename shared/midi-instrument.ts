import type { InstrumentPatch } from './instrument-patch.js';
import type { ProjectTrack } from './project.js';

/**
 * The MIDI instrument: a track that plays external gear through the Web MIDI API in place of a
 * sound of the browser. The project stores only its channel. The ports are devices of one
 * computer, so the browser that uses them remembers them and the project does not.
 */

/** The preset ID of a track whose instrument is MIDI */
export const MIDI_INSTRUMENT_ID = 'midi';
/** The only program of the instrument. A patch needs one. */
export const MIDI_PROGRAM_ID = 'external';
/** The control of the patch that holds the channel, from 1 to 16 */
export const MIDI_CHANNEL_CONTROL = 'channel';

export const isMidiTrack = (track: Pick<ProjectTrack, 'presetId'>) =>
  track.presetId === MIDI_INSTRUMENT_ID;

/**
 * The channel from 1 to 16 that a MIDI track sends on and listens to. A track without a saved one
 * uses its own channel, as its notes have in an exported MIDI file: 10 for drums.
 */
export function midiChannel(track: Pick<ProjectTrack, 'channel' | 'patch'>) {
  const saved = track.patch?.values[MIDI_CHANNEL_CONTROL];
  const channel = saved !== undefined && Number.isFinite(saved) ? saved : track.channel + 1;
  return Math.min(16, Math.max(1, Math.round(channel)));
}

/** The patch that saves a channel with `set-track-patch` */
export function midiPatch(channel: number): InstrumentPatch {
  if (!Number.isInteger(channel) || channel < 1 || channel > 16)
    throw new RangeError('Invalid MIDI channel');
  return { program: MIDI_PROGRAM_ID, values: { [MIDI_CHANNEL_CONTROL]: channel } };
}
