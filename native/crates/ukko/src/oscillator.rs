//! The wavetable oscillators

use crate::curves::{detune_cents, level_gain};
use crate::tables::{SIZES, TABLE_SCALE, Wavetable, level_for};
use aeon_dsp::math::{cos, js_round, pow, sin};
use std::f64::consts::{PI, SQRT_2};

pub const UNISON: usize = 5;
/// The highest step of a phase, in cycles per sample
pub const MAX_STEP: f64 = 0.45;

/// Where the voices of a unison lie between -1 and 1, in detune and in the stereo image
const UNISON_PLACES: [&[f64]; UNISON] = [
    &[0.0],
    &[-1.0, 1.0],
    &[0.0, -1.0, 1.0],
    &[-1.0 / 3.0, 1.0 / 3.0, -1.0, 1.0],
    &[0.0, -0.5, 0.5, -1.0, 1.0],
];

/// The controls of one oscillator
pub struct Settings {
    pub table: usize,
    pub octave: f64,
    pub semitone: f64,
    pub fine: f64,
    pub level: f64,
    pub unison: usize,
    pub detune: f64,
    pub spread: f64,
}

/// What all voices share of one wavetable oscillator
pub struct Bank {
    table: usize,
    /// Falls to zero and rises again around a change of table
    fade: f64,
    level: f64,
    next_level: f64,
    /// Unison voices that still have a level
    slots: usize,
    max_ratio: f64,
    /// Pitch ratio to the note, from octave, semitone and fine tuning
    pub tune: f64,
    ratio: [f64; UNISON],
    left: [f64; UNISON],
    right: [f64; UNISON],
}

impl Bank {
    pub fn new() -> Self {
        Self {
            table: 0,
            fade: 1.0,
            level: 0.0,
            next_level: 0.0,
            slots: 1,
            max_ratio: 1.0,
            tune: 1.0,
            ratio: [1.0; UNISON],
            left: [0.0; UNISON],
            right: [0.0; UNISON],
        }
    }

    pub fn update(&mut self, set: &Settings, smoothing: f64, fade_step: f64, snap: bool) {
        if snap {
            self.table = set.table;
            self.fade = 1.0;
        } else if set.table != self.table {
            self.fade -= fade_step;
            if self.fade <= 0.0 {
                self.fade = 0.0;
                self.table = set.table;
            }
        } else if self.fade < 1.0 {
            self.fade = (self.fade + fade_step).min(1.0);
        }
        self.level = self.next_level;
        self.next_level = (level_gain(set.level) * self.fade) / TABLE_SCALE;
        if snap {
            self.level = self.next_level;
        }
        self.tune = pow(
            2.0,
            set.octave + (js_round(set.semitone) + set.fine / 100.0) / 12.0,
        );

        let count = set.unison;
        let places = UNISON_PLACES[count - 1];
        let cents = detune_cents(set.detune);
        let norm = 1.0 / (count as f64).sqrt();
        let mut slots = count;
        let mut max_ratio: f64 = 1.0;
        #[allow(clippy::needless_range_loop)]
        for u in 0..UNISON {
            let mut left = 0.0;
            let mut right = 0.0;
            if u < count {
                self.ratio[u] = pow(2.0, (cents * places[u]) / 1200.0);
                let angle = ((1.0 + set.spread * places[u]) * PI) / 4.0;
                left = SQRT_2 * cos(angle) * norm;
                right = SQRT_2 * sin(angle) * norm;
            }
            if snap || (left - self.left[u]).abs() + (right - self.right[u]).abs() < 1e-6 {
                self.left[u] = left;
                self.right[u] = right;
            } else {
                self.left[u] += smoothing * (left - self.left[u]);
                self.right[u] += smoothing * (right - self.right[u]);
            }
            if self.left[u] != 0.0 || self.right[u] != 0.0 {
                slots = slots.max(u + 1);
                max_ratio = max_ratio.max(self.ratio[u]);
            }
        }
        self.slots = slots;
        self.max_ratio = max_ratio;
    }
}

/// One wavetable oscillator of one voice
pub struct Oscillator {
    offset: f64,
    phase: [f64; UNISON],
    /// Phase step and frame position at the end of the last chunk
    step: f64,
    frame: f64,
    /// Slewed position, from 0 to 1
    pub position: f64,
}

/// A place between two frames of a table, for the samples of one cycle
struct Frames<'a> {
    first: &'a [i16],
    second: &'a [i16],
    between: f64,
    size: f64,
}

impl Frames<'_> {
    #[inline(always)]
    fn read(&self, phase: f64) -> f64 {
        let x = phase * self.size;
        let j = x as i32 as usize;
        let f = x - j as f64;
        let a = f64::from(self.first[j]);
        let b = f64::from(self.second[j]);
        let lower = a + f * (f64::from(self.first[j + 1]) - a);
        lower + self.between * (b + f * (f64::from(self.second[j + 1]) - b) - lower)
    }
}

impl Oscillator {
    pub fn new(offset: f64) -> Self {
        Self {
            offset,
            phase: [0.0; UNISON],
            step: 0.0,
            frame: 0.0,
            position: 0.0,
        }
    }

    /// The first unison voice starts its cycle. The others are spread out, the same way each time.
    pub fn reset(&mut self) {
        for (u, phase) in self.phase.iter_mut().enumerate() {
            let x = if u > 0 {
                self.offset + u as f64 * 0.618_033_988_7
            } else {
                0.0
            };
            *phase = x - x.floor();
        }
    }

    /// Add the oscillator to the mix buffers of a voice, to the right one only if it is `wide`.
    pub fn render(
        &mut self,
        bank: &Bank,
        tables: &[Wavetable],
        step: f64,
        fresh: bool,
        wide: bool,
        mix_l: &mut [f64],
        mix_r: &mut [f64],
    ) {
        let count = mix_l.len() as f64;
        let table = &tables[bank.table];
        let last = (table.frames - 1) as f64;
        let frame_end = self.position * last;
        let mut frame = if fresh {
            frame_end
        } else {
            self.frame.min(last)
        };
        let mut inc = if fresh { step } else { self.step };
        self.frame = frame_end;
        self.step = step;
        let mut level = bank.level;
        if level == 0.0 && bank.next_level == 0.0 {
            return;
        }
        let d_frame = (frame_end - frame) / count;
        let d_inc = (step - inc) / count;
        let d_level = (bank.next_level - level) / count;
        let mip = level_for(inc.max(step) * bank.max_ratio);
        let size = SIZES[mip];
        let stride = size + 1;
        let data = &table.data[table.offsets[mip]..];
        let slots = bank.slots;
        let (ratio, left, right) = (&bank.ratio, &bank.left, &bank.right);
        for (out_l, out_r) in mix_l.iter_mut().zip(mix_r.iter_mut()) {
            let whole = frame as i32;
            let first = whole as usize * stride;
            let frames = Frames {
                first: &data[first..first + stride],
                second: &data[first + stride..first + 2 * stride],
                between: frame - f64::from(whole),
                size: size as f64,
            };
            let mut l = 0.0;
            let mut r = 0.0;
            for u in 0..slots {
                let mut p = self.phase[u] + inc * ratio[u];
                if p >= 1.0 {
                    p -= 1.0;
                }
                self.phase[u] = p;
                let sample = frames.read(p);
                l += sample * left[u];
                r += sample * right[u];
            }
            *out_l += l * level;
            if wide {
                *out_r += r * level;
            }
            frame += d_frame;
            inc += d_inc;
            level += d_level;
        }
    }
}
