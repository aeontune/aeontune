//! Tune, length and fall for a kick or a snare that is a recording. Playing a recording faster or
//! slower would move its pitch, its length and its click together, and looping it would repeat its
//! noise. A kick is almost one falling tone, so the recording is taken apart: a tone with its
//! overtones, whose pitch and level follow smooth curves, and the rest, which is the click and the
//! noise. The tone is played again with other curves and the rest is added as it was.

use crate::noise::{Seeded, at, seconds};
use crate::shape::Strike;
use aeon_dsp::math::{clamp01, cos, exp, log, pow, sin};
use std::f64::consts::PI;

/// What is known of the recording of a drum: its tone, as it was measured
#[derive(Debug)]
pub struct Recording {
    /// Seconds of the recording in which the tone is above its noise
    pub span: f64,
    /// The phase of the tone over time in radians, as the values of a `Curve`
    pub phase: [f64; KNOTS],
    /// Whether the rest is a tail of noise that gets longer with the drum, and not only a click
    pub noisy: bool,
}

/// The tone and its overtones, with a slow offset as number 0
const OVERTONES: usize = 4;
const PARTS: usize = 2 * OVERTONES + 1;
pub const KNOTS: usize = 14;
/// Seconds in which the knots of a curve are close together: the start of a kick moves fastest
const DENSE: f64 = 0.004;
/// Seconds after which the length and the fall take hold, so that the click keeps its shape
const CLICK_LENGTH: f64 = 0.012;
const CLICK_FALL: f64 = 0.004;
/// Seconds of the recording after which only every fourth sample is needed to read the curves
const COARSE: f64 = 0.03;
/// Seconds of a grain of noise, and of the start of a snare that stays as it was recorded
const GRAIN: f64 = 0.024;
const STICK: f64 = 0.012;

type Tone = [f64; PARTS];

/// Cubic B-splines on a logarithmic scale of time
struct Curve {
    scale: f64,
}

/// The four values of a curve that count at a time, and their weights
struct Place {
    first: usize,
    weight: [f64; 4],
}

impl Curve {
    fn new(span: f64) -> Self {
        Self {
            scale: (KNOTS - 3) as f64 / log(1.0 + span / DENSE),
        }
    }

    fn at(&self, time: f64) -> Place {
        let last = (KNOTS - 3) as f64 - 1e-9;
        let place = f64::min(last, log(1.0 + time / DENSE) * self.scale);
        let first = place.floor();
        let f = place - first;
        let cube = pow(f, 3.0);
        Place {
            first: first as usize,
            weight: [
                pow(1.0 - f, 3.0) / 6.0,
                (3.0 * cube - 6.0 * f * f + 4.0) / 6.0,
                (-3.0 * cube + 3.0 * f * f + 3.0 * f + 1.0) / 6.0,
                cube / 6.0,
            ],
        }
    }
}

impl Place {
    fn read(&self, values: &[f64], stride: usize, offset: usize) -> f64 {
        let mut sum = 0.0;
        for (i, weight) in self.weight.iter().enumerate() {
            sum += weight * values[(self.first + i) * stride + offset];
        }
        sum
    }
}

/// The last part of the tone fades out, so that it ends without a step wherever it is cut
fn fade_out(span: f64, time: f64) -> f64 {
    let left = clamp01((span - time) / (0.2 * span));
    if left == 1.0 {
        1.0
    } else {
        0.5 - 0.5 * cos(PI * left)
    }
}

/// Solves the normal equations of a least-squares fit in place (Cholesky)
fn solve(matrix: &mut [f64], right: &mut [f64]) {
    let n = right.len();
    for i in 0..n {
        for j in 0..=i {
            let mut sum = matrix[i * n + j];
            for k in 0..j {
                sum -= matrix[i * n + k] * matrix[j * n + k];
            }
            matrix[i * n + j] = if i == j {
                f64::sqrt(f64::max(sum, 1e-12))
            } else {
                sum / matrix[j * n + j]
            };
        }
    }
    for i in 0..n {
        let mut sum = right[i];
        for k in 0..i {
            sum -= matrix[i * n + k] * right[k];
        }
        right[i] = sum / matrix[i * n + i];
    }
    for i in (0..n).rev() {
        let mut sum = right[i];
        for k in i + 1..n {
            sum -= matrix[k * n + i] * right[k];
        }
        right[i] = sum / matrix[i * n + i];
    }
}

/// The value of each part of the tone at a phase
fn parts(phase: f64) -> Tone {
    let mut tone = [1.0; PARTS];
    for k in 1..=OVERTONES {
        tone[2 * k - 1] = cos(k as f64 * phase);
        tone[2 * k] = sin(k as f64 * phase);
    }
    tone
}

/// A recording taken apart into its tone and the rest
pub struct Parts {
    track: &'static Recording,
    rate: f64,
    curve: Curve,
    /// The levels of the parts of the tone over time
    levels: Vec<f64>,
    rest: Vec<f32>,
}

impl Parts {
    /// Splits a recording into its tone and the rest. The fit is held back from levels that the
    /// sound does not need, and more so for a snare: in its noise the overtones would grow large
    /// against each other, which adds up at the recorded pitch and makes the stroke up to 7 dB
    /// louder at any other.
    pub fn take(samples: &[f32], rate: f64, track: &'static Recording) -> Self {
        const SIZE: usize = KNOTS * PARTS;
        let curve = Curve::new(track.span);
        let mut matrix = vec![0.0; SIZE * SIZE];
        let mut levels = vec![0.0; SIZE];
        let mut row = [0.0; 4 * PARTS];
        let end = samples.len().min(seconds(rate, track.span) as usize);
        let mut i = 0;
        while i < end {
            let fine = (i as f64) < COARSE * rate;
            let weight = if fine { 1.0 } else { 4.0 };
            let place = curve.at(i as f64 / rate);
            let tone = parts(place.read(&track.phase, 1, 0));
            let first = place.first * PARTS;
            for (a, value) in row.iter_mut().enumerate() {
                *value = place.weight[a / PARTS] * tone[a % PARTS];
            }
            for a in 0..row.len() {
                levels[first + a] += weight * row[a] * f64::from(samples[i]);
                let line = (first + a) * SIZE + first;
                for b in 0..=a {
                    matrix[line + b] += weight * row[a] * row[b];
                }
            }
            i += if fine { 1 } else { 4 };
        }
        let hold = if track.noisy { 3.0 } else { 1e-2 };
        for i in 0..SIZE {
            matrix[i * SIZE + i] += hold;
        }
        solve(&mut matrix, &mut levels);
        let mut apart = Self {
            track,
            rate,
            curve,
            levels,
            rest: samples.to_vec(),
        };
        for i in 0..end {
            let time = i as f64 / rate;
            let phase = apart.curve.at(time).read(&track.phase, 1, 0);
            let tone = apart.tone_at(phase, time) * fade_out(track.span, time);
            apart.rest[i] = (f64::from(apart.rest[i]) - tone) as f32;
        }
        apart
    }

    fn tone_at(&self, phase: f64, time: f64) -> f64 {
        let tone = parts(phase);
        let place = self.curve.at(time);
        let mut sum = 0.0;
        for (i, weight) in place.weight.iter().enumerate() {
            let knot = (place.first + i) * PARTS;
            let mut value = 0.0;
            for (level, part) in self.levels[knot..knot + PARTS].iter().zip(&tone) {
                value += level * part;
            }
            sum += weight * value;
        }
        sum
    }

    /// The level of the fundamental of the tone
    fn loudness(&self, time: f64) -> f64 {
        let place = self.curve.at(time);
        let (x, y) = (
            place.read(&self.levels, PARTS, 1),
            place.read(&self.levels, PARTS, 2),
        );
        f64::sqrt(x * x + y * y)
    }

    /// The drum with another pitch, length and fall
    pub fn strike_again(&self, strike: Strike) -> Vec<f32> {
        let Strike {
            pitch,
            length,
            fall,
        } = strike;
        let Self {
            track, rate, curve, ..
        } = self;
        let stretched_rest;
        let rest = if track.noisy && length != 1.0 {
            stretched_rest = stretch_noise(&self.rest, *rate, length);
            &stretched_rest
        } else {
            &self.rest
        };
        // The click is not shortened with the rest, so a shorter tone ends that much later.
        let late = f64::max(0.0, 1.0 - length) * CLICK_LENGTH;
        let sounding = ((track.span * length + late) * rate).ceil() as usize;
        let clean = length < 1.0 && !track.noisy;
        let count = if clean {
            sounding
        } else {
            sounding.max(rest.len())
        };
        // Beyond its measured end the pitch goes on as it was there.
        let last = track.span - 1e-6;
        let step = 0.001;
        let read = |time: f64| curve.at(time).read(&track.phase, 1, 0);
        let end = read(last);
        let slope = (end - read(last - step)) / step;
        let mut phase = read(0.0);
        let mut before = phase;
        let mut earlier = 0.0;
        let mut samples = vec![0.0_f32; count];
        for (i, sample) in samples.iter_mut().enumerate() {
            let time = i as f64 / rate;
            let place = stretched(time, fall, CLICK_FALL);
            let here = if place <= last {
                read(place)
            } else {
                end + (place - last) * slope
            };
            // The phase moves by the pitch at this place of the fall, for as long as a sample lasts.
            if i > 0 {
                phase += (((here - before) / (place - earlier)) * pitch) / rate;
            }
            before = here;
            earlier = place;
            let at = stretched(time, length, CLICK_LENGTH);
            let fade = fade_out(track.span, at);
            if let Some(&rest) = rest.get(i) {
                *sample = rest;
                // A shorter kick takes its noise down with it.
                if clean {
                    let fall = self.loudness(last.min(at)) / self.loudness(last.min(time));
                    *sample = (f64::from(*sample) * (fade * f64::min(1.0, fall))) as f32;
                }
            }
            if at < last {
                *sample = (f64::from(*sample) + self.tone_at(phase, at) * fade) as f32;
            }
        }
        samples
    }
}

/// A place in the recording that runs as the recording at first and then slower or faster
fn stretched(time: f64, factor: f64, click: f64) -> f64 {
    time / factor + (1.0 - 1.0 / factor) * click * (1.0 - exp(-time / click))
}

/// Noise that lasts longer or shorter: short grains of it, each from near the place that the
/// stretched time points to. The places are scattered and every other grain is upside down at
/// random, because grains from one place would ring at the rate at which they follow each other.
fn stretch_noise(noise: &[f32], rate: f64, length: f64) -> Vec<f32> {
    let mut random = Seeded::new(9090);
    let half = seconds(rate, GRAIN / 2.0);
    let size = (noise.len() as f64 * length).ceil() as i64 + 2 * half;
    let mut samples = vec![0.0_f32; size as usize];
    let mut centre = 0;
    while centre < size + half {
        let time = centre as f64 / rate;
        let scatter = (random.next() - 0.5) * GRAIN;
        let sign = if random.next() < 0.5 { -1.0 } else { 1.0 };
        // At the stick the grains are the recording itself, so that the attack stays whole.
        let whole = time < STICK + GRAIN / 2.0;
        let from = if whole {
            centre
        } else {
            let place = stretched(time, length, CLICK_LENGTH) + scatter;
            seconds(rate, f64::max(STICK + GRAIN / 2.0, place))
        };
        for i in -half..half {
            let to = centre + i;
            if to < 0 || to >= size {
                continue;
            }
            // Grains of one sound add up in level, scattered ones in power.
            let alike = whole && (i < 0 || time + GRAIN / 2.0 < STICK + GRAIN / 2.0);
            let window = cos((PI * i as f64) / (2 * half) as f64);
            let sample = &mut samples[to as usize];
            let grain = at(noise, from + i)
                * if alike { window * window } else { window }
                * if whole { 1.0 } else { sign };
            *sample = (f64::from(*sample) + grain) as f32;
        }
        centre += half;
    }
    samples
}
