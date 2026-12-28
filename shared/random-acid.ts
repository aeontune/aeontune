import { DEFAULT_TB303, tb303CutoffPosition } from './tb303-settings.js';
import type { Tb303Settings } from './tb303-settings.js';
import { PROJECT_SCHEMA_VERSION, validateProject } from './project.js';
import type { AutomationPoint, Clip, Pattern, Project, ProjectNote } from './project.js';

// Ported from the Random Acid Song generator of the Monolith Player.
// The order of the random draws is part of the format: changing it changes every seed.

export const MAX_ACID_SEED = 2 ** 32 - 1;
const STEPS = 16;
const PPQ = 480;
const STEP = PPQ / 4;
const BAR = STEP * STEPS;
/** Notes sound for a little over half of their step unless they slide into the next one. */
const GATE = Math.round(STEP * 0.55);

/** A bar without a pattern in the order of a song */
const REST = -1;

type Random = () => number;
interface Line {
  /** MIDI pitch of each step, or 0 for a rest */
  pitches: number[];
  accents: boolean[];
  /** The step glides from the one before it */
  slides: boolean[];
}
type Beat = Partial<Record<DrumId, string>>;
type DrumId = keyof typeof DRUMS;

const DRUMS = { bd: 36, rs: 37, sd: 38, cp: 39, ch: 42 } as const;

const SCALES = [
  { degrees: [0, 3, 5, 7, 10], mode: 'minor' },
  { degrees: [0, 2, 3, 5, 7, 8, 10], mode: 'minor' },
  { degrees: [0, 1, 3, 5, 7, 8, 10], mode: 'minor' },
  { degrees: [0, 1, 4, 5, 7, 8, 10], mode: 'major' },
] as const;

function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function generator(random: Random) {
  const chance = (odds: number) => random() < odds;
  const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  const steps = <T>(value: (step: number) => T) =>
    Array.from({ length: STEPS }, (_, i) => value(i));

  /** Accents and slides for a row of notes. A slide needs a note before it to glide from. */
  function dressed(pitches: number[], sliding: number): Line {
    const top = Math.max(...pitches);
    return {
      pitches,
      accents: pitches.map((pitch) => pitch > 0 && chance(pitch === top ? 0.6 : 0.25)),
      slides: pitches.map(
        (pitch, step) => pitch > 0 && step > 0 && pitches[step - 1] > 0 && chance(sliding),
      ),
    };
  }

  /** Mostly the root, with octave jumps, accents and slides */
  function line(root: number, scale: readonly number[], density: number, sliding: number): Line {
    const pitches = steps((step) => {
      if (step > 0 && !chance(density)) return 0;
      const degree = chance(0.4) ? 0 : pick(scale);
      return root + degree + 12 * (chance(0.3) ? between(1, 1) : 0);
    });
    return dressed(pitches, sliding);
  }

  /** The same line with a few steps changed. Unchanged steps keep their accents. */
  function varied(
    base: Line,
    root: number,
    scale: readonly number[],
    changes: number,
    sliding: number,
  ): Line {
    const pitches = [...base.pitches];
    for (let change = 0; change < changes; change++) {
      const step = between(1, STEPS - 1);
      pitches[step] = chance(0.25) ? 0 : root + pick(scale) + 12 * between(0, 1);
    }
    const next = dressed(pitches, sliding);
    return {
      ...next,
      accents: pitches.map((pitch, step) =>
        pitch === base.pitches[step] ? base.accents[step] : next.accents[step],
      ),
    };
  }

  /** The same line with only some of its notes, always including the first */
  function thinned(base: Line, keep: number): Line {
    const pitches = base.pitches.map((pitch, step) => (step === 0 || chance(keep) ? pitch : 0));
    return {
      pitches,
      accents: pitches.map((pitch, step) => pitch > 0 && base.accents[step]),
      slides: pitches.map(
        (pitch, step) => pitch > 0 && step > 0 && pitches[step - 1] > 0 && base.slides[step],
      ),
    };
  }

  /** A run up and down the scale that leads from one part to the next */
  function run(root: number, scale: readonly number[]): Line {
    const ladder = [0, 12, 24].flatMap((octave) => scale.map((degree) => root + degree + octave));
    const turn = between(7, 11);
    const stride = between(1, 2);
    let rung = 0;
    const pitches = steps((step) => {
      const pitch = ladder[Math.min(ladder.length - 1, Math.max(0, rung))];
      if (chance(0.7)) rung += step < turn ? stride : -stride;
      return pitch;
    });
    return {
      pitches,
      accents: steps((step) => step >= 4 && step < 12 && chance(0.8)),
      slides: steps((step) => step > 0 && chance(0.5)),
    };
  }

  const digit = (low: number, high: number) => String(between(low, high));

  /** One bar of drums as a loudness digit per step, around a kick on each beat */
  function beat(busy: number) {
    const row = (hit: (step: number) => string | false) =>
      steps((step) => hit(step) || '.').join('');
    const backbeat = chance(0.6);
    const claps = pick<readonly number[]>([[], [], [4, 12], [12], [14]]);
    const rims = between(3, 6);
    const turned = between(0, STEPS - 1);
    const rimAt = (step: number) => ((step + turned) * rims) % STEPS < rims;
    return {
      bd: row((step) =>
        step % 4 === 0
          ? digit(step % 8 ? 6 : 8, 9)
          : step > 8 && step % 2 === 0 && chance(0.12) && digit(4, 6),
      ),
      sd: row((step) =>
        step % 8 === 4
          ? backbeat && digit(3, 8)
          : step % 4 > 0 && chance(busy * 0.25) && digit(3, 7),
      ),
      rs: row((step) => rimAt(step) && step % 4 > 0 && digit(3, 8)),
      ch: row((step) =>
        step % 4 === 2
          ? chance(0.92) && digit(8, 9)
          : chance(step % 2 ? busy : busy / 3) && digit(2, 6),
      ),
      cp: row((step) => claps.includes(step) && digit(4, 8)),
    };
  }

  /** The same bar with a snare roll at its end */
  function fill(bar: ReturnType<typeof beat>) {
    const from = between(11, 13);
    const sd = Array.from(bar.sd, (hit, step) =>
      step >= from && chance(0.8) ? String(Math.min(9, 4 + (step - from) + between(0, 1))) : hit,
    ).join('');
    return { ...bar, sd, ch: bar.ch.slice(0, from) + '.'.repeat(STEPS - from) };
  }

  /** A snare roll that grows through the bar */
  const roll = () =>
    steps((step) => String(Math.min(9, 2 + Math.floor(step / 2) + between(0, 1)))).join('');

  return { chance, between, pick, line, varied, thinned, run, beat, fill, roll };
}

type Part = {
  label: string;
  role: Project['sections'][number]['role'];
  energy: number;
  bars: number;
};

/** The arrangement as pattern numbers per bar, before it becomes a project */
export function writeAcid(seed: number) {
  const { chance, between, pick, line, varied, thinned, run, beat, fill, roll } = generator(
    seeded(seed),
  );
  const { degrees: scale, mode } = pick(SCALES);
  const low = between(26, 31);
  const high = low + 24;
  const pair = (root: number, density: number, sliding: number) => {
    const first = line(root, scale, density, sliding);
    return [first, varied(first, root, scale, between(2, 5), sliding)];
  };

  // Bass: 0 thin, 1-6 three lines and their variations, 7 and 8 runs, 9 sparse
  const lines = [
    ...pair(low, between(55, 75) / 100, 0.25),
    ...pair(low, between(50, 70) / 100, 0.3),
    ...pair(low, between(70, 90) / 100, 0.35),
  ];
  const bass = [
    thinned(lines[0], 0.35),
    ...lines,
    run(low, scale),
    run(low, scale),
    thinned(lines[0], 0.2),
  ];

  // Lead: 0 thin, 1-8 four lines and their variations from sparse to busy, 9 the peak
  const stabs = pair(high, between(35, 55) / 100, 0.1);
  const lead = [
    thinned(stabs[0], 0.6),
    ...stabs,
    ...pair(high, between(25, 40) / 100, 0.15),
    ...pair(high, between(55, 75) / 100, 0.35),
    ...pair(high, between(60, 80) / 100, 0.45),
    line(high, scale, between(80, 95) / 100, 0.5),
  ];

  // Drums: 0 kick, 1 kick and hat, 2-7 three beats and their fills, 8 no kick or snare, 9 a roll
  const busy = between(15, 60) / 100;
  const beats = [beat(busy), beat(busy), beat(Math.min(0.7, busy + 0.15))];
  const drums: Beat[] = [
    { bd: beat(0).bd },
    { bd: beats[0].bd, ch: beats[0].ch },
    ...beats.flatMap((bar) => [bar, fill(bar)]),
    { rs: beats[0].rs, ch: beats[0].ch, cp: beats[0].cp },
    { bd: beats[0].bd, sd: roll() },
  ];

  // 60 to 90 bars: an intro, parts of eight bars, and an outro that takes the remainder
  const total = between(60, 90);
  const ending = 4 + ((total - 20) % 8);
  const count = (total - 16 - ending) / 8;
  const peaks = count < 7 ? 2 : 3;
  const mains = count - 1 - peaks;

  const order = { drums: [] as number[], bass: [] as number[], lead: [] as number[] };
  const cut = { bass: [] as number[], lead: [] as number[] };
  const at = { bass: -300, lead: -4200 };
  const parts: Part[] = [];
  const times = (pattern: number, bars: number) => Array.from({ length: bars }, () => pattern);
  const eight = (first: number, second: number, last: number) => [
    ...times(first, 3),
    second,
    ...times(first, 3),
    last,
  ];
  function part(
    label: string,
    role: Part['role'],
    energy: number,
    rows: typeof order,
    bassTo: number,
    leadTo: number,
  ) {
    const bars = rows.drums.length;
    parts.push({ label, role, energy, bars });
    for (const id of ['drums', 'bass', 'lead'] as const) order[id].push(...rows[id]);
    for (const [id, to] of [
      ['bass', bassTo],
      ['lead', leadTo],
    ] as const) {
      for (let bar = 1; bar <= bars; bar++) {
        cut[id].push(Math.round((at[id] + ((to - at[id]) * bar) / bars) / 50) * 50);
      }
      at[id] = to;
    }
  }

  part(
    'Intro',
    'intro',
    0.2,
    { drums: times(0, 8), bass: [...times(REST, 4), ...times(0, 4)], lead: times(REST, 8) },
    -100,
    -4200,
  );
  part(
    'Beat in',
    'build',
    0.45,
    {
      drums: [...times(1, 7), 3],
      bass: [...times(1, 7), 7],
      lead: [...times(REST, 4), ...times(0, 4)],
    },
    50,
    -3000,
  );
  for (let main = 0; main < mains; main++) {
    const turn = main % 2;
    const groove = 2 + turn * 2;
    part(
      `Main ${main + 1}`,
      turn ? 'b' : 'a',
      0.65,
      {
        drums: [
          ...times(groove, 3),
          chance(0.3) ? groove + 1 : groove,
          ...times(groove, 3),
          groove + 1,
        ],
        bass: eight(1 + turn * 2, 2 + turn * 2, pick([7, 8])),
        lead: eight(1 + turn * 2, 2 + turn * 2, 2 + turn * 2),
      },
      between(-150, 200),
      main ? between(0, 900) : 200,
    );
  }
  at.lead = -3600;
  part(
    'Breakdown',
    'breakdown',
    0.35,
    {
      drums: [...times(8, 4), ...times(9, 4)],
      bass: [...times(9, 7), 8],
      lead: [...times(3, 4), ...times(4, 4)],
    },
    100,
    1200,
  );
  for (let peak = 0; peak < peaks; peak++) {
    const groove = [6, pick([2, 4]), 6][peak];
    part(
      `Peak ${peak + 1}`,
      'drop',
      peak === peaks - 1 ? 1 : 0.9,
      {
        drums: eight(groove, groove, groove + 1),
        bass: eight(5, 6, pick([7, 8])),
        lead:
          peak === peaks - 1
            ? [...eight(peak === 2 ? 9 : 7, 8, 8).slice(0, 4), ...times(9, 4)]
            : eight(5 + peak * 2, 6 + peak * 2, 6 + peak * 2),
      },
      between(50, 300),
      between(800, 1600),
    );
  }
  const half = Math.ceil(ending / 2);
  part(
    'Outro',
    'outro',
    0.25,
    {
      drums: [...times(1, half), ...times(0, ending - half)],
      bass: [...times(0, half), ...times(9, ending - half)],
      lead: [...times(0, half), ...times(REST, ending - half)],
    },
    -300,
    -3500,
  );
  return { root: low % 12, mode, total, parts, patterns: { drums, bass, lead }, order, cut };
}

export type AcidSong = ReturnType<typeof writeAcid>;

function lineNotes({ pitches, accents, slides }: Line) {
  return pitches.flatMap((pitch, step) => {
    if (!pitch) return [];
    // Monolith marks the note a slide ends on. AeonTune marks the note it leaves from.
    const slide = slides[step + 1] ?? false;
    return {
      startTick: step * STEP,
      durationTicks: slide ? STEP : GATE,
      pitch,
      velocity: 76,
      ...(accents[step] && { accent: true }),
      ...(slide && { slide: true }),
    };
  });
}

function drumNotes(bar: Beat) {
  return (Object.keys(DRUMS) as DrumId[]).flatMap((id) =>
    Array.from(bar[id] ?? '').flatMap((hit, step) =>
      hit === '.'
        ? []
        : {
            startTick: step * STEP,
            durationTicks: STEP,
            pitch: DRUMS[id],
            velocity: Math.max(1, Math.round((Number(hit) / 9) * 127)),
          },
    ),
  );
}

/** Notes for one new bar of drums, or of an acid line in a key */
export function randomAcidNotes(
  part: 'drums' | 'bass' | 'lead',
  seed: number,
  key: Project['key'],
  ppq: Project['ppq'],
): Omit<ProjectNote, 'id'>[] {
  const { between, pick, line, beat } = generator(seeded(seed));
  let notes;
  if (part === 'drums') notes = drumNotes(beat(between(15, 70) / 100));
  else {
    const { degrees } = pick(SCALES.filter(({ mode }) => mode === key.mode));
    const root = 24 + key.root + (part === 'lead' ? 24 : 0);
    notes = lineNotes(line(root, degrees, between(40, 90) / 100, between(10, 45) / 100));
  }
  const scale = ppq / PPQ;
  return notes.map((note) => ({
    ...note,
    startTick: note.startTick * scale,
    durationTicks: note.durationTicks * scale,
    origin: 'generated',
    locked: false,
  }));
}

/** Convert the filter position of each bar, in cents from a base frequency, to a cutoff lane. */
function cutoffLane(cents: readonly number[], hz: number): AutomationPoint[] {
  return cents.map((value, bar) => {
    const position = tb303CutoffPosition(hz * 2 ** (value / 1200));
    return { tick: bar * BAR, value: Math.round(position * 1e4) / 1e4 };
  });
}

export function composeRandomAcid(
  { seed, title, bpm }: { seed: number; title: string; bpm: number },
  projectId: string,
): Project {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_ACID_SEED) {
    throw new Error('Invalid random seed');
  }
  if (!Number.isInteger(bpm) || bpm < 100 || bpm > 160) throw new Error('Invalid tempo');
  const song = writeAcid(seed);
  const patterns: Pattern[] = [];
  const clips: Clip[] = [];
  let bar = 0;
  const sections = song.parts.map(({ label, role, energy, bars }, index) => {
    const startTick = bar * BAR;
    bar += bars;
    return {
      id: `section-${index + 1}`,
      label,
      role,
      energy,
      startTick,
      durationTicks: bars * BAR,
      chordIds: [],
    };
  });
  const partStarts = new Set(sections.map(({ startTick }) => startTick / BAR));

  // Repeated bars share one pattern and become one repeating clip within each part.
  function place(id: 'drums' | 'bass' | 'lead', type: 'drums' | 'mono') {
    // The bank keeps every pattern under its original number, also those the song leaves out.
    song.patterns[id].forEach((source, number) => {
      const notes = id === 'drums' ? drumNotes(source as Beat) : lineNotes(source as Line);
      patterns.push({
        id: `pattern-${id}-${number + 1}`,
        lengthTicks: BAR,
        type,
        trackId: id,
        notes: notes.map((note, index): ProjectNote => ({
          id: `note-${id}-${number + 1}-${index + 1}`,
          ...note,
          origin: 'generated',
          locked: false,
        })),
      });
    });
    const order = song.order[id];
    for (let start = 0, end = 0; start < order.length; start = end) {
      const number = order[start];
      do end++;
      while (end < order.length && order[end] === number && !partStarts.has(end));
      if (number === REST) continue;
      clips.push({
        id: `clip-${id}-${start + 1}`,
        trackId: id,
        patternId: `pattern-${id}-${number + 1}`,
        startTick: start * BAR,
        durationTicks: (end - start) * BAR,
        repeat: end - start > 1,
        transpose: 0,
      });
    }
  }
  place('drums', 'drums');
  place('bass', 'mono');
  place('lead', 'mono');

  const base = {
    workflow: 'pattern',
    kind: 'midi',
    muted: false,
    solo: false,
    locked: false,
  } as const;
  // The lead starts lower than in Monolith, because the knob ends at 2.4 kHz and the envelope of
  // the TB-303 opens the filter further.
  const synth = (id: 'bass' | 'lead', hz: number, knobs: Partial<Tb303Settings>) => {
    const cutoff = cutoffLane(song.cut[id], hz);
    return {
      editor: 'mono' as const,
      presetId: 'acid',
      tb303: { ...DEFAULT_TB303, ...knobs, cutoff: cutoff[0].value },
      automation: { cutoff },
    };
  };
  return validateProject({
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId,
    title,
    revisionId: 0,
    ppq: PPQ,
    durationTicks: song.total * BAR,
    tempoMap: [{ startTick: 0, bpm }],
    meterMap: [{ startTick: 0, numerator: 4, denominator: 4 }],
    key: { root: song.root, mode: song.mode },
    sections,
    tracks: [
      {
        ...base,
        id: 'drums',
        name: 'Drum machine',
        role: 'drums',
        editor: 'drums',
        presetId: 'tr-909',
        channel: 9,
        gain: 0.9,
        pan: 0,
      },
      {
        ...base,
        id: 'bass',
        name: 'Acid bass',
        role: 'bass',
        channel: 0,
        gain: 0.9,
        pan: 0,
        ...synth('bass', 457, {}),
      },
      {
        ...base,
        id: 'lead',
        name: 'Acid lead',
        role: 'lead',
        channel: 1,
        gain: 0.7,
        pan: 0,
        ...synth('lead', 1000, { wave: 'square', resonance: 0.65, envMod: 0.4 }),
      },
    ],
    patterns,
    clips,
    harmony: [],
  });
}
