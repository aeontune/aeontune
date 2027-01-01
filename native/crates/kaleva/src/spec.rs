//! Written by `npm run build:native` from the TypeScript of the studio. Do not edit.
#![allow(clippy::all, clippy::excessive_precision, clippy::approx_constant)]

use aeon_drums::{Recording, Sound, Source};

pub const SOUNDS: &[Sound] = &[
    Sound { id: "BD", name: "Kick", pitches: &[36, 35], level: 1.32 },
    Sound { id: "SD", name: "Snare", pitches: &[38, 40], level: 0.9 },
    Sound { id: "CP", name: "Clap", pitches: &[39], level: 0.92 },
    Sound { id: "CH", name: "Closed hi-hat", pitches: &[42, 44], level: 0.92 },
    Sound { id: "OH", name: "Open hi-hat", pitches: &[46], level: 1.14 },
    Sound { id: "RS", name: "Rim", pitches: &[37], level: 0.55 },
    Sound { id: "LT", name: "Low tom", pitches: &[41, 43], level: 0.95 },
    Sound { id: "MT", name: "Mid tom", pitches: &[45, 47], level: 0.94 },
    Sound { id: "HT", name: "High tom", pitches: &[48, 50], level: 0.92 },
    Sound { id: "CY", name: "Crash", pitches: &[49, 57], level: 1.62 },
    Sound { id: "RD", name: "Ride", pitches: &[51, 53, 59], level: 2.2 },
];

pub(crate) static RECORDINGS: &[Source] = &[
    Source::Tonal(Recording { span: 0.22, noisy: false, phase: [-2.002, -1.827, 2.348, 5.492, 10.405, 14.955, 20.389, 25.38, 30.994, 38.009, 48.102, 62.474, 83.642, 112.6] }),
    Source::Tonal(Recording { span: 0.16, noisy: true, phase: [4.599, 2.251, 7.204, 10.059, 17.704, 21.851, 29.979, 38.971, 51.46, 69.812, 94.548, 131.242, 179.995, 250.7] }),
    Source::Plain,
    Source::Hat,
    Source::Hat,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
];
