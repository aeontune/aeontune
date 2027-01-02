# ADR 0035: Recording on the active track

Accepted 2027-01-02 in [#267](https://github.com/aeontune/aeontune/issues/267).

## Recording destination

A player needs to switch instruments while the transport runs. Editor focus can change for unrelated reasons, so the player explicitly activates one recording destination or deactivates it to stop recording. Activation alone does not start capture.

During note recording, a switch to an eligible instrument commits the previous track up to the switch tick. Only new attacks belong to the next track. Audio input and automation require a fresh start on the destination. An asynchronous input or recording result belongs to the track that started it.

## Loop passes

Overdub preserves existing notes. Replace owns the interval from the first recorded tick up to, but excluding, the stop tick. This includes rests and protects the unvisited part of a loop when recording stops early. A loop boundary closes a pass.

New Take selects the latest audio take in its group. Layer adds it to the active selection. Both keep the original recordings. A take is an audio clip with an optional `takeGroupId` scoped to its track. A clip plays unless `takeEnabled` is false. Existing clips therefore play without migration.

A take group shares the track's signal path. Playback and mix export read the same compiled selection. The project still references every take, including those excluded from playback, so reopening a song allows a different selection. Older readers that ignore take selection can play all takes.
