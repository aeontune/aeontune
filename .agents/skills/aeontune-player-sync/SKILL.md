---
name: aeontune-player-sync
description: Keep the sound of the mixer the same in the web version and in the native app. Use before any change to playback, channels, effects, groups, sidechains, automation or WAV export (client/preview.ts, channel-*.ts, client/effects/, wav-export.ts), to native/crates/aeon-play, when a ported instrument is added to the player, and when tools/player-cases.test.ts, tools/mixer-song.test.ts or the tests of aeon-play fail.
---

# Keep both players in sync

The web version plays with Web Audio, and the native app with the crate `native/crates/aeon-play`. A song has to sound the same in both, so **one change goes into both, in the same commit**. [ADR 0039](../../../docs/adr/0039-player-of-the-native-app.md) has the design. Instruments have the [engine sync skill](../aeontune-engine-sync/SKILL.md), and songs the [project sync skill](../aeontune-project-sync/SKILL.md).

| What | TypeScript, `client/` | Rust, `native/crates/aeon-play/src/` |
| --- | --- | --- |
| Which notes play, and when | `preview.ts` | `desk.rs`, `player.rs` |
| Filter, tone, trim, fader, pan | `channel-strip.ts` | `channel.rs` |
| Inserts and sidechains | `channel-effects.ts` | `inserts.rs` |
| Compressor, reverb, width, vocal processor, limiter | `effects/` | `effects/`, `limiter.rs` |
| Filters, delay, overdrive, pan, oscillator | The browser | `nodes.rs` |
| Mix and tracks as files | `wav-export.ts` | `plans.rs`, `offline.rs`, `export.rs`, `wav.rs` |
| Loudness and true peak of a file | `../shared/loudness.ts` | `loudness.rs` |
| Words for a value, sections and programs of a panel | `engines/`, `rack/` | `texts.rs`, `panel.rs` |
| Knobs of a drum machine | `drum-knobs.ts`, `drum-levels.tsx` | `drum_panel.rs` |
| Knobs, curve and presets of a channel's filter, tone and effects | `filter-values.ts`, `tone-values.ts`, `effect-values.ts`, `shared/channel-effects.ts`, `shared/vocal.ts` | `channel_panel.rs` |
| Lanes of a track or a group: which there are, their names, values and texts | `automation-lanes.tsx`, `automation-curve.tsx` | `lane_panel.rs`, and `desktop/studio/src/timeline/curve.rs` for drawing |
| Instruments | `engines/` | `instruments.rs`, `pluck.rs`, `kits.rs`, `drums.rs`, `resample.rs` |

## Change something

1. Change the TypeScript, with its test.
2. Write the cases that it touches, and read the diff. Only what you meant to change may differ.

   | Command | Writes | From |
   | --- | --- | --- |
   | `npm run cases:player` | Effects, the knobs of channels and drums, and the programs, sections and value texts of the instruments | TypeScript |
   | `npm run build:rack` | Names, badges and colors of the rack, in `desktop/studio/src/rack/look.rs` | TypeScript |
   | `npm run cases:nodes` | The nodes of the browser | Chromium |
   | `npm run cases:mixer` | A song that uses the whole mixer | The WAV export in Chromium |

   A new effect or control of the mixer also belongs in `tools/mixer-song.ts`.

3. Make the same change in Rust, and test it:

   ```bash
   (cd native && cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked --release -p aeon-play)
   ```

Never edit the cases by hand, and never raise a limit so that a check passes.

## Add an instrument

Add its `kind::<…>` to `KINDS` in `instruments.rs`, take its ID out of `MISSING`, and add it to `ENGINES` in `tools/player-cases.ts`. Then run `npm run cases:player` and the tests.

A drum machine goes into `KITS` in `kits.rs` and out of `MISSING` there. Its crate implements `DrumKit`. One that only the native app plays goes into `NATIVE_KITS` in `tools/instrument-spec.ts`, which writes its sounds and levels.

Then update the numbers of silent tracks in `desktop/studio/src/songs.rs` and compare the example songs with `npm run compare:versions -- <song> --version rust`.

## Rules for the audio thread

- Nothing that `Player` does may allocate, free, lock or wait. A test counts allocations.
- A change must not click. A value glides, a new part fades in what it hears, and a change that cannot do either waits until everything has faded out. `tests/playback.rs` listens for clicks.

- `desktop/devices` plays through a real device. This says how much time the audio thread needs, and is silent without the last word:

  ```bash
  cd desktop && cargo run --release -p aeon-devices --example check -- ../native/crates/aeon-play/tests/mixer-song.json 5 1 aloud
  ```

## Differences that are known

- Ukko alone gives the same samples. Behind a mixer the difference is below −100 dBFS.
- Where a note of the plain sound falls exactly on a frame, as at 120 beats a minute, the browser starts some notes one frame later than others. The Rust version starts all of them alike.
