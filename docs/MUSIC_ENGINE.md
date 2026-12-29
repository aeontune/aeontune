# Music engine

The core is deterministic TypeScript shared by server and browser. AI creates musical intent and explicit note/motif proposals; algorithms realize repeated patterns, voicings, groove, transformations and arrangement. Do not ask a language model to emit an entire song as raw MIDI bytes.

## Pipeline

1. Parse musical brief into validated constraints (genre, BPM, key, duration, instrumentation).
2. Produce section plan, energy curve, chord events and thematic motifs.
3. Generate short phrases for drums, bass, chords, lead, pad, pluck, arp and countermelody in context.
4. Arrange phrases with repetition, meaningful variation, fills, breakdowns and transitions.
5. Compile all clips into absolute note events; validate and expose warnings.
6. Audition, edit or request scoped changes. Freeze realized notes and reproducible seed.

Style defaults (not limits): progressive house 118–126 BPM, melodic house/techno 120–132, trance 128–140. Support four-on-the-floor, offbeat hats, syncopated/rolling bass, trance offbeat bass and evolving arpeggios. Build harmonic tension and release, voice-leading and thematic development; avoid indiscriminate random notes. Allow modal borrowing and chromatic passing tones where musically intended.

Core functions: chord spelling and voicing, transpose, quantize, swing, humanize, arpeggiate, motif variation, pattern duplication, clip flattening, deterministic drum generation and MIDI validation. Humanization never violates clip limits or makes duration nonpositive. Respect user-entered and locked notes.

The generator for the three styles raises bass notes below E1 (MIDI note 28, about 41 Hz) by an octave. The limit does not apply to user-entered notes or Random Acid.

## Random Acid

`shared/random-acid.ts` ports the Random Acid Song generator of the Monolith Player. A seed determines the scale, patterns, arrangement and bar-by-bar filter positions. The port keeps the original order of random draws, so a seed gives the same patterns as Monolith. Repeated bars become repeating clips of shared patterns, split at section boundaries. Slides move from the target note to the note they leave, and filter positions become automation of the TB-303 cutoff knob.

The sound is not a copy of Monolith. Both lines use the [TB-303 model](AUDIO_ENGINE.md#tb-303), the bass with a saw and the lead with a square wave. The lead starts from a lower cutoff than in Monolith, and no drive or delay is set by default.

## Quality evaluation

Quality evaluation is a listening task as well as a test task: owner supplies reference descriptions and rates rhythmic coherence, harmonic coherence, variation, arrangement arc and usefulness in a DAW. Compare multiple seeds and save approved test fixtures. Use the [listening review](LISTENING.md) for reference briefs, the rubric and known generator limits.
