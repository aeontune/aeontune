/**
 * The sound set of General MIDI Level 1: 128 programs in 16 families of eight, and the percussion
 * map of channel 10. The General MIDI instrument of the studio builds its programs from this
 * table, and MIDI export reads the program of a track from it.
 *
 * Numbers here are the ones in the MIDI bytes: programs run from 0 to 127 and channels from 0 to
 * 15. Lists of General MIDI sounds for people count both from 1, which is why the ID of a program
 * carries its number from 001 to 128.
 */

/** The `presetId` of a track that plays the General MIDI instrument */
export const GM_ENGINE_ID = 'general-midi';
/** The `presetId` of a drum track that plays the General MIDI percussion map */
export const GM_KIT_ID = 'gm';
/** Channel 10, which General MIDI keeps for percussion */
export const GM_DRUM_CHANNEL = 9;
export const GM_PROGRAM_COUNT = 128;

export const GM_FAMILIES = [
  'Piano',
  'Chromatic Percussion',
  'Organ',
  'Guitar',
  'Bass',
  'Strings',
  'Ensemble',
  'Brass',
  'Reed',
  'Pipe',
  'Synth Lead',
  'Synth Pad',
  'Synth Effects',
  'Ethnic',
  'Percussive',
  'Sound Effects',
] as const;
export type GmFamily = (typeof GM_FAMILIES)[number];

/** The names of the programs in order, eight to a family */
export const GM_PROGRAM_NAMES = [
  'Acoustic Grand Piano',
  'Bright Acoustic Piano',
  'Electric Grand Piano',
  'Honky-tonk Piano',
  'Electric Piano 1',
  'Electric Piano 2',
  'Harpsichord',
  'Clavi',

  'Celesta',
  'Glockenspiel',
  'Music Box',
  'Vibraphone',
  'Marimba',
  'Xylophone',
  'Tubular Bells',
  'Dulcimer',

  'Drawbar Organ',
  'Percussive Organ',
  'Rock Organ',
  'Church Organ',
  'Reed Organ',
  'Accordion',
  'Harmonica',
  'Tango Accordion',

  'Acoustic Guitar (nylon)',
  'Acoustic Guitar (steel)',
  'Electric Guitar (jazz)',
  'Electric Guitar (clean)',
  'Electric Guitar (muted)',
  'Overdriven Guitar',
  'Distortion Guitar',
  'Guitar Harmonics',

  'Acoustic Bass',
  'Electric Bass (finger)',
  'Electric Bass (pick)',
  'Fretless Bass',
  'Slap Bass 1',
  'Slap Bass 2',
  'Synth Bass 1',
  'Synth Bass 2',

  'Violin',
  'Viola',
  'Cello',
  'Contrabass',
  'Tremolo Strings',
  'Pizzicato Strings',
  'Orchestral Harp',
  'Timpani',

  'String Ensemble 1',
  'String Ensemble 2',
  'Synth Strings 1',
  'Synth Strings 2',
  'Choir Aahs',
  'Voice Oohs',
  'Synth Voice',
  'Orchestra Hit',

  'Trumpet',
  'Trombone',
  'Tuba',
  'Muted Trumpet',
  'French Horn',
  'Brass Section',
  'Synth Brass 1',
  'Synth Brass 2',

  'Soprano Sax',
  'Alto Sax',
  'Tenor Sax',
  'Baritone Sax',
  'Oboe',
  'English Horn',
  'Bassoon',
  'Clarinet',

  'Piccolo',
  'Flute',
  'Recorder',
  'Pan Flute',
  'Blown Bottle',
  'Shakuhachi',
  'Whistle',
  'Ocarina',

  'Lead 1 (square)',
  'Lead 2 (sawtooth)',
  'Lead 3 (calliope)',
  'Lead 4 (chiff)',
  'Lead 5 (charang)',
  'Lead 6 (voice)',
  'Lead 7 (fifths)',
  'Lead 8 (bass + lead)',

  'Pad 1 (new age)',
  'Pad 2 (warm)',
  'Pad 3 (polysynth)',
  'Pad 4 (choir)',
  'Pad 5 (bowed)',
  'Pad 6 (metallic)',
  'Pad 7 (halo)',
  'Pad 8 (sweep)',

  'FX 1 (rain)',
  'FX 2 (soundtrack)',
  'FX 3 (crystal)',
  'FX 4 (atmosphere)',
  'FX 5 (brightness)',
  'FX 6 (goblins)',
  'FX 7 (echoes)',
  'FX 8 (sci-fi)',

  'Sitar',
  'Banjo',
  'Shamisen',
  'Koto',
  'Kalimba',
  'Bagpipe',
  'Fiddle',
  'Shanai',

  'Tinkle Bell',
  'Agogo',
  'Steel Drums',
  'Woodblock',
  'Taiko Drum',
  'Melodic Tom',
  'Synth Drum',
  'Reverse Cymbal',

  'Guitar Fret Noise',
  'Breath Noise',
  'Seashore',
  'Bird Tweet',
  'Telephone Ring',
  'Helicopter',
  'Applause',
  'Gunshot',
] as const;

export interface GmProgram {
  /** The number in a Program Change, from 0 to 127 */
  readonly number: number;
  /** The stable ID that a patch saves, such as `gm-001-acoustic-grand-piano` */
  readonly id: string;
  readonly name: string;
  readonly family: GmFamily;
}

const isProgramNumber = (number: number) =>
  Number.isInteger(number) && number >= 0 && number < GM_PROGRAM_COUNT;

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The end of the IDs of programs whose names have changed. Patches save the ID, so it stays. */
const SAVED_IDS: Readonly<Record<string, string>> = { Clavi: 'clavinet' };

/** Every program in order, so that the index of a program is its number */
export const GM_PROGRAMS: readonly GmProgram[] = GM_PROGRAM_NAMES.map((name, number) => ({
  number,
  id: `gm-${String(number + 1).padStart(3, '0')}-${SAVED_IDS[name] ?? slug(name)}`,
  name,
  family: GM_FAMILIES[number >> 3],
}));

/** The ID of a program by its number from 0 to 127 */
export function gmProgramId(number: number): string {
  if (!isProgramNumber(number)) throw new RangeError('Invalid General MIDI program');
  return GM_PROGRAMS[number].id;
}

/**
 * The number of a program from 0 to 127 by its ID, or undefined for any other text. The number
 * in the ID decides, so an ID keeps its meaning if a name is ever spelled differently.
 */
export function gmProgramNumber(id: unknown): number | undefined {
  if (typeof id !== 'string') return undefined;
  const match = /^gm-(\d{3})(?:-[a-z0-9-]*)?$/.exec(id);
  if (!match) return undefined;
  const number = Number(match[1]) - 1;
  return isProgramNumber(number) ? number : undefined;
}

/** The family of a program by its number from 0 to 127 */
export function gmFamily(number: number): GmFamily {
  if (!isProgramNumber(number)) throw new RangeError('Invalid General MIDI program');
  return GM_FAMILIES[number >> 3];
}

/**
 * The program that a track sends on its channel: that of its patch where its sound is the General
 * MIDI instrument, and the first program where it has no patch yet. Undefined for every other
 * sound and for drum tracks, whose channel has no programs in General MIDI Level 1.
 */
export function trackGmProgram(track: {
  readonly presetId?: string | null;
  readonly channel?: number;
  readonly patch?: { readonly program?: unknown };
}): number | undefined {
  if (track.presetId !== GM_ENGINE_ID || track.channel === GM_DRUM_CHANNEL) return undefined;
  return gmProgramNumber(track.patch?.program) ?? 0;
}

export const GM_PERCUSSION_FIRST = 35;
export const GM_PERCUSSION_LAST = 81;

/** The sounds of the percussion map by key, from 35 to 81 */
export const GM_PERCUSSION: Readonly<Record<number, string>> = {
  35: 'Acoustic Bass Drum',
  36: 'Bass Drum 1',
  37: 'Side Stick',
  38: 'Acoustic Snare',
  39: 'Hand Clap',
  40: 'Electric Snare',
  41: 'Low Floor Tom',
  42: 'Closed Hi-Hat',
  43: 'High Floor Tom',
  44: 'Pedal Hi-Hat',
  45: 'Low Tom',
  46: 'Open Hi-Hat',
  47: 'Low-Mid Tom',
  48: 'Hi-Mid Tom',
  49: 'Crash Cymbal 1',
  50: 'High Tom',
  51: 'Ride Cymbal 1',
  52: 'Chinese Cymbal',
  53: 'Ride Bell',
  54: 'Tambourine',
  55: 'Splash Cymbal',
  56: 'Cowbell',
  57: 'Crash Cymbal 2',
  58: 'Vibraslap',
  59: 'Ride Cymbal 2',
  60: 'Hi Bongo',
  61: 'Low Bongo',
  62: 'Mute Hi Conga',
  63: 'Open Hi Conga',
  64: 'Low Conga',
  65: 'High Timbale',
  66: 'Low Timbale',
  67: 'High Agogo',
  68: 'Low Agogo',
  69: 'Cabasa',
  70: 'Maracas',
  71: 'Short Whistle',
  72: 'Long Whistle',
  73: 'Short Guiro',
  74: 'Long Guiro',
  75: 'Claves',
  76: 'Hi Wood Block',
  77: 'Low Wood Block',
  78: 'Mute Cuica',
  79: 'Open Cuica',
  80: 'Mute Triangle',
  81: 'Open Triangle',
};
