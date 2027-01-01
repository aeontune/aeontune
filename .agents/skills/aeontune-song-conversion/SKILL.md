---
name: aeontune-song-conversion
description: Convert a finished song from multitrack stems into an AeonTune project. Read its structure, transcribe drums, notes and vocals, match instruments and sounds, sync lyrics, and build an .aeon file. Use when the owner wants to bring a song from audio files into AeonTune.
---

# AeonTune song conversion

Turn the stems of a song into an `.aeon` project: notes that can be edited, AeonTune instruments that sound close to the original, and recordings only where notes cannot carry the part. Work on one song at a time, and stop for the owner to listen where a step says so.

Read the [skill for .aeon files](../aeontune-aeon-files/SKILL.md) before you build a project: it has the format, how to write for each instrument and the list of all programs and controls. Whole songs have been taken through all the steps, and the owner has accepted the first ones after listening. The table says which steps have a tool. Do the other steps by hand or with a script in the workspace, and move what proves itself on more than one song into `tools/` with tests.

| Step | State |
| --- | --- |
| 1. Structure: tempo, bars, key, activity | Tool: `npm run analyze:stems` |
| 2. Plan for each stem | By judgement, with the table below |
| 3. Drums to notes | Tool: `npm run transcribe -- drums` |
| 4. Bass, melodies and chords to notes | Tools: `npm run transcribe -- line` and `-- chords`. Several voices at once by hand |
| 5. Instruments and sounds | Table below, a rough ranking with `npm run match`, and the filter movement with `npm run filter-lane` |
| 6. Vocals | Phrase placement by hand, `say` for word sounds, `voices:stem` for rendered syllables |
| 7. Lyrics in time | By hand |
| 8. Build the `.aeon` file | `tools/example-song-kit.ts` and `tools/song-files.ts`. `npm run aeon` checks and describes the file |
| 9. Compare | Tools: `npm run render` and `npm run compare` |
| 10. Rounds with the owner | The owner's ears, with a file that plays the versions in turn |

## Keep the songs out of the repository

The repository is public. Stems, lyrics, transcriptions, analyses and the finished `.aeon` files are the owner's material and stay in `work/`, which Git ignores.

- Never commit them, and never copy them into `examples/`, `test/` or `docs/`. Tests use signals and songs that are made for the test.
- Leave song names, lyrics and results of a song out of commits, issues, pull requests and this skill. Write down the general lesson.
- Do not send the material to an outside service. A transcription or separation model has to run on this computer, and a new dependency or model needs a licence check first ([licensing](../../../docs/LICENSING.md)).
- `work/` exists only in the main checkout, so convert songs there. Change tools and this skill in a worktree of their own, and give the tools the absolute path of a song.
- Do not change the stems or the original songs.

```text
work/
├── <Song> (120BPM)/        stems and lyrics, read only
└── aeon/<song>/
    ├── analysis/           what the tools measured
    ├── notes.md            decisions, corrections by ear, open questions
    ├── song.mts            the source that builds the project
    ├── audio/              recordings cut for the project
    └── <song>-v001.aeon    a new number for each version that the owner hears
```

## The goal and the sources

The result is a song in one constant tempo that sounds as close to the finished stereo song as it can. Ask for the stereo song and not only for the stems.

- **Notes come from the stems, sound and balance from the stereo song.** The sum of the stems is not the mix: parts can be missing from all of them, and above about 1 kHz separated stems have another waveform and are often brighter.
- **Look for what the stems lack.** Line the stereo song up with the sum of the stems, compare it bar by bar and band by band, and listen to the largest differences. Line up exactly first: a small error of time looks like missing sound.
- **The stereo song may drift in tempo** where the stems do not. Stretch a copy onto the grid of the stems and add it to the project as a muted track, so that the owner can switch between the two. Say how much louder it is, because the louder one always seems better.
- **Lyrics files follow the clock of the recording that they were made for.** Check which one that is. A `.txt` file can also be something else, such as a clipboard file, so look at its type first.
- Read a vocal stem for other sounds as well: sirens and synths can be on it.

## 1. Structure

```bash
npm run analyze:stems -- "<folder>" --out "<work>/aeon/<song>/analysis"
```

It needs `ffmpeg`. The tempo comes from `(120BPM)` in the folder name or from `--bpm`. Read the report in this order:

1. **Tempo and drift.** AeonTune has one constant tempo and 4/4. If the tempo is within 0.01 BPM of a whole number and the drift stays within about 15 ms, use the whole number. A steady ramp means that the tempo is wrong. Drift of half a beat in one window is an off-beat part that plays alone. A tempo that wanders cannot be converted yet: tell the owner.
2. **Bar line.** It is taken from where the harmony changes. Where the report says UNCLEAR, or a section seems to start a beat off, ask the owner to listen, and set it with `--downbeat`.
3. **Bar 1.** Recordings rarely start on a beat. The start of bar 1 is the offset of every recording: `offsetFrames = start × sampleRate`. When something sounds before bar 1, such as a vocal pickup, begin the song one bar earlier so that nothing is cut.
4. **Key.** An estimate. Major and minor on the same root are often close, so confirm it from the bass and the chords.
5. **Sections.** Changes of several stems on the same bar are section borders, most often 4, 8 or 16 bars apart. Vocals start up to a bar before their section. Compare with the tags in the lyrics, such as `[Chorus]`.

Put the real name in `label`, such as `Verse 2`, and its kind in `role`. `SECTION_ROLES` in `shared/project.ts` lists the roles, with `verse`, `pre-chorus`, `chorus` and `bridge` for songs with words. `roleOfName` in `shared/section-roles.ts` guesses the role from the name.

## 2. Plan for each stem

Stems of a separated mix leak into each other, and a stem can be named after an instrument that the song does not have. Trust the levels and not the names.

| What the stem has | Plan |
| --- | --- |
| Sounds in under about 5 % of the bars, or is quieter than -40 dB | Leave it out, unless it is an effect that the owner misses |
| Drums and percussion | Notes on a drum kit |
| A breakbeat | Sampo or notes on a drum kit, whichever comes closer (step 3) |
| Bass, lead, arpeggio, chords, pad | Notes on a synth engine |
| Acoustic part that matters | Notes on General MIDI, or a recording |
| Natural singing | Recording on an audio track |
| Hums, held vowels, backing vocals, a hard-tuned line that the owner wants as notes | Notes on Ilmatar, with words if it has them |
| Machine voice, vocoder, spoken robot | Notes with words on Vipunen |
| Risers, impacts, noise | A program for effects, or a short recording |

Write the plan in `notes.md` and let the owner confirm it before transcription. Which vocal lines are natural and which are a machine is the owner's decision.

## 3. Drums

**For a breakbeat, Sampo and patterns on a drum machine are equal choices, and the one that comes closer to the original wins.** This is a decision of the owner. Make a few bars both ways, compare each with the stem (step 9) and let the owner choose by ear. **Other drums are patterns on a drum machine first.** Use Sampo there only for the part that loses its sound or groove as notes, and leave the rest on the drum machine.

Put all loops of one break on one Sampo track: the grooves, the fills and the endings, each with a name. They share the level, filter, effects and lanes, and each pattern plays its own loop. A second Sampo track is for loops that need other settings or sound at the same time.

- Find the hits, and tell the drums apart by their spectrum: the kick is below 120 Hz, the snare and clap have a body and noise, and hats are above 6 kHz. Hits together are normal.
- Put hits on the sixteenth grid from step 1. Look at the distance to the grid before rounding: a constant offset of the off-beat sixteenths is swing, and it has to be kept.
- Take velocity from the level of the hit against the median of the same drum.
- Look for the pattern. Fold bars over each other, write the 1, 2 or 4 bars that repeat, and keep fills as patterns of their own. A song with 130 different drum bars has not been transcribed well.

```bash
npm run transcribe -- drums "<folder>/Drums.wav" --structure "<work>/analysis/structure.json" --out "<work>/drums.json"
```

It prints the hits of each drum, the swing, the distance to the grid, the patterns as rows of 16 steps and their order, and writes the same as JSON for `song.play`.

- `--only kick,snare,clap,hat,tom` leaves drums out that the song does not have. Do this first when a drum is listed that nobody hears.
- `--merge 0.2` is how much two bars may differ and still be one pattern: 0 keeps every difference, and 0.3 is good for a separated stem. `--threshold 0.22` is the share of the usual level below which a hit is left out: raise it when ghost notes are leaks.
- `--bars 9-24` keeps to a part, `--steps 12` or `24` counts triplets. `--bpm` and `--bar1` (seconds) replace the structure file.
- When `--merge 0.3` joins bars that differ, read the stem bar by bar in three bands (below 150 Hz, middle, above 6 kHz) on the sixteenth grid and correct the patterns by that.
- Drum machines come out nearly right. Weak points: a tom together with a kick or a snare, a hat under a loud snare, a snare against a clap in a layered backbeat, and quiet ghost notes in a separated stem. Check the fills by ear.

## 4. Bass, melodies and chords

```bash
npm run transcribe -- line "<folder>/Bass.wav" --structure "<work>/analysis/structure.json" --low E1 --high C4 --out "<work>/bass.json"
npm run transcribe -- chords "<folder>/Synth.wav" "<folder>/Bass.wav" --structure "<work>/analysis/structure.json" --unit half --out "<work>/chords.json"
```

`line` hears one voice: pitch, start, length, velocity, accent and slides. Set `--low` and `--high` to the register of the part, which prevents most octave errors. `Clear pitch` under about 80 % means that the stem has more than one voice or a lot of noise. `--floor 26` is how many decibels below the loud notes a note may be. A note is on a sixteenth, and a slide is `slide` on the note before.

`chords` takes several stems at once and names triads, sevenths, sus2, sus4, dim and aug for each `beat`, `half` or `bar`. The third number is the lead over the next chord: under 0.03 the name is a guess, most often between major and minor over a bare fifth. The notes that sound are listed next to it, which is a start for a part of several voices. `--hold 0.06` is how much better a chord has to fit before it changes.

- Bass first: it is one voice, and it gives the roots of the chords. Then chords on each bar or half bar, then melodies and arpeggios.
- A pitch tracker makes octave errors and splits long notes. Check notes outside the key, jumps of an octave and notes shorter than a sixteenth.
- Notes of a pad and an arpeggio in the same stem belong on two tracks.
- Quantize what a machine played. Keep the timing of what a person played, in ticks.
- Repeat patterns with clips, and use `transpose` where a part is the same in another key.
- **A major third may be an overtone.** A rich low note has a fifth partial that sounds two octaves and a third above it, 14 cents flat of the tempered note. When the third of a bright riff is flat by that much or more, the part probably plays a bare fifth: compare both with the stem before you write a major chord.
- **Check the octave of a bass against its stem**: render the line, and compare the lowest band as written and an octave down. A bass that is an octave too high sounds thin, although its notes agree.
- **Sections that look alike can have other notes.** Read each one before you copy it. For a part under other sounds, average its repeats on the grid first.
- **Mark every guess**, such as the order of an arpeggio or the voicing of a chord, and give those bars to the owner first.

## 5. Instruments and sounds

| Part | Try first |
| --- | --- |
| Electronic drums | Kits `tr-909` (Kaleva), `tr-808` (Tuoni), `cr-78` (Mielikki), `tr-606` (Sampsa). `chip`, `sid` (Ahjo Vasara) and `hex` for character, `kohina` for hats of full noise that are cut. Not `tuoni-model`: it is a trial of Tuoni made in code, and may still go |
| Acoustic drums and percussion | Kit `gm` |
| Acid bass | `acid` (Hiisi) |
| Rhythmic bass with accents, ghost notes, slides or a moving filter | `turso`, on one track, instead of a track for each setting of the filter |
| Organ bass, organ stabs, chords and arpeggios | `louhi`. Set the drawbars from the partials that hold, and the percussion from those that strike and fall, instead of layering two basses |
| Sub, growling and wobbling bass, risers | `ukko`. For a filter that moves on every sixteenth start from its `…-wub` programs, whose sub stays still, and compare how far the brightness swings and whether each opening differs |
| Wobbling arpeggio in the bass | `ukko`, the Arp programs with a held chord, or a `…-wub` program with the notes written out and their own velocities |
| Arpeggios, supersaw leads, stabs | `otava` |
| Pads, strings, brass, sweeps, warm keys | `kullervo` |
| Distorted guitar: riffs with mutes, power chords, leads, chord walls | `ilmarinen` |
| Piano, guitar, woodwinds, solo strings, brass | `general-midi`, which only approximates them |
| Game and chip sounds | `c64` (Ahjo Kantele) |
| Breakbeats and other loops | `sampo`, with all loops of a part on one track |
| Machine voice | `vipunen` |
| Humming, oohs and aahs, backing choir, tuned vocal line | `ilmatar` |

The programs and controls are in the [list of sounds](../aeontune-aeon-files/references/instruments.md), with their categories. Choose by what the ear notices first: register, attack, length, brightness and its movement, width, and then the waveform. Start from the closest program and turn few controls. Compare on the same notes and at the same loudness. Most engines have an `offline.ts` that renders notes in Node, so candidates can be measured without a browser. A measurement narrows the choice, and the owner makes it by ear.

```bash
npm run match -- "<folder>/Bass.wav" --notes "<work>/bass.json" --bars 9-10 --structure "<work>/analysis/structure.json" --engine ukko,kullervo,acid
npm run match -- "<folder>/Drums.wav" --notes "<work>/drums.json" --drum kick --structure "<work>/analysis/structure.json"
```

Every program of the engines, or every kit, plays the first four seconds of those notes, and the list begins with the one whose spectrum and movement after the attack is closest. Without `--engine` it takes all engines in about half a minute. Choose bars where the part plays alone. The programs are dry and as they come, so take the first five as candidates to listen to and to adjust, not as the answer. `acid` is tried with 30 settings of its knobs. The kick, the snare and the hats of the four closest kits are tried with their controls turned too, and the list has those settings as `drumShapes` takes them. `--transpose 12` helps for a program that sounds an octave lower than its notes.

- **Check the name of a stem before you trust it.** Run `match` on a few bars: a "guitar" can be a synth.
- **Compare each track with its own stem before the mix.** Render the stems of the project, and fix the sound and the level there.
- **Adjust the first candidates on the real notes.** A script that turns three or four controls, renders with `offline.ts` and keeps the closest is faster than turning by hand. The movement of the filter comes after the sound, with `filter-lane` below.
- **Raise a quiet track with its trim.** The fader ends at 0 dB, and drum kits needed 8 to 15 dB more than that in converted songs. `trimDb` of a track or a group goes from -24 to 24, in front of the effects: `{ gain: 0.8, trimDb: 12 }`. Do not take level from the makeup gain of a compressor or from the equalizer. A compressor on the track, and one that listens to it, hear the trim, so set their thresholds after it. An older song with a compressor for level changes its ducking when you move that level to the trim. The kits lie within about 3 dB of each other, with Mielikki the quietest and Chip the loudest ([ADR 0031](../../../docs/adr/0031-trim-of-a-channel.md)).
- **Turn the kick before you layer it.** `drumShapes` has Tune, Length, Body and Fall for the kick of every kit, and Tune and Length for the snare. Start from the settings of `match`. Overdrive on the track helps a hard kick. One track is easier to mix, and its sidechain hears the whole kick. Compare the level 40 to 200 ms after the hit as well as the click: that is where the weight is.
- **Layers are the second choice**: a body from one kit, the low end or the click from another, when one kick stays clearly apart from the stem. Compare with the stem again after each layer. When the layers are right and the mix is too heavy, turn them down together, with the fader of a group. Two layers with their controls turned have replaced four without.
- **Turn a hat before you add one.** `drumShapes` has Tune, Length and Tone for the closed (`42`) and the open (`46`) hat. Too dark is the most common fault: measure the hat above 8 kHz against the stem and set `tone`, not the equalizer, which colors the other drums of the track too. When the stem has body down to 300 Hz and an end that is cut, take `kohina`.
- **Tracks that are one stem belong in a group**: `song.group('bass-bus', 'Bass', ['bass-sub', 'bass-top'], { ... })` after the tracks. One equalizer, compressor or filter sweep then shapes the whole stem, and other tracks can duck to the group. `--stems` writes the group as a file of its own, after the tracks, and that is the file to compare with the stem of the song. The files of its tracks do not have the group in them.
- **Pumping is not always a compressor.** A level that opens in steps on the sixteenths is a gate, and velocities or a volume lane make it.
- **Pump the chords and the melody too** where the original does. A sidechain on the bass alone leaves small attacks between the kicks that the original does not have.
- **Keep Hiisi for an acid line.** When its low end strikes too hard on every sixteenth, take the low end out of it and give the sub to one long note on `turso`. For another bass, take velocities, accents and note lengths from the stem and the lanes of the filter bar by bar.
- **A weak snare may lack a clap.** Look for a layer before you push the level or add a compressor.
- **Wide detune blurs the notes.** Spread voices by cents and not by semitones, and look at the agreement of the notes after a change.
- **A repeated note needs variation** in velocity, length and a few milliseconds of time, from a seeded generator, or it sounds like a machine. On a guitar, distortion after the cabinet takes away the difference between open and damped strokes.
- **End a part at level 0.** A volume lane that goes back to its full level after a part plays the tail of the delay louder than the part.
- **Add missing sounds to AeonTune, not to one song.** Name a new program or kit by its sound. Never cut samples from the songs for it.

## 6. Vocals

**Recording.** Cut the stem into phrases or sections at silence and leave the empty parts out. Cut on a zero crossing with a few milliseconds to spare. Keep the original rate. A decoded recording takes about 23 MB of memory for each minute in stereo, so do not load every stem at full length. Place each clip by its first frame and not by the first word.

**Voice as notes.** Follow the [vocal writing skill](../aeontune-vocal-writing/SKILL.md) for a sung line on Ilmatar or a vocoder part on Vipunen. Its recording guide covers locating vowels and ends, distinguishing doubles from harmony and checking repeated words against the stem. For flat spoken phrases, measure the pitch from the stem and follow its steps with Vipunen's `announcer`.

**Treatment.** Preserve an already treated stem. For an untreated single-voice take, set its clip gain first. The [vocal insert settings](../aeontune-aeon-files/references/format.md#effects) include de-essing, compression and tuning to the measured key or a chromatic scale. Judge the tuning by ear.

**Level.** The stereo song may hold the voice lower than its stem does, and not by the same amount in every section. Take the level from the stereo song for each section and put it in `gainDb` of the clips.

A hard-tuned or doubtful line can be on a muted extra track as well, on Vipunen or Ilmatar, so that the owner can switch between it and the recording.

## 7. Lyrics

Keep one file for each song, `lyrics.json`, with a cue for each line: `t` and `e` in seconds of the original recording, `text` as it is sung, `kind` of section and `conf`. Synced files of the owner (`.srt`, `.json`) are the source of truth.

For a song with plain text only, go section by section:

1. List the phrases of the lead vocal from its silences.
2. Match lines to phrases in order. Repeated choruses give a check: their lines have the same length.
3. Mark what is uncertain and give the owner the times to listen to. What is sung can differ from the text, and lines can be sung in one breath.
4. Move the borders by ear, and only then go to words or syllables for a synthesized part.

Put the lines in the `lyrics` of the project ([project model](../../../docs/PROJECT_MODEL.md#lyrics)), so that the studio shows them while the song plays. `srtLyrics` in `shared/srt.ts` turns the cues of an SRT file into lines. Its offset is the time of bar 1 in the recording, the same as for the clips. Treat every problem that it reports as an error of the source. By hand, the **Lyrics** panel of the studio imports the same file, and **Tap timing** times a plain text while the song plays.

Lines do not overlap. Where two singers sing at once, write both on one line or leave the second out. These lines are for reading, and the words that Ilmatar and Vipunen sing go on its notes.

## 8. Build

Write the song as `song.mts` with `tools/example-song-kit.ts`, as the songs in `tools/example-song-*.ts` do, so that a correction is a change of the source and not of the file. Validate with `validateProject`. Give every version a new number and never write over one that the owner has edited in the studio: import that one and continue from it.

```ts
import { Song, hits, line } from '<repository>/tools/example-song-kit.ts';
import { findPhrases, readRecording, readTranscription, writeSong } from '<repository>/tools/song-files.ts';

const song = new Song({ id: 'song', title: 'Title', bpm: 120, key: 'Am', bars: 64, masterGain: 0.7 });
song.track('drums', 'Drums', { kit: 'tr-909' }, { gain: 0.6, drumLevels: { 36: 1.1 }, drumShapes: { 36: { tune: -2, length: 1.5 } } });
song.play('drums', readTranscription('drums.json'), { drums: { kick: 36, snare: 38, closed: 42 } });
song.track(
  'bass',
  'Bass',
  { engine: 'ukko', program: 'sub-bass', values: {} },
  { gain: 0.5, effects: [{ type: 'compressor', sidechainTrackId: 'drums' }] },
);
song.play('bass', readTranscription('bass.json'));
song.audioTrack('vocals', 'Vocals', { gain: 0.8, effects: [{ type: 'reverb', mix: 20 }] });
const take = await readRecording('vocals-take', 'vocals.wav');
song.clip('vocals', take, { bar: 9, offset: 16.2, seconds: 14.5, gainDb: -2, fadeIn: 0.01, fadeOut: 0.05 });
song.srt(srtText, 0.2); // seconds to bar 1 in the recording
song.section('Verse 1', undefined, 9, 16);
song.automate('vocals', 'volume', [1, 0.8], [60, 0.8], [64, 0]);
await writeSong(song.project(), 'song-v001.aeon');
```

Run it with `npx tsx song.mts` from the repository. Outside of it the file name has to end in `.mts`. A `.ts` file there cannot use `await` at the top.

- IDs are shared by tracks and recordings, so give a recording another ID than its track.
- `play` takes a part of a transcription with `from` and `to`, moves it with `shift` and `transpose`, and needs a `prefix` for a second transcription on one track. Fix what was heard wrong in the source of the song, with patterns of `hits` and `line`, and not in the JSON.
- `line(bars, 'A1:2 A1:1! C2:1~ D2:4')` writes notes with a length in sixteenths, `!` for an accent and `~` for a slide to the next note. `swung(notes, ticks)` moves the off-beat sixteenths.
- `findPhrases` returns the phrases of a recording from its silences, for one clip each. A recording that many clips use is stored once.
- `loop` gives a Sampo track a loop with slices and returns the pattern that plays it. Call it again on the same track for the next loop, with a `name` for each. `slices` writes a pattern of your own on a loop, from the pattern that `loop` returned:

  ```ts
  song.track('break', 'Break', { engine: 'sampo', program: 'loop' }, { gain: 0.8 });
  const groove = song.loop('break', recording, { start: 0.2, bars: 2, slices: 16, name: 'Groove' });
  const fill = song.loop('break', recording, { start: 12.2, bars: 1, slices: 16, name: 'Fill' });
  const turned = song.slices(fill, 'turned', 1, line(1, 'E2:4 C2:4 E2:4 C2:4')); // C2 is slice 1
  song.place(groove, 1, 7);
  song.place(fill, 8, 1);
  song.place(turned, 9, 1);
  ```

- `automate` writes the `volume`, `pan` and other lanes. `'hold'` after a value keeps it until the next point, so a step takes one point: `song.automate('bass', 'cutoff', [9, 0.3, 'hold'], [9.0625, 0.6, 'hold'])`. A lane has up to 4,096 points.
- `words` puts syllables on a line for Vipunen or Ilmatar, and `lyric` adds one line of lyrics.
- `writeSong` validates the project, stops at programs and controls that the studio does not have, checks the size and that every recording comes back out of the file, and does not write over a file. It returns `warnings`, such as a track that plays nothing.

### The filter movement of a bass

When the sound, the notes and the level of a track are right, write the movement of its filter from the stem:

```bash
npm run filter-lane -- "<folder>/Bass.wav" "<work>/song-v001.aeon" --track bass --bars 17-24 --structure "<work>/analysis/structure.json" --notes "<work>/bass.json" --out "<work>/bass-lane.json" --song "<work>/song-v001-lane.aeon"
```

It measures the spectrum of the stem on every sixteenth, plays the track at nine places of its filter, takes the closest place for each step and corrects that for three rounds. The result is a lane of points that hold, and the lane outside the bars stays as it was. `--out` writes the points as the song kit takes them: `song.automate(lane.track, lane.lane, ...lane.points)`. `--song` writes a copy of the song with the lane in it.

The table has the distance of the spectrum in dB before and after, how much of the movement of the brightness the track has, and whether it moves at the same time (1 is in step). Two different sounds keep a distance, often 3 dB. Look at all three: a lane can move enough at the wrong time.

- **Which filter.** On `acid` and `turso` it writes `cutoff`, the knob of the instrument. When many steps are darker than that can get, or the distance hardly falls, try `--lane channel.cutoff`: that filter comes after the drive and closes further. A group takes the place of a track for layers of one stem: `--track bass-bus`.
- **What is left alone.** Steps where the stem or the track is silent, and those out of reach, keep their old value and are listed. `--nearest` turns the filter as far as it goes for the last kind. Many of them mean that the program is wrong, not the lane.
- **Timing.** `--notes` takes the swing and the offset of the attacks from the transcription. Without it the swing comes from the notes of the track. `--swing` and `--offset` set them by hand.
- **Fewer points.** `--tolerance 0.03` joins more neighbours. The default is 0.01.
- **The stem has to play alone.** Another instrument in it, or a long reverb, moves the filter too.
- **Measure the render with `compare` as well**, and keep the lane only where that agrees. Nobody has heard it yet.

## 9. Compare and listen

```bash
npm run render -- "<work>/song-v001.aeon" --out "<work>/song-v001.wav" --stems "<work>/song-v001-stems"
npm run compare -- "<work>/song-v001.wav" "<folder>/Song.wav" --structure "<work>/analysis/structure.json" --project "<work>/song-v001.aeon"
npm run compare -- "<work>/song-v001-stems/02 Bass.wav" "<folder>/Bass.wav" --structure "<work>/analysis/structure.json" --bars 9-24 --every 4
```

`render` runs the WAV export of the studio in headless Chromium, so it is what the studio saves. `--only bass,drums` and `--mute vocals` take IDs or names of tracks and groups, `--bars 9-16` cuts a part, `--no-mix` writes the stems alone, and `--mode mixed|dry|raw` is the choice of the export dialog. It needs the Chromium of Playwright, or another one in `AEONTUNE_BROWSER`. Several renders can run at once.

`compare` puts both sounds on the bars of the song and shows, for each part, the level of nine bands, the width, attacks on the same sixteenths, agreement of the notes and the delay, after the gain that is common to all. The list below it starts with the largest differences. A render starts on bar 1, and `--render-bar1` or `--render-from 9` says otherwise. `--parts "Verse:9-24"` or `--every 8` replace the sections. Two different sounds never reach 1.00: compare one version with the next. Two stems of the original against each other show what a bad score is.

- **Level and sound together.** Set the levels of all tracks against their stems first, then for each section against the stereo song. Turning one track at a time moves the error around.
- **Find a wrong track by leaving it out.** Render without one track at a time: when the agreement of the notes gets better without it, its notes are wrong.
- **A loud kick hides small attacks** from the measurement as from the ear. When attacks are missing in the middle band, look at the level of the kick first.
- **The limiter delays every mix by 6 ms**, the reference as well when it plays through the studio. Do not move notes for it. `--stems` has no limiter. The delay means nothing where no drums play.
- **Compare the new version with the last one for each section**, and write down what got worse. A better total can hide a worse chorus.
- **Render the last version again when the tools have changed**, and compare with that and not with the old file.
- **Keep a change that measures better, or that removes a workaround without measuring worse.** Take back the others, and note what was tried so that nobody tries it twice.
- **An average hides a short fault.** When the owner hears something that the scores do not show, measure that bar on its own: the envelope of the hit, the pitch of the note, the tail after it. Then leave out one suspect at a time.
- **Stop when a round no longer helps.** The owner has accepted versions whose scores were far from 1.00.

1. Import the file in the studio and check that no recording is missing.
2. Render, and compare with the stereo song on the grid, or with the sum of the stems when there is none, section by section: timing against the grid, level of each part, and the notes of the bass and the chords.
3. Write in `notes.md` what changed, what got better and worse, and what is a guess.

## 10. Rounds with the owner

Bring a song close by measurement first, and then work in short rounds: the owner listens and names one or two faults, and the next version changes those and nothing else. Most of what the scores miss is found here.

- **Make one file that plays the versions in turn**: the same four bars of the original, the last version and the new one, matched in loudness for each place, with half a second between them. Choose five to seven places, and give a table with the time in the file and the time in the song. Differences of level between the sections cannot be heard in it, so say that.
- **Offer two or three sounds** in the same way when a sound is a matter of taste, and let the owner pick. Settings from the environment make variants without a version number for each.
- **Say which three to five places to hear first**, with times and one question for each. Say what was measured and what nobody has heard, and never that something sounds good.
- **Turn the times of the owner into bars**, and write down how you read them. A remark can be about the sound, the notes, the level or a single bar: when it is not clear which, let the file with variants answer.
- **The owner's ear decides over the score.** Keep a choice of the owner even when it measures worse, and write it in `notes.md` as a decision, so that a later round does not undo it.
- **Keep the old sound as a muted track** when the new one is only a little closer. Remove it in the version after the choice.
- **Leave an accepted version alone.** Write down its number and change nothing until the owner asks: small faults are heard better after several listenings than in the first one.

When a correction would help the next song too, change this skill in general words.

## What AeonTune cannot do yet

Work around these, and tell the owner when a song needs one:

- **One tempo and 4/4.** No tempo changes and no other meters.
- **No stretching.** A recording does not follow a change of tempo.
- **Clips of recordings have one gain and straight fades**: `gainDb`, `fadeInTicks` and `fadeOutTicks`. A level that moves inside a clip needs the `volume` lane of the track.
- **No automation of channel effects.** The `volume` and `pan` lanes of a track move, and so do the filter, the velocity of notes, the panel of Hiisi, the filter of Turso and some controls of instruments (below). A volume or pan lane replaces the fader or the pan from its first point on, in straight lines of gain from 0 to 1 and of pan from 0 (left) to 1 (right), so set the level in the points, and turn the whole track up or down with `trimDb`.
- **Channel effects are Delay, Overdrive, Reverb, Compressor and Vocal**, and the compressor can listen to one other track or group as its sidechain. A track is in one group at most, and a group is in no other group. The settings of effects, the equalizer and the width have no lanes. Vocal corrects one voice to a key and scale, and there is no list of notes to correct to and no correction by hand.
- **Only some controls of an instrument have lanes**: the panel of Hiisi, Cutoff, Resonance, Env mod, Decay and Accent of `turso`, and those that `references/instruments.md` of the `aeontune-aeon-files` skill lists under an instrument, such as `turso.wobbleRate`, `turso.wobble`, `turso.sub`, `ukko.cutoff`, `ukko.l1Sync`, `ilmatar.breath`, `louhi.percussionDecay`, `vipunen.formant` and `ilmarinen.tone`. They have the values of the control: `song.automate('bass', 'turso.wobbleRate', [9, 2], [9.5, 4])`. Use them before a second track for a second sound. An instrument without them, such as `kullervo`, still needs a track for each sound. On `acid` and `turso` the `cutoff` lane turns the knob of the instrument, and `channel.cutoff` and `channel.resonance` move the filter of the channel. For a thin part use the `lowCut` lane, which opens fully and moves on every track. The body and the attack of `turso` have no lanes either.
- **Only the kick, the snare and the hi-hats have controls** beyond their level (`drumShapes`). Toms, claps and cymbals have no tuning or length, so a dark clap needs a snare in its place, and a hit does not cut the last one of the same drum, other than the hats. A hat (42, 44 or 46) cuts the last hat of its own track only. Put hats that should cut each other on one track, and layers or a second pattern of hats on tracks of their own.
- **No noise sweep of its own.** Use a program for effects with a highpass, or a short recording.
- **No pitch bend**, only a slide between connected mono notes.
- **Lyrics are timed by the line**, not by the word, and two lines cannot be sung at once.
- **A project holds 1 GB of sound files** and an import stops at 3 GB decoded: 12 stereo stems of five minutes with 24 bits at 48 kHz.
