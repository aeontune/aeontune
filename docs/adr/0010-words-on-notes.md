# ADR 0010: The words of a speaking instrument are on the notes

Status: accepted for the vocoder speech spike ([#124](https://github.com/aeontune/aeontune/issues/124)), 2026-12-30. Nobody has listened to the instrument yet.

Context: Vipunen is a synth engine that speaks and sings. It needs words, and an engine has only numbers: its controls and the `patch` of its track. The first plan was a text of the track that the notes step through. The owner pointed to vocal editors, where a note and its syllable are one object: moving, copying or deleting a note moves, copies or deletes what it says.

Decision: a note can carry a `lyric`, and the engine says it.

- `ProjectNote.lyric` is an optional string of up to 200 characters on one line: a syllable, a word or several words. A piece that ends in a hyphen is part of a word that the next note with words carries on. Notes that start together are one onset and share their piece. The schema version stays 1, because the field is optional and older projects need no migration.
- `compileProject` passes the words on. Playback groups the pieces of a track into words (`shared/lyrics.ts`) and hands an engine each piece with its whole word, because a piece cannot be pronounced on its own. Only an engine that declares `lyrics` gets them.
- The contract of an engine (ADR 0008) grows by two optional parts: `EngineNote.lyric`, and `InstrumentEngine.lyrics.split`, which turns a line of words into one piece for each onset in the language of the engine. An engine without them is unchanged.
- The studio writes words as a line for a pattern, above the piano roll. The line is read back from the notes and is not stored. Writing it is one `edit-notes` transaction of `update` changes, so locked notes and locked tracks stay as they are and Undo takes it back.
- What a piece sounds like is the business of the engine. Text to sounds, syllables and timing live in `client/engines/vipunen/` and run on the audio thread and in Node.

Alternatives that were not taken: a text in the patch of the track that notes step through by their order (words drift when a note is added or the song starts in the middle, and a pattern cannot have words of its own), phonemes stored on the notes (ties a project to the sound set of one engine and cannot change language), a lyrics track beside the notes (a second timeline to keep in step with the first), and a neural singing model (`docs/VOCAL_ENGINE.md` keeps that research; it needs a GPU service, licences and consent, and the security gate).

Consequences: a note edit that changes the words marks the note as written by the user, as every other edit of a note does, so generators leave it alone. Words stay in the project like every other note field: in the browser, in the .aeon file and in a project that is sent to AI edit. Privacy handling does not change. MIDI export leaves the words out; lyric events of a MIDI file are a possible later addition. A backend that is older than this change drops the field when it validates a project, because validation returns only the fields it knows. Every instrument that does not speak ignores the words, and they stay on the notes when the sound of the track changes.
