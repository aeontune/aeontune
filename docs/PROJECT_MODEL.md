# Project data model

Schema version 1 stores the realized arrangement in a portable JSON document. The project includes a stable ID, title, revision, duration, key, and tempo and meter maps. Musical time uses integer ticks at 480 or 960 pulses per quarter note (PPQ). Version 1 accepts a constant tempo and 4/4 meter.

- Tracks store a MIDI channel (zero-based), instrument role, preset reference, mixer settings and a lock.
- Patterns contain notes with pattern-relative timing, MIDI pitch and velocity, user or generator provenance, and a lock.
- Clips place patterns on tracks with an absolute start, duration, optional repetition and semitone transposition. A repeating clip starts a new instance at each pattern boundary. The compiler omits notes that start beyond the clip and trims notes that cross its end.
- Sections carry timing, an arrangement role, an energy target and references to chord events. Harmony stores chord roots, qualities, extensions and inversions. Chromatic notes are valid.

Patterns can specify a drum, mono or piano editor. Typed drum patterns belong on drum tracks and typed melodic patterns belong on melodic tracks. Legacy projects can omit the type. Mono patterns compile to one active note per placement, with the highest simultaneous pitch taking priority. Source notes are preserved. Tracks can also store optional automation lanes with up to 4,096 sorted points per parameter. Points use integer project ticks and normalized values. Existing files without these fields retain their original behavior. MIDI export excludes instrument settings and browser automation.

The optional song-end marker bounds playback and MIDI export. The arrangement can extend past that marker, and moving it leaves patterns and clips intact. Section markers use the same section metadata as generated projects. A manually resized section can end before the next marker. Pattern notes can carry an accent that raises playback and MIDI velocity, and a slide flag that glides to the next connected mono note.

The optional `drumLevels` of a drum track maps MIDI pitches to gains from 0 to 2. A sound without one plays at 1. MIDI export leaves them out.

The optional `color` of a track is a number from 0 to 11 that refers to a color of the studio. A track without it gets a color from its place in the project.

The optional `workflow` of a track selects how the studio arranges it: `pattern` or `timeline`. An omitted value means `timeline`. Both workflows edit the same patterns and clips, so switching does not change the music. A pattern can name a `trackId`, the track whose pattern bank keeps it while no clip uses it. A pattern can keep a `number` for the studio. Others get the lowest free number in bank order, and deleting a pattern stores the numbers of the rest of its bank.

IDs are stable and unique across entities. The runtime validates schema version, IDs, references, timing, MIDI ranges and transposed pitches. Validation limits both stored and expanded note counts to 200,000. Use `parseProjectJson` to validate project JSON and `serializeProject` to write the current schema. Future schema versions will need explicit migrations.

## Editing and compilation

`applyProjectEdit` applies note, track, clip or harmony changes against an expected revision. Changes either produce a validated revision or leave the original project intact. `place-pattern` puts a pattern at a bar of a track or clears it, and joins neighbouring bars of the same pattern into one repeating clip. Note edits target either a clip or a pattern. A pattern edit applies everywhere the pattern plays. Clip-scoped note edits copy shared patterns by default. An explicit shared edit updates every clip that refers to the pattern and checks all affected track locks. Generator edits preserve user-authored and locked notes as well as locked tracks. Undo and redo restore snapshots and advance the revision so stale commands are still rejected. `set-pattern-length` cuts or extends a pattern, and makes its clips repeat it where it is shorter than they are.

The offline composer creates patterns and clips directly from the realized arrangement. `compileProject` expands clips to absolute notes for browser playback and MIDI export. The browser plays the saved gain, pan, mute and solo of each track, and edits them through `set-track-mix`. The optional `masterGain` in the 0–1 range defaults to 0.7 when omitted. Bright arp settings stay local to the open project. A TB-303 track can store its panel in `tb303`: a `saw` or `square` wave, tuning from -1 to 1, and cutoff, resonance, envMod, decay and accent from 0 to 1. A track can store a `filter` with `enabled`, a `lowpass` or `highpass` mode, and cutoff and resonance in the normalized 0–1 range. An omitted filter keeps existing voice automation behavior. Filter edits use the same validated project transactions as note and clip edits. The MIDI exporter preserves the existing full-song output. Regression tests compare the exported bytes across every Foundation genre and multiple section lengths.

A track can store an ordered `effects` list with up to six inserts. Every insert has an ID, a type, a bypass switch and a wet mix in percent. Delay stores its time in milliseconds and feedback in percent. Overdrive stores its drive in decibels. The list is optional in existing files. The browser playback graph uses these settings, and the MIDI exporter uses the original notes.

AeonTune exports the versioned project JSON as .aeon. Previous .json exports still import using the same schema. See [Save and exchange projects](FOUNDATION.md#save-and-exchange-projects) for the browser library and file workflow. See [Manual editing](USER_INTERFACE.md#manual-editing) for the controls. Harmony metadata changes do not rewrite realized notes. The user can add chord tones to a chosen clip through a note transaction. Sample assets and audio or vocal clips remain future schema work.
