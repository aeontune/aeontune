# Project data model

Draft contract. Define runtime schemas and migration tests before implementation.

A project contains schemaVersion, projectId, title, revisionId, tempo map, meter map, key/scale metadata, PPQ (proposed 480 or 960), sections, tracks, patterns, clips, harmony and optional assets. Start with constant BPM and 4/4; reserve tempo/meter maps for future support. All IDs are stable and unique; musical time uses integer ticks.

- Section: ID, label, role (intro, A/B/C, breakdown, build, drop, outro), startTick, durationTicks, energy target and chord references.
- Track: ID, name, kind (initially MIDI), instrument role, preset ID, MIDI channel policy, mute/solo, gain/pan and lock state.
- Pattern: ID, lengthTicks and note events, reusable across clips.
- Note: ID, pitch 0–127, velocity 1–127, startTick, durationTicks > 0, optional articulation and user lock.
- Clip: ID, trackId, patternId, startTick, durationTicks, repetition and optional transpose. Edit shared pattern vs. unique copy explicitly; default to unique copy for scoped AI edits.
- Harmony: time-bounded chord events with root, quality, extensions, inversion and voicing hints.
- Drum preset: stable instrument IDs mapped to MIDI note and sample asset.
- Future vocal/audio: separate clip type, lyrics/phonemes, source notes, render provider metadata and asset reference; do not store base64 audio in project JSON.

Validate references, boundaries, event ranges and revision. Allow intentional chromatic notes; harmony checks are warnings, not forced correction. Transaction history stores operations/inverses or snapshots. Seed random generation; retain realized notes as canonical, not just prompts. Export native JSON with schema version and a ZIP with referenced exportable assets where permitted.
