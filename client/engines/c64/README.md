# Ahjo Kantele

Ahjo Kantele (`c64`) is the SID, the sound chip of the Commodore 64, as an instrument of the rack: the chip in its
two versions, the MOS 6581 and the 8580, and the tricks of the music routines that played it.
Unlike the other engines it models a particular piece of hardware. The model is written for this
project from published descriptions of the chip. It holds no code and no measured tables of
another emulator, and it plays no samples (see [ADR 0012](../../../docs/adr/0012-original-sid-model.md)).

The studio finds it through `client/engines/registry.ts`. A track whose sound is `c64` plays
through one voice object, which renders every note of the track on the audio thread.

## Files

| File          | What it is                                                                         |
| ------------- | ---------------------------------------------------------------------------------- |
| `engine.ts`   | The `InstrumentEngine`: identity, controls, programs and the mono mapping          |
| `params.ts`   | The controls, their groups and the curves from a knob position to a physical value |
| `programs.ts` | 57 programs, written in register values, seconds, hertz and switch names           |
| `tables.ts`   | The wave tables: waveform and pitch for each frame of a note                       |
| `chip.ts`     | The chip: registers in, sound out, one clock cycle at a time                       |
| `dsp.ts`      | The player: notes and controls in, register writes out, on a frame clock           |
| `worklet.ts`  | The audio worklet processor around the player                                      |
| `node.ts`     | Loads the worklet and wraps the node as an `EngineVoice`                           |
| `offline.ts`  | Renders the player without an audio context, for tests and measurements            |
| `*.test.ts`   | Offline tests of the chip, the player and the contract with the host               |

## Two layers

```
notes, controls ─► player (dsp.ts) ─► 25 registers ─► chip (chip.ts) ─► level ─► soft clip ─► out

chip:  voice 1 ─┐              ┌─► filter ─┐
       voice 2 ─┼─► routing ───┤           ├─► volume ─► board filters ─► resampler
       voice 3 ─┘              └───────────┘
```

A C-64 program makes music by writing the registers of the chip, most often once for every frame
of the screen, 50 times a second. The instrument keeps that split. `SidChip` knows nothing about
notes: it takes writes to its 25 registers, as at `$D400` on the machine, and gives samples.
`C64` is the music routine: it turns notes and knob positions into register writes. Vibrato,
pulse-width sweeps, filter sweeps, wave tables and arpeggios are all made of such writes, which
is why they move in steps of a frame. That stepping is a large part of the sound.

## The chip

Everything here follows the published behaviour of the chip and runs on its PAL clock of
985,248 Hz.

- **Oscillators**: three, each a 24-bit phase accumulator that adds its 16-bit frequency register
  on every clock cycle. The pitch is the register times the clock over 2²⁴, so the pitches are 0.059 Hz
  apart and the highest is 3848 Hz. Low notes are audibly a little out of tune, as on the machine.
- **Waveforms** of 12 bits: the sawtooth is the top of the accumulator, the triangle folds it,
  the pulse compares it with the 12-bit pulse width, and the noise is a 23-bit shift register
  that steps when bit 19 of the accumulator rises, with eight of its bits as the output.
- **Combined waveforms**: selecting several ties their output bits together, and a low bit pulls
  its neighbours down. The model takes the logical AND and then clears every bit that has a low
  neighbour, in one to four passes by combination and chip. That gives what is known of the
  result: triangle with pulse is thin but usable on both chips, triangle with saw is all but
  silent on the 6581 and quiet on the 8580, and all three are heard on the 8580 only.
- **Noise lock-up**: noise combined with another waveform writes the pulled bits back into the
  shift register, which falls silent until the test bit has been held long enough to refill it.
- **Sync and ring modulation** between neighbours: oscillator 1 follows oscillator 3, 2 follows
  1 and 3 follows 2. Sync restarts the accumulator when the neighbour's top bit rises. Ring
  modulation replaces the top bit that folds the triangle with the exclusive or of both top bits.
- **Test bit**: holds the accumulator at zero and the pulse high.
- **Envelope**: an 8-bit counter stepped by a 15-bit rate counter, with the 16 rate periods that
  give the 2 ms to 8 s attacks of the data sheet. Decay and release slow down below the levels
  93, 54, 26, 14 and 6, which bends their line towards an exponential curve. The sustain level
  is the sustain value times 17.
- **The late attack**: the rate counter runs on when the rate changes. If the new period is below
  the counter, the counter must wrap around its 15 bits first, up to 33 ms. This is the "ADSR
  bug" that music routines avoid with a hard restart.
- **The frozen envelope**: an attack that starts at the top wraps around to zero and stays there
  until the gate is closed and opened again.
- **Converters of the 6581**: its waveform, envelope and cutoff converters are resistor ladders
  with legs of about 2.2 times a rung and no terminating resistor. `ladder` solves that
  network, which gives uneven steps and a drop where the top bit takes over. The 8580 is ideal.
- **Offset of the 6581**: the waveform value that gives no output is `$380`, well below the
  middle. A voice therefore carries an offset that follows its envelope, which is the thump at
  the start of a 6581 note.
- **Filter**: two integrators in a loop, with low-pass, band-pass and high-pass outputs that can
  be combined, an 11-bit cutoff, a 4-bit resonance and a routing bit for each voice. Voice 3 can
  be taken out of the output while it still modulates voice 1.
- **Volume** of 4 bits, then the two RC filters between the chip and the audio socket of the
  machine: a low-pass at 16 kHz and a high-pass at 16 Hz.

The voices run every clock cycle. The filter runs on the mean of four cycles, at 246 kHz. A
Kaiser-windowed sinc filter (138 taps at 48 kHz, 128 positions between samples) resamples that to
the output rate with a stop band 72 dB down. It delays the sound by 0.28 ms.

## The player

- **Mono and Legato** stack the three oscillators of the panel on one note, as a SidStation does
  in its single mode. `monophonic` tells the host, which then sends `slideFrom` on overlapping
  notes. Mono starts the envelopes again; Legato lets them run and only moves the pitch.
- **Poly** plays three notes, a voice each, all with the sound of oscillator 1. A fourth note
  takes the voice that has played longest.
- **Arp up, down and up-down** play a chord the way the machine does: its notes take turns on one
  stack, a frame or more each, over one to three octaves. The instrument runs this arpeggio
  itself, because a frame is far shorter than the note grid of the host.
- **Frames**: the player updates the chip every 19,656 clock cycles (50.12 Hz), or 2, 4 or 8
  times as often with Speed. Each part has its own frame clock, which starts with its note, so
  the first step of a wave table always lasts a whole frame.
- **Hard restart**: two frames before a note, its voices get attack, decay, sustain and release
  of zero and the test bit. The envelope runs out, the rate counter comes to rest and the
  oscillator starts every note at the same phase. The cost is the sound of the machine: a held
  note is cut 40 ms before the next one. With Restart off notes run into each other, and an
  attack may come late.
- **Wave tables**: a waveform and a pitch for each frame of a note, relative to the note or
  fixed. 17 tables: none, two blips, a noise click, two waveform starts, eight chords and
  intervals, and a kick, a snare and a tom.
- **Envelope Delay** opens the gate of an oscillator some frames late, for layers and echoes.
- **An oscillator that is off** gives no sound but keeps running at its pitch, so it can be the
  silent partner of a sync or ring modulation.
- **Sweeps**: a vibrato with a delay, a triangle sweep of the pulse widths (a third of a cycle
  apart on the three oscillators), a filter envelope with attack, decay and sustain, an LFO to
  pitch and cutoff that runs free or in time with the song, a pitch envelope that falls to the
  note, key tracking of the cutoff and a glide.
- **Velocity**: the chip has none. The level after the chip follows the newest note.
- **Safeguard**: a voice at the top of its envelope keeps its gate when its note is struck again,
  and a voice that was released there waits for the first step down, because the chip would
  freeze such an attack at zero.

## Controls

69 controls in 14 groups, in panel order. Registers of the chip keep the range of the register.

| Group         | Controls                                                                            |
| ------------- | ----------------------------------------------------------------------------------- |
| Osc 1, 2, 3   | Wave (9 positions), Tune (±24 st), Fine (±50 ct), PW, Sync, Ring, Filter            |
| Env 1, 2, 3   | Attack, Decay, Sustain, Release (0 … 15, with the time of the data sheet), Delay    |
| Filter        | Mode (Off, LP, BP, HP, Notch, LP+BP, BP+HP, All), Cutoff (0 … 2047), Resonance      |
|               | (0 … 15), Key track, Env (± cutoff values), Attack, Decay, Sustain                  |
| Vibrato       | Rate (1 … 16 Hz), Depth (± cents), Delay                                            |
| PWM           | Rate, Depth                                                                         |
| LFO           | Wave (Triangle, Saw, Square, Random), Sync, Rate, Pitch, Cutoff                     |
| Pitch         | Env (±48 st), Time, To (All, Osc 1, Osc 2, Osc 3), Glide                            |
| Table         | Table, Speed (frames a step)                                                        |
| Voice         | Mode (Mono, Legato, Poly, Arp up, Arp down, Arp up-down), Arp speed, Arp oct, Octave |
| Chip          | Model (Early: 6581, Late: 8580), Speed (1×, 2×, 4×, 8×), Restart, Velocity, Level   |

The Cutoff shows the register value and not hertz, because the same value is another pitch on
each chip: 1024 is about 6.7 kHz on the model of the 6581 and 6.3 kHz on the 8580, but 600 is
0.55 kHz on the 6581 and 3.7 kHz on the 8580.

### Where the controls come from

The panel was chosen after a look at three SID synths. The lists of the MSSIAH and the SidStation
were read from their manuals; the manual of QuadraSID was not found, so its part rests on product
listings and reviews.

| Source                   | Taken                                                                    | Left out                                                             |
| ------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| All three                | Waveform with the combined ones, pulse width and its sweep, coarse and   |                                                                      |
|                          | fine tune, sync, ring, the 0 … 15 envelope, the multimode filter, a      |                                                                      |
|                          | filter envelope, LFO to pitch and cutoff, glide, hard restart, tables    |                                                                      |
| Elektron SidStation      | Single and poly modes, an envelope Delay for each oscillator, a filter   | Four LFOs with Lace and Add, a table editor, cutoff Wrap, a fixed    |
|                          | bypass for each oscillator, the update Speed, chord arpeggio by frames   | pitch for an oscillator, four assignable knobs                       |
| MSSIAH Mono Synthesizer  | Filter envelope with sustain, LFO in time with the song, legato slide,   | Types of hard restart, the external input, a second chip             |
|                          | velocity to level                                                        |                                                                      |
| reFX QuadraSID           | The switch between 6581 and 8580                                         | Four chips with unison, a volume for each oscillator, a modulation   |
|                          |                                                                          | matrix, quality modes                                                |

## Programs

57 programs. The first, PWM Lead, is the sound of a new track.

- **Lead** (12): PWM Lead, Loader Lead, Twin Pulse, Sync Lead, Sync Sweep, Ring Lead, Triangle
  Flute, Hollow Lead, Octave Lead, Glide Lead, Wah Lead, Lazy Lead
- **Bass** (9): Filter Bass, Pulse Bass, Click Bass, Triangle Sub, Acid Bass, Buzz Bass, Hard Bass,
  Rubber Bass, Wobble Bass
- **Arp** (10): Chord Arp, Slow Chord, Ladder Chord, Arp Pluck and Wide Chord play the chords of
  the track as arpeggios; Major, Minor and Seventh Shimmer and Octave and Fifth Bubble play a
  chord or an interval from one key through a wave table
- **Keys** (7): Pulse Pluck, Clav, Harpsichord, Ring Bell, Marimba, Soft Keys, Chip Organ
- **Pad** (5): PWM Strings, Fat Strings, Glass Pad, Notch Pad, Sweep Pad
- **Drums** (6): Kick, Snare, Tom, Hi-hat, Open Hat, Cowbell
- **FX** (8): Laser, Falling Bomb, Explosion, Pickup, Siren, Alarm, Mainframe, Wind

The names describe the technique. None is taken from a game, a tune or a composer.

Each program has a Level trim, measured by rendering at 128 BPM: one note at full velocity peaks
near −12 dBFS (−12.7 to −11.5 across the programs) and a four-note chord stays at or below
−3.3 dBFS.
The peak of a 6581 program is often the thump at the start of the note, so its held sound is
4 to 9 dB quieter than that of an 8580 program at the same trim.

## Quality

- **Pitch**: a note is within 0.3 cents of its pitch at A4, which is the step of the frequency
  register there.
- **Aliasing**: the chip is not band-limited and neither is the model, on purpose. A saw at
  3520 Hz has a partial 47 dB down at 352 Hz, which is its 280th harmonic folded around the
  clock of the chip, as on the machine. The resampler adds nothing to it: a triangle at 3 kHz
  leaves less than −60 dB at pitches below it.
- **Timing**: notes, their ends and the frames fall on the sample they are due, whatever block
  sizes the audio thread asks for, and a render repeats bit for bit. The sound follows the note
  0.28 ms later.
- **Silence**: the tail ends at exact zero a quarter of a second after the last envelope has run
  out, and a silent track computes nothing. `silence` fades everything within 3 ms.
- **Output**: a soft clipper leaves everything below −3 dBFS alone and bends what is above it
  under full scale.

## Measured cost

Node 22.23 on an Apple M5 Max, one thread, 48 kHz, three held notes of each program: the slowest
programs (Chip Organ, PWM Strings, Sweep Pad, Fat Strings) render 30 to 33 times faster than
real time, the fastest (the drums and the short keys) 46 to 48 times. A track therefore costs 2
to 3.5% of one core while it sounds, about as much as the heaviest patches of Otava, because the chip
runs a million cycles a second whatever it plays. A silent track costs nothing. Other sessions
ran tests on the same machine during the measurement. The browser was not profiled.

## What is estimated, not modelled

- **The filter of the 6581.** Its cutoff curve is one smooth S-curve from 220 Hz to 17 kHz that
  follows the shape that is published for the chip. No two 6581s agree on the numbers, and this
  is not a measurement of one. Its distortion is a first-order estimate: the signal moves the
  cutoff of each integrator by up to 500 Hz, never below the lowest cutoff, and the integrators
  flatten softly. The real filter is a network of transistors that this does not solve.
- **Resonance.** The Q runs from 0.7 to 1.7 on the 6581 and to 2.6 on the 8580.
- **Combined waveforms** follow a rule and not a measurement, as described above.
- **The 8580 filter** is a straight line from 30 Hz to 12.5 kHz without distortion.
- **Not modelled**: the external audio input, the paddle registers, the fading of a waveform
  output that is switched off, the differences between the chip revisions and the leakage that
  makes a silent 6581 hum. Only the PAL clock is offered.
- **The program values** are first drafts from knowledge of how such sounds were made.

## What was not verified by ear

Nothing was. The session that built the engine cannot listen, and it had no real chip or
recording to compare with. Pitch, envelope times, the late attack, hard restart, wave tables,
arpeggios, sweeps, levels, silence and timing are verified by numbers from offline renders. How
close the 6581 filter and the combined waveforms come to a real chip, and whether the programs
sound like the machine, need a listener who knows it.

## Known gaps

- One chip. There is no second chip for stereo, unison or more voices.
- The wave tables are fixed. There is no editor for them, and none holds a pulse width or a
  cutoff for each step.
- Poly uses the sound of oscillator 1 for every note, and its notes share the one filter.
- The controls have no automation lanes; the host turns them through `set`.
- A turned control is heard on the next frame, up to 20 ms later at the lowest Speed.

## In Rust

The studio bundles the signal model in Rust ([`native/crates/c64`](../../../native/crates/c64), [ADR 0035](../../../docs/adr/0035-rust-instrument-cores.md)) as WebAssembly. All 228 renders, which are the phrase of `parity.test.ts` with every program at two pitches and two rates, have the same samples as in TypeScript. It takes 37 % of the time in Node.
