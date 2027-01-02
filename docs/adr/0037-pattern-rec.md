# ADR 0037: Recording into a pattern that loops

Accepted 2027-01-02 in [#273](https://github.com/aeontune/aeontune/issues/273).

## A pass belongs to the pattern

The recorder of the song writes what it hears at a place of the song and makes clips of its own there. Pattern Rec writes into the pattern, so the pattern changes in every place that plays it, as it does with an edit by hand. `record-pattern-pass` is an edit of its own for that. It keeps the rules of the other edits: a locked note stays as it is, and a pattern that a locked track plays is refused.

`MidiRecording` takes the keys in both cases. `recordPlace` turns the tick of the transport, which counts on without an end, into a pass and a tick of the pattern.

## Replace erases what is not played

Replace takes away every unlocked note that starts in the pass, also in a pass without a single key, and in the first one. To keep the notes until the first key was considered. It was rejected, because Replace would then mean two things, and Overdub already lets a player wait. Each pass that changed something is one Undo step, so one Undo brings back what a pass erased.

## The start of the next pass

The transport queues notes 180 ms ahead, and a pass is written at its end. The first notes of a pass would therefore still sound as they were before the last one. So the transport asks for the pattern as the running pass will leave it when it queues the start of a cycle. Nothing is written for that.

## Backing, count-in and click

The target and its backing are launches of `PatternPlay` ([ADR 0036](0036-pattern-play.md)), so each keeps its own place. The choice of the backing is no part of the project.

The count-in is optional and off at first. It is one bar of the transport in front of the launches. A key in it is not recorded, except for the last sixteenth before the first beat, which lands on that beat. The clicks go to the master bus past the channels and wait as long as the latest of them.
