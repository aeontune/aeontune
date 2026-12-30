# ADR 0007: General MIDI is a compatibility layer with synthesised approximations

Status: accepted for the instrument rack spike, 2026-12-30. Nobody has listened to the sounds yet.

Context: AeonTune exports Standard MIDI Files, and its own sounds mean nothing to another player: a track that plays Otava arrives in a DAW as notes without an instrument. General MIDI Level 1 is the one sound set that nearly every MIDI player knows, 128 programs and a percussion map on channel 10. A user who wants an exported file to open with a piano on the piano track needs a way to say so in the project, and should hear something like it in the browser. The usual way to play General MIDI is a sampled sound set of tens to hundreds of megabytes, with its own licence. The project ships no unlicensed samples, keeps its downloads small, and its audio engines are code.

Decision: General MIDI is one more synth engine, `general-midi`, and it is a compatibility layer, not a sound source to be proud of.

- All 128 programs exist under their standard names, in the 16 families, with stable IDs that carry the program number (`gm-001-acoustic-grand-piano` is program 0). The table and the mapping are in `shared/general-midi.ts`, for the browser, the server and any later MIDI output.
- One small polyphonic voice plays every program from a compact table of numbers, derived per family with a few changes per program. There are no samples. Sound quality is not a goal, and a low cost of 16 voices is.
- MIDI export writes the program of a General MIDI track as a Program Change at the start of its track. No other track gets one, so files of existing projects keep their bytes. Channel 10 stays the percussion channel and gets none.
- The programs of the engine set one hidden control, the program number. The engine contract gained `hidden` for it, so the rack, the patch of the track and the voice need no special case.
- A drum kit `gm` gives every key of the percussion map a sound, reusing the synthesised drum voices and adding simple new ones.

Alternatives that were not taken: a SoundFont player with a free sound set (size, licence review for every set, and a second sample pipeline), mapping General MIDI programs onto Otava and Ukko programs (ties a standard to engines that will change, and has nothing for half of the families), and a `midiProgram` field on every track without any sound (the user could not hear the choice, and every existing sound would need a mapping that is a guess).

Consequences: a project can carry standard instrument names into a DAW, and the same table can serve a later MIDI output to hardware. The approximations are crude and several will not resemble their name, which the README of the engine says plainly. The model gains no field: the program is the existing `patch.program` of the track, and only the meaning of `presetId` `general-midi` is new in the export contract. Tracks that share a MIDI channel share a program in the file, because the exporter does not assign channels. Controllers, bank select and General MIDI Level 2 are out of scope. If the owner later wants real General MIDI sound, a sampled set can replace the voice behind the same IDs without touching projects or export.
