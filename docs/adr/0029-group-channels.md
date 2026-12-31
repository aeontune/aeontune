# ADR 0029: A group is one more channel between its tracks and the master

Status: proposed, 2026-12-31 ([#192](https://github.com/aeontune/aeontune/issues/192)). Verified by measurement and in a browser. The owner has not judged it by ear yet, and has not confirmed two choices: one group for each track, and tracks of a group side by side on the timeline.

Context: a bass or a kick is often made of layers on several tracks. One compressor over all of them, one filter sweep or one fader had no place: every channel played into the master, so the layers had to be written the same lanes one by one, and a compressor on each layer hears only that layer.

Decision:

- **A project has an optional list of `groups`, and a track an optional `groupId`.** A track is in one group at most, and a group is in no other group. The schema version stays 2: a project without groups means what it meant, and there is no migration.
- **A track keeps its whole channel.** Only its output changes: it plays into the group in place of the master. The group is one more `ChannelStrip`, so it has the filter, the low cut, the equalizer, the inserts, the width, the fader, the pan and the lanes for volume, pan, low cut, cutoff and resonance of any channel. Both sets of lanes are heard, one after the other.
- **A new group changes nothing.** Its fader is at 0 dB and everything else is neutral, so a song sounds the same with and without it, apart from the rounding of the sum.
- **The tracks of a group stand next to each other in the project.** A track that joins moves behind the others, and one that leaves stands behind the group. A track that moves beyond its group takes the group along, and passes another group as a whole. The timeline and the mixer can then show a group as one block, and the order of the tracks stays one list. The alternative, a header far from some of its tracks, would leave the order alone and show nothing of what belongs together.
- **Mute and solo do not touch the tracks.** The mute of a group silences its tracks, its solo plays all of them, and a track that plays solo is heard through its group. When something else plays solo, the group is silent at its fader and its tracks go on playing into it, so a compressor that listens to the group ducks as before.
- **A sidechain can listen to a group**, by its ID in the same `sidechainTrackId`. It hears the group behind its filter, low cut and equalizer and before its inserts and fader, as it hears a track ([ADR 0016](0016-sidechain-before-inserts.md)).
- **A loop is now possible and refused.** What a group is heard with includes the inserts of its tracks. A compressor on a track in the group therefore cannot listen to that group, and neither can two groups wait for each other through compressors on their tracks. `sidechainCircle` finds this in every edit and in every file, and the menus leave such choices out. The inserts of the groups themselves come after that place, so two groups may duck each other.
- **The delay of the vocal insert adds up along the way.** The tracks of a group wait for the latest of them, the group adds its own inserts, and then every group and every other track waits for the latest of all. The lanes of a group are written later by the delay of its tracks. A compressor on a group that listens to something hears it later by the same time, so it ducks where the sound is.
- **A saved track does not have its group in it, and each group has a file of its own**, after the files of the tracks. The files of the groups and of the tracks outside them add up to the mix before the master. Without effects leaves out the inserts of the group and of its tracks, and a raw save has no groups. The other way, each track with the channel of its group, cannot work for a compressor, which hears all tracks at once.
- **Deleting a group sends its tracks back to the master.** They keep all of their own. A compressor that listened to the group is bypassed, as after the deletion of a track. A group with a locked track cannot be deleted, and a locked track does not join or leave. The group itself has no lock.
- **Joining, leaving and making a group with a track are one edit each**, and so one Undo step.

Alternatives that were not taken:

- Groups within groups, or a track in several groups. Both make a graph of the channels in place of two levels, with more ways to a loop and a mixer that is hard to read. A `groupId` on a group can come later without a change to what is saved now.
- Sends to a shared effect. It is another need, with a level for each track, and does not replace a group: a compressor on a send does not hold the layers together.
- Linked faders without a channel. They solve the level and neither the compressor nor the sweep.

Consequences:

- A compressor on a track that listens to a group whose tracks have the vocal insert ducks later than the notes by that delay, 36.6 ms, because the listener cannot play earlier than its source. A compressor on a group with the same delay is in time.
- During playback a muted track with the vocal insert still counts for the delay of its group, so that a mute does not move the song. A saved file leaves both the track and its delay out. Both start on the first tick.
- An older version of the studio drops the groups when it opens such a project, and its tracks play into the master.
- MIDI export has no groups. The tracks keep the order that they have in the project.
- Lanes for the settings of effects are not part of this.
