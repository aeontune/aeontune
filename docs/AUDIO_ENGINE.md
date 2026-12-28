# Browser audio engine

## Browser playback

The studio plays compiled project ticks with Web Audio. Play or preview resumes an AudioContext directly from a gesture. A 30 ms timer queues the next 120 ms of notes against the audio clock. Loop boundaries are derived from the initial clock position. Stale events are skipped after a scheduling stall. Pause suspends the clock and stop cancels scheduled sources. An edit replaces queued onsets while preserving sounding notes, tempo and the original time reference. Notes already playing end by the range boundary. Seek starts a new range. Replacing the project, leaving the studio or signing out stops playback.

When the document is hidden the queue extends to 1.5 seconds to tolerate throttled timers. Browser or OS suspension can still interrupt playback. Resume from a gesture if necessary. A suspended clock retains its position and an advancing clock skips missed cycles.

Native Web Audio provides buffer playback, oscillator envelopes, panning and dynamics for this scope. Tone.js offers additional time and instrument abstractions, but the project already compiles tempo and note events to a single tick timeline. Revisit that choice for tempo automation or more complex signal processing. Current safeguards limit playback to 128 tracks and 256 active or scheduled voices.

The owner-approved [compact kits](../client/samples/README.md) contain 16 TR-808 sounds and 11 TR-909 sounds. The [manifest](../client/drum-kit.ts) maps channel 10 pitches to one-shots. The selected kit loads on demand, with decoded buffers reused within the open project. MIDI note velocity scales amplitude. A new closed, pedal or open hat cuts the previous hat across tracks. Unsupported drum pitches use electronic percussion. The original Sub bass (triangle), Warm pad and Glass pluck presets retain their IDs. Deep sub uses a sine wave with a softer attack.

Acid bass gives the highest simultaneous pitch priority. A new onset ends the previous note. Overlapping notes glide from the preceding pitch for up to the selected slide time. Velocity above 80 opens the resonant filter further and raises the level according to Accent. Filter decay and slide times are in milliseconds.

Bright arp plays held notes on the project eighth- or sixteenth-note grid. Up / down avoids repeating the endpoints. Octave expansion deduplicates pitches and stays within MIDI bounds. A new phrase resets the pattern. Seeking into a held chord retains the original phase. Gate length never extends beyond the source note or loop boundary. The playback queue is limited to 200,000 events after expansion.

Track gain, pan, mute, solo and master gain are saved with the project. Kit selection for tracks that follow the project kit is an audition setting. MIDI export uses the original notes.

Each configured channel sums its voices into a mixer filter before gain and pan. The filter can run in low-pass or high-pass mode, with a dry path for bypass. Cutoff and resonance automation follow the audio clock continuously across notes and reset at the loop boundary. The saved settings apply before the first automation point. A bypassed filter retains its automation lanes for later use. A track with automation and no explicit channel filter keeps the original per-voice low-pass processing.

The channel has up to six serial inserts between the filter output and the fader. Delay uses feedback capped at 70% and Overdrive uses waveshaping. Each insert has a wet mix and bypass. Enabling or bypassing an insert ramps the dry and wet gains. Reordering retains the existing effect nodes, including delay tails. Moving the playback range clears those tails, and removing an insert or stopping playback disconnects its graph. Mute, solo, pan and level apply to the combined output of the inserts.

Peak meters tap the signal with analyser nodes that are created when the mixer first reads them. They do not change the audio path.

Playback and note audition request a media audio session, so an iPhone or iPad with iOS 16.4 or newer also plays in silent mode. Starting playback can stop audio from other apps.

## Listening checks

Use the default Afterglow settings (seed 42, F minor, 124 BPM, eight bars per section) with each of the three genres. Compare bars 9–12 with each kit at 70% master volume. Check kick and bass balance, hat decay, clap attack, melodic clarity and loop timing. Test an open hat followed by a closed hat across two drum tracks. Compare the same notes at different velocities. Physical iOS startup, extended playback and subjective listening remain part of [#4](https://github.com/aeontune/aeontune/issues/4).

## Further instrument work

- Analog mono bass, virtual analog poly/supersaw, FM-style plucks/leads, atmospheric pads and chords/stabs.
- Curated preset library first; editable key parameters (filter, resonance, envelope, unison, modulation) are proposed, not a full synth editor.

Mixer: channel gain/pan, mute/solo, master gain, basic EQ, compression, reverb, delay and ducking; avoid clipping. Preview presets are independent of exported MIDI instrument selection. Stable instrument IDs keep projects portable.

Benchmark polyphony, CPU, memory, note scheduling jitter, loading and loop behavior on desktop and iOS. Use a user gesture to resume audio, lazy sample loading and graceful errors for missing kits. Do not publish owner samples until distribution rights are confirmed; development can use generated test tones and local placeholders.
