//! Tune and length for a hi-hat that is a recording. A hat has no single tone that could be played
//! again, as the kick has. It is a texture under a level that falls, so the recording is taken
//! apart into those two: the texture at an even level, and the level over time. The texture is
//! played at another pitch and the level follows its own time, which needs nothing new while the
//! texture lasts. Where the hat is to last longer, the texture goes on as short pieces of itself.

use crate::noise::{Seeded, at, seconds};
use crate::shape::Strike;
use aeon_dsp::math::{cos, exp, js_round, sin};
use std::f64::consts::PI;

/// Seconds on each side of a moment over which its level is read, at the start and later
const ATTACK_SPAN: f64 = 0.001;
const SPAN: f64 = 0.012;
/// The hat is over where its level has fallen to this share, 60 dB. What follows is a noise floor.
const SILENCE: f64 = 0.001;
/// Seconds after which the length takes hold, and which stay one piece, so that the stroke is whole
const STROKE: f64 = 0.012;
/// Seconds of a piece of texture, and how far it may lie from its place on either side. Longer
/// pieces, or pieces that fit the one before them, repeat what was just heard and ring like a loop.
const GRAIN: f64 = 0.024;
const SCATTER: f64 = 0.04;
/// Seconds in which the end fades
const END: f64 = 0.005;
/// Seconds in which a retuned texture rises, because the reading smears its first edge
const RISE: f64 = 0.00025;
/// Samples on each side that count when the texture is read between two of its samples
const REACH: f64 = 16.0;

pub struct HatParts {
    rate: f64,
    /// The recording at a level of one throughout, up to where the hat is over
    texture: Vec<f32>,
    /// The level that it had
    level: Vec<f32>,
}

impl HatParts {
    pub fn take(samples: &[f32], rate: f64) -> Self {
        let count = samples.len();
        let mut sums = vec![0.0; count + 1];
        for (i, &sample) in samples.iter().enumerate() {
            let x = f64::from(sample);
            sums[i + 1] = sums[i] + x * x;
        }
        let mut level: Vec<f32> = (0..count)
            .map(|i| {
                let time = i as f64 / rate;
                let reach = seconds(rate, (time / 3.0).clamp(ATTACK_SPAN, SPAN));
                let from = i.saturating_sub(reach as usize);
                let to = count.min(i + reach as usize + 1);
                (f64::sqrt((sums[to] - sums[from]) / (to - from) as f64) + 1e-6) as f32
            })
            .collect();
        let loudest = f64::from(level.iter().fold(0.0, |most: f32, &x| most.max(x)));
        let mut end = count;
        while end > 1 && f64::from(level[end - 1]) < loudest * SILENCE {
            end -= 1;
        }
        level.truncate(end);
        Self {
            rate,
            texture: samples
                .iter()
                .zip(&level)
                .map(|(&x, &level)| (f64::from(x) / f64::from(level)) as f32)
                .collect(),
            level,
        }
    }

    /// The hat with another pitch and length
    pub fn strike_again(&self, strike: Strike) -> Vec<f32> {
        let Self {
            rate,
            texture,
            level,
        } = self;
        let Strike { pitch, length, .. } = strike;
        // The stroke is not shortened with the rest, so a shorter hat ends that much later.
        let late = f64::max(0.0, 1.0 - length) * STROKE * rate;
        let size = (level.len() as f64 * length + late).ceil() as usize;
        let mut samples = retune(texture, *rate, pitch);
        if samples.len() < size {
            samples = prolong(&samples, *rate, size);
        }
        samples.truncate(size);
        if level.is_empty() {
            return samples;
        }
        let fade = f64::min(size as f64, seconds(*rate, END) as f64);
        let last = level.len() - 1;
        for (i, sample) in samples.iter_mut().enumerate() {
            let place = f64::min(last as f64, place_of(i as f64 / rate, length) * rate);
            let below = place.floor() as usize;
            let above = last.min(below + 1);
            let (low, high) = (f64::from(level[below]), f64::from(level[above]));
            *sample = (f64::from(*sample) * (low + (place - below as f64) * (high - low))) as f32;
            let left = (size - 1 - i) as f64 / fade;
            if left < 1.0 {
                *sample = (f64::from(*sample) * (0.5 - 0.5 * cos(PI * left))) as f32;
            }
        }
        samples
    }
}

/// A texture at another pitch and its level of one, without what would fold back from the top
fn retune(texture: &[f32], rate: f64, pitch: f64) -> Vec<f32> {
    if pitch == 1.0 {
        return texture.to_vec();
    }
    let cutoff = f64::min(1.0, 1.0 / pitch);
    let reach = (REACH / cutoff).ceil();
    let count = (texture.len() as f64 / pitch).floor() as usize;
    let mut sum = 0.0;
    let mut tuned: Vec<f32> = (0..count)
        .map(|i| {
            let place = i as f64 * pitch;
            let first = f64::max(0.0, (place - reach).ceil()) as usize;
            let last = f64::min(texture.len() as f64 - 1.0, (place + reach).floor()) as usize;
            let mut value = 0.0;
            for (j, &sample) in texture.iter().enumerate().take(last + 1).skip(first) {
                let x = j as f64 - place;
                let angle = PI * x * cutoff;
                let sinc = if angle.abs() < 1e-9 {
                    1.0
                } else {
                    sin(angle) / angle
                };
                value += f64::from(sample) * cutoff * sinc * (0.5 + 0.5 * cos((PI * x) / reach));
            }
            sum += value * value;
            value as f32
        })
        .collect();
    let gain = f64::sqrt(count as f64 / f64::max(1e-9, sum));
    let rise = seconds(rate, RISE) as f64;
    for (i, sample) in tuned.iter_mut().enumerate() {
        *sample = (f64::from(*sample) * gain * f64::min(1.0, i as f64 / rise)) as f32;
    }
    tuned
}

/// The place in the recording that a time of the new hat stands for
fn place_of(time: f64, length: f64) -> f64 {
    time / length + (1.0 - 1.0 / length) * STROKE * (1.0 - exp(-time / STROKE))
}

/// As much texture as is asked for. The stroke stays one piece. Behind it short pieces overlap,
/// each from a scattered place around the one that it stands for and every other one upside down
/// at random, so that no piece follows itself and the color still moves as it does in the
/// recording.
fn prolong(texture: &[f32], rate: f64, size: usize) -> Vec<f32> {
    let mut random = Seeded::new(4246);
    let half = seconds(rate, GRAIN / 2.0);
    let stroke = seconds(rate, STROKE);
    let first = stroke + half;
    let last = first.max(texture.len() as i64 - half);
    let size = size as i64;
    let mut samples = vec![0.0_f32; size as usize];
    let mut centre = 0;
    while centre < size + half {
        let whole = centre < first;
        let mut from = centre;
        let mut sign = 1.0;
        if !whole {
            let place = (centre as f64 / size as f64) * texture.len() as f64;
            let scatter = seconds(rate, SCATTER) as f64;
            let (first, last) = (first as f64, last as f64);
            let low = f64::min(last, f64::max(first, place - scatter));
            let high = f64::max(low, f64::min(last, place + scatter));
            from = js_round(low + random.next() * (high - low)) as i64;
            sign = if random.next() < 0.5 { -1.0 } else { 1.0 };
        }
        for i in -half..half {
            let to = centre + i;
            if to < 0 || to >= size {
                continue;
            }
            let window = cos((PI * i as f64) / (2 * half) as f64);
            // Pieces of one place add up in level, scattered ones in power.
            let alike = whole && (i < 0 || centre + half < first);
            let sample = &mut samples[to as usize];
            let piece = sign * at(texture, from + i) * if alike { window * window } else { window };
            *sample = (f64::from(*sample) + piece) as f32;
        }
        centre += half;
    }
    samples
}
