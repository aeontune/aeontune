# ADR 0022: Ilmatar is a synthesised singer that shares the words of Vipunen

Status: accepted, 2026-12-31 ([#180](https://github.com/aeontune/aeontune/issues/180)).

Names have changed since: Autotune is Hard tune ([ADR 0034](0034-names-apart-from-ids.md)).

Context: Vipunen speaks and sings through a vocoder and sounds like a machine on purpose. Songs also need a voice that is nearer to a person: hums, held vowels, backing vocals and sung lines in the manner of vocals that are tuned hard. The words of a note, their syllables and their pronunciation in four languages exist ([ADR 0013](0013-words-on-notes.md)). A neural singer needs a GPU service, licences for weights and voices, and the security gate ([VOCAL_ENGINE.md](../VOCAL_ENGINE.md)).

Decision:

- **Ilmatar is an instrument of its own beside Vipunen**, with the preset ID `ilmatar`. Vipunen stays as it is. The name was chosen by the owner, from the maiden of the air in the Kalevala.
- **The voice is modelled, not vocoded.** Vocal folds by the model of Liljencrants and Fant, a mouth of eight formants, a nose of its own for hums and M, N and NG, air, and irregular periods. There is no recording, no trained model, no cloned voice and no service, and it imitates no singer.
- **The words come from the code of Vipunen, which is shared and not copied.** `text.ts` is used as it is. The frames of `phones.ts` now name the sound that they belong to, because a mouth with a nose needs to know an M from a B. The sound of Vipunen does not change in any sample.
- **Pitch is one line through the notes.** One control, Autotune, goes from steps of 5 ms to free singing with glides, overshoot, drift and a late vibrato.
- **A held note is never one fixed tone.** Color moves loudness, tension, mouth and treble together, with a curve for each note. It is the answer to the first round of listening, where the notes were steady and sounded dead.
- **The engine may bend a melody, and never silently for good.** Turns adds short visits to a neighbouring pitch that the line has already sung. They are not written into the notes, the choirs do not use them, and 0 turns them off.
- **Chance is seeded.** The same notes give the same samples, in the browser and in Node.
- **Consonants come before the beat**, and the vowel is on it. Vipunen starts a syllable on the beat.
- **The schema version and the API stay as they are.** A project stores the ID, the program and the controls, as for every engine ([ADR 0008](0008-instrument-engines.md)).

Alternatives that were not taken:

- More programs for Vipunen. A vocoder has no glottal source to press or relax, no nose and no pitch line between notes, so it stays a machine.
- A recorded hum of the owner that gives pitch and character, with formants for the words. It is the next route if the words do not convince in songs, and it needs consent and a place for the recording.
- A neural singing model or a voice service, for the reasons above.
- A high-pass filter against the hiss that the first rounds had. It would keep the hiss and take the body. The air over the voice was cut where it is made.
- Writing the turns into the notes. The melody belongs to the user, and generators do not change it unasked.

Consequences:

- `phones.ts` and `text.ts` now serve two instruments. A change of a rule or a length changes both, and the checksums of Vipunen catch it only there.
- The voice costs more than a vocoder: a chord of four notes with three singers takes about 70 ms of a second on the development machine.
- MIDI export carries the notes and not the glides, the turns or the words.
- The Instruments page of the site needs an entry, a picture and samples before `test/instruments-page.test.ts` passes. The owner does that separately.
- The owner approved the sound and the look from short examples and a picture. How well the words are understood in a mix, and French and German at all, are still to be judged by ear.
