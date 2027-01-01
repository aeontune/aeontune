# ADR 0024: The tone of a channel is a low cut, four bands and a width

Status: proposed, 2026-12-31 ([#188](https://github.com/aeontune/aeontune/issues/188), first part). Verified by measurement, and nobody has judged it by ear yet.

Names have changed since: TB-303 is Hiisi ([ADR 0034](0034-names-apart-from-ids.md)).

Context: a channel had one filter with two modes. Two faults in one track, such as one at 300 Hz and one at 3 kHz, could not both be corrected. The highpass of that filter has a slope of 12 dB per octave and still cuts at 80 Hz at its lowest setting, so a kick or a bass whose highpass is automated loses its low end where the filter should be off. A mono synth stays in the middle, and nothing in the mixer could widen it. Saved songs have to sound as they did.

Decision:

- **One optional field, `tone`, with optional parts**: `lowCut`, `eq`, `width`, `spread` and a `bypass` for all of it. A track without it is what it was, so the schema version stays 2 and nothing is migrated. `set-track-tone` saves it. The channel filter keeps its place, its settings and its lanes.
- **The order is instrument, filter, low cut, equalizer, inserts, width, fader, pan.** The tone corrects the sound before the effects work on it, so a reverb or a compressor gets the corrected sound. The width comes behind the inserts, so that it also counts for a reverb or a delay, and before the pan.
- **A sidechain hears the low cut and the equalizer of its source**, as it hears its filter ([ADR 0016](0016-sidechain-before-inserts.md)). The tap moves behind the equalizer and stays before the inserts, so a loop is still impossible.
- **The low cut is a Butterworth highpass of 12, 24 or 48 dB per octave** from native biquad filters, 24 where nothing is said. It has fallen by 3 dB at its frequency for every slope and has no resonance.
- **Its cutoff runs from 0 to 1 in octaves from 10 Hz to 10 kHz, and 0 is open.** Open means that the sound goes past the filters and keeps its samples. `lowCutHz` and `lowCutAt` in `shared/channel-tone.ts` translate.
- **The lane is called `lowCut` and every track has it**, the TB-303 and Turso too, whose `cutoff` lane belongs to the instrument. Where the lane stands at 0 the channel switches to the sound past the filters, over 5 ms and from the start of the next climb back, while the filters stand at 10 Hz. So the full bars of a kick with an automated low cut are the kick itself.
- **The equalizer has four bands in fixed roles**: a low shelf, two bells and a high shelf, each from 20 Hz to 20 kHz and within 18 dB, the bells with a Q from 0.3 to 10. They are native filters. Frequency, gain and Q are saved in Hz, dB and as a number, because people and tools write them.
- **Width is two controls that only change the difference of the sides.** `width` scales the difference that a stereo sound has, from 0 (mono) over 100 (as it is) to 200 %. `spread` makes a difference for a sound that has none: the middle above 200 Hz, with its phase turned by a row of all-pass filters, is added on the left and taken from the right. What one side gains the other loses, so the sum of both sides, which a mono speaker plays, is the same for every setting.
- **The width runs in the AudioWorklet of the effects** ([ADR 0020](0020-master-bus.md) has the pattern) and is one more stage behind the inserts. A mono channel becomes stereo there, and the panner of Web Audio would play it louder. A native node cannot tell a mono sound from a stereo one, and a processor can, so the correction of the reverb serves here too. Without audio worklets playback leaves the width out, and a WAV save stops with an error.
- **The chain does not know its source.** `ChannelStrip` in `client/channel-strip.ts` owns the nodes, the settings and the lanes from the filter to the pan. It gets its settings, whether it is silent, and what it plays into, and it takes whatever is connected to its input. The instruments stay in the transport. A bus that several tracks play into can own the same chain, and nothing of such a group is built here.
- **What is neutral is not in the graph.** Filters and processors are made when a part is first turned, so a song without tone costs one gain node for each channel.

Alternatives that were not taken:

- More modes, bands or a deeper lowest cutoff in the channel filter: every saved cutoff and lane would change its meaning.
- Low cut and equalizer as inserts: their order could be chosen, but they would use up the six places, and a sidechain would not hear them. No insert has a lane today.
- A free list of bands with types: more general, and more to handle in the panel and in a file. Four roles cover the two corrections of the issue and both ends.
- A low cut that only moves to 10 Hz when it is open: its level is right there, but the steep slopes turn the phase of a kick by up to a fifth of a circle, which matters when another track plays the same bass.
- A single width control that also spreads: it would change stereo sounds that only need their own difference scaled.
- A short delay on one side (Haas) or a chorus as spread: the first colors the sum in mono and can be heard as an echo, the second moves.
- Compensating the level of the spread: a wider sound is louder in stereo, by up to 3 dB at 100 %, but turning it down would change the sum in mono.

Consequences:

- Lanes for the bands, the width and the slope do not exist. They belong to the second part of the issue, with the lanes of effects.
- A version of the app from before this change opens such a song and drops the tone and the lane without a word.
- The spread puts single overtones more to one side than to the other. Over an octave of noise the sides stay within 3.5 dB of each other at 60 %, and over all of it they are even. A single high sine can stand clearly to one side.
- A **Without effects** save keeps the tone, as it keeps the filter. A **Raw** save leaves it out.
