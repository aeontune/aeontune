# Project data model

Schema version 2 stores the realized arrangement in a portable JSON document. It differs from version 1 in the file of each [recording](#audio-tracks), and projects of version 1 do not open ([ADR 0014](adr/0014-aeon-file-as-zip-archive.md)). The project includes a stable ID, title, revision, duration, key, and tempo and meter maps. Musical time uses integer ticks at 480 or 960 pulses per quarter note (PPQ). It accepts a constant tempo and 4/4 meter.

- Tracks store a MIDI channel (zero-based), instrument role, preset reference, mixer settings and a lock. The `kind` of a track is `midi` for a track of notes or `audio` for a track of [recordings](#audio-tracks).
- Patterns contain notes with pattern-relative timing, MIDI pitch and velocity, user or generator provenance, and a lock.
- Clips place patterns on tracks with an absolute start, duration, optional repetition and semitone transposition. A repeating clip starts a new instance at each pattern boundary. The compiler omits notes that start beyond the clip and trims notes that cross its end.
- Sections carry timing, an arrangement role, an energy target and references to chord events. The role is `intro`, `verse`, `pre-chorus`, `chorus`, `bridge`, `a`, `b`, `c`, `breakdown`, `build`, `drop` or `outro`. `SECTION_ROLES` in `shared/project.ts` lists them, and `shared/section-roles.ts` has their names and guesses a role from the name of a section. Harmony stores chord roots, qualities, extensions and inversions. Chromatic notes are valid.

Patterns can specify a drum, mono or piano editor. Typed drum patterns belong on drum tracks and typed melodic patterns belong on melodic tracks. Legacy projects can omit the type. Mono patterns compile to one active note per placement, with the highest simultaneous pitch taking priority. Source notes are preserved. Tracks can also store optional automation lanes with up to 4,096 sorted points per parameter: `cutoff`, `resonance` and `velocity`, and `envMod`, `decay` and `accent`, which only a TB-303 track plays. Points use integer project ticks and normalized values. Existing files without these fields retain their original behavior. MIDI export excludes instrument settings and browser automation, apart from the program of a General MIDI track.

The optional song-end marker bounds playback and MIDI export. The arrangement can extend past that marker, and moving it leaves patterns and clips intact. Section markers use the same section metadata as generated projects. A manually resized section can end before the next marker. Pattern notes can carry an accent that raises playback and MIDI velocity, and a slide flag that glides to the next connected mono note.

A pattern note can carry a `lyric`, the words that a speaking instrument says on it: up to 200 printable characters on one line. It is a syllable, a word or several words, and a piece that ends in a hyphen is part of a word that the next note with words carries on. Notes that start together share their piece. `shared/lyrics.ts` reads the words of a pattern as one line, spreads a line over the onsets of a pattern and groups the pieces of a track into words for playback. An `update` of a note with an empty `lyric` takes its words away. The field is optional, so the schema version stays 1. `compileProject` passes the words on, every instrument that does not speak ignores them, and MIDI export leaves them out ([ADR 0013](adr/0013-words-on-notes.md)).

The optional `drumLevels` of a drum track maps MIDI pitches to gains from 0 to 2. A sound without one plays at 1. MIDI export leaves them out.

The optional `patch` of a track belongs to a synth engine: the ID of a `program` and up to 128 `values` by control ID, for the controls that were turned away from the program. `set-track-patch` saves it, and `set-track-sound` drops it, because a patch belongs to the sound it was made on. The engine limits each value to the range of its control. MIDI export leaves the patch out, with one exception: a track whose `presetId` is `general-midi` exports the General MIDI number of its `program` as a Program Change on its channel, and program 0 without a patch. The IDs of those programs carry the number, as in `gm-001-acoustic-grand-piano` for program 0, and `shared/general-midi.ts` maps both ways. A drum track can name the kit `gm`, which changes its sounds in the browser and nothing in the MIDI file.

A track whose `presetId` is `midi` plays external gear through Web MIDI, on a melodic or a drum track. Its patch has the program `external` and one control, `channel`, from 1 to 16. A track without it sends on its own channel plus one, which is 10 for a drum track, and a value outside the range is limited to it. `shared/midi-instrument.ts` reads and writes it. The MIDI ports of the track are devices of one computer: they are never part of the project and stay in the browser that uses them. The exported MIDI file keeps the `channel` of the track and ignores the patch, as for every engine.

The order of `tracks` is the order of the timeline, the mixer, the instrument rack and the MIDI file. `move-track` moves a track to a new place. It first gives every track without a `color` the color of its old place, so that no track changes color. `delete-track` takes a track away with its clips, its audio clips and the patterns that nothing else plays, and the other tracks keep their colors in the same way. A pattern of its bank that another track plays stays, without an owner. A locked track and a track with a locked note are not deleted.

The optional `color` of a track is a number from 0 to 11 that refers to a color of the studio. A track without it gets a color from its place in the project.

The optional `workflow` of a track selects how the studio arranges it: `pattern` or `timeline`. An omitted value means `timeline`. Both workflows edit the same patterns and clips, so switching does not change the music. A pattern can name a `trackId`, the track whose pattern bank keeps it while no clip uses it. A pattern can keep a `number` for the studio. Others get the lowest free number in bank order, and deleting a pattern stores the numbers of the rest of its bank.

## Lyrics

The optional `lyrics` of a project are the words of the song as timed lines ([ADR 0015](adr/0015-song-lyrics.md)). They are for people to read, belong to no track, and are separate from the words that an instrument says on its notes.

- A line has an `id`, a `text` of 1 to 200 printable characters on one row, a `startTick` and a `durationTicks` of at least one tick. It starts and ends inside the project. A project has at most 1,000 lines.
- Lines do not overlap, and gaps between them are allowed. Validation puts them in the order of their start and refuses lines that overlap.
- `edit-lyrics` is the one edit. Its `change` has the type `add`, `update`, `shift` (a line, or that line and all after it), `split`, `delete` or `replace`. A line that is moved or made longer ends at the latest where the next one starts, and the line before it is made shorter. The edit can carry `sections`, which adds the sections that a text names in the same step. A section that already starts on that bar gets the name and the role.

`shared/song-lyrics.ts` validates and changes the lines, reads rows of plain text and finds the line at a tick. `shared/srt.ts` reads and writes SRT files. The field is optional, so the schema version stays 2. An app from before the field drops it when it opens a project. AI edit requests and MIDI export leave the lyrics out.

## Audio tracks

A track of `kind: 'audio'` plays recordings in place of notes. Its `presetId` is `audio` and its `role` is `audio`. It keeps a channel that is not the drum channel, and it has no `editor`, no `workflow`, no patterns and no clips of patterns. Validation rejects every other combination, and `set-track-sound` with `kind: 'audio'` turns an empty track into one. A track that has patterns or recordings keeps its kind.

Two optional lists of the project describe the recordings.

- `audio` has up to 256 recordings: an `id`, a `name`, its `file`, the length in `frames` at its `sampleRate`, the number of `channels` and `peaks`, an outline of at most 512 numbers from 0 to 255. The outline draws the clip when its sound is not at hand.
- The `file` of a recording has the `sha256` of its bytes in hexadecimal, its size in `bytes` and its `format`: `wav` up to 256 MB, or `mp3`, `rx2`, `rex` or `rcy` up to 64 MB. Recordings can share a file.
- `audioClips` has up to 4,096 clips: an `id`, the `trackId` of an audio track, the `audioId` of a recording, `startTick`, `durationTicks` and `offsetFrames`, the frame of the recording that plays at the start of the clip. Clips of one track may overlap, and then all of them play.

**The project JSON never holds the sound.** The bytes are the file as it was imported, or a take as WAV. They are beside the project: in the browser in the IndexedDB database `aeontune-audio`, under the SHA-256 of the file, and in an [.aeon file](#the-aeon-file). They are not part of any request to the server. A project whose sounds are not in the browser opens and plays everything else, and shows those clips as missing. Importing the same file again on any track brings its sound back for every recording that uses it.

`add-audio-clip` adds a clip, with its recording when the project does not have it yet. `update-audio-clip` changes the track, start, length and offset of a clip, and `delete-audio-clip` removes it together with a recording that no other clip uses. All three refuse a locked track, on both sides of a move. The browser keeps the bytes of a removed recording, so Undo brings the clip back with its sound. Nothing removes them yet except clearing the browser data.

`compileProject` gives an audio track an `audio` list beside its empty `notes`: each clip with its tick, its duration cut at the end of the song, and its offset in seconds. MIDI export leaves audio tracks out. A pattern that plays alone plays without recordings. Range edits, random notes and AI edit refuse an audio track, which has no notes. `shared/audio-clips.ts` has the arithmetic between frames and ticks at the tempo of the project, and the placing, moving and cutting of clips.

A clip keeps its length in ticks and its place in the recording in frames. The sound itself is not stretched, so a change of tempo changes how many bars a clip covers and not how it sounds.

## Slice samplers

The optional `sampler` of a track is the loop of the slice sampler, a track whose `presetId` is `sampo`. Validation rejects it on every other track. Without one the sampler is silent.

- `audioId` names a recording in the `audio` of the project, with the same rules as for audio tracks: the project has its name and outline, and the browser has its sound.
- `start` and `frames` are the part of the recording that the loop takes, and `lengthTicks` is its musical length at 15,360 ticks per quarter note, up to 64 beats. This resolution belongs to the loop and does not depend on the PPQ of the project.
- `slices` has 1 to 92 slices. Each has its `start` and `frames` in the recording, its `tick` in the loop, and optionally `pitch` in semitones (±24), `level` (0 to 2) and `pan` (−1 to 1). Slice 1 is played by MIDI note 36, and each later one by the next semitone.
- `source` and `sensitivity` tell how the slices were cut: `file`, `transients`, `1/4`, `1/8` or `1/16`.

`set-track-sampler` sets the loop. In the same step it can add the recording and place a pattern that plays the loop. A pattern of the track that still plays the old loop exactly as it was written is written again for the new slices and length. A pattern that the user changed, or that has a locked note, stays. `set-track-sound` drops the loop when the instrument changes. A recording leaves the project when no clip and no sampler plays it, and its sound stays in the browser for Undo. AI edit and random notes refuse a sampler track, because its pitches are slices. MIDI export writes its notes.

IDs are stable and unique across entities. The runtime validates schema version, IDs, references, timing, MIDI ranges and transposed pitches. Validation limits both stored and expanded note counts to 200,000. Use `parseProjectJson` to validate project JSON and `serializeProject` to write the current schema. Future schema versions will need explicit migrations.

## The .aeon file

An .aeon file is a ZIP archive with `project.json` at its root, which is the project as `serializeProject` writes it, and the files of its recordings in `audio/`. A recording finds its file by the SHA-256 of the bytes, and the names in `audio/` are for people only. `shared/project-file.ts` writes and opens the archive, `shared/zip.ts` is the ZIP code, and `keepSounds` in `client/project-library.ts` puts the sounds into the browser.

- Export writes each file once and names the recordings whose sound is not in the browser. Import does the same for sounds that are neither in the file nor in the browser. A damaged sound counts as missing.
- Limits: 64 MB for `project.json` and 1 GB for the song with its sounds. The reader checks the sizes while it unpacks and does not trust what the archive claims.
- Other programs may pack the archive again, stored or deflated. Encrypted, split and 64-bit archives do not open.
- An import that fails leaves the open project and the stored sounds as they were.

## Editing and compilation

`applyProjectEdit` applies note, track, clip or harmony changes against an expected revision. Changes either produce a validated revision or leave the original project intact. `place-pattern` puts a pattern at a bar of a track or clears it, and joins neighbouring bars of the same pattern into one repeating clip. Note edits target either a clip or a pattern. A pattern edit applies everywhere the pattern plays. Clip-scoped note edits copy shared patterns by default. An explicit shared edit updates every clip that refers to the pattern and checks all affected track locks. Generator edits preserve user-authored and locked notes as well as locked tracks. `replace-range` replaces the generated notes of one or more tracks in the same whole bars, and the chords if it has any, as one edit. It keeps user-authored and locked notes in place, splits clips at the edges so that everything outside sounds the same, and refuses to cut a held note or chord. Undo and redo restore snapshots and advance the revision so stale commands are still rejected. `set-pattern-length` cuts or extends a pattern, and makes its clips repeat it where it is shorter than they are.

The offline composer creates patterns and clips directly from the realized arrangement. `compileProject` expands clips to absolute notes for browser playback and MIDI export. The browser plays the saved gain, pan, mute and solo of each track, and edits them through `set-track-mix`. The optional `masterGain` in the 0–1 range defaults to 0.7 when omitted. A melodic track names its sound in `presetId`: a synth engine, `acid` for the TB-303 or `pluck`. The sounds `sub`, `deep`, `arp` and `pad` of the first sound set are replaced when a project is validated: by `ukko` with the program `sub-bass` or `sub-sine`, and by `otava` with `bright-arp` or `warm-pad`. A melodic track without a sound gets the same program by its role, `bass` or `chords`, and plays `pluck` otherwise. A track that already has a patch keeps it. A TB-303 track can store its panel in `tb303`: a `saw` or `square` wave, tuning from -1 to 1, and cutoff, resonance, envMod, decay and accent from 0 to 1. A track can store a `filter` with `enabled`, a `lowpass` or `highpass` mode, and cutoff and resonance in the normalized 0–1 range. An omitted filter keeps existing voice automation behavior. Filter edits use the same validated project transactions as note and clip edits. The MIDI exporter preserves the existing full-song output. Regression tests compare the exported bytes across every Foundation genre and multiple section lengths.

A track can store an ordered `effects` list with up to six inserts. Every insert has an ID, a type, a bypass switch and a wet mix in percent. Delay stores its time in milliseconds and feedback in percent. Overdrive stores its drive in decibels. The list is optional in existing files. The browser playback graph uses these settings, and the MIDI exporter uses the original notes.

See [Save and exchange projects](FOUNDATION.md#save-and-exchange-projects) for the browser library and file workflow. See [Manual editing](USER_INTERFACE.md#manual-editing) for the controls. Harmony metadata changes do not rewrite realized notes. The user can add chord tones to a chosen clip through a note transaction. Sample assets and vocal clips remain future schema work. [Audio tracks](#audio-tracks) hold recordings.
