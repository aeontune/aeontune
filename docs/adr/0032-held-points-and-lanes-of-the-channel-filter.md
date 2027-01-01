# ADR 0032: A point of a lane can hold its value, and the channel filter has lanes beside an instrument filter

Status: proposed, 2027-01-01 ([#211](https://github.com/aeontune/aeontune/issues/211), [#214](https://github.com/aeontune/aeontune/issues/214)). It adds to [ADR 0021](0021-lanes-of-an-instrument-filter.md) and [ADR 0025](0025-lanes-for-controls-of-an-instrument.md). Verified by measurement, and nobody has judged it by ear yet.

Names have changed since: TB-303 is Hiisi ([ADR 0034](0034-names-apart-from-ids.md)).

Context: a bass that follows a recording has a cutoff of its own on every sixteenth. The points of a lane are joined by straight lines, so a step took two points, one right before the jump and one at it. 4,096 points then end after 128 bars, and the error did not say that the number of points was the reason. Such a bass also needs the filter of its channel for the sections of the song. On Turso and the TB-303 that filter had no lane, because `cutoff` belongs to the instrument there.

What a long lane costs was measured first. One filter frequency with so many events over five minutes, in headless Chromium and in the WebKit of Playwright, which has the engine of Safari:

| Events | Writing them, Chromium | Writing them, WebKit | Rendering 300 s, Chromium | Rendering 300 s, WebKit |
| --- | --- | --- | --- | --- |
| 1 | 0 ms | 0 ms | 127 ms | 119 ms |
| 4,096 | 0.5 ms | 6 ms | 315 ms | 301 ms |
| 8,192 | 1 ms | 24 ms | 308 ms | 359 ms |
| 16,384 | 2 ms | 114 ms | 335 ms | 681 ms |
| 32,768 | 4 ms | 443 ms | 395 ms | 1,460 ms |
| 65,536 | 8 ms | 1,710 ms | 604 ms | 5,019 ms |

WebKit looks for the place of each event from the start of the list, so the time grows with the square of the number. Playback writes a lane once for each pass of the song, and again after an edit, on the thread that also draws the studio. The low cut writes its lane to up to four filters, and the pan to two parameters. In the file 2,048 steps take 121 kB as pairs and 85 kB as points that hold (17 and 12 kB in the archive). The editor draws only the points in view: at the smallest zoom at 1,024 pixels that was about 640 of 4,096, and an edit took about 20 ms.

Decision:

- **A point can have `hold: true`.** Its value then stays until the next point and jumps there. A point without the field leads to the next one in a straight line, as before.
- **The jump takes the last tick before the next point**, about a millisecond, and is over when that point comes. So a note on that tick starts with the new value, and a fader does not click as it would in a jump between two samples. It is exactly what a pair of points did: both spellings of a song render to the same bytes.
- **The code that writes to the audio clock gets straight lines alone.** `linePoints` in `shared/automation.ts` adds the second point, and a lane without held points goes through as it is. The knobs and the editor read the same function of time from `automationValue`.
- **The limit stays at 4,096 points**, which is now 256 bars with a value on every sixteenth. Every doubling of it takes four times as long to write in Safari.
- **The error names the lane, its track, its points and the limit.**
- **The switches of an instrument hold as they did**, with or without the field.
- **In the studio a selected point has a Hold button**, and H does the same on the keyboard. A point that is added after one that holds also holds. Recording keeps the held values around a take.
- **`channel.cutoff` and `channel.resonance` move the channel filter of a track whose sound has the lanes of its own filter**, which are Turso and the TB-303. ADR 0025 had left the name free. The values are positions from 0 to 1 on the scale of that filter, as in `cutoff` on other tracks.
- **On every other track and on a group `cutoff` stays the lane of the channel filter**, and `channel.cutoff` sleeps there, as a lane of another sound does. One filter has one lane. `npm run aeon` warns of it and names the right one.
- **The channel filter opens for its lane.** A track without a saved filter plays these lanes through a low-pass that is open, as a group does. A filter that was switched off stays off.
- **The studio names both by their owner**: Turso cutoff or TB-303 cutoff, and Filter cutoff. The list of lanes of the TB-303 has the groups Channel and TB-303, as engines have.
- **The schema version stays 2, and there is no migration.** The field is optional and the names have a form that the schema knows. Files from before open and sound as they did.

What an older version does with a new file:

- It opens the file, and **drops `hold` without a word. Steps become slides from point to point**, and a file that it saves has lost the steps.
- From 0.1.103 on it keeps `channel.cutoff` and `channel.resonance` and does not play them. Before that it drops them.

Alternatives that were not taken:

- A higher limit alone. It costs Safari time, an older version would not open the file at all, and the two points for each step stay.
- A switch for the whole lane. A lane often has both, such as steps in the verse and a sweep into the drop.
- A jump between two samples. It needs one event in place of two, but clicks on a fader, and the same steps would sound different in the two spellings.
- A new schema version, so that an older version refuses the file. The hosted app is always the newest one, and every other optional field so far was added without one.
- `channel.cutoff` on every track beside `cutoff`. Two names for one filter would need a rule for which one wins.
- Lanes for the equalizer. They belong to the lanes of channel effects, which are open.

Consequences:

- A script writes one point for a step: `song.automate('bass', 'cutoff', [1, 0.3, 'hold'], [1.0625, 0.6, 'hold'])`.
- Two points one tick apart still work and stay as they are in saved songs. Nothing rewrites them.
- When a track changes from Turso to an engine without lanes for its filter, `cutoff` moves the channel filter and `channel.cutoff` sleeps.
- No engine can have the ID `channel`.
- MIDI export has no lanes, so nothing changes there. A MIDI track plays the velocity lane with its held points.
