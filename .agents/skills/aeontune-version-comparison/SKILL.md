---
name: aeontune-version-comparison
description: Compare the web, the Tauri and the Rust version of the AeonTune studio in features, sound, look and behaviour. Use when someone asks how the versions differ or what a desktop version lacks, after a change to a desktop version, after an update of macOS, before a release, and when desktop-features.test.ts fails.
---

# Compare the versions of the studio

The web version is the reference. The versions and their reasons are in [ADR 0036](../../../docs/adr/0036-two-desktop-versions.md). Performance is not part of this comparison.

Compare only what the question needs, and run the tools. Do not answer from memory or from the source.

## Features

`npm run compare:features` prints [features.json](../../../docs/desktop/features.json) as a table: _same_, _different_, _missing_ or _does not apply_ for each version.

- _Same_ needs evidence: a test, or a check with its date.
- `test/desktop-features.test.ts` fails when a part of `docs/USER_INTERFACE.md` has no entry. Add an entry for the new feature, with its true status.

## Sound

```bash
npm run build:desktop:checks    # Tauri
npm run compare:versions -- examples/songs/warehouse-sunrise.aeon --out <folder>
npm run build:desktop:render    # Rust
npm run compare:versions -- examples/songs/warehouse-sunrise.aeon --version rust --out <folder>
```

It renders the song in Chromium and in the other version and compares each track _raw_ (the instrument), _dry_ (its channel without inserts) and _mixed_, and then the mix. The first of these that differs tells where to look: instrument, channel or effects. `SOUND_LIMITS` in `tools/version-sound.ts` holds the limits. The example songs hold only some of the instruments, so name the ones that were compared.

The Rust version does not have all instruments yet. The command lists the files that need a missing one and does not compare them, which often includes the mix. Repeat that list in the report. `npm run mixer-song -- <file.aeon>` writes a song that uses the whole mixer with instruments that every version has, so its mix can always be compared.

## Look and behaviour

There is no tool for this yet ([#234](https://github.com/aeontune/aeontune/issues/234)). Say that it was not compared. What was seen by hand counts as evidence for one feature on one date. Once light and dark mode exist, look at both.

## Report

1. The verdict in one sentence.
2. The differences by weight, each with its evidence and the next step.
3. What was not compared, and why.

## Rules

- Never change a limit, a status or a test so that a check passes.
- A measurement is no judgement by ear. Give the folder with the files to the owner for listening.
- A version that did not build or run is reported as not compared.
