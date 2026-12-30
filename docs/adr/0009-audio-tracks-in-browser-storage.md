# ADR 0009: Audio tracks keep their sound in the browser and the project holds references

Status: accepted for the instrument rack spike, 2026-12-30. Recording was tried with a generated input only, and nobody has listened to a take.

Changed by [ADR 0014](0014-aeon-file-as-zip-archive.md): an `.aeon` file carries the sounds, the browser keeps them under the hash of their file in place of a random ID, and the schema version is 2.

Changed by [ADR 0017](0017-gain-and-fades-of-audio-clips.md): clips have a gain and fades, several files come in at once, and a WAV file can be 256 MB.

Context: the owner wants tracks that play a waveform: an imported WAV or MP3, or a take recorded from an input device. A project is a JSON document of integer ticks that is saved in the browser, exported as an `.aeon` file and sent to the server for AI edit proposals. Sound is megabytes of samples per minute. The hosted product has no storage for user files, the privacy page promises what leaves the browser, and no upload may happen without a decision on storage, cost and consent.

Decision: the samples of an audio track stay in the browser that imported or recorded them, and the project describes them.

- A track has `kind: 'midi' | 'audio'`. An audio track has the sound `audio`, no patterns and no editor.
- The project gains two optional lists. `audio` describes each recording: an ID, a name, its length in frames, its sample rate, its channels and up to 512 peaks for drawing. `audioClips` places a recording on a track: start and length in ticks and an offset into the recording in frames. The schema version stays 1, because both lists are optional and projects without audio are unchanged.
- The samples are stored as WAV in the IndexedDB database `aeontune-audio` under random IDs. They are in neither the saved project nor the `.aeon` file, and they are never sent to the server. The assistant does not see audio tracks.
- Edits to clips are validated transactions like every other edit: `add-audio-clip`, `update-audio-clip` and `delete-audio-clip`.
- Playback schedules clips on the audio clock from the same pump as notes, through the channel of the track. Recording runs in an AudioWorklet on the playback context, so a take is placed by the clock that played the song, with an allowance for input latency.
- An import is limited to 64 MB and 10 minutes. MIDI export leaves audio tracks out.

Alternatives that were not taken: embedding the samples in the project as base64 (saved projects, undo history and AI requests would carry megabytes, and the privacy promise would break), uploading to the server (no storage, no consent flow and no cost decision exist), and the File System Access API (not available in every browser the product supports, and a permission prompt on every session).

Consequences: an `.aeon` file with audio tracks opens on another device with its clips in place and their sound missing, which the lane shows, and the user imports the files again. Clearing browser data removes the recordings, and a removed clip leaves its recording in the database until the data is cleared, because undo may bring the clip back. The audio is not scoped to the signed-in account, which the privacy page states. There is no time-stretch, so a clip does not follow a tempo change, and no input monitoring. Moving the samples to a server or into a project bundle later needs its own decision, a consent flow and a schema version.
