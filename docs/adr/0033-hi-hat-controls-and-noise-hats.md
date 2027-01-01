# ADR 0033: The hi-hats of every drum machine have Tune, Length and Tone, and noise hats get a kit of their own

Status: implemented for [#208](https://github.com/aeontune/aeontune/issues/208) and [#213](https://github.com/aeontune/aeontune/issues/213), 2027-01-01. Checked by measurement only. The owner chose the name Kohina for the kit. The sound waits for the owner.

Names have changed since: TR-808 is Tuoni, TR-909 is Kaleva and TR-606 is Sampsa ([ADR 0034](0034-names-apart-from-ids.md)).

Context: [ADR 0023](0023-kick-and-snare-controls.md) gave the kick and the snare controls and left the hats with a level. Converted songs ([#137](https://github.com/aeontune/aeontune/issues/137)) kept running into that. Hats were too short or too long, and most often too dark, by 4 to 11 dB. Some songs have hats that are noise with a body from 300 Hz up and an end that is cut. The hats of the kits are filtered to their top and fade, so no setting reaches that sound. Two kits are recordings, which have an end.

Decision:

- **The closed hat (`42`) and the open hat (`46`) have `tune`, `length` and `tone`** in every kit, as sounds of `drumShapes`. The pedal hat (`44`) plays the closed one and follows it. A hat without a turned control plays the very buffer that it played before. A closed hat cuts an open one of its track as before, however long that is.
- **Tone belongs to the hat and not to the equalizer of the channel.** The channel colors the whole drum machine, so a shelf that mends a dark hat also lifts the snare, the clap and the click of the kick. Without Tone the way out is a second drum track, which the controls are there to save. Tone is a high shelf at 8 kHz, from -12 to 12 dB. The sound keeps its energy, so Tone moves the color and the volume knob the level.
- **A synthesised hat is rendered anew** with other frequencies and times. The Chip kit has noise pitches that are an octave apart, so Tune runs the clock of the chip faster or slower, and its Length moves in whole frames.
- **A recorded hat is taken apart into a texture and a level over time.** The texture is the recording at an even level. The level is stretched, and the texture is read at another speed for Tune. Where the texture is too short, it goes on as pieces of itself of 24 ms, each from a place up to 40 ms away and some of them upside down. The first 12 ms stay whole.
- **Length of a recorded hat has the whole range, 25 to 400 %.** The limit was to be where a loop is heard, which was measured as the likeness of 30 ms of the sound to what follows within 100 ms, where a loop gives 1. The recordings have 0.20 to 0.47 and the hats at 400 % at most 0.57. Pieces of 60 ms gave 0.8 and pieces that were fitted to each other 1.0, so these were dropped. The open hat of the TR-808 reaches 1.5 s and that of the TR-909 2.4 s. Beyond 100 % the sound is a texture made of the recording and no longer hat.
- **Noise hats are a new kit, Kohina (`kohina`)**, between Hex and GM. The name is Finnish for noise. Its hats are white noise from 300 Hz to 15 kHz that falls by 6 dB and is then cut in 1.5 ms, after 40 ms (closed) and 200 ms (open). Hats have to sit on 42 and 46 to cut each other, to be written by the generators and to keep their meaning in a MIDI file, and the sounds of an existing kit cannot be replaced without changing saved songs. Kick, snare and crash are those of the TR-606 and the clap that of the Hex, so that a beat can start in the kit.
- **The schema version stays 2.** `drumShapes` is the same optional field with more keys, and a kit is an ID. There is nothing to migrate.

Alternatives that were not taken:

- **Noise hats on free pitches of an existing kit.** They would not cut the other hats, and MIDI gives these pitches another meaning.
- **A noise instrument on a melodic track.** It would be the more general tool, but a hat belongs in the step sequencer.
- **Only the equalizer of the channel**, for the reason above.
- **Repeating the end of a recorded hat.** It is a loop, and it was measured as one.
- **Controls for clap and cymbals.** The synthesised ones would be easy. A recorded clap is several strokes that the same method would smear, and a cymbal is long enough to need measurements of its own. They are left for later.

Consequences:

- A version of the app from before this change refuses a project with a turned hat, because its validation knows only the kick and the snare. It plays the TR-808 in place of the kit `kohina`.
- The ID `kohina` is saved in projects. It stays once the kit is released.
- A recorded hat that is longer or tuned costs up to about 70 ms the first time (TR-909 open hat an octave down), otherwise at most about 20 ms. Playback renders the shapes of a project before it starts.
- `npm run match` tries the controls on hats too. It compares hats that sound alone from 300 Hz up instead of 3 kHz, so that a noise hat shows its body.
- Tone of a strongly darkened hat raises what is left below 8 kHz, because the energy stays.
