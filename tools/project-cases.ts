import { readFileSync } from 'node:fs';
import { arpeggiate } from '../shared/articulation.js';
import type { Arpeggio, PlayedNote } from '../shared/articulation.js';
import {
  automationValue,
  holdsAt,
  linePoints,
  moveAutomationPoint,
  panOfLane,
  putAutomationPoint,
  recordAutomation,
  recordSteps,
  simplifyAutomation,
  steppedValue,
} from '../shared/automation.js';
import { sungLyrics } from '../shared/lyrics.js';
import { exportMidi } from '../shared/midi.js';
import { openProjectFile } from '../shared/project-file.js';
import { compileProject, MAX_LANE_POINTS, validateProject } from '../shared/project.js';
import type { AutomationPoint, CompiledArrangement } from '../shared/project.js';
import { silences } from '../shared/track-groups.js';

/*
 * What the project model answers, for its port in `native/crates/aeon-project`. The tests there
 * ask the same and have to get the same. `npm run cases:project` writes the file.
 */

export const CASES_FILE = new URL(
  '../native/crates/aeon-project/tests/cases.json',
  import.meta.url,
);

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A change of a project: a value at a path, a list of copies of a value, or nothing there */
type Change = { path: string } & (
  { value: Json } | { copies: number; of: Json } | { remove: true }
);

const set = (path: string, value: Json): Change => ({ path, value });
const remove = (path: string): Change => ({ path, remove: true });
const fill = (path: string, copies: number, of: Json): Change => ({ path, copies, of });

/** A small song with every part that a project can have */
export const song: Json = {
  schemaVersion: 2,
  projectId: 'song',
  title: 'Every part – ääni',
  revisionId: 7,
  ppq: 480,
  durationTicks: 7680,
  songEndTick: 7200,
  masterGain: 0.65,
  tempoMap: [{ startTick: 0, bpm: 123.45 }],
  meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
  key: { root: 5, mode: 'minor' },
  unknown: 'left out',
  tracks: [
    {
      id: 'lead',
      name: 'Lead',
      kind: 'midi',
      role: 'lead',
      editor: 'piano',
      workflow: 'pattern',
      color: 3,
      presetId: 'ukko',
      channel: 0,
      muted: false,
      solo: true,
      gain: 0.8,
      trimDb: -3.5,
      pan: -0.25,
      locked: true,
      groupId: 'band',
      patch: { program: 'sub-bass', values: { cutoff: 0.123456789, mode: 2 } },
      automation: {
        volume: [
          { tick: 0, value: 0.5 },
          { tick: 960, value: 1, hold: true },
          { tick: 1920, value: 0.1 },
        ],
        'turso.wobble': [{ tick: 0, value: -12.5, hold: false }],
        unheardOf: [{ tick: 0, value: 99 }],
      },
      filter: { enabled: true, mode: 'highpass', cutoff: 0.3, resonance: 0.2 },
      tone: {
        bypass: false,
        lowCut: { cutoff: 0.2, slope: 48 },
        eq: {
          low: { hz: 90, gainDb: 2, q: 5 },
          lowMid: { hz: 400, gainDb: -3.5, q: 1.5 },
        },
        width: 120,
        spread: 10,
      },
      effects: [
        { id: 'fx-delay', type: 'delay', bypass: false, mix: 20, timeMs: 375, feedback: 40 },
        { id: 'fx-drive', type: 'overdrive', bypass: true, mix: 50, driveDb: 12 },
        {
          id: 'fx-reverb',
          type: 'reverb',
          bypass: false,
          mix: 25,
          decayMs: 2400,
          damping: 30,
          preDelayMs: 15,
        },
        {
          id: 'fx-comp',
          type: 'compressor',
          bypass: false,
          mix: 100,
          thresholdDb: -20,
          ratio: 4,
          attackMs: 5,
          releaseMs: 100,
          makeupDb: 3,
          sidechainTrackId: 'drums',
        },
        {
          id: 'fx-vocal',
          type: 'vocal',
          bypass: false,
          mix: 100,
          root: 5,
          scale: 'harmonicMinor',
          tune: 60,
          speedMs: 120,
          deEss: 50,
          compress: 45,
          double: 0,
        },
      ],
    },
    {
      id: 'bass',
      name: 'Bass',
      kind: 'midi',
      role: 'bass',
      editor: 'mono',
      presetId: 'acid',
      channel: 1,
      muted: false,
      solo: false,
      gain: 1,
      trimDb: 0,
      pan: 0,
      locked: false,
      groupId: 'band',
      tb303: {
        wave: 'square',
        tuning: -0.5,
        cutoff: 0.4,
        resonance: 0.9,
        envMod: 0.6,
        decay: 0.2,
        accent: 1,
      },
      automation: { 'channel.cutoff': [{ tick: 10, value: 0.5 }], envMod: [] },
      effects: [],
    },
    {
      id: 'drums',
      name: 'Drums',
      kind: 'midi',
      role: 'drums',
      editor: 'drums',
      presetId: null,
      channel: 9,
      muted: true,
      solo: false,
      gain: 0.9,
      pan: 0,
      locked: false,
      drumLevels: { 36: 1.2, 42: 0.5 },
      drumShapes: { 36: { tune: -2, length: 1, body: 3 }, 38: { length: 1 }, 42: { tone: -6 } },
    },
    {
      id: 'loops',
      name: 'Loops',
      kind: 'midi',
      role: 'loop',
      presetId: 'sampo',
      channel: 2,
      muted: false,
      solo: false,
      gain: 0.7,
      pan: 0.5,
      locked: false,
      sampler: {
        audioId: 'take',
        start: 100,
        frames: 40_000,
        lengthTicks: 61_440,
        source: 'transients',
        sensitivity: 0.7,
        slices: [
          { start: 100, frames: 20_000, tick: 0, pitch: -3, level: 1.5, pan: -0.5 },
          { start: 20_100, frames: 20_000, tick: 30_720 },
        ],
      },
      moreLoops: [
        {
          id: 'loop-2',
          name: 'Second',
          audioId: 'take',
          start: 0,
          frames: 48_000,
          lengthTicks: 15_360,
          source: '1/8',
          sensitivity: 0,
          slices: [{ start: 0, frames: 48_000, tick: 0 }],
        },
      ],
    },
    {
      id: 'vocals',
      name: 'Vocals',
      kind: 'audio',
      role: 'vocals',
      presetId: 'audio',
      channel: 3,
      muted: false,
      solo: false,
      gain: 1,
      pan: 0,
      locked: false,
    },
  ],
  groups: [
    {
      id: 'band',
      name: 'Band',
      muted: false,
      solo: false,
      gain: 0.9,
      trimDb: 2,
      pan: 0.1,
      automation: { cutoff: [{ tick: 0, value: 0.5 }] },
      tone: { bypass: true },
      effects: [{ id: 'fx-band', type: 'overdrive', bypass: false, mix: 30, driveDb: 3 }],
    },
  ],
  patterns: [
    {
      id: 'melody',
      number: 1,
      type: 'piano',
      trackId: 'lead',
      lengthTicks: 1920,
      notes: [
        {
          id: 'm3',
          pitch: 67,
          velocity: 90,
          startTick: 960,
          durationTicks: 960,
          origin: 'user',
          locked: true,
          accent: true,
          lyric: 'ma-',
        },
        {
          id: 'm1',
          pitch: 60,
          velocity: 120,
          startTick: 0,
          durationTicks: 480,
          origin: 'generated',
          locked: false,
          accent: true,
          slide: false,
        },
      ],
    },
    {
      id: 'line',
      type: 'mono',
      lengthTicks: 960,
      notes: (
        [
          ['l1', 36, 0, 300, true],
          ['l2', 43, 240, 240, true],
          ['l3', 38, 480, 120, false],
          ['l4', 50, 480, 480, false],
          ['l5', 41, 480, 60, false],
        ] as const
      ).map(([id, pitch, startTick, durationTicks, slide]) => ({
        id,
        pitch,
        startTick,
        durationTicks,
        slide,
        velocity: 100,
        origin: 'user',
        locked: false,
      })),
    },
    {
      id: 'beat',
      type: 'drums',
      lengthTicks: 480,
      notes: [
        {
          id: 'b1',
          pitch: 36,
          velocity: 127,
          startTick: 0,
          durationTicks: 60,
          origin: 'generated',
          locked: false,
        },
      ],
    },
    {
      id: 'slices',
      loopId: 'loop-2',
      lengthTicks: 480,
      notes: [
        {
          id: 's1',
          pitch: 36,
          velocity: 100,
          startTick: 0,
          durationTicks: 480,
          origin: 'user',
          locked: false,
        },
      ],
    },
    { id: 'empty', lengthTicks: 1, notes: [] },
  ],
  clips: (
    [
      ['c1', 'lead', 'melody', 0, 7680, true, 12],
      ['c2', 'bass', 'line', 960, 2400, true, 0],
      ['c3', 'bass', 'line', 0, 960, false, -12],
      ['c4', 'drums', 'beat', 0, 7680, true, 0],
      ['c5', 'loops', 'slices', 480, 960, false, 0],
      ['c6', 'bass', 'slices', 4800, 100, true, 0],
      ['c7', 'lead', 'empty', 0, 7680, true, 127],
      ['c8', 'lead', 'melody', 7300, 100, false, 0],
    ] as const
  ).map(([id, trackId, patternId, startTick, durationTicks, repeat, transpose]) => ({
    id,
    trackId,
    patternId,
    startTick,
    durationTicks,
    repeat,
    transpose,
  })),
  audio: [
    {
      id: 'take',
      name: 'Take',
      file: { sha256: 'ab'.repeat(32), bytes: 96_044, format: 'wav' },
      frames: 48_000,
      sampleRate: 48_000,
      channels: 1,
      peaks: [0, 128, 255],
    },
  ],
  audioClips: [
    {
      id: 'a2',
      trackId: 'vocals',
      audioId: 'take',
      startTick: 1920,
      durationTicks: 1920,
      offsetFrames: 24_000,
      gainDb: -4.5,
      fadeInTicks: 800,
      fadeOutTicks: 400,
    },
    {
      id: 'a1',
      trackId: 'vocals',
      audioId: 'take',
      startTick: 0,
      durationTicks: 480,
      offsetFrames: 0,
      gainDb: 0,
      fadeInTicks: 0,
      fadeOutTicks: 120,
    },
  ],
  harmony: [
    {
      id: 'chord',
      startTick: 0,
      durationTicks: 1920,
      root: 5,
      quality: 'minor',
      extensions: [7, 9],
      inversion: 1,
    },
  ],
  sections: [
    {
      id: 'drop',
      label: 'Drop',
      role: 'drop',
      startTick: 3840,
      durationTicks: 3840,
      energy: 1,
      chordIds: [],
      manualDuration: true,
    },
    {
      id: 'intro',
      label: 'Intro',
      role: 'pre-chorus',
      startTick: 0,
      durationTicks: 3840,
      energy: 0.25,
      chordIds: ['chord'],
    },
  ],
  lyrics: [
    { id: 'w2', text: 'Second line', startTick: 1920, durationTicks: 960 },
    { id: 'w1', text: 'Ensimmäinen', startTick: 0, durationTicks: 1920 },
  ],
};

const wrong: Json[] = [null, 'x', -1000, 1.5, true, [], {}];

/** Every value of the song once as something else. Most are refused, and the others are kept. */
function everyValue(value: Json, path = ''): Change[][] {
  const here = [
    // A value that says nothing else has every wrong kind, and a list or an object has one.
    ...(value !== null && typeof value === 'object' ? [7] : wrong).map((other) => [
      set(path, other),
    ]),
    ...(path ? [[remove(path)]] : []),
  ];
  const within = Array.isArray(value)
    ? value.map((item, index) => [String(index), item] as const)
    : value && typeof value === 'object'
      ? Object.entries(value)
      : [];
  return [
    ...here,
    ...within.flatMap(([key, item]) => everyValue(item, path ? `${path}/${key}` : key)),
  ];
}

const point = { tick: 0, value: 0.5 };
/** Rules between several values, and the ends of ranges */
const rules: Change[][] = [
  [set('ppq', 960)],
  [set('songEndTick', 1)],
  [remove('songEndTick'), set('tempoMap/0/bpm', 20)],
  [set('tempoMap/0/bpm', 300)],
  [set('tempoMap/0/bpm', 300.0001)],
  [set('durationTicks', 0x0fffffff)],
  [set('durationTicks', 0x10000000)],
  [set('durationTicks', 7000)],
  [set('title', ' \u00a0\ufeff\u2003')],
  [set('title', '\u0085')],
  [set('title', 'x'.repeat(100))],
  [set('title', 'x'.repeat(101))],
  [set('title', '🎵'.repeat(50))],
  [set('title', '🎵'.repeat(51))],
  [set('projectId', '-x')],
  [set('projectId', 'ä')],
  [set('projectId', 'x'.repeat(100))],
  [set('projectId', 'x'.repeat(101))],
  [set('projectId', 'x\n')],
  [set('projectId', 'lead')],
  [set('tracks/0/id', 'bass')],
  [set('revisionId', Number.MAX_SAFE_INTEGER)],
  [set('tracks', []), set('patterns', []), set('clips', []), remove('audioClips')],
  // Sounds of the first sound set
  ...['sub', 'deep', 'arp', 'pad', 'pluck'].map((id) => [
    set('tracks/1/presetId', id),
    remove('tracks/1/tb303'),
  ]),
  [set('tracks/1/presetId', null)],
  [set('tracks/1/presetId', null), set('tracks/1/role', 'chords')],
  [set('tracks/1/presetId', null), set('tracks/1/role', 'lead')],
  [set('tracks/2/presetId', 'sub')],
  [set('tracks/0/presetId', 'pad')],
  // Kinds of tracks
  [set('tracks/0/presetId', 'audio')],
  [set('tracks/4/presetId', 'ukko')],
  [set('tracks/4/channel', 9)],
  [set('tracks/4/workflow', 'pattern')],
  [set('tracks/4/workflow', 'timeline')],
  [set('tracks/4/editor', 'piano')],
  [set('tracks/3/presetId', 'ukko')],
  [set('tracks/3/channel', 9)],
  [set('tracks/3/moreLoops', [])],
  [remove('tracks/3/sampler')],
  [remove('tracks/3/sampler'), remove('tracks/3/moreLoops')],
  [remove('tracks/3/sampler'), remove('tracks/3/moreLoops'), remove('patterns/3/loopId')],
  [set('tracks/3/sampler/slices', [])],
  [set('tracks/3/sampler/start', 8001)],
  [set('tracks/3/sampler/slices/1/frames', 27_901)],
  [set('tracks/3/sampler/slices/1/tick', 61_440)],
  [set('tracks/3/sampler/audioId', 'other')],
  [set('tracks/3/moreLoops/0/audioId', 'other')],
  [fill('tracks/3/sampler/slices', 93, { start: 0, frames: 1, tick: 0 })],
  // Groups and sidechains
  [set('tracks/0/groupId', 'nobody')],
  [set('tracks/3/groupId', 'band')],
  [set('tracks/2/groupId', 'band')],
  [set('tracks/0/effects/3/sidechainTrackId', 'lead')],
  [set('tracks/0/effects/3/sidechainTrackId', 'nobody')],
  [set('tracks/0/effects/3/sidechainTrackId', 'band')],
  [remove('tracks/0/groupId'), set('tracks/0/effects/3/sidechainTrackId', 'band')],
  [
    set('groups/1', {
      id: 'other',
      name: 'Other',
      muted: false,
      solo: false,
      gain: 1,
      pan: 0,
    }),
    set('tracks/0/effects/3/sidechainTrackId', 'other'),
    set('tracks/2/groupId', 'other'),
  ],
  [
    set('groups/1', { id: 'other', name: 'Other', muted: false, solo: false, gain: 1, pan: 0 }),
    set('tracks/0/effects/3/sidechainTrackId', 'other'),
    set('tracks/2/groupId', 'other'),
    set('tracks/2/effects', [
      {
        id: 'fx-other',
        type: 'compressor',
        bypass: true,
        mix: 100,
        thresholdDb: 0,
        ratio: 1,
        attackMs: 1,
        releaseMs: 10,
        makeupDb: 0,
        sidechainTrackId: 'band',
      },
    ]),
  ],
  [set('groups/0/automation/velocity', [point])],
  [set('groups/0/automation/turso.wobble', [point])],
  [fill('groups', 65, {})],
  // Lanes
  [set('tracks/0/automation/pan', [point, point])],
  [set('tracks/0/automation/pan', [{ tick: 7680, value: 0 }])],
  [set('tracks/0/automation/pan', [{ tick: 0, value: 1.01 }])],
  [set('tracks/0/automation/turso.wobble/0/value', 1e6)],
  [set('tracks/0/automation/turso.wobble/0/value', -1_000_001)],
  [set('tracks/1/automation/channel.cutoff/0/value', 2)],
  [set('tracks/1/automation/channel.resonance', [{ tick: 0, value: 2 }])],
  [set('tracks/1/automation/channel.cutoffs', [{ tick: 0, value: 2 }])],
  ...['Turso.x', 'turso.', 'turso.1x', 'a--b.x', 'a-b.x1', 'a.b.c', `a.${'x'.repeat(33)}`].map(
    (name) => [set(`tracks/1/automation/${name}`, [{ tick: 0, value: 2 }])],
  ),
  [fill('tracks/0/automation/pan', MAX_LANE_POINTS + 1, point)],
  [fill('groups/0/automation/pan', MAX_LANE_POINTS + 1, point), set('groups/0/name', 5)],
  [set('tracks/1/automation', Object.fromEntries(many(65, (index) => [`x.c${index}`, []])))],
  // Instruments and effects
  [set('tracks/0/patch/values', Object.fromEntries(many(129, (index) => [`c${index}`, 1])))],
  [set('tracks/0/patch/values', { 'a b': 1 })],
  [set('tracks/0/patch/values', { a: 1_000_001 })],
  [fill('tracks/0/effects', 7, {})],
  [set('tracks/0/effects/1/type', 'flanger')],
  [set('tracks/0/effects/0/timeMs', 20)],
  [set('tracks/0/effects/0/timeMs', 1001)],
  ...['036', '36.0', '128', '-1', '', '+5', '1e1'].map((pitch) => [
    set('tracks/2/drumLevels', { [pitch]: 1 }),
  ]),
  [set('tracks/2/drumLevels', {})],
  [set('tracks/2/drumLevels/42', 2.01)],
  [set('tracks/2/drumShapes', { 40: {} })],
  [set('tracks/2/drumShapes', { 38: { body: 1 } })],
  [set('tracks/2/drumShapes', { 36: { fall: 4.1 } })],
  [set('tracks/2/drumShapes', { 36: { tune: 0 }, 46: {} })],
  [set('tracks/0/tone', {})],
  [set('tracks/0/tone', { eq: {} })],
  [set('tracks/0/tone', { eq: { mid: {} } })],
  [set('tracks/0/tone', { eq: { highMid: { hz: 20_000, gainDb: 18, q: 10 } }, bypass: true })],
  [set('tracks/0/tone/lowCut/slope', 36)],
  // Notes, patterns and clips
  [set('patterns/0/notes/0/lyric', 'a\tb')],
  [set('patterns/0/notes/0/lyric', 'a\u200bb')],
  [set('patterns/0/notes/0/lyric', 'a\u2028b')],
  [set('patterns/0/notes/0/lyric', 'x'.repeat(200))],
  [set('patterns/0/notes/0/lyric', 'x'.repeat(201))],
  [set('patterns/0/notes/0/durationTicks', 961)],
  [set('patterns/0/loopId', 'lead')],
  [set('patterns/0/type', 'drums')],
  [set('patterns/2/type', 'mono')],
  [set('patterns/0/trackId', 'drums')],
  [set('patterns/0/trackId', 'vocals')],
  [set('patterns/4/trackId', 'vocals')],
  [set('patterns/0/trackId', 'nobody')],
  [set('clips/0/trackId', 'vocals')],
  [set('clips/0/trackId', 'nobody')],
  [set('clips/0/patternId', 'nobody')],
  [set('clips/0/transpose', 61)],
  [set('clips/0/transpose', 60)],
  [set('clips/0/transpose', -61)],
  [set('patterns/2/lengthTicks', 60)],
  [set('durationTicks', 24_000_000), set('clips/3/durationTicks', 24_000_000)],
  [set('durationTicks', 100_000_000), set('clips/3/durationTicks', 100_000_000)],
  [set('durationTicks', 200_000_000), set('clips/6/durationTicks', 200_000_000)],
  [remove('tracks/1/editor')],
  [set('tracks/1/editor', 'piano')],
  // Recordings
  [set('audio/0/file/format', 'flac')],
  [set('audio/0/file/format', 'mp3'), set('audio/0/file/bytes', 67_108_865)],
  [set('audio/0/file/sha256', 'AB'.repeat(32))],
  [set('audio/0/frames', 24_000)],
  [set('audioClips/0/offsetFrames', 48_000)],
  [set('audioClips/0/offsetFrames', 47_999)],
  [set('audioClips/0/fadeOutTicks', 1121)],
  [set('audioClips/0/fadeInTicks', 333), set('audioClips/0/gainDb', 12)],
  [set('audioClips/0/trackId', 'lead')],
  [remove('audio')],
  // Chords, sections and lines
  [set('sections/1/chordIds', ['chord', 'chord'])],
  [set('sections/0/chordIds', ['chord'])],
  [set('sections/1/chordIds', ['nobody'])],
  [set('lyrics/1/durationTicks', 1921)],
  [set('lyrics/0/text', 'a\u00adb')],
  [set('lyrics/0/durationTicks', 5761)],
];

function many<T>(count: number, make: (index: number) => T) {
  return Array.from({ length: count }, (_, index) => make(index));
}

function changed(project: Json, changes: readonly Change[]): Json {
  const root = { project: structuredClone(project) } as Record<string, Json>;
  for (const change of changes) {
    const path = change.path ? ['project', ...change.path.split('/')] : ['project'];
    const key = path.pop()!;
    const parent = path.reduce((at, part) => at[part] as Record<string, Json>, root);
    if ('remove' in change) {
      if (Array.isArray(parent)) parent.splice(Number(key), 1);
      else delete parent[key];
    } else {
      parent[key] = structuredClone(
        'value' in change ? change.value : Array<Json>(change.copies).fill(change.of),
      );
    }
  }
  return root.project;
}

type Parts = Record<string, unknown>;
/** The parts of an answer that differ from the one for the song as it is. A missing one is null. */
const differing = (answer: object, from: object) =>
  Object.fromEntries(
    [...new Set([...Object.keys(from), ...Object.keys(answer)])].flatMap((key) => {
      const part = (answer as Parts)[key] ?? null;
      return JSON.stringify(part) === JSON.stringify((from as Parts)[key] ?? null)
        ? []
        : [[key, part]];
    }),
  );

/** A fingerprint of the notes of a track, from their numbers alone */
export function noteHash(notes: CompiledArrangement['tracks'][number]['notes']) {
  let hash = 0x811c9dc5;
  for (const { tick, duration, pitch, velocity, slideFrom = 255, slide = false } of notes) {
    for (const value of [tick, duration, pitch, velocity, slideFrom, Number(slide)])
      hash = Math.imul(hash ^ value, 0x01000193) >>> 0;
  }
  return hash;
}

const EXAMPLES = ['clockwork-picnic', 'pocket-quest', 'warehouse-sunrise'];

const byteHash = (bytes: Uint8Array) =>
  bytes.reduce((hash, byte) => Math.imul(hash ^ byte, 0x01000193) >>> 0, 0x811c9dc5);

/** MIDI files of the song with different sounds on its first track */
function midi() {
  const sounds: Change[][] = [
    [],
    [set('title', 'Another'), set('tempoMap/0/bpm', 97.3)],
    ...['gm-001', 'gm-128-gunshot', 'gm-129', 'gm-000', 'gm-05', 'gm-005x', 'other'].map(
      (program) => [
        set('tracks/0/presetId', 'general-midi'),
        set('tracks/0/patch', { program, values: {} }),
      ],
    ),
    [set('tracks/0/presetId', 'general-midi'), remove('tracks/0/patch')],
  ];
  return sounds.map((changes) => ({
    changes,
    file: Buffer.from(exportMidi(validateProject(changed(song, changes)))).toString('hex'),
  }));
}

async function examples() {
  const songs = [];
  for (const name of EXAMPLES) {
    const file = new URL(`../examples/songs/${name}.aeon`, import.meta.url);
    const { project } = await openProjectFile(new Blob([readFileSync(file)]));
    const { title, duration, sections, tracks } = compileProject(project);
    songs.push({
      name,
      title,
      duration,
      midi: byteHash(exportMidi(project)),
      sections: sections.length,
      tracks: tracks.map(({ id, notes }) => ({ id, notes: notes.length, hash: noteHash(notes) })),
    });
  }
  return songs;
}

function lanes() {
  const lanes: AutomationPoint[][] = [
    [],
    [{ tick: 100, value: 0.25 }],
    [{ tick: 100, value: 0.25, hold: true }],
    [
      { tick: 0, value: 0.1 },
      { tick: 100, value: 0.9, hold: true },
      { tick: 101, value: 0.3, hold: true },
      { tick: 300, value: 0.7 },
      { tick: 333, value: -4 },
    ],
  ];
  const ticks = [-1, 0, 0.5, 99.9, 100, 100.5, 101, 200, 299, 299.5, 300, 317.3, 333, 1000];
  return lanes.map((points) => ({
    points,
    lines: linePoints(points),
    at: ticks.map((tick) => ({
      tick,
      value: automationValue(points, tick, 0.6),
      stepped: steppedValue(points, tick, 0.6),
      holds: holdsAt(points, tick),
    })),
  }));
}

/** Without the last digits, in which processors differ */
const steady = (points: readonly AutomationPoint[]) =>
  points.map((point) => ({ ...point, value: Math.round(point.value * 1e9) / 1e9 }));

/** Lanes after edits and recordings, which the app in Rust makes the same way */
function laneEdits() {
  const lane: AutomationPoint[] = [
    { tick: 0, value: 0.2 },
    { tick: 480, value: 0.8, hold: true },
    { tick: 960, value: 0.4 },
    { tick: 1900, value: 1 },
  ];
  const turned = (cycle: number, ticks: readonly number[]) =>
    ticks.map((tick, index) => ({ cycle, tick, value: ((index * 37 + cycle * 11) % 100) / 100 }));
  const takes = [
    { samples: [], end: { cycle: 0, tick: 9 } },
    { samples: turned(0, [0]), end: { cycle: 0, tick: 0 } },
    { samples: turned(0, [300, 320, 340, 700, 701, 702]), end: { cycle: 0, tick: 980 } },
    { samples: turned(0, [1800, 1850]), end: { cycle: 1, tick: 100 } },
    { samples: turned(0, [1800, 1850]), end: { cycle: 3, tick: 400 } },
    {
      samples: [...turned(0, [1000, 1040, 1919]), ...turned(1, [960, 1000, 1500])],
      end: { cycle: 2, tick: 965 },
    },
    // The marker was moved back in the same pass.
    { samples: turned(0, [1500, 1510, 1000, 1030]), end: { cycle: 0, tick: 1200 } },
    {
      samples: Array.from({ length: 60 }, (_, at) => ({
        cycle: 0,
        tick: 961 + at * 15,
        value: Math.round(50 + 49 * Math.sin(at / 7)) / 100,
      })),
      end: { cycle: 0, tick: 1899 },
    },
  ];
  const ranges = [
    { start: 0, end: 1920 },
    { start: 960, end: 1920 },
  ];
  const recorded = takes.flatMap(({ samples, end }) =>
    [lane, []].flatMap((lane) =>
      // A place outside of the range never plays.
      ranges
        .filter(({ start }) => [...samples, end].every(({ tick }) => tick >= start))
        .map((range) => ({
          lane,
          samples,
          end,
          range,
          lines: steady(
            recordAutomation(lane, samples, end, { range, duration: 1920, base: 0.6, ramp: 60 }),
          ),
          steps: recordSteps(lane, samples, { grid: 120, end: range.end }),
        })),
    ),
  );
  const moves = [-50, 0, 481, 700, 959, 5000].flatMap((tick) =>
    lane.map((_, index) => ({
      index,
      tick,
      points: moveAutomationPoint(lane, index, { tick, value: 0.5 }, 1920),
    })),
  );
  const line = Array.from({ length: 40 }, (_, at) => ({
    tick: at * 10,
    value: Math.round(Math.abs(((at * 7) % 40) - 20)) / 20,
  }));
  return {
    lane,
    line,
    recorded,
    moves,
    put: [0, 5, 960, 1919].map((tick) => putAutomationPoint(lane, { tick, value: 0.3 })),
    simple: [0.01, 0.2, 0.6].map((by) => ({ by, points: simplifyAutomation(line, by) })),
    pans: [0, 0.1, 0.123456789, 0.5, 0.77, 1].map((value) => [value, panOfLane(value)]),
  };
}

function arpeggios() {
  const notes: PlayedNote[] = [
    { tick: 0, pitch: 48, velocity: 90, duration: 1900 },
    { tick: 0, pitch: 55, velocity: 80, duration: 960 },
    { tick: 30, pitch: 60, velocity: 70, duration: 700 },
    { tick: 1000, pitch: 120, velocity: 60, duration: 1000 },
    { tick: 1300, pitch: 48, velocity: 50, duration: 200 },
    { tick: 3100, pitch: 64, velocity: 100, duration: 410 },
  ];
  const directions: Arpeggio['direction'][] = ['up', 'down', 'up-down', 'random'];
  const settings = directions.flatMap((direction, index): Arpeggio[] => [
    { direction, division: 16, octaves: 1 + index, gate: 65, seed: index * 1_234_567 },
    { direction, division: index % 2 ? 24 : 12, octaves: 2, gate: 100, seed: 4_294_967_295 },
  ]);
  return settings.flatMap((arpeggio) =>
    [0, 611].map((start) => ({
      notes,
      start,
      end: 3400,
      arpeggio,
      steps: [...arpeggiate(notes, 480, { start, end: 3400 }, arpeggio)],
    })),
  );
}

/** Mute and solo of two tracks in a group, one outside, and the group, in every combination */
function switches() {
  return many(256, (bits) => {
    const on = (bit: number) => !!(bits & (1 << bit));
    const channel = (index: number) => ({ muted: on(index * 2), solo: on(index * 2 + 1) });
    const { tracks, groups, unheard } = silences(
      [{ ...channel(0), groupId: 'g' }, { ...channel(1), groupId: 'g' }, channel(2)],
      [{ ...channel(3), id: 'g' }],
    );
    return [...tracks, groups.get('g')!, ...unheard].map(Number).join('');
  });
}

function words() {
  const pieces = ['ma-', 'chine', undefined, ' la ', 'hel', '-', 'so-', undefined, 'lo--', 'end-'];
  const notes = pieces.map((lyric, index) => ({
    tick: Math.floor(index / 1.5) * 10,
    ...(lyric !== undefined && { lyric }),
  }));
  return { notes, sung: [...sungLyrics(notes)].map(([tick, sung]) => ({ tick, ...sung })) };
}

export async function projectCases() {
  const project = validateProject(song);
  const compiled = compileProject(project);
  const cases = [...rules, ...everyValue(song)].map((changes) => {
    try {
      const answer = validateProject(changed(song, changes));
      return {
        changes,
        project: differing(answer, project),
        compiled: differing(compileProject(answer), compiled),
      };
    } catch (error) {
      return { changes, error: (error as Error).message };
    }
  });
  // One case on a line, so that a difference can be read.
  const lines = (items: readonly unknown[]) =>
    `[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]`;
  const parts = {
    song: JSON.stringify(song),
    project: JSON.stringify(project),
    compiled: JSON.stringify(compiled),
    cases: lines(cases),
    midi: lines(midi()),
    examples: lines(await examples()),
    lanes: lines(lanes()),
    laneEdits: JSON.stringify(laneEdits()),
    arpeggios: lines(arpeggios()),
    switches: lines(switches()),
    words: JSON.stringify(words()),
  };
  const body = Object.entries(parts).map(([name, value]) => `"${name}": ${value}`);
  return `{\n${body.join(',\n')}\n}\n`;
}
