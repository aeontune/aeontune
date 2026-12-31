# ADR 0026: A sampler track holds several loops, and a pattern names the one that it plays

Status: implemented for [#190](https://github.com/aeontune/aeontune/issues/190), 2026-12-31. The owner has not reviewed it yet.

Context: [ADR 0011](0011-slice-sampler.md) gave a track with Sampo one loop of up to 92 slices. A song on a breakbeat has several grooves, fills and endings, so converted songs needed 10 and 14 Sampo tracks for one drum part. They could not be mixed as one instrument, and the arrangement was hard to read.

Decision:

- **The first loop stays where it was, and the further ones are beside it.** `sampler` of a track is its first loop, as before. The optional `moreLoops` has up to 31 more, each with an `id`. A loop can have a `name`, and is called by its recording without one.
- **A pattern names its loop, and a clip plays the loop of its pattern.** The notes of a pattern are slices of one loop, so they mean nothing without it. The optional `loopId` of a pattern is the ID of a further loop. A pattern without it plays the first loop, which is what every saved pattern does.
- **Every loop has the keys from MIDI note 36 up.** The keys of one loop do not depend on the others, so a loop can be cut anew, added or removed without a change to the notes of another, and each has room for its 92 slices.
- **One track is one instrument.** The program and the controls of Sampo, the fader, the pan, the filter, the inserts and the lanes are of the track and apply to all of its loops. The slices of all loops share the 24 voices.
- **A note carries its loop to the voice.** `compileProject` puts the ID of a further loop on each note, and playback, Save WAV and `npm run render` hand it to the voice. The voice gets the loops as a map, and a recording that several loops are cut from goes to the audio thread once.
- **The schema version stays 2.** All three fields are optional, and a project without them means what it meant, so there is nothing to migrate.

What happens to the reference:

| Edit | What it does |
| --- | --- |
| Copy, make unique, resize, cut a range | The new pattern keeps the `loopId`, because it is a copy of the pattern |
| Choose another loop for a clip | A pattern that other clips play is copied first, as an edit of its notes does. A pattern that plays its loop as it was written is written again for the new one. Any other keeps its notes, which then play the slices of the new loop on the same keys |
| Change the slices or the length of a loop | Only the untouched patterns of that loop follow it |
| Remove a loop | Refused while patterns with notes play it, unless the edit says that they go too. The studio asks first and says how many. A locked note stops it |
| Remove the first loop | The next one becomes the first, and its patterns lose their `loopId` |
| Move a clip to another sampler track | The pattern plays the first loop there, as it does today, unless that track has its loop |
| Change the instrument or delete the track | The loops go, and a pattern that stays loses its `loopId` |
| Undo | Brings back the loop, its recording, the patterns and their places in one step, because each of these is one edit |

Alternatives that were not taken:

- **A list of loops in place of `sampler`.** It is more even, but it needs a new schema version and a migration of every saved project and file, and nothing would sound different.
- **The loop on the clip.** Two clips of one pattern could play different loops with the same notes, which rarely gives anything but noise. The pattern bank and a pattern that is heard alone have no clip.
- **All loops on one row of keys.** 92 keys are few for ten loops, and a new cut of one would move the notes of all after it.
- **A loop of 14 breaks in one recording.** It works today for a few short ones, but hides the names and shares the limit of 92.
- **A track that is a group of tracks.** It would be of use for other instruments too. It is a larger change, and the arrangement would still have a row for each loop.

Consequences:

- A version of the app from before this change opens such a project, drops `moreLoops` and `loopId` without a word, and plays every pattern with the first loop.
- MIDI export writes the keys, which do not tell the loops apart.
- One track plays one pattern at a time in the pattern workflow. Loops that sound together need clips on top of each other on the timeline, or two tracks.
- A setting that differs between loops, such as another filter for a fill, needs a lane, the level and pitch of the slices, or a track of its own.
