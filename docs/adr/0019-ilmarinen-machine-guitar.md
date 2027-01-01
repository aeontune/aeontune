# ADR 0019: Ilmarinen reads mutes, bends and scrapes from notes as they are

Status: proposed, 2026-12-30 ([#151](https://github.com/aeontune/aeontune/issues/151)).

Names have changed since: TB-303 is Hiisi ([ADR 0034](0034-names-apart-from-ids.md)).

Context: a distorted rhythm guitar cannot be played by the synth engines, and the General MIDI guitar only approximates one. Such a part is more than pitches: the same riff has muted notes and open ones, accents, bends, scrapes of the pick and, in places, open chords of six strings through one amplifier, often through a flanger or a wah. A note of a project has a pitch, a velocity, a start, a length, an accent and a slide ([project model](../PROJECT_MODEL.md)). An engine is a folder of its own that the studio finds ([ADR 0008](0008-instrument-engines.md)), and its sound passes through the filter, the inserts and the fader of its channel. The channel has a Delay, an Overdrive, a Reverb and a Compressor, and no flanger or wah.

Decision:

- **Ilmarinen is a synthesised guitar, not a sampled one.** A string is a delay line with a loop filter, the pick is a wave of two levels and a burst of seeded noise, and the amplifier and the cabinet are a waveshaper between filters. No recording of a guitar is in the repository or in the build, and the same notes give the same samples every time.
- **A muted note is a short note.** A note that is shorter than the Mute switch of the instrument says, a sixteenth note as it comes, is played with the hand on the strings. A longer one rings open. The project model does not change, MIDI export carries the difference as note lengths, and a part that is drawn or imported with its real lengths plays right without any marking.
- **An accent is a velocity of 110 or more,** as on the TB-303. The accent of a note sets 115.
- **A bend is two connected notes.** In Mono the host already ends a note where the next one starts and tells the engine which pitch a connected note comes from ([ADR 0008](0008-instrument-engines.md)). The string then moves to the new pitch without a pick. This was tried first, as the smallest change, and it covers bends and releases of a semitone or more, hammer-ons and slides.
- **A scrape is a key below E1,** which no string of the instrument reaches. It lasts as long as its note, and even keys rise while odd keys fall. It is an articulation inside every program and not a program of its own, so a scrape sits in the same pattern as the riff around it.
- **Chords go through one drive.** Up to six strings sound at once and share the amplifier, because the drive of a chord is not the sum of the drives of its notes. Mono with an added fifth, fourth or octave stays for power chords from a line of single notes.
- **The flanger and the wah stay inside the instrument, each with a switch for before or after the drive.** Before the drive is a place that a channel effect cannot reach: the inserts of a channel hear the instrument behind its amplifier and its cabinet. The wah also follows how hard the strings are played, which is known before the drive only. After the drive they do what a channel effect would do, and they are kept there too, so that one switch compares the two places and a program carries its whole sound.
- **There is no echo in the instrument.** The Delay of the channel follows it.
- **The schema version and the API stay as they are.** The instrument adds a preset ID, `ilmarinen`, and a patch of its own controls, as every engine does.

Alternatives that were not taken:

- A `mute` flag on a note, beside `slide` and `accent`. It would say exactly what is meant and survive a note that a loop cuts short. It would also change the project model, the note editors, the AI edit contract and the MIDI export for one instrument, and a part that is converted from a recording arrives as lengths anyway. It can be added later without breaking the rule of lengths, as an override.
- Mutes by velocity or by a range of keys. Velocity is taken by accents and level, and key switches would put notes that make no sound among the notes of a riff.
- A `bend` automation lane, like `cutoff`. It is the way to vibrato and to bends of less than a semitone, and it is the proposal if those are needed. It is not built, because connected notes cover the parts that the instrument was made for.
- A scrape program, with the scrape on its own track. Two tracks would then have to share one amplifier to sound like one guitar.
- A flanger and an auto-wah as channel effects only. Every instrument would get them, which is worth an issue of its own, but the place before the drive would be lost.
- Samples of a guitar. They would need a licence, weigh megabytes, and repeat the same pick on every note.

Consequences:

- A note that a loop, the end of a clip or a seek cuts to less than the Mute length is played muted. A long note that starts in the middle after a seek is picked again, as with every engine.
- A track of single notes that should ring must have notes of a sixteenth or longer, or the Mute switch at a shorter length or off. The step editor of mono tracks writes notes of about half a step, which are muted at the initial setting.
- Vibrato and small bends are not possible until a bend lane exists.
- A scrape shows in exported MIDI as a note in the lowest octaves, which another player may sound as a very low note.
- If the channel gets a flanger or an auto-wah later, the after-drive positions of the instrument overlap them. They stay for the programs that use them.
- The sound was approved by ear from renders of the prototype. Its figures are tested: tuning, the fall of a muted note, the attack, accents, the tilt of the cabinet, slides, chords, scrapes and both places of both effects.
