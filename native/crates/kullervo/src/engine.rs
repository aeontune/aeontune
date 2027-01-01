//! The voices of Kullervo and what they share

use crate::curves::*;
use crate::ensemble::Ensemble;
use crate::reverb::{LOOP_SECONDS, Reverb};
use crate::spec::*;
use crate::voice::{MAX_UNISON, UNITS, Voice};
use aeon_dsp::echo::{Echo, MAX_DELAY_SECONDS};
use aeon_dsp::envelope::{Stage, Steps};
use aeon_dsp::math::{cos, exp, js_round, log2, pow, sin, tan, xorshift};
use aeon_dsp::shape::{clip, settle, tempo};
use aeon_dsp::waves::Pace;
use aeon_dsp::{Instrument, Note, Param, Program};
use std::collections::VecDeque;
use std::f64::consts::{LN_2, PI, SQRT_2};

/// Notes that sound at once before the oldest one gives way
pub const MAX_VOICES: usize = 8;
/// Cents that the fixed tuning of an oscillator is off at full Drift, each way
const DRIFT_TRIM_CENTS: f64 = 3.0;
/// Cents that an oscillator wanders at full Drift, each way
const DRIFT_WANDER_CENTS: f64 = 5.0;
/// Octaves that the cutoff of a voice is off at full Drift, each way
const DRIFT_CUTOFF_OCTAVES: f64 = 0.12;
/// A voice that gave way fades in a slot of its own, so the note that took its place can start.
const SLOTS: usize = MAX_VOICES + 4;
/// Samples between updates of pitch, cutoff and the LFO
const CHUNK: usize = 16;
const MAX_QUEUE: usize = 4096;
/// Phase steps above this fold the correction of one edge over the next.
const MAX_STEP: f64 = 0.24;
const SEMITONE: f64 = LN_2 / 12.0;
const CENT: f64 = LN_2 / 1200.0;
/// Where the unison layers sit between the note and the full detune, by the number of layers
const LAYER_DETUNE: [[f64; MAX_UNISON]; MAX_UNISON] = [
    [0.0, 0.0, 0.0, 0.0],
    [-1.0, 1.0, 0.0, 0.0],
    [-1.0, 1.0, 0.06, 0.0],
    [-1.0, 1.0, -0.36, 0.4],
];
/// Where the layers sit between the centre and the full spread. Oscillator 2 sits opposite.
const LAYER_PAN: [[f64; MAX_UNISON]; MAX_UNISON] = [
    [1.0, 0.0, 0.0, 0.0],
    [1.0, -1.0, 0.0, 0.0],
    [1.0, -1.0, 0.0, 0.0],
    [1.0, -1.0, -0.5, 0.5],
];
/// A single note of the first program at full velocity peaks near -12 dBFS with this.
const OUTPUT_LEVEL: f64 = 0.15;
/// The level of one oscillator at the filter. The ladder is linear up to 1, so one or two
/// oscillators pass clean and a full mix or a unison stack leans into the saturation.
const INPUT_LEVEL: f64 = 0.4;
/// Makes up for the treble that the smoothing of the oscillator edges takes away
const TILT: f64 = 0.22;
const SMOOTHING_SECONDS: f64 = 0.008;
const STEAL_SECONDS: f64 = 0.004;
const CUT_SECONDS: f64 = 0.003;
const SWITCH_SECONDS: f64 = 0.002;
const VELOCITY_SECONDS: f64 = 0.002;
/// Time constant of the wander of an oscillator, and how often it turns to a new aim
const WANDER_SECONDS: f64 = 0.35;
const WANDER_TURN_SECONDS: f64 = 0.2;
const WANDER_TURN_SPAN: f64 = 0.5;
/// Output below this for longer than the effects run counts as silence, about -90 dBFS.
const QUIET: f64 = 3e-5;
/// The tank of the reverb has passed its taps once it has been quiet for this long.
const REVERB_QUIET_SECONDS: f64 = 1.0;
/// White noise at full scale is much louder than a saw of the same peak.
const NOISE_LEVEL: f64 = 0.6;

const SAW: usize = 0;
const PULSE: usize = 1;
const TRIANGLE: usize = 2;
const MONO: usize = 1;
const LEGATO: usize = 2;

/// Gains that run in a straight line through a block, so that a turned knob does not buzz. The
/// first sixteen are the left and the right gain of each oscillator.
mod ramp {
    use super::UNITS;
    pub const LEFT: usize = 0;
    pub const RIGHT: usize = UNITS;
    pub const WIDTH1: usize = 2 * UNITS;
    pub const WIDTH2: usize = WIDTH1 + 1;
    pub const SUB: usize = WIDTH1 + 2;
    pub const NOISE: usize = WIDTH1 + 3;
    pub const FEEDBACK: usize = WIDTH1 + 4;
    pub const DRIVE: usize = WIDTH1 + 5;
    pub const POST: usize = WIDTH1 + 6;
    pub const HIGH_PASS: usize = WIDTH1 + 7;
    pub const LEVEL: usize = WIDTH1 + 8;
    pub const COUNT: usize = WIDTH1 + 9;
}

/// The knobs that move smoothly to where they were turned
const SMOOTHED: [usize; 25] = [
    OSC2_FINE,
    PULSE_WIDTH,
    SPREAD,
    BALANCE,
    SUB,
    NOISE,
    LEVEL,
    CUTOFF,
    RESONANCE,
    DRIVE,
    HIGH_PASS,
    KEY_FOLLOW,
    ENV_DEPTH,
    F_SUSTAIN,
    A_SUSTAIN,
    LFO_PITCH,
    LFO_PW,
    LFO_FILTER,
    DETUNE,
    DRIFT,
    ENSEMBLE,
    DELAY_FEEDBACK,
    DELAY_MIX,
    REVERB,
    REVERB_TIME,
];

/// The switches as they sound. They follow the controls once the voices have dipped.
#[derive(Clone, Copy, PartialEq)]
struct Switches {
    waves: [usize; 2],
    unison: usize,
}

impl Switches {
    fn of(values: &[f64; COUNT]) -> Self {
        Self {
            waves: [values[OSC1_WAVE] as usize, values[OSC2_WAVE] as usize],
            unison: (values[UNISON] as usize).clamp(1, MAX_UNISON),
        }
    }
}

/// What the curves of the panel make of the controls
struct Curves {
    lfo_hz: Curve,
    vibrato: Curve,
    unison: Curve,
    feedback: Curve,
    drive: Curve,
    high_pass: Curve,
    level: Curve,
    reverb: Curve,
    fade: Curve,
    cutoff: Curve,
}

/// What a block of every voice shares
struct Shared {
    rate: f64,
    values: [f64; COUNT],
    smooth: [f64; COUNT],
    switches: Switches,
    seed: i32,
    /// Where each gain is at the end of the block, where it started and its step a sample
    now: [f64; ramp::COUNT],
    from: [f64; ramp::COUNT],
    stride: [f64; ramp::COUNT],
    /// Any oscillator sits off the centre, so that the two sides differ
    stereo: bool,
    high_passed: bool,
    layer_cents: [f64; MAX_UNISON],
    osc2_semitones: f64,
    transpose: f64,
    /// What the LFO adds to the pitch and to the cutoff at its full depth for a voice
    lfo_semitones: f64,
    lfo_octaves: f64,
    /// Samples in which a voice fades the LFO in
    fade_samples: f64,
    cutoff_octaves: f64,
    amp: Steps,
    filter: Steps,
    steal_step: f64,
    velocity_slew: f64,
    wander_slew: [f64; CHUNK + 1],
    /// By sample: the feedback and the drive of the ladder, and the high-pass
    loops: [[f64; 2]; CHUNK],
    high: [[f64; 3]; CHUNK],
    bus_left: [f64; CHUNK],
    bus_right: [f64; CHUNK],
}

pub struct Kullervo {
    shared: Shared,
    bpm: f64,
    queue: VecDeque<Note>,
    voices: [Voice; SLOTS],
    born: u64,
    /// The slot that the next note looks at first, so that notes take the voices in turn
    next: usize,
    /// Samples rendered. Blocks end on a grid of it, whatever sizes the caller asks for.
    clock: usize,
    /// No voice sounds and the effects have run out
    asleep: bool,
    quiet: f64,
    /// Samples left of the fade that `silence` started
    cut: usize,
    cut_samples: usize,
    /// The times of the envelopes were turned
    turned: bool,
    /// Falls to zero while a switch of the sound changes
    dip: f64,
    dipping: f64,
    dip_step: f64,
    lfo_phase: f64,
    /// The value of the random steps of the LFO
    lfo_hold: f64,
    curves: Curves,
    aim: [f64; ramp::COUNT],
    /// The first block after a rest starts where the controls are.
    rested: bool,
    slew: [f64; CHUNK + 1],
    tilt_left: [f64; 2],
    tilt_right: [f64; 2],
    ensemble: Ensemble,
    echo: Echo,
    reverb: Reverb,
    reverb_rests: bool,
}

/// Add a wave to both sides of a voice, with the gains of an oscillator.
#[inline]
fn oscillate(
    (a, b): (&mut [f64], &mut [f64]),
    (mut left, left_step): (f64, f64),
    (mut right, right_step): (f64, f64),
    mut wave: impl FnMut() -> f64,
) {
    for (a, b) in a.iter_mut().zip(b) {
        left += left_step;
        right += right_step;
        let x = wave();
        *a += left * x;
        *b += right * x;
    }
}

/// A pulse: a step up at the wrap and one down at the width
#[inline]
fn pulse(pace: Pace, p: f64, width: f64) -> f64 {
    let mut q = p - width;
    if q < 0.0 {
        q += 1.0;
    }
    // Without the mean, so that a narrow pulse carries no offset into the filter.
    (if p < width { 2.0 } else { 0.0 }) - width - width + 2.0 * pace.step(p) - 2.0 * pace.step(q)
}

/// A sine by its series over a quarter of the cycle, within 4e-6 of the true one
#[inline]
fn sine(p: f64) -> f64 {
    let mut q = if p < 0.5 { p } else { p - 1.0 };
    if q > 0.25 {
        q = 0.5 - q;
    } else if q < -0.25 {
        q = -0.5 - q;
    }
    let t = 2.0 * PI * q;
    let s = t * t;
    t * (1.0 + s * (-1.0 / 6.0 + s * (1.0 / 120.0 + s * (-1.0 / 5040.0 + s / 362_880.0))))
}

impl Shared {
    fn random(&mut self) -> f64 {
        self.seed = xorshift(self.seed);
        f64::from(self.seed as u32) / 4_294_967_296.0
    }

    fn envelopes(&mut self) {
        let values = &self.values;
        let steps = |attack: usize, decay: usize, release: usize| {
            Steps::new(
                attack_seconds(values[attack]),
                decay_seconds(values[decay]),
                decay_seconds(values[release]),
                self.rate,
            )
        };
        let amp = steps(A_ATTACK, A_DECAY, A_RELEASE);
        let filter = steps(F_ATTACK, F_DECAY, F_RELEASE);
        self.amp = amp;
        self.filter = filter;
    }

    /// Where a gain starts in the block and its step
    #[inline]
    fn gain(&self, ramp: usize) -> (f64, f64) {
        (self.from[ramp], self.stride[ramp])
    }

    /// Add a block of one voice to the bus.
    fn voice(&mut self, v: &mut Voice, length: usize) {
        let rate = self.rate;
        let frames = length as f64;
        let (mut a, mut b) = ([0.0; CHUNK], [0.0; CHUNK]);
        let (a, b) = (&mut a[..length], &mut b[..length]);

        // Pitch
        if v.glide_left > 0.0 {
            let steps = frames.min(v.glide_left);
            v.pitch += v.glide_step * steps;
            v.glide_left -= steps;
            if v.glide_left <= 0.0 {
                v.pitch = v.key;
            }
        }
        let sounding = v.pitch + self.transpose;
        // The LFO comes in over the fade time of the note: not at all at first, then smoothly.
        let mut fade = 1.0;
        if v.age < self.fade_samples {
            let t = v.age / self.fade_samples;
            fade = t * t * (3.0 - 2.0 * t);
        }
        v.age += frames;
        // Drift: each oscillator wanders towards an aim that it changes a few times a second.
        v.turn -= frames;
        if v.turn <= 0.0 {
            v.heading = std::array::from_fn(|_| 2.0 * self.random() - 1.0);
            v.turn = (WANDER_TURN_SECONDS + WANDER_TURN_SPAN * self.random()) * rate;
        }
        let ease = self.wander_slew[length];
        let drift = self.smooth[DRIFT];
        let semitones = sounding + self.lfo_semitones * fade - 69.0;

        // Oscillators into `a` and `b`, the two sides
        let mut sub_step = 0.0;
        for k in 0..UNITS {
            v.wander[k] += ease * (v.heading[k] - v.wander[k]);
            let silent = [ramp::LEFT + k, ramp::RIGHT + k]
                .iter()
                .all(|&side| self.from[side] == 0.0 && self.now[side] == 0.0);
            if silent && k > 0 {
                continue;
            }
            let second = k & 1;
            let cents = self.layer_cents[k >> 1]
                + drift * (DRIFT_TRIM_CENTS * v.trim[k] + DRIFT_WANDER_CENTS * v.wander[k]);
            let pitch = semitones
                + if second == 1 {
                    self.osc2_semitones
                } else {
                    0.0
                };
            let d = ((440.0 * exp(pitch * SEMITONE + cents * CENT)) / rate).min(MAX_STEP);
            // The sub oscillator is divided down from the first oscillator, so it wanders with it.
            if k == 0 {
                sub_step = 0.5 * d;
            }
            if silent {
                continue;
            }
            let pace = Pace::new(d);
            let sides = (&mut *a, &mut *b);
            let left = self.gain(ramp::LEFT + k);
            let right = self.gain(ramp::RIGHT + k);
            let p = &mut v.phase[k];
            match self.switches.waves[second] {
                SAW => oscillate(sides, left, right, || {
                    let p = pace.advance(p);
                    pace.saw(p)
                }),
                PULSE => {
                    let (mut width, step) = self.gain(ramp::WIDTH1 + second);
                    oscillate(sides, left, right, || {
                        let p = pace.advance(p);
                        width += step;
                        pulse(pace, p, width)
                    });
                }
                TRIANGLE => oscillate(sides, left, right, || {
                    let p = pace.advance(p);
                    pace.triangle(p)
                }),
                _ => oscillate(sides, left, right, || sine(pace.advance(p))),
            }
        }
        if self.now[ramp::SUB] > 1e-5 || self.from[ramp::SUB] > 1e-5 {
            // A square an octave below oscillator 1, in the middle
            let pace = Pace::new(sub_step);
            let (mut gain, step) = self.gain(ramp::SUB);
            for (a, b) in a.iter_mut().zip(&mut *b) {
                let p = pace.advance(&mut v.sub);
                gain += step;
                let q = if p < 0.5 { p + 0.5 } else { p - 0.5 };
                let square = if p < 0.5 { 1.0 } else { -1.0 };
                let x = gain * (square + 2.0 * pace.step(p) - 2.0 * pace.step(q));
                *a += x;
                *b += x;
            }
        }
        if self.now[ramp::NOISE] > 1e-5 || self.from[ramp::NOISE] > 1e-5 {
            let (mut gain, step) = self.gain(ramp::NOISE);
            for (a, b) in a.iter_mut().zip(&mut *b) {
                v.noise = xorshift(v.noise);
                gain += step;
                let x = gain * (f64::from(v.noise) / 2_147_483_648.0);
                *a += x;
                *b += x;
            }
        }

        // Amp envelope into `e`
        let mut e = [0.0; CHUNK];
        let e = &mut e[..length];
        for e in &mut *e {
            v.amp.advance(self.amp, self.smooth[A_SUSTAIN]);
            if v.fading {
                v.fade -= self.steal_step;
                if v.fade < 0.0 {
                    v.fade = 0.0;
                }
            }
            // A note of another velocity on a sounding voice moves the level over a few
            // milliseconds.
            v.level += self.velocity_slew * (v.gain - v.level);
            *e = v.amp.value * v.fade * v.level;
        }
        if (v.gain - v.level).abs() < 1e-9 {
            v.level = v.gain;
        }
        // A voice with no sustain is over when its decay is, though the key is still down.
        if (v.amp.value == 0.0 && v.amp.stage != Stage::Attack) || v.fade == 0.0 {
            v.active = false;
            v.gate = false;
        }

        // Filter envelope, at the end of the block
        for _ in 0..length {
            v.filter.advance(self.filter, self.smooth[F_SUSTAIN]);
        }

        // High-pass, then the ladder. Where no oscillator sits off the centre, the sides are the
        // same and one of them is enough.
        if self.high_passed {
            v.left.high_pass(a, &self.high);
            if self.stereo {
                v.right.high_pass(b, &self.high);
            }
        } else {
            v.left.high = [0.0; 2];
        }
        let octaves = self.cutoff_octaves
            + (self.smooth[KEY_FOLLOW] * (sounding - 60.0)) / 12.0
            + self.smooth[ENV_DEPTH] * ENV_OCTAVES * v.filter.value
            + v.cutoff_offset
            + self.lfo_octaves * fade
            + drift * DRIFT_CUTOFF_OCTAVES * v.cutoff_trim;
        let cutoff = (20.0 * pow(2.0, octaves)).max(16.0).min(0.45 * rate);
        // The tangent of the cutoff runs in a straight line through the block.
        let tangent = tan((PI * cutoff) / rate);
        let mut g = if v.g < 0.0 { tangent } else { v.g };
        let slope = (tangent - g) / frames;
        let mut stages = [[0.0; 2]; CHUNK];
        for (stage, [feedback, _]) in stages[..length].iter_mut().zip(&self.loops) {
            g += slope;
            let gain = g / (1.0 + g);
            let square = gain * gain;
            *stage = [gain, 1.0 / (1.0 + feedback * square * square)];
        }
        v.g = g;
        v.left.ladder(a, &self.loops, &stages);
        let (mut post, step) = self.gain(ramp::POST);
        if self.stereo {
            v.right.ladder(b, &self.loops, &stages);
            for i in 0..length {
                post += step;
                let out = e[i] * post;
                self.bus_left[i] += a[i] * out;
                self.bus_right[i] += b[i] * out;
            }
        } else {
            // The other side follows, so that it is ready when an oscillator moves off the centre.
            v.right = v.left;
            for i in 0..length {
                post += step;
                let out = a[i] * e[i] * post;
                self.bus_left[i] += out;
                self.bus_right[i] += out;
            }
        }
    }
}

impl Kullervo {
    fn wake(&mut self) {
        self.asleep = false;
        self.quiet = 0.0;
        // Nothing sounds, so the controls can jump to where they were turned.
        self.shared.smooth = self.shared.values;
        self.shared.switches = Switches::of(&self.shared.values);
        self.dip = 1.0;
        self.dipping = 0.0;
        self.rested = true;
    }

    fn sleep(&mut self) {
        self.asleep = true;
        self.cut = 0;
        for voice in &mut self.voices {
            voice.active = false;
            voice.gate = false;
            voice.fading = false;
        }
        self.ensemble.reset();
        self.echo.reset();
        self.reverb.reset();
        self.reverb_rests = true;
        self.tilt_left = [0.0; 2];
        self.tilt_right = [0.0; 2];
    }

    /// The slot for a new note in Poly. When every voice is taken the oldest gives way.
    fn slot(&mut self) -> usize {
        let mut sounding = 0;
        let mut oldest: Option<usize> = None;
        let mut free: Option<usize> = None;
        let mut faintest: Option<usize> = None;
        for i in 0..SLOTS {
            let index = (self.next + i) % SLOTS;
            let voice = &self.voices[index];
            if !voice.active {
                free = free.or(Some(index));
            } else if voice.fading {
                if faintest.is_none_or(|other| voice.fade < self.voices[other].fade) {
                    faintest = Some(index);
                }
            } else {
                sounding += 1;
                if oldest.is_none_or(|other| voice.born < self.voices[other].born) {
                    oldest = Some(index);
                }
            }
        }
        if let Some(oldest) = oldest
            && sounding >= MAX_VOICES
        {
            self.voices[oldest].fading = true;
        }
        if let Some(free) = free {
            self.next = (free + 1) % SLOTS;
            return free;
        }
        let slot = faintest.unwrap_or(0);
        self.voices[slot].active = false;
        slot
    }

    fn strike(&mut self, note: Note) {
        if self.asleep {
            self.wake();
        }
        let values = self.shared.values;
        let mode = values[VOICE_MODE] as usize;
        let slot = if mode == MONO || mode == LEGATO {
            for voice in &mut self.voices[1..] {
                if voice.active {
                    voice.fading = true;
                }
            }
            // A voice that fades cannot be played again, so it gives its slot to the note at once.
            let voice = &mut self.voices[0];
            if voice.fading {
                voice.active = false;
                voice.fading = false;
            }
            0
        } else {
            self.slot()
        };

        self.born += 1;
        let shared = &mut self.shared;
        let voice = &mut self.voices[slot];
        let sounded = voice.active;
        let slide = note.slide_from.filter(|pitch| pitch.is_finite());
        if !sounded {
            voice.reset_filter();
            voice.amp.value = 0.0;
            voice.filter.value = 0.0;
            // The oscillators run free, so every note meets them at other phases.
            voice.phase = std::array::from_fn(|_| shared.random());
            voice.sub = shared.random();
            // Every state of the generator lies on one cycle. The multiplication puts the noise of
            // this voice at a far place on it, so that two voices never play the same noise a
            // moment apart.
            voice.noise = match shared.seed.wrapping_mul(0x9e37_79b1_u32 as i32) {
                0 => 1,
                noise => noise,
            };
            voice.turn = 0.0;
        }
        voice.id = note.id;
        voice.active = true;
        voice.gate = true;
        voice.fading = false;
        voice.fade = 1.0;
        voice.born = self.born;
        voice.start = note.start;
        voice.end = note.end;
        voice.key = note.pitch;
        let glide = js_round(glide_seconds(values[GLIDE]) * shared.rate);
        if let Some(from) = slide
            && glide > 0.0
        {
            // A sounding voice glides from where it is, which may be the middle of another glide.
            if !sounded {
                voice.pitch = from;
            }
            voice.glide_left = glide;
            voice.glide_step = (note.pitch - voice.pitch) / glide;
        } else {
            voice.pitch = note.pitch;
            voice.glide_left = 0.0;
        }
        if !(mode == LEGATO && sounded && slide.is_some()) {
            // The envelopes start again from where they are, so a note over a tail does not click.
            // A note that only glides keeps the envelopes, the velocity and the vibrato of the
            // note before it.
            voice.amp.stage = Stage::Attack;
            voice.filter.stage = Stage::Attack;
            let velocity = note.velocity.clamp(0.0, 1.0);
            voice.gain = 1.0 - values[VEL_LEVEL] * (1.0 - velocity * velocity);
            voice.cutoff_offset = -values[VEL_CUTOFF] * VELOCITY_OCTAVES * (1.0 - velocity);
            voice.age = 0.0;
            if !sounded {
                voice.level = voice.gain;
            }
        }
        // A tempo-synced LFO starts with the phrase, which keeps it on the grid.
        if values[LFO_SYNC] > 0.0 && self.voices.iter().filter(|voice| voice.gate).count() == 1 {
            self.lfo_phase = 0.0;
            self.lfo_hold = 2.0 * self.shared.random() - 1.0;
        }
    }

    /// Set the gains that the voices ramp to, and what else the controls and the LFO make.
    fn prepare(&mut self, length: usize) {
        let frames = length as f64;
        let shared = &mut self.shared;
        let rate = shared.rate;
        for id in SMOOTHED {
            shared.smooth[id] = settle(shared.smooth[id], shared.values[id], self.slew[length]);
        }
        let (values, smooth) = (shared.values, shared.smooth);
        // A change of a switch of the sound would click at once.
        if self.dipping == 0.0 && shared.switches != Switches::of(&values) {
            self.dipping = -1.0;
        }
        let curves = &mut self.curves;
        shared.fade_samples = curves.fade.of(values[LFO_FADE], |x| fade_seconds(x) * rate);
        shared.cutoff_octaves = curves
            .cutoff
            .of(smooth[CUTOFF], |x| log2(cutoff_hz(x) / 20.0));

        // The LFO, one for all voices. Each voice fades it in for itself.
        let sync = values[LFO_SYNC] as usize;
        let free = curves.lfo_hz.of(values[LFO_RATE], lfo_hz);
        let hz = if sync > 0 {
            self.bpm / (60.0 * LFO_BEATS[sync])
        } else {
            free
        };
        let wave = values[LFO_WAVE] as usize;
        let hold = self.lfo_hold;
        let lfo_at = |at: f64| match wave {
            0 if at < 0.25 => 4.0 * at,
            0 if at < 0.75 => 2.0 - 4.0 * at,
            0 => 4.0 * at - 4.0,
            1 => sin(2.0 * PI * at),
            2 => 1.0 - 2.0 * at,
            3 if at < 0.5 => 1.0,
            3 => -1.0,
            _ => hold,
        };
        // The LFO now, and a quarter of a cycle later for the pulse of oscillator 2, so that the
        // two pulses never line up
        let phase = self.lfo_phase;
        let lfo = lfo_at(phase);
        let late = lfo_at(if phase < 0.75 {
            phase + 0.25
        } else {
            phase - 0.75
        });
        self.lfo_phase += (frames * hz) / rate;
        if self.lfo_phase >= 1.0 {
            self.lfo_phase -= self.lfo_phase.floor();
            self.lfo_hold = 2.0 * shared.random() - 1.0;
        }
        shared.lfo_semitones = lfo * curves.vibrato.of(smooth[LFO_PITCH], lfo_pitch_semitones);
        shared.lfo_octaves = lfo * smooth[LFO_FILTER] * LFO_FILTER_OCTAVES;
        let aim = &mut self.aim;
        let sweep = smooth[LFO_PW] * LFO_PULSE_WIDTH;
        aim[ramp::WIDTH1] = (smooth[PULSE_WIDTH] + lfo * sweep).clamp(0.05, 0.95);
        aim[ramp::WIDTH2] = (smooth[PULSE_WIDTH] + late * sweep).clamp(0.05, 0.95);

        // Oscillators: where each one sits between the sides and how loud it is
        let count = shared.switches.unison;
        let cents = curves.unison.of(smooth[DETUNE], unison_cents);
        let first = cos((smooth[BALANCE] * PI) / 2.0);
        let second = sin((smooth[BALANCE] * PI) / 2.0);
        // Stacked layers add like noise, so the stack is as loud as one layer.
        let layer = INPUT_LEVEL / (count as f64).sqrt();
        // One layer has an oscillator on each side. Alone, an oscillator stays in the middle.
        let width = smooth[SPREAD]
            * if count == 1 {
                2.0 * first * second
            } else {
                1.0
            };
        for u in 0..MAX_UNISON {
            shared.layer_cents[u] = LAYER_DETUNE[count - 1][u] * cents;
            for (o, level, side) in [(0, first, -1.0), (1, second, 1.0)] {
                let gain = if u < count { layer * level } else { 0.0 };
                let pan = width * LAYER_PAN[count - 1][u] * side;
                let (left, right) = if pan == 0.0 {
                    (gain, gain)
                } else {
                    let angle = (PI / 4.0) * (1.0 + pan);
                    (gain * SQRT_2 * cos(angle), gain * SQRT_2 * sin(angle))
                };
                aim[ramp::LEFT + 2 * u + o] = left;
                aim[ramp::RIGHT + 2 * u + o] = right;
            }
        }
        aim[ramp::SUB] = INPUT_LEVEL * smooth[SUB];
        aim[ramp::NOISE] = INPUT_LEVEL * NOISE_LEVEL * smooth[NOISE];
        shared.osc2_semitones = js_round(values[OSC2_SEMI]) + smooth[OSC2_FINE] / 100.0;
        shared.transpose = 12.0 * values[OCTAVE];

        // Filters
        let feedback = curves.feedback.of(smooth[RESONANCE], resonance_feedback);
        let drive = curves
            .drive
            .of(smooth[DRIVE], |x| decibel_gain(DRIVE_DECIBELS * x));
        aim[ramp::FEEDBACK] = feedback;
        aim[ramp::DRIVE] = drive;
        // Feedback takes level away below the cutoff and drive adds level. This gives part of the
        // first back and takes part of the second away.
        aim[ramp::POST] = ((1.0 + feedback) / drive).sqrt() / INPUT_LEVEL;
        shared.high_passed = smooth[HIGH_PASS] > 0.0 || values[HIGH_PASS] > 0.0;
        aim[ramp::HIGH_PASS] = curves.high_pass.of(smooth[HIGH_PASS], |x| {
            tan((PI * high_pass_hz(x).min(0.4 * rate)) / rate)
        });
        aim[ramp::LEVEL] = curves
            .level
            .of(smooth[LEVEL], |x| OUTPUT_LEVEL * decibel_gain(x));
        for (i, &aim) in aim.iter().enumerate() {
            let start = if self.rested { aim } else { shared.now[i] };
            shared.from[i] = start;
            shared.stride[i] = (aim - start) / frames;
            shared.now[i] = aim;
        }
        self.rested = false;
        shared.stereo = (0..UNITS).any(|k| {
            let (left, right) = (ramp::LEFT + k, ramp::RIGHT + k);
            shared.from[left] != shared.from[right] || shared.now[left] != shared.now[right]
        });
        let (mut feedback, feedback_step) = shared.gain(ramp::FEEDBACK);
        let (mut drive, drive_step) = shared.gain(ramp::DRIVE);
        let (mut bound, bound_step) = shared.gain(ramp::HIGH_PASS);
        for i in 0..length {
            feedback += feedback_step;
            drive += drive_step;
            bound += bound_step;
            shared.loops[i] = [feedback, drive];
            let a1 = 1.0 / (1.0 + bound * (bound + SQRT_2));
            shared.high[i] = [a1, bound * a1, bound * bound * a1];
        }
    }

    fn block(&mut self, left: &mut [f32], right: &mut [f32]) {
        let length = left.len();
        let frames = length as f64;
        if self.turned {
            self.turned = false;
            self.shared.envelopes();
        }
        self.prepare(length);

        let shared = &mut self.shared;
        shared.bus_left[..length].fill(0.0);
        shared.bus_right[..length].fill(0.0);
        let mut active = false;
        for voice in &mut self.voices {
            if voice.active {
                shared.voice(voice, length);
                active |= voice.active;
            }
        }

        // Level and the dip of a switch
        let (mut level, level_step) = shared.gain(ramp::LEVEL);
        let (rate, values, smooth) = (shared.rate, shared.values, shared.smooth);
        let bus_left = &mut shared.bus_left[..length];
        let bus_right = &mut shared.bus_right[..length];
        let dip_step = self.dipping * self.dip_step;
        for (l, r) in bus_left.iter_mut().zip(&mut *bus_right) {
            level += level_step;
            self.dip = (self.dip + dip_step).clamp(0.0, 1.0);
            let out = level * self.dip;
            let tilt = |x: &mut f64, [first, second]: &mut [f64; 2]| {
                let input = *x;
                *x = out * ((1.0 + 2.0 * TILT) * *first - TILT * (input + *second));
                *second = *first;
                *first = input;
            };
            tilt(l, &mut self.tilt_left);
            tilt(r, &mut self.tilt_right);
        }
        if self.dipping < 0.0 && self.dip == 0.0 {
            shared.switches = Switches::of(&values);
            self.dipping = 1.0;
        } else if self.dipping > 0.0 && self.dip == 1.0 {
            self.dipping = 0.0;
        }

        // Effects
        let kind = values[ENSEMBLE_TYPE] as usize;
        self.ensemble
            .process(bus_left, bus_right, smooth[ENSEMBLE], kind);
        let beats = DELAY_BEATS[values[DELAY_TIME] as usize];
        let delay = ((MAX_DELAY_SECONDS - 0.01) * rate).min(((beats * 60.0) / self.bpm) * rate);
        // The lines fill even while the echoes are turned down, so that turning them up brings
        // them in softly and not from the middle of a note.
        let feedback = smooth[DELAY_FEEDBACK] * MAX_FEEDBACK;
        self.echo
            .process(bus_left, bus_right, smooth[DELAY_MIX], feedback, delay);
        let echoes = smooth[DELAY_MIX] > 0.0 || values[DELAY_MIX] > 0.0;
        let reverberates = smooth[REVERB] > 0.0 || values[REVERB] > 0.0;
        // The level falls by 60 dB in the reverb time, and it passes this gain four times a loop.
        let decay = self.curves.reverb.of(smooth[REVERB_TIME], |x| {
            pow(10.0, (-0.75 * LOOP_SECONDS) / reverb_seconds(x))
        });
        if reverberates {
            self.reverb
                .process(bus_left, bus_right, smooth[REVERB], decay);
            self.reverb_rests = false;
        } else if !self.reverb_rests {
            self.reverb.reset();
            self.reverb_rests = true;
        }

        // Output
        let mut peak: f64 = 0.0;
        let cutting = self.cut > 0;
        for i in 0..length {
            let (mut l, mut r) = (bus_left[i], bus_right[i]);
            if cutting {
                self.cut -= 1;
                let fade = self.cut as f64 / self.cut_samples as f64;
                l *= fade;
                r *= fade;
            }
            l = clip(l);
            r = clip(r);
            left[i] = l as f32;
            right[i] = r as f32;
            peak = peak.max(l.abs()).max(r.abs());
        }
        if cutting {
            if self.cut == 0 {
                self.sleep();
            }
            return;
        }
        self.quiet = if peak < QUIET {
            self.quiet + frames
        } else {
            0.0
        };
        // Both delay lines and the tank of the reverb have passed through the output once it has
        // been quiet for this long.
        let tail = 0.05 * rate
            + if echoes { 2.0 * delay } else { 0.0 }
            + if reverberates {
                REVERB_QUIET_SECONDS * rate
            } else {
                0.0
            };
        if !active && self.quiet > tail {
            self.sleep();
        }
    }
}

impl Instrument for Kullervo {
    const PARAMS: &'static [Param] = &PARAMS;
    const PROGRAMS: &'static [Program] = PROGRAMS;

    fn new(rate: f64, bpm: f64) -> Self {
        let values = std::array::from_fn(|i| PARAMS[i].initial);
        let table =
            |seconds: f64| std::array::from_fn(|n| 1.0 - exp(-(n as f64) / (seconds * rate)));
        let still = Steps {
            attack: 1.0,
            decay: 1.0,
            release: 1.0,
        };
        let mut shared = Shared {
            rate,
            values,
            smooth: values,
            switches: Switches::of(&values),
            seed: 0x4b75_6c6c,
            now: [0.0; ramp::COUNT],
            from: [0.0; ramp::COUNT],
            stride: [0.0; ramp::COUNT],
            stereo: false,
            high_passed: false,
            layer_cents: [0.0; MAX_UNISON],
            osc2_semitones: 0.0,
            transpose: 0.0,
            lfo_semitones: 0.0,
            lfo_octaves: 0.0,
            fade_samples: 0.0,
            cutoff_octaves: 0.0,
            amp: still,
            filter: still,
            steal_step: 1.0 / (STEAL_SECONDS * rate),
            velocity_slew: 1.0 - exp(-1.0 / (VELOCITY_SECONDS * rate)),
            wander_slew: table(WANDER_SECONDS),
            loops: [[0.0; 2]; CHUNK],
            high: [[0.0; 3]; CHUNK],
            bus_left: [0.0; CHUNK],
            bus_right: [0.0; CHUNK],
        };
        // Every voice is a little off in its own way, the same way in every render.
        let voices = std::array::from_fn(|_| {
            let mut voice = Voice::new();
            voice.trim = std::array::from_fn(|_| 2.0 * shared.random() - 1.0);
            voice.cutoff_trim = 2.0 * shared.random() - 1.0;
            voice
        });
        Self {
            shared,
            bpm: tempo(bpm),
            queue: VecDeque::with_capacity(MAX_QUEUE),
            voices,
            born: 0,
            next: 0,
            clock: 0,
            asleep: true,
            quiet: 0.0,
            cut: 0,
            cut_samples: js_round(CUT_SECONDS * rate).max(1.0) as usize,
            turned: true,
            dip: 1.0,
            dipping: 0.0,
            dip_step: 1.0 / (SWITCH_SECONDS * rate),
            lfo_phase: 0.0,
            lfo_hold: 0.0,
            curves: Curves {
                lfo_hz: Curve::NEW,
                vibrato: Curve::NEW,
                unison: Curve::NEW,
                feedback: Curve::NEW,
                drive: Curve::NEW,
                high_pass: Curve::NEW,
                level: Curve::NEW,
                reverb: Curve::NEW,
                fade: Curve::NEW,
                cutoff: Curve::NEW,
            },
            aim: [0.0; ramp::COUNT],
            rested: true,
            slew: table(SMOOTHING_SECONDS),
            tilt_left: [0.0; 2],
            tilt_right: [0.0; 2],
            ensemble: Ensemble::new(rate),
            echo: Echo::new(rate, 4500.0),
            reverb: Reverb::new(rate),
            reverb_rests: true,
        }
    }

    fn set_param(&mut self, index: usize, value: f64) {
        if let Some(param) = PARAMS.get(index)
            && value.is_finite()
        {
            self.shared.values[index] = param.limit(value);
            self.turned = true;
        }
    }

    fn set_bpm(&mut self, bpm: f64) {
        self.bpm = tempo(bpm);
    }

    /// A note that already sounds only takes its new end.
    fn add(&mut self, note: Note) {
        if !note.is_sound() {
            return;
        }
        let sounds = |voice: &&mut Voice| {
            voice.gate && voice.key == note.pitch && (voice.start - note.start).abs() < 1e-4
        };
        if let Some(voice) = self.voices.iter_mut().find(sounds) {
            voice.end = note.end;
            return;
        }
        if self.queue.len() < MAX_QUEUE {
            let at = self.queue.partition_point(|next| next.start <= note.start);
            self.queue.insert(at, note);
        }
    }

    fn release(&mut self, id: u32, at: f64) {
        for voice in &mut self.voices {
            if voice.gate && voice.id == id {
                voice.end = voice.end.min(at);
            }
        }
        for note in &mut self.queue {
            if note.id == id {
                note.end = note.end.min(at);
            }
        }
    }

    fn clear(&mut self) {
        self.queue.clear();
    }

    /// Fades the echoes too.
    fn silence(&mut self) {
        self.queue.clear();
        if !self.asleep && self.cut == 0 {
            self.cut = self.cut_samples;
        }
    }

    fn render(&mut self, left: &mut [f32], right: &mut [f32], time: f64) {
        let rate = self.shared.rate;
        let frames = left.len();
        // An event is due at the first sample whose middle is at or after it. Half a sample of
        // tolerance keeps rounding from moving an onset.
        let origin = time * rate + 0.5;
        let mut position = 0;
        while position < frames {
            let mut length = (CHUNK - self.clock % CHUNK).min(frames - position);
            if self.cut > 0 {
                // Notes that came after the cut wait the few milliseconds until it is over.
                length = length.min(self.cut);
            } else {
                let now = position as f64;
                let due = |seconds: f64| (seconds * rate - origin).ceil();
                while let Some(&note) = self.queue.front()
                    && due(note.start) <= now
                {
                    self.queue.pop_front();
                    self.strike(note);
                }
                let mut next = self
                    .queue
                    .front()
                    .map_or(f64::INFINITY, |note| due(note.start));
                for voice in &mut self.voices {
                    if !voice.gate {
                        continue;
                    }
                    let end = due(voice.end);
                    if end <= now {
                        voice.gate = false;
                        voice.amp.stage = Stage::Release;
                        voice.filter.stage = Stage::Release;
                    } else if end < next {
                        next = end;
                    }
                }
                if next - now < length as f64 {
                    length = (next - now) as usize;
                }
            }
            let span = position..position + length;
            if self.asleep {
                left[span.clone()].fill(0.0);
                right[span].fill(0.0);
            } else {
                self.block(&mut left[span.clone()], &mut right[span]);
            }
            position += length;
            self.clock = self.clock.wrapping_add(length);
        }
    }

    fn finished(&self) -> bool {
        self.asleep && self.queue.is_empty()
    }

    fn sounding(&self) -> usize {
        if self.cut > 0 {
            return 0;
        }
        let sounds = |voice: &&Voice| voice.active && !voice.fading;
        self.voices.iter().filter(sounds).count()
    }
}
