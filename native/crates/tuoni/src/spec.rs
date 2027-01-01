//! Written by `npm run build:native` from the TypeScript of the studio. Do not edit.
#![allow(clippy::all, clippy::excessive_precision, clippy::approx_constant)]

use aeon_drums::{Recording, Sound, Source};

pub const SOUNDS: &[Sound] = &[
    Sound { id: "BD", name: "Kick", pitches: &[36, 35], level: 0.48 },
    Sound { id: "SD", name: "Snare", pitches: &[38, 40], level: 0.82 },
    Sound { id: "CP", name: "Clap", pitches: &[39], level: 0.64 },
    Sound { id: "CH", name: "Closed hi-hat", pitches: &[42, 44], level: 0.72 },
    Sound { id: "OH", name: "Open hi-hat", pitches: &[46], level: 0.25 },
    Sound { id: "RS", name: "Rim", pitches: &[37], level: 0.48 },
    Sound { id: "LT", name: "Low tom", pitches: &[41, 43], level: 0.43 },
    Sound { id: "MT", name: "Mid tom", pitches: &[45, 47], level: 0.46 },
    Sound { id: "HT", name: "High tom", pitches: &[48, 50], level: 0.44 },
    Sound { id: "CY", name: "Crash", pitches: &[49, 57], level: 0.34 },
    Sound { id: "CB", name: "Cowbell", pitches: &[56], level: 0.38 },
    Sound { id: "HC", name: "High conga", pitches: &[62], level: 0.41 },
    Sound { id: "MC", name: "Mid conga", pitches: &[63], level: 0.5 },
    Sound { id: "LC", name: "Low conga", pitches: &[64], level: 0.36 },
    Sound { id: "MA", name: "Maracas", pitches: &[70], level: 0.37 },
    Sound { id: "CL", name: "Claves", pitches: &[75], level: 0.44 },
];

pub(crate) static RECORDINGS: &[Source] = &[
    Source::Tonal(Recording { span: 1.4, noisy: false, phase: [-3.608, -3.056, 3.392, 5.107, 8.462, 13.241, 21.241, 33.948, 54.582, 89.325, 148.99, 249.412, 426.095, 700.544] }),
    Source::Tonal(Recording { span: 0.16, noisy: true, phase: [1.87, 1.95, 4.875, 7.726, 10.47, 15.311, 21.798, 31.085, 43.909, 62.175, 87.223, 123.924, 173.105, 243.8] }),
    Source::Plain,
    Source::Hat,
    Source::Hat,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
    Source::Plain,
];
