# ADR 0036: Patterns that are launched live

Accepted 2027-01-02 in [#269](https://github.com/aeontune/aeontune/issues/269).

## Timing

Each track counts from the tick of its own launch: the position in its pattern is the tick of the transport since then, modulo the length of the pattern. A loop over all tracks was rejected, because lengths such as 3, 5 and 7 bars have a common loop of 105 bars, and lengths in ticks may have none that is useful.

`PatternPlay` in `shared/pattern-play.ts` holds the launches in whole ticks and has no clock, no notes and no audio. It is told from which tick on a choice can still be heard. The transport schedules from it and the launch grid draws from it, so both agree on when a switch comes. The backing of Pattern Rec can use it in the same way.

The existing `Transport` plays the launches, over a range without an end. So the tempo, MIDI clock, mixer, sidechains, groups and external gear work as they do for a song. A second transport for live playback would have needed all of these again.

## Choices

- A choice waits for the end of the cycle that plays, and for the next bar on a track that plays nothing.
- While the transport is stopped, a choice only stages a slot. Play starts all staged slots on the first beat. A click that starts playback at once was left out, since it would make a simultaneous start impossible without another control.
- The stop of a track is immediate. Empty is the way to end a pattern in time.
- To choose the pattern that plays takes back what waits, because the pattern starts over by itself.

## The project stays as it is

Launches are not project edits. In Pattern Play the mixer keeps its changes as previews and drops them when the user leaves. Automation lanes belong to places in the song, so they do not play. The rack and the note editor are hidden, because their changes are edits of the project.

A launch, a stop and a change of the mix are functions that take the IDs of a track and a pattern. A MIDI controller can call the same ones later.
