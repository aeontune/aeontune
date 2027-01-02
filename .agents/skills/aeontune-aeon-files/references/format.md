# The project format

Schema version 2. The studio validates the whole project on import and refuses it at the first error. Fields that it does not know are dropped. In the AeonTune repository, `validateProject` in `shared/project.ts` is the authority, and `docs/PROJECT_MODEL.md` has the reasons.

## Rules for everything

- **Time is in whole ticks.** With `ppq` 480 a quarter note is 480, a sixteenth 120 and a bar 1920. An eighth triplet is 160.
- **IDs** are letters, digits, `-` and `_`, start with a letter or digit and have at most 100 characters. They are unique in the whole project: tracks, groups, patterns, notes, clips, sections, chords, effects, recordings and lines of lyrics share one namespace.
- **MIDI pitch** 60 is C4, so 36 is C2 and 28 is E1.
- Every field without "optional" is required, also when it is `false`, `0` or an empty list.

## A complete project

Two bars: a kick on every beat, and one bass note that is played twice.

```json
{
  "schemaVersion": 2,
  "projectId": "two-bars",
  "title": "Two bars",
  "revisionId": 0,
  "ppq": 480,
  "durationTicks": 3840,
  "tempoMap": [{ "startTick": 0, "bpm": 124 }],
  "meterMap": [{ "startTick": 0, "numerator": 4, "denominator": 4 }],
  "key": { "root": 9, "mode": "minor" },
  "tracks": [
    {
      "id": "drums", "name": "Drums", "kind": "midi", "role": "drums", "editor": "drums",
      "presetId": "tr-909", "channel": 9,
      "muted": false, "solo": false, "gain": 0.8, "pan": 0, "locked": false
    },
    {
      "id": "bass", "name": "Bass", "kind": "midi", "role": "bass", "editor": "piano",
      "presetId": "ukko", "patch": { "program": "reese", "values": { "cutoff": 0.5 } }, "channel": 0,
      "muted": false, "solo": false, "gain": 0.7, "pan": 0, "locked": false
    }
  ],
  "patterns": [
    {
      "id": "beat", "trackId": "drums", "type": "drums", "lengthTicks": 480,
      "notes": [
        { "id": "beat-1", "pitch": 36, "velocity": 110, "startTick": 0, "durationTicks": 60, "origin": "generated", "locked": false }
      ]
    },
    {
      "id": "line", "trackId": "bass", "type": "piano", "lengthTicks": 1920,
      "notes": [
        { "id": "line-1", "pitch": 33, "velocity": 100, "startTick": 240, "durationTicks": 1440, "origin": "generated", "locked": false }
      ]
    }
  ],
  "clips": [
    { "id": "clip-1", "trackId": "drums", "patternId": "beat", "startTick": 0, "durationTicks": 3840, "repeat": true, "transpose": 0 },
    { "id": "clip-2", "trackId": "bass", "patternId": "line", "startTick": 0, "durationTicks": 3840, "repeat": true, "transpose": 0 }
  ],
  "sections": [
    { "id": "section-1", "label": "Main", "role": "a", "startTick": 0, "durationTicks": 3840, "energy": 0.6, "chordIds": ["chord-1"] }
  ],
  "harmony": [
    { "id": "chord-1", "startTick": 0, "durationTicks": 3840, "root": 9, "quality": "minor", "extensions": [], "inversion": 0 }
  ]
}
```

## Project

| Field | Value |
| --- | --- |
| `schemaVersion` | `2` |
| `projectId` | A new ID for a new song |
| `title` | Text |
| `revisionId` | Whole number from 0 |
| `ppq` | 480 or 960 |
| `durationTicks` | Length of the arrangement. Everything has to end inside it |
| `songEndTick` | Optional. Where the song ends, up to `durationTicks` |
| `masterGain` | Optional, 0 to 1. 0.7 without it |
| `tempoMap`, `meterMap` | One entry each, at tick 0: `bpm` from 20 to 300, and 4/4 |
| `key` | `root` from 0 (C) to 11 (B), `mode` `major` or `minor` |
| `groups` | Optional, below |
| `audio`, `audioClips`, `lyrics` | Optional, below |

## Tracks

| Field | Value |
| --- | --- |
| `name`, `role` | Text. Common roles: `drums`, `bass`, `chords`, `lead`, `pad`, `instrument`, `audio` |
| `kind` | `midi` for notes, `audio` for recordings |
| `presetId` | The sound, from [instruments.md](instruments.md). Also `acid`, `pluck`, or `audio` for an audio track |
| `patch` | For an instrument with programs: `program` and `values` with the controls that differ from the program, at most 128 |
| `tb303` | For `acid` (Hiisi): `wave` (`saw` or `square`), `tuning` from -1 to 1, and `cutoff`, `resonance`, `envMod`, `decay` and `accent` from 0 to 1, all required |
| `sampler`, `moreLoops` | For `sampo`, below |
| `channel` | 9 for a drum machine. 0 to 8 or 10 to 15 for everything else, one for each track while they last |
| `editor` | Optional: `drums`, `piano`, `mono` or `chords`. `mono` plays one note at a time |
| `workflow` | Optional: `timeline` (as without it) or `pattern` |
| `color` | Optional, 0 to 11 |
| `gain`, `pan` | 0 to 1, and -1 (left) to 1. A `gain` of 1 is 0 dB and the top of the fader |
| `trimDb` | Optional, -24 to 24 dB in front of the effects, on top of `gain` and the `volume` lane. For a sound that is too quiet at a `gain` of 1, such as a drum kit. The effects of the track and the compressors that listen to it hear it |
| `muted`, `solo`, `locked` | `true` or `false` |
| `drumLevels` | Optional gain of single drums by pitch, 0 to 2: `{ "42": 0.6 }` |
| `drumShapes` | Optional controls of the kick (`36`), the snare (`38`) and the closed (`42`) and open (`46`) hi-hat of a drum machine, below |
| `filter` | Optional: `enabled`, `mode` (`lowpass` or `highpass`), `cutoff` and `resonance` from 0 to 1 |
| `tone` | Optional low cut, equalizer and width of the channel, below |
| `effects` | Optional, up to six in order, below |
| `automation` | Optional, below |
| `groupId` | Optional: the group that the track plays through, below |

### Kick, snare and hi-hats

`{ "36": { "tune": -2, "length": 1.5, "body": 3, "fall": 2 }, "38": { "length": 2 }, "42": { "length": 0.7, "tone": 5 } }`. Leave out what is not turned. The keys are `36`, `38`, `42` and `46` only, also for notes on 35, 40 and 44, and other names or values outside the ranges are errors.

| Control | Value | Not turned |
| --- | --- | --- |
| `tune` | Semitones, -12 to 12 | 0 |
| `length` | A factor on how long the drum sounds, 0.25 to 4 | 1 |
| `body` | Kick only: decibels of everything behind the click, -12 to 12 | 0 |
| `fall` | Kick only: a factor on how long the pitch takes to fall, 0.25 to 4. Nothing on `cr-78`, whose kick has one pitch | 1 |
| `tone` | Hi-hats only: decibels of the top above 8 kHz against the rest, -12 to 12. The level stays | 0 |

One track with these is enough for a kick. The click of `tr-808` and `tr-909` is not tuned with the tone. A long kick sounds on under the next one, so leave the bass room. A hat that is too dark needs `tone`, because the equalizer of the track colors the whole drum machine. A long open hat still ends at the next hat of its track. Beyond a `length` of 1 the hats of `tr-808` and `tr-909` are made of pieces of the recording, so listen to them alone. `kohina` has hats of noise from 300 Hz up that are cut at the end.

### Tone

`{ "lowCut": { "cutoff": 0.301, "slope": 24 }, "eq": { "lowMid": { "hz": 300, "gainDb": -4, "q": 2 }, "high": { "hz": 9000, "gainDb": 2 } }, "spread": 30 }`. Leave out what is not needed. It works behind the `filter` and before the effects, and `width` and `spread` behind the effects.

| Field | Value |
| --- | --- |
| `lowCut` | `cutoff` from 0 (open, no effect) to 1, and `slope` 12, 24 or 48 dB per octave, both required. The frequency is 10 × 1000^cutoff Hz: 0.159 is 30 Hz, 0.233 is 50 Hz, 0.333 is 100 Hz, 0.434 is 200 Hz, 0.566 is 500 Hz and 0.667 is 1 kHz |
| `eq` | Up to four bands: the shelves `low` and `high` with `hz` 20 to 20000 and `gainDb` -18 to 18, and the bells `lowMid` and `highMid` with these and `q` 0.3 to 10, all required |
| `width` | Percent of the stereo difference, 0 (mono) to 200. 100 without it. Does nothing to a mono sound |
| `spread` | Percent, 0 to 100, that widens a mono sound above 200 Hz. 0 without it. It gets louder in stereo, about 1 dB at 60, and stays the same in mono |
| `bypass` | `true` switches all of it off, with its lane |

### Effects

Each has an `id`, a `type`, `bypass` and `mix` from 0 to 100 %. Every value is a whole number.

| `type` | Other fields |
| --- | --- |
| `delay` | `timeMs` 20 to 1000, `feedback` 0 to 70 |
| `overdrive` | `driveDb` 0 to 24 |
| `reverb` | `decayMs` 200 to 8000, `damping` 0 to 100, `preDelayMs` 0 to 200 |
| `compressor` | `thresholdDb` -60 to 0, `ratio` 1 to 20, `attackMs` 1 to 200, `releaseMs` 10 to 1000, `makeupDb` 0 to 24, and optional `sidechainTrackId`, another track or a group that it listens to. Use a `mix` of 100 |
| `vocal` | `root` 0 (C) to 11 (B), `scale` (`chromatic`, `major`, `minor`, `harmonicMinor`, `majorPentatonic`, `minorPentatonic`), `tune` 0 to 100, `speedMs` 0 to 400 in steps of 5, `deEss`, `compress` and `double` 0 to 100. Use a `mix` of 100 |

A dotted eighth is 45000 / BPM milliseconds. For ducking, put a compressor on the pad with the kick track as its sidechain. `makeupDb` gives back what the compressor took. For more level use the `trimDb` of the track, not a compressor.

`vocal` treats one voice: a recording, `vipunen` or `ilmatar`, not chords. It pulls the pitch to the scale by `tune` percent within `speedMs`, softens S sounds, evens the level and adds copies at the sides. 0 turns a part off. The presets of the studio are these values for `tune`, `speedMs`, `deEss`, `compress` and `double`: natural lead 60, 120, 50, 45, 0; hard tuned 100, 0, 50, 60, 15; backing vocal 85, 40, 70, 65, 70. Set `root` and `scale` to the key of the song, or `chromatic` when notes outside of it are sung. It comes first in the list, and a compressor with a sidechain goes before it. The studio keeps the other tracks in time with it.

### Automation

`{ "volume": [{ "tick": 0, "value": 0.2 }, { "tick": 7680, "value": 0.7 }] }`. Ticks count from the start of the song, rise from point to point and are below `durationTicks`. Values run from 0 to 1, in straight lines, unless the lane turns a control of an instrument. A point with `"hold": true` keeps its value until the next point and jumps there: `{ "tick": 120, "value": 0.6, "hold": true }`. Use it for a filter with a value on every sixteenth. A lane has up to 4,096 points, which is 256 bars of such steps. An app older than 0.1.107 plays them as lines.

- Every track with notes has `volume`, `pan`, `lowCut`, `cutoff`, `resonance` and `velocity`. An audio track accepts the same lanes, and `velocity` does nothing there. `acid` and `turso` also have `envMod`, `decay` and `accent`.
- `volume` and `pan` replace the `gain` and `pan` of the track from their first point on. `trimDb` stays on top, so it turns the whole lane up or down. `pan` is 0 at the left, 0.5 in the center and 1 at the right.
- `lowCut` replaces the cutoff of the low cut in `tone`, on every track. At 0 it is open and the sound is untouched. The slope is that of `tone`, or 24. A sweep up in a build that falls to 0 on the drop is two points one tick apart.
- `cutoff` and `resonance` move the filter of the channel, and on `acid` and `turso` the knobs of the instrument. On these two `channel.cutoff` and `channel.resonance` move the filter of the channel, with values from 0 to 1 and the mode of `filter`. Without a `filter` it is a low-pass. On any other track they are silent.
- Some controls in a `patch` have a lane of their own. Its name is the instrument and the control, such as `turso.wobbleRate`, and its values are those of the control, not 0 to 1: `{ "turso.wobbleRate": [{ "tick": 0, "value": 2 }, { "tick": 960, "value": 4 }] }`. [instruments.md](instruments.md) lists them under each instrument. A knob moves in straight lines, and a switch takes whole numbers and holds each until the next point. The lane replaces the value of the `patch` from its first point on. Only a track with that instrument plays it.
- Other controls and settings of effects, the equalizer and the width have no lanes.

### Groups

A group sends several tracks through one channel: one fader, pan, filter, tone and set of inserts for all of them, before the master. The channels of the tracks stay as they are and play into it.

```json
"groups": [
  {
    "id": "drum-bus", "name": "Drums", "muted": false, "solo": false, "gain": 1, "pan": 0,
    "effects": [
      { "id": "glue", "type": "compressor", "mix": 100, "bypass": false, "thresholdDb": -18, "ratio": 2, "attackMs": 20, "releaseMs": 150, "makeupDb": 2 }
    ],
    "automation": { "cutoff": [{ "tick": 0, "value": 0.3 }, { "tick": 7680, "value": 1 }] }
  }
]
```

- A track joins with `"groupId": "drum-bus"`. It is in one group at most, and a group is in no other group.
- **The tracks of a group stand next to each other** in `tracks`. A project where another track stands between them is refused.
- `id`, `name`, `muted`, `solo`, `gain` and `pan` are required. `trimDb`, `filter`, `tone`, `effects` and `automation` are optional and as in a track. A `gain` of 1 leaves the level as it is.
- Its lanes are `volume`, `pan`, `lowCut`, `cutoff` and `resonance`, on top of the lanes of its tracks.
- `muted` silences all its tracks, and `solo` plays them all. A track that plays solo is heard through its group.
- The `sidechainTrackId` of a compressor can name a group, on any track or group outside it. A compressor on a track of the group, or on the group itself, cannot listen to that group, and neither can groups listen to each other in a circle.

## Patterns, notes and clips

A **pattern** has `lengthTicks`, `notes`, and optionally `type` (`drums`, `mono` or `piano`), `trackId` (its owner), `number` and `loopId` (the loop of a `sampo` track that it plays, below). A `drums` pattern belongs on channel 9 and the others do not.

A **note** has `pitch` 0 to 127, `velocity` 1 to 127, `startTick` from the start of its pattern, `durationTicks` that ends inside the pattern, `origin` (`user` or `generated`) and `locked`. Optional are `accent`, `slide` (glide to the next connected note of a mono sound) and `lyric` (words for `vipunen` and `ilmatar`, up to 200 characters on one line).

`generated` lets the AI edit and the random tools of the studio replace the note. `user` protects it from them. Use `generated` for notes that an agent composed, and keep the origin of notes that exist. The song kit writes `user`.

A **clip** plays a pattern on a track at `startTick` for `durationTicks`. With `repeat: true` the pattern starts again until the clip ends, and with `false` it plays once. `transpose` is in semitones. Clips of a track should not overlap. A project has at most 200,000 notes, stored and also played.

## Sections, chords and lyrics

A **section** has `label` (its name), `role`, `startTick`, `durationTicks`, `energy` from 0 to 1 and `chordIds`, the chords that lie completely inside it. The roles are `intro`, `verse`, `pre-chorus`, `chorus`, `bridge`, `a`, `b`, `c`, `breakdown`, `build`, `drop` and `outro`.

A **chord** in `harmony` has `root` 0 to 11, `quality`, `extensions` (intervals from 1 to 127, often empty) and `inversion` 0 to 11. The qualities that the studio can write as notes are `major`, `minor`, `diminished`, `augmented`, `sus2` and `sus4`. Chords describe the song and make no sound: the notes have to be in patterns.

A line of `lyrics` has `id`, `text` of 1 to 200 characters, `startTick` and `durationTicks`. Lines do not overlap, and there are at most 1,000.

## Recordings

The bytes of a recording are a file in `audio/` of the archive. Its name there is free, because the studio finds it by its hash. An entry of `audio` describes it:

```json
{
  "id": "vocal", "name": "Vocal",
  "file": { "sha256": "<64 lowercase hex digits>", "bytes": 1234567, "format": "wav" },
  "frames": 480000, "sampleRate": 48000, "channels": 2, "peaks": []
}
```

- `sha256` and `bytes` are of the file as it is (`sha256sum`, `wc -c`). `format` is `wav` (up to 256 MB), or `mp3`, `rx2`, `rex` or `rcy` (up to 64 MB). A project has at most 256 recordings and 1 GB.
- `frames`, `sampleRate` and `channels` have to be those of the file (`ffprobe`). `peaks` is an outline of up to 512 numbers from 0 to 255 and can be empty.

An entry of `audioClips` has `id`, `trackId` (a track of `kind: "audio"`), `audioId`, `startTick`, `durationTicks` and `offsetFrames`, the frame where the clip starts in the recording. Optional are `gainDb` from -48 to 12, and `fadeInTicks` and `fadeOutTicks`, together at most the length of the clip. A recording is never stretched: it lasts `seconds × bpm / 60 × ppq` ticks.

Recorded takes on the same track can share a `takeGroupId`. Each take is an ordinary audio clip. A take with `takeEnabled: false` is omitted from playback and mix export, but its clip and recording stay in the project archive. If `takeEnabled` is omitted, the take plays.

An **audio track** has `kind` and `presetId` `"audio"`, a channel that is not 9, and no `editor`, no `workflow: "pattern"`, no patterns and no clips.

The **`sampler`** of a `sampo` track has `audioId`, `start` and `frames` (the part of the recording), `lengthTicks` at **15,360 ticks per quarter note**, up to 64 beats, `source` (`file`, `transients`, `1/4`, `1/8` or `1/16`), `sensitivity` from 0 to 1 (0.7 is common) and 1 to 92 `slices`. A slice has `start` and `frames` in the recording, `tick` in the loop at the same 15,360, and optionally `pitch` (±24), `level` (0 to 2) and `pan`. An optional `name` is what the studio calls the loop. A pattern with a note for each slice, from pitch 36 up, plays the loop. In the repository `evenSlices` and `loopPattern` of `shared/sampler.ts` write both.

A `sampo` track can hold more loops, such as fills and endings. `sampler` is the first one, and `moreLoops` has up to 31 others, each with the same fields and an `id` of its own. A pattern plays the first loop, or the one whose `id` is its `loopId`. Pitch 36 is slice 1 of every loop. The controls, gain, effects and lanes of the track apply to all of them, so use a second track only for loops that need other settings or sound at the same time. `npm run aeon` warns of a loop that no note plays and of notes without a slice.

```json
{ "id": "break", "presetId": "sampo", "sampler": { "name": "Groove", … }, "moreLoops": [{ "id": "break-fill", "name": "Fill", … }] }
{ "id": "break-fill-pattern", "trackId": "break", "loopId": "break-fill", "lengthTicks": 1920, "notes": [ … ] }
```

Use only recordings that the user has the right to share: whoever gets the file gets them too.
