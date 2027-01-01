# Turso

Turso is a rhythm bass: a sub, a body and an attack in one instrument, for lines that live by
their short and long notes, ghosts, accents and slides. In the Kalevala, Turso is the giant who
rises from the sea. It is an instrument of its own and models no particular synthesizer.

The studio finds it through `client/engines/registry.ts`. A track whose sound is `turso` plays
through one voice object, which renders every note of the track on the audio thread. Everything
is computed and nothing in it is a sample.

## Files

| File              | What it is                                                                         |
| ----------------- | ---------------------------------------------------------------------------------- |
| `engine.ts`       | The `InstrumentEngine`: identity, controls, programs and lanes                     |
| `params.ts`       | The controls, their groups and the curves from a knob position to a physical value |
| `programs.ts`     | 20 programs, written in hertz, decibels, seconds and switch names                  |
| `dsp.ts`          | The signal model: plain arithmetic that runs in the worklet and in Node            |
| `worklet.ts`      | The audio worklet processor around the model, with a parameter for each lane       |
| `node.ts`         | Loads the worklet and wraps the node as an `EngineVoice`                           |
| `offline.ts`      | Renders the model without an audio context, for tests and measurements             |
| `test-helpers.ts` | Levels, spectra and other measurements for the tests                               |
| `*.test.ts`       | Offline rendering tests of the sound and tests of the contract with the host       |

## How to write for it

The playing is read from the notes of the track, and no note needs a field of its own for it.

- **Length** is the damping. A note that is shorter than the **Mute** switch says, a thirty-second
  as it comes, is damped: the shorter it is, the more. **Mute time** is how fast such a note falls.
  A longer note rings by the Envelope controls until it ends.
- **Velocity** opens the filter as well as the level, by **Vel tone** and **Vel level**. The knobs
  stand as they are at a velocity of 96, which is a plain note of the step editor.
- **Ghost notes** have a velocity of 40 or less. They are soft, dark and short, and most of what is
  left is the attack. Between 40 and 58 a note is a ghost in part. **Ghosts** is how much of this
  happens.
- **Accents** have a velocity of 110 or more, which is what the accent of a note sets. **Accent**
  opens the filter, shortens its envelope and raises the body and the attack. Accents that follow
  each other closely open it further each time, by **Build-up**, and it cools in between.
- **Slides** are notes that overlap, or that follow a note with its slide set. The pitch moves in the
  time of the **Slide** knob, without a new attack. An accent that is slid to opens the filter again.

It always plays one note at a time. The step editor of the studio has all of it: accent, ghost,
slide, octave and up to four repeats within a step.

## Signal path

```
sub     sine ─────────────────────────────────────────────── gate ─┐
body    2 oscillators ─ ladder ─ level ─ drive (all 4x) ─ low cut ─┼─ width ─ volume ─ out
attack  knock, pick, slap or blip ─────────────────────────────────┘
```

**Sub.** A sine that starts at zero with every note. Its level does not follow the velocity, so the
floor of the line stays even under ghosts and accents. **Octave** plays it as written, an octave
down, or **Steady**, which keeps it between E1 and D#2 wherever the line goes. **Warmth** adds a
third harmonic for small speakers. **Hold** at its top keeps the sub up for as long as the note
lasts, and lower it falls with the body. **Feel** lets the sub follow the playing after all.

**Body.** Two oscillators with a saw, a pulse, a triangle or one of two FM waves, and **Shape** for
what the wave has to turn. **Second** is the level of the second one, at the **Interval** and
**Detune**. Low cut takes the body out of the way of the sub.

**Attack.** A knock is a sine that falls to its **Tone**, a pick is a band of seeded noise, a slap
adds the ring of a string that strikes the frets, and a blip is a short square two octaves above
the note. It is as loud as the playing says and does not pass the filter or the drive.

**Filter.** A ladder of four poles with 12 or 24 dB an octave. **Env mod** is how far its envelope
opens it on every note, up to 6 octaves, and **Decay** how fast it closes. **Cutoff** has the scale
of the channel filter, 80 Hz to 20 kHz.

**Drive.** Up to 42 dB into a warm, a hard or a folding stage, at four times the sample rate. Half of
what the playing does to the level comes before it and half after it, so a louder note is both
dirtier and louder. A plain note keeps its level as the drive is turned up.

**Wobble** swings the filter in time with the tempo and starts anew with every note. **Width** spreads
the body and leaves the sub and the attack in the middle. In mono the sides cancel to nothing.

## Automation

The lanes `cutoff`, `resonance`, `envMod`, `decay` and `accent` of a track turn the knobs of those
names in the instrument, as they do on the TB-303
([ADR 0021](../../../docs/adr/0021-lanes-of-an-instrument-filter.md)). The voice gives an audio
parameter for each. A knob without points keeps the value of the panel, and the filter of the channel
has lanes of its own, `channel.cutoff` and `channel.resonance`
([ADR 0032](../../../docs/adr/0032-held-points-and-lanes-of-the-channel-filter.md)).

The level of the sub, and the depth and the rate of the wobble, have the lanes `turso.sub`,
`turso.wobble` and `turso.wobbleRate`
([ADR 0025](../../../docs/adr/0025-lanes-for-controls-of-an-instrument.md)), with the values of the
controls. The rate moves in steps. In a held note the phase of the wobble goes on when the rate
changes, and a note that starts on the change has the new rate from its first sample.

## Programs

| Category  | Programs                                            |
| --------- | --------------------------------------------------- |
| Rolling   | Rolling tide, Undertow, Long swell, Acid current    |
| Offbeat   | Offbeat buoy, Wooden pier, Octave gull              |
| Plucked   | Plucked line, Taut net, Drip                        |
| Funk      | Slapping waves, Quack, Finger bass                  |
| Distorted | Grinding ice, Folding hull, Iron chain, Growler     |
| Deep      | Deep calm, Sea floor, Sounding line                 |

A new track plays Rolling tide. All programs measure −21 LUFS on the same line, to within 0.2 dB.

## Rendering

The model is seeded and has no state outside itself, so the same notes give the same samples in
playback and in a saved WAV file, at any block size. A track costs about 1 % of one core, measured
in Node.

## Limits

- A note that a loop, the end of a clip or a seek cuts short is damped, because its length is all
  that the instrument knows of it.
- After a seek into a row of accents the build-up starts from the beginning.
- The tempo of the Mute switch and of the wobble is the tempo at which the voice was made.
- The levels of the body and the attack, the drive and the other controls have no lanes.
- The owner has approved the sound from renders of the prototype. The programs have since been
  levelled against each other and have not been heard one by one in the studio.
