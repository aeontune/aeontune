# ADR 0023: The kick and the snare of every drum machine have controls, and a recorded drum is taken apart for them

Status: implemented for [#178](https://github.com/aeontune/aeontune/issues/178), 2026-12-31. The owner approved the sound of the prototype, the look of the panel and the TR-909 snare, whose stroke was corrected after the prototype. [ADR 0033](0033-hi-hat-controls-and-noise-hats.md) gives the hi-hats controls by the same mechanism.

Names have changed since: TR-808 is Tuoni and TR-909 is Kaleva ([ADR 0034](0034-names-apart-from-ids.md)).

Context: a drum machine of the studio had a level for each sound and nothing else. A kick that was too short, too light or at the wrong pitch could only be mended with more drum tracks on top of each other. Converted songs needed two to four. Six kits are synthesised in code and can be rendered with other values. The TR-808 and the TR-909 are recordings, one for each sound.

Decision:

- **The kick of every kit has Tune, Length, Body and Fall, and there is no new kit.** Tune, Length and Body were asked for. Fall, the time in which the pitch comes down, was added because a kick that falls slowly from 100 to 50 Hz cannot be made with the other three.
- **The snare has Tune and Length** by the same mechanism, which gives it a long tail of noise. Body and Fall say little on a snare.
- **The settings are musical amounts:** semitones (-12 to 12), decibels (-12 to 12) and factors (0.25 to 4). A file then says what it means, and the knobs can change without it.
- **A shape makes a new one-shot, and playback stays as it is.** `shapeSample` gives a buffer for the settings of the track, so playback, audition, the song preview and a saved file have one way to it. A drum without a turned control plays the buffer of the kit itself, so a project from before gives the same file, byte for byte.
- **A recorded drum is taken apart into a tone and a rest.** The tone is a fundamental with overtones along a phase that was read from the file once. It is played again with another pitch, length and fall, and the click and the noise are added as they were recorded.
- **One optional field, `drumShapes`, and the schema version stays 2**, as with `drumLevels`. A project without it means what it meant, so there is nothing to migrate. Only the sounds and the controls that exist are accepted. A control at its middle is not stored.

Alternatives that were not taken:

- **A new kit for designed kicks.** Measured against layered kicks, a model of such a kit was 3.4 dB away on average and one TR-909 with these controls 4.0 dB, although the kit had more to set, drive included. It can still be made, and would have the same controls.
- **Playing the recording faster or slower.** It is simple, but pitch and length move together and the click becomes dull or thin.
- **Filters and envelopes on the recording.** They cannot make a sound longer than it is or change how its pitch falls.
- **A phase vocoder or grains for the whole kick.** Both smear the attack and beat against a tone of 50 Hz. Grains are used where there is only noise, in the snare.
- **Drive in the kit.** The channel has Overdrive.

Consequences:

- One track is closer to a layered kick than before, not the same: 4.0 dB away on average in place of 6.8 dB, and in some cases the controls bring little. Existing projects are not changed.
- The click and the noise of a recorded drum are not tuned. At large amounts of Tune the click can seem to stand apart from the tone.
- A hit does not cut the last one of the same drum, so long kicks overlap and grow louder at a fast tempo.
- The noise of a lengthened recorded snare is put together from short pieces of itself.
- The phase of each recording is in the code. A new recording needs a new one.
- A version of the app from before this change opens such a project and drops the settings without a word, because validation leaves out fields that it does not know.
- `npm run match` tries the settings on the four closest kits and lists them, so a match of a kick takes about five seconds.
