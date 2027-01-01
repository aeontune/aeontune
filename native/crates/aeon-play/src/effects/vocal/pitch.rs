//! A port of `client/effects/vocal/pitch.ts`

use aeon_dsp::math::{cos, js_round, sin};
use std::f64::consts::{FRAC_1_SQRT_2, TAU};

/// The voices that the detector follows, from a low man to a high soprano
const LOWEST_HZ: f64 = 70.0;
const HIGHEST_HZ: f64 = 1100.0;
/// Seconds of sound that are compared with themselves one period later
const WINDOW: f64 = 0.016;
/// Seconds between two readings of the pitch
const HOP: f64 = 0.004;
/// The first search runs at about this rate, and the fine one at the rate of the sound.
const COARSE_RATE: f64 = 12_000.0;
/// A sound with less aperiodic power than this is a voice, and stays one up to the second value.
const STARTS: f64 = 0.15;
const STAYS: f64 = 0.3;
/// Two lags whose aperiodic power differs by less than this may both be the period.
const ALIKE: f64 = 0.06;
const STAYS_WITH: f64 = 0.12;
/// How far a period moves between two readings at most, as a share of itself
const NEAR: f64 = 0.12;
/// Power of a window that is too quiet to have a pitch, -60 dB
const QUIET: f64 = 1e-6;
/// Rumble below and everything above the first harmonics say nothing about the pitch.
const RUMBLE_HZ: f64 = 60.0;
const TREBLE_HZ: f64 = 2000.0;

/// A filter of the second order with the formulas of R. Bristow-Johnson
struct Pass {
    b0: f64,
    b1: f64,
    a1: f64,
    a2: f64,
    s1: f64,
    s2: f64,
}

impl Pass {
    fn new(rate: f64, hz: f64, q: f64, high: bool) -> Self {
        let angle = TAU * hz / rate;
        let cosine = cos(angle);
        let alpha = sin(angle) / (2.0 * q);
        let a0 = 1.0 + alpha;
        let edge = if high { 1.0 + cosine } else { 1.0 - cosine };
        let b0 = edge / 2.0 / a0;
        Self {
            b0,
            b1: if high { -2.0 } else { 2.0 } * b0,
            a1: -2.0 * cosine / a0,
            a2: (1.0 - alpha) / a0,
            s1: 0.0,
            s2: 0.0,
        }
    }

    fn next(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.s1;
        self.s1 = self.b1 * x - self.a1 * y + self.s2;
        self.s2 = self.b0 * x - self.a2 * y;
        y
    }
}

/// Frames of a ring that holds at least so many seconds
pub fn ring_frames(rate: f64, seconds: f64) -> usize {
    ((rate * seconds).ceil() as usize).next_power_of_two()
}

/// How much a window differs from itself one lag later, both around one moment
fn differs(ring: &[f32], center: i64, window: i64, lag: i64) -> f64 {
    let mask = ring.len() as i64 - 1;
    let from = center - ((window + lag) >> 1);
    let at = |place: i64| f64::from(ring[(place & mask) as usize]);
    (from..from + window).fold(0.0, |sum, index| {
        let change = at(index) - at(index + lag);
        sum + change * change
    })
}

/// Follows the pitch of one voice with the YIN method of A. de Cheveigné and H. Kawahara, JASA
/// 111 (4), 2002. The window lies evenly around the moment that a reading is for.
pub struct PitchDetector {
    rate: f64,
    /// Frames between two readings
    pub hop: i64,
    /// Frames that a reading is behind the last frame that was heard
    pub delay: i64,
    window: i64,
    step: i64,
    fine: Vec<f32>,
    coarse: Vec<f32>,
    difference: Vec<f64>,
    filters: [Pass; 3],
    frame: i64,
    last: f64,
}

impl PitchDetector {
    pub fn new(rate: f64) -> Self {
        let step = js_round(rate / COARSE_RATE).max(1.0);
        let window = js_round(WINDOW * rate);
        let longest = (rate / LOWEST_HZ).ceil();
        let frames = ring_frames(rate, 0.06);
        Self {
            rate,
            hop: (js_round(HOP * rate / step) * step) as i64,
            delay: (((window + longest) / 2.0).ceil() + 2.0 * step) as i64,
            window: window as i64,
            step: step as i64,
            fine: vec![0.0; frames],
            coarse: vec![0.0; frames],
            difference: vec![0.0; (longest / step).ceil() as usize + 2],
            filters: [
                Pass::new(rate, RUMBLE_HZ, FRAC_1_SQRT_2, true),
                // The two halves of a Butterworth filter of the fourth order
                Pass::new(rate, TREBLE_HZ, 0.5412, false),
                Pass::new(rate, TREBLE_HZ, 1.3066, false),
            ],
            frame: 0,
            last: 0.0,
        }
    }

    /// Forget what was heard.
    pub fn reset(&mut self) {
        self.fine.fill(0.0);
        self.coarse.fill(0.0);
        for filter in &mut self.filters {
            (filter.s1, filter.s2) = (0.0, 0.0);
        }
        (self.frame, self.last) = (0, 0.0);
    }

    /// Hear a frame. True every `hop` frames, when `read` has something new.
    pub fn hear(&mut self, x: f64) -> bool {
        let y = self.filters.iter_mut().fold(x, |x, filter| filter.next(x)) as f32;
        let mask = self.fine.len() as i64 - 1;
        self.fine[(self.frame & mask) as usize] = y;
        if self.frame % self.step == 0 {
            self.coarse[((self.frame / self.step) & mask) as usize] = y;
        }
        self.frame += 1;
        self.frame % self.hop == 0
    }

    /// The period in frames at the moment `delay` frames ago, or 0 where no voice is heard
    pub fn read(&mut self) -> f64 {
        self.last = self.search();
        self.last
    }

    /// How deep a dip is between the lags, where short periods have it, or no dip
    fn dip(&self, lag: usize) -> f64 {
        let (left, value, right) = (
            self.difference[lag - 1],
            self.difference[lag],
            self.difference[lag + 1],
        );
        if value > left || value > right {
            return f64::INFINITY;
        }
        let bend = left - 2.0 * value + right;
        let depth = if bend > 0.0 {
            value - (left - right) * (left - right) / (8.0 * bend)
        } else {
            value
        };
        depth.max(0.0)
    }

    fn search(&mut self) -> f64 {
        let center = self.frame - 1 - self.delay;
        if center < self.window {
            return 0.0;
        }
        let step = self.step as f64;
        let middle = js_round(center as f64 / step) as i64;
        let window = js_round(self.window as f64 / step) as i64;
        let mask = self.coarse.len() as i64 - 1;
        let power: f64 = (middle - (window >> 1)..middle + (window >> 1))
            .map(|index| f64::from(self.coarse[(index & mask) as usize]))
            .map(|x| x * x)
            .sum();
        if power / (window as f64) < QUIET {
            return 0.0;
        }

        // The difference of each lag, against the mean of all shorter ones
        let shortest = (self.rate / HIGHEST_HZ / step).floor().max(2.0) as usize;
        let mut sum = 0.0;
        self.difference[0] = 1.0;
        for lag in 1..self.difference.len() {
            let value = differs(&self.coarse, middle, window, lag as i64);
            sum += value;
            self.difference[lag] = if sum > 0.0 {
                value * lag as f64 / sum
            } else {
                1.0
            };
        }
        let lags = shortest..self.difference.len() - 1;
        let lowest = lags
            .clone()
            .map(|lag| self.dip(lag))
            .fold(f64::INFINITY, f64::min);
        let voice = if self.last > 0.0 { STAYS } else { STARTS };
        if lowest > voice {
            return 0.0;
        }
        // The first dip that is about as deep as the deepest is the period. The later ones are its
        // multiples, and a flatter one before it is a strong overtone.
        let mut best = lags
            .clone()
            .find(|lag| self.dip(*lag) <= lowest + ALIKE)
            .unwrap_or(0);
        // Of two that are alike, a voice stays with the one that it had.
        let before = self.last / step;
        if before > 0.0 && (best as f64 - before).abs() > NEAR * before {
            let from = shortest.max((before * (1.0 - NEAR)).ceil() as usize);
            let to = (self.difference.len() - 2).min((before * (1.0 + NEAR)).floor() as usize);
            best = (from..=to)
                .find(|lag| self.dip(*lag) <= lowest + STAYS_WITH)
                .unwrap_or(best);
        }
        self.refine(center, best as i64 * self.step)
    }

    /// The lowest point between the samples, at the full rate
    fn refine(&self, center: i64, around: i64) -> f64 {
        let from = (around - self.step - 1).max(2);
        let at = |lag: i64| differs(&self.fine, center, self.window, lag);
        let (mut best, mut lowest) = (from, f64::INFINITY);
        for lag in from..=around + self.step + 1 {
            let value = at(lag);
            if value < lowest {
                (lowest, best) = (value, lag);
            }
        }
        let (before, after) = (at(best - 1), at(best + 1));
        let bend = before - 2.0 * lowest + after;
        let offset = if bend > 0.0 {
            (before - after) / (2.0 * bend)
        } else {
            0.0
        };
        best as f64 + offset.clamp(-1.0, 1.0)
    }
}
