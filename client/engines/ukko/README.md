# Ukko

Ukko is a wavetable synth engine for hard wobble bass lines and build-up effects: risers,
downlifters, sweeps and impacts. Its Steady filter holds the sub still while a wobble moves above it,
and its arpeggios change the rate and depth of the wobble inside the pattern. It also covers plain basses, leads, plucks and pads. Every table is
computed from a formula when the engine starts; the engine ships no samples and no recorded data.

Engine identity: `id: 'ukko'`, `label: 'Ukko'`, `order: 20`.

## Files

| File              | Contents                                                                    |
| ----------------- | --------------------------------------------------------------------------- |
| `engine.ts`       | The `InstrumentEngine` the registry picks up                                |
| `params.ts`       | The 72 controls, their units and the tempo divisions                        |
| `programs.ts`     | The 58 programs                                                             |
| `motion.ts`       | The wobble patterns that LFO 1 can follow                                   |
| `arpeggio.ts`     | The arpeggiator that the host plays                                         |
| `tables.ts`       | The ten wavetables and their band-limited copies                            |
| `dsp.ts`          | The synth itself. Plain TypeScript with no Web Audio, so it renders in Node |
| `worklet.ts`      | The AudioWorklet processor that runs `dsp.ts` on the audio thread           |
| `node.ts`         | Loads the worklet and wraps it as an `EngineVoice`                          |
| `test-helpers.ts` | Offline rendering and measuring for the tests                               |
| `saved-sounds.fixture.ts` | Fingerprints of the programs of version 0.1.102                     |
| `*.test.ts`       | The vitest tests                                                            |

## Signal path

```
Osc A (table, position, unison) ─┐
Osc B (table, position, unison) ─┼─ filter drive ─ filter ─┬─ amp envelope ─┐   per voice
Noise ───────────────────────────┘                         │                │
Sub (sine) ────────────────────────────────────────────────┘                │
                                                                            ▼
      voices ─ distortion (4x oversampled) ─ space ─ DC blocker ─ volume ─ soft clip ─ out
```

- **Oscillators.** Two wavetable oscillators. Each has a table, a Position that morphs through the
  frames of the table, octave, semitone and fine tuning, a level, and one to five unison voices with
  detune (up to 100 cents) that Spread places across the stereo field.
- **Sub** is a sine at the note or one or two octaves below. It joins the voice **after the filter**,
  so a band-pass, high-pass or notch program keeps its low end.
- **Noise** is seeded white noise through the filter. With Spread open the two channels get noise of
  their own.
- **Filter.** A trapezoidal state-variable filter: low-pass 12 and 24 dB/oct, band-pass, high-pass
  and notch. Cutoff runs from 20 Hz to 20 kHz, resonance from Q 0.5 to Q 20, key follow from 0 to
  100 % around C4. Drive (up to 24 dB) pushes the signal into a soft curve before the filter. At
  zero drive that stage is exactly linear.
- **Distortion** works on the sum of the voices, so chords intermodulate. Five curves: Soft, Hard,
  Fold, Rectify and Crush, with up to 36 dB of gain. It runs at four times the sample rate between
  half-band filters.
- **Space** is a small reverb: four delay lines with a Householder feedback matrix, two all-pass
  diffusers per channel, damping at 5.5 kHz and a 140 Hz low cut so bass stays dry. Size sets a decay
  from 0.4 to 8 seconds.
- **Output.** A 10 Hz DC blocker, the Volume control, and a soft clip that only acts above 0.8 of
  full scale. A gate closes the output over 3 ms when nothing sounds, so the engine returns exact
  silence.

### Steady filter

The Behavior switch of the Filter is `Classic` in every older program and in a patch that does not
name it, and that filter has not changed. `Steady` is made for basses whose cutoff is turned or
wobbles while they play:

- **The sub goes its own way** around the distortion as well as the filter, and LFO 1 does not move its level.
  Velocity moves it half as far as the rest.
- **The lows of the oscillators are taken out** below 1.8 times the note of the sub, by a high-pass of
  24 dB/oct behind the distortion. In the classic filter they cancel the sub when the filter closes
  near the note, because the filter turns their phase. With the Sub control under about -21 dB they
  come back, so a program without a sub keeps its lows.
- **Resonance is limited.** The damping has a floor and grows with the level at the cutoff.
- **The knob stays in range.** Where a swing would pass 12.8 kHz, the last octaves of the Cutoff
  knob are pressed together, so the wobble is as wide at the end of the knob as in the middle. The
  panel still shows the value of the knob. Downwards a swing ends at the note of the sub.
- **Movements are smoothed** over 30 ms for the knob and 3 ms for modulation, and the drive curve is
  averaged between samples, which folds less back.

Measured on a saw with a sub at 48 kHz, on E1, A1, E2 and A2, before (Classic) and after (Steady):

| Measurement                                                                  | Classic         | Steady         |
| ---------------------------------------------------------------------------- | --------------- | -------------- |
| Range of the level from 60 Hz to 12.6 kHz, the worst of all settings         | 25.6 dB         | 2.3 dB         |
| Largest change of level in a seventh of an octave                            | 14.6 dB         | 0.4 dB         |
| Highest peak                                                                 | 0.0 dBFS       | -5.3 dBFS      |
| Harmonic at the cutoff at full resonance, against an open filter             | +22.0 dB        | +7.0 dB        |
| Swing of the fundamental with LFO 1 on sixteenths, the worst of all settings | 44.2 dB         | 2.3 dB         |
| Loudest partial beside the harmonics, A2, full drive, resonance 0.8          | -44.8 dB        | -60.7 dB       |

The settings were resonance 0.3 to 1, drive 0 to 1, distortion 0 and 0.3, and an LFO depth of 1 to
5 octaves to each side. Turning the knob from end to end and back in four seconds gives the same
picture.

### Modulation

- **Amp envelope** and **Mod envelope**: attack 1 ms to 8 s, decay and release 5 ms to 10 s (time to
  -60 dB). The mod envelope moves the cutoff (up to 8 octaves) and the position.
- **LFO 1** moves position, cutoff (up to 5 octaves) and level. **LFO 2** moves pitch (up to 24
  semitones) and cutoff. Shapes: sine, triangle, saw up, saw down, square and a seeded sample and
  hold. Each runs free in Hz (0.05 to 40 Hz) or locked to the tempo from one bar to a 32nd note,
  including dotted and triplet values. With Retrigger on, each new note restarts the cycle: LFO 1
  starts at the bottom of its shape so a wobble opens after the note starts, LFO 2 starts in the
  middle so a vibrato starts in tune.
- **Pattern** gives LFO 1 a wobble that changes its rate, depth and middle from step to step, in place
  of Sync, Rate and Retrigger. The seven patterns last one or two bars and mix quarters, dotted
  eighths, eighths, sixteenths and triplets. They follow the bars of the song and not the note: the
  host says on which beat each note starts. Without that, as in a preview of one note, the pattern
  starts with the note. The depth knobs of LFO 1 set how far the pattern moves each target.
- **Velocity** opens the filter for hard notes and closes it for soft ones, up to 6 octaves over the
  whole range. A velocity of 96 leaves the cutoff where it is.
- **Ramp** is a one-shot line that starts with the note, for build-ups. Its length follows the tempo
  from a 16th note to 16 bars, it rises or falls, and Curve bends it. It moves pitch (up to 48
  semitones either way), cutoff (up to 10 octaves), position, noise level, the rate of LFO 1 (up to
  5 octaves) and level.
- Each modulation target has a fixed depth knob. There is no free modulation matrix.

### Voices

- **Legato** (the default) plays one note at a time. A note that overlaps the previous one glides to
  the new pitch without restarting the envelopes. **Mono** restarts them on every note. **Poly**
  plays up to 8 notes; the oldest note is faded out over 3 ms when a ninth arrives.
- The transport tells Ukko when notes overlap (`monophonic(values)` is true for Legato and Mono).
- Velocity scales the level from 20 % to 100 %.
- The **arpeggiator** is played by the host, as for Otava and Kullervo: it turns a held chord into
  notes up, down, up and down or in a shuffled order that is always the same.

## Tables

`tables.ts` builds every table from a spectrum: for each frame it writes the level and phase of the
first 512 harmonics, then turns the spectrum into a waveform with its own inverse FFT. Nothing is
loaded or copied from anywhere. The tables are built once per audio context when the worklet module
loads (about 40 to 60 ms in Node) and take 3.7 MB.

| Table    | Frames | How it is made                                                                 |
| -------- | ------ | ------------------------------------------------------------------------------ |
| Basic    | 4      | Sine, triangle, saw and square as harmonic series                              |
| Harmonic | 16     | A saw through a resonant low-pass whose corner climbs through the harmonics    |
| Vowel    | 16     | A saw shaped by three formants, moving through A, E, I, O and U                |
| PWM      | 16     | A pulse whose width narrows from 50 % to 4 %                                   |
| Sync     | 16     | A saw restarted by a master cycle, with the ratio rising from 1 to 7.5         |
| FM growl | 16     | A sine whose phase is modulated by its 2nd and 5th harmonic, index 0.2 to 7.2  |
| Metallic | 16     | Fourteen partials at the ratios of a stiff bar, rounded to harmonics           |
| Digital  | 16     | A sine reduced from 32 steps to 3                                              |
| Phase    | 16     | A sine read with a bent phase, so the first half of the cycle is squeezed      |
| Fold     | 16     | A sine driven up to ten times into a wave folder                               |

Every frame is normalised to the same RMS level, so a move through a table changes the tone and not
the loudness. Phases that involve chance (Metallic) come from a seeded generator.

### Band-limiting

Each table is stored at ten levels. Each level keeps half the harmonics of the one before it. An
oscillator picks the level whose top harmonic stays below 0.66 of the sample rate, so anything that
folds back lands above 0.34 of the sample rate (16 kHz at 48 kHz). Reading is linear between samples
and between frames.

Measured over every table, positions across the table and notes from G1 to C8: the loudest partial
below 15 kHz that is not a harmonic of the note is 61.0 dB below the fundamental at 48 kHz and
60.3 dB below it at 44.1 kHz. `tables.test.ts` holds a -58 dB bound at both rates.

## Controls

72 controls in 13 groups. Options are shown as names, everything else in real units.

| Group     | Controls                                                                                       |
| --------- | ---------------------------------------------------------------------------------------------- |
| Osc A     | Table, Position, Octave, Semitone, Fine, Level, Unison, Detune                                 |
| Osc B     | The same, plus Position mod (whether the envelope, LFO and Ramp also move B's position)        |
| Sub/Noise | Sub, Sub octave, Noise                                                                         |
| Filter    | Type, Behavior, Cutoff, Resonance, Drive, Key follow, Velocity                                 |
| Drive     | Curve, Amount                                                                                  |
| Amp env   | Attack, Decay, Sustain, Release                                                                |
| Mod env   | Attack, Decay, Sustain, Release, To cutoff, To position                                        |
| LFO 1     | Shape, Sync, Rate, Retrigger, Pattern, To position, To cutoff, To level                        |
| LFO 2     | Shape, Sync, Rate, Retrigger, To pitch, To cutoff                                              |
| Ramp      | Length, Direction, Curve, To pitch, To cutoff, To position, To noise, To LFO 1 rate, To level  |
| Voice     | Mode, Glide, Spread, Volume                                                                    |
| Space     | Mix, Size                                                                                      |
| Arp       | Mode, Rate, Octaves, Gate                                                                      |

Rate is used when Sync is `Hz`. Every control can change while a note sounds. Continuous controls
are smoothed over 8 ms. A new table fades the oscillator out and in over 5 ms, and a new filter type
or distortion curve cross-fades.

Seven controls have lanes, with the values of the controls
([ADR 0025](../../../docs/adr/0025-lanes-for-controls-of-an-instrument.md)): `ukko.subLevel`,
`ukko.cutoff`, `ukko.reso`, and of LFO 1 `ukko.l1Sync`, `ukko.l1Rate`, `ukko.l1Motion` and
`ukko.l1Cut`. A lane named `cutoff` is the filter of the channel, which the sub goes through too. The
Rate is heard only while Sync is `Hz`, and a Pattern takes the place of both. A knob moves over
8 ms as from the panel, and the cutoff of the steady filter over 30 ms. The level of the sub is
smoothed twice, because a fade that starts with a corner is heard as a tick under a dull sound.

## Programs

58 programs. The Volume of each is calibrated so that one note at full velocity peaks at -12 dBFS.
The tests keep that note between -13.5 and -10.5 dBFS, and the same program an octave higher or
lower under -3 dBFS.

Wobble and Bass programs are written for the notes of a bass track (around E1 to E2; they are tested at A1). The wobble
restarts with each note, so hold notes as long as you want the wobble to run. The rate follows the
project tempo.

### Wobble (21)

| Program         | Rate                 | Intended use                                                 |
| --------------- | -------------------- | ------------------------------------------------------------ |
| Thunder Wobble  | 1/4                  | The signature quarter-note wobble bass                       |
| Eighth Wub      | 1/8                  | Eighth-note wobble from a narrowing pulse                    |
| Triplet Roll    | 1/8T                 | Rolling wobble in eighth-note triplets                       |
| Sixteenth Chop  | 1/16                 | A filter and level chop on every sixteenth                   |
| Dotted Lurch    | 1/8D                 | A dotted-eighth wobble that pulls against the beat           |
| Half-time Sweep | 1/2                  | A slow sweep through the Harmonic table, twice a bar         |
| Bear Growl      | 1/8                  | A distorted growl that moves through two tables              |
| Yoi             | 1/4                  | A talking bass that says yoi on every beat                   |
| Vowel Talker    | 1/8                  | A new vowel on every eighth, the same ones on each note      |
| Reese Wobble    | 1/2                  | Detuned saws under a slow filter wobble                      |
| Robot Voice     | 1/16                 | Stepped digital tones that change on every sixteenth         |
| Neuro Notch     | 1/8D                 | A folded neuro bass with a moving notch                      |
| Sub Wobble      | 1/4                  | A deep sine that pulses on every beat                        |
| Accelerator     | 1/4 to 1/32          | A wobble that speeds up over two bars. Hold the note 2 bars  |
| Metal Jaw       | 1/4T                 | A metallic wobble in quarter-note triplets                   |

The next six have the Steady filter and a wobble pattern. Turn Cutoff as far as you like while they
play. Repeated notes do not start the wobble again, because it follows the bars.

| Program     | Pattern   | Intended use                                                      |
| ----------- | --------- | ----------------------------------------------------------------- |
| Steady Wub  | Rolling   | Sixteenths that open to a new place each time                     |
| Hollow Wub  | Dotted    | A dark, woody pulse that leans on dotted eighths                  |
| Talking Wub | Answer    | Vowels that answer each other over two bars                       |
| Torn Wub    | Speed-up  | A rough, folded growl that speeds up through each bar             |
| Wire Wub    | Broken    | A thin band that moves far above the sub in broken steps          |
| Wide Wub    | Half-time | Wide, beating saws over a mono sub, half as fast as the drums     |

### Arp (5)

Hold a chord between about E1 and A2. The arpeggiator plays its notes, and the wobble pattern runs
underneath in its own rhythm.

| Program      | Steps                | Pattern   | Intended use                                                 |
| ------------ | -------------------- | --------- | ------------------------------------------------------------ |
| Wub Climb    | 1/16 up              | Rolling   | A chord that climbs in sixteenths, one wobble on each        |
| Wub Ladder   | 1/8 up and down      | Half-time | Eighths with slow, single and double wobbles                 |
| Wub Chatter  | 1/16 shuffled        | Broken    | A shuffled chord that chatters in vowels                     |
| Wub Triplets | 1/8T down            | Triplets  | A growl that falls through the chord in triplets             |
| Wub Answer   | 1/8 up               | Answer    | Metallic eighths, asked and answered over two bars           |

A line of your own needs no arpeggiator: write short notes for a Wobble program and vary their
velocity, which opens the filter by a different amount on each.

Steady Wub swings by 0.70 octaves to each side on every sixteenth at 130 bpm, over a range of 2.3
octaves, measured as the middle of the spectrum from 150 Hz to 6 kHz. The other ten cover 1.6 to 2.4
octaves.

### Riser (14)

The Ramp of a riser starts when the note starts and takes the length below, so write **one note of
that length** that ends where the build-up should end. A shorter note cuts the rise off early; a
longer one holds the end state.

| Program            | Note length | Suggested note | Intended use                                               |
| ------------------ | ----------- | -------------- | ---------------------------------------------------------- |
| Uplifter 2 Bars    | 2 bars      | C4             | Noise that rises and swells into a drop                    |
| Uplifter 4 Bars    | 4 bars      | C4             | A high-passed noise rise with a tremolo that speeds up     |
| Uplifter 8 Bars    | 8 bars      | C4             | A long, resonant noise build                               |
| Pitch Riser 4 Bars | 4 bars      | C3             | Stacked saws that climb two octaves                        |
| Pitch Riser 8 Bars | 8 bars      | G2             | A sync sweep that climbs three octaves as noise fades in   |
| Downlifter 2 Bars  | 2 bars      | C4             | Noise that falls and fades after a drop                    |
| Downlifter 4 Bars  | 4 bars      | C3             | Stacked saws and noise that fall two octaves               |
| Sub Drop           | 1 bar       | G1             | A sine that dives to the note in two beats, to start a drop |
| Impact             | 1 beat      | C2             | A boom with a long tail for the first beat of a section    |
| Siren              | 4 bars      | E4             | A wailing siren that slowly climbs                         |
| Laser Zap          | 1 beat      | C4             | A short zap that falls more than three octaves             |
| Wobble Riser       | 4 bars      | A1             | A bass wobble that speeds up and rises an octave           |
| Reverse Swell      | 2 bars      | C4             | A pad that swells like a reversed chord and stops dead     |
| Tension Rise       | 8 bars      | C3             | A metallic, trembling build that rises an octave           |

The noise programs ignore the pitch of the note apart from key follow. The pitched ones start at the
written note and move from there.

### Bass (7), Lead (4), Pluck (3), Pad (4)

| Category | Program       | Intended use                                             |
| -------- | ------------- | -------------------------------------------------------- |
| Bass     | Sub Sine      | A clean sub bass                                         |
| Bass     | Sub Bass      | A round triangle sub with a soft pluck                   |
| Bass     | Reese         | Detuned saws that beat against each other                |
| Bass     | Rubber Bass   | A plucked pulse bass for short notes                     |
| Bass     | FM Donk       | A hollow FM bass with a knock at the start               |
| Bass     | Saw Bass      | A classic filtered saw and square bass                   |
| Bass     | Fold Bass     | A folded sine that opens at the start of each note       |
| Lead     | Sync Lead     | A biting sync lead that glides between overlapping notes |
| Lead     | Storm Lead    | A wide stack of saws for melodies                        |
| Lead     | Vowel Lead    | A singing lead whose vowel drifts                        |
| Lead     | Pulse Lead    | A pulse lead whose width moves                           |
| Pluck    | Glass Pluck   | A bright, bell-like pluck (poly)                         |
| Pluck    | Phase Pluck   | A round pluck that closes quickly (poly)                 |
| Pluck    | Digital Pluck | A short, stepped pluck (poly)                            |
| Pad      | Northern Pad  | A slow, wide pad for chords (poly)                       |
| Pad      | Vowel Choir   | A choir-like pad whose vowel drifts (poly)               |
| Pad      | PWM Strings   | String-like pulses whose width moves (poly)              |
| Pad      | Metal Haze    | A thin, shimmering pad with a long tail (poly)           |

Each program in `programs.ts` also carries `note`, `beats` and `use`: the note and length it is
tested with, and the sentence in the tables above. The host does not read them yet.

## Performance

Measured in Node 22 on an Apple M5 Max, one thread, 48 kHz, blocks of 128 samples, four held notes
with every program forced to Poly:

- Heaviest program: **Reese Wobble, 48 to 57 times faster than real time** over several runs (the
  machine was running other work). Next: Yoi, Accelerator, Vowel Talker, Wobble Riser and Sync Lead
  at 54 to 65 times.
- One voice: 79 to 950 times faster than real time, depending on the program.
- A worst case that no program uses (both oscillators with five unison voices, distortion and space,
  eight notes) ran at about 34 times.

The audio thread of a browser is slower than Node on the same machine, and this was not measured
there.

The numbers above are those of the signal model in TypeScript. The studio bundles the one in Rust ([`native/crates/ukko`](../../../native/crates/ukko), [ADR 0035](../../../docs/adr/0035-rust-instrument-cores.md)) as WebAssembly, which took 42 % of the time for the phrase of `parity.test.ts` with all programs, in Node on the same machine.

## Tests

`npx vitest run client/engines/ukko` renders `dsp.ts` offline and measures the result. `wasm.test.ts`
runs the same tests with the signal model in Rust, and `parity.test.ts` compares the two for every
program. A change of the sound has to be made in both.

- pitch of every octave and tuning control, at 44.1 and 48 kHz
- band-limiting of every table at high notes, and smooth position morphing
- filter slopes, resonance and key follow; distortion curves; space decay
- tempo-synced LFO periods including dotted and triplet values, retrigger and seeded sample and hold
- the Ramp reaching each of its targets on time
- envelopes reaching exact silence, legato glide, mono retrigger, poly voice stealing
- no clicks at note start and end, on stolen voices, on control and table changes
- `clear`, `silence` and `finish`; finite, DC-free output; identical output for identical input
- the steady filter against the numbers above, the wobble patterns, and a bar that sounds the same
  whether the song starts there or runs into it
- the 47 programs of version 0.1.102 against fingerprints of that version
- every program: finite, audible, within the level bounds, values within the control ranges, and
  the behaviour its name promises (wobbles per beat, risers that rise, downlifters that fall)

## What was not verified by ear

**Nothing in this engine has been listened to.** It was written and tuned by an agent that cannot
hear audio. Everything above was checked by numbers only: pitch, spectra, levels, envelopes and
timing of offline renders, plus a browser check that the track's mixer meter moves and that programs
can be switched during playback without console errors.

That means these are still open until a person listens:

- whether each program sounds like its name, and whether the wobbles are as hard as intended
- the loudness balance between programs. They are matched by peak level, not by perceived loudness,
  so bright programs will seem louder than sub-heavy ones
- the character of the distortion curves and of the space effect
- how the filter sounds when it is driven with high resonance
- the Steady filter, the wobble patterns and the eleven programs that use them
- whether the 5 ms cross-fade on a table change is audible as a dip

## Known limits

- The band-limited level of a table is chosen once per control chunk (at most 16 samples) and
  switched without a cross-fade. The step is at most one octave of the highest harmonics; it was not
  heard, and the click tests did not flag it.
- The distortion is oversampled four times. Fold and Crush at high gain on high notes still alias;
  this is not measured by the tests.
- The Ramp and the tempo-synced LFOs take the tempo when the voice is created. A tempo change during
  playback reaches them when the host creates the voice again.
- An LFO with Retrigger off runs from the start of the voice, not from the song position, so a free
  wobble does not line up with the bar after a seek. A Pattern of LFO 1 does.
- The Steady filter changes the sound of an older program that it is switched on for: the lows are
  thinner without a Sub, and full resonance does not whistle.
- Programs are matched for one note. Chords on the poly programs are louder, and the soft clip above
  0.8 of full scale is the only protection.
