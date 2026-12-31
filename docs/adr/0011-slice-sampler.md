# ADR 0011: The slice sampler keeps its slices in the project and reads REX files

Status: accepted for the slice sampler spike, 2026-12-30 ([#125](https://github.com/aeontune/aeontune/issues/125)). The owner has not yet listened to it, and the questions under Open have to be settled before a release. [ADR 0026](0026-several-loops-in-one-sampler.md) lets a track hold several loops.

Changed by [ADR 0014](0014-aeon-file-as-zip-archive.md): an `.aeon` file carries the loop, and a REX file is kept as it was imported in place of a WAV copy.

Context: the owner wants a sampler in the way of the REX players: a loop that is cut into slices, follows the tempo, can be transposed and has its slices played by notes. Files of ReCycle should open with the slices they carry. AeonTune already has synth engines with a common contract ([ADR 0008](0008-instrument-engines.md)) and recordings whose sound stays in the browser ([ADR 0009](0009-audio-tracks-in-browser-storage.md)).

Decision:

- **Sampo is an engine like the others.** It renders the notes of its track in an AudioWorklet and has a patch, programs and the mixer channel. The contract gains one optional method, `sample`, which hands a voice its decoded sound and slices.
- **The loop belongs to the track and not to the patch.** The optional `sampler` of a track names a recording of the project and has the part it takes, a length in ticks and up to 92 slices with their frames, their musical places and an optional pitch, level and pan. A program is therefore a way to play any loop. The schema version stays 1.
- **Slices are notes.** Slice 1 is MIDI note 36 and each later one is a semitone above. An import writes a pattern that plays the loop, and the piano roll, the pattern workflow, automation and undo work as for any instrument. The tempo of the song moves the notes, and nothing is time-stretched.
- **A pattern follows its loop only while it is untouched.** When the slices or the length change, a pattern that still plays the loop exactly as it was written is written again. A pattern with any edit or a locked note stays as it is.
- **The sound uses the storage of audio tracks.** The bytes are in `aeontune-audio` in this browser, and never in the project, the .aeon file or a request. A REX file is decoded once and kept as WAV.
- **REX files are read in the browser** by `shared/rex.ts`: REX2 (.rx2, mono and stereo, 16 and 24 bits), and the older .rex and .rcy files, which are AIFF files with an extra chunk. WAV and MP3 files are cut at their hits or on the grid.
- **The assistant and the dice leave the track alone**, because its pitches are slices and say nothing about harmony.

Alternatives that were not taken: the official REX library of Reason Studios (a closed binary for the desktop under its own agreement, which neither runs in a browser nor fits the AGPL), time-stretching the whole loop (another sound, another project, and it gives up the slices), one audio clip for each slice (no transposition, no velocity and no piano roll), and the slices inside the patch (its values are numbers of controls, and a change of program would drop the loop).

Consequences: an .aeon file with a sampler opens elsewhere with its slices and notes and without its sound, and the user imports the file again. MIDI export writes the notes of the slices, which play the same loop in another slice player that starts at the same key and otherwise play drums at random. A loop with more than 92 slices keeps the first 92. The reader refuses a damaged file and never guesses at missing sound.

## Sources of the format

The maker has not published the format. The reader is written from the descriptions in two open projects, [VelociLoops](https://github.com/kunitoki/VelociLoops) (Unlicense) and schwung-rex (MIT). Both rest on study of the official library. No code of the maker was seen or used.

It was compared with nine test files of VelociLoops, which are kept out of the repository, as it holds no loops of other people. For five of them there are reference renders, and every slice matches its render with a correlation above 0.9999, within 0.8 ms of its place. The tests of this repository build their own files with an encoder in `shared/rex-fixture.ts`. The .rex and .rcy variants rest on one real file each.

## Open

- **Legal review.** Whether a reader that rests on reverse engineering can ship in a product with a commercial licence beside the AGPL is for the owner to clear, best with a lawyer. In the EU, study for interoperability has its own rules in the Software Directive.
- **The name.** REX and ReCycle are names of Reason Studios. The studio uses "REX" only to say which files it opens. The owner decides whether that is acceptable.
- **Listening.** Tail, programs and transposition are measured and not judged by ear.
