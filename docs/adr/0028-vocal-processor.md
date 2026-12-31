# ADR 0028: One vocal processor with four stages

Status: proposed, 2026-12-31 ([#194](https://github.com/aeontune/aeontune/issues/194)). The insert is in the studio, the project, the tools and the renders. It is checked by measurement, and the owner has not judged it by ear yet.

Context: an untreated vocal recording needs a correction of its pitch, a softer S, an even level and sometimes width before it sits in a song. A channel has a compressor, a reverb, a low cut and an equalizer ([ADR 0024](0024-tone-of-a-channel.md)). It has nothing for the S and for the pitch. A correction of the pitch has to hear the sound before it can change it, so it is the first insert with a delay.

Decision:

- **One insert, `vocal`, with four stages in a fixed order**: pitch, de-esser, compressor, doubles. The pitch is read best from the sound as it was sung, an S is lowered before it can push the compressor down, and the doubles are copies of the finished voice. It takes one of the six places of a channel and has one delay.
- **Seven settings**: key, scale, Tune and Speed for the pitch, and one amount each for De-ess, Compress and Double. 0 turns a stage off. With all of them at 0 every sample passes as it came in.
- **A preset sets the five amounts** and leaves the key and the scale alone, which belong to the song: Natural lead, Hard tuned and Backing vocal.
- **What exists is used, not copied.** The compressor stage is the detector of `client/effects/compressor.ts`, with threshold, ratio and make-up from one amount. Low cut and equalizer are those of the channel strip, and the device has none of its own.
- **The pitch is read with YIN** (de Cheveigné and Kawahara, 2002) from 70 to 1100 Hz, for one voice at a time.
- **The pitch is moved by laying the periods of the voice down again at another distance** (Lent, 1989; Moulines and Charpentier, 1990). The vowels stay where they are, because each period keeps its form. Written from the papers, without foreign code and without a new dependency.
- **What has no pitch passes unchanged**: breaths, S, T and noise come out with the samples they went in with, also at the hardest tuning.
- **The de-esser measures the treble against the vowels that were sung before**, not against a fixed level, so it does the same for a quiet and a loud recording. The sound is split by a symmetric filter at 4.5 kHz into two parts that add up exactly, and only the upper one is turned down.
- **The doubles are only in the difference between the sides.** What they add to the left they take from the right, so the sum in mono is the voice without them, to the sample. They are copies of the same periods, 9 cents higher and 8 cents lower and 11 and 17 ms later.
- **Nothing runs on a clock or by chance.** The same sound gives the same samples, whatever the size of the blocks, so playback and a file from the same start agree. One thing comes from outside: a browser sometimes rounds the start of a clip to the next frame and drops its first sample. The readings of the pitch then fall one frame elsewhere, and later periods can lie a few samples apart from those in the file, less than 0.1 ms.
- **The delay is 36.6 ms for every setting**, bypass included, so that no turn of a knob moves the voice in time. All other channels wait for the slowest one: a channel gets a delay behind its pan that fills up what its own inserts do not use. The song then plays 36.6 ms later as a whole, which is added to the delay of the master bus that the play marker, the place of a tapped lyric, a recorded take and MIDI sync already count with (`client/master-delay.ts`), and a render leaves it out of the file. A project without the insert gets no delay node and plays as before.
- **A digital silence of 8192 frames, 0.17 seconds at 48 kHz, starts the pitch anew**, so a phrase comes out with the same samples wherever on the clock it begins.
- **A late insert that comes or goes while the song plays** fades the channel out for a moment and in again at its new time. Its inserts are built anew for that and lose their tails.
- **The schema version stays 2.** The effect type is new and optional, as for the reverb and the compressor.

Alternatives that were not taken:

- Separate inserts for pitch, S and doubles that a preset combines with the compressor. It would be more flexible, take four of six places, and leave the order to the user, where only one order works well. Each part is a class of its own, so a de-esser alone can become an insert later.
- Starting the clips and notes of the vocal channel earlier instead of delaying the others. It would cost no delay, but the first 37 ms of a song or a loop have no earlier, and a voice instrument that is played live cannot be early.
- A shorter delay for high voices only. The voice would move in time when the range is changed.
- A phase vocoder. It smears consonants, needs a correction of the vowels, and has a longer delay.
- A doubler with a chorus. Its position in the cycle depends on when playback began, so a file would differ from playback.
- A level that sets itself. A recording is brought to its level with the gain of the clip.

Consequences:

- A voice instrument that is played from a keyboard answers 36.6 ms later in a project with the insert, and so does every other instrument.
- The lanes for volume and pan of the vocal channel have to be written later by the same delay, because they act behind the inserts. A compressor behind the insert that listens to another track hears that track 36.6 ms early, so it belongs before the vocal insert. The sidechains are taken before the inserts ([ADR 0016](0016-sidechain-before-inserts.md)), and one delay for each listener would have to be worked out against the delay of its source.
- The wet mix has to be made inside the delay: a dry path that is not delayed would comb.
- Chords, choirs in one recording and loud bleed are no single voice. The correction is not made for them.
- The compressor works from fixed levels, so a very quiet recording needs the gain of its clip first.
- Until the first vowel after a start the de-esser does not know the level of the voice and assumes −20 dB.
- The methods were published in 1989, 1990 and 2002. Google Patents lists the patents we know of for PSOLA (EP 0363233) and for the first correction of this kind (US 5973252) as expired. This is a note, not legal advice.
- A recorded voice as the input of the vocoder Vipunen is not part of this. It needs an instrument that takes the sound of another track, which has no path in the graph today.
