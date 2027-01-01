//! The stages of a vocal in a row: pitch, de-esser, compressor and doubles. A port of
//! `client/effects/vocal/`, see ADR 0028.

mod de_esser;
mod pitch;
mod shift;

use super::compressor::{Compressor, Settings as Compression, gain_reduction};
use crate::block::{BLOCK, Block};
use aeon_dsp::math::{js_round, pow};
use aeon_project::VocalScale;
use de_esser::DeEsser;
use shift::{ShiftSettings, Shifter};

/// Seconds that the pitch correction needs: two periods of the lowest voice and a reading of it
const SHIFT: f64 = 0.034;
/// Seconds of the filter of the de-esser on each side of its middle
const REACH: f64 = 0.00065;
/// Seconds that the gain of the de-esser moves ahead of the sound
const AHEAD: f64 = 0.002;

/// The peaks of a vocal that keep their level however hard it is compressed, in decibels
const LEVEL_DB: f64 = -10.0;
const ATTACK: f64 = 0.005;
const RELEASE: f64 = 0.12;
/// The level of the doubles at full width, against the voice
const WIDEST: f64 = 0.8;

/// The frames that each part of the processor is late by, for every pitch and setting
#[derive(Clone, Copy)]
struct Delays {
    shift: usize,
    reach: usize,
    ahead: usize,
}

impl Delays {
    fn new(rate: f64) -> Self {
        let frames = |seconds: f64| js_round(seconds * rate) as usize;
        Self {
            shift: frames(SHIFT),
            reach: frames(REACH),
            ahead: frames(AHEAD),
        }
    }
}

/// Frames from a sound to its place in the output of the vocal processor
pub fn vocal_latency(rate: f64) -> usize {
    let Delays {
        shift,
        reach,
        ahead,
    } = Delays::new(rate);
    shift + reach + ahead
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VocalSettings {
    /// The root of the scale, from 0 for C to 11 for B
    pub root: u8,
    pub scale: VocalScale,
    /// Percent, and the speed in milliseconds
    pub tune: f64,
    pub speed_ms: f64,
    pub de_ess: f64,
    pub compress: f64,
    pub double: f64,
}

/// What one amount from 0 to 1 means for the compressor, and the gain behind it
fn compression(amount: f64) -> (Compression, f64) {
    let threshold_db = -8.0 - 24.0 * amount;
    let ratio = 1.0 + 3.0 * amount;
    let settings = Compression {
        threshold_db,
        ratio,
        attack: ATTACK,
        release: RELEASE,
    };
    (settings, gain_reduction(LEVEL_DB, threshold_db, ratio))
}

pub struct Vocal {
    shifter: Shifter,
    de_esser: DeEsser,
    compressor: Compressor,
}

impl Vocal {
    pub fn new(rate: f64) -> Self {
        let delays = Delays::new(rate);
        Self {
            shifter: Shifter::new(rate, delays.shift),
            de_esser: DeEsser::new(rate, delays.reach, delays.ahead),
            compressor: Compressor::new(rate),
        }
    }

    pub fn reset(&mut self) {
        self.shifter.reset();
        self.de_esser.reset();
        self.compressor.reset();
    }

    /// The pitch that is sung now, as a MIDI note with its cents
    pub fn pitch(&self) -> Option<f64> {
        self.shifter.pitch()
    }

    pub fn process(&mut self, block: &mut Block, settings: &VocalSettings) {
        let mut side = [0.0; BLOCK];
        let mut voiced = [false; BLOCK];
        let double = settings.double / 100.0;
        let shift = ShiftSettings {
            root: settings.root,
            scale: settings.scale,
            tune: settings.tune / 100.0,
            speed: settings.speed_ms / 1000.0,
            double: double > 0.0,
        };
        self.shifter.process(block, &mut side, &mut voiced, &shift);
        self.de_esser
            .process(block, &mut side, &voiced, settings.de_ess / 100.0);
        let (compression, makeup_db) = compression(settings.compress / 100.0);
        let mut change = [0.0; BLOCK];
        self.compressor
            .process(&block.left, &block.right, &mut change, compression);
        let makeup = pow(10.0, makeup_db / 20.0);
        block.each(|index, left, right| {
            let gain = makeup * (1.0 + f64::from(change[index]));
            // What the doubles give to one side they take from the other, so mono stays as it was.
            let wide = WIDEST * double * f64::from(side[index]);
            *left = (gain * (f64::from(*left) + wide)) as f32;
            *right = (gain * (f64::from(*right) - wide)) as f32;
        });
        block.mono = false;
    }
}
