# Synthesised drum machines

Eight drum kits that AeonTune makes from code. They ship no recordings: every sound is rendered into a buffer when the kit loads, from oscillators, filters and seeded noise. One of them, Tuoni model, is on trial: the sounds of the recorded kit Tuoni made in code ([#227](https://github.com/aeontune/aeontune/issues/227)). The two sampled kits (Tuoni, Kaleva) are in [`client/samples/`](../samples/README.md). Of this code only [their controls](#controls-of-the-kick-the-snare-and-the-hi-hats) touch them.

| Kit | Stored sound (`presetId`) | Character |
| --- | --- | --- |
| Tuoni model | `tuoni-model` | On trial: Tuoni as a model of the circuits of its machine, fitted to the recordings that Tuoni plays |
| Mielikki | `cr-78` | Preset rhythm box of the late 1970s: soft tuned drums, noise hats, Latin percussion, metallic beat |
| Sampsa | `tr-606` | Thin and tight analogue kit, hats and cymbal from six square oscillators |
| Chip | `chip` | 8-bit console sound chip: triangle, pulse and shift-register noise in 60 Hz frames |
| Ahjo Vasara | `sid` | 6581-style home-computer voice: wave tables in 50 Hz frames through a driven filter |
| Hex | `hex` | Hexagonal-pad drum synthesiser of the early 1980s: falling pitch and closing filter |
| Kohina | `kohina` | Hi-hats of noise with a body, cut instead of fading, with short drums of other kits |
| GM | `gm` | No machine: a sound for every key of the General MIDI percussion map (35 to 81) |

**No sound here has been verified by ear.** The author of this code cannot listen. Everything below was checked by measurement only (see [What the tests measure](#what-the-tests-measure)). Expect to adjust levels, decays and tunings after listening.

## How it fits into the studio

- [`index.ts`](index.ts) has `SYNTH_KITS` and `renderDrum(kit, voiceId, sampleRate)`, which returns mono samples as a `Float32Array`. It is pure arithmetic and runs in Node. Results are cached per kit, sound and sample rate.
- `decodeKit` in [`../drum-kit.ts`](../drum-kit.ts) copies each rendered sound into an `AudioBuffer` at the sample rate of the audio context. From there on a synthesised kit is the same as a sampled one: playback, hi-hat choke, drum volumes, audition and the step editor read the same `Samples` map.
- The `voices` table in `drum-kit.ts` says which sounds a kit has, their General MIDI pitches and their level. A kit has a sound when its row has a level for the kit.
- Every sound is finished the same way (`finish` in [`dsp.ts`](dsp.ts)): an 18 Hz high-pass, a 0.5 ms fade-in from zero, a raised-cosine fade to zero at the end, and a peak of 0.89 (−1 dBFS). The kit level in the voice table then balances it.
- All noise comes from a seeded generator (`seeded`, mulberry32) or from the shift registers of the chip models, so a sound is the same on every render.

## Controls of the kick, the snare and the hi-hats

A kick has Tune, Length, Body and Fall, a snare has Tune and Length ([ADR 0023](../../docs/adr/0023-kick-and-snare-controls.md)), and the closed and the open hi-hat have Tune, Length and Tone ([ADR 0033](../../docs/adr/0033-hi-hat-controls-and-noise-hats.md)). `renderDrum` takes them as a fourth argument, a `DrumShape` in semitones, factors and decibels, and `shape.ts` turns it into a `Strike` of factors for the renderers. A shape that changes nothing gives the cached sound itself.

- **Synthesised kits:** the renderer multiplies its pitches, decay times and the time of its pitch envelope. Chip and Ahjo Vasara still work in whole video frames, so their Length moves in steps of 1/60 and 1/50 s. The kick of Mielikki has one pitch and no Fall. The noise of the chip has only pitches that are an octave apart, so Tune of its hats changes the clock of the whole chip.
- **Tuoni and Kaleva:** [`recorded.ts`](recorded.ts) takes the recording apart into a tone and a rest. The tone is the fundamental, its overtones up to the fourth and a slow offset, each with a level that moves over time, along a phase that was read from the file once and is in the code. The rest is what is left: the click and the noise. The tone is played again with another pitch, length and fall, and the rest is added as recorded. Tone and rest add up to the recording again.
- **The noise of a recorded snare** is stretched with overlapping grains of 24 ms from scattered places. The first 12 ms stay whole.
- **Body** is a gain on everything behind the click, of any kit. It rises from 4 to 24 ms after the start.
- **Recorded hats:** [`recorded-hat.ts`](recorded-hat.ts) divides the recording by its level over time, up to where it is 60 dB down. That leaves a texture at an even level. Tune reads the texture faster or slower, and Length stretches the level. While the texture lasts it stays one piece. A longer hat goes on as overlapping pieces of 24 ms from places up to 40 ms away, half of them upside down. The first 12 ms stay whole.
- **Tone** is a high shelf at 8 kHz on the finished hat of any kit. The hat keeps its energy.

Limits: the click and the noise of a recording are not tuned. After the first 10 ms the rest of the kicks is about 37 dB (Kaleva) and 41 dB (Tuoni) below the sound, and that much stays at its old pitch. A stretched snare or recorded hat is a texture made of its own noise and not a longer recording. For a hat the likeness of 30 ms to what follows within 100 ms was measured, where a loop gives 1: the recordings have 0.20 to 0.47, and at 400 % the highest is 0.57 (Tuoni, open). That is why Length has its whole range there. The open hat then lasts 1.5 s (Tuoni) and 2.4 s (Kaleva). A hit does not cut the last one, so long kicks overlap. The owner approved the prototype, and then the snare of Kaleva with a correction: its stroke had grown by up to 7 dB when it was tuned.

## Pitch map

MIDI export keeps these pitches. The first pitch is the row of the step editor and the others are aliases that play the same sound.

| Sound | Pitches | Mielikki | Sampsa | Chip | Ahjo Vasara | Hex | Kohina | GM |
| --- | --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Kick (BD) | 36, 35 | ● | ● | ● | ● | ● | ● | ● |
| Snare (SD) | 38, 40 | ● | ● | ● | ● | ● | ● | ● |
| Clap (CP) | 39 |  |  | ● | ● | ● | ● | ● |
| Closed hi-hat (CH) | 42, 44 | ● | ● | ● | ● | ● | ● | ● |
| Open hi-hat (OH) | 46 | ● | ● | ● | ● | ● | ● | ● |
| Rim (RS) | 37 | ● |  | ● | ● | ● |  | ● |
| Low tom (LT) | 41, 43 |  | ● | ● | ● | ● |  | ● |
| Mid tom (MT) | 45, 47 |  |  | ● | ● | ● |  | ● |
| High tom (HT) | 48, 50 |  | ● | ● | ● | ● |  | ● |
| Crash (CY) | 49, 57 | ● | ● | ● | ● | ● | ● | ● |
| Ride (RD) | 51, 53, 59 |  |  | ● |  |  |  | ● |
| Cowbell (CB) | 56 | ● |  | ● | ● |  |  | ● |
| High bongo (HB) | 60 | ● |  |  |  |  |  | ● |
| Low bongo (LB) | 61 | ● |  |  |  |  |  | ● |
| Mute high conga (HC) | 62 |  |  |  |  |  |  | ● |
| Open high conga (MC) | 63 |  |  |  |  |  |  | ● |
| Low conga (LC) | 64 | ● |  |  |  |  |  | ● |
| Maracas (MA) | 70 | ● |  |  |  |  |  | ● |
| Claves (CL) | 75 | ● |  | ● |  |  |  | ● |
| Tambourine (TB) | 54 | ● |  |  |  |  |  | ● |
| Güiro, in GM short güiro (GU) | 73 | ● |  |  |  |  |  | ● |
| Metallic beat, in GM open triangle (MB) | 81 | ● |  |  |  |  |  | ● |
| Chinese cymbal (CC) | 52 |  |  |  |  |  |  | ● |
| Splash cymbal (SC) | 55 |  |  |  |  |  |  | ● |
| Vibraslap (VS) | 58 |  |  |  |  |  |  | ● |
| High timbale (TH) | 65 |  |  |  |  |  |  | ● |
| Low timbale (TL) | 66 |  |  |  |  |  |  | ● |
| High agogo (AH) | 67 |  |  |  |  |  |  | ● |
| Low agogo (AL) | 68 |  |  |  |  |  |  | ● |
| Cabasa (CA) | 69 |  |  |  |  |  |  | ● |
| Short whistle (WS) | 71 |  |  |  |  |  |  | ● |
| Long whistle (WL) | 72 |  |  |  |  |  |  | ● |
| Long güiro (GL) | 74 |  |  |  |  |  |  | ● |
| High wood block (WH) | 76 |  |  |  |  |  |  | ● |
| Low wood block (WO) | 77 |  |  |  |  |  |  | ● |
| Mute cuíca (QM) | 78 |  |  |  |  |  |  | ● |
| Open cuíca (QO) | 79 |  |  |  |  |  |  | ● |
| Mute triangle (TM) | 80 |  |  |  |  |  |  | ● |

General MIDI has no metallic beat. It uses 81 (open triangle), the nearest metal percussion. The new sounds (54, 60, 61, 73, 81) have one pitch each, so no pitch that an existing project uses changes its meaning. The hats of every kit are on 42, 44 and 46, which is what makes them choke each other.

The GM kit has all 38 rows, which cover the 47 keys from 35 to 81. Keys that share a row play one sound: both kicks (35, 36), both snares (38, 40), the closed and the pedal hat (42, 44), the pairs of toms (41 and 43, 45 and 47, 48 and 50), both crashes (49, 57) and the two rides with the ride bell (51, 53, 59). Tuoni has its high and mid conga on 62 and 63, where General MIDI has the mute and the open high conga, so those two rows have another name in the GM kit, as the güiro and the metallic beat do.

## The kits

"Modelled" below means that the code follows documented behaviour of the hardware. "Estimate" means a value chosen from descriptions of the sound and not measured from a machine or a schematic. No audio of any machine was analysed or copied, with one exception: the numbers of Tuoni model were fitted to the recordings in [`client/samples/808`](../samples/README.md), which the owner supplied.

### Tuoni model ([`tuoni-model.ts`](tuoni-model.ts))

A trial for [#227](https://github.com/aeontune/aeontune/issues/227): can the kit Tuoni, which plays recordings of a TR-808, be made in code? It has the 16 sounds of Tuoni on the same pitches, and it wears its panel. It is a kit on trial: it may still go, and a song that is saved with it would then not find its kit. So it is for listening, and not for songs that have to keep. Tuoni itself is not changed.

- **Modelled in spirit:** the structure of each circuit of the machine.
  - Kick, toms and congas are one ringing circuit: a sine that dies away and whose pitch comes down as it starts, in a fast and a slow step. It starts near the top of its wave, as a band-pass answers a pulse. The tone is pushed into a ceiling that it leans against on one side. The push falls with the level, so the overtones die before the tone, and the lean gives even overtones, as the recorded kick has them. The trigger pulse is heard as a click behind a low-pass.
  - The toms have low noise beside the tone, whose top falls by 18 dB an octave. The kick and the congas have no noise, as in the recordings.
  - The snare is two ringing circuits and noise. The upper circuit is over in a third of the time of the lower one, so it colours the stroke and does not ring on. The noise starts steeply, 24 dB an octave, and its top falls gently, with its own decay.
  - Rim and claves are short ringing circuits pushed into a ceiling that is not the same on both sides, as a diode makes it, behind a high-pass and a gate that opens in a moment and closes again.
  - The clap is noise through a band under two levels: a ramp that starts again for each of three quick claps and falls slower after the last, and a room, which is darker than the claps.
  - Hats, cymbal and cowbell come from six pulse oscillators that run all the time, rendered at four times the sample rate. The hats take a high band of them, the open one until a gate closes it. The cymbal takes its high band twice, as the machine does: for a long ring, and behind a higher high-pass for a stroke that is soon over, so its top dies before its middle. Its low band has a level of its own. The cowbell is two of the six through a narrow band around the higher one, with a level that drops fast and then rings on, and a little of the pulses past the band behind a low-pass.
  - Maracas are high noise that swells for a moment.
- **Measured from the recordings:** the six oscillators (210.2, 345.4, 486.2, 558.4, 823.7 and 851.9 Hz), read from the harmonics of the cymbal. The ring of the recorded cowbell has exactly the harmonics of two of the six, at 558.3 and 823.6 Hz. The lowest oscillator was found as its third harmonic and is the least certain. The pitch that each tuned drum ends at is read from its recording between 0.15 and 0.3 s, and the search may move it by a third of a percent only. The two tones of the snare are read in the same way, at 172.1 and 339 Hz.
- **Fitted:** every other number. `npm run fit` searches them for each sound, some thousands of tries inside ranges, so that the model comes closest to its recording by six measures at once: that of `npm run match`, the level over the whole length, what the sound has above 1, 2.5, 5, 9 and 14 kHz over three seconds, what it has in the four octaves from 60 Hz to 1 kHz over the same time, how it rings at the tones that a drum is known to have (the two of the snare), and how high it peaks above its loudest 50 ms. The numbers are in [`tuoni-model-values.ts`](tuoni-model-values.ts), which the tool writes. They are not component values, and a number at the end of its range says that the structure is not yet right there. A pitch is at the end of its range because it is held there.
- **Not modelled:** the circuits themselves, part by part. The accent, the knobs of the machine, what differs from hit to hit (the oscillators of the real hats are at another place of their cycle on every hit), and the way the closed and the open hat share one circuit.

How far each sound is from its recording, in decibels (less is closer). **Apart** is the measure of `npm run match`. For scale: the same sound of the Tuoni and the Kaleva recordings is 3 to 14 dB apart. **Top** is the difference in what the two have above 1 to 14 kHz over time.

| Sound | Apart | Top | Sound | Apart | Top |
| --- | --: | --: | --- | --: | --: |
| Kick | 1.1 | 3.9 | Mid tom | 0.9 | 0.8 |
| Snare | 2.1 | 1.9 | High tom | 1.5 | 2.7 |
| Clap | 1.0 | 1.2 | Cowbell | 2.0 | 1.2 |
| Closed hi-hat | 1.8 | 0.8 | High conga | 1.0 | 0.4 |
| Open hi-hat | 1.1 | 0.7 | Mid conga | 1.5 | 0.8 |
| Cymbal | 1.7 | 1.7 | Low conga | 1.1 | 0.1 |
| Rim | 2.5 | 2.0 | Maracas | 1.2 | 1.2 |
| Low tom | 1.3 | 0.1 | Claves | 2.0 | 3.3 |

What the numbers do not say: the measure of `npm run match` compares 24 bands up to 14 kHz over the first 0.7 s of one hit. It hears no pitch, no phase and little of the attack, and nothing that is 50 dB below the loudest band. A fit to the recording that it is measured against shows what the structure can reach, not that the drum is good.

**What the first listening found.** The owner listened to the first fit on 2027-01-01: it sounded good, with noise at the top. Nothing of that noise was in the numbers of the fit. Measured against the recordings, it was this, and each is changed in the structure and not only in a number:

| Heard as noise | Measured in the first fit | Changed |
| --- | --- | --- |
| A hiss behind the toms and the low conga | 20 to 35 dB more above 2 kHz than the recording, for 150 ms. The fit had used white noise with a gentle low-pass to fill the bands around the tone | Noise with a steep top for the toms, none for the kick and the congas |
| A cymbal that rings on too brightly | Above 9 kHz 8 dB more after 0.4 s and 17 dB more after a second: one level for the whole high band | The high band twice, with a short top |
| A room behind the clap that is too bright | 13 dB more above 6 kHz from 150 to 400 ms | A low-pass of its own for the room |
| A cowbell with too much top | 3 to 8 dB more above 8 kHz | A low-pass on what goes past the band |

The same look found three things that were not noise. The kick was 75 cents above the recording in its tail and the toms 20 to 30 cents off, because no measure of the fit heard pitch: the pitches are now held. The push of the kick did not fall with its level, so its tail had the third overtone 30 dB too loud. And the rim peaked 6 dB above the recorded one at the same level, which is a harder stroke: it has a gate that opens now, and the search hears the height of a peak. After these changes no sound has more at the top than its recording by over 4.5 dB in any band and span, counted where either is less than 50 dB down: the most is the cymbal above 14 kHz after 0.4 s. What is missing is more: the first 5 ms of the claves have 9 dB less above 14 kHz than the recording, and the snare 5 dB less. The owner listened to that second fit too.

**What the second listening found.** It sounded good, and the snare was the largest difference. Measured, its two tones were wrong and its noise a little:

- The upper tone rang for 0.15 s where the recording has it over in 0.07 s, and it was at 320 Hz, a semitone below the 339 Hz of the recording. From 30 to 100 ms the model had 14 dB too much around 315 Hz: a tone that rings on behind the stroke.
- The lower tone died in 0.14 s where the recording takes 0.19 s, so the tail was noise where the recording still has the drum.
- The noise started too gently, 12 dB an octave where the recording has some 24, and its top fell too steeply: 6 dB short at 16 kHz. Around 500 Hz, between the tones and the noise, the model had 9 dB too much behind the stroke.

The fit had traded these against each other, because the level of the whole sound was right and the measure of `npm run match` loses a tone once it is 50 dB down. The tones are held at their pitches now, the search hears how long each of them rings, and the noise has a steep start and a gentle top. Each tone follows the recording within 2 dB until it is 60 dB down. What is left: the first 4 ms have 5 to 9 dB too much around 1 kHz, and the noise is 6 dB short 200 ms after the stroke, where it is 55 dB down. The distance of the measure of `npm run match` went from 2.0 to 2.1 dB while this was put right, which says what that number is worth alone.

The search for the snare found more in the body of three other sounds, which nobody has named by ear: the low tom lacks 11 to 17 dB of what its recording has from 500 Hz to 1 kHz for 150 ms, some 45 dB down, and the cymbal and the claves have a little below 1 kHz at their start that their recordings lack.

**Nobody has listened to the third fit.** The [listening page](../spike/tuoni-compare.ts) at `/app/tuoni-compare/` plays recording and model one after the other and in beats, for the owner to decide by ear.

The controls work as in the other synthesised kits: Tune moves every pitch, the oscillators and the bands of the hats, Length every decay, and Fall the time in which the pitch of the kick comes down. The click and the noise are made again at the new pitch and length, which the [recorded kit](#controls-of-the-kick-the-snare-and-the-hi-hats) cannot do.

### Mielikki ([`mielikki.ts`](mielikki.ts))

- **Modelled in spirit:** the structure of the analogue voices. Tuned sounds (kick, bongos, conga, claves, rim, the body of the snare) are a two-pole resonator that a short trigger pulse sets ringing (`struck`), as a pulsed tuned circuit does. Hats, cymbal, snare rattle, maracas and tambourine are white noise through band-pass and high-pass filters and a decay envelope. The metallic beat, the shimmer of the cymbal and the jingle of the tambourine come from a cluster of six square oscillators through a band-pass; the cowbell is two squares through a band-pass. The güiro is a stream of ticks that speeds up from 48 to 138 per second, each ringing a band at 2.7 kHz.
- **Estimates:** every frequency, decay time, filter setting and mix level. Tunings: kick 66 Hz, snare body 215 Hz, low conga 200 Hz, low bongo 350 Hz, high bongo 520 Hz, rim 1750 Hz with 470 Hz, claves 2450 Hz, cowbell 545 and 815 Hz, metal cluster 485 to 2113 Hz.
- **Not modelled:** component tolerances, the accent circuit, the way the real hats share one noise source and envelope generator, and the filter slopes of the real circuits.

### Sampsa ([`sampsa.ts`](sampsa.ts))

- **Modelled in spirit:** closed hat, open hat and cymbal are six square oscillators that are not in tune with each other, summed, band-passed and high-passed, with a short, a medium and a long decay. The cymbal mixes a high band (7.1 kHz, long) and a low band (3.4 kHz, shorter). Kick and toms are a sine that falls a little in pitch as it starts; the snare is two short resonators and high-passed noise.
- **Estimates:** the six oscillator frequencies (245, 306, 365, 415, 437 and 619 Hz), the band centres, all decays, and the tunings (kick 58 Hz, snare 185 and 330 Hz, low tom 125 Hz, high tom 190 Hz).
- **Not modelled:** the accent, the exact filter topology and the trigger shapes.
- The squares are band-limited (polyBLEP) and rendered at twice the sample rate, because the filters keep the top of their spectrum where aliases would be heard.

### Chip ([`chip.ts`](chip.ts))

A drum is a table of register values with one row per 60 Hz video frame (`chipFrames`), which is how chip musicians write drums.

- **Modelled:** the published behaviour of the 2A03 sound chip of an 8-bit console. Timers divide a 1.789773 MHz CPU clock, so pitches snap to what an 11-bit timer can play. The triangle channel is a 32-step, 4-bit staircase without volume. The pulse channels have 8-step duty sequences (12.5, 25 and 50 %) and a volume of 0 to 15. The noise channel is a 15-bit linear-feedback shift register with the 16 documented periods, in its long mode (hiss) and its short mode (a 93-step loop that buzzes). Channel levels use the linear approximation of the chip's mixer. A 37 Hz high-pass and a 14 kHz low-pass stand in for the output stage.
- **How the drums use it:** kick and toms are the triangle falling in pitch frame by frame (the kick with a noise tick), snare is long-mode noise with a volume table and three triangle frames for body, hats and crash are long-mode noise at short periods, the ride is short-mode noise, rim, claves and cowbell are pulse blips. The triangle has no volume, so the kick and toms stop abruptly, as on the hardware.
- **Departures from the hardware:** the pulse and noise channels swing around zero instead of up from zero, which keeps a low thump out of every hat (the console's own high-pass filters remove most of it, more slowly). The frame tables themselves are new and are not taken from any game or tracker module. The delta-modulation channel, the sweep units and the length counters are not modelled.
- Each channel is integrated exactly over every output sample at twice the sample rate and then low-passed and halved, so the stair-steps of the chip are kept but folded-back aliases, which the hardware does not have, are reduced.

### Ahjo Vasara ([`ahjo-vasara.ts`](ahjo-vasara.ts))

A drum is one voice whose waveform and pitch change on every 50 Hz frame (`sidDrums`), in the manner of the wave tables of home-computer music drivers: one frame of noise for the stick, then pulse or triangle falling fast in pitch.

- **Modelled:** the published behaviour of the 6581 voice. A 24-bit phase accumulator at a 985248 Hz (PAL) clock with a 16-bit frequency register; 12-bit triangle, sawtooth and pulse waveforms; noise from a 23-bit shift register that bit 19 of the accumulator clocks, read from its eight documented output bits; ring modulation of the triangle by a second oscillator; an 8-bit envelope with the 16 documented rates whose decay slows down in steps at levels 93, 54, 26, 14 and 6.
- **Estimates:** the filter. It is a two-pole state-variable filter with a `tanh` drive in front of it for the grit of that chip, with cutoff and resonance chosen per drum. Real 6581 filters differ from chip to chip and none was measured.
- **How it differs from Chip:** 50 Hz frames instead of 60 Hz, a pulse wave with a variable width instead of a triangle for the body of the kick and toms, a filter, a ring-modulated cowbell, and an envelope that decays in 256 exponential-like steps instead of 16 linear ones. The tests compare the spectra of every shared sound.
- **Not modelled:** the combined waveforms, oscillator sync, the DC offset and DAC non-linearity of the 6581, and the three-voice mixer (one voice plays each drum).
- Rendered at twice the sample rate and halved. Some aliasing of the pulse wave remains and is accepted as part of the roughness.

### Hex ([`hex.ts`](hex.ts))

- **Modelled in spirit:** the voice of the hexagonal-pad analogue drum synthesisers of the early 1980s. A triangle-like oscillator falls in pitch under an envelope while the same gesture closes a resonant low-pass filter over noise. Toms fall from 1.8 times their pitch. Hats and cymbal are band-passed noise with a few square oscillators; the clap is three quick noise bursts and a tail; the rim is two short resonators and a noise tick.
- **Estimates:** everything numeric: tunings (kick 52 Hz, snare 172 Hz, toms 84, 120 and 166 Hz), bend depths and times, filter ranges and decays.
- The kit has a neutral name because it does not follow one particular machine.

### Kohina ([`kohina.ts`](kohina.ts))

- **New, all estimates:** the two hats. White noise through a high-pass at 300 Hz and a low-pass at 15 kHz falls by 6 dB and is then cut in 1.5 ms, after 40 ms (closed) or 200 ms (open). The hats of the other machines have little below their band and fade out. Up to 25 ms of silence follow, so that the fade that playback puts on the end of every sound misses the noise. Tune moves both filters.
- **Borrowed:** kick, snare and crash are the renders of Sampsa and the clap that of the Hex, with the levels they have there.
- The kit follows no machine. The ID is saved in projects.

### GM ([`gm.ts`](gm.ts))

A compatibility kit, not a model of anything: a drum part that was written for a General MIDI player finds a sound on every key. It belongs to the [General MIDI instrument](../engines/general-midi/README.md) in purpose, and works on any drum track.

- **Borrowed:** 18 sounds are the renders of the other kits, sample for sample. Kick, snare, clap, the three toms and the crash come from Hex, the closed and open hat from Sampsa, and rim, cowbell, bongos, low conga, maracas, claves, tambourine and short güiro from Mielikki. Their levels are those of the kit they come from.
- **New, all estimates:** 20 simple sounds from the same building blocks. Ride, Chinese cymbal and splash are five square oscillators that are not in tune, band-passed, with noise. The triangles are three resonators at 4480, 6120 and 9300 Hz, ringing for about a second or damped. Congas and timbales are a tuned resonator with a short noise slap (mute conga 320 Hz, open conga 300 Hz, timbales 520 and 350 Hz with a ringing shell). Agogos (1180 and 790 Hz) and wood blocks (1100 and 760 Hz) are two resonators each. The cabasa is a short burst of high noise. The whistles are a tone that flutters in pitch and level. The long güiro and the vibraslap are streams of ticks that ring a band near 2.8 kHz, speeding up for the güiro and slowing down for the vibraslap. The cuícas are a tone that glides up in pitch.
- **Not modelled:** any real instrument. The pedal hat is the closed hat, the ride bell is the ride, and the second kick, snare and crash of General MIDI are the first.

## Levels

Each level in the voice table was computed, not chosen by ear: it brings the loudest 50 ms of the sound (RMS) to about that of the same kind of sound in Tuoni and Kaleva kits at their levels (kick 0.19, snare 0.10, toms 0.13, hats 0.05, cymbal 0.06, percussion 0.05 to 0.12). Equal RMS is not equal loudness, in particular for the bright chip sounds, so these are a starting point.

## Render time

Measured in Node 22.23.5 on an Apple M5 Max, at 48 kHz, in a fresh process (nothing warmed up): all 56 sounds of the five machines, 19.3 seconds of audio, render in **about 80 ms** (five runs: 78 to 96 ms, while other work was running on the machine). Mielikki 25 ms, Sampsa 8 ms, Chip 16 ms, Ahjo Vasara 21 ms, Hex 9 ms. A second render in the same process takes about 45 to 50 ms. The 38 sounds of the GM kit, 15.3 seconds of audio, take another 75 to 79 ms in a fresh process (three runs); the kit renders its borrowed sounds again and does not share the cache of the kit they come from.

In the browser pane of the desktop app on the same machine, `decodeKit` for the five machines took 58 ms at 44.1 kHz (with Mielikki already rendered) and 83 ms at 96 kHz. The GM kit was not timed in the browser.

Playback loads every kit before it starts, so this is paid once per page load and sample rate on the main thread; after that `renderDrum` returns the cached samples. `decodeKit` lets the page answer between the sounds once 4 ms of rendering have passed, so the page stands still for the longest sound of a kit and not for the whole kit. A slower machine will take longer; that was not measured.

### Tuoni model against its recording

Measured before the decision of issue 227, because the recording goes once the model replaces it. In the browser pane of the desktop app (Chrome 156) on an Apple M5 Max, a production build from a local server, at 48 kHz, three page loads. The **Measure** button of the [listening page](../spike/tuoni-compare.ts) takes the same numbers in any browser.

| | Recording | Model |
| --- | --- | --- |
| Download at first use | 16 files, 663 kB gzipped (1288 kB) | 3.3 kB gzipped, in the bundle of the app |
| Kit ready, first time on a page, without a network | 15 to 17 ms | 35 to 42 ms |
| Kit ready again | 8.3 to 8.6 ms | 25 to 26 ms |
| Longest that the page stands still while it loads | 3.2 to 3.3 ms | 16 to 17 ms |
| Kick with a knob turned: median (slowest) | 10 ms (36 ms) | 1.1 ms (4.0 ms) |
| Snare with a knob turned | 3.0 ms (8.0 ms) | 0.5 ms (1.2 ms) |
| Closed hi-hat with a knob turned | 0.4 ms (5.3 ms) | 0.9 ms (3.1 ms) |
| Open hi-hat with a knob turned | 0.8 ms (11 ms) | 2.4 ms (7.7 ms) |
| Audio buffers of the loaded kit | 2.1 MB | 1.8 MB |

- **The same:** playing. Both are an `AudioBuffer` once loaded, and the engine cannot tell them apart.
- **The model is ahead:** nothing to download, a turned kick in a tenth of the time and a turned snare in a sixth, and no step of a knob takes longer than 8 ms where the recording takes up to 36 ms.
- **The recording is ahead:** loading without a network, by some 20 ms, and how long the page stands still for it. A recording is decoded beside the page. The model is computed by the page: 16 to 17 ms in one piece, which is the cymbal, 2.3 s of six oscillators at four times the sample rate. The length and the tone of a recorded hat are nearly free, and the model renders the hat again in 1 to 5 ms.

The page stood still for 34 ms when this was first measured. Two changes halved it, and neither changes a sample of the model: the page answers between the sounds, and the hats and the cymbal filter each band as a whole (`Biquad.run`), which brought the cymbal from 21 to about 14 ms once the code is warm. In a fresh Node process the 16 sounds take about 60 ms as before, because most of a first render is the engine warming up.

Over a network, measured once: on the PR preview from the same machine, the first use of the recording took 359 ms, which is 673 kB in 16 files, and that of the model 47 ms. Every other number was as in the table.

Not measured: a phone or a slow machine, Safari and Firefox, and a slow connection.

## What the tests measure

[`drum-synth.test.ts`](drum-synth.test.ts) and [`../drum-kit.test.ts`](../drum-kit.test.ts) stand in for listening, with helpers in [`spectrum.ts`](spectrum.ts):

- every sound at 44.1 and 48 kHz is finite, audible, peaks at 0.89, has no DC offset, starts at zero and ends in silence, and is shorter than 0.5 s for hats and 1.5 s for the rest;
- rendering is deterministic;
- kicks, toms and tuned percussion have most of their energy in the expected pitch range, and drums of one family are ordered by pitch;
- hats are bright (spectral centroid above 5 kHz), the noise hats of Kohina are measured on their own, the open hat sounds at least three times longer than the closed one, and the cymbal longer still;
- the Chip kit steps pitch and volume once per 60 Hz frame, plays timer-quantised pitches, and its short noise mode has the pitch of a 93-step loop;
- Ahjo Vasara switches waveform and pitch once per 50 Hz frame, its envelope follows the stepped decay curve, and each of its sounds differs in spectrum from the Chip sound of the same name;
- the band-limited square and the downsampler suppress aliases;
- the GM kit has a row for every key from 35 to 81, its borrowed sounds equal those of the kit they come from, and of each pair the long sound is longer than the short one (triangles, whistles, güiros, cuícas, congas);
- the controls ([`shape.test.ts`](shape.test.ts)): a shape that changes nothing gives the same samples, the pitch and the length follow, the click stays under Body, a tuned recording keeps the level of its stroke, and the ends of the ranges are finite and end in silence. The hats of every kit get longer, shorter, higher, lower, brighter and darker, a recorded hat at 400 % repeats itself no more than the limit that the test states, and the hats of Kohina reach down to 300 Hz and end at once;
- the model of Tuoni ([`test/tuoni-model.test.ts`](../../test/tuoni-model.test.ts)): every sound is as close to its recording as the table above says, in the measure of the match and at the top over time, as loud at its level and with a peak as high, the tuned drums and the snare ring within a fifth of a semitone of their recordings, each of the two tones of the snare rings as long as in the recording, no tuned drum has a hiss behind it that its recording lacks, the overtones of the kick die before its tone, the top of the cymbal dies before its middle, the cowbell has the lines of two of the six oscillators, and Tune and Length are followed;
- the kit table: stored ids, `trackKit`, `drumRows`, distinct pitches, a renderer and a balanced level for every row, unchanged Tuoni and Kaleva rows, and `decodeKit` building buffers at the rate of the context.

What they cannot tell: whether a sound is pleasant, whether it resembles the machine it is named after, and whether the kits sit well in a mix.
