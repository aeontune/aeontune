# ADR 0020: The master bus is plain code in an AudioWorklet, and its first stage is a true-peak limiter

Status: implemented for phase 1 of [#158](https://github.com/aeontune/aeontune/issues/158), 2026-12-31. The owner merged it in [#164](https://github.com/aeontune/aeontune/pull/164), and it is in the app since version 0.1.97. Nobody has judged it by ear yet, and the owner has not chosen between the alternatives of the issue for the later phases.

Context: behind the master fader the mix went through a `DynamicsCompressorNode` that the docs called the limiter. It has no stated ceiling, it adds a make-up gain of 3.23 dB that cannot be set, it delays the sound by 6 ms that nothing counted, and it cannot be tested in Node. The saved mix does not clip, but it is quiet, and nothing in the studio measured its loudness. A finalizing chain is planned on this place: tape, noise reduction, a glue and a multiband compressor, an enhancer, and a loudness target on save. Every one of them is judged against the ceiling and the meters of the limiter, so the limiter comes first.

Decision:

- **The master bus is one AudioWorklet processor, and its stages are plain code in `client/effects/`.** It is in the module of the channel reverb and compressor ([ADR 0016](0016-sidechain-before-inserts.md)), so playback loads nothing more. The stages are tested in Node, and playback and an offline render run the same code. `client/master-bus.ts` puts the processor behind the master fader.
- **The limiter is a look-ahead brickwall with true-peak detection.** It finds the peaks of the wave from four times the sample rate with the interpolation of the true-peak meter in `shared/loudness.ts`, so the limiter and the meter agree on what a peak is. The channels share one gain. The ceiling is −1 dBTP, which is what streaming services ask for.
- **The gain is held across a peak and reached as a mean.** The gain that a peak needs is held from before the 24 samples that the peak is made of until behind them, and the gain falls to it over a look-ahead of 1.5 ms as the mean of two running means. So the gain is never above what a sample around it needs, it is level where the peak is measured, and it has no corner. It comes back with one time constant of 100 ms. A sound below the ceiling leaves with the samples it came with.
- **A fixed gain of 3.233 dB stands before the limiter.** It is the make-up gain of the old node, worked out from the code of Chromium and rounded to 3.23 in the docs. A song from before keeps its level ([alternative 9a of the issue](https://github.com/aeontune/aeontune/issues/158)).
- **The delay is known and counted.** The limiter delays the sound by its look-ahead and the reach of the interpolation: 94 frames at 48 kHz and 88 at 44.1 kHz, which is 2 ms. A saved mix leaves these frames out, so it starts on the first tick like the files of a multitrack save. The play marker, the place that the lyrics are tapped to, the part that a recorded take leaves out and the timestamps of MIDI notes and of the MIDI clock count with it.
- **The limiter reports to the page ten times a second**: the energy of the last 100 ms of its output behind the K-weighting of ITU-R BS.1770, and its lowest gain. The master strip shows the loudness of the last 3 seconds and the most that the limiter turned down in the last second. Only playback asks for the reports. The dialog of **Save WAV** measures the saved samples themselves: the loudness of the whole file and its true peak.
- **Without audio worklets, playback falls back to the old compressor node and a save stops with an error.** This is what the channel effects and the synth engines do: playback goes on with less, and a file is never made with another sound than the one that was asked for. The 6 ms of the fallback stay uncounted, as they were.
- **A multitrack save and a pattern save have no master bus**, as before. Their renders do not make the processor.
- **Nothing is saved yet.** The ceiling and the gain are fixed, the project has no `master` object, and the schema version is not touched.

Alternatives that were not taken:

- Keeping the native node (3a): no ceiling that can be stated or tested, and the hidden gain and delay stay.
- A limiter on sample peaks (3b): simpler and cheaper, but a wave can pass full scale between two samples that are below it. The test with a sine whose peaks fall between the samples shows 3 dB of that.
- Limiting the sound itself at four times the sample rate: the limited sound is filtered once more on the way down, which moves the peaks again, and it costs more filters for every frame than the detector alone.
- A sample-peak limiter in playback and a true-peak limiter in the save (the option under 3c): what is heard would not be what is saved. The detector skips the interpolation while the samples are too low for a peak between them to reach the ceiling, which makes a quiet mix cheap without two kinds of limiter.
- Meters from an `AnalyserNode` on the page: it holds two thirds of a second at most and is read when the page finds time, so it cannot give a loudness over 3 seconds.
- A fallback that is the fixed gain alone: a loud mix would clip at the output of the computer.

Consequences:

- The three example songs keep their loudness within 0.01 LU and their true peak within 0.01 dB, because they stay below the ceiling. Their mix is the same samples as before to −87 dB, earlier by the 288 frames of the old node, with one difference: in the first tenth of a second of a song the old node had not reached its make-up gain yet. The first sample was 2.5 dB below it and the sound 40 ms later 0.5 dB. The first notes are at their level now.
- A song that drove the old node sounds different. Above −8 dBFS behind the master fader the old node already turned down, and the limiter does nothing up to −4.2 dBFS there, where the gain of 3.233 dB reaches the ceiling. A steady sine at 0 dBFS behind the fader came out at −2.0 dBFS and comes out at −1.0 dBTP now.
- The ceiling holds as the meter of the project measures it. On the worst cases of the tests and on 60 generated signals far above the ceiling the output was at most 0.00002 dB above it, which is the rounding of 32-bit samples. A meter with another interpolation can read a few hundredths of a decibel more or less.
- The limiter adds work to the audio thread of every playback. In Node on an Apple M5 Max it took 0.9% of real time for noise that is always above the ceiling and 0.15% for a quiet mix. On a phone it is not measured.
- The later stages (NR, Tape, Glue, Multiband, Enhancer, the loudness gain) go into the same processor before the limiter, and their settings need the `master` object of the project, edits with undo and the `.aeon` format. That is phase 2 and later, and each needs the owner's choice in the issue first.
- The release of 100 ms and the look-ahead of 1.5 ms are first values that nobody has listened to. They are constants in `client/effects/limiter.ts`.
