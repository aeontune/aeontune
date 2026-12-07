# MIDI export

Standard MIDI File Type 1 is the canonical full-song output. Use a tempo/conductor track with time signature, tempo and section markers; named musical tracks with note-on/off and velocity. Evaluate @tonejs/midi and lower-level MIDI writing for marker support, explicit channel mapping and event ordering. Validate independently; do not assume a library preserves every metadata event.

Exports: full song, separate full-length tracks aligned to tick zero, selected section or pattern rebased to zero, chord track, combined drum track or individual drum voices, ZIP containing MIDI and native project metadata. Default drum mapping is General MIDI channel 10 (zero-based 9); support kit mapping overrides. MIDI has 16 channels per port; do not assume unique channel for unlimited tracks. Document reuse or split export policy. DAW sound presets and browser effects are not encoded as audio.

Compatibility matrix: Reason, REAPER, GarageBand, Renoise. Test each using the owner's actual versions: imported track names, bar alignment, tempo/meter, drum mapping, overlapping notes, velocities, clip length, markers and silent intro. Do not claim compatibility until tested. Renoise pattern import and DAW-specific profiles are candidates; retain universal MIDI plus separate files as fallback.

Test with independent MIDI parser; compare rendered event lists against project notes, including note-off ordering, tempo encoding and track lengths. No MIDI import in the product scope; parsing in tests is fine.
