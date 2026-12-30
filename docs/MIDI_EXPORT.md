# MIDI export

Standard MIDI File Type 1 is the canonical full-song output. Use a tempo/conductor track with time signature, tempo and section markers; named musical tracks with note-on/off and velocity. Evaluate @tonejs/midi and lower-level MIDI writing for marker support, explicit channel mapping and event ordering. Validate independently; do not assume a library preserves every metadata event.

Exports: full song, separate full-length tracks aligned to tick zero, selected section or pattern rebased to zero, chord track, combined drum track or individual drum voices, ZIP containing MIDI and native project metadata. Default drum mapping is General MIDI channel 10 (zero-based 9); support kit mapping overrides. MIDI has 16 channels per port; do not assume unique channel for unlimited tracks. Document reuse or split export policy. DAW sound presets and browser effects are not encoded as audio.

Compatibility matrix: Reason, REAPER, GarageBand, Renoise. Test each using the owner's actual versions: imported track names, bar alignment, tempo/meter, drum mapping, overlapping notes, velocities, clip length, markers and silent intro. Do not claim compatibility until tested. Renoise pattern import and DAW-specific profiles are candidates; retain universal MIDI plus separate files as fallback.

## General MIDI programs

A track that plays the General MIDI instrument (`presetId` `general-midi`) gets a Program Change at tick 0 of its MIDI track, after the track name and before the first note: status `0xC0` plus the channel, then the program from 0 to 127. The program is the one of the track's patch, and 0 (Acoustic Grand Piano) when the track has none. `trackGmProgram` in `shared/general-midi.ts` decides it.

- No other track gets a Program Change, so a file from a project without a General MIDI track has the bytes it had before. Regression tests compare them.
- Tracks on channel 10 (index 9) never get one. Their pitches are the General MIDI percussion map whatever drum machine plays them in the browser.
- Tracks that share a channel share a program in a MIDI player, and the last Program Change at tick 0 wins. The exporter does not reassign channels.
- Bank select, controllers and the knobs of the instrument are not exported.

Import in a DAW has not been tested with a Program Change. Add it to the acceptance below when the reference files gain a General MIDI track.

## DAW acceptance

Create the reference files with `npm run reference:midi -- <directory>` and import each into the DAW. CI decodes the same files with the independent `midi-file` parser and checks every note, name, channel, tempo, meter and marker. Each file has 32 bars in 4/4, a conductor track and six named tracks. Markers are Intro (bar 1), A (bar 9), Breakdown (bar 17) and B / Outro (bar 25).

| File | BPM | Kick | Hi-hats | Clap | Bass | Chords / Pad | Lead / Arpeggio |
| --- | --- | --- | --- | --- | --- | --- | --- |
| progressive-house.mid | 124 | 96 | 88 | 44 | 120 | 72 | 128 |
| melodic-house-techno.mid | 123 | 96 | 88 | 44 | 120 | 72 | 128 |
| trance.mid | 138 | 96 | 88 | 44 | 80 | 72 | 128 |

Kick, clap and hats use notes 36, 39 and 42 on channel 10. Record how the DAW treats channel 10 import. Fill in a row only after a real import. The owner opened and played all three files in GarageBand, but did not report on the separate columns, so they are marked as not recorded. The other DAWs have not been tested.

| DAW | Version | Date | Track names | Tempo and meter | Markers | Note counts and alignment | Velocities | Channel 10 behavior and limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Reason | | | | | | | | |
| REAPER | | | | | | | | |
| GarageBand | 10.4.15 | 2026-12-29 | Not recorded | Not recorded | Not recorded | Not recorded | Not recorded | Not recorded |
| Renoise | | | | | | | | |

## Automated checks

Test with independent MIDI parser; compare rendered event lists against project notes, including note-off ordering, tempo encoding and track lengths. No MIDI import in the product scope; parsing in tests is fine.
