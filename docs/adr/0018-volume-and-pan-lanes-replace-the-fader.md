# ADR 0018: A volume or pan lane takes the place of the fader or the pan

Status: implemented for [#141](https://github.com/aeontune/aeontune/issues/141), 2026-12-30. Nobody has judged it by ear yet.

Context: the filter and the velocity of a track had automation lanes, and its volume and pan stood still. Finished multitrack songs need levels and places that move, on audio tracks too. A track already has a fader, a pan, mute and solo, clips with gain and fades, and a compressor on another track may listen to it, so a lane needs a clear place among them.

Decision:

- **A lane replaces the value of its control**, as the filter lanes do. The points of `volume` are the gain of the fader from 0 to 1, and those of `pan` go from 0 at the left over 0.5 in the center to 1 at the right. Before the first point the fader or the pan of the mixer applies, and the first point starts with a step.
- **Mute, and solo on another track, stand above the lane.** The lane goes on unheard, and the track comes back at the level of the place that plays.
- **Clip gain and fades multiply with it.** They belong to the clip and come first in the channel: clip, filter, inserts, fader, pan. A volume lane therefore also turns down the tails of a reverb or a delay.
- **A sidechain does not hear it.** The compressor listens before the inserts and the fader ([ADR 0016](0016-sidechain-before-inserts.md)), so a kick that is faded out still ducks the pad.
- **Points are joined by straight lines** in gain and in pan, on the audio clock. A new pass of a loop starts with the value of its first tick.
- **The level correction of the reverb follows the pan lane.** The correction is a curve over the pan, so its line gets extra points at every sixteenth of the way between the left and the right. It stays within 0.04 dB of the curve.
- **What the user does while the song plays glides over 10 ms**: an edit, a control that takes over from its lane, bypass, mute and solo. On a jump the old value holds until the new place sounds.
- **The schema version stays 2.** `volume` and `pan` are two more names in the optional lanes of a track, and `set-track-automation` edits them as it edits the others. A project without them is stored and scheduled as before.

Alternatives that were not taken: a lane that scales the fader (the fader would then trim the whole song at once, but the curve would not show the level that is heard, and the lanes would work in two ways), points in dB (they would match the scale of the fader, but silence has no place on it), and a mute lane (a volume of 0 does the same).

Consequences:

- To turn a whole automated track up or down, turn its trim ([ADR 0031](0031-trim-of-a-channel.md)), or move its points. Its fader only sets what plays before the first point.
- A version of the app from before this change opens such a project and drops the two lanes without a word, because validation leaves out fields that it does not know.
- A track whose fader is at zero counts as heard in a WAV save when its lane opens it.
- The lanes do nothing on a MIDI track, as its fader and pan do nothing. MIDI export leaves them out.
