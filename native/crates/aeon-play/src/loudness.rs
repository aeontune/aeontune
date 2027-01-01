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

/// Hears a sound as it comes and gives the energy of each step behind the K-weighting, both sides
/// together.
struct Steps {
    frames: usize,
    filled: usize,
    filters: [[f64; 5]; 2],
    /// For each side and filter two inputs and two outputs before. Each side adds up alone.
    state: [[[f64; 4]; 2]; 2],
    sums: [f64; 2],
}

impl Steps {
    fn new(rate: f64) -> Self {
        Self {
            frames: js_round(STEP * rate) as usize,
            filled: 0,
            filters: k_weighting(rate),
            state: Default::default(),
            sums: [0.0; 2],
        }
    }

    /// @param step Called with the energy of every step that the sound ends
    fn add(&mut self, sound: [&[f32]; 2], mut step: impl FnMut(f64)) {
        let length = sound[0].len();
        let mut from = 0;
        while from < length {
            let to = length.min(from + self.frames - self.filled);
            for ((side, state), sum) in sound.iter().zip(&mut self.state).zip(&mut self.sums) {
                for sample in &side[from..to] {
                    let mut x = f64::from(*sample);
                    for ([b0, b1, b2, a1, a2], [x1, x2, y1, y2]) in
                        self.filters.iter().zip(state.iter_mut())
                    {
                        let y = b0 * x + b1 * *x1 + b2 * *x2 - a1 * *y1 - a2 * *y2;
                        (*x2, *x1, *y2, *y1) = (*x1, x, *y1, y);
                        x = y;
                    }
                    *sum += x * x;
                }
            }
            self.filled += to - from;
            from = to;
            if self.filled == self.frames {
                step(self.sums[0] + self.sums[1]);
                (self.filled, self.sums) = (0, [0.0; 2]);
            }
        }
    }
}

/// Steps of a short-term loudness: 3 seconds
const SHORT_TERM: usize = 30;
/// Steps that the work of the limiter is looked back over: one second
const GAINS: usize = 10;

/// What the meters of the output read
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Reading {
    /// The loudness of the last 3 seconds in LUFS, or of what has played if that is less
    pub short_term: f64,
    /// Decibels that the limiter turned the sound down by at most in the last second: 0 or less
    pub reduction: f64,
}

/// Measures the output while it plays. It never allocates after it is made.
pub struct Meter {
    steps: Steps,
    /// Energies and lowest gains of the last steps, in a ring
    last: [(f64, f64); SHORT_TERM],
    count: usize,
    gain: f64,
}

impl Meter {
    pub fn new(rate: f64) -> Self {
        Self {
            steps: Steps::new(rate),
            last: [(0.0, 1.0); SHORT_TERM],
            count: 0,
            gain: 1.0,
        }
    }

    pub fn reset(&mut self) {
        self.steps.state = Default::default();
        (self.steps.filled, self.steps.sums) = (0, [0.0; 2]);
        (self.count, self.gain) = (0, 1.0);
    }

    /// @param gain The lowest gain of the limiter in this part
    /// @returns Whether there is a new reading
    pub fn add(&mut self, left: &[f32], right: &[f32], gain: f64) -> bool {
        self.gain = self.gain.min(gain);
        let Self {
            steps,
            last,
            count,
            gain,
        } = self;
        let before = *count;
        steps.add([left, right], |energy| {
            last[*count % SHORT_TERM] = (energy, std::mem::replace(gain, 1.0));
            *count += 1;
        });
        *count != before
    }

    /// Nothing before the first step
    pub fn reading(&self) -> Option<Reading> {
        let known = self.count.min(SHORT_TERM);
        if known == 0 {
            return None;
        }
        let sum: f64 = self.last[..known].iter().map(|(energy, _)| energy).sum();
        let lowest = (0..known.min(GAINS))
            .map(|back| self.last[(self.count - 1 - back) % SHORT_TERM].1)
            .fold(1.0, f64::min);
        let size = (known * self.steps.frames) as f64;
        Some(Reading {
            short_term: OFFSET + 10.0 * (sum / size).log10(),
            reduction: 20.0 * lowest.max(1e-6).log10(),
        })
    }
}

fn integrated(sound: &Sound, rate: f64) -> f64 {
    let mut steps = Steps::new(rate);
    let frames = steps.frames;
    let mut energy = Vec::with_capacity(sound[0].len() / frames);
    steps.add([&sound[0], &sound[1]], |step| energy.push(step));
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
