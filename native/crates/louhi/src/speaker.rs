//! The amplifier, the filter and the speaker that turns

use crate::curves::{ENVELOPE_OCTAVES, ceiling, soft};
use crate::half_band::HalfBand;
use crate::sine::{Table, sine};
use crate::spec::*;
use aeon_dsp::math::{exp, pow, tan};
use std::f64::consts::{PI, SQRT_2, TAU};

/// The sound below this stays in the middle and does not turn. The split falls by 24 dB an octave
/// and lies a little above 200 Hz, so that what is below 200 Hz is still.
const STILL_HZ: f64 = 250.0;
/// The time in which a struck key opens the filter, so that it does not click
const SWEEP_SECONDS: f64 = 0.001;
/// Where the horn of the rotary speaker takes over from the drum
const HORN_HZ: f64 = 800.0;
/// Turns in a second of the horn and the drum, slow and fast
const HORN_TURNS: [f64; 2] = [0.8, 6.7];
const DRUM_TURNS: [f64; 2] = [0.66, 5.7];
/// Seconds in which they get most of the way to another speed
const HORN_INERTIA: f64 = 0.45;
const DRUM_INERTIA: f64 = 1.6;
/// Positions of the movement switch
const OFF: usize = 0;
const CHORUS: usize = 1;
const CHORUS_TURNS: [f64; 2] = [0.55, 5.2];
/// The longest way of the sound through the speaker
pub const TAIL_SECONDS: f64 = 0.03;

/// A line of a few milliseconds, read between two samples
struct Line {
    ring: Box<[f64]>,
}

impl Line {
    #[inline]
    fn late(&self, at: usize, wait: f64) -> f64 {
        let size = self.ring.len();
        let whole = wait.floor();
        let back = whole as usize;
        let first = self.ring[(at + size - back) % size];
        first + (wait - whole) * (self.ring[(at + size - back - 1) % size] - first)
    }
}

/// A filter of two poles, into what is below its corner and what is above
#[derive(Clone, Copy, Default)]
struct Split([f64; 2]);

/// What the speaker reads for a block
pub struct Turn<'a> {
    pub smooth: &'a [f64; COUNT],
    pub target: &'a [f64; COUNT],
    /// The corner of the filter in turns a sample, the fall of its envelope and the drive
    pub corner: f64,
    pub sweep_fall: f64,
    pub push: f64,
}

pub struct Speaker {
    rate: f64,
    up1: HalfBand<8>,
    up2: HalfBand<4>,
    down1: HalfBand<4>,
    down2: HalfBand<8>,
    tone1: f64,
    tone2: f64,
    /// The envelope of the filter, which every struck key opens anew for all of them
    sweep: f64,
    opening: bool,
    octaves: f64,
    opened: f64,
    g: f64,
    offset: f64,
    split: [Split; 3],
    still: f64,
    still_gain: f64,
    drum1: f64,
    horn: f64,
    /// The movement that is heard, and its depth
    shown: usize,
    depth: f64,
    drum: f64,
    horn_turns: f64,
    drum_turns: f64,
    high: Line,
    middle: Line,
    at: usize,
    volume: f64,
    /// Samples that are left of a cut
    pub cut: usize,
    cut_samples: f64,
}

impl Speaker {
    pub fn new(rate: f64, cut_samples: usize) -> Self {
        let still = tan((PI * STILL_HZ) / rate);
        let size = (TAIL_SECONDS * rate).ceil() as usize + 4;
        let line = || Line {
            ring: vec![0.0; size].into_boxed_slice(),
        };
        Self {
            rate,
            up1: HalfBand::new(),
            up2: HalfBand::new(),
            down1: HalfBand::new(),
            down2: HalfBand::new(),
            tone1: 0.0,
            tone2: 0.0,
            sweep: 0.0,
            opening: false,
            octaves: 0.0,
            opened: 0.0,
            g: 0.0,
            offset: 0.0,
            split: [Split::default(); 3],
            still,
            still_gain: 1.0 / (1.0 + still * (still + SQRT_2)),
            drum1: 0.0,
            horn: 0.0,
            shown: 0,
            depth: 0.0,
            drum: 0.0,
            horn_turns: 0.0,
            drum_turns: 0.0,
            high: line(),
            middle: line(),
            at: 0,
            volume: 0.0,
            cut: 0,
            cut_samples: cut_samples as f64,
        }
    }

    /// Put everything where the controls were turned, while nothing sounds.
    pub fn settle(&mut self, target: &[f64; COUNT]) {
        self.volume = 2.0 * (target[VOLUME] * target[VOLUME]);
        let fast = target[SPEED] as usize;
        self.shown = target[MOVEMENT] as usize;
        let rotary = self.shown != CHORUS;
        self.depth = if self.shown == OFF {
            0.0
        } else {
            target[DEPTH]
        };
        self.horn_turns = (if rotary { HORN_TURNS } else { CHORUS_TURNS })[fast];
        self.drum_turns = DRUM_TURNS[fast];
    }

    pub fn reset(&mut self) {
        self.up1.reset();
        self.up2.reset();
        self.down1.reset();
        self.down2.reset();
        self.tone1 = 0.0;
        self.tone2 = 0.0;
        self.offset = 0.0;
        self.sweep = 0.0;
        self.opening = false;
        self.octaves = 0.0;
        self.opened = 0.0;
        self.g = 0.0;
        self.split = [Split::default(); 3];
        self.drum1 = 0.0;
        self.horn = 0.0;
        self.drum = 0.0;
        self.high.ring.fill(0.0);
        self.middle.ring.fill(0.0);
    }

    /// A struck key opens the filter, by so many octaves more or less.
    pub fn open(&mut self, octaves: f64) {
        self.opening = true;
        self.octaves = octaves;
    }

    /// One sample into what is below the corner and what is above
    #[inline]
    fn halve(&mut self, index: usize, x: f64) -> [f64; 2] {
        let still = self.still;
        let Split([first, second]) = self.split[index];
        let high = (x - (SQRT_2 + still) * first - second) * self.still_gain;
        let band = still * high + first;
        let low = still * band + second;
        self.split[index] = Split([still * high + band, still * band + low]);
        [low, high]
    }

    /// The bus through the amplifier and the speaker. Returns the highest sample, and whether a cut
    /// has ended.
    pub fn speak(
        &mut self,
        sines: &Table,
        turn: &Turn,
        bus: &[f64],
        left: &mut [f32],
        right: &mut [f32],
    ) -> (f64, bool) {
        let Turn { smooth, target, .. } = turn;
        let rate = self.rate;
        let length = bus.len() as f64;
        let drive = smooth[DRIVE];
        let push = turn.push;
        // The level of a full registration stays as the drive is turned up, and its first part fades
        // the stage in, so that no drive leaves the sines as they are.
        let mix = (10.0 * drive).min(1.0);
        let makeup = 0.25 / soft(0.25 * push);
        let lean = 0.15;
        let leant = soft(lean);
        let block = exp((-TAU * 8.0) / rate);
        // A low-pass of two poles in state-variable form, flat up to its corner without resonance
        if self.opening {
            self.sweep += length / (SWEEP_SECONDS * rate);
            if self.sweep >= 1.0 {
                self.sweep = 1.0;
                self.opening = false;
            }
        } else {
            self.sweep *= exp(-turn.sweep_fall * length);
        }
        self.opened += (1.0 - exp(-length / (0.002 * rate))) * (self.octaves - self.opened);
        let corner = turn.corner
            * pow(
                2.0,
                self.opened + ENVELOPE_OCTAVES * smooth[ENV_MOD] * self.sweep,
            );
        let aim = tan(PI * corner.max(30.0 / rate).min(0.42));
        let mut g = if self.g == 0.0 { aim } else { self.g };
        let g_step = (aim - g) / length;
        self.g = aim;
        let damping = SQRT_2 * (1.0 - 0.92 * smooth[RESONANCE]);

        // The depth goes down and up again where the movement is switched.
        let wanted = target[MOVEMENT] as usize;
        let depth_from = self.depth;
        self.depth += (1.0 - exp(-length / (crate::engine::SMOOTHING_SECONDS * rate)))
            * ((if self.shown == wanted {
                smooth[DEPTH]
            } else {
                0.0
            }) - self.depth);
        if self.shown != wanted && self.depth < 0.002 {
            self.shown = wanted;
        }
        let movement = self.shown;
        if movement == OFF {
            self.depth = 0.0;
        }
        let depth_step = (self.depth - depth_from) / length;
        let mut depth = depth_from;
        let rotary = movement != CHORUS;
        let fast = target[SPEED] as usize;
        let horn_aim = (if rotary { HORN_TURNS } else { CHORUS_TURNS })[fast];
        let drum_aim = DRUM_TURNS[fast];
        self.horn_turns +=
            (1.0 - exp(-length / (HORN_INERTIA * rate))) * (horn_aim - self.horn_turns);
        self.drum_turns +=
            (1.0 - exp(-length / (DRUM_INERTIA * rate))) * (drum_aim - self.drum_turns);
        let horn_step = self.horn_turns / rate;
        // A fast chorus swings by less. The swing follows the speed, so that a switch does not click.
        let share = (self.horn_turns - CHORUS_TURNS[0]) / (CHORUS_TURNS[1] - CHORUS_TURNS[0]);
        let swing = 0.0022 - 0.0016 * share.clamp(0.0, 1.0);
        let drum_step = self.drum_turns / rate;
        let split = 1.0 - exp((-TAU * HORN_HZ) / rate);

        let mut volume = self.volume;
        self.volume = 2.0 * (smooth[VOLUME] * smooth[VOLUME]);
        let volume_step = (self.volume - volume) / length;
        let mut loudest: f64 = 0.0;
        let mut ended = false;
        for ((&input, left), right) in bus.iter().zip(left).zip(right) {
            // The amplifier, whose bend makes new overtones, runs at four times the rate.
            let halves = self.up1.up(input).map(|half| {
                let [one, two] = self.up2.up(half);
                let bent_one = one + mix * (makeup * (soft(push * one + lean) - leant) - one);
                let bent_two = two + mix * (makeup * (soft(push * two + lean) - leant) - two);
                self.down1.down(bent_one, bent_two)
            });
            let mut amplified = self.down2.down(halves[0], halves[1]);
            // The lean of the stage leaves an offset, which goes out through a high-pass at 8 Hz.
            if mix > 0.0 {
                self.offset += (1.0 - block) * (amplified - self.offset);
                amplified -= mix * self.offset;
            }
            g += g_step;
            let a1 = 1.0 / (1.0 + g * (g + damping));
            let a2 = g * a1;
            let a3 = g * a2;
            let v3 = amplified - self.tone2;
            let v1 = a1 * self.tone1 + a2 * v3;
            let v2 = self.tone2 + a2 * self.tone1 + a3 * v3;
            self.tone1 = 2.0 * v1 - self.tone1;
            self.tone2 = 2.0 * v2 - self.tone2;

            // The speaker: what is low stays in the middle, and the rest goes round. The two halves
            // add up to a level that is flat.
            let [below, upper] = self.halve(0, v2);
            let [lowest, _] = self.halve(1, below);
            let [_, rest] = self.halve(2, upper);
            self.drum1 += split * (rest - self.drum1);
            self.horn += horn_step;
            if self.horn >= 1.0 {
                self.horn -= 1.0;
            }
            self.drum += drum_step;
            if self.drum >= 1.0 {
                self.drum -= 1.0;
            }
            self.at = (self.at + 1) % self.high.ring.len();
            self.high.ring[self.at] = rest - self.drum1;
            self.middle.ring[self.at] = self.drum1;
            depth += depth_step;
            let (mut l, mut r) = (rest, rest);
            if depth > 0.0 {
                let high = |seconds: f64| self.high.late(self.at, seconds * rate);
                let middle = |seconds: f64| self.middle.late(self.at, seconds * rate);
                if rotary {
                    // Two ears a third of a turn apart hear the horn come and go, higher and lower.
                    let near = sine(sines, self.horn);
                    let far = sine(sines, self.horn + 0.33);
                    let drum_near = sine(sines, self.drum + 0.25);
                    let drum_far = sine(sines, self.drum + 0.58);
                    let way = 0.00035 * depth;
                    l = (1.0 + 0.5 * depth * near) * high(way * (1.0 - near))
                        + (1.0 + 0.3 * depth * drum_near) * middle(way * (1.0 - drum_near));
                    r = (1.0 + 0.5 * depth * far) * high(way * (1.0 - far))
                        + (1.0 + 0.3 * depth * drum_far) * middle(way * (1.0 - drum_far));
                } else {
                    let one = 0.006 + swing * sine(sines, self.horn);
                    let two = 0.006 + swing * sine(sines, self.horn + 0.5);
                    let wet = 0.7 * depth;
                    let dry = 1.0 / (1.0 + wet * wet).sqrt();
                    l = dry * (rest + wet * (high(one) + middle(one)));
                    r = dry * (rest + wet * (high(two) + middle(two)));
                }
            }
            volume += volume_step;
            let mut fade = volume;
            if self.cut > 0 {
                self.cut -= 1;
                fade *= self.cut as f64 / self.cut_samples;
                ended = self.cut == 0;
            }
            let x = ceiling(fade * (lowest + l));
            let y = ceiling(fade * (lowest + r));
            *left = x as f32;
            *right = y as f32;
            loudest = loudest.max(x.abs()).max(y.abs());
        }
        (loudest, ended)
    }
}
