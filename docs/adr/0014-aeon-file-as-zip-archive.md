# ADR 0014: An .aeon file is a ZIP archive with the song and its sounds

Status: accepted by the owner and implemented, 2026-12-30 ([#133](https://github.com/aeontune/aeontune/issues/133)).

Context: an `.aeon` file is the JSON document of the project. [ADR 0009](0009-audio-tracks-in-browser-storage.md) keeps the sound of audio tracks in the browser, so a file opens on another computer with its clips in place and silent. The slice sampler ([#125](https://github.com/aeontune/aeontune/issues/125)) uses the same storage and would lose its loops in the same way. A file for backup and transfer has to be complete. There are no users yet, so the format may break.

Decision:

- **The file is a ZIP archive.** `project.json` at its root is the song, and `audio/` holds the sounds. There is no separate manifest: the project already lists its recordings.
- **The project schema becomes version 2.** Each recording in `audio` gains `file` with `sha256`, `bytes` and `format` (`wav`, `mp3`, `rx2`, `rex` or `rcy`). The version covers the project and the layout of the archive.
- **A sound is identified by the SHA-256 of its bytes.** A reader hashes the files in `audio/` and matches them to the recordings, so the names in the archive are for people and are never used as paths. The browser storage uses the same key. An import can therefore not replace another sound, a file that is used twice is kept once, and damage is noticed.
- **Sounds are kept as they were imported.** A REX or an MP3 file stays that file and is decoded when it is loaded. Takes are WAV files. The slice sampler keeps the REX file in place of the WAV copy that its spike made.
- **Built-in sounds are left out.** Drum kits and synth engines come with the app, and the licence of the 808 and 909 recordings does not extend to standalone redistribution.
- **The archive exists on export and import only.** In the browser, a project stays a JSON document with its sounds beside it, so that saving, undo and AI requests carry no audio.
- **A missing sound is reported and refuses nothing.** Export and import name the recordings without sound, and their clips stay in place. An import that fails changes neither the open project nor the stored sounds.
- **Our own small ZIP code is used**, in `shared/` so that Node tools can write files too. `project.json` is deflated with the compression streams of the platform, and audio is stored. The reader accepts both methods for every file and takes the sizes from the central directory, so an archive that another program packed again opens if `project.json` is at its root.
- **Limits hold while unpacking**, whatever the archive claims: 64 MB for `project.json`, 256 MB for one sound and 1 GB for the archive. Ten minutes of stereo at 48 kHz and 24 bits take about 173 MB, so the limit of 64 MB for an import would refuse a long take. Files that are not WAV keep that limit, and a take at a high sample rate ends before it reaches 256 MB.

Alternatives that were not taken: audio as base64 in the JSON (a third larger, and the whole file has to be parsed in memory), a separate manifest (a second list that can disagree with the project), the random IDs of recordings as keys (two files can carry the same ID with different sounds), converting every sound to WAV (larger files, and the original with its slices is lost), and a ZIP library (the writer exists since the WAV export, and the reader is small).

Consequences:

- Files and saved projects of schema version 1, and `.json` files, no longer open, and there is no migration. The projects stay in the browser until its data is cleared. Sounds that were stored under random IDs go with the unused sounds.
- An `.aeon` file contains the imported files with their metadata and the takes from the microphone. Sharing it shares them, also where a loop has a licence that forbids it. The privacy page says so. Nothing is uploaded.
- An MP3 file is decoded by the browser that opens it, and decoders can differ by a few milliseconds at its start.
- The example songs become binary files. They are still built from sources and compared by content.
- Sounds that no project uses stay until the user chooses **Remove unused sounds** ([#139](https://github.com/aeontune/aeontune/issues/139)). Nothing goes automatically, because Undo and unsaved projects of other tabs may still need a sound. A tab that runs version 0.1.83 does not say that it is open.

This replaces the part of ADR 0009 that keeps sound out of the `.aeon` file and stores it under random IDs. The rest of ADR 0009 stands.
