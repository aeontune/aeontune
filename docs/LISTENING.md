# Listening review

Use this review for [#4](https://github.com/aeontune/aeontune/issues/4). It judges the deterministic generator before AI composition (#39) builds on it. Unit tests verify timing and structure, not musical quality.

## Material

The [reference briefs](../test/fixtures/reference-briefs.ts) define one song per genre. Create MIDI and .aeon files with `npm run reference:midi -- <directory>`. Import the .aeon file in **Projects** to hear the song in the studio. The studio form does not expose the seed, chord degrees or motif.

| Brief | Genre | BPM | Key | Chord degrees (zero-based) | Seed |
| --- | --- | --- | --- | --- | --- |
| Afterglow | Progressive House | 124 | F minor | 0 5 2 6 | 42 |
| Undertow | Melodic House & Techno | 123 | A minor | 0 3 5 4 | 7 |
| Skyline | Trance | 138 | D minor | 0 5 6 4 | 2024 |

## Rubric

Score each song from 1 (unusable) to 5 (would keep in a track) and write one sentence of evidence per score. Listen to one loop (bars 9–12) and then the full arrangement.

| Criterion | Question |
| --- | --- |
| Groove | Do kick, hats, clap and bass lock together and suit the genre? |
| Harmony | Do chords, bass and lead fit together, and do the chord changes flow? |
| Motif | Is the lead memorable, and does it develop? |
| Variation | Does the loop stay interesting for eight bars? |
| Arrangement | Do the breakdown, return and outro create tension and release? |
| Genre | Would a listener recognize the genre without being told? |
| DAW usefulness | Is the MIDI a useful starting point in a real project? |

Proposed acceptance: every genre averages at least 3, with no score of 1. The owner confirms or changes this threshold.

## Known limits in the generator

These follow from the code and need no listening to confirm:

- Progressive House and Melodic House & Techno produce identical notes for otherwise equal settings. Only Trance differs, and only in its bass pattern.
- The seed changes hi-hat and lead velocities only. Pitches, rhythm and structure stay the same, so different seeds are not real alternatives.
- The lead repeats one eight-step motif in every bar regardless of the current chord. The final section starts it two steps later.
- Chords are root-position triads held for almost a bar, with no voice leading or inversions.
- Drums have no fills or transitions between sections.

## Results

2026-12-29: The owner listened to all three songs in GarageBand and AeonTune. The bass was an octave too high in every genre. The owner found the songs good otherwise and asked for no other generator changes. The bass was then lowered, with E1 as its lowest note. No rubric scores were given, and the owner did not ask to hear the songs again with the E1 limit.

2026-12-29, version 0.1.68: The owner got a song from the test generator for each genre and an edit of bars 49–56 in each song: a busier bass (Progressive House), a new lead (Melodic House & Techno) and new chords with bass, pad and lead (Trance). The owner found them OK and asked for no changes. No rubric scores were given. This reviews the rule-based test generator, not AI.

| Date | Brief | Groove | Harmony | Motif | Variation | Arrangement | Genre | DAW usefulness | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
