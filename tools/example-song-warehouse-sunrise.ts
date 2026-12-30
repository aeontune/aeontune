import { hits, line, Song, times } from './example-song-kit.js';

/*
 * Warehouse Sunrise: breakbeat rave in D minor at 145 BPM, in the manner of the hardcore of the
 * early 1990s. An original piece written for AeonTune, and the heaviest of the examples: fourteen
 * tracks, two arpeggios and long reverb tails, for testing how playback holds up.
 *
 * Intro 1-8, build 9-16, drop 17-24, second part 25-32, breakdown 33-40, second drop 41-48,
 * outro 49-52.
 */

// The hook: a call over D minor and an answer over Bb and C.
const HOOK_CALL = `A5:2> -:1 A5:1 D6:2> -:1 C6:1 A5:2 F5:2 G5:2 A5:2`;
const HOOK_A = `
  ${HOOK_CALL} |
  F5:3 -:1 D5:2 F5:2 G5:2 A5:4_ -:2 |
  Bb5:2> -:1 Bb5:1 D6:2> -:1 C6:1 Bb5:2 F5:2 G5:2 Bb5:2 |
  C6:3> -:1 G5:2 E5:2 G5:2 C6:2 D6:4_>`;
// The same call with answers over F and A.
const HOOK_B = `
  ${HOOK_CALL} |
  C6:3> -:1 A5:2 F5:2 A5:2 C6:4_ -:2 |
  Bb5:2> -:1 Bb5:1 D6:2> -:1 C6:1 Bb5:2 F5:2 G5:2 Bb5:2 |
  A5:3> -:1 E5:2 C#5:2 E5:2 A5:2 C#6:4_>`;

// The hook slowed down to a tune for the breakdown: Bb C Dm Dm, Gm A Dm A.
const KEYS = `
  D5:4 F5:4 Bb5:6 A5:2 | G5:4 E5:4 C5:6 E5:2 | F5:4 A5:4 D6:8> | C6:4 A5:4 F5:4 D5:4 |
  Bb5:4 G5:4 D5:6 G5:2 | A5:4 E5:4 C#5:6 E5:2 | F5:4 A5:4 D6:8> | C#6:4 A5:4 E5:4 A5:4`;

// TB-303: a bar of sixteenths for each chord, with accents on the octave and slides into it.
const acid = (low: string, third: string, fifth: string, seventh: string, high: string) =>
  `${low}:1 ${low}:1 ${high}:1! -:1 ${third}:1 ${low}:1~ ${fifth}:1 -:1 ` +
  `${low}:1 ${seventh}:1!~ ${high}:1 -:1 ${fifth}:1 ${third}:1 ${low}:1~ ${third}:1`;
const ACID_DM = `
  D2:1 D2:1 D3:1! -:1 F2:1 D2:1~ A2:1 -:1 D2:1 C3:1!~ D3:1 -:1 A2:1 G2:1 F2:1~ D2:1 |
  D2:1 D2:1 D3:1! -:1 Bb2:1 A2:1~ F2:1 -:1 G2:1 A2:1!~ C3:1 -:1 D3:1! C3:1 A2:1~ F2:1`;
const ACID_A = `${ACID_DM} | ${acid('Bb1', 'D2', 'F2', 'A2', 'Bb2')} | ${acid('C2', 'E2', 'G2', 'Bb2', 'C3')}`;
const ACID_B = `
  D2:1 D2:1 D3:1! -:1 F2:1 D2:1~ A2:1 -:1 D2:1 C3:1!~ D3:1 -:1 A2:1 G2:1 F2:1~ D2:1 |
  ${acid('F2', 'A2', 'C3', 'E3', 'F3')} |
  ${acid('Bb1', 'D2', 'F2', 'A2', 'Bb2')} |
  ${acid('A1', 'C#2', 'E2', 'G2', 'A2')}`;
// The breakdown keeps a pulse on the root.
const pulse = (low: string, fifth: string, high: string) =>
  `${low}:1 -:1 ${low}:1 ${high}:1! -:2 ${low}:1 ${low}:1 -:2 ${low}:1~ ${fifth}:1 ${low}:1 -:1 ${high}:1! -:1`;
const ACID_PULSE = `${pulse('D2', 'A2', 'D3')} | ${pulse('A1', 'E2', 'A2')}`;

// A sub bass that follows the kick.
const sub = (root: string, lift: string) => `${root}:6_ -:2 ${root}:3 -:1 ${root}:2 ${lift}:2`;
const REESE_A = `
  ${sub('D2', 'F2')} | D2:6_ -:2 D2:2 A1:2 C2:4_ | ${sub('Bb1', 'D2')} | C2:6_ -:2 C2:2 E2:2 G2:2 C2:2`;
const REESE_END = `D2:16_ | D2:16_ | D2:16_ | D2:4_ -:12`;
// The wobble holds a note for each chord: Dm F Bb A.
const WOBBLE_B = `D2:16_ | F2:16_ | Bb1:16_ | A1:8_ A2:4_ A1:4_`;

// Rave stabs. A chord and the two rhythms that it is hit in.
const push = (notes: string) =>
  `${notes}:1> -:2 ${notes}:1 -:2 ${notes}:2 -:4 ${notes}:1 -:1 ${notes}:2`;
const drive = (notes: string) =>
  `${notes}:1> -:2 ${notes}:1 -:2 ${notes}:1 -:2 ${notes}:1 -:2 ${notes}:2> -:2`;
const STAB_A = `${push('D4+F4+A4')} | ${drive('D4+F4+A4')} | ${push('D4+F4+Bb4')} | ${drive('E4+G4+C5')}`;
const STAB_B = `${push('D4+F4+A4')} | ${drive('C4+F4+A4')} | ${push('D4+F4+Bb4')} | ${drive('C#4+E4+A4')}`;

const PAD_BREAKDOWN = `
  Bb3+D4+F4:16 | G3+C4+E4:16 | A3+D4+F4:32 |
  G3+Bb3+D4:16 | A3+C#4+E4:16 | A3+D4+F4:16 | A3+C#4+E4:16`;
const PAD_DROP = `A3+D4+F4:32 | Bb3+D4+F4:16 | C4+E4+G4:16`;
const PAD_END = `D3+A3+D4+F4:64`;
const SWEEP_D = `D3+A3+D4:64`;
const SWEEP_TURN = `D3+A3+D4:32 | Bb2+F3+D4:16 | C3+G3+E4:16`;
const SWEEP_BREAKDOWN = `Bb2+F3:16 | C3+G3:16 | D3+A3:32`;
// Chords for the arpeggiators
const ARP_DM = `D4+F4+A4:64`;
const ARP_A = `D4+F4+A4:32 | D4+F4+Bb4:16 | E4+G4+C5:16`;
const HARP = `G3+Bb3+D4:16 | A3+C#4+E4:16 | A3+D4+F4:16 | A3+C#4+E4:16`;

// TR-909: kick 36, snare 38, hi-hats 42 and 46, cymbal 49
const REST = '................';
const HATS = 'x.xox.xox.xox.xo';
const BREAK_1 = { 36: 'x.........x.....', 38: '....x..g.g..x...', 42: HATS, 46: REST };
const BREAK_2 = {
  36: 'x..x......x..x..',
  38: '....x..g....x.gg',
  42: HATS,
  46: '..............o.',
};
const BREAK_FILL = {
  36: 'x.........x.....',
  38: '....x..g.x.xx.xX',
  42: 'x.xox.xox.xo....',
  46: REST,
};
const row = (drum: 36 | 38 | 42 | 46, ...bars: (typeof BREAK_1)[]) =>
  bars.map((bar) => bar[drum]).join('|');
const breaks = (...bars: (typeof BREAK_1)[]) => ({
  36: row(36, ...bars),
  38: row(38, ...bars),
  42: row(42, ...bars),
  46: row(46, ...bars),
});

export function warehouseSunrise() {
  const song = new Song({
    id: 'example-warehouse-sunrise',
    title: 'Warehouse Sunrise',
    bpm: 145,
    key: 'Dm',
    bars: 52,
    masterGain: 0.6,
  });

  song.track('break', 'TR-909 break', { kit: 'tr-909' }, { gain: 0.8 });
  song.track('perc', 'TR-808 percussion', { kit: 'tr-808' }, { gain: 0.5, pan: 0.2 });
  song.track(
    'acid',
    'TB-303',
    {
      tb303: {
        wave: 'saw',
        tuning: 0,
        cutoff: 0.3,
        resonance: 0.8,
        envMod: 0.55,
        decay: 0.4,
        accent: 0.7,
      },
    },
    {
      gain: 0.55,
      pan: -0.15,
      role: 'lead',
      effects: [{ type: 'overdrive', mix: 40, driveDb: 8 }],
    },
  );
  song.track(
    'reese',
    'Reese bass',
    { engine: 'ukko', program: 'reese' },
    { gain: 0.8, role: 'bass' },
  );
  song.track(
    'wobble',
    'Wobble bass',
    { engine: 'ukko', program: 'eighth-wub' },
    { gain: 0.6, role: 'bass' },
  );
  song.track(
    'stabs',
    'Rave stabs',
    { engine: 'otava', program: 'warehouse-stab' },
    {
      gain: 0.5,
      pan: 0.2,
      role: 'chords',
      filter: { enabled: true, mode: 'lowpass', cutoff: 1, resonance: 0.2 },
      effects: [{ type: 'delay', mix: 18, timeMs: 310, feedback: 30 }],
    },
  );
  song.track(
    'hook',
    'Hook',
    { engine: 'ukko', program: 'sync-lead' },
    {
      gain: 0.75,
      pan: -0.1,
      role: 'lead',
      effects: [{ type: 'delay', mix: 16, timeMs: 310, feedback: 25 }],
    },
  );
  song.track(
    'pad',
    'Pad',
    { engine: 'kullervo', program: 'neon-rain' },
    { gain: 0.5, role: 'pad' },
  );
  song.track(
    'sweep',
    'Filter sweep',
    { engine: 'kullervo', program: 'slow-sweep' },
    { gain: 0.5, role: 'pad' },
  );
  song.track(
    'keys',
    'Breakdown keys',
    { engine: 'kullervo', program: 'tine-dream' },
    { gain: 0.7, pan: 0.1, role: 'lead' },
  );
  song.track(
    'tide',
    'Slow tide arp',
    { engine: 'kullervo', program: 'slow-tide-run' },
    { gain: 0.5, pan: -0.3, role: 'chords' },
  );
  song.track(
    'harp',
    'Harp run',
    { engine: 'kullervo', program: 'harp-run' },
    { gain: 0.5, pan: 0.3, role: 'chords' },
  );
  song.track(
    'strings',
    'String swell',
    { engine: 'kullervo', program: 'string-swell' },
    { gain: 0.55, role: 'pad' },
  );
  song.track('riser', 'Riser', { engine: 'ukko', program: 'uplifter-4' }, { gain: 0.7 });

  // The break
  const hats = song.pattern('break', 'hats', 1, hits(1, { 42: 'x.o.x.o.x.o.x.o.' }));
  const breakLoop = song.pattern('break', 'loop', 2, hits(2, breaks(BREAK_1, BREAK_2)));
  // A snare roll over four bars that gets faster and louder, and no kick before the drop
  const build = song.pattern(
    'break',
    'build',
    4,
    hits(4, {
      36: 'x...x...x...x...|x...x...x...x...|x...x...x...x...|x...x...........',
      38: 'o...o...o...o...|o.o.o.o.o.o.o.o.|ooooooooxxxxxxxx|xxxxxxxxxxxxXXXX',
      42: times(3, 'x.o.x.o.x.o.x.o.') + '|' + REST,
    }),
  );
  const main = song.pattern(
    'break',
    'main',
    8,
    hits(8, {
      ...breaks(BREAK_1, BREAK_2, BREAK_1, BREAK_2, BREAK_1, BREAK_2, BREAK_1, BREAK_FILL),
      49: 'x...............|' + times(7, REST),
    }),
  );
  const tension = song.pattern(
    'break',
    'tension',
    4,
    hits(4, {
      38: `${REST}|${REST}|o...o...o.o.o.o.|ooooooooxxxxXXXX`,
      42: 'o...o...o...o...|o...o...o...o...|o.o.o.o.o.o.o.o.|' + REST,
    }),
  );
  const out = song.pattern(
    'break',
    'out',
    4,
    hits(4, {
      36: `${BREAK_1[36]}|${BREAK_2[36]}|x...............|x...............`,
      38: `${BREAK_1[38]}|${BREAK_2[38]}|${REST}|${REST}`,
      42: `${HATS}|${HATS}|x.o.x.o.x.o.x.o.|${REST}`,
      49: `x...............|${REST}|${REST}|x...............`,
    }),
  );
  song.place(hats, 5, 4);
  song.place(breakLoop, 9, 4);
  song.place(build, 13, 4);
  song.place(main, 17, 16);
  song.place(tension, 37, 4);
  song.place(main, 41, 8);
  song.place(out, 49, 4);

  // TR-808: clap 39, cowbell 56, congas 62 and 64, maracas 70
  const perc = song.pattern(
    'perc',
    'loop',
    2,
    hits(2, {
      39: '....x.......x...|....x.......x...',
      56: '..x...x..x..x...|..x...x..x....x.',
      62: '.......x........|.......x.....xx.',
      64: '...........x....|...........x....',
      70: times(2, '.g.g.g.g.g.g.g.g'),
    }),
  );
  song.place(perc, 17, 16);
  song.place(perc, 41, 8);

  // TB-303
  const squelch = { velocity: 96, gate: 0.5 };
  const acidA = song.pattern('acid', 'a', 4, line(4, ACID_A, squelch));
  song.place(acidA, 5, 20);
  song.place(song.pattern('acid', 'b', 4, line(4, ACID_B, squelch)), 25, 8);
  song.place(song.pattern('acid', 'pulse', 2, line(2, ACID_PULSE, squelch)), 37, 4);
  song.place(acidA, 41, 8);
  song.place(song.pattern('acid', 'dm', 2, line(2, ACID_DM, squelch)), 49, 3);
  // The filter opens through the intro and the build, closes for the breakdown and at the end.
  song.automate(
    'acid',
    'cutoff',
    [1, 0.1],
    [9, 0.3],
    [17, 0.55],
    [25, 0.5],
    [29, 0.75],
    [33, 0.2],
    [37, 0.15],
    [41, 0.6],
    [49, 0.6],
    [52.9, 0.1],
  );
  song.automate('acid', 'resonance', [1, 0.5], [13, 0.7], [17, 0.85], [33, 0.6], [41, 0.85]);
  song.automate('acid', 'envMod', [9, 0.3], [17, 0.6], [33, 0.4], [41, 0.65]);

  // Basses
  const low = { velocity: 104, gate: 0.9 };
  const reese = song.pattern('reese', 'a', 4, line(4, REESE_A, low));
  song.place(reese, 9, 16);
  song.place(reese, 41, 8);
  song.place(song.pattern('reese', 'end', 4, line(4, REESE_END, low)), 49, 4);
  song.place(song.pattern('wobble', 'b', 4, line(4, WOBBLE_B, low)), 25, 8);

  // Stabs, behind a filter that opens during the build
  const stab = { velocity: 100, gate: 0.8 };
  const stabA = song.pattern('stabs', 'a', 4, line(4, STAB_A, stab));
  song.place(stabA, 13, 12);
  song.place(song.pattern('stabs', 'b', 4, line(4, STAB_B, stab)), 25, 8);
  song.place(stabA, 41, 8);
  song.automate('stabs', 'cutoff', [13, 0.35], [17, 1]);

  // Hook
  const hook = { velocity: 102, gate: 0.8 };
  const hookA = song.pattern('hook', 'a', 4, line(4, HOOK_A, hook));
  song.place(hookA, 17, 8);
  song.place(song.pattern('hook', 'b', 4, line(4, HOOK_B, hook)), 25, 8);
  song.place(hookA, 41, 8);

  // Pad, sweep, keys and strings
  const held = { velocity: 86, gate: 1 };
  song.place(song.pattern('pad', 'breakdown', 8, line(8, PAD_BREAKDOWN, held)), 33, 8);
  song.place(song.pattern('pad', 'drop', 4, line(4, PAD_DROP, held)), 41, 8);
  song.place(song.pattern('pad', 'end', 4, line(4, PAD_END, held)), 49, 4);
  const sweepD = song.pattern('sweep', 'd', 4, line(4, SWEEP_D, held));
  song.place(sweepD, 1, 4);
  song.place(song.pattern('sweep', 'turn', 4, line(4, SWEEP_TURN, held)), 5, 4);
  song.place(song.pattern('sweep', 'breakdown', 4, line(4, SWEEP_BREAKDOWN, held)), 33, 4);
  song.place(sweepD, 49, 4);
  song.place(song.pattern('keys', 'tune', 8, line(8, KEYS, { velocity: 94, gate: 0.95 })), 33, 8);
  song.place(song.pattern('strings', 'pedal', 4, line(4, 'A4+A5:64', held)), 37, 4);
  song.place(song.pattern('strings', 'drop', 4, line(4, 'D5+A5:64', held)), 41, 8);

  // Arpeggios
  song.place(song.pattern('tide', 'dm', 4, line(4, ARP_DM, held)), 1, 4);
  const tide = song.pattern('tide', 'a', 4, line(4, ARP_A, held));
  song.place(tide, 5, 12);
  song.place(tide, 41, 8);
  song.place(song.pattern('harp', 'breakdown', 4, line(4, HARP, held)), 37, 4);

  // A riser of four bars before each drop
  const rise = song.pattern('riser', 'rise', 4, line(4, 'C4:64', { velocity: 100, gate: 1 }));
  song.place(rise, 13, 4);
  song.place(rise, 37, 4);

  song.section('Intro', 'intro', 1, 8, 0.3);
  song.section('Build', 'build', 9, 8, 0.6);
  song.section('Drop', 'drop', 17, 8, 0.9);
  song.section('Second part', 'b', 25, 8, 0.95);
  song.section('Breakdown', 'breakdown', 33, 8, 0.4);
  song.section('Second drop', 'drop', 41, 8, 1);
  song.section('Outro', 'outro', 49, 4, 0.5);

  const loop = [
    ['Dm', 2],
    ['Bb', 1],
    ['C', 1],
  ] as const;
  const second = [
    ['Dm', 1],
    ['F', 1],
    ['Bb', 1],
    ['A', 1],
  ] as const;
  song.chords(1, ['Dm', 4], ...loop, ...loop, ...loop, ...loop, ...loop, ...second, ...second);
  song.chords(33, ['Bb', 1], ['C', 1], ['Dm', 2], ['Gm', 1], ['A', 1], ['Dm', 1], ['A', 1]);
  song.chords(41, ...loop, ...loop, ['Dm', 4]);

  return song.project();
}
