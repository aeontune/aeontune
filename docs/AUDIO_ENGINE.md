# Browser audio engine

High-quality audition is a product requirement, not final mastering. Separate transport and scheduling from React; use Web Audio with a lookahead scheduler anchored to AudioContext.currentTime. Evaluate Tone.js first, and custom AudioWorklet DSP only when quality/performance requires it. Handle autoplay unlock, pause, seek, loop, stop, tempo and note cleanup reliably.

## Instruments

- Owner-provided 808 and 909 kits with per-voice sample mapping; define a manifest for sample URL, MIDI pitch, gain, choke group, tuning and rights status. Load lazily and cache decoded buffers. Closed/open hats share a configurable choke group.
- Sub, analog mono bass, acid-style accent/slide, virtual analog poly/supersaw, FM-style plucks/leads, atmospheric pads and chords/stabs.
- Curated preset library first; editable key parameters (filter, resonance, envelope, unison, modulation) are proposed, not a full synth editor.

Mixer: channel gain/pan, mute/solo, master gain, basic EQ, compression, reverb, delay and ducking; avoid clipping. Preview presets are independent of exported MIDI instrument selection. Stable instrument IDs keep projects portable.

Benchmark polyphony, CPU, memory, note scheduling jitter, loading and loop behavior on desktop and iOS. Use a user gesture to resume audio, lazy sample loading and graceful errors for missing kits. Do not publish owner samples until distribution rights are confirmed; development can use generated test tones and local placeholders.
