//! How loud a file is and how high its peaks are, by ITU-R BS.1770-4. The same as
//! `shared/loudness.ts`, which explains the numbers.

use crate::limiter::{REACH, TAPS, true_peak_phases};
use crate::offline::Sound;
use aeon_dsp::math::js_round;
use std::f64::consts::PI;

/// Seconds between two blocks. A block is four of them long.
const STEP: f64 = 0.1;
const BLOCK_STEPS: usize = 4;
const ABSOLUTE_GATE: f64 = -70.0;
const RELATIVE_GATE: f64 = -10.0;
const OFFSET: f64 = -0.691;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Loudness {
    /// The whole sound in LUFS. Minus infinity if it is silent or shorter than 400 ms.
    pub integrated: f64,
    /// The highest point of the wave in dBTP, between the samples too
    pub true_peak: f64,
}

/// The filters of the K-weighting: `b0, b1, b2, a1, a2` of each
fn k_weighting(rate: f64) -> [[f64; 5]; 2] {
    let k = (PI * 1_681.974_450_955_533 / rate).tan();
    let q = 0.707_175_236_955_419_6;
    let high = 10_f64.powf(3.999_843_853_973_347 / 20.0);
    let band = high.powf(0.499_666_774_154_541_6);
    let a0 = 1.0 + k / q + k * k;
    let shelf = [
        (high + band * k / q + k * k) / a0,
        2.0 * (k * k - high) / a0,
        (high - band * k / q + k * k) / a0,
        2.0 * (k * k - 1.0) / a0,
        (1.0 - k / q + k * k) / a0,
    ];
    let k = (PI * 38.135_470_876_024_44 / rate).tan();
    let q = 0.500_327_037_323_877_3;
    let a0 = 1.0 + k / q + k * k;
    let pass = [
        1.0,
        -2.0,
        1.0,
        2.0 * (k * k - 1.0) / a0,
        (1.0 - k / q + k * k) / a0,
    ];
    [shelf, pass]
}

/// Add the energy of each step of a side behind the K-weighting.
fn add_energy(side: &[f32], rate: f64, frames: usize, energy: &mut [f64]) {
    let filters = k_weighting(rate);
    // For each filter: two inputs and two outputs before
    let mut state = [[0.0_f64; 4]; 2];
    for (step, energy) in side.chunks_exact(frames).zip(energy) {
        let mut sum = 0.0;
        for sample in step {
            let mut x = f64::from(*sample);
            for ([b0, b1, b2, a1, a2], [x1, x2, y1, y2]) in filters.iter().zip(&mut state) {
                let y = b0 * x + b1 * *x1 + b2 * *x2 - a1 * *y1 - a2 * *y2;
                (*x2, *x1, *y2, *y1) = (*x1, x, *y1, y);
                x = y;
            }
            sum += x * x;
        }
        *energy += sum;
    }
}

fn integrated(sound: &Sound, rate: f64) -> f64 {
    let frames = js_round(STEP * rate) as usize;
    let mut energy = vec![0.0; sound[0].len() / frames];
    for side in sound {
        add_energy(side, rate, frames, &mut energy);
    }
    let size = (BLOCK_STEPS * frames) as f64;
    let blocks: Vec<f64> = energy
        .windows(BLOCK_STEPS)
        .map(|steps| steps.iter().sum::<f64>() / size)
        .collect();
    let mean = |above: f64| {
        let (mut sum, mut count) = (0.0, 0);
        for block in blocks.iter().filter(|block| **block > above) {
            sum += block;
            count += 1;
        }
        if count > 0 {
            sum / f64::from(count)
        } else {
            0.0
        }
    };
    let absolute = 10_f64.powf((ABSOLUTE_GATE - OFFSET) / 10.0);
    let relative = mean(absolute) * 10_f64.powf(RELATIVE_GATE / 10.0);
    OFFSET + 10.0 * mean(absolute.max(relative)).log10()
}

/// @param go_on Asked now and then
/// @returns Nothing if it was told to stop
pub fn measure(sound: &Sound, rate: f64, mut go_on: impl FnMut() -> bool) -> Option<Loudness> {
    let phases = true_peak_phases();
    let mut peak = 0.0_f64;
    for side in sound {
        // Silence around it, for the points beside the first and the last sample
        let mut wave = vec![0.0; REACH * 2 + side.len() + REACH];
        for (to, from) in wave[REACH * 2..].iter_mut().zip(side) {
            *to = f64::from(*from);
        }
        for (index, near) in wave.windows(TAPS).enumerate() {
            if index % (1 << 16) == 0 && !go_on() {
                return None;
            }
            peak = peak.max(near[REACH].abs());
            for taps in &phases {
                let sum: f64 = taps.iter().zip(near).map(|(tap, x)| tap * x).sum();
                peak = peak.max(sum.abs());
            }
        }
    }
    Some(Loudness {
        integrated: integrated(sound, rate),
        true_peak: 20.0 * peak.log10(),
    })
}
