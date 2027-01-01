# ADR 0008: Instruments are synth engines with their own controls, programs and audio-thread voice

Status: accepted for the instrument rack spike, 2026-12-30. Nobody has listened to the sounds yet.

Names have changed since: TB-303 is Hiisi ([ADR 0034](0034-names-apart-from-ids.md)).

Context: playback had six melodic presets that were a few Web Audio nodes each, built per note on the main thread, with no controls of their own. The owner wants instruments of the kind a workstation has: a supersaw polysynth, a wavetable synth, an analog-style polysynth and more drum machines, each with a panel in a rack, many named programs and knobs that can be turned while the song plays. A voice of such a synth is too much arithmetic to build from nodes per note, and a track needs a place in the project for the sound that the user dialled in.

Decision: a melodic instrument is a synth engine behind one contract, `client/engines/engine.ts`.

- An engine lives in its own folder, `client/engines/<id>/`, and exports an `InstrumentEngine`: an ID, its controls with ranges, groups and formats, its programs by category, and a factory for the voice of a track. `client/engines/registry.ts` finds the engines by their folders, so a new engine changes no shared file. The instrument rack draws every panel from the list of controls.
- The signal model of an engine is a plain TypeScript class without Web Audio or DOM types. The same class runs in an AudioWorklet in the browser and in Node for tests and measurements, so levels, tuning, silence at the end of a tail and the cost of a block are tested without a browser.
- One voice object plays all notes of a track. Playback sends it notes on the audio clock up to the scheduling window ahead, and `clear` forgets the notes that have not started when the song changes, so sounding notes run on through an edit.
- A track names its engine in `presetId` and keeps its sound in an optional `patch`: the ID of a program and the values of the controls that differ from it. Projects without a patch play the first program. The schema version stays 1, because the field is optional and older projects need no migration.
- What an engine cannot do in the voice it asks of the host: `arpeggio` returns the arpeggio that shared code plays for it, and `monophonic` tells the host to play one note at a time with glides. Both run in the browser and in Node.
- The old presets that the engines replace map to programs of the engines when a project loads (`shared/replaced-sounds.ts`). The TB-303 and Glass pluck keep their own voices.

Alternatives that were not taken: a third-party synth library or WebAssembly ports of existing synths (licence review against AGPL-3.0-only with commercial licensing, large downloads, and sounds that the project could not change), more presets built from Web Audio nodes per note (no unison, no shared effects per track, and the cost grows on the main thread), and one generic synth with a preset per instrument (the instruments would not differ in character, which is the point of having several).

Consequences: the three engines Otava, Ukko and Kullervo, General MIDI and the Web MIDI instrument share the rack, the patch, automation of their track filter and the mixer. A browser without AudioWorklet plays engine tracks on a plain oscillator, as the contract allows a factory to return nothing. An engine is a large file of signal code that only its tests and a listener can judge, and each has a README that says what was measured and what was not. The program lists and the level trims are part of the contract with saved projects: removing or renaming a program ID changes how an existing project sounds, so IDs stay and values may be tuned.
