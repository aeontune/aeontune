# Vipunen

Vipunen is a machine voice that speaks and sings the words of its notes through a channel
vocoder. In the Kalevala, Antero Vipunen is the giant who knows every word, and Väinämöinen goes
to him for the ones he lacks. It is an instrument of its own and models no particular hardware.
Everything is signal code: there are no samples, no recordings and no service.

This is a spike ([#124](https://github.com/aeontune/aeontune/issues/124)). The sound has been
measured on offline renders and **nobody has listened to it yet**. The formant values and the
letter-to-sound rules are starting values written by hand.

The studio finds it through `client/engines/registry.ts`. A track whose sound is `vipunen` plays
through one voice object, which renders every note of the track on the audio thread.

## Files

| File          | What it is                                                                        |
| ------------- | --------------------------------------------------------------------------------- |
| `engine.ts`   | The `InstrumentEngine`: identity, controls, programs and the splitting of words   |
| `params.ts`   | The controls, their groups and the curves from a knob position to a real value    |
| `programs.ts` | 9 programs                                                                        |
| `english.ts`  | English spelling to sounds: letter-to-sound rules and a list of common words      |
| `text.ts`     | Finnish spelling to sounds, syllables, and the sounds that a note says            |
| `phones.ts`   | The sounds as frames of a formant synthesiser, and their timing on a note         |
| `dsp.ts`      | The signal model: plain arithmetic that runs in the worklet and in Node           |
| `worklet.ts`  | The audio worklet processor around the model                                      |
| `node.ts`     | Loads the worklet and wraps the node as an `EngineVoice`                          |
| `offline.ts`  | Renders the model without an audio context, for tests and measurements            |
| `*.test.ts`   | Tests of the text rules, the mouth, the sound and the contract with the host      |

## Words on notes

The words belong to the notes, as in a vocal editor, and not to the instrument
([ADR 0013](../../../docs/adr/0013-words-on-notes.md)). A note can carry a `lyric`: a syllable,
a word or several words. Notes that start together are one onset and say one piece.

- A piece that ends in a hyphen is part of a word that the next note with words carries on. The
  host hands a note its piece with the whole word (`{ word: 'ma-chine', part: 1 }`), because
  "chine" alone is not the end of "machine".
- The note **holds the last vowel of its piece** until the consonants after it have just enough
  time to end with the note. A note that is too short for its sounds hurries them, down to 40%
  of their length, and what is left runs past the end of the note into the release.
- A note **without words carries on the vowel** of the piece before it, at its own pitch. A track
  without any words sings "ah".
- **Several words on one note** are spoken at the speed of the Speed control, and the last vowel
  is held. A comma is a pause of 150 ms and a full stop one of 300 ms. This is how the machine
  says a sentence on one long note.

The piano roll has a **Words** line for a track that plays Vipunen. `lyrics.split` of the engine
turns the line into one piece for each onset: a word falls into its syllables, hyphens that the
writer put in a word are kept, `_` leaves an onset without words and `+` keeps words on one
onset. The last onset takes every piece that is left.

### From spelling to sounds

**English** (`english.ts`) uses letter-to-sound rules in the form of the rules of the Naval
Research Laboratory (Elovitz and others, 1976): a rule turns the letters in brackets into sounds
where the letters around them fit, and the first rule that fits wins. The 320 rules here are
written for this instrument, and a list of 60 common words covers what rules of this kind get
wrong, such as "machine", "music" and "love". Stress is not marked: every vowel is said in full,
which suits a machine. Digits are said one by one.

**Finnish** (`text.ts`) is written as it sounds: a letter is a sound, a doubled letter is a long
sound, NG is a long velar nasal and R is one tap of the tongue.

Sounds fall into **syllables** around their vowels. In English the consonants before a vowel
start its syllable as far as they can start a word ("com-pu-ter", "ye-ster-day"). In Finnish the
last consonant before a vowel starts the syllable, and two vowels stay together when they are a
long vowel or one of the 18 diphthongs ("lau-an-tai", "ko-e").

## Signal path

```
words of the note ─► sounds ─► frames ─► inner voice (buzz, breath ─► 4 formants; hiss ─► band)
                                               │
                                               ▼ listens
notes ─► up to 8 voices (2 saws or pulses) ─► vocoder: 8 to 24 bands ─► level ─► soft clip ─► out
         + noise where the voice hisses          ▲ plays                       (stereo)
```

**The inner voice** is a formant synthesiser that nobody hears unless Dry voice is turned up. A
sound of speech is one or more frames (`phones.ts`): the place of the three lowest formants, the
levels of the voice, the breath and the hiss, and a length. The mouth steps through the frames
every 16 samples and glides the formants to them. A band-limited saw (the voice) and noise (the
breath) pass four resonators in a row, the fourth fixed at 3.4 kHz. Hiss, as in S and in the
burst of a stop, passes a band of its own. The inner voice has the pitch class of the note that
started the piece, folded into the octave from E2, so the ripple it leaves on the bands is in
tune with the carrier.

The formants of the English vowels are the averages of Peterson and Barney (1952) for men, and
the consonants follow the tables of Klatt (1980) in outline. A stop is a closed mouth, a burst
and, when it is voiceless, a breath; a stop before the same stop on the next note is held and
let go there, as in the Finnish "kuk-ka". A vowel with a low first formant is raised by up to
6 dB, because it comes out of the bands quieter than an open one.

**The carrier** is what the notes play: two band-limited saws or 20% pulses for each note, a few
cents apart (Detune), with a vibrato of 5.5 Hz that comes in 0.2 s after the start of a note.
The difference of neighbouring samples lifts the treble of the carrier towards a buzz, which a
vocoder needs to make consonants clear. Where the voice hisses or breathes, **Sibilance** turns
the carrier into noise, as the voiced and unvoiced switch of a classic vocoder does. **Noise**
replaces the notes with noise altogether, for a whisper.

**The vocoder** has 8, 12, 16 or 24 bands from 140 Hz to 8.6 kHz at equal ratios. Each band is
two band-pass filters in a row on the inner voice, a follower of their level (2 ms up, Response
down) and the same two filters on the carrier, which sounds at the level that was followed.
**Formant** moves the bands that sound by up to an octave against the bands that listen, which
makes the mouth smaller or larger without changing the pitch. Upper bands are lifted (up to
18 dB) because speech falls towards the treble. **Spread** sends alternate bands to the left and
to the right.

**Output**: `tanh` keeps the output under full scale. The model rests 0.3 s after its last note
and then renders exact silence.

## Controls

16 controls in four groups, in panel order.

| Group   | Controls                                                                    |
| ------- | --------------------------------------------------------------------------- |
| Speech  | Language (English, Finnish), Speed (×0.5 to ×2), Sibilance, Dry voice       |
| Carrier | Wave (Saw, Pulse), Octave (±2), Detune (± cents), Vibrato (± cents), Noise  |
| Vocoder | Bands (8, 12, 16, 24), Formant (±12 semitones), Response (6 to 300 ms), Spread |
| Amp     | Attack (1 ms to 1 s), Release (10 ms to 3 s), Level (dB)                    |

## Programs

9 programs. They set the machine that speaks and not what it says. The first, Speaking machine,
is the sound of a new track.

- **Robot** (5): Speaking machine, Old computer, Deep machine, Small machine, Radio voice
- **Choir** (2): Machine choir, Glass choir
- **Effect** (2): Whisper, Slow tongue

## Measured

On offline renders at 48 kHz, with the tests in `dsp.test.ts`:

- One note at full velocity saying "we are the robots" peaks between −8.5 and −16.5 dBFS in every
  program, at an RMS level between −23.6 and −28.1 dBFS.
- Held vowels differ by 7 dB in RMS level at most. The formants are where the table puts them:
  AA is 8 dB stronger around 600 to 1300 Hz than around 1900 to 3200 Hz, and IY the other way.
- A note is as periodic as its pitch (0.8 or more at its period) and a whisper is not.
- The output is silent before the first note, exactly silent after the last, the same on every
  render and the same in blocks of 128 and of 37 frames.
- Eight notes with 16 bands cost 8 ms for a second of sound in Node on the development machine,
  and 9 ms with 24 bands.
- In Chrome, the worklet renders the same notes in an `OfflineAudioContext` at the level of the
  Node render, and a song with a Vipunen track plays without errors.

## Not measured, not done

- **Nobody has listened.** Whether the words are understood, alone or in a mix, is the open
  question of the spike. A vocoded voice of this kind is at best robotic.
- The rules for English are short. Unusual words, names and abbreviations come out wrong, and
  the remedy is to write them as they sound or to split them with hyphens.
- Stress, sentence melody and the pitch of speech are left out: the notes are the melody.
- The words of a note are edited through the line of its pattern, not on the note itself.
- A microphone or an audio track cannot be the voice that the vocoder listens to.
- The words are not in the exported MIDI file.
