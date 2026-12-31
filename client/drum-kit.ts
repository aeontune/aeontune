import type { ProjectTrack } from '../shared/project.js';
import { isSynthKit, renderDrum } from './drum-synth/index.js';

/**
 * The drum machines, in the order of the sound menu. A drum track stores one in
 * lower case. The first two play recordings. The others are synthesised in code
 * when they load, see drum-synth/README.md. GM is no machine: it has a sound
 * for every key of the General MIDI percussion map.
 */
export const KITS = ['TR-808', 'TR-909', 'CR-78', 'TR-606', 'Chip', 'SID', 'Hex', 'GM'] as const;
export type Kit = (typeof KITS)[number];
export const kitId = (kit: Kit) => kit.toLowerCase();
export const isKitId = (presetId: string | null) => KITS.some((kit) => kitId(kit) === presetId);
export type Samples = ReadonlyMap<number, { buffer: AudioBuffer; level: number }>;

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
      'TR-808': 0.48,
      'TR-909': 1.32,
      'CR-78': 0.44,
      'TR-606': 0.47,
      Chip: 0.6,
      SID: 0.49,
      Hex: 0.48,
      GM: 0.48,
    },
  },
  {
    id: 'SD',
    name: 'Snare',
    pitches: [38, 40],
    levels: {
      'TR-808': 0.82,
      'TR-909': 0.9,
      'CR-78': 0.5,
      'TR-606': 0.59,
      Chip: 0.29,
      SID: 0.46,
      Hex: 0.48,
      GM: 0.48,
    },
  },
  {
    id: 'CP',
    name: 'Clap',
    pitches: [39],
    levels: { 'TR-808': 0.64, 'TR-909': 0.92, Chip: 0.31, SID: 0.33, Hex: 0.48, GM: 0.48 },
  },
  {
    id: 'CH',
    name: 'Closed hi-hat',
    pitches: [42, 44],
    levels: {
      'TR-808': 0.72,
      'TR-909': 0.92,
      'CR-78': 0.41,
      'TR-606': 0.47,
      Chip: 0.25,
      SID: 0.33,
      Hex: 0.36,
      GM: 0.47,
    },
  },
  {
    id: 'OH',
    name: 'Open hi-hat',
    pitches: [46],
    levels: {
      'TR-808': 0.25,
      'TR-909': 1.14,
      'CR-78': 0.21,
      'TR-606': 0.2,
      Chip: 0.15,
      SID: 0.16,
      Hex: 0.2,
      GM: 0.2,
    },
  },
  {
    id: 'RS',
    name: 'Rim',
    pitches: [37],
    levels: {
      'TR-808': 0.48,
      'TR-909': 0.55,
      'CR-78': 0.45,
      Chip: 0.36,
      SID: 0.25,
      Hex: 0.52,
      GM: 0.45,
    },
  },
  {
    id: 'LT',
    name: 'Low tom',
    pitches: [41, 43],
    levels: {
      'TR-808': 0.43,
      'TR-909': 0.95,
      'TR-606': 0.36,
      Chip: 0.34,
      SID: 0.35,
      Hex: 0.34,
      GM: 0.34,
    },
  },
  {
    id: 'MT',
    name: 'Mid tom',
    pitches: [45, 47],
    levels: { 'TR-808': 0.46, 'TR-909': 0.94, Chip: 0.35, SID: 0.33, Hex: 0.36, GM: 0.36 },
  },
  {
    id: 'HT',
    name: 'High tom',
    pitches: [48, 50],
    levels: {
      'TR-808': 0.44,
      'TR-909': 0.92,
      'TR-606': 0.37,
      Chip: 0.32,
      SID: 0.3,
      Hex: 0.37,
      GM: 0.37,
    },
  },
  {
    id: 'CY',
    name: 'Crash',
    pitches: [49, 57],
    levels: {
      'TR-808': 0.34,
      'TR-909': 1.62,
      'CR-78': 0.24,
      'TR-606': 0.32,
      Chip: 0.14,
      SID: 0.19,
      Hex: 0.22,
      GM: 0.22,
    },
  },
  {
    id: 'RD',
    name: 'Ride',
    pitches: [51, 53, 59],
    levels: { 'TR-909': 2.2, Chip: 0.17, GM: 0.2 },
  },
  {
    id: 'CB',
    name: 'Cowbell',
    pitches: [56],
    levels: { 'TR-808': 0.38, 'CR-78': 0.21, Chip: 0.23, SID: 0.21, GM: 0.21 },
  },
  { id: 'HB', name: 'High bongo', pitches: [60], levels: { 'CR-78': 0.39, GM: 0.39 } },
  { id: 'LB', name: 'Low bongo', pitches: [61], levels: { 'CR-78': 0.37, GM: 0.37 } },
  // General MIDI has one high conga, muted and open, where the TR-808 has a high and a mid one.
  {
    id: 'HC',
    name: 'High conga',
    names: { GM: 'Mute high conga' },
    pitches: [62],
    levels: { 'TR-808': 0.41, GM: 0.44 },
  },
  {
    id: 'MC',
    name: 'Mid conga',
    names: { GM: 'Open high conga' },
    pitches: [63],
    levels: { 'TR-808': 0.5, GM: 0.27 },
  },
  {
    id: 'LC',
    name: 'Low conga',
    pitches: [64],
    levels: { 'TR-808': 0.36, 'CR-78': 0.33, GM: 0.33 },
  },
  { id: 'MA', name: 'Maracas', pitches: [70], levels: { 'TR-808': 0.37, 'CR-78': 0.3, GM: 0.3 } },
  {
    id: 'CL',
    name: 'Claves',
    pitches: [75],
    levels: { 'TR-808': 0.44, 'CR-78': 0.34, Chip: 0.14, GM: 0.34 },
  },
  { id: 'TB', name: 'Tambourine', pitches: [54], levels: { 'CR-78': 0.26, GM: 0.26 } },
  {
    id: 'GU',
    name: 'Güiro',
    names: { GM: 'Short güiro' },
    pitches: [73],
    levels: { 'CR-78': 0.46, GM: 0.46 },
  },
  // General MIDI has no metallic beat. The open triangle is its nearest relative.
  {
    id: 'MB',
    name: 'Metallic beat',
    names: { GM: 'Open triangle' },
    pitches: [81],
    levels: { 'CR-78': 0.3, GM: 0.14 },
  },
  // The rest of the General MIDI percussion map. Only the GM kit has these sounds.
  { id: 'CC', name: 'Chinese cymbal', pitches: [52], levels: { GM: 0.25 } },
  { id: 'SC', name: 'Splash cymbal', pitches: [55], levels: { GM: 0.2 } },
  { id: 'VS', name: 'Vibraslap', pitches: [58], levels: { GM: 0.5 } },
  { id: 'TH', name: 'High timbale', pitches: [65], levels: { GM: 0.3 } },
  { id: 'TL', name: 'Low timbale', pitches: [66], levels: { GM: 0.28 } },
  { id: 'AH', name: 'High agogo', pitches: [67], levels: { GM: 0.22 } },
  { id: 'AL', name: 'Low agogo', pitches: [68], levels: { GM: 0.21 } },
  { id: 'CA', name: 'Cabasa', pitches: [69], levels: { GM: 0.3 } },
  { id: 'WS', name: 'Short whistle', pitches: [71], levels: { GM: 0.13 } },
  { id: 'WL', name: 'Long whistle', pitches: [72], levels: { GM: 0.14 } },
  { id: 'GL', name: 'Long güiro', pitches: [74], levels: { GM: 0.6 } },
  { id: 'WH', name: 'High wood block', pitches: [76], levels: { GM: 0.44 } },
  { id: 'WO', name: 'Low wood block', pitches: [77], levels: { GM: 0.45 } },
  { id: 'QM', name: 'Mute cuíca', pitches: [78], levels: { GM: 0.3 } },
  { id: 'QO', name: 'Open cuíca', pitches: [79], levels: { GM: 0.22 } },
  { id: 'TM', name: 'Mute triangle', pitches: [80], levels: { GM: 0.28 } },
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

/** The drum machine of a drum track. Tracks from before each had its own use the TR-808. */
export const trackKit = ({ presetId }: Pick<ProjectTrack, 'presetId'>): Kit =>
  KITS.find((kit) => kitId(kit) === presetId) ?? 'TR-808';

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

// Keep the samples out of the landing bundle and load each as a lazy Vite
// module so the production and isolated preview builds use identical assets.
const files = import.meta.glob<string>('./samples/*/*.wav', {
  query: '?inline',
  import: 'default',
});

export async function decodeKit(kit: Kit, context: BaseAudioContext): Promise<Samples> {
  const samples = new Map<number, { buffer: AudioBuffer; level: number }>();
  if (isSynthKit(kit)) {
    for (const { id, pitches, levels } of voices) {
      const level = levels[kit];
      if (level === undefined) continue;
      const rendered = renderDrum(kit, id, context.sampleRate);
      const buffer = context.createBuffer(1, rendered.length, context.sampleRate);
      buffer.getChannelData(0).set(rendered);
      for (const pitch of pitches) samples.set(pitch, { buffer, level });
    }
    return samples;
  }
  await Promise.all(
    voices.map(async ({ id, pitches, levels }) => {
      const level = levels[kit];
      if (level === undefined) return;
      const url = await files['./samples/' + kit.slice(3) + '/' + id + '.wav']();
      const response = await fetch(url);
      if (!response.ok) throw new Error('Sample unavailable');
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      for (const pitch of pitches) samples.set(pitch, { buffer, level });
    }),
  );
  return samples;
}
