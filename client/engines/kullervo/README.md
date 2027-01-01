# Kullervo

Kullervo is an analog-style polysynth for massive pads, brass swells and ladder basses, in the
spirit of the large polyphonic synths of the late 1970s and early 1980s. The name is the tragic
hero of the Kalevala, whose story is as dark and as large as the sound should be. It is an
instrument of its own and models no particular hardware.

The studio finds it through `client/engines/registry.ts`. A track whose sound is `kullervo` plays
through one voice object, which renders every note of the track on the audio thread. Nothing in
it is a sample or an impulse response: every sound, the reverb included, is computed.

## Files

| File              | What it is                                                                         |
| ----------------- | ---------------------------------------------------------------------------------- |
| `engine.ts`       | The `InstrumentEngine`: identity, controls, programs, arpeggio and mono mapping    |
| `params.ts`       | The controls, their groups and the curves from a knob position to a physical value |
| `programs.ts`     | 84 programs, written in seconds, hertz and switch names                            |
| `dsp.ts`          | The signal model: plain arithmetic that runs in the worklet and in Node            |
| `worklet.ts`      | The audio worklet processor around the model                                       |
| `node.ts`         | Loads the worklet and wraps the node as an `EngineVoice`                           |
| `offline.ts`      | Renders the model without an audio context, for tests and measurements             |
| `test-helpers.ts` | Spectra, levels and other measurements for the tests                               |
| `*.test.ts`       | Offline rendering tests of the sound and tests of the contract with the host       |

## Signal path

```
notes ─► up to 8 voices ─► tilt ─► level ─► ensemble ─► echo ─► reverb ─► soft clip ─► out (stereo)

voice:  osc 1 ─┐  (each oscillator once for
        osc 2 ─┤   every unison layer, placed
        sub ───┼─► high-pass ─► ladder low-pass ─► amp envelope ─► voice bus
        noise ─┘   12 dB        24 dB, drive       (left and right)
```

**Oscillators**: two for each voice, each a saw, a pulse with pulse width, a triangle or a sine.
Oscillator 2 is tuned in semitones (±24) and cents (±50). **Balance** crossfades the two at equal
power, **Sub** adds a square an octave below oscillator 1 and **Noise** adds white noise, a
generator of its own for every voice. The oscillators run free: every note meets them at new
phases, drawn from a seeded generator so that a render repeats exactly.

**Unison** stacks one to four layers of both oscillators on a note. **Detune** sets the distance
of the outermost layers in cents (0 to ±60 on a square curve); a third and a fourth layer sit
between them at uneven places, so their beats do not line up. A stack is made as loud as one
layer. **Spread** places the layers left and right in turn, and oscillator 2 of a layer opposite
its oscillator 1, so even one layer of two detuned oscillators is wide. A voice that has nothing
off the centre computes one side only.

**Drift** is what makes the voices differ, as on an instrument whose eight voice boards are
never trimmed alike. Each oscillator of each voice has a fixed tuning error (up to ±3 cents at
full Drift) and wanders around it (up to ±5 cents, towards a new aim every 0.2 to 0.7 seconds),
and each voice has a fixed error of its cutoff (up to ±0.12 octaves). All of it comes from one
seeded generator, so the same notes give the same samples in every render.

**High-pass**: a 12 dB state variable filter in its trapezoidal form before the ladder, from
16 Hz to 2 kHz. At the bottom of its travel it is out of the path.

**Ladder**: four one-pole stages with feedback around them, solved without a delay in the loop
(see the credits), which keeps the cutoff in tune up to the top and lets the feedback go past
the point of self-oscillation. The cutoff runs from 20 Hz to 20 kHz. Key follow (around middle
C), envelope depth (±8 octaves), velocity (down to 4 octaves closed), the LFO (±4 octaves) and
the drift of the voice add to it in octaves. Resonance takes the feedback to 4.2, where 4 is the
edge: the top of the knob whistles in tune with the cutoff. One oscillator passes the ladder
clean. A full mix, a unison stack or **Drive** (up to +24 dB) leans into a soft saturation at its
input, and part of the level that drive adds and that resonance takes is made up after it.

**Envelopes**: an ADSR for the filter and one for the level. Attacks run from 1 ms to 10 s and
arrive in their time on a curve that bends over towards the top. Decay and release run from
5 ms to 20 s, cover 95% of the way in their time and reach exact silence, which frees the voice.
Velocity scales the level by its square and closes the filter.

**LFO**: one for all voices, as a triangle, sine, falling saw, square or seeded random steps,
free from 0.05 to 20 Hz or in time with the song from one bar to a thirty-second note. **Fade
in** (up to 5 s) holds it back at the start of each note and lets it in smoothly, for each voice
by itself, which is the vibrato that arrives late on a held pad. It goes to pitch (up to an
octave), pulse width and cutoff. The pulse of oscillator 2 is moved a quarter of a cycle later
than that of oscillator 1, so the two never line up. A tempo-synced LFO restarts when a note
starts while no other is held.

**Voices**: Poly plays up to 8 notes, taking the voices in turn. A ninth takes the place of the
oldest, which fades over 4 ms in a spare slot while the new note starts on time. Mono and Legato
play one note at a time (`monophonic` tells the host, which then sends `slideFrom` on
overlapping notes) and glide in a straight line of semitones over the Glide time (up to 2 s);
Mono starts the envelopes again and Legato lets them, the velocity and the vibrato run on.

**Ensemble**: swept delay lines after the voices. Chorus I and II are two lines that move in
opposite directions, one for each side, at 0.5 and 0.85 Hz. Ens is three lines a third of a cycle
apart, each moved by a slow (0.63 Hz) and a fast (6.1 Hz) sweep at once, which is how the string
machines of the 1970s made one oscillator sound like a section.

**Echo**: a ping-pong echo in time with the song (1/16, 1/8T, 1/8, 1/8D or 1/4) whose repeats
lose treble and bass. A change of the delay time bends the echoes like a tape.

**Reverb**: a plate after Dattorro (see the credits): four all-pass diffusers into a tank of two
halves that feed each other, with a slow sweep in each half that keeps the tail from ringing.
**Rev time** sets the time in which the tail falls by 60 dB, from 0.8 to 12 s. There is one
reverb for the whole synth, so its cost does not grow with the number of voices.

**Output**: a soft clipper leaves everything below −3 dBFS alone and bends what is above it
under full scale, so the output is always finite and never above 0 dBFS.

## Controls

50 controls in nine groups, in panel order. Knobs show real units through `format`.

| Group       | Controls                                                                              |
| ----------- | ------------------------------------------------------------------------------------- |
| Oscillators | Wave 1, Wave 2, Semi, Fine, PW, Spread                                                |
| Mix         | Balance, Sub, Noise, Level (dB)                                                       |
| Filter      | Cutoff (Hz), Resonance, Drive (dB), HPF (Hz), Key follow, Env depth (octaves), Velocity |
| Filter env  | Attack, Decay, Sustain, Release                                                       |
| Amp env     | Attack, Decay, Sustain, Release, Velocity                                             |
| LFO         | Wave, Sync, Rate (Hz), Fade in, Pitch, PW, Filter                                     |
| Voice       | Mode (Poly, Mono, Legato), Unison (1 to 4), Detune (± cents), Drift, Glide, Octave    |
| Arp         | Mode (Off, Up, Down, Up-down, Random), Rate (1/4 … 1/32 with triplets), Octaves, Gate |
| Effects     | Chorus (I, II, Ens), Ensemble, Delay time, Feedback, Delay, Reverb, Rev time          |

The arpeggiator is the host's: `arpeggio(values)` hands the Arp controls to `arpeggiate` in
`shared/articulation.ts`, as Otava does. PW and its LFO depth are shared by the pulses of both
oscillators.

Knobs move smoothly (8 ms). A switch of the sound itself (the two waves and the unison) waits
for a 2 ms dip of the voices, and the kind of chorus fades over 10 ms, so they do not click.

## Programs

84 programs. The first, Kullervo Dawn, is the sound of a new track: two layers of detuned saws
that open slowly, a vibrato that arrives after a second and a half, the string ensemble and a
plate of five seconds.

- **Pad** (13): Kullervo Dawn, Neon Rain, Tuonela River, Winter Cathedral, Amber Dusk, Glass
  Horizon, Long Shadow, Frost Choir, Midnight Tide, Ember Drift, Iron Vault, Hollow Halls, Slow
  Sunrise
- **Brass** (7): Rooftop Brass, Bronze Horn, Herald Swell, War Horn, Grand Fanfare, Velvet Brass,
  Fifth Legion
- **Strings** (17): Silver Strings, Machine Strings, Cold Violins, Slow Bow, Octave Strings,
  Analog Strings, Raw Saw Strings, Vintage Strings, Chorus Strings, Ensemble 74, Warm Strings,
  High Strings, Cello Section, Marcato Strings, Tremolo Strings, Pizzicato, String Swell. Analog
  Strings, Raw Saw Strings, Vintage Strings and Chorus Strings are the plain string sounds of a
  polysynth: two oscillators a few cents apart behind a slow attack, with a chorus at most. Raw
  Saw Strings has no effect at all. Ensemble 74 is a string machine, with all of its sound
  through the ensemble.
- **Sweep** (9), whose filter moves for as long as a note is held: Slow Sweep, Falling Sweep,
  Overtone Sweep, Resonant Tide, Bar Sweep, Hollow Sweep, Polar Wind, Closing Sweep, Wide Sweep.
  The filter envelope sweeps most of them, over four to eight seconds. A free LFO moves Resonant
  Tide with a cycle of eleven seconds, and a ramp that follows the tempo starts Bar Sweep again
  in every bar. Polar Wind is noise through a resonant filter.
- **Arp** (22), each with its arpeggiator set: Hollow Pulse, Signal Fire, Dusk Runner, Glass
  Stairs, Clockwork Ember, Cold Circuit, Night Highway, Slow Tide Run, Acid Ladder, Ramp Runner,
  Wide Pluck, Marimba Run, Quarter Bells, Velvet Steps, Brass Sentry, Static Rain, Octave Engine,
  Fifth Cascade, Data Stream, Chapel Steps, Hummingbird, Harp Run. They use every rate from
  quarter notes (Quarter Bells) to thirty-seconds (Clockwork Ember, Hummingbird), one to four
  octaves, all four directions and gates from 30% to 100%. The sounds are basses (Night Highway,
  Dusk Runner, Octave Engine), plucks, a resonant squelch (Acid Ladder), bells, wood, a harp, an
  organ, brass stabs, ticks of noise (Static Rain) and notes of a pad that overlap (Velvet
  Steps). A free LFO moves the filter under the line of Slow Tide Run, Ramp Runner and Data
  Stream. It is free because a tempo-synced LFO restarts at every step of an arpeggio whose gate
  is under 100%.
- **Bass** (6), Mono or Legato: Ladder Bass, Pulse Engine, Night Drive, Rubber Growl, Low
  Thunder, Octave Stalker
- **Lead** (5), Mono or Legato: Solar Glide, Unison Blade, Whistling Wire, Herdsman Call, Stacked
  Fifths
- **Keys** (5): Tine Dream, Spark Keys, Soft Mallet, Poly Pluck, Organ Loft

Each program has a Level trim, measured by rendering at 120 BPM with notes of four seconds, so
that the slowest swells have risen: one note at full velocity peaks near −12 dBFS (−12.5 to
−11.8 for 55 of the programs) and a four-note chord stays at or below −3.3 dBFS. A program whose
chord would go higher is trimmed down further, which puts eight single notes between −15.0 and
−13.0: Tine Dream, Tuonela River, Glass Stairs, Poly Pluck, Hollow Pulse, Pizzicato, Winter
Cathedral and War Horn. Three sweeps are in that range too, because they grow louder after the
four seconds: Falling Sweep, Polar Wind and Wide Sweep. The peak of a resonant sweep depends on
the note, since the resonance passes over its overtones: held for 16 seconds, the single notes
C3, C4 and C5 of the sweeps peak between −15.6 and −8.9 dBFS. The sixteen newer Arp programs are
trimmed by the line that they play: four held notes at full velocity, arpeggiated for four bars
at 110 and at 140 BPM, peak between −10.6 and −8.0 dBFS with their echoes. That puts ten of
their single notes between −15.2 and −13.0. The tails of all programs end in exact silence, the
longest (Iron Vault) 13 seconds after a short note.

## Quality

- **Tuning**: the saw, pulse, triangle and sine are within 0.05 cents of the note from A2 to A6,
  and the ladder whistles within 5 cents of its cutoff from 250 Hz to 4 kHz.
- **Aliasing**: every edge of a waveform is replaced with the integral of a cubic B-spline over
  four samples, as in Otava. On the notes C7 and G7 the part of the output below 12 kHz that is
  not a harmonic is under −67 dB for the saw and the pulse and under −95 dB for the triangle and
  the sine. Over the whole band it is about −46 dB for the saw and the pulse, from mirror images
  just under half the sample rate. A fixed three-tap filter after the voices makes up for the
  treble that this smoothing takes away.
- **Filter**: with noise through it and no resonance, the ladder is 12 dB down at the cutoff,
  48 dB down two octaves above it and 24 dB more an octave on.
- **Clicks**: notes start from the level the voice is at, stolen voices and `silence` fade, knobs
  and gains run in straight lines through each 16-sample block, and the tests compare the largest
  move between two samples around each of these events with the steady sound.
- **Timing**: notes start on the sample they are due, whatever block sizes the audio thread asks
  for. `clear` forgets queued notes, `silence` fades everything including the echoes and the
  reverb within 3 ms, and `finish` waits until the output has been under −90 dBFS for longer than
  the echoes and the tank of the reverb run.
- **Numbers**: the envelopes end at exact zero, a silent synth stops computing and clears its
  delay lines, and smoothed controls snap to their target, so nothing decays into denormal
  numbers.
- **Memory**: the numbers that a block reads and writes sit in typed arrays, and the oscillator
  loops call nothing, because in V8 a number in a field of an object, or one that goes through a
  call that was not inlined, is put on the heap. Before this the worst patch spent a sixth of its
  time in the garbage collector; now it allocates about 2 MB for a second of audio.

## Measured cost

Node 22.23 on an Apple M5 Max, one thread, 48 kHz, eight held notes, with the effects of each
program:

- The slowest programs (Glass Horizon, Frost Choir, Organ Loft, Kullervo Dawn, Winter Cathedral,
  Iron Vault: two to four layers, ensemble and reverb) render 40 times faster than real time, the
  fastest polyphonic ones 58 times.
- A patch built to be the worst case (eight voices of four layers, pulse and saw, sub, noise,
  high-pass, PWM, the ensemble, the echo and the reverb) renders 28 to 31 times faster than real
  time: about 3.5% of one core.
- The longest that a block of 128 samples took in those runs was 1.4 ms of the 2.7 ms it has,
  once, in a program that otherwise needs 0.06 ms; the worst patch stayed under 0.3 ms.
- The first program with one voice renders 170 times faster than real time; a silent track
  costs nothing.

Other sessions were running tests on the same machine during the measurement (load average 11),
and the numbers moved by about 15% between runs. Otava's worst patch measured 25 to 33 times
faster than real time on the same machine in the same hour.

In the browser pane of the desktop app (Chromium, 44.1 kHz, the dev server) a track played a
chord of three notes in a loop for three minutes while the programs were switched: Kullervo
Dawn, four pads in a row, Iron Vault, Rooftop Brass, Hollow Pulse, Ladder Bass and Tine Dream.
The audio clock stayed with the wall clock to within 3 ms over 78 seconds, and the underrun
counter of the audio context (`playbackStats`) did not move after the first second. In that
first second it counted 11 underruns of 64 ms together, and it counted exactly the same with an
Otava track on a freshly loaded page, so they belong to the start of the audio context and not
to the engine. The audio thread was not profiled, and eight voices of four layers were not
played in the browser.

## Credits

Two published designs are followed. Both sources give equations and block diagrams; no code is
taken from them or from any implementation of them, so no licence text applies.

- Vadim Zavalishin, _The Art of VA Filter Design_ (Native Instruments, rev. 2.1.2, 2020),
  chapters 3 and 5: the ladder solved without a delay in its loop, the saturation at the solved
  input of its first stage, and the trapezoidal state variable filter of the high-pass.
- Jon Dattorro, "Effect Design, Part 1: Reverberator and Other Filters", _Journal of the Audio
  Engineering Society_ 45(9), 1997: the plate of its figure 1 with the delay lengths and output
  taps of its table 2, scaled to the sample rate.

The band-limited edges of the oscillators, the note queue and the echo are Otava's, copied so
that the folder stands by itself.

## What is estimated, not modelled

- No circuit is modelled. The ladder is the linear four-pole with one saturation at its input,
  not a transistor ladder with a nonlinearity in every stage, and it is not oversampled: with
  Drive up, or at the top of Resonance, the saturation makes harmonics that fold back on high
  notes. No test bounds that.
- The amounts of drift, the detune places of the layers, the sweeps of the ensemble and the
  make-up gains are chosen by hand to give useful ranges. They are not measurements of any
  instrument.
- The envelopes are exponential curves with times chosen for the panel, not those of a
  particular envelope chip.
- The reverb decays a little slower than the panel says where it is short: a setting of 1 s
  measures 1.4 s, 2 s measures 2.1 s and 8 s measures 8.8 s.
- The loudness of the programs is matched by peak level only, so sustained pads are louder to
  the ear than plucks at the same trim.

## What was not verified by ear

Nothing was. The session that built Kullervo cannot listen. Pitch, detune width, drift, aliasing,
the slope and the whistle of the ladder, envelopes, glide, the fade-in of the vibrato, echo
timing, reverb time, levels and the absence of clicks are verified by numbers from offline
renders, and in the browser only that the track plays, the level at the output moves, the audio
context reports no underruns and the console stays free of errors. Whether the pads are massive, whether the brass swells and the basses convince,
whether the ensemble and the plate are lush or only wide and long by the numbers, and how the
level trims compare by ear with the other instruments all need a listener. The program values
are first drafts from synthesis knowledge and should be tuned by ear.

## Known gaps

- The controls have no automation lanes; the host turns them through `set`.
- The LFO is one for all voices, so a held chord has one vibrato, though each note fades it in
  for itself.
- There is no oscillator sync, cross-modulation or second LFO, and the noise has no colour
  control.
- Control-rate values (pitch, cutoff, the LFO) are updated every 16 samples on a grid that
  starts with each render call. A host that asks for blocks that are not a multiple of 16
  samples gets the same sound, but not the same samples as one that does.
- A change of program while notes sound keeps the phases of the playing voices.
- `order` is 30, after Otava (10) and Ukko (20). Another engine that picks the same number is
  listed beside it in an order that the registry does not promise.

## In Rust

The studio bundles the signal model in Rust ([`native/crates/kullervo`](../../../native/crates/kullervo), [ADR 0035](../../../docs/adr/0035-rust-instrument-cores.md)) as WebAssembly. Of 336 renders, which are the phrase of `parity.test.ts` with every program at two pitches and two rates, 331 have the same samples as in TypeScript and the others differ by less than −190 dBFS. It takes 82 % of the time in Node.
