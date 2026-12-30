# General MIDI

The 128 programs of General MIDI Level 1 as an instrument of the studio. It is a compatibility layer: a track can name a standard sound, hear an approximation of it, and export it as a Program Change that any General MIDI player understands. It is not meant to compete with the synths of the studio or with a sampled sound set.

**No program here has been verified by ear.** The author of this code cannot listen. Every value in the tone table is an estimate by description of the instrument, and everything below was checked by measurement only (see [What the tests measure](#what-the-tests-measure)). Expect programs that do not resemble their name.

The decision and its alternatives are in [ADR 0007](../../../docs/adr/0007-general-midi-compatibility-layer.md).

## Files

| File | Content |
| --- | --- |
| [`../../../shared/general-midi.ts`](../../../shared/general-midi.ts) | Names, families, program IDs, the percussion map and `trackGmProgram`. Runs in the browser and in Node, and MIDI export reads it. |
| [`engine.ts`](engine.ts) | The `InstrumentEngine` that the registry finds: id `general-midi`, label General MIDI, listed after the synths. |
| [`programs.ts`](programs.ts) | The 128 programs of the engine, with the family as the category. |
| [`params.ts`](params.ts) | The five knobs and the hidden program value. |
| [`tones.ts`](tones.ts) | The tone table: one set of numbers for the voice per program. |
| [`levels.ts`](levels.ts) | The measured gain of each program. Generated, do not edit. |
| [`dsp.ts`](dsp.ts) | The voice and the polyphony, as plain arithmetic. |
| [`worklet.ts`](worklet.ts), [`node.ts`](node.ts) | The audio-thread processor and the voice object that playback talks to. |
| [`offline.ts`](offline.ts) | Rendering without an audio context, and the level measurement. |
| [`../../../tools/write-gm-levels.ts`](../../../tools/write-gm-levels.ts) | Writes `levels.ts`. |

No shared host file knows this engine. The registry picks the folder up, the rack draws the panel from `params`, and playback uses the voice like that of any engine.

## Programs and their IDs

`GM_PROGRAMS` in `shared/general-midi.ts` is the list: number, ID, name and family. Numbers are the ones in MIDI bytes, **0 to 127**, as channels are **0 to 15**. Lists for people count from 1, so the ID carries that number in three digits:

| Number | ID | Name | Family |
| --- | --- | --- | --- |
| 0 | `gm-001-acoustic-grand-piano` | Acoustic Grand Piano | Piano |
| 73 | `gm-074-flute` | Flute | Pipe |
| 127 | `gm-128-gunshot` | Gunshot | Sound Effects |

- `gmProgramId(number)` gives the ID of a number from 0 to 127 and throws for anything else.
- `gmProgramNumber(id)` gives the number of an ID, or `undefined`. Only the three digits decide, so a later change to the spelling of a name does not break a saved project.
- `gmFamily(number)` gives the family: programs 0 to 7 are Piano, 8 to 15 Chromatic Percussion, and so on through Organ, Guitar, Bass, Strings, Ensemble, Brass, Reed, Pipe, Synth Lead, Synth Pad, Synth Effects, Ethnic, Percussive and Sound Effects.
- `trackGmProgram(track)` gives the program that MIDI export writes for a track, or `undefined` for a track that is not a General MIDI track.

A track stores the program as the `program` of its `patch`, like any engine. A track without a patch plays and exports program 0.

## Signal path

One voice design plays every program. A program is a row of numbers for it.

```
osc 1 (sine, triangle, saw or pulse) ─┐
        ▲ phase modulation by a sine  ├─ mix ─┐
osc 2 (the same waves, ratio, detune) ┘       ├─ 2-pole low-pass ─ level envelope ─┐
white noise with its own decay ───────────────┘        ▲                           ├─ sum of voices ─ Volume ─ soft limiter ─ out (mono)
                                    filter envelope, key follow, velocity          │
LFO: vibrato on the pitch, tremolo on the level        pitch bend at the start ────┘
```

- **Oscillators.** Saw and pulse are band-limited with polyBLEP. The second oscillator has a frequency ratio and a detune in cents. A sine first oscillator can be phase-modulated by another sine with its own ratio and decay, which gives bells, electric pianos and organs. The depth is in radians and is lowered for high notes so that the sidebands stay below half the sample rate.
- **Noise** is white, with a decay of its own, for breath, hammers and the sound effects. It is scaled by the sample rate so that filtered noise has the same level at 44.1, 48 and 96 kHz.
- **Filter.** A two-pole state-variable low-pass. Its cutoff follows the key by a share per program, opens with a filter envelope (attack, decay, sustain) and closes for soft notes. Resonance runs from no peak to a quality of about 14.
- **Level envelope.** A linear attack, then an exponential fall towards the sustain and after the note. Times are T60, the time to fall by 60 dB. A release ends in exact silence. A struck or plucked program (sustain 0) rings longer in the bass and shorter in the treble.
- **LFO.** One sine per voice for vibrato and tremolo, which grows in after a delay.
- **Bend.** The note can start some semitones away from its pitch, for toms, drums and a few effects.
- **Velocity** scales the amplitude by the power 1.7 and darkens the filter.
- **Polyphony.** 16 notes sound at once. The next note takes the place of the quietest released tail, or of the oldest held note where there is no tail. The note that gives way fades in 4 ms in one of four extra slots, so nothing clicks. A struck note that has faded under a held key frees its voice.
- **Output.** The sum is mono. Above 0.7 of full scale it bends into a `tanh` curve, so a loud chord saturates softly and never leaves full scale.

Pitch, cutoff, modulation depth and the LFO are computed every 16 samples on a grid that does not depend on the block size of the caller; the envelopes and oscillators run per sample. Notes start on their own sample.

## How the programs are derived

`tones.ts` builds the table in three layers:

1. `BASE`, a plain saw with a short attack.
2. `FAMILIES`, one entry for each of the 16 families that states what the family has in common. Pianos are struck strings that fade while the tone grows darker. Chromatic percussion is a sine with inharmonic modulation. Organs are steady partials without dynamics. Guitars and the ethnic family are plucked. Basses are low, short and round. Strings are a saw with a late vibrato, ensembles two detuned saws that swell. Brass is a saw whose filter opens with the breath, reeds a narrow pulse, pipes nearly a sine with breath. Leads are a plain bright oscillator, pads slow and wide, synth effects pads and bells with long tails. The percussive family is short struck sounds with a pitch, and the sound effects are filtered noise whose color follows the key.
3. `PROGRAMS`, 128 entries that state only where a program differs from its family: another wave, a detune, a longer decay, a bend.

`GM_TONES[n]` is `{ ...BASE, ...FAMILIES[n >> 3], ...PROGRAMS[n] }`. A test checks that no two programs have the same numbers.

### Levels

Each program has a typical pitch (`note` in its tone). `measureLevels` renders that note at full velocity for two seconds and computes the gain that brings its peak to **−12 dBFS**. `levels.ts` holds the result, from 0.088 to 0.766. After any change to the voice or the tones:

```bash
npx tsx tools/write-gm-levels.ts && npx prettier --write client/engines/general-midi/levels.ts
```

A test fails when the table no longer matches the measurement. Equal peak is not equal loudness: a narrow pulse or a bell sounds quieter than a pad at the same peak. That is left to the fader until someone has listened.

## Controls

The sound of a program is a row of the table and not a position of knobs, so the panel has one section, **Sound**, with the five controllers that General MIDI players have in common. All rest at zero, and choosing a program returns them to rest.

| Knob | Range | Effect | Nearest MIDI controller |
| --- | --- | --- | --- |
| Volume | −24 to +6 dB | Level of the track's voice, before the limiter | CC 7 |
| Vibrato | 0 to ±60 cents | Added to the vibrato of the program, without its delay | CC 1 |
| Bright | −2 to +2 octaves | Moves the cutoff | CC 74 |
| Attack | ×0.25 to ×4 | Scales the attack of the level and the filter | CC 73 |
| Release | ×0.25 to ×4 | Scales the release | CC 72 |

The controllers in the last column are an analogy only. MIDI export writes the program and not the knobs.

The engine has a sixth value, `program` (0 to 127), which the panel does not draw: its parameter has `hidden: true`, a flag that the engine contract gained for this. Each program of the engine sets only that value. This is how the choice of a program reaches the audio thread through the existing `set` of a voice. A new program plays the notes that start after it, and notes that sound keep theirs.

## MIDI export

`shared/midi.ts` writes a Program Change (`0xC0 | channel`, program) at tick 0 of a track whose `presetId` is `general-midi`, after its name and before its first note. Export of any project without such a track is byte for byte what it was, and tests hold that.

- A track on channel 10 (index 9) gets no Program Change. General MIDI keeps that channel for percussion, and the pitches are the map. The [GM kit](../../drum-synth/README.md#gm-gmts) gives a drum track a sound for every key of that map.
- Tracks that share a channel share a program in every MIDI player: the last Program Change at tick 0 wins. The exporter does not move tracks to free channels.
- Bank select, controllers and the knobs of the panel are not exported.

## Measured cost

Measured in Node 22.23.5 on an Apple M5 Max at 48 kHz, in blocks of 128 frames, with 16 notes held for four seconds: the slowest programs (the three organs, which compute three sines per voice and sample) render at **32 times real time**, about 3 % of one core. The median program renders at 88 times real time. Programs that fade free their voices and cost less. The cost in the browser's audio thread was not measured, and neither was a slower machine.

All 128 tails end: the longest (Seashore) is silent 2.6 seconds after its note.

## What the tests measure

[`engine.test.ts`](engine.test.ts), [`dsp.test.ts`](dsp.test.ts) and [`../../../shared/general-midi.test.ts`](../../../shared/general-midi.test.ts) stand in for listening:

- the table has 128 names in 16 families of eight, IDs and numbers map both ways over 0 to 127 exactly once, and a project accepts every ID as the program of a patch;
- every program renders finite samples, is audible, peaks at −12 dBFS for its reference note, stays within full scale, and ends in exact silence after its note;
- levels stay within 3 dB of that at 44.1 and 96 kHz, and the lowest and highest keys and the softest note give finite, bounded output;
- families behave as described: pianos fade under a held key, organs hold their level, strings and ensembles swell, basses are low and short, the flute is nearly a sine, struck and plucked programs are short and held ones long, a tom falls in pitch;
- the voice starts a note on its sample, plays its pitch, renders the same samples every time, and nearly the same in blocks of any size (the same in multiples of 16);
- 16 notes sound at once, a 17th takes the quietest tail without a click, a chord stays within full scale, the same note sent twice sounds once, `clear` and `silence` do what the contract says;
- each knob does what its name says, and Volume turns without a click;
- [`../../../test/midi-export.test.ts`](../../../test/midi-export.test.ts): no Program Change without a General MIDI track and unchanged bytes for other sounds, the position and the three bytes of the event, program 0 by default, all 128 numbers, drum tracks unchanged, several General MIDI tracks.

What they cannot tell: whether a program resembles the instrument it is named after, whether the programs are balanced in loudness, and whether any of them is pleasant.

## Known gaps

- Nothing was listened to.
- Mono output. No pan spread, chorus or reverb of its own; the channel inserts of the track apply.
- No pitch bend wheel, sustain pedal, bank select or controllers, since the project model has none.
- The knobs have no automation lanes, as with every engine.
- One voice design cannot do everything: there are no formants for the voices and choirs, no sympathetic resonance, and the sound effects are filtered noise with envelopes.
- Level matching is by peak, see [Levels](#levels).
