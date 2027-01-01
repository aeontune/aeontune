//! The drive and the multimode filter of a voice, in both behaviors, and the split under the sub

use aeon_dsp::math::flush;

/// Damping of the steady filter that grows with the level at the cutoff
const STEADY_DAMPING: f64 = 6.0;
/// The slope of the drive curve: a cubic that is flat from 1.5 on
const CUBIC: f64 = 0.148_148_148_148_148_14;

/// What the filters of all voices share for a chunk
#[derive(Clone, Copy, Default)]
pub struct Shape {
    /// Shares of the low-pass, band-pass, high-pass and the second stage, at both ends
    pub from: [f64; 4],
    pub to: [f64; 4],
    pub k1: f64,
    pub k2: f64,
    pub band_gain: f64,
    pub drive_in: f64,
    pub drive_out: f64,
    pub drive_blend: f64,
    pub gain: f64,
    /// How fast the damping of the steady filter follows the level
    pub follow: f64,
}

/// What one channel of a voice keeps from chunk to chunk
#[derive(Clone, Copy, Default)]
pub struct Channel {
    /// Two states for each of two filter stages
    state: [f64; 4],
    /// Level at the cutoff of the steady filter
    pub ring: f64,
    /// The last input of its drive
    drive: f64,
}

/// The shares of the filter types on their way through a chunk
struct Mix {
    now: [f64; 4],
    step: [f64; 4],
}

impl Mix {
    fn new(shape: &Shape, count: f64) -> Self {
        let mut now = shape.from;
        let mut to = shape.to;
        now[1] *= shape.band_gain;
        to[1] *= shape.band_gain;
        let step = std::array::from_fn(|i| (to[i] - now[i]) / count);
        Self { now, step }
    }
    #[inline(always)]
    fn advance(&mut self) {
        for (now, step) in self.now.iter_mut().zip(self.step) {
            *now += step;
        }
    }
}

impl Channel {
    fn keep(&mut self, state: [f64; 4]) {
        self.state = state.map(flush);
    }

    /// Drive and filter one channel of a voice in place.
    pub fn classic(&mut self, shape: &Shape, buffer: &mut [f64], mut g: f64, g_end: f64) {
        let count = buffer.len() as f64;
        let d_g = (g_end - g) / count;
        let mut mix = Mix::new(shape, count);
        let two_stages = shape.from[3] > 0.0 || shape.to[3] > 0.0;
        let (k1, k2) = (shape.k1, shape.k2);
        let [mut s1, mut s2, mut s3, mut s4] = self.state;
        for sample in buffer {
            let clean = *sample * shape.gain;
            let x = (*sample * shape.drive_in).clamp(-1.5, 1.5);
            let driven = (x - CUBIC * x * x * x) * shape.drive_out;
            let x = clean + shape.drive_blend * (driven - clean);
            // State variable filter in the trapezoidal form, which stays stable while the cutoff moves
            let a1 = 1.0 / (1.0 + g * (g + k1));
            let a2 = g * a1;
            let v3 = x - s2;
            let v1 = a1 * s1 + a2 * v3;
            let v2 = s2 + a2 * s1 + g * a2 * v3;
            s1 = 2.0 * v1 - s1;
            s2 = 2.0 * v2 - s2;
            let [low, band, high, second] = mix.now;
            let mut y = low * v2 + band * v1 + high * (x - k1 * v1 - v2);
            if two_stages {
                let b1 = 1.0 / (1.0 + g * (g + k2));
                let b2 = g * b1;
                let w3 = y - s4;
                let w1 = b1 * s3 + b2 * w3;
                let w2 = s4 + b2 * s3 + g * b2 * w3;
                s3 = 2.0 * w1 - s3;
                s4 = 2.0 * w2 - s4;
                y += second * (w2 - y);
            }
            *sample = y;
            g += d_g;
            mix.advance();
        }
        self.keep([s1, s2, s3, s4]);
    }

    /// The same for the steady filter. Its damping grows with the level at the cutoff, so that no
    /// harmonic passes far above the rest.
    pub fn steady(&mut self, shape: &Shape, buffer: &mut [f64], mut g: f64, g_end: f64) {
        let count = buffer.len() as f64;
        let d_g = (g_end - g) / count;
        let mut mix = Mix::new(shape, count);
        let two_stages = shape.from[3] > 0.0 || shape.to[3] > 0.0;
        let (k1, k2) = (shape.k1, shape.k2);
        let [mut s1, mut s2, mut s3, mut s4] = self.state;
        let mut level = self.ring;
        let mut before = self.drive;
        for sample in buffer {
            let clean = *sample * shape.gain;
            let pushed = *sample * shape.drive_in;
            let driven = smooth_drive(before, pushed);
            before = pushed;
            let x = clean + shape.drive_blend * (driven * shape.drive_out - clean);
            let k = k1 + STEADY_DAMPING * level;
            let a1 = 1.0 / (1.0 + g * (g + k));
            let v3 = x - s2;
            let v1 = a1 * (s1 + g * v3);
            let v2 = s2 + g * v1;
            s1 = 2.0 * v1 - s1;
            s2 = 2.0 * v2 - s2;
            level += shape.follow * (v1 * v1 - level);
            let [low, band, high, second] = mix.now;
            let mut y = low * v2 + band * v1 + high * (x - k * v1 - v2);
            if two_stages {
                let b1 = 1.0 / (1.0 + g * (g + k2 + STEADY_DAMPING * level));
                let w1 = b1 * (s3 + g * (y - s4));
                let w2 = s4 + g * w1;
                s3 = 2.0 * w1 - s3;
                s4 = 2.0 * w2 - s4;
                y += second * (w2 - y);
            }
            *sample = y;
            g += d_g;
            mix.advance();
        }
        self.keep([s1, s2, s3, s4]);
        self.ring = if level < 1e-30 { 0.0 } else { level };
        self.drive = before;
    }
}

/// The integral of the drive curve
fn drive_integral(x: f64) -> f64 {
    let size = x.abs();
    if size >= 1.5 {
        size - 0.5625
    } else {
        0.5 * x * x - 0.037_037_037_037_037_035 * x * x * x * x
    }
}

/// The drive curve as its mean between two samples. It folds far less back into the audible band
/// than the curve at each sample does.
fn smooth_drive(from: f64, to: f64) -> f64 {
    let step = to - from;
    if step.abs() > 1e-4 {
        return (drive_integral(to) - drive_integral(from)) / step;
    }
    let x = (0.5 * (from + to)).clamp(-1.5, 1.5);
    x - CUBIC * x * x * x
}

/// A high-pass of 24 dB per octave whose corner may move. It parts the movement from the sub.
#[derive(Default)]
pub struct Split {
    g: f64,
    state: [[f64; 2]; 2],
}

/// The two stages have the damping of a Butterworth filter.
const SPLIT_DAMPING: [f64; 2] = [1.847_759_065, 0.765_366_864_7];

impl Split {
    pub fn process(&mut self, buffer: &mut [f64], g_end: f64) {
        let mut g = if self.g == 0.0 { g_end } else { self.g };
        let d_g = (g_end - g) / buffer.len() as f64;
        self.g = g_end;
        for sample in buffer {
            let mut x = *sample;
            for (s, k) in self.state.iter_mut().zip(SPLIT_DAMPING) {
                let a1 = 1.0 / (1.0 + g * (g + k));
                let v1 = a1 * (s[0] + g * (x - s[1]));
                let v2 = s[1] + g * v1;
                s[0] = 2.0 * v1 - s[0];
                s[1] = 2.0 * v2 - s[1];
                x = x - k * v1 - v2;
            }
            *sample = x;
            g += d_g;
        }
        self.state = self.state.map(|stage| stage.map(flush));
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }
}
