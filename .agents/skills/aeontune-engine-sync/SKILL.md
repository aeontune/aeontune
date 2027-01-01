---
name: aeontune-engine-sync
description: Keep the TypeScript and the Rust version of an AeonTune instrument the same. Use before any change to the sound, controls, programs, tables or wobble patterns of an instrument with a crate in native/crates/ (so far Ahjo Kantele, Hiisi, Ilmarinen, Kaleva, Kullervo, Louhi, Otava and Ukko), to anything in native/ or to client/engines/wasm-synth.ts, and when parity.test.ts, wasm.test.ts, hashes.txt or the CI job "native" fails.
---

# Keep both versions of an engine in sync

An instrument with a core in Rust has two signal models for now. The studio plays the one in Rust as WebAssembly, plugins for a DAW will share it, and the one in TypeScript is the fallback. They must give the same sound, so **one change goes into both, in the same commit**. [ADR 0035](../../../docs/adr/0035-rust-instrument-cores.md) has the reasons and [native/README.md](../../../native/README.md) the rules for Rust.

`INSTRUMENTS` in `tools/instrument-spec.ts` lists every instrument it applies to. The steps below name Ukko; take the folder of your instrument in its place. Hiisi is the exception: its TypeScript is `client/hiisi.ts` with `client/hiisi.test.ts`, its controls are in `shared/tb303-settings.ts`, and its notes with accent, slide and level reach Rust through `hiisi_add` in `native/wasm/hiisi`. Kaleva is a drum machine, with a section of its own below. The others are TypeScript alone and need none of this.

## What is written where

| What | TypeScript, `client/engines/ukko/` | Rust, `native/crates/ukko/src/` |
| --- | --- | --- |
| Controls, ranges, initial values | `params.ts` | `spec.rs`, generated |
| Programs | `programs.ts` | `spec.rs`, generated |
| Wobble patterns, lengths of Sync and Ramp | `motion.ts`, `params.ts` | `spec.rs`, generated |
| Curves of the knobs, such as `cutoffHz`, and their constants | `params.ts` | `curves.rs`, **by hand** |
| Reading a pattern at a beat | `motionAt` in `motion.ts` | `motion.rs`, by hand |
| Wavetables | `tables.ts` | `tables.rs`, by hand |
| Voices, steady filter, output | `dsp.ts` | `engine.rs`, by hand |
| Envelopes and LFOs | `dsp.ts` | `modulation.rs`, by hand |
| Oscillators | `dsp.ts` | `oscillator.rs`, by hand |
| Drive, filters, split | `dsp.ts` | `filter.rs`, by hand |
| Distortion | `dsp.ts` | `shaper.rs`, by hand |
| Reverb | `dsp.ts` | `space.rs`, by hand |

Never edit `spec.rs` or `ukko-wasm.ts`. The arpeggiator, mono notes, lanes and messages of the worklet are TypeScript around both versions and have no second copy. `release` and `set_bpm` are only in Rust, for plugins.

## Kaleva, a drum machine

Kaleva plays recordings, so only what its controls do to them is in both versions. A drum is rendered before it plays, on the page and not in a worklet.

| What | TypeScript, `client/drum-synth/` | Rust, `native/crates/drums/src/` |
| --- | --- | --- |
| Kick and snare taken apart | `recorded.ts` | `tonal.rs`, by hand |
| Hi-hats taken apart | `recorded-hat.ts` | `hat.rs`, by hand |
| Body, Tone, and factors of the controls | `shape.ts`, `dsp.ts` | `shape.rs`, by hand |
| Measured phases, sounds, pitches, levels | `RECORDINGS`, `../drum-sounds.ts` | `spec.rs` of `native/crates/kaleva`, generated |

The tests are `client/engines/kaleva/parity.test.ts` and `native/crates/kaleva/tests/sound.rs`. Tuoni shares the TypeScript and has no version in Rust, so a change of these files changes Tuoni too. Another drum machine implements `DrumKit` of `native/crates/drums`, uses `export_drum_kit!` and joins `RUST_KITS` in `client/drum-kit.ts`.

## Change something

1. **Ask whether saved songs may change.** `saved-sounds.test.ts` holds the sounds of older songs, and its fixture must not be made anew to let a change pass. Put a new behavior behind a control whose initial value keeps the old sound.
2. Change the TypeScript, with a test in `dsp.test.ts`, `steady.test.ts` or `programs.test.ts`. `wasm.test.ts` runs these files on the Rust version too, so write them with `render` and `createUkko` from `test-helpers.ts` and never with `new Ukko`.
3. Make the same change in Rust. Keep the order of the operations, the seeds and the chunk of 16 samples.
4. Build, and test both:

   ```bash
   npm run build:native
   npx vitest run client/engines/ukko
   ```

5. If the sound of a program changed on purpose, or a program came or went, write the hashes. Read the diff: only the programs that you meant to change may differ.

   ```bash
   (cd native && WRITE_HASHES=1 cargo test --release)
   git diff native/crates/ukko/tests/hashes.txt
   ```

6. Check Rust as CI does, and then run the checks of the project:

   ```bash
   (cd native && cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked --release)
   npm run lint && npm run typecheck && npm test && npm run build && npm run format
   ```

7. Commit both sources, `spec.rs`, `ukko-wasm.ts` and `hashes.txt` together. For a new control or program, also run `npm run aeon -- --instruments`. A changed number of programs belongs on the instruments page too.

A change of controls or programs alone needs no Rust by hand, but still steps 4 and 5. A change for speed in one version alone is fine while its sound stays the same.

## Where the two languages differ

| TypeScript | Rust |
| --- | --- |
| `Math.round(x)` | `js_round(x)`. `f64::round` takes −2.5 to −3, JavaScript to −2. |
| `Math.sin`, `tanh`, `exp`, `2 ** x` and the like | The functions of `aeon_dsp::math`. `x.sin()` and `x.powf()` call the system and differ between platforms. |
| `Math.sqrt`, `abs`, `floor`, `ceil`, `min`, `max` | The methods of `f64`, which are exact |
| `x ** 2` | `x * x` |
| `x \| 0` for a place in a table | `x as i32 as usize` |
| `seed ^= seed >>> 17` and so on | `xorshift` on an `i32` |
| `Math.imul` | `wrapping_mul` |
| `if (value)` on a number | `value != 0.0` |
| Values in a `Float32Array` | Round with `as f32` at the same place |
| `slideFrom`, `beat` left out | `None`. JavaScript sends NaN. |

**A new position of a switch** is generated into `spec.rs`, but Rust still has to handle it. `Curve::of` and the shapes of the LFO play their last entry for a position they do not know. `FILTER_MIX`, `RECIPES` and `UNISON_PLACES` are read by position and panic, which stops every Ukko track. Nothing in `render` may allocate; a test counts it.

## When a check fails

| Failure | Cause and way out |
| --- | --- |
| `ukko in Rust has the controls and programs of the studio` | `spec.rs` is old. Run `npm run build:native`. |
| `plays <program> as the signal model in TypeScript does` | The change is in one version only, they differ, or the WebAssembly is old. Build first, then compare the stage that the failing programs share. |
| `gives the same bits as the build for this computer` | The hashes or the WebAssembly are old, or a method of `f64` calls the system. |
| `plays_every_program_as_webassembly_does` in `cargo test` | The sound changed. Write the hashes only if that was the aim. |
| `plays <program> as before` in both versions | They agree, but songs that exist would sound different. Go back to step 1. New hashes do not help. |
| A test fails in `wasm.test.ts` and not in its own file | The fault is in the Rust version. |
| CI job `native`, last step | The committed files do not come from this source. Run `npm run build:native` and commit. Do not change the version in `rust-toolchain.toml` to make it pass. |

Never raise the limit of −100 dBFS (`INAUDIBLE` in `client/engines/parity.ts`), skip a program or write hashes to get past a failure. The two agree to about −210 dBFS, so −100 is already a clear fault.

## Before you say that they are in sync

- Steps 4 and 6 passed after the last edit. Report the result, and what was not run.
- The tests cover every program, some turned controls and a cut. They do not cover every value of every control, so add a case to `parity.test.ts` for a control that no program uses.
- A change of the sound needs the ear of the owner. **Engine** in the transport bar of the studio changes between Rust (WASM) and TypeScript (TS) while a song plays.

## Add or retire a version

- **Another instrument in Rust**: add it to `INSTRUMENTS`, with a crate in `native/crates/` and one in `native/wasm/`, a `wasm.ts`, `startInstrument` in its `worklet.ts`, `followSignalModel` in its `node.ts` and `webAssembly: true` in its `engine.ts`. Its `tests/sound.rs` calls `native/crates/testing`, its `parity.test.ts` uses `client/engines/parity.ts`, and a `wasm.test.ts` runs the tests of its signal model on Rust. Port it without changes to the sound, and add it to this skill.
- **Delete the TypeScript version** only when the owner decides it. Then the tests of its sound have to run on Rust alone, and this skill, `AGENTS.md` and the ADR change with it.
