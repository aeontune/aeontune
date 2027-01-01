//! Written by `npm run build:native` from the TypeScript of the studio. Do not edit.
#![allow(clippy::all, clippy::excessive_precision, clippy::approx_constant)]

use aeon_dsp::{Param, Program};

pub const COUNT: usize = 7;

pub const CUTOFF: usize = 0;
pub const RESONANCE: usize = 1;
pub const ENV_MOD: usize = 2;
pub const DECAY: usize = 3;
pub const ACCENT: usize = 4;
pub const TUNING: usize = 5;
pub const WAVE: usize = 6;

pub const PARAMS: [Param; COUNT] = [
    Param { id: "cutoff", label: "Cutoff", group: "Filter", min: 0.0, max: 1.0, initial: 0.35, options: &[] },
    Param { id: "resonance", label: "Resonance", group: "Filter", min: 0.0, max: 1.0, initial: 0.75, options: &[] },
    Param { id: "envMod", label: "Env mod", group: "Filter", min: 0.0, max: 1.0, initial: 0.5, options: &[] },
    Param { id: "decay", label: "Decay", group: "Filter", min: 0.0, max: 1.0, initial: 0.35, options: &[] },
    Param { id: "accent", label: "Accent", group: "Accent", min: 0.0, max: 1.0, initial: 0.6, options: &[] },
    Param { id: "tuning", label: "Tuning", group: "Oscillator", min: -1.0, max: 1.0, initial: 0.0, options: &[] },
    Param { id: "wave", label: "Waveform", group: "Oscillator", min: 0.0, max: 1.0, initial: 0.0, options: &["Saw", "Square"] },
];

pub const PROGRAMS: &[Program] = &[
    Program { id: "saw", name: "Saw", category: "Bass", values: &[(6, 0.0)] },
    Program { id: "square", name: "Square", category: "Bass", values: &[(6, 1.0)] },
];

pub(crate) const MIN_CUTOFF: f64 = 313.8;
pub(crate) const MAX_CUTOFF: f64 = 2394.4;
