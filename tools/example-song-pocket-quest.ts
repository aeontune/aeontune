import { hits, line, Song, times } from './example-song-kit.js';

/*
 * Pocket Quest: the soundtrack of a game that does not exist, in the manner of the home
 * computers of the 1980s. An original piece written for AeonTune.
 *
 * Its parts are the tunes of such a game: power on 1-4, title theme in A minor 5-12, first
 * stage 13-20, cavern at half speed 21-28, the theme again a tone higher 29-36 and the jingle
 * of a cleared stage in D major 37-40.
 */

// Title theme: Am F C G, Am F G E.
const THEME = `
  A4:3 C5:1 E5:4_ D5:2 C5:2 B4:2 C5:2 |
  A4:3 C5:1 F5:4_ E5:2 C5:2 A4:4_ |
  G4:3 C5:1 E5:4_ G5:2 E5:2 D5:2 C5:2 |
  B4:3 D5:1 G5:6_ -:2 D5:2 B4:2 |
  A4:3 C5:1 E5:4_ A5:2> G5:2 E5:2 C5:2 |
  F5:3 A5:1 C6:4_> A5:2 F5:2 E5:2 F5:2 |
  G5:2 B5:2 D6:2> B5:2 G5:2 D5:2 G5:2 B5:2 |
  G#5:4_ B5:4_ E5:2 G#5:2 B5:2 E6:2>`;
// The same tune a third or a fourth lower, for a second voice.
const THEME_SECOND = `
  E4:3 A4:1 C5:4_ B4:2 A4:2 G4:2 A4:2 |
  F4:3 A4:1 C5:4_ C5:2 A4:2 F4:4_ |
  E4:3 G4:1 C5:4_ E5:2 C5:2 B4:2 G4:2 |
  G4:3 B4:1 D5:6_ -:2 B4:2 G4:2 |
  E4:3 A4:1 C5:4_ E5:2 E5:2 C5:2 A4:2 |
  C5:3 F5:1 A5:4_ F5:2 C5:2 C5:2 C5:2 |
  D5:2 G5:2 B5:2 G5:2 D5:2 B4:2 D5:2 G5:2 |
  E5:4_ G#5:4_ B4:2 E5:2 G#5:2 B5:2`;
const PICKUP = `-:16 | -:16 | -:16 | -:8 E5:2 G#5:2 B5:2 D6:2>`;

// First stage: Dm G C Am, Dm E Am E.
const STAGE = `
  D5:2 F5:2 A5:2 D6:2> C6:2 A5:2 F5:2 A5:2 |
  G5:2 B5:2 D6:2 B5:2 G5:4_ -:2 D5:2 |
  E5:2 G5:2 C6:2 E6:2> D6:2 C6:2 G5:2 E5:2 |
  A5:6_ -:2 E5:2 A5:2 C6:2 E6:2 |
  F6:2> D6:2 A5:2 F5:2 D5:2 F5:2 A5:2 D6:2 |
  E6:2> B5:2 G#5:2 E5:2 G#5:2 B5:2 E6:2 G#5:2 |
  A5:2 C6:2 E6:2> C6:2 A5:2 E5:2 C5:2 E5:2 |
  E5:1 F5:1 E5:1 D5:1 E5:4_ G#5:2 B5:2 E6:4_>`;

// Cavern: F F Em Em, Dm Dm E E.
const CAVERN = `
  C5:8 A4:4 E5:4 | E5:12 C5:4 |
  B4:8 G4:4 D5:4 | D5:12 B4:4 |
  A4:8 F4:4 C5:4 | D5:8 F5:8 |
  E5:12 G#4:4 | B4:8 E5:4 G#5:4`;

// Stage clear, in D major: D, G A, Bm A, D.
const JINGLE = `
  D5:2 F#5:2 A5:2 D6:2> A5:2 F#5:2 A5:2 D6:2 |
  B4:2 D5:2 G5:2 B5:2 C#5:2 E5:2 A5:2 C#6:2 |
  D6:2> B5:2 F#5:2 B5:2 C#6:2 A5:2 E5:2 A5:2 |
  F#5:1 A5:1 D6:2> -:2 D6:6_> -:4`;

/** A bar of bass in eighths that jumps an octave, as the bass of such a tune does */
const jump = (root: string, octave: string) =>
  `${root}:2 ${root}:2 ${octave}:2 ${root}:2 ${root}:2 ${octave}:2 ${root}:2 ${octave}:2`;
/** A bar of galloping bass: an eighth and two sixteenths on every beat */
const gallop = (root: string, octave: string, beats = 4) =>
  Array.from({ length: beats }, () => `${root}:2 ${root}:1 ${octave}:1`).join(' ');
const BASS_THEME = [
  jump('A1', 'A2'),
  jump('F1', 'F2'),
  jump('C2', 'C3'),
  jump('G1', 'G2'),
  jump('A1', 'A2'),
  jump('F1', 'F2'),
  jump('G1', 'G2'),
  jump('E1', 'E2'),
].join(' | ');
const BASS_STAGE = [
  gallop('D2', 'D3'),
  gallop('G1', 'G2'),
  gallop('C2', 'C3'),
  gallop('A1', 'A2'),
  gallop('D2', 'D3'),
  gallop('E1', 'E2'),
  gallop('A1', 'A2'),
  gallop('E1', 'E2'),
].join(' | ');
const BASS_CAVERN = `
  F2:6_ -:2 F2:2 -:6 | F2:6_ -:2 F2:2 -:2 C3:2 -:2 |
  E2:6_ -:2 E2:2 -:6 | E2:6_ -:2 E2:2 -:2 B2:2 -:2 |
  D2:6_ -:2 D2:2 -:6 | D2:6_ -:2 D2:2 -:2 A2:2 -:2 |
  E2:6_ -:2 E2:2 -:6 | E2:2 E2:2 G#2:2 G#2:2 B2:2 B2:2 E3:2 E3:2`;
const BASS_JINGLE = [
  gallop('D2', 'D3'),
  `${gallop('G1', 'G2', 2)} ${gallop('A1', 'A2', 2)}`,
  `${gallop('B1', 'B2', 2)} ${gallop('A1', 'A2', 2)}`,
  'D2:4_ -:2 D2:6_> -:4',
].join(' | ');

// Chords for the arpeggiators. They play the notes of a held chord one after another.
const CHORDS_INTRO = `A3+C4+E4:16 | A3+C4+E4:16 | G3+B3+D4:16 | G#3+B3+E4:16`;
const CHORDS_THEME = `
  A3+C4+E4:16 | A3+C4+F4:16 | G3+C4+E4:16 | G3+B3+D4:16 |
  A3+C4+E4:16 | A3+C4+F4:16 | G3+B3+D4:16 | G#3+B3+E4:16`;
const CHORDS_STAGE = `
  A3+D4+F4:16 | G3+B3+D4:16 | G3+C4+E4:16 | A3+C4+E4:16 |
  A3+D4+F4:16 | G#3+B3+E4:16 | A3+C4+E4:16 | G#3+B3+E4:16`;
const CHORDS_JINGLE = `
  A3+D4+F#4:16 | G3+B3+D4:8 A3+C#4+E4:8 | F#3+B3+D4:8 A3+C#4+E4:8 | A3+D4+F#4:12 -:4`;
const BLIPS_THEME = `
  E5+A5+C6:16 | F5+A5+C6:16 | E5+G5+C6:16 | D5+G5+B5:16 |
  E5+A5+C6:16 | F5+A5+C6:16 | D5+G5+B5:16 | E5+G#5+B5:16`;
const BLIPS_STAGE = `
  D5+F5+A5:16 | D5+G5+B5:16 | E5+G5+C6:16 | E5+A5+C6:16 |
  D5+F5+A5:16 | E5+G#5+B5:16 | E5+A5+C6:16 | E5+G#5+B5:16`;
const BELLS = `F4+A4+C5:32 | E4+G4+B4:32 | D4+F4+A4:32 | E4+G#4+B4:32`;
const PAD = `F2+C3+A3:32 | E2+B2+G3:32 | D2+A2+F3:32 | E2+B2+G#3:32`;

const REST = '................';

export function pocketQuest() {
  const song = new Song({
    id: 'example-pocket-quest',
    title: 'Pocket Quest',
    bpm: 140,
    key: 'Am',
    bars: 40,
  });

  song.track('sid', 'Ahjo Vasara drums', { kit: 'sid' }, { gain: 0.8 });
  song.track('chip', 'Chip drums', { kit: 'chip' }, { gain: 0.7, pan: 0.1 });
  song.track('hex', 'Hex drums', { kit: 'hex' }, { gain: 0.75 });
  song.track('bass', 'Bass', { engine: 'ukko', program: 'fm-donk' }, { gain: 0.8, role: 'bass' });
  song.track(
    'arp',
    'Chord arpeggio',
    { engine: 'otava', program: 'bright-arp' },
    { gain: 0.5, pan: -0.25, role: 'chords' },
  );
  song.track(
    'blips',
    'Blip stream',
    { engine: 'otava', program: 'blip-stream' },
    { gain: 0.4, pan: 0.35, role: 'chords' },
  );
  song.track(
    'lead',
    'Pulse lead',
    { engine: 'ukko', program: 'pulse-lead' },
    {
      gain: 0.85,
      role: 'lead',
      effects: [{ type: 'delay', mix: 14, timeMs: 320, feedback: 20 }],
    },
  );
  song.track(
    'second',
    'Second voice',
    { engine: 'otava', program: 'square-one' },
    { gain: 0.5, pan: 0.2, role: 'lead' },
  );
  song.track(
    'bells',
    'Cavern bells',
    { engine: 'kullervo', program: 'quarter-bells' },
    { gain: 0.55, pan: -0.2, role: 'chords' },
  );
  song.track(
    'pad',
    'Cavern pad',
    { engine: 'kullervo', program: 'tuonela-river' },
    { gain: 0.5, role: 'pad' },
  );
  song.track(
    'keys',
    'Cavern keys',
    { engine: 'kullervo', program: 'tine-dream' },
    { gain: 0.8, pan: 0.1, role: 'lead' },
  );

  // Ahjo Vasara: kick 36, snare 38, hi-hat 42, toms 41, 45 and 48, cymbal 49
  const sidBeat = { 36: 'x..x....x.x.....', 38: '....x.......x...', 42: 'x.ogx.ogx.ogx.og' };
  const sidFill = {
    36: 'x..x....x.......',
    38: '....x...x.x.....',
    41: '..............xx',
    42: 'x.ogx.og........',
    45: '............xx..',
    48: '..........x.....',
  };
  const sidIntro = song.pattern(
    'sid',
    'intro',
    4,
    hits(4, {
      36: `${REST}|${REST}|x.......x.......|x.......x.....x.`,
      38: `${REST}|${REST}|${REST}|x..x..x.........`,
      41: `${REST}|${REST}|${REST}|............xx..`,
      42: 'x...x...x...x...|x...x...x...x...|x.o.x.o.x.o.x.o.|................',
      45: `${REST}|${REST}|${REST}|..........xx....`,
      48: `${REST}|${REST}|${REST}|........xx......`,
    }),
  );
  const sidMain = song.pattern(
    'sid',
    'main',
    8,
    hits(8, {
      36: times(7, sidBeat[36]) + '|' + sidFill[36],
      38: times(7, sidBeat[38]) + '|' + sidFill[38],
      41: times(7, REST) + '|' + sidFill[41],
      42: times(7, sidBeat[42]) + '|' + sidFill[42],
      45: times(7, REST) + '|' + sidFill[45],
      48: times(7, REST) + '|' + sidFill[48],
      49: 'x...............|' + times(7, REST),
    }),
  );
  const sidEnd = song.pattern(
    'sid',
    'end',
    4,
    hits(4, {
      36: times(3, sidBeat[36]) + '|x.....x.........',
      38: times(3, sidBeat[38]) + '|..x.x...........',
      42: times(3, sidBeat[42]) + '|................',
      49: `x...............|${REST}|${REST}|......x.........`,
    }),
  );
  song.place(sidIntro, 1, 4);
  song.place(sidMain, 5, 8);
  song.place(sidMain, 29, 8);
  song.place(sidEnd, 37, 4);

  // Chip drums: four on the floor with a clap, hi-hats off the beat, claves and a tom fill
  const chipMain = song.pattern(
    'chip',
    'stage',
    8,
    hits(8, {
      36: times(8, 'x...x...x...x...'),
      38: times(7, '....x.......x...') + '|x.x.x.x.......xx',
      39: times(7, '....x.......x...') + '|' + REST,
      41: times(7, REST) + '|............xx..',
      42: times(7, '..x...x...x...x.') + '|' + REST,
      45: times(7, REST) + '|..........xx....',
      48: times(7, REST) + '|........xx......',
      75: times(7, '...o......o..o..') + '|' + REST,
    }),
  );
  // Over the Ahjo Vasara drums of the last theme: hi-hats off the beat, a clap and a ride
  const chipTop = song.pattern(
    'chip',
    'top',
    2,
    hits(2, {
      39: '....o.......o...|....o.......o.o.',
      42: '..x...x...x...x.|..x...x...x...x.',
      51: 'o...o...o...o...|o...o...o...o...',
    }),
  );
  song.place(chipMain, 13, 8);
  song.place(chipTop, 29, 8);

  // Hex drums at half speed, with toms that climb into the last theme
  const hexCavern = song.pattern(
    'hex',
    'cavern',
    8,
    hits(8, {
      36: times(7, 'x.........x.....') + '|x.........x.....',
      37: times(7, '.....o.......o..') + '|' + REST,
      38: times(7, '........x.......') + '|........x...xxxx',
      41: times(7, REST) + '|........x.x.....',
      42: times(7, '..o...o...o...o.') + '|..o...o.........',
      45: times(7, REST) + '|..........x.x...',
      48: times(7, REST) + '|............x.x.',
    }),
  );
  song.place(hexCavern, 21, 8);

  // Bass
  const bass = { velocity: 104, gate: 0.7 };
  song.place(
    song.pattern(
      'bass',
      'intro',
      4,
      line(4, `-:16 | -:16 | ${jump('G1', 'G2')} | ${gallop('E1', 'E2')}`, bass),
    ),
    1,
    4,
  );
  const bassTheme = song.pattern('bass', 'theme', 8, line(8, BASS_THEME, bass));
  song.place(bassTheme, 5, 8);
  song.place(song.pattern('bass', 'stage', 8, line(8, BASS_STAGE, bass)), 13, 8);
  song.place(song.pattern('bass', 'cavern', 8, line(8, BASS_CAVERN, bass)), 21, 8);
  song.place(bassTheme, 29, 8, 2);
  song.place(song.pattern('bass', 'jingle', 4, line(4, BASS_JINGLE, bass)), 37, 4);

  // Chords
  const held = { velocity: 90, gate: 1 };
  song.place(song.pattern('arp', 'intro', 4, line(4, CHORDS_INTRO, held)), 1, 4);
  const arpTheme = song.pattern('arp', 'theme', 8, line(8, CHORDS_THEME, held));
  song.place(arpTheme, 5, 8);
  song.place(song.pattern('arp', 'stage', 8, line(8, CHORDS_STAGE, held)), 13, 8);
  song.place(arpTheme, 29, 8, 2);
  song.place(song.pattern('arp', 'jingle', 4, line(4, CHORDS_JINGLE, held)), 37, 4);
  song.place(song.pattern('blips', 'stage', 8, line(8, BLIPS_STAGE, held)), 13, 8);
  song.place(song.pattern('blips', 'theme', 8, line(8, BLIPS_THEME, held)), 29, 8, 2);

  // Lead and second voice
  const lead = { velocity: 100, gate: 0.8 };
  song.place(song.pattern('lead', 'pickup', 4, line(4, PICKUP, lead)), 1, 4);
  const theme = song.pattern('lead', 'theme', 8, line(8, THEME, lead));
  song.place(theme, 5, 8);
  song.place(song.pattern('lead', 'stage', 8, line(8, STAGE, { ...lead, gate: 0.7 })), 13, 8);
  song.place(theme, 29, 8, 2);
  song.place(song.pattern('lead', 'jingle', 4, line(4, JINGLE, lead)), 37, 4);
  song.place(
    song.pattern('second', 'theme', 8, line(8, THEME_SECOND, { velocity: 86, gate: 0.8 })),
    29,
    8,
    2,
  );

  // Cavern
  song.place(song.pattern('bells', 'cavern', 8, line(8, BELLS, held)), 21, 8);
  song.place(song.pattern('pad', 'cavern', 8, line(8, PAD, { velocity: 84, gate: 1 })), 21, 8);
  song.place(
    song.pattern('keys', 'cavern', 8, line(8, CAVERN, { velocity: 92, gate: 0.95 })),
    21,
    8,
  );

  song.section('Power on', 'intro', 1, 4, 0.3);
  song.section('Title theme', 'a', 5, 8, 0.7);
  song.section('First stage', 'b', 13, 8, 0.85);
  song.section('Cavern', 'breakdown', 21, 8, 0.35);
  song.section('Theme, a tone higher', 'c', 29, 8, 1);
  song.section('Stage clear', 'outro', 37, 4, 0.8);

  song.chords(1, ['Am', 2], ['G', 1], ['E', 1]);
  song.chords(5, ['Am', 1], ['F', 1], ['C', 1], ['G', 1], ['Am', 1], ['F', 1], ['G', 1], ['E', 1]);
  song.chords(
    13,
    ['Dm', 1],
    ['G', 1],
    ['C', 1],
    ['Am', 1],
    ['Dm', 1],
    ['E', 1],
    ['Am', 1],
    ['E', 1],
  );
  song.chords(21, ['F', 2], ['Em', 2], ['Dm', 2], ['E', 2]);
  song.chords(
    29,
    ['Bm', 1],
    ['G', 1],
    ['D', 1],
    ['A', 1],
    ['Bm', 1],
    ['G', 1],
    ['A', 1],
    ['F#', 1],
  );
  song.chords(37, ['D', 1], ['G', 0.5], ['A', 0.5], ['Bm', 0.5], ['A', 0.5], ['D', 1]);

  return song.project();
}
