//! An envelope with exponential stages, as an analog one has

use crate::math::{exp, log};

#[derive(Clone, Copy, PartialEq)]
pub enum Stage {
    Attack,
    Decay,
    Release,
}

/// The attack aims above the top so that it arrives, and the other stages below their end.
const ATTACK_TARGET: f64 = 1.3;
const ENV_FLOOR: f64 = 0.001;

/// The steps of an envelope in a sample
#[derive(Clone, Copy)]
pub struct Steps {
    pub attack: f64,
    pub decay: f64,
    pub release: f64,
}

impl Steps {
    /// From seconds. The attack arrives in its time. Decay and release cover 95% of the way in
    /// theirs.
    pub fn new(attack: f64, decay: f64, release: f64, rate: f64) -> Self {
        let fall = |seconds: f64| 1.0 - exp(-3.0 / (seconds * rate));
        Self {
            attack: 1.0 - exp(-log(ATTACK_TARGET / (ATTACK_TARGET - 1.0)) / (attack * rate)),
            decay: fall(decay),
            release: fall(release),
        }
    }
}

#[derive(Clone, Copy)]
pub struct Envelope {
    pub value: f64,
    pub stage: Stage,
}

impl Envelope {
    pub const REST: Self = Self {
        value: 0.0,
        stage: Stage::Release,
    };

    #[inline]
    pub fn advance(&mut self, steps: Steps, sustain: f64) {
        let Self { value, stage } = self;
        match stage {
            Stage::Attack => {
                *value += steps.attack * (ATTACK_TARGET - *value);
                if *value >= 1.0 {
                    *value = 1.0;
                    *stage = Stage::Decay;
                }
            }
            Stage::Decay => {
                *value += steps.decay * (sustain - ENV_FLOOR - *value);
                if *value < sustain {
                    *value = sustain;
                }
            }
            Stage::Release => {
                *value -= steps.release * (ENV_FLOOR + *value);
                if *value < 0.0 {
                    *value = 0.0;
                }
            }
        }
    }
}
