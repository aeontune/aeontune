//! Twice the sample rate and back, for what bends the sound

use std::f64::consts::PI;

const RING: usize = 32;
const RING_MASK: usize = RING - 1;

fn bessel_i0(x: f64) -> f64 {
    let mut sum = 1.0;
    let mut term = 1.0;
    for k in 1..32 {
        let part = x / (2.0 * f64::from(k));
        term *= part * part;
        sum += term;
    }
    sum
}

/// Doubles and halves the sample rate with a half-band filter: a windowed sinc in which every
/// second coefficient is zero. `PAIRS` is the number of coefficients on each side of the centre.
pub struct HalfBand<const PAIRS: usize> {
    taps: [f64; PAIRS],
    input: [f64; RING],
    output: [f64; RING],
    read: usize,
    written: usize,
}

impl<const PAIRS: usize> HalfBand<PAIRS> {
    pub fn new(beta: f64) -> Self {
        let taps: [f64; PAIRS] = std::array::from_fn(|i| {
            let k = (2 * i + 1) as f64;
            let place = k / (2 * PAIRS) as f64;
            let window = bessel_i0(beta * (1.0 - place * place).sqrt()) / bessel_i0(beta);
            (if i % 2 == 1 { -1.0 } else { 1.0 }) / (PI * k) * window
        });
        // Unity gain for a constant input
        let sum = taps.iter().fold(0.0, |total, tap| total + tap);
        Self {
            taps: taps.map(|tap| (tap * 0.25) / sum),
            input: [0.0; RING],
            output: [0.0; RING],
            read: 0,
            written: 0,
        }
    }

    /// One sample in, two out
    #[inline(always)]
    pub fn up(&mut self, x: f64) -> (f64, f64) {
        let at = (self.read + 1) & RING_MASK;
        self.read = at;
        self.input[at] = x;
        let centre = at + RING - PAIRS;
        let mut sum = 0.0;
        for (i, tap) in self.taps.iter().enumerate() {
            sum += tap
                * (self.input[(centre - i) & RING_MASK] + self.input[(centre + i + 1) & RING_MASK]);
        }
        (self.input[centre & RING_MASK], 2.0 * sum)
    }

    /// Two samples in, one out
    #[inline(always)]
    pub fn down(&mut self, even: f64, odd: f64) -> f64 {
        let at = (self.written + 2) & RING_MASK;
        self.written = at;
        self.output[(at + RING - 1) & RING_MASK] = even;
        self.output[at] = odd;
        let centre = at + RING - 2 * PAIRS + 1;
        let mut sum = 0.5 * self.output[centre & RING_MASK];
        for (i, tap) in self.taps.iter().enumerate() {
            let k = 2 * i + 1;
            // `centre` can be less than `k` away from the start of the ring, but never a ring away.
            sum += tap
                * (self.output[(centre + RING - k) & RING_MASK]
                    + self.output[(centre + k) & RING_MASK]);
        }
        sum
    }

    pub fn reset(&mut self) {
        self.input.fill(0.0);
        self.output.fill(0.0);
    }
}
