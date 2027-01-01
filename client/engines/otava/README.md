# Otava

Otava is a virtual-analog polysynth built around a seven-saw oscillator, in the spirit of the
trance synths of the late 1990s. The name is Finnish for the Plough, whose seven stars stand for
the seven saws. It is an instrument of its own and models no particular hardware.

The studio finds it through `client/engines/registry.ts`. A track whose sound is `otava` plays
through one voice object, which renders every note of the track on the audio thread.

## Files

| File          | What it is                                                                         |
| ------------- | ---------------------------------------------------------------------------------- |
| `engine.ts`   | The `InstrumentEngine`: identity, controls, programs, arpeggio and mono mapping    |
| `params.ts`   | The controls, their groups and the curves from a knob position to a physical value |
| `programs.ts` | 36 programs, written in seconds, hertz and switch names                            |
| `dsp.ts`      | The signal model: plain arithmetic that runs in the worklet and in Node            |
| `worklet.ts`  | The audio worklet processor around the model                                       |
| `node.ts`     | Loads the worklet and wraps the node as an `EngineVoice`                           |
| `offline.ts`  | Renders the model without an audio context, for tests and measurements             |
| `*.test.ts`   | Offline rendering tests of the sound and tests of the contract with the host       |

## Signal path

```
notes ─► up to 8 voices ─► tilt ─► level, tremolo ─► chorus ─► echo ─► soft clip ─► out (stereo)

voice:  osc 1 (stereo) ─┐
        osc 2 ──────────┼─► filter (left and right) ─► amp envelope ─► voice bus
        sub ────────────┘
```

**Oscillator 1** is the super saw: one centre saw and six side saws, each band-limited. Detune
sets the distance of the outermost saws in cents on a curve that is gentle over most of its travel
and steep at the end (1.2 ct at zero, 26 ct at half, 196 ct at full). The six sides sit at −1,
−0.57, −0.18, +0.19, +0.59 and +0.94 of that distance; the slight asymmetry keeps their beats from
lining up. Mix fades the sides in against the centre at constant power, so it changes the
character and not the loudness. Spread places three sides on the left and three on the right.
The saws run free: every note meets them at new phases, drawn from a seeded generator so that a
render repeats exactly. Oscillator 1 can also be a plain saw, a pulse with pulse width, a
triangle or white noise.

**Oscillator 2** is a saw, pulse or triangle, tuned in semitones (±24) and cents (±50). Mod
switches it to ring modulation with oscillator 1 or to hard sync, where oscillator 1 restarts its
wave. **Balance** crossfades the two oscillators at equal power, and **Sub** adds a square an
octave below.

**Filter**: a state variable filter in its trapezoidal form, as a 12 dB low-pass, band-pass or
high-pass, or two in series as a 24 dB low-pass. Cutoff runs from 20 Hz to 20 kHz. Key follow,
envelope depth (±8 octaves), velocity (up to 4 octaves) and the LFO (±4 octaves) add to it in
octaves. Resonance reaches a Q of about 17 (about 20 over the two stages of the 24 dB low-pass) without
self-oscillation, and part of the level it
adds is taken back so that turning it does not overload the mixer.

**Envelopes**: an ADSR for the filter and one for the level. The attack arrives in its time;
decay and release cover 95% of the way in theirs and reach exact silence, which frees the voice.
A voice without sustain ends when its decay does. Velocity scales the level by its square.

**LFO**: one for all voices, as a triangle, sine, falling saw, square or seeded random steps.
It runs free from 0.05 to 20 Hz, or in time with the song from one bar to a thirty-second note,
using the `bpm` that the host gives to `create`. A tempo-synced LFO restarts when a note starts
while no other is held, which keeps it on the grid of the phrase. It goes to pitch (up to an
octave), filter, level and pulse width.

**Voices**: Poly plays up to 8 notes. A ninth takes the place of the oldest, which fades over
4 ms in a spare slot while the new note starts on time. Mono and Legato play one note at a time
(`monophonic` tells the host, which then sends `slideFrom` on overlapping notes) and glide over
the Glide time; Mono starts the envelopes again and Legato lets them run. Octave shifts by ±2.

**Effects**: a stereo chorus (two delay lines swept in opposite directions) and a ping-pong echo
in time with the song (1/16, 1/8T, 1/8, 1/8D or 1/4) whose repeats lose treble and bass. A
change of the delay time bends the echoes like a tape and does not cut them.

**Output**: a soft clipper leaves everything below −3 dBFS alone and bends what is above it
under full scale, so the output is always finite and never above 0 dBFS.

## Controls

46 controls in ten groups, in panel order. Knobs show real units through `format`.

| Group      | Controls                                                                               |
| ---------- | -------------------------------------------------------------------------------------- |
| Osc 1      | Wave, Detune (± cents), Mix, Spread, PW                                                |
| Osc 2      | Wave, Semi, Fine, Mod (Off, Ring, Sync)                                                |
| Mix        | Balance, Sub, Level (dB)                                                               |
| Filter     | Type, Cutoff (Hz), Resonance, Key follow, Env depth (octaves), Velocity                |
| Filter env | Attack, Decay, Sustain, Release                                                        |
| Amp env    | Attack, Decay, Sustain, Release, Velocity                                              |
| LFO        | Wave, Sync, Rate (Hz), Pitch, Filter, Amp, PW                                          |
| Arp        | Mode (Off, Up, Down, Up-down, Random), Rate (1/4 … 1/32 with triplets), Octaves, Gate  |
| Effects    | Chorus, Chorus rate, Delay time, Feedback, Delay                                       |
| Voice      | Mode (Poly, Mono, Legato), Glide, Octave                                               |

The arpeggiator is the host's: `arpeggio(values)` hands the Arp controls to `arpeggiate` in
`shared/articulation.ts`. Otava added the Random direction (seeded, the same notes on every pass
and from every seek) and the divisions 4, 12, 24 and 32 to it. PW and its LFO depth are shared by
the pulses of both oscillators.

Knobs move smoothly (8 ms). A switch of the sound itself (the waves, the modulation, the filter
type) waits for a 2 ms dip of the voices, so it does not click either.

## Programs

36 programs. The first, Plough Pluck, is the sound of a new track. Bright Arp and Warm Pad
follow the sounds of the same name in the first sound set, which they replace.

- **Arp** (17), each with its arpeggiator set: Plough Pluck, Gate Runner, Hollow Step, Glass Bell,
  Soft Lantern, Bright Arp, Octave Hopper, Blip Stream, Night Runner, Sync Sparks, Rubber Square, Acid Thread,
  Fifth Cascade, Tin Rain, Slow Tide, Triplet Chimes, Wobble Steps
- **Lead** (5): Northern Lead, Sync Blade, Square One, Soft Whistle, Storm Lead
- **Pad** (6): Seven Sisters, Polar Strings, Dark Hall, Glass Pad, Tidal Sweep, Warm Pad
- **Bass** (4): Deep Sub, Rolling Bass, Rubber Bass, Growl Bass
- **Stab** (4): Warehouse Stab, Fifth Stab, Organ Stab, Brass Stab

Each program has a Level trim, measured by rendering at 128 BPM: one note at full velocity peaks
near −12 dBFS (−13.7 to −11.8 across the programs) and a four-note chord stays at or below
−3.3 dBFS. A program whose chord would go higher is trimmed down further, which is why some
single notes sit under −12.

## Quality

- **Aliasing**: every edge of a waveform is replaced with the integral of a cubic B-spline over
  four samples, which is one step better than the usual two-sample polyBLEP. On the notes C7 and
  G7 the part of the output below 12 kHz that is not a harmonic is under −60 dB for the saw, the
  pulse and the centre of the super saw, 50 dB better than a naive saw. Over the whole band it is
  about −40 dB, from mirror images just under half the sample rate. A fixed three-tap filter after
  the voices makes up for the treble that this smoothing takes away (−2.5 dB at 10 kHz).
- **Clicks**: notes start from the level the voice is at, stolen voices and `silence` fade, knobs
  and gains run in straight lines through each 16-sample block, and the tests compare the largest
  move between two samples around each of these events with the steady sound.
- **Timing**: notes start on the sample they are due, whatever block sizes the audio thread asks
  for. `clear` forgets queued notes, `silence` fades everything including the echoes within 3 ms,
  and `finish` waits until the output has been under −90 dBFS for longer than the echoes run.
- **Numbers**: the envelopes end at exact zero, a silent synth stops computing, and smoothed
  controls snap to their target, so nothing decays into denormal numbers.

## Measured cost

Node 22.23 on an Apple M5 Max, one thread, 48 kHz, eight held voices, with the effects of each
program:

- The slowest programs (Organ Stab, Glass Pad, Sync Sparks, Polar Strings, depending on the run)
  render 39 to 46 times faster than real time, the fastest 75 to 82 times.
- A patch built to be the worst case (super saw, synced oscillator 2, sub, chorus and echo)
  renders about 40 times faster than real time.
- A track that plays one voice costs about 0.5% of real time; a silent track costs nothing.

Three other sessions were running tests on the same machine during the measurement, and the
numbers moved by about 15% between runs. The browser was not profiled.

## What is estimated, not modelled

- The detune curve, the positions of the side saws and the mix law are designed by hand to give
  useful ranges. They are not measurements of any instrument.
- The filter is a clean digital design. It has no drive or saturation and does not self-oscillate.
- The oscillators have no analog drift, and the super saw has no high-pass under its fundamental,
  because band-limited saws leave nothing there to remove.
- The chorus is a simple two-line design, not a model of a bucket-brigade unit.
- The loudness of the programs is matched by peak level only, so sustained sounds are louder to
  the ear than plucks at the same trim.

## What was not verified by ear

Nothing was. The session that built Otava cannot listen. Pitch, detune width, aliasing, filter
slopes, envelopes, glide, echo timing, levels and the absence of clicks are verified by numbers
from offline renders, and in the browser only that the track meter moves and the console stays
free of errors. Whether the programs sound good, whether the arpeggio programs feel as different
as their settings are, and how the level trims compare by ear with the other instruments all
need a listener. The program values are first drafts from synthesis knowledge and should be
tuned by ear.

## Known gaps

- The controls have no automation lanes; the host turns them through `set`.
- Sync and ring modulation have no envelope on the pitch of oscillator 2, so a sync sweep comes
  from turning Semi, which moves in semitone steps.
- The LFO is shared by all voices and has no fade-in.
- A change of program while notes sound keeps the phases of the playing voices.

## In Rust

The studio bundles the signal model in Rust ([`native/crates/otava`](../../../native/crates/otava), [ADR 0035](../../../docs/adr/0035-rust-instrument-cores.md)) as WebAssembly. Of 144 renders, which are the phrase of `parity.test.ts` with every program at two pitches and two rates, 143 have the same samples as in TypeScript and the other one differs by less than −280 dBFS. It takes 65 % of the time in Node.
