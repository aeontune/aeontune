# ADR 0027: Ukko gets a steady filter and wobble patterns that follow the bars

Status: accepted, 2026-12-31 ([#191](https://github.com/aeontune/aeontune/issues/191)). The owner has approved the sounds from a listening file.

Context: a wobble bass on Ukko was hard to get to sound good, and turning its filter made the level jump. Measurements on low notes found three causes. The filter turns the phase of the oscillators, so that they cancel the sub when it closes near the note: the level fell by up to 25 dB. Resonance is linear and lifted a harmonic by 22 dB, up to full scale. The sub went through the distortion with the rest, so every opening of the filter pushed it down. With an LFO on sixteenths the fundamental swung by 10 to 44 dB. A wobble also had one rate and one depth, so its openings were all alike. Songs are saved with these programs and have to keep their sound.

Decision:

- **The new filter is a mode.** `fMode` is Classic by default, and Classic runs the code from before. A test compares all 47 older programs with fingerprints of version 0.1.102.
- **In the Steady mode the sub is a layer of its own.** It goes around the filter, the distortion and LFO 1, and a high-pass behind the distortion takes the lows of the oscillators out of its way. Damping that grows with the level limits resonance, and a swing that would leave the range is moved into it.
- **Wobble patterns belong to LFO 1**, as a switch with seven patterns in `motion.ts`. They change the rate, depth and middle of the LFO from step to step.
- **A pattern follows the bars of the song.** An engine did not know where in the song a note is, only its time on the audio clock. `EngineNote` has a new optional field, `beat`, which the transport fills in. A pattern that starts with the note would sound different after a seek and would start again on every note of an arpeggio.
- **Arpeggios are both in the engine and in notes.** Ukko returns an `arpeggio` as Otava and Kullervo do, which gives programs that are ready to play from a held chord. The host plays every step alike, so the changes of rate and depth come from the wobble pattern under it. A line with its own rhythm is written as notes, and the new Velocity control of the filter gives each note an opening of its own.

Alternatives that were not taken:

- Correcting the filter for every program. It would change saved songs.
- An arpeggiator with a velocity and a length for each step in `shared/articulation.ts`. The other engines share it, and the pattern of the LFO does the same without it.
- Patterns that the user draws. It needs a list of values in the patch, which holds single numbers, and an editor in the panel.
- Patterns that start with the note, like the Ramp. They need no new field, but fail on a seek and on short notes.

Consequences:

- Ukko has 72 controls, seven more than before. Patches without them play as they did.
- Other engines can use `beat` for movement that follows the bars. They ignore it today.
- The Cutoff knob shows its own value, which near the end of its range is higher than what the Steady filter does.
- Steady without a sub keeps the lows of the oscillators, and with one the Sub control sets the weight of the bass.
- An arpeggio is played by the host, so MIDI export has the held chord, as with the other arpeggiators.
