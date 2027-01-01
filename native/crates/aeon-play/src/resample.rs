//! Brings a recording to another sample rate as Chromium does when it decodes a file, so that the
//! same recording sounds the same

use aeon_dsp::math::{cos, sin};
use std::f64::consts::PI;

/// Samples that count for each new one
const TAPS: usize = 32;
/// Places between two samples that the filter is worked out for
const PLACES: usize = 32;
/// The share of the band that is left as it is
const KEPT: f64 = 0.9;

fn filter(place: usize, scale: f64) -> [f64; TAPS] {
    let offset = place as f64 / PLACES as f64;
    std::array::from_fn(|tap| {
        let angle = PI * (tap as f64 - TAPS as f64 / 2.0 - offset);
        let x = (tap as f64 - offset) / TAPS as f64;
        let window = 0.42 - 0.5 * cos(2.0 * PI * x) + 0.08 * cos(4.0 * PI * x);
        let sinc = if angle == 0.0 {
            scale
        } else {
            sin(scale * angle) / angle
        };
        window * sinc
    })
}

pub fn resample(samples: &[f32], from: f64, to: f64) -> Vec<f32> {
    if from == to {
        return samples.to_vec();
    }
    let step = from / to;
    let scale = KEPT * (1.0 / step).min(1.0);
    let filters: Vec<_> = (0..=PLACES).map(|place| filter(place, scale)).collect();
    let half = TAPS / 2;
    // Silence around it
    let mut wave = vec![0.0; half];
    wave.extend(samples.iter().map(|x| f64::from(*x)));
    wave.resize(samples.len() + 2 * TAPS, 0.0);
    let length = (samples.len() as f64 / step) as usize;
    let sounds = (0..length).map(|frame| {
        let at = frame as f64 * step;
        let first = at as usize;
        let place = at.fract() * PLACES as f64;
        let heard = &wave[first..first + TAPS];
        let through = |filter: &[f64; TAPS]| -> f64 {
            heard.iter().zip(filter).map(|(x, weight)| x * weight).sum()
        };
        let (near, far) = (place as usize, place.fract());
        ((1.0 - far) * through(&filters[near]) + far * through(&filters[near + 1])) as f32
    });
    sounds.collect()
}
