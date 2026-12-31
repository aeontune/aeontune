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
| `programs.ts` | 23 programs                                                                       |
| `english.ts`  | English spelling to sounds: letter-to-sound rules and a list of common words      |
| `french.ts`   | French spelling to sounds: letter-to-sound rules and a list of common words       |
| `german.ts`   | German spelling to sounds: letter-to-sound rules and a list of common words       |
| `rules.ts`    | Reads the rules of French and German and applies them to a word                   |
| `text.ts`     | Finnish spelling to sounds, syllables, and the sounds that a note says            |
| `phones.ts`   | The sounds as frames of a formant synthesiser, and their timing on a note         |
| `dsp.ts`      | The signal model: plain arithmetic that runs in the worklet and in Node           |
| `pink.ts`     | Pink noise with a generator of its own                                            |
| `lowcut.ts`   | The high-pass filter behind the Low cut control                                   |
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

**German** (`german.ts`) uses about 150 rules of the same form, written for this instrument, and a
list of about 95 words. A vowel is long before one consonant, before ß and before H, and short
before two consonants: "Tag" and "Nacht", "Straße" and "Wasser". The endings of a verb keep the
length of its stem ("sagt", "lebst"). The rules know the umlauts, the diphthongs EI, AU and EU,
the two sounds of CH ("ich", "ach"), SCH, ST and SP at the start of a word and after a prefix
("verstehen"), Z, V and W, QU, NG, and the S that is voiced before a vowel. B, D, G and S lose
their voice at the end of a word, and -IG ends as "ich" does. The E without stress is a sound of
its own in endings, in the prefixes GE- and BE- and between the parts of a long word
("Sonnenschein"); the ending -ER is one vowel, and R after a vowel is a short glide towards A.
Capital letters do not matter, and ß stays one letter.

German words are read as one word. A long word made of several is read well where its parts are
joined by -EN-, -ER-, -EL- or -ES-, and may come out wrong elsewhere: a vowel is too short
("Flugzeug"), or an ST inside is read as in "Fenster". Stress is not marked.

Sounds fall into **syllables** around their vowels. In English the consonants before a vowel
start its syllable as far as they can start a word ("com-pu-ter", "ye-ster-day"). In Finnish the
last consonant before a vowel starts the syllable, and two vowels stay together when they are a
long vowel or one of the 18 diphthongs ("lau-an-tai", "ko-e"). In French one consonant starts the
syllable, or a stop with R or L, or a consonant with a glide ("es-prit", "at-ten-tion"), and every
vowel has a syllable of its own. In German one consonant starts the syllable, as the language is
written ("Fens-ter", "Mut-ter", "Kat-ze", "sin-gen"). A stop or SCH takes the R or L after it, and
SCH and QU start a syllable with what follows them ("be-trach-ten", "ge-spro-chen", "be-quem"),
so "wirklich" is split as "wir-klich". It sounds the same.

## Signal path

```
words of the note ─► sounds ─► frames ─► inner voice (buzz, breath ─► 4 formants; hiss ─► band)
                                               │
                                               ▼ listens
notes ─► up to 8 voices: 2 saws or pulses ─► tilt ─┐
                         2 triangles ──────────────┴─► vocoder ─► low cut ─► compressor ─► level
         + noise where the voice hisses, pink noise    8 to 24 bands, stereo      ─► soft clip ─► out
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
consonant. German has long and short vowels with places of their own, and uses the French R before
a vowel. Its CH is a hiss at 4.2 kHz after a front vowel ("ich") and breath at the back of the
mouth after A, O and U ("ach"). Its Z is a closed mouth and a hiss. A vowel with a low first formant is raised by up to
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

**De-ess** holds a hiss under the vowels. Without it the notes that Sibilance leaves in an S are
louder in the treble than the noise that takes their place, more so in a chord, so an S gets
louder where Sibilance is turned down ([#187](https://github.com/aeontune/aeontune/issues/187)).
Songs are saved with that, so it stays at 0. From there on, over the first tenth of the knob, the
notes in a hiss come down to the level of the noise, and Sibilance changes what an S is made of
and not how loud it is. The rest of the knob lowers S, SH and the bursts of the stops by up to
18 dB.

**The vocoder** has 8, 12, 16 or 24 bands from 140 Hz to 8.6 kHz at equal ratios. Each band is
two band-pass filters in a row on the inner voice, a follower of their level (2 ms up, Response
down) and the same two filters on the carrier, which sounds at the level that was followed.
**Formant** moves the bands that sound by up to an octave against the bands that listen, which
makes the mouth smaller or larger without changing the pitch. Upper bands are lifted (up to
18 dB) because speech falls towards the treble. **Bright** leans all bands around 1 kHz, by up to
3 dB for each octave to either side of its middle. **Spread** sends alternate bands to the left and
to the right.

**Smooth** takes away the undertone of the inner voice. The inner voice is a buzz between E2 and
E3, and a band that listens to it rises with each of its pulses. Under a higher note, and under
the notes of a chord, those pulses put a tone of their own between the partials, which a long
Response lowers and a short one does not. Smooth gives each follower the mean of what the band
heard over exactly one period of the inner voice, which has no pulses left in it. At 1 the bands
follow only that mean, at 0 nothing is computed.

**Low cut** is a high-pass filter on the vocoder and the dry voice, before the compressor: 24 dB
for each octave under its frequency, which the control moves from 50 Hz to 800 Hz. The lowest band
of the vocoder is at 140 Hz and sounds the fundamental of the carrier in every vowel. That is the
body of a singing voice, and it is in the way of a kick and a bass under a voice that speaks. With
the fundamental cut, the ear still hears the pitch from the harmonics. At 0 the filter is not
computed.

**Compress** is one control for a compressor on the vocoder and the dry voice, before Level.
Turning it up lowers the threshold from −12 to −36 dBFS and raises the ratio from 1:1 to 4:1. The
make-up gain gives a syllable that peaks at −12 dBFS its level back, so quieter ones come up to
it, by up to 18 dB at full. The level rises at once and falls in 100 ms, and both sides get the same gain.
It evens out the syllables of the voice and does not replace the compressor of the channel. At 0
it is not computed.

**Output**: `tanh` keeps the output under full scale. The model rests 0.3 s after its last note
and then renders exact silence.

## Controls

23 controls in four groups, in panel order.

| Group   | Controls                                                                    |
| ------- | --------------------------------------------------------------------------- |
| Speech  | Language (English, Finnish, French, German), Speed (×0.5 to ×2), Sibilance, De-ess (off, to −18 dB), Dry voice |
| Carrier | Wave (Saw, Pulse), Triangle, Octave (±2), Detune (± cents), Vibrato (± cents), Noise, Pink noise |
| Vocoder | Bands (8, 12, 16, 24), Formant (±12 semitones), Bright (±3 dB for each octave), Response (6 to 300 ms), Smooth, Spread |
| Amp     | Attack (1 ms to 1 s), Release (10 ms to 3 s), Low cut (off, 50 to 800 Hz), Compress, Level (dB) |

Formant, Noise, Pink noise, Triangle, De-ess, Smooth and Bright have lanes: `vipunen.formant`,
`vipunen.noise`, `vipunen.pink`, `vipunen.triangle`, `vipunen.deess`, `vipunen.smooth` and
`vipunen.bright`, with the values of the controls ([ADR 0025](../../../docs/adr/0025-lanes-for-controls-of-an-instrument.md)).

## Programs

23 programs. They set the machine that speaks and not what it says. The first, Speaking machine,
is the sound of a new track.

- **Robot** (6): Speaking machine, Old computer, Deep machine, Small machine, Radio voice, and
  Announcer, a thin and bright voice for short phrases over a track
- **Choir** (4): Machine choir, Glass choir, Air choir, Silk choir
- **Effect** (2): Whisper, Slow tongue
- **Lead** (3): Clear lead, for a voice that has to stand in a mix, Warm lead, with a triangle
  under the saw, and High lead, a clear voice an octave up
- **Soft** (4): Silk voice, Velvet voice, Breath voice, Night voice
- **House** (4): clean machines that sing over a beat. House lead is for one line, House chord for
  full chords spread to both sides, Chrome voice leans to the treble to cut through a mix, and
  Satin voice is soft and dark

The Soft programs, High lead and Silk choir aim at a feminine machine: their formants are 2 to 3.5
semitones up. All but Night voice also sing an octave above their notes. For a melody that is
written where a woman sings, set Octave to 0.

**Announcer** was tuned against a recording of a machine voice that speaks over a techno track
([#160](https://github.com/aeontune/aeontune/issues/160)). The recording is not in the repository.
Its voice stays on one flat pitch near C3 for most of a phrase, steps to a few other flat pitches
and falls at the end, so the program has no detune and no vibrato, and its notes are written the
same way: a syllable for each note, most of them on one pitch.

**The House programs** ([#193](https://github.com/aeontune/aeontune/issues/193)) are made after what
clean means in the figures below. They have no noise and no vibrato, a long Response that keeps a
word whole, Smooth at full and a light compressor. Write their notes without gaps inside a
phrase, a syllable for each note. The owner approved the four programs after a first
listening round.

## What clean means

`npm run voices` measures the programs, and `tools/voice-measure.ts` has the figures:

- **Dips**: how often the level falls by 10 dB or more inside a voiced word, in 48 sung words: one
  line, a low line and chords, at 0.25 and 0.4 s for each syllable. An S and a stop are measured
  apart, because they are quiet by nature. A stop has to dip to be heard.
- **Between the notes**: the sound between the partials of a held vowel against the partials, the
  worst of four pitches and the worst of two chords. The measure itself ends at −41 dB.
- **Consonants**: how many of 16 words that differ in their first sound, such as "tie" and "my",
  are nearest to themselves among the same words where nothing blurs them. It is a sign of how
  clear they are and does not tell whether a listener understands them.
- **S**: its peak against the peak of its vowel, the median of 15 words and chords.
- **Chord**: the weakest note against the strongest, by the partials that no other note shares.
- **Bright**: the level from 2 to 8 kHz against the level from 200 Hz to 2 kHz.

The programs at version 0.1.102 and the four new ones, in dB:

| Program | Dips (deepest) | Between: line | Between: chord | Consonants | S | Chord | Bright |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Speaking machine | 15 (13) | −20 | −23 | 72 % | −3 | −10 | −10 |
| Old computer | 11 (15) | −18 | −22 | 66 % | 2 | −14 | −8 |
| Deep machine | 7 (13) | −19 | −21 | 78 % | −2 | −24 | −11 |
| Small machine | 30 (21) | −18 | −21 | 81 % | −1 | −22 | −8 |
| Radio voice | 13 (13) | −8 | −26 | 91 % | −3 | −11 | −10 |
| Announcer | 27 (16) | −3 | −10 | 91 % | 0 | −32 | −9 |
| Machine choir | 1 (13) | −19 | −23 | 78 % | −2 | −12 | −10 |
| Glass choir | 1 (10) | −18 | −23 | 81 % | −1 | −19 | −9 |
| Whisper | 30 (16) | 8 | 4 | 81 % | 9 | −7 | −2 |
| Slow tongue | 0 (9) | −20 | −25 | 84 % | −4 | −14 | −7 |
| Clear lead | 11 (15) | −5 | −10 | 84 % | −2 | −15 | −9 |
| Warm lead | 13 (13) | −8 | −13 | 91 % | −2 | −16 | −10 |
| High lead | 28 (16) | −1 | −7 | 78 % | −1 | −23 | −8 |
| Silk voice | 22 (19) | −2 | −9 | 81 % | 0 | −22 | −9 |
| Velvet voice | 30 (17) | −8 | −14 | 78 % | 2 | −16 | −10 |
| Breath voice | 17 (16) | 6 | −1 | 88 % | 1 | −21 | −7 |
| Night voice | 9 (13) | −2 | −6 | 91 % | 0 | −15 | −8 |
| Air choir | 8 (13) | 3 | −2 | 84 % | −2 | −13 | −10 |
| Silk choir | 10 (13) | −1 | −6 | 81 % | −1 | −19 | −8 |
| House lead | 1 (10) | −32 | −32 | 78 % | −4 | −17 | −10 |
| House chord | 0 (9) | −32 | −31 | 75 % | −5 | −13 | −10 |
| Chrome voice | 4 (11) | −33 | −32 | 81 % | −5 | −22 | −7 |
| Satin voice | 0 (9) | −34 | −33 | 81 % | −10 | −15 | −14 |

The aim was no dip over 12 dB and few over 10, −30 dB between the notes, an S under its vowel and
no worse consonants than the Speaking machine. The House programs reach it. Programs alone did
not: with the same settings and without Smooth, −28 dB was left under a
line, and without Bright they were all within 2 dB of each other in the last column. What they do not improve is the consonants:
eight older programs, Announcer among them, tell more of the 16 words apart.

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
- With Triangle, Pink noise, Low cut and Compress at 0, the output is the same as in version 0.1.90 in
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
- Low cut at 0.58 (250 Hz) takes 29 dB from the fundamental of a held "ah" at A2 and changes the
  level from 1 to 3 kHz by less than 0.5 dB.
- Seven phrases of the reference, said by Announcer with a syllable on each note, have these shares
  of their energy against the voice that was separated from the recording, in octaves from 75 Hz to
  4.8 kHz and from there to 8 kHz: −30, −7, −6, −6, −9, −12 and −12 dB, where the recording has −33,
  −4, −8, −10, −7, −11 and −11 dB. The Speaking machine has −3 dB in the lowest of them and −17 dB in
  the two highest. The centre of the spectrum is at 1215 Hz, 1275 Hz in the recording and 534 Hz in
  the Speaking machine. The separation leaves marks of its own on the recording, so its figures are
  not exact.
- With De-ess, Bright and Smooth at 0, the 19 programs of version 0.1.102 give the same samples as
  before: as they are and with four other sets of controls, one note and chords, at 44.1 and
  48 kHz, 210 million samples. The tests keep checksums of a phrase in each program.
- The S of "see" in Clear lead peaks 3.6 dB higher at a Sibilance of 0 than at 1. With De-ess at
  10% the two are within 1 dB, and within 2 dB at every setting between.
- In a held vowel of A3, Smooth takes what is between the partials from −19 to −43 dB with a
  Response of 10%, and from −26 to −43 dB with one of 42%.
- The new controls cost about 1 ms for a second of sound at 0 in Node on the development machine,
  while other work ran on it: eight notes with 16 bands take 7 ms where they took 6. With Smooth and
  24 bands they take 9 to 13 ms.
- Low cut costs 0.3 ms for a second of sound in Node on the development machine: eight notes take
  7.1 ms with it and 6.8 ms without, with 16 bands, and 8.2 and 7.9 ms with 24 bands.
- The first French word takes 1.5 ms on the audio thread, measured in Node, and later ones less
  than 0.5 ms. A block of 128 frames lasts 2.7 ms at 48 kHz. The first German word takes 0.7 ms
  and later ones less than 0.1 ms.
- With the rules of French read by `rules.ts`, the tests of French pass unchanged.
- In Chrome, a song with a Vipunen track played without errors before the carrier mixer was added.
  With it, the worklet gives exactly the samples of the Node render in an `OfflineAudioContext`,
  in the Speaking machine, Clear lead, Silk voice and Breath voice. With Low cut, it does so in
  Announcer. The panel with the new control has not been looked at in the studio.

## Not measured, not done

- The House programs were approved on one phrase in English. They have not been tried in a full song
  or in the other languages, and the older programs have not been heard with De-ess, Bright or Smooth.
- The owner approved French from four short examples. No French speaker is known to have judged its
  pronunciation. Its formants are written by hand after published averages.
- Nobody has heard German yet. Its rules are checked against a list of about 400 words that were
  read by eye, and its formants are written by hand after published averages. No German speaker
  has judged it.
- **German does not take long words apart.** See above for what that costs. Also left out: the
  stop of the throat before a vowel that starts a word, stress, UE, AE and OE written for Ü, Ä and
  Ö, and most names and loanwords. "Weg" is always the noun, with a long E. Write a word as it
  sounds where the rules get it wrong.
- Announcer is matched to its reference by measurement only: the owner has not judged it yet. The
  pitch of the reference is between C3 and C#3, and Vipunen has no fine tuning. Two of the phrases
  are German, which Vipunen did not speak then: they were spelled as they sound in English.
- The owner approved the programs with the mixer from short examples, Silk voice above all.
  How well the words are understood in full songs is still open. A vocoded voice of this kind is at best robotic.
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
