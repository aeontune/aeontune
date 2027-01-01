import { hits, line, Song, times } from './example-song-kit.js';

/*
 * Clockwork Picnic: a bouncy synth novelty tune in G major, in the manner of the
 * synthesizer pop records of the early 1970s. An original piece written for AeonTune.
 *
 * Intro 1-4, A 5-12, A again with strings 13-20, bridge 21-28, A with everything 29-36,
 * ending 37-40.
 */

// A staccato lead that hops through the chords: G Em C D, G Em Am D7.
const LEAD_A = `
  D5:2 G5:2 B5:2 G5:2 A5:2 G5:1 E5:1 D5:2 -:2 |
  E5:2 G5:2 B5:2 G5:2 E5:2 D5:1 B4:1 E5:2 -:2 |
  C5:2 E5:2 G5:2 E5:2 A5:2 G5:2 E5:2 C5:2 |
  D5:2 F#5:2 A5:2 F#5:1 D5:1 A4:2 D5:2 F#5:2 -:2 |
  D5:2 G5:2 B5:2 D6:2> B5:2 G5:1 A5:1 B5:2 -:2 |
  E5:2 G5:2 B5:2 E6:2> D6:2 B5:1 G5:1 E5:2 -:2 |
  A5:2 C6:2 E6:2> C6:2 A5:2 G5:2 E5:2 C5:2 |
  D5:2 F#5:2 A5:2 C6:2 B5:2 A5:2 F#5:2 D5:2`;

// The bridge sings more: Em Bm C G, Am Em D D.
const LEAD_BRIDGE = `
  B5:4_ G5:2 E5:2 G5:4_ B5:2 A5:2 |
  F#5:4_ D5:2 B4:2 D5:4_ F#5:2 E5:2 |
  E5:4_ C5:2 G4:2 C5:4_ E5:2 G5:2 |
  D5:6_ B4:2 D5:2 G5:2 B5:2 -:2 |
  C6:4_> A5:2 E5:2 A5:4_ C6:2 B5:2 |
  B5:4_ G5:2 E5:2 G5:4_ B5:2 G5:2 |
  A5:2 F#5:2 D5:2 F#5:2 A5:2 C6:2 A5:2 F#5:2 |
  D5:2< E5:2< F#5:2 G5:2 A5:2 B5:2> C6:2> D6:2>`;

const LEAD_END = `
  D5:2 G5:2 B5:2 G5:2 D6:2> B5:2 G5:2 D5:2 |
  E5:2 G5:2 C6:2 G5:2 E6:2> C6:2 G5:2 E5:2 |
  F#5:2 A5:2 D6:2 A5:2 C6:2 A5:2 F#5:2 D5:2 |
  G5:2> -:2 D5:2 -:2 G5:4_> -:4`;

// A walking bass in eighths, with a chromatic step into each new chord.
const BASS_INTRO = `
  G2:2 -:2 G3:2 -:2 G2:2 G2:2 G3:2 -:2 |
  G2:2 -:2 G3:2 -:2 G2:2 G2:2 G3:2 -:2 |
  C2:2 -:2 C3:2 -:2 C2:2 C2:2 C3:2 -:2 |
  D2:2 -:2 D3:2 -:2 D2:2 F#2:2 A2:2 C3:2`;
const BASS_A = `
  G2:2 G2:2 B2:2 D3:2 E3:2 D3:2 B2:2 A2:2 |
  E2:2 E2:2 G2:2 B2:2 D3:2 B2:2 G2:2 D2:2 |
  C2:2 C2:2 E2:2 G2:2 A2:2 G2:2 E2:2 C#2:2 |
  D2:2 D2:2 F#2:2 A2:2 C3:2 A2:2 F#2:2 A2:2 |
  G2:2 G2:2 B2:2 D3:2 E3:2 D3:2 B2:2 A2:2 |
  E2:2 E2:2 G2:2 B2:2 E3:2 D3:2 B2:2 G#2:2 |
  A2:2 A2:2 C3:2 E3:2 G3:2 E3:2 C3:2 A2:2 |
  D2:2 D2:2 F#2:2 A2:2 D3:2 C3:2 A2:2 F#2:2`;
const BASS_BRIDGE = `
  E2:2 -:2 B2:2 E3:2 E2:2 -:2 B2:2 G2:2 |
  B1:2 -:2 F#2:2 B2:2 B1:2 -:2 F#2:2 D2:2 |
  C2:2 -:2 G2:2 C3:2 C2:2 -:2 G2:2 E2:2 |
  G2:2 -:2 D3:2 G3:2 G2:2 -:2 D3:2 B2:2 |
  A2:2 -:2 E3:2 A3:2 A2:2 -:2 E3:2 C3:2 |
  E2:2 -:2 B2:2 E3:2 E2:2 -:2 B2:2 G2:2 |
  D2:2 -:2 A2:2 D3:2 D2:2 -:2 A2:2 F#2:2 |
  D2:2 D2:2 E2:2 E2:2 F#2:2 F#2:2 A2:2 A2:2`;
const BASS_END = `
  G2:2 G2:2 B2:2 D3:2 E3:2 D3:2 B2:2 G2:2 |
  C2:2 C2:2 E2:2 G2:2 A2:2 G2:2 E2:2 C#2:2 |
  D2:2 D2:2 F#2:2 A2:2 C3:2 A2:2 F#2:2 A2:2 |
  G2:2> -:2 D2:2 -:2 G1:4_> -:4`;

/** The low, middle and high notes that the plucked strings play in a bar of each chord */
const TRIADS: Readonly<Record<string, readonly [string, string, string]>> = {
  G: ['B3', 'D4', 'G4'],
  Em: ['B3', 'E4', 'G4'],
  C: ['C4', 'E4', 'G4'],
  D: ['A3', 'D4', 'F#4'],
  Am: ['C4', 'E4', 'A4'],
  Bm: ['B3', 'D4', 'F#4'],
};
/** Plucks on the off-beats, around the lead */
const plucks = (chords: readonly string[]) =>
  chords
    .map((name) => {
      const [low, middle, high] = TRIADS[name];
      return `-:2 ${low}:2 ${middle}:2 -:2 ${high}:2 -:2 ${middle}:2 ${low}:2`;
    })
    .join(' | ');

const CHORDS_A = ['G', 'Em', 'C', 'D', 'G', 'Em', 'Am', 'D'];
const CHORDS_BRIDGE = ['Em', 'Bm', 'C', 'G', 'Am', 'Em', 'D', 'D'];

// A second voice under the lead, in long notes.
const COUNTER_A = `
  B4:8 D5:4 B4:4 | G4:8 B4:4 G4:4 | E4:8 G4:4 C5:4 | A4:8 F#4:4 A4:4 |
  B4:8 D5:8 | E5:8 B4:8 | C5:8 A4:4 C5:4 | D5:4 C5:4 A4:4 F#4:4`;
const COUNTER_BRIDGE = `
  E4:8 G4:8 | F#4:8 D4:8 | E4:8 C4:8 | D4:8 G4:8 |
  A4:8 E4:8 | G4:8 E4:8 | F#4:8 A4:8 | A4:4 B4:4 C5:4 D5:4`;

// The string bed moves as little as it can from chord to chord.
const STRINGS_A = `
  G3+B3+D4:16 | G3+B3+E4:16 | G3+C4+E4:16 | F#3+A3+D4:16 |
  G3+B3+D4:16 | G3+B3+E4:16 | A3+C4+E4:16 | F#3+A3+C4+D4:16`;
const STRINGS_BRIDGE = `
  G3+B3+E4:16 | F#3+B3+D4:16 | G3+C4+E4:16 | G3+B3+D4:16 |
  A3+C4+E4:16 | G3+B3+E4:16 | F#3+A3+D4:16 | F#3+A3+C4+D4:16`;
const STRINGS_END = `G3+B3+D4:16 | G3+C4+E4:16 | F#3+A3+D4:16 | G3+B3+D4+G4:16`;

// Chords for the arpeggiator, which plays them in eighths over three octaves.
const ARP_INTRO = `G3+B3+D4:16 | G3+B3+D4:16 | G3+C4+E4:16 | A3+D4+F#4:16`;
const ARP_A = `
  G3+B3+D4:16 | G3+B3+E4:16 | G3+C4+E4:16 | A3+D4+F#4:16 |
  G3+B3+D4:16 | G3+B3+E4:16 | A3+C4+E4:16 | A3+D4+F#4:16`;
const ARP_END = `G3+B3+D4:16 | G3+C4+E4:16 | A3+D4+F#4:16 | G3+B3+D4:8 -:8`;

// Mielikki: kick 36, rim 37, snare 38, hi-hats 42 and 46, cymbal 49, tambourine 54, cowbell 56,
// bongos 60 and 61, maracas 70, claves 75.
const HAT = 'x.o.x.o.x.o.x.o.';
const SHAKE = '.g.g.g.g.g.g.g.g';
const BEAT = {
  36: 'x.....x.x.......',
  38: '....x.......x...',
  42: HAT,
  54: '......o.......o.',
  70: SHAKE,
  75: '...o..o...o.....',
};
const FILL = {
  36: 'x.....x.x.......',
  38: '....x.......x.xx',
  42: 'x.o.x.o.x.o.....',
  54: '......o.........',
  60: '........x..x....',
  61: '..........o..o..',
  70: SHAKE,
  75: '...o..o.........',
};
type Rows = Readonly<Record<number, string>>;
/** Seven bars of a beat and a fill in the eighth */
const phrase = (beat: Rows, fill: Rows): Rows =>
  Object.fromEntries(
    [...new Set([...Object.keys(beat), ...Object.keys(fill)])].map((drum) => [
      drum,
      times(7, beat[Number(drum)] ?? '................') +
        '|' +
        (fill[Number(drum)] ?? '................'),
    ]),
  );

export function clockworkPicnic() {
  const song = new Song({
    id: 'example-clockwork-picnic',
    title: 'Clockwork Picnic',
    bpm: 130,
    key: 'G',
    bars: 40,
  });

  song.track('drums', 'Mielikki', { kit: 'cr-78' }, { gain: 0.8 });
  song.track('toms', 'Sampsa hats and toms', { kit: 'tr-606' }, { gain: 0.5, pan: 0.2 });
  song.track(
    'bass',
    'Walking bass',
    { engine: 'otava', program: 'rubber-bass' },
    { gain: 0.72, role: 'bass' },
  );
  song.track(
    'lead',
    'Lead',
    { engine: 'otava', program: 'square-one' },
    {
      gain: 0.85,
      role: 'lead',
      effects: [{ type: 'delay', mix: 16, timeMs: 345, feedback: 22 }],
    },
  );
  song.track(
    'plucks',
    'Pizzicato',
    { engine: 'kullervo', program: 'pizzicato' },
    { gain: 0.8, pan: -0.3 },
  );
  song.track(
    'counter',
    'Counter-melody',
    { engine: 'otava', program: 'soft-whistle' },
    { gain: 0.5, pan: 0.3, role: 'lead' },
  );
  song.track(
    'strings',
    'Analog strings',
    { engine: 'kullervo', program: 'analog-strings' },
    { gain: 0.4, role: 'chords' },
  );
  song.track(
    'arp',
    'Wide pluck arp',
    { engine: 'kullervo', program: 'wide-pluck' },
    { gain: 0.5, pan: 0.25, role: 'chords' },
  );

  // Drums
  const drumsIntro = song.pattern(
    'drums',
    'intro',
    4,
    hits(4, {
      36: 'x...............|x...............|x.......x.......|x.......x.......',
      38: '................|................|................|............x.xx',
      42: times(3, HAT) + '|x.o.x.o.x.o.....',
      60: '................|................|................|........x.x.....',
      61: '................|................|................|.........o.o....',
      70: times(4, SHAKE),
    }),
  );
  const drumsMain = song.pattern('drums', 'main', 8, hits(8, phrase(BEAT, FILL)));
  const drumsBridge = song.pattern(
    'drums',
    'bridge',
    8,
    hits(
      8,
      phrase(
        {
          36: 'x.......x.......',
          37: '....x..x....x...',
          42: HAT,
          56: '..o.......o.....',
          70: SHAKE,
        },
        FILL,
      ),
    ),
  );
  const drumsEnd = song.pattern(
    'drums',
    'end',
    4,
    hits(4, {
      36: times(3, BEAT[36]) + '|x...x...x.......',
      38: times(3, BEAT[38]) + '|....x...X.......',
      42: times(3, HAT) + '|x.o.x.o.........',
      49: '................|................|................|........x.......',
      54: times(3, BEAT[54]) + '|................',
      70: times(3, SHAKE) + '|.g.g.g.g........',
      75: times(3, BEAT[75]) + '|................',
    }),
  );
  song.place(drumsIntro, 1, 4);
  song.place(drumsMain, 5, 16);
  song.place(drumsBridge, 21, 8);
  song.place(drumsMain, 29, 8);
  song.place(drumsEnd, 37, 4);

  // Sampsa: sixteenths on the hi-hat, a cymbal on the first beat and toms in the last bar
  const toms = song.pattern(
    'toms',
    'hats',
    8,
    hits(8, {
      41: times(7, '................') + '|............x.xx',
      42: times(7, 'xgogxgogxgogxgog') + '|xgogxgog........',
      46: times(7, '..............o.') + '|................',
      48: times(7, '................') + '|........x.x.....',
      49: 'x...............|' + times(7, '................'),
    }),
  );
  song.place(toms, 13, 8);
  song.place(toms, 29, 8);

  // Bass
  const bass = { velocity: 100, gate: 0.7 };
  song.place(song.pattern('bass', 'intro', 4, line(4, BASS_INTRO, bass)), 1, 4);
  const bassA = song.pattern('bass', 'a', 8, line(8, BASS_A, bass));
  song.place(bassA, 5, 16);
  song.place(song.pattern('bass', 'bridge', 8, line(8, BASS_BRIDGE, bass)), 21, 8);
  song.place(bassA, 29, 8);
  song.place(song.pattern('bass', 'end', 4, line(4, BASS_END, bass)), 37, 4);

  // Lead
  const lead = { velocity: 100, gate: 0.55 };
  const leadA = song.pattern('lead', 'a', 8, line(8, LEAD_A, lead));
  song.place(leadA, 5, 16);
  song.place(song.pattern('lead', 'bridge', 8, line(8, LEAD_BRIDGE, lead)), 21, 8);
  song.place(leadA, 29, 8);
  song.place(song.pattern('lead', 'end', 4, line(4, LEAD_END, lead)), 37, 4);

  // Plucked strings
  const plucked = { velocity: 84, gate: 0.6 };
  const plucksA = song.pattern('plucks', 'a', 8, line(8, plucks(CHORDS_A), plucked));
  song.place(plucksA, 13, 8);
  song.place(
    song.pattern(
      'plucks',
      'bridge',
      8,
      line(8, plucks(CHORDS_BRIDGE), { ...plucked, velocity: 72 }),
    ),
    21,
    8,
  );
  song.place(plucksA, 29, 8);

  // Counter-melody
  const sung = { velocity: 84, gate: 0.95 };
  song.place(song.pattern('counter', 'bridge', 8, line(8, COUNTER_BRIDGE, sung)), 21, 8);
  song.place(song.pattern('counter', 'a', 8, line(8, COUNTER_A, sung)), 29, 8);

  // Strings
  const bowed = { velocity: 80, gate: 1 };
  song.place(song.pattern('strings', 'a', 8, line(8, STRINGS_A, bowed)), 13, 8);
  song.place(song.pattern('strings', 'bridge', 8, line(8, STRINGS_BRIDGE, bowed)), 21, 8);
  song.place('strings-a', 29, 8);
  song.place(song.pattern('strings', 'end', 4, line(4, STRINGS_END, bowed)), 37, 4);

  // Arpeggio
  const held = { velocity: 88, gate: 1 };
  song.place(song.pattern('arp', 'intro', 4, line(4, ARP_INTRO, held)), 1, 4);
  song.place(song.pattern('arp', 'a', 8, line(8, ARP_A, held)), 29, 8);
  song.place(song.pattern('arp', 'end', 4, line(4, ARP_END, held)), 37, 4);

  song.section('Intro', 'intro', 1, 4, 0.3);
  song.section('Tune', 'a', 5, 8, 0.6);
  song.section('Tune with strings', 'a', 13, 8, 0.7);
  song.section('Bridge', 'b', 21, 8, 0.55);
  song.section('Tune with everything', 'a', 29, 8, 0.9);
  song.section('Ending', 'outro', 37, 4, 0.6);

  const one = (names: readonly string[]) => names.map((name) => [name, 1] as const);
  song.chords(1, ['G', 2], ['C', 1], ['D', 1]);
  song.chords(5, ...one(CHORDS_A), ...one(CHORDS_A), ...one(CHORDS_BRIDGE), ...one(CHORDS_A));
  song.chords(37, ['G', 1], ['C', 1], ['D', 1], ['G', 1]);

  return song.project();
}
