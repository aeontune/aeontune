---
name: aeontune-project-sync
description: Keep the TypeScript and the Rust version of the AeonTune project model the same. Use before any change to what a project holds, how it is checked, or how it becomes notes (shared/project.ts, automation, groups, articulation, lyrics, sampler loops, clip levels), how it is edited (shared/project-edits.ts, range-edits.ts, pattern-workflow.ts) or how .aeon files open (shared/project-file.ts, zip.ts), to native/crates/aeon-project or desktop/files, and when tools/project-cases.test.ts, tools/edit-cases.test.ts, tools/file-cases.test.ts or the tests of aeon-project or aeon-files fail.
---

# Keep both project models in sync

The web version reads songs with `shared/`, and the native app with the crate `native/crates/aeon-project`. They must accept the same songs, refuse the others with the same words and give the same notes. So **one change goes into both, in the same commit**. [ADR 0036](../../../docs/adr/0036-two-desktop-versions.md) has the reason.

| What | TypeScript, `shared/` | Rust, `native/crates/aeon-project/src/` |
| --- | --- | --- |
| Fields, choices, lanes of a track | `project.ts` | `model.rs` |
| Checks, limits, sounds that were replaced | `validateProject`, `channel-effects.ts`, `channel-tone.ts`, `drum-shapes.ts`, `replaced-sounds.ts`, `song-lyrics.ts` | `validate.rs`, `text.rs` |
| Clips as notes, fades of recordings | `compileProject`, `clip-level.ts` | `compile.rs` |
| Mono notes and the arpeggiator | `articulation.ts` | `articulation.rs` |
| Values of lanes, and how points are drawn, recorded and simplified | `automation.ts` | `automation.rs` |
| Groups, sidechains, mute and solo | `track-groups.ts` | `groups.rs` |
| Words on notes | `sungLyrics` in `lyrics.ts` | `lyrics.rs` |
| Edits, locks, Undo and Redo | `project-edits.ts`, `changeLyrics` in `song-lyrics.ts` | `edits.rs`, `history.rs`, `lyrics.rs` |
| MIDI files | `exportMidi` in `midi.ts` | `midi.rs` |
| New notes and chords for bars | `range-edits.ts` | `ranges.rs` |
| The patterns of a track, and placing them | `pattern-workflow.ts` | `patterns.rs` |
| Loops of the sampler as patterns | `sampler.ts` | `sampler.rs` |
| Opening `.aeon` files, their limits and messages | `project-file.ts`, `zip.ts` | `project.rs` and `zip.rs` in `desktop/files/src/` |

Writing files, MIDI export and the generators are TypeScript alone so far.

`tools/edit-cases.ts` draws long chains of random edits from fixed seeds and writes what came of each step: the words of the refusal, or a hash of every part of the project that changed. A new kind of edit needs a maker there, and TypeScript asks for it. Put what chance seldom finds into `rare`. To search harder after a large change, raise `CHAINS` and `STEPS`, run both sides, and put the numbers back.

A change of how files open goes into `tools/file-cases.ts`. `npm run cases:files` writes its cases, and `cargo test -p aeon-files` in `desktop/` reads them.

## Change something

1. Change the TypeScript, with its test.
2. Put the new field or rule into `tools/project-cases.ts`. A new field belongs in `song`, where every value is also tried as something else. A rule between several values belongs in `rules`.
3. Write the cases and read the diff. Only the cases that you meant to change may differ.

   ```bash
   npm run cases:project
   git diff --stat native/crates/aeon-project/tests
   ```

4. Make the same change in Rust. Keep the order of the checks, because a song with two faults has to name the same one.
5. Test both:

   ```bash
   npx vitest run shared tools/project-cases.test.ts tools/edit-cases.test.ts
   (cd native && cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked -p aeon-project)
   ```

Never edit `cases.json` or `edits.json` by hand, and never change an expected answer to let Rust pass.

## Differences that are known

- JSON that is broken, or that has half of a surrogate pair in a text, gives `Invalid project JSON` in Rust.
- Numbers may differ in the last bit where a power is computed: the gain of a clip.
