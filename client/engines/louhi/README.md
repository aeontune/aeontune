# Louhi

Louhi is an organ with drawbars, a percussion of its own and a speaker that turns, for organ
basses, stabs, chords and techno arpeggios ([#218](https://github.com/aeontune/aeontune/issues/218)).
In the Kalevala, Louhi is the mistress of the North. It models no particular organ, and nothing in
it is a sample.

This is the sound model alone. The folder has no `engine.ts` yet, so the studio does not list it.

| File              | What it is                                                                         |
| ----------------- | ---------------------------------------------------------------------------------- |
| `params.ts`       | The controls, their groups and the curves from a knob position to a physical value |
| `programs.ts`     | 8 programs, written in drawbar steps or decibels, hertz, seconds and switch names  |
| `dsp.ts`          | The signal model: plain arithmetic that runs in Node, and later in the worklet     |
| `offline.ts`      | Renders the model without an audio context, for tests and measurements             |
| `test-helpers.ts` | Levels, spectra and other measurements for the tests                               |

## Signal path

```
drawbars    9 sines ─ envelope ──────┐
percussion  a tone with overtones ───┼─ drive (4x) ─ filter ─┬─ below 200 Hz ─────────┬─ volume
click       a tick of noise ─────────┘                       └─ rotary or chorus (L/R) ┘
```

**Drawbars.** 16′ to 1′, 3 dB for each of the 8 steps. The 8′ sounds at the pitch of the key, and the
16′ an octave below it. Tones below B0 or above A#8 sound an octave nearer.

**Percussion.** It strikes the tone of the 8′, 5⅓′, 4′ or 2⅔′ and falls to a tenth in **Decay**.
**Strike** goes from a pure tone to a strike that is all overtones, which fall faster the higher
they are. It plays on every note, or only on the first of connected notes. The plan named the
second and the third harmonic. The other two tones are there because the strike of an organ bass can
be the overtones of its 5⅓′, which neither of those gives.

**Poly and Mono.** In Poly the keys share one set of tempered tones that run on, so a tone that two
keys have in common never cancels. In Mono a note starts its tones anew as exact harmonics, so every
note of a bass line hits alike, and a connected note slides without a new percussion. The 16′
and the 8′ of a bass do not follow the velocity.

**Filter.** A low-pass of 12 dB an octave with resonance, for the whole instrument. Every key that is
struck opens it anew by **Env**, and it closes in **Env decay**. The plan has no envelope for the level.
**Fade** and **Hold** were added, for stabs whose held tone dies away.

**Movement.** What lies below 200 Hz stays in the middle. A horn and a drum turn with the rest and take
their time to get to another speed, or a chorus takes their place.

## Levels

The basses measure −21 LUFS on one line. One note of the others at full velocity peaks at −12 dBFS
or lower, and a chord of four notes at −3.4 dBFS or lower.

## Cost

With 16 held notes the programs take 19 to 21 ms for a second of sound on the Mac that they were made
on, and the slowest program of the General MIDI set takes 19 ms. With every drawbar out, a percussion
that does not end, drive and the rotary it is 35 ms.
