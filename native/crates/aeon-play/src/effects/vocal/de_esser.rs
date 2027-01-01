//! A port of `client/effects/vocal/de-esser.ts`

use crate::block::{BLOCK, Block};
use aeon_dsp::math::{cos, exp, pow, sin};
use std::f64::consts::PI;

/// An S lies above this frequency, and nearly all of a vowel lies below it.
const SPLIT_HZ: f64 = 4500.0;
/// Seconds in which the level of the S is measured, and in which the gain falls and comes back
const RISE: f64 = 0.0007;
const FALL: f64 = 0.006;
const ATTACK: f64 = 0.001;
const RELEASE: f64 = 0.015;
/// Seconds of voice that the level of the vowels is a mean of
const MEMORY: f64 = 0.5;
/// What an S is measured against before the first vowel, as the power of a vowel at -20 dB
const FIRST: f64 = 0.01;
/// Between these shares of the treble in decibels a sound turns from a vowel into an S.
const VOWEL_SHARE: f64 = -12.0;
const S_SHARE: f64 = -5.0;

fn decibels(power: f64) -> f64 {
    10.0 * libm::log10(power + 1e-12)
}

/// Turns the treble of an S down and leaves everything else as it is. The sound is split by a
/// symmetric filter into two parts that add up to it exactly, and only the upper part has a gain.
pub struct DeEsser {
    filter: Vec<f32>,
    /// The two sides, which are listened to, and the difference of the doubles
    rings: [Vec<f32>; 3],
    highs: [Vec<f32>; 3],
    voiced: Vec<bool>,
    mask: usize,
    reach: usize,
    ahead: usize,
    /// How far the levels and the gain move in a frame
    rise: f64,
    fall: f64,
    attack: f64,
    release: f64,
    memory: f64,
    frame: usize,
    high: f64,
    all: f64,
    reduction: f64,
    vowel: f64,
    sung: f64,
}

impl DeEsser {
    pub fn new(rate: f64, reach: usize, ahead: usize) -> Self {
        let taps = 2 * reach + 1;
        let cutoff = 2.0 * SPLIT_HZ / rate;
        let low: Vec<f64> = (0..taps)
            .map(|index| {
                let x = index as f64 - reach as f64;
                let sinc = if x == 0.0 {
                    cutoff
                } else {
                    sin(PI * cutoff * x) / (PI * x)
                };
                sinc * (0.5 + 0.5 * cos(PI * x / (reach + 1) as f64))
            })
            .collect();
        let sum: f64 = low.iter().sum();
        let filter = low.iter().enumerate().map(|(index, value)| {
            let middle = if index == reach { 1.0 } else { 0.0 };
            (middle - value / sum) as f32
        });
        let frames = (taps + ahead + 1).next_power_of_two();
        let follow = |seconds: f64| 1.0 - exp(-1.0 / (seconds * rate));
        Self {
            filter: filter.collect(),
            rings: std::array::from_fn(|_| vec![0.0; frames]),
            highs: std::array::from_fn(|_| vec![0.0; frames]),
            voiced: vec![false; frames],
            mask: frames - 1,
            reach,
            ahead,
            rise: follow(RISE),
            fall: follow(FALL),
            attack: follow(ATTACK),
            release: follow(RELEASE),
            memory: MEMORY * rate,
            frame: 0,
            high: 0.0,
            all: 0.0,
            reduction: 0.0,
            vowel: 0.0,
            sung: 0.0,
        }
    }

    pub fn reset(&mut self) {
        for ring in self.rings.iter_mut().chain(&mut self.highs) {
            ring.fill(0.0);
        }
        self.voiced.fill(false);
        self.frame = 0;
        (self.high, self.all, self.reduction) = (0.0, 0.0, 0.0);
        (self.vowel, self.sung) = (0.0, 0.0);
    }

    /// Change the channels in place. `voiced` says whether each frame comes from a voice, and the
    /// amount goes from 0 to 1.
    pub fn process(
        &mut self,
        block: &mut Block,
        side: &mut [f32; BLOCK],
        voiced: &[bool; BLOCK],
        amount: f64,
    ) {
        let Self {
            mask, reach, ahead, ..
        } = *self;
        let deepest = 4.0 + 14.0 * amount;
        for index in 0..BLOCK {
            let frame = self.frame;
            // Before the first frames the rings hold silence, so a place may wrap.
            let back = |frames: usize| frame.wrapping_sub(frames) & mask;
            let (mut high_power, mut all_power) = (0.0, 0.0);
            let samples = [block.left[index], block.right[index], side[index]];
            for (channel, sample) in samples.into_iter().enumerate() {
                let ring = &mut self.rings[channel];
                ring[frame & mask] = sample;
                let mut value = 0.0;
                // The two halves of the filter are the same.
                for tap in 0..reach {
                    let pair = f64::from(ring[back(tap)]) + f64::from(ring[back(2 * reach - tap)]);
                    value += f64::from(self.filter[tap]) * pair;
                }
                let middle = f64::from(ring[back(reach)]);
                value += f64::from(self.filter[reach]) * middle;
                self.highs[channel][frame & mask] = value as f32;
                if channel < 2 {
                    high_power += value * value;
                    all_power += middle * middle;
                }
            }
            high_power /= 2.0;
            all_power /= 2.0;
            self.voiced[frame & mask] = voiced[index];
            let follow = |from: f64, to: f64, up: f64, down: f64| {
                from + (to - from) * if to > from { up } else { down }
            };
            self.high = follow(self.high, high_power, self.rise, self.fall);
            self.all = follow(self.all, all_power, self.rise, self.fall);

            let mut wanted = 0.0;
            if amount > 0.0 {
                let high = decibels(self.high);
                let share = high - decibels(self.all);
                if share > VOWEL_SHARE {
                    let turn = ((share - VOWEL_SHARE) / (S_SHARE - VOWEL_SHARE)).min(1.0);
                    let vowel = decibels(if self.sung > 0.0 { self.vowel } else { FIRST });
                    let over = high - (vowel - 20.0 * amount);
                    wanted = turn * turn * (3.0 - 2.0 * turn) * over.min(deepest).max(0.0);
                }
                // An S over a held note says nothing about the level of the vowels.
                if self.voiced[back(reach)] && high_power < all_power / 4.0 {
                    self.sung = self.memory.min(self.sung + 1.0);
                    self.vowel += (all_power - self.vowel) / self.sung;
                }
            }
            self.reduction = follow(self.reduction, wanted, self.attack, self.release);
            let change = if self.reduction < 1e-4 {
                0.0
            } else {
                pow(10.0, -self.reduction / 20.0) - 1.0
            };
            let heard = |channel: usize| {
                let sound = f64::from(self.rings[channel][back(ahead + reach)]);
                (sound + change * f64::from(self.highs[channel][back(ahead)])) as f32
            };
            block.left[index] = heard(0);
            block.right[index] = heard(1);
            side[index] = heard(2);
            self.frame += 1;
        }
    }
}
