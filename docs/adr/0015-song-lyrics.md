# ADR 0015: The lyrics of a song are timed lines of the project

Status: accepted for [#143](https://github.com/aeontune/aeontune/issues/143), 2026-12-30. Built and tried in Chromium with invented words. The owner has not used it with a song yet.

Context: words were only on the notes of a speaking instrument ([ADR 0013](0013-words-on-notes.md)). A song whose vocal is a recording has no such notes, and nothing showed its words while it played. ADR 0013 turned down a lyrics track beside the notes, because an instrument that speaks needs each syllable on its note. This decision is about something else: words for people to read, at the pace of a line.

Decision: a project can have `lyrics`, a list of lines with a start and a length in ticks.

- A line has an `id`, a `text` of up to 200 characters on one row, `startTick` and `durationTicks`. It belongs to the song and not to a track or a clip. Moving a recording, changing an instrument or deleting a track leaves the lyrics alone.
- **Lines never overlap.** One line at a time is what a view that follows the song can show, and what SRT players expect. An edit that would overlap makes the earlier line shorter, and a line cannot start at the same tick as another. Validation refuses stored lines that overlap. Gaps are welcome: nothing is highlighted in them.
- A project has at most 1,000 lines. A long song has about a hundred.
- All changes are one edit type, `edit-lyrics`, with the logic in `shared/song-lyrics.ts`. An import or a tapped text replaces the lines in one Undo step, together with the sections it names.
- Lines and the words on notes are separate and are not synchronized. A line is what is sung in a phrase. A piece on a note is what an engine says, and it can be spelled as it sounds. A later tool can copy a line to the notes under it as an edit that the user starts.
- A row in square brackets, such as `[Chorus]`, is the name of a section and not sung. It can become a section on the nearest bar.

**Time.** Ticks are the time of the song, so a change of tempo moves the lines with the notes. A recording is not stretched, so its words then no longer match, as its clips do not either. SRT counts seconds of a recording, and bar 1 is seldom at its start. Import and export therefore take the time of bar 1 in the recording. The form suggests it from the first recording on the timeline. An import with a cue that cannot be used names the cue by its number and changes nothing.

**What is heard.** The view and the taps use the clock of the AudioContext less the output latency that the browser reports. A tap also takes off the time between the key event and its handler. Animation frames only decide when the view is drawn.

**Section roles.** The roles `verse`, `pre-chorus`, `chorus` and `bridge` join the list, because songs with words have them. The local generators do not choose them, and their songs are the same as before.

**Schema version.** It stays 2. `lyrics` is optional and the new roles are additions, so every existing project is valid as it is. The other direction has two limits. An app from before this change drops the lyrics when it opens and saves a project, because validation returns only the fields it knows. It refuses a project that uses a new role. The public app is always the newest one, so this concerns only open tabs and copies that somebody hosts.

**Privacy.** Lyrics stay in the browser and in the .aeon files that the user exports. A request to AI edit names its fields one by one and has no lyrics, and a test keeps it so. SRT files are read and written in the browser.

Alternatives that were not taken: words on audio clips (a clip that is cut or copied would cut or copy its words, and a song with vocals from an instrument has no clip), one text with time marks in it (every edit would parse and write the text again), a time for each word (nobody taps that by hand, and it can be added to a line later), and overlapping lines for two singers (a second list would show them better).

Consequences: MIDI export leaves the lyrics out, and lyric events are a possible later addition. The lyrics are shown in the studio only. The end of a line that nobody marked is a guess: it lasts to the next line, or at most four bars.
