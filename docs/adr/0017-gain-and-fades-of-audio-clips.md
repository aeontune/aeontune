# ADR 0017: Fades belong to the edges of an audio clip, and stems come in together

Status: implemented for [#142](https://github.com/aeontune/aeontune/issues/142), 2026-12-30. Nobody has judged it by ear yet.

Context: a clip of a recording played at one level with fixed fades of 4 ms, and recordings came in one at a time. Finished multitrack songs need levels and fades for each clip, and ten or more stems that start together. A stereo stem of five minutes at 48 kHz takes about 115 MB of memory when it is decoded, and 86 MB as a file with 24 bits.

Decision:

- **A clip has the optional `gainDb`, `fadeInTicks` and `fadeOutTicks`.** The gain is from −48 to +12 dB. Values that change nothing are left out, and a clip without any of them is stored and played as before. The schema version stays 2, because the fields are optional.
- **Fades are measured in ticks**, as the length of the clip is, so they fit into it at every tempo. The two together are at most as long as the clip.
- **A fade belongs to its edge.** It goes with a clip that moves. After a cut it begins or ends at the new edge with the length that it had, so a cut inside a fade still starts from silence. When a clip becomes too short for both fades, they shrink by the same share and meet.
- **Fades are straight lines** in gain. Clips of the same sound that overlap with fades of the same length keep their level.
- **A seek, a loop and the end of the song do not move a fade.** Playback that begins inside a fade begins at the level of that place, after the 4 ms that keep every cut from clicking. If a slower tempo lets the recording end before its clip, the fade-out ends with the sound.
- **Several files at once get an audio track each**, in the order of their names, from one start and as one step. The track that they were chosen for takes the first one while it is empty, and otherwise stays as it is. A file that fails is named with its reason, and the others still come in.
- **Files are read and decoded one after the other.** An import stops before the sounds of the project exceed 1 GB, which is the most that an `.aeon` file holds, or 3 GB of memory when they are decoded. That is 12 stereo stems of five minutes as WAV files with 24 bits at 48 kHz, or 20 with 16 bits at 44.1 kHz.
- **A WAV file can be 256 MB**, the size that the project and the `.aeon` file already allow for a sound, in place of 64 MB. A stem with 24 bits at 48 kHz passes 64 MB before four minutes. The limit of 10 minutes stays and is read from the header, before a file is decoded. MP3 files stay at 64 MB.

Alternatives that were not taken: fades in seconds or frames (they would stop fitting into a clip after a tempo change), fades that keep their place on the recording when a clip is cut (a cut inside a fade would start with a jump), curves for fades (nothing needs them yet, and an optional field can add them), and reading sounds from storage while they play in place of holding them decoded (the way past the memory limit, but a player of its own).

Consequences: a version of the app from before this change opens such a project and drops the gain and the fades without a word, because validation leaves out fields that it does not know. There is no command that splits a clip in two. Clips are cut at the end of the project, so an import into a project that is shorter than its stems says so.
