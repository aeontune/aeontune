# Browser audio engine

## Browser playback

The studio plays compiled project ticks with Web Audio. Play or preview resumes an AudioContext directly from a gesture. A 30 ms timer queues the next 120 ms of notes against the audio clock. Loop boundaries are derived from the initial clock position. Stale events are skipped after a scheduling stall. Pause suspends the clock and stop cancels scheduled sources. An edit replaces queued onsets while preserving sounding notes, tempo and the original time reference. Notes already playing end by the range boundary. Seek starts a new range. Replacing the project, leaving the studio or signing out stops playback.

When the document is hidden the queue extends to 1.5 seconds to tolerate throttled timers. Browser or OS suspension can still interrupt playback. Resume from a gesture if necessary. A suspended clock retains its position and an advancing clock skips missed cycles.

Native Web Audio provides buffer playback, oscillator envelopes, panning and dynamics for this scope. Tone.js offers additional time and instrument abstractions, but the project already compiles tempo and note events to a single tick timeline. Revisit that choice for tempo automation or more complex signal processing. Current safeguards limit playback to 128 tracks and 256 active or scheduled voices.

The owner-approved [compact kits](../client/samples/README.md) contain 16 TR-808 sounds and 11 TR-909 sounds. The [manifest](../client/drum-kit.ts) maps channel 10 pitches to one-shots. The selected kit loads on demand, with decoded buffers reused within the open project. MIDI note velocity scales amplitude. A new closed, pedal or open hat cuts the previous hat across tracks. Unsupported drum pitches use electronic percussion. The synth presets are Sub bass, Warm pad and Glass pluck.

Track gain, pan, mute and solo use the saved project settings as their starting point. Mixer changes, master gain and kit selection are audition settings. MIDI export uses the original notes.

## Listening checks

Use the default Afterglow settings (seed 42, F minor, 124 BPM, eight bars per section) with each of the three genres. Compare bars 9–12 with each kit at 70% master volume. Check kick and bass balance, hat decay, clap attack, melodic clarity and loop timing. Test an open hat followed by a closed hat across two drum tracks. Compare the same notes at different velocities. Physical iOS startup, extended playback and subjective listening remain part of [#4](https://github.com/aeontune/aeontune/issues/4).

## Further instrument work

- Sub, analog mono bass, acid-style accent/slide, virtual analog poly/supersaw, FM-style plucks/leads, atmospheric pads and chords/stabs.
- Curated preset library first; editable key parameters (filter, resonance, envelope, unison, modulation) are proposed, not a full synth editor.

Mixer: channel gain/pan, mute/solo, master gain, basic EQ, compression, reverb, delay and ducking; avoid clipping. Preview presets are independent of exported MIDI instrument selection. Stable instrument IDs keep projects portable.

Benchmark polyphony, CPU, memory, note scheduling jitter, loading and loop behavior on desktop and iOS. Use a user gesture to resume audio, lazy sample loading and graceful errors for missing kits. Do not publish owner samples until distribution rights are confirmed; development can use generated test tones and local placeholders.
