//! Envelopes and LFOs. Both advance once per chunk.

use aeon_dsp::math::{cos, xorshift};
use std::f64::consts::PI;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Stage {
    Idle,
    Attack,
    Decay,
    Release,
}

/// The release aims this far below zero, so that it ends after its time.
const ENVELOPE_FLOOR: f64 = 0.001;
/// A fall by 60 dB is this many time constants: the logarithm of 1000.
pub const DECAY_CONSTANTS: f64 = 6.907_755_278_982_137;

pub struct Envelope {
    pub stage: Stage,
    value: f64,
}

/// What an envelope does in one chunk
#[derive(Clone, Copy, Default)]
pub struct Steps {
    pub attack: f64,
    pub decay: f64,
    pub release: f64,
}

impl Envelope {
    pub fn new() -> Self {
        Self {
            stage: Stage::Idle,
            value: 0.0,
        }
    }
    pub fn trigger(&mut self) {
        self.stage = Stage::Attack;
    }
    pub fn release(&mut self) {
        if self.stage != Stage::Idle {
            self.stage = Stage::Release;
        }
    }
    pub fn reset(&mut self) {
        self.stage = Stage::Idle;
        self.value = 0.0;
    }
    /// Advance by one chunk. A retriggered envelope rises from where it is.
    pub fn step(&mut self, steps: Steps, sustain: f64) -> f64 {
        match self.stage {
            Stage::Idle => {}
            Stage::Attack => {
                self.value += steps.attack;
                if self.value >= 1.0 {
                    self.value = 1.0;
                    self.stage = Stage::Decay;
                }
            }
            Stage::Decay => {
                let rest = (self.value - sustain) * steps.decay;
                self.value = if rest.abs() < 1e-7 {
                    sustain
                } else {
                    sustain + rest
                };
            }
            Stage::Release => {
                self.value = (self.value + ENVELOPE_FLOOR) * steps.release - ENVELOPE_FLOOR;
                if self.value <= 0.0 {
                    self.reset();
                }
            }
        }
        self.value
    }
}

#[derive(Clone, Copy)]
pub struct Lfo {
    phase: f64,
    hold: f64,
    seed: i32,
}

impl Lfo {
    pub fn new() -> Self {
        Self {
            phase: 0.0,
            hold: 0.0,
            seed: 1,
        }
    }
    pub fn restart(&mut self, seed: i32) {
        self.phase = 0.0;
        self.seed = seed;
        self.draw();
    }
    /// The next value of the sample-and-hold, from a seeded sequence
    fn draw(&mut self) {
        self.seed = xorshift(self.seed);
        self.hold = f64::from(self.seed) / 2_147_483_648.0;
    }
    /// Advance by a part of a cycle and return the value, from -1 to 1.
    pub fn step(&mut self, cycles: f64, shape: f64, offset: f64) -> f64 {
        self.phase += cycles;
        if self.phase >= 1.0 {
            self.phase -= self.phase.floor();
            self.draw();
        }
        self.read(shape, offset)
    }
    /// Take the phase from a pattern. A phase that falls has begun a new cycle.
    pub fn follow(&mut self, phase: f64, shape: f64) -> f64 {
        if phase < self.phase {
            self.draw();
        }
        self.phase = phase;
        self.read(shape, 0.0)
    }
    /// Sine, triangle, saw up, saw down, square, and sample and hold
    fn read(&self, shape: f64, offset: f64) -> f64 {
        match shape as u32 {
            0 => -cos(2.0 * PI * (self.phase + offset)),
            1 => {
                let p = self.phase + offset;
                let x = p - p.floor();
                if x < 0.5 {
                    4.0 * x - 1.0
                } else {
                    3.0 - 4.0 * x
                }
            }
            2 => 2.0 * self.phase - 1.0,
            3 => 1.0 - 2.0 * self.phase,
            4 => {
                if self.phase < 0.5 {
                    1.0
                } else {
                    -1.0
                }
            }
            _ => self.hold,
        }
    }
}
