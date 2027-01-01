# Instruments in Rust

The sound of the instruments, shared by the studio and, later, by plugins for a DAW. [ADR 0035](../docs/adr/0035-rust-instrument-cores.md) has the reasons.

| Folder | What it is |
| --- | --- |
| `crates/aeon-dsp` | The contract `Instrument`, notes, controls and arithmetic that is the same everywhere |
| `crates/aeon-project` | The project model for the native app: what a song is, and the notes that it plays. It is a port of `shared/`, see the [project sync skill](../.agents/skills/aeontune-project-sync/SKILL.md). |
| `crates/aeon-play` | The player and the mixer of the native app, live and for files. The [player sync skill](../.agents/skills/aeontune-player-sync/SKILL.md) keeps it the same as the web version. |
| `crates/ukko` | The signal model of Ukko. `src/spec.rs` is generated. |
| `crates/louhi` | The signal model of Louhi. `src/spec.rs` is generated. |
| `crates/otava` | The signal model of Otava. `src/spec.rs` is generated. |
| `crates/kullervo` | The signal model of Kullervo. `src/spec.rs` is generated. |
| `crates/ilmarinen` | The signal model of Ilmarinen. `src/spec.rs` is generated. |
| `crates/c64` | The signal model of Ahjo Kantele. `src/spec.rs` is generated. |
| `crates/hiisi` | The signal model of Hiisi, with the notice of Open303. `src/spec.rs` is generated. |
| `crates/drums` | The contract `DrumKit` of the drum machines, and the controls of recorded drums |
| `crates/kaleva` | The drum machine Kaleva. `src/spec.rs` is generated. Its host gives it the recordings. |
| `crates/tuoni` | The drum machine Tuoni for the native app. `src/spec.rs` is generated. |
| `crates/testing` | Tests that every instrument has to pass |
| `crates/web` | Functions for JavaScript around any instrument |
| `crates/web-drums` | Functions for JavaScript around any drum machine |
| `wasm/kaleva` | Kaleva as WebAssembly |
| `wasm/hiisi` | Hiisi as WebAssembly |
| `wasm/c64` | Ahjo Kantele as WebAssembly |
| `wasm/ilmarinen` | Ilmarinen as WebAssembly |
| `wasm/kullervo` | Kullervo as WebAssembly |
| `wasm/otava` | Otava as WebAssembly |
| `wasm/louhi` | Louhi as WebAssembly |
| `wasm/ukko` | Ukko as WebAssembly |

Install [rustup](https://rustup.rs). It fetches the version of Rust in `rust-toolchain.toml` by itself.

```sh
npm run build:native              # after a change here or of controls and programs
cd native
cargo test --release
cargo fmt && cargo clippy --all-targets -- -D warnings
```

`npm run build:native` writes `spec.rs` and `client/engines/<id>/<id>-wasm.ts` for each instrument. Commit both. CI builds them again and fails if they differ.

Rules for a signal model:

- No files, threads, clock or code for one platform, and no allocation in `render`.
- Take `sin`, `pow` and the like from `aeon_dsp::math`. The methods of `f64` call the system and differ between platforms. `sqrt`, `abs`, `floor`, `ceil`, `min`, `max` and `clamp` are exact and fine.
- While `client/engines/<id>/dsp.ts` (for Hiisi `client/hiisi.ts`) exists, make every change of the sound there too. The [engine sync skill](../.agents/skills/aeontune-engine-sync/SKILL.md) has the steps and what to do when a check fails.

`cargo test` compares a hash of each program with `crates/<id>/tests/hashes.txt`. After a wanted change of the sound, write them with `WRITE_HASHES=1 cargo test --release`, and say in the PR that the sound changes.
