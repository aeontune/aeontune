# Ilmarinen

Ilmarinen is a machine guitar: a hard, tight, distorted guitar that is played from notes, for
riffs of muted sixteenths, power chords, leads with bends and walls of open chords. In the
Kalevala, Ilmarinen is the smith who forged the Sampo. It is an instrument of its own and models
no particular guitar, amplifier or pedal.

The studio finds it through `client/engines/registry.ts`. A track whose sound is `ilmarinen`
plays through one voice object, which renders every note of the track on the audio thread.
Nothing in it is a sample or an impulse response: the strings, the pick, the amplifier and the
cabinet are computed ([ADR 0019](../../../docs/adr/0019-ilmarinen-machine-guitar.md)).

## Files

| File              | What it is                                                                         |
| ----------------- | ---------------------------------------------------------------------------------- |
| `engine.ts`       | The `InstrumentEngine`: identity, controls, programs and the mono mapping          |
| `params.ts`       | The controls, their groups and the curves from a knob position to a physical value |
| `programs.ts`     | 23 programs, written in hertz, decibels, seconds and switch names                  |
| `dsp.ts`          | The signal model: plain arithmetic that runs in the worklet and in Node            |
| `worklet.ts`      | The audio worklet processor around the model                                       |
| `node.ts`         | Loads the worklet and wraps the node as an `EngineVoice`                           |
| `offline.ts`      | Renders the model without an audio context, for tests and measurements             |
| `test-helpers.ts` | Pitch, levels, spectra and other measurements for the tests                        |
| `*.test.ts`       | Offline rendering tests of the sound and tests of the contract with the host       |

## How to write for it

The instrument reads four things from the notes of its track. None of them needs a field of its
own in the project.

- **Muted and open notes** are told apart by their length. A note that is shorter than the
  **Mute** switch says (a sixteenth note as it comes) is played with the hand on the strings: it
  is darker and falls by 10 dB in the time of the **Length** knob. A note of that length or more
  rings until it ends. Draw the muted notes of a riff short and the open ones to their full length.
  The switch can also mute nothing or everything.
- **Accents** are notes with a velocity of 110 or more, which is what the accent of a note sets.
  An accented note is louder by the **Accent** knob and is picked harder, so it also drives the
  amplifier harder.
- **Bends and slides** are notes that are connected. In Mono, a note that starts before the one
  before it ends, or right at the end of a note that has its slide set, is not picked: the string
  moves to the new pitch in the time of the **Slide** knob. A bend up and back is three notes.
- **Scrapes** are the keys below E1 (note 28), which no string of the instrument reaches. Such a
  note runs the pick along the low string for as long as it lasts. The even keys rise and the odd
  keys fall, so C1 is a scrape up and C#1 a scrape down.

**Voices** chooses between one note at a time and chords. In **Mono** a new note ends the one
before it, and the **Chord** switch can add a fifth, a fourth, an octave or a fifth and an octave
above every note, for power chords from a line of single notes. In **Chords** up to six notes
sound at once, as a guitar has six strings. Notes that start together are strummed from the
lowest up, 2 ms apart, a note on a pitch that already sounds picks that string again, and a
seventh note takes the string that has sounded the longest.

## Signal path

```
notes ─► strings (up to 6) ─┐
         pick noise ────────┼─► [wah] ─► [flanger] ─► high-pass ─► pickup ─► drive (4x)
         scrape ────────────┘                         "Tight"
     ─► note level ─► cabinet ─► [wah] ─► [flanger] ─► take
                      low cut, peak, tone, low-pass

take A ─┐
take B ─┴─► width ─► volume ─► ceiling ─► out (stereo)
(detuned, late, its own pick and cabinet)
```

**Strings.** A string is a delay line whose length is the period of its note, with three things
in its loop. A low-pass of one pole takes a little of the treble on every round, by the **Damp**
knob, so a note starts bright and turns dark as a plucked string does. An all-pass delays the
low partials a little more than the high ones, which makes the high partials run sharp, as on a
steel string, and keeps the shape of the wave moving. A gain sets how fast the note falls, by
**Sustain**; at its top the note holds for as long as it lasts. The line is read between two
samples, and the loop is tuned by the phase delay of everything in it, so the fundamental is
within two cents from D#2 to A5. A slide moves the length of the line to the new pitch.

**Pick.** A plucked string leaves the pick as a wave of two levels: one for as long as the pick
is from the bridge, the other for the rest of the period. **Position** moves the pick between
the bridge and the neck, and **Tone** in the Pick group rounds the wave. The **Pick** knob adds
the click of the pick itself, a burst of seeded noise of a few milliseconds through a band-pass.
The pickup hears the string at one place, which takes out the partials that rest there.

**Mute.** A muted note is picked with a darker wave, loses its treble fast, by **Tone** in the
Mute group, and falls by 10 dB behind the drive in the time of **Length**, 20 to 120 ms. The
drive holds the level of a string for as long as the string is over its knee, so the decay of
the string is worked out from the drive and from the pitch: the same Length is the same time at
every Drive.

**Amp.** All strings go through one amplifier, which is what makes a chord growl: the drive
makes sums and differences of everything that plays at once. **Tight** is a high-pass before the
drive, 40 to 800 Hz, that keeps the low strings from turning to mud. **Drive** is 6 to 54 dB of
gain into two stages, a soft one that leans to one side and a hard one, with filters between
them. The stages run at four times the sample rate with half-band filters around them. The level
of a note, from its velocity and its accent, is set behind the drive, so a soft note is softer
and not only cleaner.

**Cabinet.** **Low cut** is a steep high-pass at 50 to 250 Hz, **Voice** and **Presence** are a
peak of up to 12 dB at 800 Hz to 2.8 kHz, **Tone** is a gentle low-pass that makes the whole
sound darker or brighter, and **Cabinet** is the steep low-pass of a guitar speaker, 2.5 to 8
kHz. With the initial values the octave at 8 kHz is some 20 dB under the octave at 4 kHz.

**Flanger and wah.** Each is a switch with three positions: off, before the drive and after it.
Before the drive they change what the amplifier distorts, so the harmonics of the drive stay at
full strength and the movement is in their balance. After the drive they sweep the finished
sound, which is the stronger and more obvious effect. The flanger is a delay of 0.3 to 5.3 ms
that swings at 0.05 to 12 Hz, with feedback. The wah is a low-pass with a peak between 280 Hz and
2.8 kHz. **Pedal** is where it rests, **Envelope** opens it by how hard the strings are played,
which is read before the drive in both positions, and **Sweep** swings it at the **Rate**. There
is no echo in the instrument: the Delay of the channel follows it.

**Double.** **Width** adds a second take of the same notes and moves the two apart: a second
player with strings that are detuned by **Detune**, late by up to 25 ms by **Loose**, with the
pick and the pickup at other places and a cabinet that is a little different. At no width one
take plays in the middle and the instrument is mono.

**Output.** **Accent** is the level of an accented note, 0 to 12 dB, **Velocity** is how much the
velocity of the other notes changes their level, and **Volume** is the level of the program. A
ceiling rounds off peaks over 70 % of full scale, so that the peak of an effect never clips.

## Programs

| Category        | Programs                                                                         |
| --------------- | -------------------------------------------------------------------------------- |
| Riff            | Tight riff, Dark chug, Heavy double, Machine chug, Bright crunch, Narrow band    |
| Power chord     | Power fifths, Heavy fifths, Low fourths, Octave riff                             |
| Lead            | Singing lead, Slow bends, Octave lead, Wah lead                                  |
| Chords          | Open chords, Crunch chords, Dark wall                                            |
| Flanger and wah | Flanger wall, Jet wall, Swirling drive, Auto-wah wall, Talking chords, Wah riff  |

A new track plays Tight riff: a dark body with a clear pick, muted notes under a sixteenth and
two takes at half width. The Riff and Power chord programs are in Mono with mutes, the Lead
programs are in Mono without mutes and with slides, and the Chords programs play six strings.
The programs are levelled so that the loudest tenth of a second of a riff is as loud in each.

## Rendering

The model is seeded and has no state outside itself, so the same notes give the same samples in
playback, in a loop, after a seek and in a saved WAV file, at any block size. Blocks end on a
grid of 32 samples and at every note. The node answers the `sync` of a WAV save
([WAV export](../../../docs/WAV_EXPORT.md)), so a save waits until the audio thread has its
notes. A track costs about 0.6 % of one core for one take and 1.2 % for chords of six strings
on two takes, measured in Node.

## Limits

- A bend goes from one note to another, so it is a semitone or more. There is no vibrato and no
  bend of less than a semitone. Both would be an automation lane, which is not built. The only lane
  of a control is `ilmarinen.tone`
  ([ADR 0025](../../../docs/adr/0025-lanes-for-controls-of-an-instrument.md)).
- A note that a loop, the end of a clip or a seek cuts to less than the Mute length is played
  muted, because its length is all that the instrument knows of it.
- A muted note is not slid from, and a slide does not cross from one string of a chord to
  another: slides are for Mono.
- The tempo of the Mute switch is the tempo at which the voice was made.
- The strings do not ring in sympathy, there are no harmonics, no feedback of the amplifier and
  no tremolo arm.
- The sound is measured against the figures of [issue 151](https://github.com/aeontune/aeontune/issues/151)
  and has been approved by ear from the first renders of the prototype. The programs have not
  been heard one by one.

## In Rust

The studio bundles the signal model in Rust ([`native/crates/ilmarinen`](../../../native/crates/ilmarinen), [ADR 0035](../../../docs/adr/0035-rust-instrument-cores.md)) as WebAssembly. In 92 renders, which are the phrase of `parity.test.ts` with every program at two pitches and two rates, it differs from TypeScript by less than −160 dBFS. It takes 74 % of the time in Node.
