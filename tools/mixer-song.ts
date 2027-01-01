import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ChannelEffect } from '../shared/channel-effects.js';
import { packProject } from '../shared/project-file.js';
import { validateProject } from '../shared/project.js';
import { arguments_, fail } from './cli.js';

/*
 * Write a song that uses every part of the mixer, to compare versions of AeonTune with:
 *
 *   npm run mixer-song -- <file.aeon>
 *
 * It is made for measuring and not for listening. Its instruments are Ukko and the plain sound of a
 * track without an instrument, which every version has.
 */

const PPQ = 480;
const BAR = 4 * PPQ;
const LENGTH = 8 * BAR;

type Point = readonly [bar: number, value: number, hold?: boolean];
const lane = (...points: Point[]) =>
  points.map(([bar, value, hold]) => ({
    tick: Math.round(bar * BAR),
    value,
    ...(hold && { hold }),
  }));

/** Notes as [beat, length in beats, pitch, velocity], repeated in every bar */
type Note = readonly [beat: number, length: number, pitch: number, velocity: number];
const CHORDS: readonly Note[] = [
  [0, 1.5, 57, 110],
  [0, 1.5, 60, 90],
  [0, 1.5, 64, 70],
  [2.25, 0.5, 62, 120],
  [3, 0.9, 65, 50],
];
const LINE: readonly Note[] = [
  [0, 1, 45, 100],
  [0.75, 1, 48, 127],
  [2, 0.25, 52, 60],
  [2.5, 1.5, 40, 90],
];
const BEATS: readonly Note[] = [0, 1, 2, 3].map((beat) => [beat, 0.2, 36, 127]);

const effect = (id: string, mix: number, settings: object, bypass = false) =>
  ({ id, bypass, mix, ...settings }) as ChannelEffect;
const delay = (id: string) => effect(id, 35, { type: 'delay', timeMs: 215, feedback: 55 });
const overdrive = (id: string) => effect(id, 60, { type: 'overdrive', driveDb: 14 });
const reverb = (id: string, bypass = false) =>
  effect(id, 40, { type: 'reverb', decayMs: 1900, damping: 35, preDelayMs: 23 }, bypass);
const compressor = (id: string, sidechainTrackId?: string) =>
  effect(id, 90, {
    type: 'compressor',
    thresholdDb: -32,
    ratio: 6,
    attackMs: 3,
    releaseMs: 140,
    makeupDb: 5,
    ...(sidechainTrackId && { sidechainTrackId }),
  });
const vocal = (id: string) =>
  effect(id, 80, {
    type: 'vocal',
    root: 9,
    scale: 'minor',
    tune: 70,
    speedMs: 40,
    deEss: 60,
    compress: 50,
    double: 45,
  });

const filter = (mode: string, cutoff: number, resonance: number, enabled = true) => ({
  enabled,
  mode,
  cutoff,
  resonance,
});
const ukko = (program: string, values: Record<string, number> = {}) => ({
  presetId: 'ukko',
  patch: { program, values },
});

const TRACKS: readonly { name: string; notes: readonly Note[]; settings: object }[] = [
  { name: 'Kick', notes: BEATS, settings: { gain: 0.9 } },
  {
    name: 'Echo',
    notes: CHORDS,
    settings: {
      pan: -0.35,
      effects: [overdrive('a1'), delay('a2')],
      automation: {
        volume: lane([1, 0.9], [2.5, 0.2], [3, 1, true], [5, 0.5]),
        velocity: lane([0, 0.5], [4, 0.2], [6, 0.9]),
      },
    },
  },
  {
    name: 'Filter of each note',
    notes: CHORDS,
    settings: {
      automation: {
        cutoff: lane([0, 0.3], [2, 0.9], [4, 0.2, true], [6, 0.7]),
        resonance: lane([1, 0.1], [5, 0.8]),
      },
    },
  },
  {
    name: 'Hall',
    notes: LINE,
    settings: {
      pan: 0.5,
      trimDb: -4,
      effects: [reverb('b1')],
      automation: { pan: lane([1, 0.75], [3, 0.1], [5.3, 0.95], [7, 0.5]) },
    },
  },
  {
    name: 'Wide',
    notes: CHORDS,
    settings: {
      pan: 0.2,
      effects: [reverb('c1', true)],
      tone: {
        width: 140,
        spread: 60,
        lowCut: { cutoff: 0.4, slope: 48 },
        eq: {
          low: { hz: 120, gainDb: 5 },
          lowMid: { hz: 420, gainDb: -6, q: 1.4 },
          highMid: { hz: 2600, gainDb: 4, q: 0.7 },
          high: { hz: 7000, gainDb: -5 },
        },
      },
    },
  },
  {
    name: 'Ducked bass',
    notes: LINE,
    settings: {
      ...ukko('fm-donk'),
      groupId: 'group-a',
      filter: filter('highpass', 0.2, 0.4),
      effects: [compressor('d1', 'track-1')],
      automation: {
        cutoff: lane([0.5, 0.1], [3, 0.5], [6, 0.15]),
        resonance: lane([2, 0.2], [4, 0.7]),
        lowCut: lane([1, 0], [2, 0.4], [4, 0], [5, 0], [6, 0.3, true], [7, 0]),
      },
    },
  },
  {
    name: 'Sung',
    notes: LINE,
    settings: { groupId: 'group-a', pan: -0.6, effects: [vocal('e1'), delay('e2')] },
  },
  {
    name: 'Knobs',
    notes: LINE,
    settings: {
      ...ukko('pulse-lead'),
      groupId: 'group-b',
      filter: filter('lowpass', 0.7, 0.3),
      tone: { lowCut: { cutoff: 0.3, slope: 12 } },
      automation: {
        'ukko.cutoff': lane([1, 0.2], [4, 0.9], [7, 0.4]),
        'ukko.l1Sync': lane([0, 3], [2, 6], [5, 9]),
        volume: lane([2, 0.8], [6, 0.3]),
      },
    },
  },
  {
    name: 'Arpeggio',
    notes: CHORDS,
    settings: {
      ...ukko('pulse-lead', { arpMode: 4, arpRate: 4, arpOctaves: 2, mode: 0 }),
      filter: filter('lowpass', 0.2, 0.9, false),
      effects: [compressor('f1', 'group-a'), reverb('f2')],
    },
  },
  {
    name: 'Muted',
    notes: BEATS,
    settings: { muted: true, effects: [overdrive('g1')] },
  },
];

const GROUPS = [
  {
    id: 'group-a',
    name: 'Ducks',
    gain: 0.9,
    pan: 0.15,
    filter: filter('lowpass', 0.9, 0.1),
    tone: { eq: { high: { hz: 5000, gainDb: 3 } }, lowCut: { cutoff: 0.2, slope: 24 } },
    effects: [compressor('h1', 'track-10'), overdrive('h2')],
    automation: {
      cutoff: lane([2, 0.9], [5, 0.5]),
      volume: lane([3, 0.9], [4, 0.6], [5, 1]),
      pan: lane([2, 0.3], [6, 0.8]),
    },
  },
  {
    id: 'group-b',
    name: 'Hears the other',
    gain: 0.8,
    pan: -0.2,
    effects: [compressor('i1', 'group-a')],
  },
];

export function mixerSong() {
  const identify = (index: number) => `track-${index + 1}`;
  return validateProject({
    schemaVersion: 2,
    projectId: 'mixer-song',
    title: 'Mixer song',
    revisionId: 0,
    ppq: PPQ,
    durationTicks: LENGTH,
    masterGain: 0.8,
    // At 120 notes fall exactly on a frame, where the browser starts some of them one frame late.
    tempoMap: [{ startTick: 0, bpm: 127 }],
    meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
    key: { root: 9, mode: 'minor' },
    tracks: TRACKS.map(({ name, settings }, index) => ({
      id: identify(index),
      name,
      kind: 'midi',
      role: 'lead',
      presetId: 'pluck',
      channel: index % 9,
      muted: false,
      solo: false,
      gain: 0.7,
      pan: 0,
      locked: false,
      ...settings,
    })),
    groups: GROUPS.map((group) => ({ muted: false, solo: false, ...group })),
    patterns: TRACKS.map(({ notes }, index) => ({
      id: `pattern-${index + 1}`,
      lengthTicks: BAR,
      notes: notes.map(([beat, length, pitch, velocity], note) => ({
        id: `note-${index + 1}-${note + 1}`,
        startTick: Math.round(beat * PPQ),
        durationTicks: Math.round(length * PPQ),
        pitch,
        velocity,
        origin: 'generated',
        locked: false,
      })),
    })),
    clips: TRACKS.map((_, index) => ({
      id: `clip-${index + 1}`,
      trackId: identify(index),
      patternId: `pattern-${index + 1}`,
      startTick: 0,
      durationTicks: LENGTH,
      repeat: true,
      transpose: 0,
    })),
    sections: [
      {
        id: 'section-1',
        label: 'All',
        role: 'a',
        startTick: 0,
        durationTicks: LENGTH,
        energy: 0.5,
        chordIds: [],
      },
    ],
    harmony: [],
  });
}

if (process.argv[1] === import.meta.filename) {
  const { paths } = arguments_([]);
  if (paths.length !== 1) fail('Usage: npm run mixer-song -- <file.aeon>');
  const { file } = await packProject(mixerSong(), () => Promise.resolve(undefined));
  writeFileSync(resolve(paths[0]), new Uint8Array(await file.arrayBuffer()));
}
