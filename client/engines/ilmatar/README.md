# Ilmatar

Ilmatar is a voice that hums and sings the words of its notes. In the Kalevala, Ilmatar is the
maiden of the air, who came down to the sea and shaped the world. Vipunen speaks like a machine
through a vocoder, and Ilmatar sings: it has vocal folds, a mouth, a nose, breath and one line of
pitch from note to note, in the manner of vocals that are tuned hard in a studio. It imitates no
singer. Everything is signal code: there are no samples, no recordings, no trained model and no
service.

It was made for [#180](https://github.com/aeontune/aeontune/issues/180), and
[ADR 0022](../../../docs/adr/0022-ilmatar-singing-voice.md) has the decisions.

The studio finds it through `client/engines/registry.ts`. A track whose sound is `ilmatar` plays
through one voice object, which renders every note of the track on the audio thread.

## Files

| File          | What it is                                                                      |
| ------------- | ------------------------------------------------------------------------------- |
| `engine.ts`   | The `InstrumentEngine`: identity, controls, programs and the splitting of words |
| `params.ts`   | The controls, their groups and the curves from a knob position to a real value  |
| `programs.ts` | 24 programs                                                                     |
| `glottis.ts`  | The sound of the vocal folds as wavetables, by tension and by pitch             |
| `mouth.ts`    | What the mouth, the nose and the air do in each sound of a word                 |
| `tract.ts`    | The mouth and the nose as resonators                                            |
| `dsp.ts`      | The singers: pitch, strength, breath, consonants, and notes in lines            |
| `worklet.ts`  | The audio worklet processor around the model                                    |
| `node.ts`     | Loads the worklet and wraps the node as an `EngineVoice`                        |
| `offline.ts`  | Renders the model without an audio context, for tests and measurements          |
| `*.test.ts`   | Tests of the pitch, the sound, the clock and the panel                          |

## Words

The words belong to the notes ([ADR 0013](../../../docs/adr/0013-words-on-notes.md)), and the piano
roll has its **Words** line for Ilmatar as for Vipunen. The spelling rules, the syllables, the
sounds and their timing are the code of Vipunen (`text.ts` and `phones.ts`), so both say a word the
same way, in English, Finnish, French and German. [Its README](../vipunen/README.md#words-on-notes)
describes them. What differs is this:

- **The consonants of a note come before its beat**, as a singer places them, and the vowel starts
  on it. They take at most 55% of the note before.
- A note without words carries on the vowel before it. A track without any words sings what the
  **Sound** switch says: Mm, Ooh, Aah, Oh, Eh or Ee. Mm is a hum.
- English and German breathe longer after P, T and K. The Finnish L is clear, and the Finnish V has
  no hiss.

## Notes

- Notes that follow each other are **one voice**. A gap of up to 80 ms is sung through, and a longer
  one ends the phrase. After a rest the voice may breathe in, as far as **Inhale** says.
- Notes that sound together are **several voices**, up to six, and each goes to the nearest note of
  the next chord. **Voices** gives every note one to four singers of slightly different size, pitch
  and timing, and **Spread** places them to the sides.
- The velocity of a note sets its loudness and the tension of the voice.

## Signal path

```text
notes and words -> pitch line, strength, postures of the mouth
vocal folds + breath -> treble -> mouth (8 formants) + nose (6 formants and a zero)
                                  + noise of the consonants
singers -> compressor -> level -> soft limit
```

**The vocal folds** are the model of Liljencrants and Fant with the one number Rd for the tension.
Ten shapes are kept as tables with fewer harmonics for higher notes. The folds close more sharply
than in speech, because a sung voice on a record is far brighter. Two lifts of the treble, at 2.6
and 5 kHz, give back what the folds and eight formants lose above them. No two periods have the
same length or strength.

**The mouth** has three formants that the sounds move and five above them that stay. It takes time
to move, and the consonants lean towards the vowel beside them. The first formant follows a pitch
that is higher than it. **The nose** has six formants of its own and one frequency that the closed
mouth takes out, which is what tells an M from an N and an NG.

**The pitch** is a mass on a spring that is pulled to the note. **Hard tune** sets how hard: from
5 ms from note to note at full, where the voice stands on its notes like steps, to 140 ms and a
little overshoot at 0. It also flattens the vibrato and the drift. The vibrato starts after 0.28 s
of a held note and widens.

**Color** makes a held note live. Every note gets its own curve of strength: it swells, falls or
does both, and its loudness, its tension, the opening of the mouth and the treble follow the same
curve. Notes after a rest, leaps up and long notes are often reached from below, which full Hard tune
turns into a quick step. **Turns** lets some notes of more than 0.9 s visit a neighbouring pitch
for 130 ms, and only one that the line has sung already. Those visits are not in the notes, so 0
leaves the melody as it is written. All of this is chosen by seeded numbers: the same notes give the
same samples every time.

**Breath** adds air to the voice. The part of it over 8 kHz is kept to a trace: the voice itself
ends there, so nothing covers the air and it is heard as hiss. A high-pass filter on the voice would
not help, since it lets the hiss through and takes the body.

## Controls

21 controls in five groups, in panel order.

| Group | Controls                                                                                 |
| ----- | ---------------------------------------------------------------------------------------- |
| Words | Language, Sound (without words), Speed of the consonants (×0.5 to ×2), Sibilance         |
| Pitch | Hard tune (5 to 140 ms from note to note), Vibrato, Turns, Octave (±2)                    |
| Voice | Size of the head (−6 to +8 semitones), Color, Tension, Breath, Inhale, Nose, Bright      |
| Choir | Voices (1 to 4 for each note), Spread                                                    |
| Amp   | Attack (8 to 480 ms), Release (30 ms to 1.2 s), Compress, Level (dB)                     |

Size, Tension, Breath and Bright have lanes: `ilmatar.size`, `ilmatar.tension`, `ilmatar.breath` and
`ilmatar.bright`, with the values of the controls
([ADR 0025](../../../docs/adr/0025-lanes-for-controls-of-an-instrument.md)). They move within a held
note. The level of a note is worked out from its vowel and these controls when it starts, and it
follows the lanes after that, so a voice that gets brighter does not get much louder. The first
consonant starts before the beat: put a step into the rest before a phrase and not on its first note.

## Programs

24 programs. They set who sings and how, and not what. Every one sings its notes as they are
written: give a low voice low notes and a high voice high ones.

- **Lead** (5): Studio voice, the sound of a new track, High and Deep studio voice, with half of
  Hard tune, and Free voice and High free voice, without it
- **Hard tune** (4): Hard tune, High hard tune, Deep hard tune, and Turning tune, whose long notes
  visit their neighbours
- **Soft** (3): Soft voice, High soft voice, Deep soft voice
- **Hum** (4): Humming, High humming, Deep humming, Tuned humming
- **Vowel** (3): Ooh, Aah, Tuned oh
- **Choir** (5): Backing choir, High choir, Deep choir, Humming choir, Tuned doubles

## Measured

On offline renders at 48 kHz:

- From one note to the next it takes about 5 ms at full Hard tune, 30 to 65 ms at half and 95 ms at 0, and a
  held note strays by about 5, 25 and 50 cents, its vibrato included.
- The brightness of a held hum moves over 7 dB at full Hard tune and its level over 3 dB. Without
  Color it was 0.8 and 1.9 dB, which sounded like one fixed tone.
- The noise over 8 kHz is about 60 dB under a held "aah" at a Breath of 30%, and about 50 dB at
  55%. A test keeps it under the voice by 50 dB in every program.
- Every program peaks between −3 and −20 dBFS on a chord of three notes.
- One voice costs 7 ms for a second of sound in Node on the development machine, six voices 36 ms
  and four notes with three singers each 70 ms.
- The output is the same on every render, in blocks of 128 and of 37 frames, and for notes that
  arrive while it sings. In Chromium the worklet gives the samples of the Node render.
- The frames of `phones.ts` now name their sound. Vipunen gives exactly the samples it gave before
  that: 19 programs in four languages, 51.7 million samples.

## Not measured, not done

- The owner approved the sound and the look, from three rounds of short examples in English and
  Finnish. The programs have not been heard one by one.
- How well the words are understood has not been tested. Nobody has heard French or German.
- What the rules of Vipunen get wrong in a word, they get wrong here.
- Long consonants are not sung on a pitch of their own, and there is no growl, falsetto or whisper.
- The vibrato and the strength of a note follow the controls and chance. They cannot be drawn.
- Checked in Chromium only.
