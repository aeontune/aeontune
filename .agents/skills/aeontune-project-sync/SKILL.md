---
name: aeontune-project-sync
description: Keep the TypeScript and the Rust version of the AeonTune project model the same. Use before any change to what a project holds, how it is checked, or how it becomes notes (shared/project.ts, automation, groups, articulation, lyrics, sampler loops, clip levels) or how .aeon files open (shared/project-file.ts, zip.ts), to native/crates/aeon-project or desktop/files, and when tools/project-cases.test.ts, tools/file-cases.test.ts or the tests of aeon-project or aeon-files fail.
---

# Keep both project models in sync

The web version reads songs with `shared/`, and the native app with the crate `native/crates/aeon-project`. They must accept the same songs, refuse the others with the same words and give the same notes. So **one change goes into both, in the same commit**. [ADR 0036](../../../docs/adr/0036-two-desktop-versions.md) has the reason.

| What | TypeScript, `shared/` | Rust, `native/crates/aeon-project/src/` |
| --- | --- | --- |
| Fields, choices, lanes of a track | `project.ts` | `model.rs` |
| Checks, limits, sounds that were replaced | `validateProject`, `channel-effects.ts`, `channel-tone.ts`, `drum-shapes.ts`, `replaced-sounds.ts`, `song-lyrics.ts` | `validate.rs`, `text.rs` |
| Clips as notes, fades of recordings | `compileProject`, `clip-level.ts` | `compile.rs` |
| Mono notes and the arpeggiator | `articulation.ts` | `articulation.rs` |
| Values of lanes | `automation.ts` | `automation.rs` |
| Groups, sidechains, mute and solo | `track-groups.ts` | `groups.rs` |
| Words on notes | `sungLyrics` in `lyrics.ts` | `lyrics.rs` |
| Opening `.aeon` files, their limits and messages | `project-file.ts`, `zip.ts` | `project.rs` and `zip.rs` in `desktop/files/src/` |

Edits, writing files, MIDI export and the generators are TypeScript alone so far.

A change of how files open goes into `tools/file-cases.ts`. `npm run cases:files` writes its cases, and `cargo test -p aeon-files` in `desktop/` reads them.

## Change something

1. Change the TypeScript, with its test.
2. Put the new field or rule into `tools/project-cases.ts`. A new field belongs in `song`, where every value is also tried as something else. A rule between several values belongs in `rules`.
3. Write the cases and read the diff. Only the cases that you meant to change may differ.

   ```bash
   npm run cases:project
   git diff --stat native/crates/aeon-project/tests/cases.json
   ```

4. Make the same change in Rust. Keep the order of the checks, because a song with two faults has to name the same one.
5. Test both:

   ```bash
   npx vitest run shared tools/project-cases.test.ts
   (cd native && cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked -p aeon-project)
   ```

Never edit `cases.json` by hand, and never change an expected answer to let Rust pass.

## Differences that are known

- JSON that is broken, or that has half of a surrogate pair in a text, gives `Invalid project JSON` in Rust.
- Numbers may differ in the last bit where a power is computed: the gain of a clip.
