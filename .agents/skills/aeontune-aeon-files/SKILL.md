---
name: aeontune-aeon-files
description: Write, change, check or explain .aeon files, the song format of AeonTune. Use when someone wants a new song, loop or demo as an .aeon file, wants an existing .aeon file edited or described, or asks which instruments, programs and controls a track can use.
---

# AeonTune .aeon files

An `.aeon` file is a ZIP archive with `project.json` (the song) at its root and the files of its recordings in `audio/`. The studio opens it with **Projects → Import project**.

- [references/format.md](references/format.md) has every field, its limits and a complete small project. Read it before you write or change JSON.
- [references/instruments.md](references/instruments.md) lists every drum machine, instrument, program and control. It is long, so search it for the instrument you need (`` ### `ilmarinen` ``). Take every ID from it and invent none: the studio plays another sound for a program that it does not know, without an error.

To turn the stems of a finished song into a project, use the `aeontune-song-conversion` skill and this one for the file.

## Ways to work

| Situation | Way |
| --- | --- |
| New song, in the AeonTune repository | A TypeScript source with the song kit, below |
| Change of an existing file | Unpack, change `project.json`, pack again |
| No repository at hand | Write `project.json` by hand or with a script, and pack it with any ZIP program |

Run the commands from the root of the repository, after `npm ci`. Keep the songs of the user in `work/`, which Git ignores, and out of commits. Only songs that are made as examples belong in `examples/`.

```bash
npm run aeon -- work/my-song/song.ts                                  # check, and show what each track plays
npm run aeon -- work/my-song/song.ts --out work/my-song/song-v001.aeon
npm run aeon -- song.aeon                                             # describe and check a file
```

The command takes a `.ts` source, a `.json` project, a folder with `project.json` and `audio/`, or an `.aeon` file. It validates the project, checks the names of sounds and the ranges of controls, and refuses to write a file with a problem. Read its warnings too. It does not write over a file without `--force`: give each version a new number, because the user may have edited the last one in the studio.

### Change an existing file

```bash
mkdir song && unzip song.aeon -d song
# change song/project.json
npm run aeon -- song --out song-v002.aeon
```

Keep `projectId` and the IDs of everything that stays, and raise `revisionId` by one. Leave notes and tracks with `locked: true` alone, and do not change or remove notes with `origin: "user"` unless the user asked for it. Say what you changed.

### Without the repository

Pack from inside the folder, so that `project.json` is at the root of the archive:

```bash
cd song && zip -r ../song.aeon project.json $( [ -d audio ] && echo audio )
```

Nothing has checked the names of sounds then. Check them against the reference, and say that importing the file in the studio is still to be done.

## Compose

1. Settle the style, tempo, key and length. One constant tempo and 4/4 are all there is.
2. Plan sections of 4, 8 or 16 bars with a role and an energy, and which tracks play in each. An arrangement has tracks that come and go, a change every 4 or 8 bars, and an ending.
3. Write the chords first, then bass and drums, then the lead, and fills last.
4. Write short patterns and repeat them with clips. Do not write out a loop bar by bar.
5. Leave room: one bass at a time below about C3, chords from C3 to C5, a lead above them. Start with drums and bass at a gain of 0.7 to 0.8, a lead at 0.7 and chords and pads at 0.4 to 0.55.
6. Check with the command and read its table: ranges, bars and note counts show most mistakes.

You cannot hear the result. Say what was checked and that the balance and the sounds have to be judged by ear. Write original music, and do not copy a melody or riff of an existing song.

### The song kit

`tools/example-song-kit.ts` has a notation for notes and drums. The songs in `tools/example-song-*.ts` are full examples.

```ts
// work/my-song/song.ts
import { hits, line, Song, times, words } from '../../tools/example-song-kit.js';

const song = new Song({ id: 'my-song', title: 'My song', bpm: 120, key: 'Em', bars: 8 });

song.track('drums', 'Drums', { kit: 'tr-909' }, { gain: 0.8 });
song.track(
  'guitar',
  'Guitar',
  { engine: 'ilmarinen', program: 'power-fifths', values: { drive: 0.7 } },
  { gain: 0.7, effects: [{ type: 'reverb', mix: 12, decayMs: 1200, damping: 50, preDelayMs: 10 }] },
);
song.track('voice', 'Voice', { engine: 'vipunen', program: 'speaking-machine' }, { gain: 0.8 });

// One character for each sixteenth: x hit, X accent, o soft, g ghost, . rest
const beat = song.pattern(
  'drums',
  'beat',
  1,
  hits(1, { 36: 'x...x...x...x...', 38: '....x.......x...', 42: 'x.o.x.o.x.o.x.o.' }),
);
// pitch:sixteenths. - rest, > louder, < softer, _ held to the full, ! accent, ~ slide to the next
const riff = song.pattern('guitar', 'riff', 2, line(2, `${'E2:1 '.repeat(12)} G2:4_ | E2:8_! D2:8_`));
const says = song.pattern('voice', 'says', 2, words(line(2, 'E3:4 G3:4 A3:8 | B3:16_'), 'Ma- chine mu- sic'));

song.place(beat, 1, 8); // from bar 1 for 8 bars
song.place(riff, 1, 8);
song.place(says, 5, 4);
song.section('Intro', 'intro', 1, 4, 0.4);
song.section('Main', 'a', 5, 4, 0.8);
song.chords(1, ['Em', 4], ['G', 2], ['D', 2]);
song.automate('guitar', 'volume', [1, 0.4], [5, 0.7]);
song.automate('drums', 'lowCut', [1, 0.45], [4.9, 0.6], [5, 0]); // thin until bar 5, then untouched
song.automate('guitar', 'ilmarinen.tone', [1, 0.4], [5, 0.7]); // a control, in its own values
song.automate('guitar', 'cutoff', [1, 0.5, 'hold'], [1.25, 0.8, 'hold'], [1.5, 0.6]); // steps, then a line

export default song.project();
```

`song.group('drum-bus', 'Drum bus', ['kick', 'hats'], { effects: [{ type: 'compressor', thresholdDb: -18, ratio: 2, attackMs: 20, releaseMs: 150, makeupDb: 2 }] })` sends tracks that exist already through one channel, and moves them next to each other. It takes `gain`, `trimDb`, `pan`, `filter`, `tone`, `effects`, `muted` and `solo`, and is at 0 dB without a `gain`. `song.automate('drum-bus', 'cutoff', [1, 0.3], [5, 1])` moves the group with the lanes `volume`, `pan`, `lowCut`, `cutoff` and `resonance`. Use a group where several tracks are one sound, such as a bass in layers or a drum machine on several tracks. A track that needs a setting of its own keeps it in its own channel.

**Level.** `gain` ends at 1, which is 0 dB, and drum kits are quiet there. Raise a track or a group with `trimDb`, from -24 to 24: `song.track('drums', 'Drums', { kit: 'cr-78' }, { gain: 0.8, trimDb: 10 })`. It comes before the effects, so set the threshold of a compressor after it. Do not use the makeup gain of a compressor for level.

`times(8, row)` repeats a bar of drums. `song.lyric(text, bar, bars)` adds a line of lyrics for people to read. The option `tone` of a track has the low cut, the equalizer and the width: `tone: { lowCut: { cutoff: lowCutAt(80), slope: 24 }, eq: { lowMid: { hz: 300, gainDb: -4, q: 2 } }, spread: 30 }`, with `lowCutAt` from `shared/channel-tone.ts`. Hiisi is `{ tb303: { wave, tuning, cutoff, resonance, envMod, decay, accent } }`. For recordings, `readRecording` and `writeSong` of `tools/song-files.ts` go with `song.audioTrack`, `song.clip` and `song.loop`, as step 8 of the `aeontune-song-conversion` skill shows. Call `song.loop` once for each loop of a Sampo track, and `song.slices` for a pattern of your own on one of them. The kit has no external MIDI: add it to the project before the export.

## Choose and write for the instruments

| `presetId` | Use it for | How to write for it |
| --- | --- | --- |
| `tr-808` (Tuoni), `tr-909` (Kaleva), `cr-78` (Mielikki), `tr-606` (Sampsa) | Drum machines | Channel 9. Not every kit has every sound: Sampsa and Mielikki have no clap. A hi-hat (42, 44 or 46) cuts the last one of its own track, so an open hat ends at the next closed one. Hats on two tracks sound together |
| `chip`, `sid` (Ahjo Vasara), `hex` | Drums with character: game console, home computer, electronic | Channel 9, as above |
| `kohina` | Hi-hats of full noise from 300 Hz up that are cut instead of fading | Channel 9. Its kick, snare and crash are those of `tr-606` and its clap that of `hex`, so take the kick from another track when it has to carry the song |
| `tuoni-model` (Tuoni model) | A trial: the sounds of Tuoni made in code instead of played from recordings, to be compared with `tr-808` ([#227](https://github.com/aeontune/aeontune/issues/227)) | Channel 9, with the sounds of `tr-808`. A kit on trial may still go, so do not use it in a song that has to keep |
| `gm` | Acoustic drums and percussion | Channel 9, with the whole General MIDI percussion map |
| `acid` (Hiisi) | Acid lines | Editor `mono`, settings in `tb303` and no `patch`. `accent` and `slide` on notes make the line. Lanes `cutoff`, `resonance`, `envMod`, `decay` and `accent` turn its knobs, and `channel.cutoff` and `channel.resonance` the filter of the channel |
| `pluck` | A plain pluck | No `patch` |
| `otava` | Trance: supersaw leads, arpeggios, stabs, pads, rolling bass | Arp programs play the notes of a held chord by themselves, so write held chords. Its Bass programs sound an octave below the notes: write them an octave higher, or set `octave` to 0 |
| `ukko` | Wavetable: wobble, reese and sub bass, wobble arpeggios, risers, impacts | Below. Hold a riser for the length in its name, in bars, so that it ends on the drop |
| `kullervo` | Analog pads, strings, brass, sweeps, keys, arpeggios | Give slow pads and swells notes of a bar or more. Arp programs as in Otava |
| `ilmarinen` | Machine guitar: riffs, power chords, leads, chord walls | Below |
| `turso` | Rhythm bass: rolling, offbeat, plucked, funk, distorted and deep lines | Below |
| `louhi` | Organ with drawbars: house and techno organ bass, stabs, chords, full organ, arpeggios | Below |
| `c64` (Ahjo Kantele) | Sound of the chip of a 1980s home computer: leads, basses, fast chords, effects | The Arp programs named `…-chord`, `chord-arp` and `arp-pluck` play a held chord at frame speed, and the shimmers and bubbles make their chord from one note. The chip has little sense of velocity. Drums programs are single sounds on a melodic track |
| `general-midi` | Piano, acoustic guitar, winds, solo strings, and tracks for MIDI export | Programs are `gm-001-…` to `gm-128-…`. They only approximate the instruments |
| `vipunen` | A machine voice that speaks and sings | [Voice instruments](#vipunen-and-ilmatar) |
| `ilmatar` | A singing voice: hums, vowels, tuned and soft leads, backing choirs | [Voice instruments](#vipunen-and-ilmatar) |
| `sampo` | Sliced loops, up to 32 on one track | Needs `sampler` and a recording. Slice 1 of every loop is note 36, and each next slice a semitone up. A pattern plays one loop: the first, or the one of its `loopId` |
| `midi` | External gear | Silent in the browser and in a WAV file. `patch` is `{ "program": "external", "values": { "channel": 1 } }` |
| `audio` | Recordings | A track of `kind: "audio"` with `audioClips` and no patterns |

### Ilmarinen

The guitar reads its playing from ordinary notes.

- **Length is the mute.** With the Riff and Power chord programs, a note shorter than a sixteenth is muted and a longer one rings. In the kit `E2:1` is a muted sixteenth and `E2:1_` an open one.
- **Accent** or a velocity of 110 and more picks harder.
- **Bends and slides**, in the Mono programs: a note that starts before the one before it ends moves the string without a pick. So does a note right after one with `slide`. A bend up and back is three connected notes. Muted notes do not slide.
- **Power chords** come from single notes, with the switch `chord` or the Power chord programs. Do not write the fifth as well.
- **Chords** programs play up to six strings. Write the chord as a guitar has it, such as E2+B2+E3+G3+B3+E4.
- **Scrapes of the pick** are the keys below E1 (28): an even key rises and an odd one falls, for as long as the note lasts.
- The lane `ilmarinen.tone` opens and closes the tone over the bars.
- Its range is about D#2 to A5. For movement use the Flanger and wah programs, and add echo as a channel effect.

### Ukko

- **Wobbles with a steady sub** are the programs `steady-wub`, `hollow-wub`, `talking-wub`, `torn-wub`, `wire-wub` and `wide-wub`. Their movement follows the bars of the song, so short notes, long notes and rests all fit into it. `cutoff` can take any value there without the level jumping. In the other Wobble programs the wobble starts again with each note, so hold the note for the movement.
- **Velocity opens the filter** of these programs: 96 is a plain note. Vary it from note to note, because a row of equal notes is a row of equal zaps. In the kit: `line(1, 'E1:1 E1:1! G1:2 E1:1 -:1 B1:2_ E1:4_ D1:1 E1:1 G1:2!')`.
- **`l1Motion` is the wobble pattern**, with rates and depths that change inside it. `l1Cut` sets how far it moves the filter. For a steady rate set `l1Motion` to 0 and choose `l1Sync`.
- **Wobble arpeggios** are the Arp programs, `wub-climb` and the others. Write a held chord between E1 and A2, and they play its notes.
- **`fMode` 1 is the steady filter** for a program of your own. It takes the lows from `subLevel`, so keep the sub on. 0 is the filter of the older programs.
- **Lanes** turn its own controls: `ukko.cutoff` and `ukko.reso` for its filter, `ukko.l1Cut` for the depth of the wobble, `ukko.l1Sync` for its rate and `ukko.l1Motion` for its pattern (switches: put a point on the tick of the note that changes them), `ukko.l1Rate` where `l1Sync` is 0, and `ukko.subLevel`. The bare `cutoff` lane is the filter of the channel and takes the sub with it. For a filter that opens over the bars use `ukko.cutoff`, with `fMode` 1 so that the level stays.

### Turso

One track is a whole bass: sub, body and attack are layers of the instrument, so do not split it over tracks. Editor `mono`, one note at a time, best between E1 and E3. It reads its playing from ordinary notes.

- **Velocity is tone.** 96 is a plain note. Vary it, because a line at one velocity is a flat one.
- **Ghost notes** have a velocity of 40 or less, as short notes between the main ones.
- **Accents** have `accent` or a velocity of 110 and more. They open the filter, and accents in a row open it further each time, so place a few.
- **Length is the damping.** A note under a thirty-second is damped and a longer one rings. Vary short and long notes.
- **Slides**: a note that starts before the one before it ends, or right after one with `slide`, moves without a new attack.
- **Repeats** within a sixteenth are two to four notes of equal length in it.
- **Lanes** `cutoff`, `resonance`, `envMod`, `decay` and `accent` turn its own knobs, with the values of the panel from 0 to 1. Use a `cutoff` lane for a filter that opens over the bars, or points with `'hold'` for a filter with a place on every note. The filter of the channel has the lanes `channel.cutoff` and `channel.resonance` here, for a sweep over a section.
- **A wobble that changes between notes** is one track with the lanes `turso.wobble` (depth, 0 to 1) and `turso.wobbleRate` (a switch: put a point on the tick of each note that changes it). `turso.sub` lets the sub swell or leave.
- The sub does not follow the velocity. `subOctave` 2 keeps it in one low octave under a line that jumps.

### Louhi

One track is one manual of an organ. Its notes sound at the pitch that is written, and the 16′ drawbar adds the octave below.

- **Bass programs are mono.** Write one note at a time, best between E1 and E3. A note that starts before the one before it ends slides to it without a new percussion, by the time of `slide`. Leave a gap, however short, where each note should strike.
- **House, Organ and Techno programs play chords** of up to 16 notes. The stabs are short by themselves, so a sixteenth and a longer note sound nearly alike.
- **Drawbars** are `bar16`, `bar513`, `bar8`, `bar4`, `bar223`, `bar2`, `bar135`, `bar113` and `bar1`, from 0 to 1. One step of eight is 0.125 and 3 dB.
- **Percussion** is a layer of its own: `percussion` is its level, `harmonic` the drawbar whose tone it strikes, `strike` goes from a pure tone to all overtones, and `percussionDecay` is its fall. `percussionMode` 1 strikes only the first of connected notes.
- **Velocity** moves the percussion, the strike, the filter and the level by the four `velocity…` controls. Most Organ programs follow none of it, as an old organ.
- **Arpeggios** are `glass-sixteenths` and `filtered-run`: write held chords. `arpMode` 0 turns the arpeggiator off, and `arpMode`, `arpRate`, `arpOctaves` and `arpGate` put one on any poly program.
- **Movement** is a chorus or a rotary speaker (`movement` 1 or 2) with a slow and a fast `speed`. The lows stay in the middle.
- **Lanes**: `louhi.bar16`, `louhi.bar513` and `louhi.bar8`, `louhi.percussion`, `louhi.percussionDecay`, `louhi.strike`, `louhi.cutoff`, and `louhi.speed` (a switch: 0 slow, 1 fast, and the speaker takes its time to follow). The bare `cutoff` lane is the filter of the channel.

### Vipunen and Ilmatar

- For a sung lead, vocoder chord or backing part, follow the [vocal writing skill](../aeontune-vocal-writing/SKILL.md). It covers timing and harmony, House programs for a sung vocoder, spelling, mixing and listening checks.
- Both engines read note `lyric` pieces in English, Finnish, French and German (`language` 0 to 3). The project's `lyrics` are timed lines for the reader. A note without a piece carries the previous vowel. A track with no lyrics uses Ilmatar's `sound` or Vipunen's default “ah”.
- For spoken techno phrases, Vipunen's `announcer` gives a thin voice. Several words on one long note form one utterance. The Soft programs except `night-voice` sing an octave up by default. Check `octave` against the melody.
- Ilmatar's Deep programs suit about E2–E4, the others A2–A4 and the High ones A3–E5. Hum, Vowel and most Choir programs can play without words. The [catalogue](references/instruments.md#ilmatar-ilmatar) lists the controls and lanes.

## When the studio changes

A new instrument, program or control has to reach this skill. Run `npm run aeon -- --instruments` to write the list of sounds anew, and add a new instrument to the table above and to step 5 of the song conversion skill. When a field of the project changes, change [references/format.md](references/format.md). `test/aeon-skill.test.ts` fails when the list is old, when an instrument is missing from a skill or when the example of the format does not open.
