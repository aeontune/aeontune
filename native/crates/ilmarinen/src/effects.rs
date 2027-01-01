//! The pedals: a flanger and a wah

use crate::curves::{FLANGER_BASE_SECONDS, FLANGER_SWEEP_SECONDS, wah_hz};
use aeon_dsp::math::{cos, tan};
use std::f64::consts::{PI, TAU};

/// The sound and a copy of it that is late by a time that swings, with feedback
pub struct Flanger {
    rate: f64,
    line: Box<[f64]>,
    write: usize,
    phase: f64,
}

#[derive(Default)]
pub struct FlangerSettings {
    pub hz: f64,
    pub depth: f64,
    pub feedback: f64,
    pub mix: f64,
}

impl Flanger {
    pub fn new(rate: f64, phase: f64) -> Self {
        let mut size = 256;
        while (size as f64) < (FLANGER_BASE_SECONDS + FLANGER_SWEEP_SECONDS) * rate + 4.0 {
            size *= 2;
        }
        Self {
            rate,
            line: vec![0.0; size].into_boxed_slice(),
            write: 0,
            phase,
        }
    }

    pub fn reset(&mut self) {
        self.line.fill(0.0);
    }

    pub fn process(&mut self, x: &mut [f64], settings: &FlangerSettings) {
        let &FlangerSettings {
            hz,
            depth,
            feedback,
            mix,
        } = settings;
        let mask = self.line.len() - 1;
        let step = hz / self.rate;
        let base = FLANGER_BASE_SECONDS * self.rate;
        let sweep = FLANGER_SWEEP_SECONDS * self.rate * depth;
        let scale = 1.0 / (1.0 + 0.8 * mix);
        for x in x {
            self.phase += step;
            if self.phase >= 1.0 {
                self.phase -= 1.0;
            }
            // A triangle with rounded turns
            let up = if self.phase < 0.5 {
                2.0 * self.phase
            } else {
                2.0 - 2.0 * self.phase
            };
            let late = base + sweep * up * up * (3.0 - 2.0 * up);
            let whole = late.floor();
            let at = self.write.wrapping_sub(whole as usize);
            let near = self.line[at & mask];
            let wet = near + (late - whole) * (self.line[at.wrapping_sub(1) & mask] - near);
            self.line[self.write] = *x + feedback * wet;
            self.write = (self.write + 1) & mask;
            *x = scale * (*x + mix * wet);
        }
    }
}

/// A low-pass with a peak, whose corner follows the playing, a swing or both
pub struct Wah {
    rate: f64,
    low: f64,
    band: f64,
    phase: f64,
    /// The corner of the block before, as the tangent that the filter works with
    bend: f64,
}

#[derive(Default)]
pub struct WahSettings {
    pub pedal: f64,
    pub envelope: f64,
    pub hz: f64,
    pub sweep: f64,
    pub q: f64,
}

impl Wah {
    pub fn new(rate: f64, phase: f64) -> Self {
        Self {
            rate,
            low: 0.0,
            band: 0.0,
            phase,
            bend: 0.0,
        }
    }

    pub fn reset(&mut self) {
        self.low = 0.0;
        self.band = 0.0;
        self.bend = 0.0;
    }

    /// `position` is where the pedal stands, from 0 to 1, with what the playing adds.
    pub fn process(&mut self, x: &mut [f64], position: f64, settings: &WahSettings) {
        let rate = self.rate;
        let length = x.len() as f64;
        self.phase += (settings.hz * length) / rate;
        self.phase -= self.phase.floor();
        let swing = 0.5 - 0.5 * cos(TAU * self.phase);
        let hz = wah_hz(position + settings.sweep * swing).min(0.3 * rate);
        let aim = tan((PI * hz) / rate);
        let mut bend = if self.bend == 0.0 { aim } else { self.bend };
        let step = (aim - bend) / length;
        let k = 1.0 / settings.q;
        let scale = 1.0 / settings.q.sqrt();
        for x in x {
            bend += step;
            let a1 = 1.0 / (1.0 + bend * (bend + k));
            let a2 = bend * a1;
            let v3 = *x - self.low;
            let v1 = a1 * self.band + a2 * v3;
            let v2 = self.low + a2 * self.band + bend * a2 * v3;
            self.band = 2.0 * v1 - self.band;
            self.low = 2.0 * v2 - self.low;
            *x = scale * v2;
        }
        self.bend = aim;
    }
}
