import type { ProjectTrack } from '../shared/project.js';

/** The drum machines, in the order of the sound menu. A drum track stores one in lower case. */
export const KITS = ['TR-808', 'TR-909'] as const;
export type Kit = (typeof KITS)[number];
export const kitId = (kit: Kit) => kit.toLowerCase();
export const isKitId = (presetId: string | null) => KITS.some((kit) => kitId(kit) === presetId);
export type Samples = ReadonlyMap<number, { buffer: AudioBuffer; level: number }>;

interface Voice {
  id: string;
  name: string;
  pitches: number[];
  levels: Partial<Record<Kit, number>>;
}

// One unpitched one-shot per instrument, at the original tuning. The first
// note is the sequencer row and the others accept common General MIDI aliases.
// The order is the order of the rows, with the most used sounds first.
export const voices: Voice[] = [
  { id: 'BD', name: 'Kick', pitches: [36, 35], levels: { 'TR-808': 0.48, 'TR-909': 1.32 } },
  { id: 'SD', name: 'Snare', pitches: [38, 40], levels: { 'TR-808': 0.82, 'TR-909': 0.9 } },
  { id: 'CP', name: 'Clap', pitches: [39], levels: { 'TR-808': 0.64, 'TR-909': 0.92 } },
  {
    id: 'CH',
    name: 'Closed hi-hat',
    pitches: [42, 44],
    levels: { 'TR-808': 0.72, 'TR-909': 0.92 },
  },
  { id: 'OH', name: 'Open hi-hat', pitches: [46], levels: { 'TR-808': 0.25, 'TR-909': 1.14 } },
  { id: 'RS', name: 'Rim', pitches: [37], levels: { 'TR-808': 0.48, 'TR-909': 0.55 } },
  { id: 'LT', name: 'Low tom', pitches: [41, 43], levels: { 'TR-808': 0.43, 'TR-909': 0.95 } },
  { id: 'MT', name: 'Mid tom', pitches: [45, 47], levels: { 'TR-808': 0.46, 'TR-909': 0.94 } },
  { id: 'HT', name: 'High tom', pitches: [48, 50], levels: { 'TR-808': 0.44, 'TR-909': 0.92 } },
  { id: 'CY', name: 'Crash', pitches: [49, 57], levels: { 'TR-808': 0.34, 'TR-909': 1.62 } },
  { id: 'RD', name: 'Ride', pitches: [51, 53, 59], levels: { 'TR-909': 2.2 } },
  { id: 'CB', name: 'Cowbell', pitches: [56], levels: { 'TR-808': 0.38 } },
  { id: 'HC', name: 'High conga', pitches: [62], levels: { 'TR-808': 0.41 } },
  { id: 'MC', name: 'Mid conga', pitches: [63], levels: { 'TR-808': 0.5 } },
  { id: 'LC', name: 'Low conga', pitches: [64], levels: { 'TR-808': 0.36 } },
  { id: 'MA', name: 'Maracas', pitches: [70], levels: { 'TR-808': 0.37 } },
  { id: 'CL', name: 'Claves', pitches: [75], levels: { 'TR-808': 0.44 } },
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
      .map(({ pitches, name }) => [pitches[0], name]),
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
