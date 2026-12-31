# Vipunen

Vipunen is a machine voice that speaks and sings the words of its notes through a channel
vocoder. In the Kalevala, Antero Vipunen is the giant who knows every word, and Väinämöinen goes
to him for the ones he lacks. It is an instrument of its own and models no particular hardware.
Everything is signal code: there are no samples, no recordings and no service.

This is a spike ([#124](https://github.com/aeontune/aeontune/issues/124)). The sound has been
measured on offline renders, and the owner has heard only a few examples. The formant values and the
letter-to-sound rules are starting values written by hand.

The studio finds it through `client/engines/registry.ts`. A track whose sound is `vipunen` plays
through one voice object, which renders every note of the track on the audio thread.

## Files

| File          | What it is                                                                        |
| ------------- | --------------------------------------------------------------------------------- |
| `engine.ts`   | The `InstrumentEngine`: identity, controls, programs and the splitting of words   |
| `params.ts`   | The controls, their groups and the curves from a knob position to a real value    |
| `programs.ts` | 18 programs                                                                       |
| `english.ts`  | English spelling to sounds: letter-to-sound rules and a list of common words      |
| `french.ts`   | French spelling to sounds: letter-to-sound rules and a list of common words       |
| `text.ts`     | Finnish spelling to sounds, syllables, and the sounds that a note says            |
| `phones.ts`   | The sounds as frames of a formant synthesiser, and their timing on a note         |
| `dsp.ts`      | The signal model: plain arithmetic that runs in the worklet and in Node           |
| `pink.ts`     | Pink noise with a generator of its own                                            |
| `compressor.ts` | The compressor behind the Compress control                                      |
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

**French** (`french.ts`) uses about 150 rules of the same form, written for this instrument, and a
list of about 105 words. They know the nasal vowels, the endings that are not said, U and OU, the two
sounds of EU, OI, GN, CH, J, the accents, and the glides in "nuit" and "oui". A word after an
apostrophe is read as it would be alone, with the consonant before it: "l'eau", "c'est",
"jusqu'à". IN and UN are one sound, as many speakers say them today.

The E at the end of a French word is silent, so "lune" is one piece. Written "lu-ne" on two notes,
it is sung. A hyphen in "dis-moi" or "est-ce" keeps two words apart.

Sounds fall into **syllables** around their vowels. In English the consonants before a vowel
start its syllable as far as they can start a word ("com-pu-ter", "ye-ster-day"). In Finnish the
last consonant before a vowel starts the syllable, and two vowels stay together when they are a
long vowel or one of the 18 diphthongs ("lau-an-tai", "ko-e"). In French one consonant starts the
syllable, or a stop with R or L, or a consonant with a glide ("es-prit", "at-ten-tion"), and every
vowel has a syllable of its own.

## Signal path

```
words of the note ─► sounds ─► frames ─► inner voice (buzz, breath ─► 4 formants; hiss ─► band)
                                               │
                                               ▼ listens
notes ─► up to 8 voices: 2 saws or pulses ─► tilt ─┐
                         2 triangles ──────────────┴─► vocoder ─► compressor ─► level ─► soft clip
         + noise where the voice hisses, pink noise    8 to 24 bands, stereo                 ─► out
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
let go there, as in the Finnish "kuk-ka". A French nasal vowel is held open and ends in a short
murmur, and the French R is a weak voice with breath, which loses its voice beside a voiceless
consonant. A vowel with a low first formant is raised by up to
6 dB, because it comes out of the bands quieter than an open one.

**The carrier** is what the notes play: two band-limited saws or 20% pulses for each note, a few
cents apart (Detune), with a vibrato of 5.5 Hz that comes in 0.2 s after the start of a note.
The difference of neighbouring samples lifts the treble of the carrier towards a buzz, which a
vocoder needs to make consonants clear. Where the voice hisses or breathes, **Sibilance** turns
the carrier into noise, as the voiced and unvoiced switch of a classic vocoder does. **Noise**
replaces the notes with noise altogether, for a whisper.

**The mixer of the carrier** adds two sources, which are off at 0:

- **Triangle** adds a triangle to each of the two oscillators of a note, at the same phase, so it
  follows Octave, Detune, Vibrato and the gate and does not beat against the wave beside it. Its
  top is placed where its fundamental does not cancel that of the Saw or the Pulse. It gives way to
  Noise and Sibilance as the notes do. It adds body more than clarity, because it has little
  treble for the consonants.
- **Pink noise** sounds while notes do, at their level, and turns nothing down. It has a seeded
  generator of its own: the noise of the engine is one sequence that the phases of the notes and
  the inner voice share, so a number taken from it would change every song.

Both join after the lift of the treble. That lift is nearly flat up to 1 kHz (−4.4 to −2.3 dB at
48 kHz) and then rises, to +6 dB at 4 kHz and +11 dB at 8 kHz. It would brighten a triangle and
flatten the slope of pink noise. At full, pink noise is as loud as the Saw in a held "ah" at
A3, and the triangle is 8 dB weaker. The owner heard a louder triangle and found it muddy: nearly
all of it is the fundamental, which fills the lowest bands in every vowel.

**The vocoder** has 8, 12, 16 or 24 bands from 140 Hz to 8.6 kHz at equal ratios. Each band is
two band-pass filters in a row on the inner voice, a follower of their level (2 ms up, Response
down) and the same two filters on the carrier, which sounds at the level that was followed.
**Formant** moves the bands that sound by up to an octave against the bands that listen, which
makes the mouth smaller or larger without changing the pitch. Upper bands are lifted (up to
18 dB) because speech falls towards the treble. **Spread** sends alternate bands to the left and
to the right.

**Compress** is one control for a compressor on the vocoder and the dry voice, before Level.
Turning it up lowers the threshold from −12 to −36 dBFS and raises the ratio from 1:1 to 4:1. The
make-up gain gives a syllable that peaks at −12 dBFS its level back, so quieter ones come up to
it, by up to 18 dB at full. The level rises at once and falls in 100 ms, and both sides get the same gain.
It evens out the syllables of the voice and does not replace the compressor of the channel. At 0
it is not computed.

**Output**: `tanh` keeps the output under full scale. The model rests 0.3 s after its last note
and then renders exact silence.

## Controls

19 controls in four groups, in panel order.

| Group   | Controls                                                                    |
| ------- | --------------------------------------------------------------------------- |
| Speech  | Language (English, Finnish, French), Speed (×0.5 to ×2), Sibilance, Dry voice       |
| Carrier | Wave (Saw, Pulse), Triangle, Octave (±2), Detune (± cents), Vibrato (± cents), Noise, Pink noise |
| Vocoder | Bands (8, 12, 16, 24), Formant (±12 semitones), Response (6 to 300 ms), Spread |
| Amp     | Attack (1 ms to 1 s), Release (10 ms to 3 s), Compress, Level (dB)                    |

## Programs

18 programs. They set the machine that speaks and not what it says. The first, Speaking machine,
is the sound of a new track.

- **Robot** (5): Speaking machine, Old computer, Deep machine, Small machine, Radio voice
- **Choir** (4): Machine choir, Glass choir, Air choir, Silk choir
- **Effect** (2): Whisper, Slow tongue
- **Lead** (3): Clear lead, for a voice that has to stand in a mix, Warm lead, with a triangle
  under the saw, and High lead, a clear voice an octave up
- **Soft** (4): Silk voice, Velvet voice, Breath voice, Night voice

The Soft programs, High lead and Silk choir aim at a feminine machine: their formants are 2 to 3.5
semitones up. All but Night voice also sing an octave above their notes. For a melody that is
written where a woman sings, set Octave to 0.

## Measured

On offline renders at 48 kHz, with the tests in `dsp.test.ts`:

- One note at full velocity saying "we are the robots" peaks between −8.5 and −16.5 dBFS in every
  program of version 0.1.90, at an RMS level between −23.6 and −28.1 dBFS.
- Held vowels differ by 7 dB in RMS level at most. The formants are where the table puts them:
  AA is 8 dB stronger around 600 to 1300 Hz than around 1900 to 3200 Hz, and IY the other way.
- A note is as periodic as its pitch (0.8 or more at its period) and a whisper is not.
- The output is silent before the first note, exactly silent after the last, the same on every
  render and the same in blocks of 128 and of 37 frames.
- Eight notes with 16 bands cost 8 ms for a second of sound in Node on the development machine,
  and 9 ms with 24 bands.
- With Triangle, Pink noise and Compress at 0, the output is the same as in version 0.1.90 in
  every sample: the nine programs of that version with five sets of controls at 44.1 and 48 kHz,
  24.9 million samples. The tests keep checksums of a phrase in each program.
- The aliasing of a triangle is 54 dB under its harmonics at C7 and 46 dB at C8. An octave above
  that, which Octave can reach, it is only 27 dB under them.
- Pink noise is within 1 dB of its slope of 3 dB per octave from 62 Hz to 16 kHz at 44.1 and
  48 kHz, and within 1.5 dB at 96 kHz.
- In a sung phrase of the Speaking machine, Compress at full lowers the ratio of peak to RMS from
  14.3 to 10.2 dB and the range of its syllables from 22 to 14 dB. The closure of a T stays 23 dB
  under the vowel (32 dB without it). In Machine choir, with its slow Response, that gap shrinks
  from 16 to 10 dB, which may blur its consonants.
- In a sung phrase at one loudness, a triangle at full takes 2 dB from the bands above 1.4 kHz of
  the Speaking machine. At the first, louder setting it took 5 to 6 dB at 80%.
- Clear lead has 5 dB more RMS level than the Speaking machine at the same peak, in one note at A2.
- The controls cost little, except for the triangle. On a cloud machine that takes 20 ms where the
  figure above says 8, eight notes with 16 bands take 21 ms for a second of sound with the new
  controls at 0, 30 ms with Triangle, 22 ms with Pink noise, 24 ms with Compress and 34 ms with
  all three. With 24 bands the figures are 25 ms before, 26 ms at 0 and 38 ms with all three.
- The first French word takes 1.5 ms on the audio thread, measured in Node, and later ones less
  than 0.5 ms. A block of 128 frames lasts 2.7 ms at 48 kHz.
- In Chrome, a song with a Vipunen track played without errors before the carrier mixer was added.
  With it, the worklet gives exactly the samples of the Node render in an `OfflineAudioContext`,
  in the Speaking machine, Clear lead, Silk voice and Breath voice.

## Not measured, not done

- **Nobody has listened to French.** Its formants are written by hand after published averages.
- The owner approved the programs with the mixer from short examples, Silk voice above all. Whether the words are understood, alone or in a mix, is the open
  question of the spike. That the mixer and Compress make them clearer is an aim and not a
  finding. A vocoded voice of this kind is at best robotic.
- The rules for English are short. Unusual words, names and abbreviations come out wrong, and
  the remedy is to write them as they sound or to split them with hyphens.
- **French leaves out liaison**, the consonant that wakes up before a vowel, as in "les amis". It
  depends on grammar and on the next word, which is often on another note. Write "lé zamis" to get
  it. Also left out: verbs in -ENT that look like nouns ("ils président"), the inner E that speech
  drops ("sam'di"), the difference of IN and UN, and most names and loanwords. "Plus" is always
  said without its S, and "six" and "dix" always with it.
- The model has no nose. A nasal vowel differs from an open one by its formants and its murmur
  only, and "bon" and "beau" are the closest pair.
- Stress, sentence melody and the pitch of speech are left out: the notes are the melody.
- The words of a note are edited through the line of its pattern, not on the note itself.
- A microphone or an audio track cannot be the voice that the vocoder listens to.
- The words are not in the exported MIDI file.
