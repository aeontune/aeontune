import { SHAPED_DRUMS } from '../shared/drum-shapes.js';
import type { DrumControl } from '../shared/drum-shapes.js';
import type { ProjectTrack } from '../shared/project.js';

/**
 * The drum machines by ID, in the order of the sound menu. A drum track stores the ID as its
 * `presetId`, so an ID never changes, and what people read is in `KIT_NAMES`
 * (docs/adr/0034-names-apart-from-ids.md). The first two play recordings. The others are
 * synthesised in code when they load, see drum-synth/README.md. `tuoni-model` is a model of the
 * machine that Tuoni has recordings of. GM is no machine: it has a sound for every key of the
 * General MIDI percussion map.
 */
export const KITS = [
  'tr-808',
  'tr-909',
  'tuoni-model',
  'cr-78',
  'tr-606',
  'chip',
  'sid',
  'hex',
  'kohina',
  'gm',
] as const;
export type Kit = (typeof KITS)[number];
export const KIT_NAMES: Readonly<Record<Kit, string>> = {
  'tr-808': 'Tuoni',
  'tr-909': 'Kaleva',
  'tuoni-model': 'Tuoni model',
  'cr-78': 'Mielikki',
  'tr-606': 'Sampsa',
  chip: 'Chip',
  sid: 'Ahjo Vasara',
  hex: 'Hex',
  kohina: 'Kohina',
  gm: 'GM',
};
/**
 * Kits that are in the studio to be listened to and decided about. They are not presented on the
 * site or offered for songs, and their ID may still go. See issue 227.
 */
export const TRIAL_KITS: readonly Kit[] = ['tuoni-model'];
export const isKitId = (presetId: string | null): presetId is Kit =>
  (KITS as readonly (string | null)[]).includes(presetId);

export interface Voice {
  id: string;
  name: string;
  /** The name in a kit where the sound is another instrument than in the others */
  names?: Partial<Record<Kit, string>>;
  pitches: number[];
  levels: Partial<Record<Kit, number>>;
}

// One unpitched one-shot per instrument, at the original tuning. The first
// note is the sequencer row and the others accept common General MIDI aliases.
// The order is the order of the rows, with the most used sounds first. A kit
// has the sounds that it has a level for. The levels of the synthesised kits
// bring the loudest 50 ms of each sound to that of the same sound in the
// recorded kits.
export const voices: Voice[] = [
  {
    id: 'BD',
    name: 'Kick',
    pitches: [36, 35],
    levels: {
      'tr-808': 0.48,
      'tuoni-model': 0.42,
      'tr-909': 1.32,
      'cr-78': 0.44,
      'tr-606': 0.47,
      chip: 0.6,
      sid: 0.49,
      hex: 0.48,
      kohina: 0.47,
      gm: 0.48,
    },
  },
  {
    id: 'SD',
    name: 'Snare',
    pitches: [38, 40],
    levels: {
      'tr-808': 0.82,
      'tuoni-model': 0.53,
      'tr-909': 0.9,
      'cr-78': 0.5,
      'tr-606': 0.59,
      chip: 0.29,
      sid: 0.46,
      hex: 0.48,
      kohina: 0.59,
      gm: 0.48,
    },
  },
  {
    id: 'CP',
    name: 'Clap',
    pitches: [39],
    levels: {
      'tr-808': 0.64,
      'tuoni-model': 0.46,
      'tr-909': 0.92,
      chip: 0.31,
      sid: 0.33,
      hex: 0.48,
      kohina: 0.48,
      gm: 0.48,
    },
  },
  {
    id: 'CH',
    name: 'Closed hi-hat',
    pitches: [42, 44],
    levels: {
      'tr-808': 0.72,
      'tuoni-model': 0.44,
      'tr-909': 0.92,
      'cr-78': 0.41,
      'tr-606': 0.47,
      chip: 0.25,
      sid: 0.33,
      hex: 0.36,
      kohina: 0.2,
      gm: 0.47,
    },
  },
  {
    id: 'OH',
    name: 'Open hi-hat',
    pitches: [46],
    levels: {
      'tr-808': 0.25,
      'tuoni-model': 0.27,
      'tr-909': 1.14,
      'cr-78': 0.21,
      'tr-606': 0.2,
      chip: 0.15,
      sid: 0.16,
      hex: 0.2,
      kohina: 0.15,
      gm: 0.2,
    },
  },
  {
    id: 'RS',
    name: 'Rim',
    pitches: [37],
    levels: {
      'tr-808': 0.48,
      'tuoni-model': 0.74,
      'tr-909': 0.55,
      'cr-78': 0.45,
      chip: 0.36,
      sid: 0.25,
      hex: 0.52,
      gm: 0.45,
    },
  },
  {
    id: 'LT',
    name: 'Low tom',
    pitches: [41, 43],
    levels: {
      'tr-808': 0.43,
      'tuoni-model': 0.36,
      'tr-909': 0.95,
      'tr-606': 0.36,
      chip: 0.34,
      sid: 0.35,
      hex: 0.34,
      gm: 0.34,
    },
  },
  {
    id: 'MT',
    name: 'Mid tom',
    pitches: [45, 47],
    levels: {
      'tr-808': 0.46,
      'tuoni-model': 0.37,
      'tr-909': 0.94,
      chip: 0.35,
      sid: 0.33,
      hex: 0.36,
      gm: 0.36,
    },
  },
  {
    id: 'HT',
    name: 'High tom',
    pitches: [48, 50],
    levels: {
      'tr-808': 0.44,
      'tuoni-model': 0.38,
      'tr-909': 0.92,
      'tr-606': 0.37,
      chip: 0.32,
      sid: 0.3,
      hex: 0.37,
      gm: 0.37,
    },
  },
  {
    id: 'CY',
    name: 'Crash',
    pitches: [49, 57],
    levels: {
      'tr-808': 0.34,
      'tuoni-model': 0.47,
      'tr-909': 1.62,
      'cr-78': 0.24,
      'tr-606': 0.32,
      chip: 0.14,
      sid: 0.19,
      hex: 0.22,
      kohina: 0.32,
      gm: 0.22,
    },
  },
  {
    id: 'RD',
    name: 'Ride',
    pitches: [51, 53, 59],
    levels: { 'tr-909': 2.2, chip: 0.17, gm: 0.2 },
  },
  {
    id: 'CB',
    name: 'Cowbell',
    pitches: [56],
    levels: { 'tr-808': 0.38, 'tuoni-model': 0.29, 'cr-78': 0.21, chip: 0.23, sid: 0.21, gm: 0.21 },
  },
  { id: 'HB', name: 'High bongo', pitches: [60], levels: { 'cr-78': 0.39, gm: 0.39 } },
  { id: 'LB', name: 'Low bongo', pitches: [61], levels: { 'cr-78': 0.37, gm: 0.37 } },
  // General MIDI has one high conga, muted and open, where Tuoni has a high and a mid one.
  {
    id: 'HC',
    name: 'High conga',
    names: { gm: 'Mute high conga' },
    pitches: [62],
    levels: { 'tr-808': 0.41, 'tuoni-model': 0.33, gm: 0.44 },
  },
  {
    id: 'MC',
    name: 'Mid conga',
    names: { gm: 'Open high conga' },
    pitches: [63],
    levels: { 'tr-808': 0.5, 'tuoni-model': 0.26, gm: 0.27 },
  },
  {
    id: 'LC',
    name: 'Low conga',
    pitches: [64],
    levels: { 'tr-808': 0.36, 'tuoni-model': 0.28, 'cr-78': 0.33, gm: 0.33 },
  },
  {
    id: 'MA',
    name: 'Maracas',
    pitches: [70],
    levels: { 'tr-808': 0.37, 'tuoni-model': 0.34, 'cr-78': 0.3, gm: 0.3 },
  },
  {
    id: 'CL',
    name: 'Claves',
    pitches: [75],
    levels: { 'tr-808': 0.44, 'tuoni-model': 0.33, 'cr-78': 0.34, chip: 0.14, gm: 0.34 },
  },
  { id: 'TB', name: 'Tambourine', pitches: [54], levels: { 'cr-78': 0.26, gm: 0.26 } },
  {
    id: 'GU',
    name: 'Güiro',
    names: { gm: 'Short güiro' },
    pitches: [73],
    levels: { 'cr-78': 0.46, gm: 0.46 },
  },
  // General MIDI has no metallic beat. The open triangle is its nearest relative.
  {
    id: 'MB',
    name: 'Metallic beat',
    names: { gm: 'Open triangle' },
    pitches: [81],
    levels: { 'cr-78': 0.3, gm: 0.14 },
  },
  // The rest of the General MIDI percussion map. Only the GM kit has these sounds.
  { id: 'CC', name: 'Chinese cymbal', pitches: [52], levels: { gm: 0.25 } },
  { id: 'SC', name: 'Splash cymbal', pitches: [55], levels: { gm: 0.2 } },
  { id: 'VS', name: 'Vibraslap', pitches: [58], levels: { gm: 0.5 } },
  { id: 'TH', name: 'High timbale', pitches: [65], levels: { gm: 0.3 } },
  { id: 'TL', name: 'Low timbale', pitches: [66], levels: { gm: 0.28 } },
  { id: 'AH', name: 'High agogo', pitches: [67], levels: { gm: 0.22 } },
  { id: 'AL', name: 'Low agogo', pitches: [68], levels: { gm: 0.21 } },
  { id: 'CA', name: 'Cabasa', pitches: [69], levels: { gm: 0.3 } },
  { id: 'WS', name: 'Short whistle', pitches: [71], levels: { gm: 0.13 } },
  { id: 'WL', name: 'Long whistle', pitches: [72], levels: { gm: 0.14 } },
  { id: 'GL', name: 'Long güiro', pitches: [74], levels: { gm: 0.6 } },
  { id: 'WH', name: 'High wood block', pitches: [76], levels: { gm: 0.44 } },
  { id: 'WO', name: 'Low wood block', pitches: [77], levels: { gm: 0.45 } },
  { id: 'QM', name: 'Mute cuíca', pitches: [78], levels: { gm: 0.3 } },
  { id: 'QO', name: 'Open cuíca', pitches: [79], levels: { gm: 0.22 } },
  { id: 'TM', name: 'Mute triangle', pitches: [80], levels: { gm: 0.28 } },
];

export const drumNames = new Map(voices.map(({ pitches, name }) => [pitches[0], name]));
for (const [pitch, name] of [
  [35, 'Acoustic bass drum'],
  [40, 'Electric snare'],
  [41, 'Low floor tom'],
  [43, 'High floor tom'],
  [44, 'Pedal hi-hat'],
  [45, 'Low tom'],
  [47, 'Low-mid tom'],
  [48, 'High-mid tom'],
  [50, 'High tom'],
  [52, 'Chinese cymbal'],
  [53, 'Ride bell'],
  [54, 'Tambourine'],
  [55, 'Splash cymbal'],
  [57, 'Crash cymbal 2'],
  [58, 'Vibraslap'],
  [59, 'Ride cymbal 2'],
  [60, 'High bongo'],
  [61, 'Low bongo'],
  [63, 'Open high conga'],
  [65, 'High timbale'],
  [66, 'Low timbale'],
  [67, 'High agogo'],
  [68, 'Low agogo'],
  [69, 'Cabasa'],
  [71, 'Short whistle'],
  [72, 'Long whistle'],
  [73, 'Short güiro'],
  [74, 'Long güiro'],
  [76, 'High wood block'],
  [77, 'Low wood block'],
  [78, 'Mute cuíca'],
  [79, 'Open cuíca'],
  [80, 'Mute triangle'],
  [81, 'Open triangle'],
] as const)
  drumNames.set(pitch, name);
/** The pitch that names a sound. Several pitches can play the same sound. */
export const drumSound = (pitch: number) =>
  voices.find(({ pitches }) => pitches.includes(pitch))?.pitches[0] ?? pitch;

/** The controls of a sound of a kit. The kick of Mielikki has one pitch, so nothing falls in it. */
export const drumControls = (kit: Kit, pitch: number): readonly DrumControl[] =>
  (SHAPED_DRUMS[drumSound(pitch)] ?? []).filter((name) => name !== 'fall' || kit !== 'cr-78');

/** The drum machine of a drum track. Tracks from before each had its own use Tuoni. */
export const trackKit = ({ presetId }: Pick<ProjectTrack, 'presetId'>): Kit =>
  isKitId(presetId) ? presetId : 'tr-808';

/** A row for each sound of the kit, and below them the other pitches that the notes use */
export function drumRows(kit: Kit, notes: readonly { pitch: number }[]) {
  const rows = new Map(
    voices
      .filter(({ levels }) => levels[kit] !== undefined)
      .map(({ pitches, name, names }) => [pitches[0], names?.[kit] ?? name]),
  );
  for (const pitch of [...new Set(notes.map(({ pitch }) => pitch))].sort((a, b) => a - b))
    if (!rows.has(pitch)) rows.set(pitch, drumNames.get(pitch) ?? `Note ${pitch}`);
  return rows;
}
export const isHat = (pitch: number) => [42, 44, 46].includes(pitch);
