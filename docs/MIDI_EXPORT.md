# MIDI export

Standard MIDI File Type 1 is the canonical full-song output. Use a tempo/conductor track with time signature, tempo and section markers; named musical tracks with note-on/off and velocity. Evaluate @tonejs/midi and lower-level MIDI writing for marker support, explicit channel mapping and event ordering. Validate independently; do not assume a library preserves every metadata event.

Exports: full song, separate full-length tracks aligned to tick zero, selected section or pattern rebased to zero, chord track, combined drum track or individual drum voices, ZIP containing MIDI and native project metadata. Default drum mapping is General MIDI channel 10 (zero-based 9); support kit mapping overrides. MIDI has 16 channels per port; do not assume unique channel for unlimited tracks. Document reuse or split export policy. DAW sound presets and browser effects are not encoded as audio.

Compatibility matrix: Reason, REAPER, GarageBand, Renoise. Test each using the owner's actual versions: imported track names, bar alignment, tempo/meter, drum mapping, overlapping notes, velocities, clip length, markers and silent intro. Do not claim compatibility until tested. Renoise pattern import and DAW-specific profiles are candidates; retain universal MIDI plus separate files as fallback.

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
