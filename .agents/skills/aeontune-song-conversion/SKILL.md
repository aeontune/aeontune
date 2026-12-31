---
name: aeontune-song-conversion
description: Convert a finished song from multitrack stems into an AeonTune project. Read its structure, transcribe drums, notes and vocals, match instruments and sounds, sync lyrics, and build an .aeon file. Use when the owner wants to bring a song from audio files into AeonTune.
---

# AeonTune song conversion

Turn the stems of a song into an `.aeon` project: notes that can be edited, AeonTune instruments that sound close to the original, and recordings only where notes cannot carry the part. Work on one song at a time, and stop for the owner to listen where a step says so.

Read the [skill for .aeon files](../aeontune-aeon-files/SKILL.md) before you build a project: it has the format, how to write for each instrument and the list of all programs and controls. This skill is growing: the table says which steps have a tool. Do the other steps by hand or with a script in the workspace, and move what proves itself on more than one song into `tools/` with tests.

| Step | State |
| --- | --- |
| 1. Structure: tempo, bars, key, activity | Tool: `npm run analyze:stems` |
| 2. Plan for each stem | By judgement, with the table below |
| 3. Drums to notes | No tool yet |
| 4. Bass, melodies and chords to notes | No tool yet |
| 5. Instruments and sounds | Table below. No tool to compare sounds yet |
| 6. Vocals | Recording: by hand. Machine voice: no tool yet |
| 7. Lyrics in time | By hand |
| 8. Build the `.aeon` file | Tool: `npm run aeon`, with `tools/example-song-kit.ts` for the notes |
| 9. Compare and listen | WAV export and the owner's ears |

## Keep the songs out of the repository

The repository is public. Stems, lyrics, transcriptions, analyses and the finished `.aeon` files are the owner's material and stay in `work/`, which Git ignores.

- Never commit them, and never copy them into `examples/`, `test/` or `docs/`. Tests use signals and songs that are made for the test.
- Leave song names, lyrics and results of a song out of commits, issues, pull requests and this skill. Write down the general lesson.
- Do not send the material to an outside service. A transcription or separation model has to run on this computer, and a new dependency or model needs a licence check first ([licensing](../../../docs/LICENSING.md)).
- `work/` exists only in the main checkout, so convert songs there. Change tools and this skill in a worktree of their own, and give the tools the absolute path of a song.
- Do not change the stems, and leave `work/originals/` alone.

```text
work/
├── <Song> (120BPM)/        stems and lyrics, read only
└── aeon/<song>/
    ├── analysis/           what the tools measured
    ├── notes.md            decisions, corrections by ear, open questions
    ├── song.ts             the source that builds the project
    ├── audio/              recordings cut for the project
    └── <song>-v001.aeon    a new number for each version that the owner hears
```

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
| Drums and percussion | Notes on a drum kit. A loop that notes cannot carry goes to Sampo |
| Bass, lead, arpeggio, chords, pad | Notes on a synth engine |
| Acoustic part that matters | Notes on General MIDI, or a recording |
| Natural singing | Recording on an audio track |
| Machine voice, vocoder, spoken robot | Notes with words on Vipunen |
| Risers, impacts, noise | A program for effects, or a short recording |

Write the plan in `notes.md` and let the owner confirm it before transcription. Which vocal lines are natural and which are a machine is the owner's decision.

## 3. Drums

- Find the hits, and tell the drums apart by their spectrum: the kick is below 120 Hz, the snare and clap have a body and noise, and hats are above 6 kHz. Hits together are normal.
- Put hits on the sixteenth grid from step 1. Look at the distance to the grid before rounding: a constant offset of the off-beat sixteenths is swing, and it has to be kept.
- Take velocity from the level of the hit against the median of the same drum.
- Look for the pattern. Fold bars over each other, write the 1, 2 or 4 bars that repeat, and keep fills as patterns of their own. A song with 130 different drum bars has not been transcribed well.

## 4. Bass, melodies and chords

- Bass first: it is one voice, and it gives the roots of the chords. Then chords on each bar or half bar, then melodies and arpeggios.
- A pitch tracker makes octave errors and splits long notes. Check notes outside the key, jumps of an octave and notes shorter than a sixteenth.
- Notes of a pad and an arpeggio in the same stem belong on two tracks.
- Quantize what a machine played. Keep the timing of what a person played, in ticks.
- Repeat patterns with clips, and use `transpose` where a part is the same in another key.

## 5. Instruments and sounds

| Part | Try first |
| --- | --- |
| Electronic drums | Kits `tr-909`, `tr-808`, `cr-78`, `tr-606`. `chip`, `sid` and `hex` for character |
| Acoustic drums and percussion | Kit `gm` |
| Acid bass | `acid`, the TB-303 |
| Sub, growling and wobbling bass, risers | `ukko` |
| Arpeggios, supersaw leads, stabs | `otava` |
| Pads, strings, brass, sweeps, warm keys | `kullervo` |
| Distorted guitar: riffs with mutes, power chords, leads, chord walls | `ilmarinen` |
| Piano, guitar, woodwinds, solo strings, brass | `general-midi`, which only approximates them |
| Game and chip sounds | `c64` |
| Loops | `sampo` |
| Machine voice | `vipunen` |

The programs and controls are in the [list of sounds](../aeontune-aeon-files/references/instruments.md), with their categories. Choose by what the ear notices first: register, attack, length, brightness and its movement, width, and then the waveform. Start from the closest program and turn few controls. Compare on the same notes and at the same loudness. Most engines have an `offline.ts` that renders notes in Node, so candidates can be measured without a browser. A measurement narrows the choice, and the owner makes it by ear.

## 6. Vocals

**Recording.** Cut the stem into phrases or sections at silence and leave the empty parts out. Cut on a zero crossing with a few milliseconds to spare. Keep the original rate. A decoded recording takes about 23 MB of memory for each minute in stereo, so do not load every stem at full length. Place each clip by its first frame and not by the first word.

**Machine voice.** Vipunen sings the `lyric` of each note, in English, Finnish and French. It needs the melody as notes (step 4, one voice), one syllable for each note, and a hyphen where a word goes on. A line on one long note is spoken. Words it says wrong can be spelled as they sound.

## 7. Lyrics

Keep one file for each song, `lyrics.json`, with a cue for each line: `t` and `e` in seconds of the original recording, `text` as it is sung, `kind` of section and `conf`. Synced files of the owner (`.srt`, `.json`) are the source of truth.

For a song with plain text only, go section by section:

1. List the phrases of the lead vocal from its silences.
2. Match lines to phrases in order. Repeated choruses give a check: their lines have the same length.
3. Mark what is uncertain and give the owner the times to listen to. What is sung can differ from the text, and lines can be sung in one breath.
4. Move the borders by ear, and only then go to words or syllables where Vipunen needs them.

Put the lines in the `lyrics` of the project ([project model](../../../docs/PROJECT_MODEL.md#lyrics)), so that the studio shows them while the song plays. `srtLyrics` in `shared/srt.ts` turns the cues of an SRT file into lines. Its offset is the time of bar 1 in the recording, the same as for the clips. Treat every problem that it reports as an error of the source. By hand, the **Lyrics** panel of the studio imports the same file, and **Tap timing** times a plain text while the song plays.

Lines do not overlap. Where two singers sing at once, write both on one line or leave the second out. These lines are for reading, and the words that Vipunen sings go on its notes.

## 8. Build

Write the song as `song.ts` with `tools/example-song-kit.ts`, as the songs in `tools/example-song-*.ts` do, so that a correction is a change of the source and not of the file. Validate with `validateProject`. Give every version a new number and never write over one that the owner has edited in the studio: import that one and continue from it.

An `.aeon` file is a ZIP archive with `project.json` and the recordings in `audio/` ([ADR 0014](../../../docs/adr/0014-aeon-file-as-zip-archive.md)). Write it with `npm run aeon -- song.ts --audio audio --out <song>-v001.aeon`, which checks the sounds and refuses a song with a missing recording. A recording names its file by SHA-256, size and format. The song kit has no audio tracks: add the track, the recordings (`audio`) and the clips (`audioClips`) to the project that the source exports, as the [format](../aeontune-aeon-files/references/format.md#recordings) says.

## 9. Compare and listen

1. Import the file in the studio and check that no recording is missing.
2. Save WAV, and compare with the sum of the stems section by section: timing against the grid, level of each part, and the notes of the bass and the chords.
3. Give the owner a short list of places to listen to, with bars and times. Say what was measured and what nobody has heard.
4. Write corrections in `notes.md`. When one of them would help the next song too, change this skill in general words.

## What AeonTune cannot do yet

Work around these, and tell the owner when a song needs one:

- **One tempo and 4/4.** No tempo changes and no other meters.
- **No stretching.** A recording does not follow a change of tempo.
- **Clips of recordings have one gain and straight fades**: `gainDb`, `fadeInTicks` and `fadeOutTicks`. A level that moves inside a clip needs the `volume` lane of the track.
- **No automation of channel effects.** The `volume` and `pan` lanes of a track move, and so do the filter, the velocity of notes and the panel of the TB-303. A volume or pan lane replaces the fader or the pan from its first point on, in straight lines of gain from 0 to 1 and of pan from 0 (left) to 1 (right), so set the level of the whole track in the points.
- **Channel effects are Delay, Overdrive, Reverb and Compressor**, and the compressor can listen to another track as its sidechain. There is no equalizer on a channel.
- **No pitch bend**, only a slide between connected mono notes.
- **Lyrics are timed by the line**, not by the word, and two lines cannot be sung at once.
- **A project holds 1 GB of sound files** and an import stops at 3 GB decoded: 12 stereo stems of five minutes with 24 bits at 48 kHz.
