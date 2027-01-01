import { DEFAULT_TB303 } from '../shared/tb303-settings.js';
import type { AudioAsset, Project } from '../shared/project.js';
import { hits, line, Song, swung, times, words } from './example-song-kit.js';
import type { Draft, Sound } from './example-song-kit.js';

/*
 * What the Instruments page of the site plays: a few bars for every instrument that makes a sound
 * of its own. Original music written for AeonTune, played by one track without channel effects,
 * so that a visitor hears the instrument alone. `write-instrument-samples.ts` renders them.
 */

export interface InstrumentSample {
  /** The ID of the instrument on the page and in the studio */
  instrument: string;
  /** The name of the file without its ending */
  file: string;
  /** The sample whose sound this one cuts into slices */
  loopOf?: string;
  build: (loop?: AudioAsset) => Project;
}

interface Part {
  bpm: number;
  key?: string;
  /** Bars of the notes */
  bars: number;
  /** Bars of the sample, which repeat the notes. As long as the notes without it. */
  length?: number;
  notes: Draft[];
}

const GAIN = 0.5;

/** The start of the file name for instruments whose ID is not their name */
const FILE_NAMES: Readonly<Record<string, string>> = {
  'tr-808': 'tuoni',
  'tr-909': 'kaleva',
  'cr-78': 'mielikki',
  'tr-606': 'sampsa',
  sid: 'ahjo-vasara',
  acid: 'hiisi',
  c64: 'ahjo-kantele',
};
/** What the files of an instrument on the site start with, as its picture and its samples */
export const siteName = (instrument: string) => FILE_NAMES[instrument] ?? instrument;

function sample(instrument: string, name: string, sound: Sound, part: Part): InstrumentSample {
  const file = `${siteName(instrument)}-${name}`;
  return {
    instrument,
    file,
    build: () => {
      const { bpm, key = 'Am', bars, length = bars, notes } = part;
      const song = new Song({ id: file, title: file, bpm, key, bars: length });
      song.track('sample', 'Sample', sound, { gain: GAIN });
      song.place(song.pattern('sample', 'part', bars, notes), 1, length);
      return song.project();
    },
  };
}

const drums = (kit: Extract<Sound, { kit: string }>['kit'], part: Omit<Part, 'bars' | 'length'>) =>
  sample(kit, 'beat', { kit }, { ...part, bars: 2, length: 4 });

const program = (
  engine: string,
  id: string,
  part: Part,
  values?: Readonly<Record<string, number>>,
) => sample(engine, id, { engine, program: id, ...(values && { values }) }, part);

/** The notes on some steps as ghost notes, which are quiet enough for Turso to play as such */
const ghosts = (notes: readonly Draft[], steps: readonly number[]) =>
  notes.map((note) => (steps.includes(note.step) ? { ...note, velocity: 36 } : note));

/** The Glass pluck has no programs, so its track has no patch. */
const pluck = (part: Part): InstrumentSample => {
  const made = sample('pluck', 'melody', { engine: 'pluck', program: 'none' }, part);
  return {
    ...made,
    build: () => {
      const project = made.build();
      return {
        ...project,
        tracks: project.tracks.map((track) => ({ ...track, patch: undefined })),
      };
    },
  };
};

const acid = (wave: 'saw' | 'square', part: Part, cutoff: [number, number]): InstrumentSample => {
  const file = `${siteName('acid')}-${wave}`;
  return {
    instrument: 'acid',
    file,
    build: () => {
      const { bpm, bars, length = bars, notes } = part;
      const song = new Song({ id: file, title: file, bpm, key: 'Am', bars: length });
      song.track(
        'sample',
        'Sample',
        { tb303: { ...DEFAULT_TB303, wave, resonance: 0.82, envMod: 0.6 } },
        { gain: GAIN },
      );
      song.place(song.pattern('sample', 'part', bars, notes), 1, length);
      // The knob turns while the line plays, which is what the instrument is for.
      song.automate('sample', 'cutoff', [1, cutoff[0]], [length, cutoff[1]]);
      return song.project();
    },
  };
};

const LOOP = 'kaleva-beat';
const LOOP_BPM = 128;

/** The beat of Kaleva in slices: once as it was, and then in an order of its own */
const sliced = (id: string, order: readonly number[]): InstrumentSample => {
  const file = `sampo-${id}`;
  return {
    instrument: 'sampo',
    file,
    loopOf: LOOP,
    build: (loop) => {
      if (!loop) throw new Error(`${file} needs the sound of ${LOOP}`);
      const song = new Song({ id: file, title: file, bpm: LOOP_BPM, key: 'Am', bars: 4 });
      song.track('sample', 'Sample', { engine: 'sampo', program: id }, { gain: GAIN });
      song.place(song.loop('sample', loop, { start: 0, bars: 2, slices: 8 }), 1, 2);
      const notes = order.map((slice, index): Draft => ({
        step: index * 2,
        ticks: 240,
        pitch: 36 + slice,
        velocity: 100,
      }));
      song.place(song.pattern('sample', 'order', 2, notes), 3, 2);
      return song.project();
    },
  };
};

const EIGHTHS = 'x.o.x.o.x.o.x.o.';

export const INSTRUMENT_SAMPLES: readonly InstrumentSample[] = [
  drums('tr-808', {
    bpm: 108,
    notes: hits(2, {
      36: 'X..x..x...x.....|X..x..x...x..x..',
      39: '....x.......x...|....x.......x...',
      42: 'x.xox.xox.xox.xo|x.xox.xox.xo..xo',
      46: '................|............x...',
      56: '..x..x....x..x..|..x..x....x..x..',
      62: '.......x........|.......x......xx',
    }),
  }),
  drums('tr-909', {
    bpm: LOOP_BPM,
    notes: hits(2, {
      36: times(2, 'X...X...X...X...'),
      38: '.......g.g......|.......g.g...oxX',
      39: times(2, '....x.......x...'),
      42: times(2, 'xo.oxo.oxo.oxo.o'),
      46: times(2, '..x...x...x...x.'),
      51: '................|x...x...x...x...',
    }),
  }),
  drums('cr-78', {
    bpm: 104,
    notes: hits(2, {
      36: 'X.....x.x.......|X.....x.x.....x.',
      38: times(2, '....x.......x...'),
      70: times(2, 'xoxoxoxoxoxoxoxo'),
      75: 'x..x..x...x.x...|x..x..x...x.x...',
      60: '..........x.x...|..........x.xx..',
      61: '..............x.|..............x.',
      54: times(2, '....o.......o...'),
    }),
  }),
  drums('tr-606', {
    bpm: 126,
    notes: hits(2, {
      36: 'X...x...X...x.x.|X...x...X..x....',
      38: '....x.......x...|....x.......x.xx',
      42: times(2, 'xoxoxo.oxoxoxo.o'),
      46: times(2, '......x.......x.'),
      48: '................|..........x.....',
      41: '................|............x...',
    }),
  }),
  drums('chip', {
    bpm: 140,
    notes: hits(2, {
      36: 'X..x..x.X..x....|X..x..x.X.......',
      38: '....x.......x..o|....x.......xoxX',
      42: times(2, EIGHTHS),
      48: '................|........x.......',
      45: '................|.........x......',
      41: '................|..........x.....',
    }),
  }),
  drums('sid', {
    bpm: 125,
    notes: hits(2, {
      36: 'X.....x.X.......|X.....x.X..x....',
      38: '....x.......x...|....x.......x..x',
      42: times(2, 'x.oox.oox.oox.oo'),
      46: '..............x.|................',
      48: '................|......x.........',
      45: '................|........x.......',
      41: '................|..........x.x...',
    }),
  }),
  drums('hex', {
    bpm: 112,
    notes: hits(2, {
      36: 'X.......X.x.....|X.......X.......',
      38: '....X.......X...|....X...........',
      42: times(2, EIGHTHS),
      48: '................|........xx......',
      45: '................|..........xx....',
      41: '................|............x.x.',
    }),
  }),
  drums('kohina', {
    bpm: 128,
    notes: hits(2, {
      36: 'X...X...X...X...|X...X...X...X..x',
      39: times(2, '....x.......x...'),
      42: 'xox.xox.xox.xox.|xox.xox.xoxoxoxo',
      46: '...x...x...x...x|...x...x........',
    }),
  }),
  drums('gm', {
    bpm: 100,
    notes: swung(
      hits(2, {
        36: 'X......xx.......|X......xx.x.....',
        38: '....X..g.g..X...|....X..g.g..X.ox',
        42: 'x.x.x.x.x.x.x...|x.x.x.x.x.x.x.x.',
        46: '..............x.|................',
        49: 'x...............|................',
        54: times(2, '..o...o...o...o.'),
      }),
      16,
    ),
  }),

  acid(
    'saw',
    {
      bpm: 130,
      bars: 1,
      length: 5,
      notes: line(
        1,
        'A1:1! A1:1 A2:1~ G2:1 A1:1 C2:1! A1:1 -:1 A1:1 E2:1!~ D2:1 A1:1 A2:1! A1:1 G1:1~ A1:1',
      ),
    },
    [0.1, 0.85],
  ),
  acid(
    'square',
    {
      bpm: 130,
      bars: 1,
      length: 5,
      notes: line(
        1,
        'A1:1! -:1 A1:1 C2:1~ A1:1 A1:1! E2:1 -:1 D2:1!~ C2:1 A1:1 A1:1 G2:1!~ A2:1 E2:1 A1:1',
      ),
    },
    [0.75, 0.15],
  ),

  program('turso', 'rolling-tide', {
    bpm: 128,
    bars: 2,
    length: 4,
    notes: ghosts(
      line(
        2,
        '-:1 A1:1 A1:1 A1:1! -:1 A1:1 A1:1 C2:1 -:1 A1:1 A1:1 A1:1! -:1 G1:1 A1:1_ E2:1 | -:1 A1:1 A1:1 A1:1! -:1 A1:1 A1:1 C2:1 -:1 A1:1 D2:1! D2:1 -:1 C2:1 G1:1! G1:1',
      ),
      [1, 5, 9, 17, 21, 25],
    ),
  }),
  program('turso', 'offbeat-buoy', {
    bpm: 132,
    bars: 4,
    notes: line(
      4,
      '-:2 A1:2 -:2 A1:2 -:2 A1:2> -:2 A1:1 A1:1! | -:2 F1:2 -:2 F1:2 -:2 F1:2> -:2 F1:2 | -:2 C2:2 -:2 C2:2 -:2 C2:2> -:2 C2:1 C2:1! | -:2 G1:2 -:2 G1:2 -:2 G1:2> G2:1! -:1 G1:2',
    ),
  }),
  program('turso', 'slapping-waves', {
    bpm: 106,
    key: 'Em',
    bars: 2,
    length: 4,
    notes: ghosts(
      line(
        2,
        'E1:3! E1:1 -:1 E2:1! E1:1 -:1 G1:2~ A1:2 E1:1 D2:1~ E2:1! E1:1 | E1:3! E1:1 -:1 E2:1! E1:1 -:1 A1:2~ B1:2 E1:1 D2:1 B1:1 G1:1',
      ),
      [3, 6, 12, 15, 19, 22, 28],
    ),
  }),
  program('turso', 'grinding-ice', {
    bpm: 130,
    key: 'Em',
    bars: 2,
    length: 4,
    notes: line(
      2,
      'E1:2! E1:1 -:1 E1:1 E1:1! G1:2~ E1:2 -:1 E1:1! D2:2~ B1:2 | E1:2! E1:1 -:1 E1:1 E1:1! G1:2~ A1:4_ A#1:2~! A1:2',
    ),
  }),

  program('louhi', 'struck-pipes', {
    bpm: 124,
    bars: 2,
    length: 4,
    notes: line(
      2,
      'A1:1 -:2 A1:1 -:2 A2:1 -:1 G1:1 -:2 A1:1 C2:2 -:1 A1:1 | -:1 A1:1 -:1 A1:1 -:2 E2:1 -:1 D2:1 -:2 C2:1 G1:2 -:1 G1:1',
    ),
  }),
  program('louhi', 'offbeat-stab', {
    bpm: 124,
    bars: 2,
    length: 4,
    notes: line(
      2,
      '-:2 A3+C4+E4+G4:1 -:3 A3+C4+E4+G4:1 -:3 A3+C4+E4+G4:1 -:1 G3+C4+E4:1 -:3 | -:2 F3+A3+C4+E4:1 -:3 F3+A3+C4+E4:1 -:3 G3+B3+D4+F4:1 -:1 G3+B3+D4+F4:2 -:2',
    ),
  }),
  program('louhi', 'sunday-morning', {
    bpm: 84,
    key: 'C',
    bars: 2,
    notes: line(2, 'C3+G3+C4+E4:8_ F3+A3+C4+F4:8_ | G3+B3+D4+F4:8_ C3+G3+C4+E4:8_'),
  }),
  program('louhi', 'glass-sixteenths', {
    bpm: 132,
    bars: 4,
    notes: line(4, 'A3+C4+E4:16_ | F3+A3+C4:16_ | C4+E4+G4:16_ | G3+B3+D4:16_'),
  }),

  program('ukko', 'thunder-wobble', {
    bpm: 140,
    bars: 4,
    notes: line(4, 'E1:16_ | E1:8_ G1:8_ | A1:16_ | G1:8_ D1:8_'),
  }),
  program('ukko', 'reese', {
    bpm: 172,
    bars: 4,
    notes: line(4, 'E1:10_ G1:6_ | A1:12_ B1:4_ | E1:10_ D1:6_ | C1:8_ D1:8_'),
  }),
  program('ukko', 'sync-lead', {
    bpm: 128,
    bars: 4,
    notes: line(
      4,
      'E4:3 G4:3 B4:2 A4:4 G4:2 E4:2 | D4:3 E4:3 G4:6_ -:4 | E4:3 G4:3 B4:2 D5:4 B4:2 A4:2 | B4:12_ -:4',
    ),
  }),
  // The ramp of the riser lasts four bars.
  program('ukko', 'uplifter-4', { bpm: 128, bars: 4, notes: line(4, 'E3:64_') }),

  program('otava', 'plough-pluck', {
    bpm: 136,
    bars: 4,
    notes: line(4, 'A3+C4+E4:16_ | F3+A3+C4:16_ | C4+E4+G4:16_ | G3+B3+D4:16_'),
  }),
  program('otava', 'north-lead', {
    bpm: 136,
    bars: 4,
    notes: line(
      4,
      'E5:3 D5:3 C5:2 E5:6_ G5:2 | F5:3 E5:3 C5:2 A4:8_ | G4:3 C5:3 E5:2 G5:6_ E5:2 | D5:3 E5:3 B4:2 D5:8_',
    ),
  }),
  program('otava', 'seven-sisters', {
    bpm: 120,
    bars: 4,
    notes: line(4, 'A3+C4+E4+B4:16_ | F3+A3+C4+G4:16_ | D3+A3+C4+F4:16_ | E3+G3+B3+D4:16_'),
  }),
  program('otava', 'warehouse-stab', {
    bpm: 128,
    bars: 2,
    length: 4,
    notes: line(
      2,
      'A3+C4+E4:2> -:1 A3+C4+E4:2 -:1 A3+C4+E4:2 -:2 G3+B3+D4:2 -:4 | A3+C4+E4:2> -:1 A3+C4+E4:2 -:1 A3+C4+E4:2 -:2 C4+E4+G4:2 -:4',
    ),
  }),

  program('kullervo', 'kullervo-dawn', {
    bpm: 100,
    key: 'Dm',
    bars: 4,
    notes: line(4, 'D3+A3+D4+F4:16_ | A#2+F3+A#3+D4:16_ | F3+A3+C4+G4:16_ | C3+G3+C4+E4:16_'),
  }),
  program('kullervo', 'rooftop-brass', {
    bpm: 112,
    key: 'Dm',
    bars: 4,
    notes: line(
      4,
      'D4+F4+A4:12_ C4+E4+G4:4_ | A#3+D4+F4:16_ | F4+A4+C5:12_ E4+G4+C5:4_ | D4+G4+A4:8_ D4+F#4+A4:8_',
    ),
  }),
  program('kullervo', 'vintage-strings', {
    bpm: 96,
    key: 'Dm',
    bars: 4,
    notes: line(
      4,
      'D4+F4+A4:8_ E4+G4+C5:8_ | F4+A4+D5:16_ | D4+G4+A#4:8_ C4+F4+A4:8_ | C#4+E4+A4:16_',
    ),
  }),
  program('kullervo', 'signal-fire', {
    bpm: 118,
    key: 'Dm',
    bars: 4,
    notes: line(4, 'D3+F3+A3:16_ | A#2+D3+F3:16_ | F3+A3+C4:16_ | C3+E3+G3:16_'),
  }),

  program('c64', 'loader-lead', {
    bpm: 125,
    bars: 4,
    notes: line(
      4,
      'A4:2 E5:2 D5:1 C5:1 D5:2 E5:4_ A4:2 B4:2 | C5:2 D5:2 E5:1 D5:1 C5:2 G4:8_ | F4:2 C5:2 B4:1 A4:1 B4:2 C5:4_ F5:4_ | E5:2 D5:2 B4:2 G#4:2 E5:8_',
    ),
  }),
  program('c64', 'filter-bass', {
    bpm: 125,
    bars: 4,
    notes: line(
      4,
      [
        ['A1', 'A2'],
        ['F1', 'F2'],
        ['C2', 'C3'],
        ['G1', 'G2'],
      ]
        .map(([low, high]) => `${low}:2 ${low}:1 ${high}:1 -:1 ${low}:1 ${high}:2 `.repeat(2))
        .join('|'),
    ),
  }),
  program('c64', 'chord-arp', {
    bpm: 125,
    bars: 4,
    notes: line(
      4,
      'A3+C4+E4:6_ A3+C4+E4:6_ A3+C4+E4:4_ | F3+A3+C4:6_ F3+A3+C4:6_ F3+A3+C4:4_ | C4+E4+G4:6_ C4+E4+G4:6_ C4+E4+G4:4_ | G3+B3+D4:8_ G#3+B3+E4:8_',
    ),
  }),

  pluck({
    bpm: 110,
    key: 'C',
    bars: 4,
    notes: line(
      4,
      'C5:2 E5:2 G5:2 E5:2 B4:2 D5:2 G5:4 | A4:2 C5:2 E5:2 C5:2 G4:2 C5:2 E5:4 | F4:2 A4:2 C5:2 A4:2 G4:2 B4:2 D5:4 | C5+E5+G5:12 -:4',
    ),
  }),

  program('ilmarinen', 'tight-riff', {
    bpm: 124,
    key: 'Em',
    bars: 2,
    length: 4,
    notes: line(
      2,
      'E2:1! E2:1 E2:1 G2:2_ E2:1 E2:1 A2:2_ E2:1 E2:1 E2:1 G2:2_ D2:2_ | E2:1! E2:1 E2:1 G2:2_ E2:1 E2:1 A#2:2_ A2:1 E2:1 E2:1 D2:4_',
    ),
  }),
  program('ilmarinen', 'power-fifths', {
    bpm: 116,
    key: 'Em',
    bars: 4,
    notes: line(
      4,
      'E2:6_! E2:1 E2:1 G2:8_ | A2:6_! A2:1 A2:1 C3:4_ B2:4_ | E2:6_! E2:1 E2:1 G2:8_ | D2:8_ E2:8_',
    ),
  }),
  program('ilmarinen', 'singing-lead', {
    bpm: 92,
    key: 'Em',
    bars: 4,
    notes: line(
      4,
      'B3:4 D4:2~ E4:10_ | G4:4 F#4:2 E4:2 D4:2~ E4:6_ | B4:6_ A4:2 G4:4 F#4:4 | D4:2~ E4:14_',
    ),
  }),
  program('ilmarinen', 'flanger-wall', {
    bpm: 100,
    key: 'Em',
    bars: 4,
    notes: line(
      4,
      'E2+B2+E3+G3+B3+E4:16_ | C3+E3+G3+C4+E4:16_ | G2+B2+D3+G3+B3+G4:16_ | D3+A3+D4+F#4:16_',
    ),
  }),

  program('vipunen', 'speaking-machine', {
    bpm: 110,
    bars: 4,
    notes: words(
      line(4, 'A2:4 A2:4 C3:4 A2:4 | D3:4 C3:12_ | A2:4 C3:4 D3:4 E3:4 | C3:16_'),
      'I am a ma- chine voice write your words on notes',
    ),
  }),
  program(
    'vipunen',
    'clear-lead',
    {
      bpm: 104,
      bars: 4,
      notes: words(
        line(4, 'A3:4 C4:4 E4:4 D4:4 | C4:4 D4:4 E4:8_ | F4:4 E4:4 D4:4 C4:4 | B3:4 C4:4 A3:8_'),
        'Ko- ne lau- laa hil- jaa yöl- lä kun on val- koi- nen kuu',
      ),
    },
    { language: 1 },
  ),
  program(
    'vipunen',
    'silk-voice',
    {
      bpm: 96,
      bars: 4,
      notes: words(
        line(4, 'A3:4 B3:4 C4:4 E4:4 | D4:8_ B3:8_ | C4:4 B3:4 A3:4 G3:4 | A3:16_'),
        'La ma- chine chan- te bien sous la lu- ne bleue',
      ),
    },
    { language: 2, octave: 0 },
  ),
  program('vipunen', 'machine-choir', {
    bpm: 90,
    bars: 4,
    notes: words(
      line(4, 'A2+E3+A3+C4:16_ | F2+F3+A3+C4:16_ | C3+E3+G3+C4:16_ | G2+D3+G3+B3:16_'),
      'Ah oh ah oh',
    ),
  }),

  program('ilmatar', 'studio-voice', {
    bpm: 96,
    bars: 4,
    notes: words(
      line(
        4,
        'A3:4_ C4:4_ D4:4_ E4:4_ | D4:2_ C4:2_ A3:8_ -:4 | G3:4_ A3:4_ C4:4_ D4:4_ | E4:4_ D4:2_ C4:10_',
      ),
      'Morn- ing comes a- cross the sea and I will sing un- til dawn',
    ),
  }),
  program(
    'ilmatar',
    'hard-tune',
    {
      bpm: 112,
      bars: 4,
      notes: words(
        line(
          4,
          'E4:3_ D4:3_ C4:2_ E4:8_ | G4:3_ E4:3_ D4:2_ C4:8_ | A3:4_ C4:4_ D4:4_ E4:4_ | C4:2_ C4:2_ B3:2_ B3:2_ A3:8_',
        ),
        'Tuu- li kan- taa ää- nen ran- taan yö on pit- kä mut- ta mi- nä jään',
      ),
    },
    { language: 1 },
  ),
  program('ilmatar', 'humming', {
    bpm: 84,
    bars: 4,
    notes: line(
      4,
      'A3:6_ C4:2_ B3:4_ G3:4_ | A3:12_ -:4 | C4:6_ D4:2_ E4:4_ C4:4_ | B3:4_ G3:4_ A3:8_',
    ),
  }),
  program('ilmatar', 'backing-choir', {
    bpm: 90,
    bars: 4,
    notes: line(4, 'A3+C4+E4:16_ | A3+C4+F4:16_ | G3+C4+E4:16_ | G3+B3+D4:8_ G#3+B3+E4:8_'),
  }),

  sliced('loop', [0, 0, 2, 3, 0, 5, 2, 7, 8, 8, 10, 3, 14, 15, 14, 15]),
  sliced('reversed', [0, 1, 2, 3, 6, 5, 4, 7, 8, 9, 10, 11, 14, 13, 14, 15]),

  program('general-midi', 'gm-001-acoustic-grand-piano', {
    bpm: 96,
    key: 'C',
    bars: 4,
    notes: line(
      4,
      'C3+E4:4 G3:2 C4:2 E4+G4:4 C4:4 | A2+C4:4 E3:2 A3:2 C4+E4:4 A3:4 | F2+A3:4 C3:2 F3:2 A3+C4:4 F4:4 | G2+D4:4 D3:2 G3:2 B3+D4:8_',
    ),
  }),
  program('general-midi', 'gm-049-string-ensemble-1', {
    bpm: 90,
    key: 'C',
    bars: 4,
    notes: line(4, 'C3+G3+E4:16_ | A2+A3+E4:16_ | F2+A3+C4+F4:16_ | G2+B3+D4+G4:16_'),
  }),
  program('general-midi', 'gm-074-flute', {
    bpm: 100,
    key: 'C',
    bars: 4,
    notes: line(
      4,
      'G5:6_ E5:2 C5:4 D5:4 | E5:6_ D5:2 A4:8_ | F5:4 E5:4 D5:4 C5:4 | D5:4 B4:4 C5:8_',
    ),
  }),
];
