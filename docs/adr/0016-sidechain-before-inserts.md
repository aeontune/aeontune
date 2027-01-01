# ADR 0016: A sidechain hears a track before its inserts and its fader

Status: proposed, 2026-12-30 ([#140](https://github.com/aeontune/aeontune/issues/140)).

Since [ADR 0029](0029-group-channels.md) a compressor can also listen to a group. A loop is possible there, through a compressor on a track of the group, and is refused.

Since [ADR 0031](0031-trim-of-a-channel.md) a channel has a trim, which a sidechain hears, as it hears the filter.

Context: a channel gets a reverb and a compressor, and the compressor can listen to another track, so that a pad ducks under the kick. Until now no channel of the playback graph heard another one. Such a connection can make a loop, and Web Audio silences a loop without a delay in it. The compressor of Web Audio, `DynamicsCompressorNode`, has no input for a sidechain. A source can be muted, turned down, deleted, or left out of a multitrack save.

Decision:

- **The tap is behind the channel filter of the source, before its inserts and its fader.** Mute, solo, level and pan of the source do not change the ducking, so a muted kick still ducks. The filter does, which lets a source be narrowed to its bass.
- **No loop is possible.** The inserts of a channel come after its tap, so no compressor can change what another one hears. Two channels may listen to each other, and nothing has to be checked beyond the reference itself.
- **A compressor names its source by the ID of the track**, in the optional field `sidechainTrackId`. Without it, it hears its own channel at its place in the chain. A project whose sidechain names its own track or a missing one is invalid.
- **Deleting the source bypasses the compressor** and drops the reference, in the same edit. Its settings stay. Left on, it would press down its own channel by a threshold that was meant for the kick. The deletion is refused if the listening track is locked.
- **A source that makes no sound is silence**, such as a track of external gear. The compressor then turns nothing down and does not fall back to its own channel.
- **An AudioWorklet computes the gain, and native nodes carry the sound.** The detector drives the gain of a `GainNode`. The compressor adds no latency, keeps mono sounds mono and passes the sound on while its processor starts.
- **The reverb is a feedback delay network in the same worklet module**, computed without impulse responses, randomness or modulation. The same input gives the same tail in playback and in a file.
- **An offline render plays the sources that it does not save**, muted and without their inserts. The file of a ducked track therefore has the ducking of the mix.
- **The schema version stays 2.** The new effect types and the field are optional, and existing projects are read as before.

Alternatives that were not taken: a tap behind the fader (muting the kick would stop the ducking, and a save of one track would need the solo state of the others), a tap behind the inserts (two channels could make a loop, which would have to be found in every edit and in every file), a compressor of native nodes only (no sidechain), and a reverb with a `ConvolverNode` and computed noise (every turn of a knob would compute and swap a buffer of up to eight seconds).

Consequences:

- An overdrive or a delay on the source is not heard by the sidechain, and neither is the automation of its volume ([ADR 0018](0018-volume-and-pan-lanes-replace-the-fader.md)).
- A version of the studio from before this change refuses a project with the new effects.
- The panner of Web Audio plays a mono sound and the same sound in stereo at different levels. A reverb makes a mono channel stereo, so the inserts correct the level by the pan of the channel. Automation of the pan drives this correction as well.
- The tests of the graph check its connections, and the processors are tested as plain code. The two together run only in a browser.
