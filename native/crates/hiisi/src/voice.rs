//! The one voice: oscillator, envelopes, slide and the circuit of the accent. The notice of
//! Open303 is in `lib.rs`.

use crate::filters::{DiodeLadder, HighPass, LowPass};
use crate::spec::{
    ACCENT, COUNT, CUTOFF, DECAY, ENV_MOD, MAX_CUTOFF, MIN_CUTOFF, PARAMS, PROGRAMS, RESONANCE,
    TUNING, WAVE,
};
use aeon_dsp::math::{clamp01, exp, js_round, pow, tanh};
use aeon_dsp::{Instrument, Note, Param, Program};
use std::collections::VecDeque;
use std::f64::consts::FRAC_1_SQRT_2;

const MAX_QUEUE: usize = 4096;
/// A MIDI velocity from which a note is accented, as in the studio. Hiisi has no other velocity.
const ACCENT_VELOCITY: f64 = 110.0;

/// 100 kΩ and 220 nF in the pitch line
const SLIDE_SECONDS: f64 = 0.022;
const AMP_DECAY_SECONDS: f64 = 1.23;
// The panel times of 200 ms to 2 s run until the envelope has faded, like the 60 ms of a slide.
// These are the time constants.
const MIN_DECAY_SECONDS: f64 = 0.071;
const MAX_DECAY_SECONDS: f64 = 0.71;
/// An unaccented note holds its level after the gate and then falls in a straight line.
const RELEASE_HOLD_SECONDS: f64 = 0.008;
const RELEASE_FALL_SECONDS: f64 = 0.008;
const TUNING_SEMITONES: f64 = 5.0;
const OUTPUT_LEVEL: f64 = 0.65;

// Accent sweep, after the circuit notes of Robin Whittle (firstpr.com.au/rwi/dfish). The envelope
// feeds one end of the second half of the resonance control through a diode and 47 kΩ. A 1 µF
// capacitor hangs from the other end, and the wiper drives the filter through 100 kΩ. The charge
// that is left lifts the next accent.
const SWEEP_CAPACITOR: f64 = 1e-6;
const SWEEP_SOURCE: f64 = 47e3;
const SWEEP_LOAD: f64 = 100e3;
const SWEEP_POT: f64 = 100e3;
const SWEEP_OCTAVES: f64 = 3.0;

/// The controls that glide to where they are turned. The list starts with them.
const KNOBS: usize = 5;
const _: () = assert!(
    CUTOFF < KNOBS && RESONANCE < KNOBS && ENV_MOD < KNOBS && DECAY < KNOBS && ACCENT < KNOBS
);

/// A note with what the sequencer of Hiisi says about it
#[derive(Clone, Copy, Debug)]
pub struct Line {
    pub id: u32,
    pub start: f64,
    /// Infinity for a key that is held until `release`
    pub end: f64,
    pub pitch: f64,
    pub accent: bool,
    /// Glide from the sounding note without a new attack
    pub slide: bool,
    pub level: f64,
}

fn pole(seconds: f64, rate: f64) -> f64 {
    exp(-1.0 / (seconds * rate))
}

/// Smooths the reset of a naive ramp. `t` is the phase and `dt` its step.
#[inline]
fn blep(t: f64, dt: f64) -> f64 {
    if t < dt {
        let x = t / dt;
        return x + x - x * x - 1.0;
    }
    if t > 1.0 - dt {
        let x = (t - 1.0) / dt;
        return x * x + x + x + 1.0;
    }
    0.0
}

fn envelope_modulation(cutoff: f64, amount: f64) -> (f64, f64) {
    let low = 3.773996325111173 * amount + 0.736965594166206;
    let high = 4.194548788411135 * amount + 0.864344900642434;
    (
        (1.0 - cutoff) * low + cutoff * high,
        0.048292930943553 * cutoff + 0.294391201442418,
    )
}

pub struct Hiisi {
    rate: f64,
    values: [f64; COUNT],
    smoothed: [f64; KNOBS],
    queue: VecDeque<Line>,
    current: Option<Line>,
    gate: bool,
    idle: bool,
    settled: bool,
    phase: f64,
    pitch: f64,
    envelope: f64,
    amp: f64,
    charge: f64,
    /// Seconds since the gate closed
    released: f64,
    level: f64,
    oversampling: u32,
    smoothing: f64,
    glide: f64,
    amp_decay: f64,
    accent_release: f64,
    ladder: DiodeLadder,
    input: HighPass,
    output: HighPass,
    declick: LowPass,
    decimators: [LowPass; 2],
}

impl Hiisi {
    /// Add a note. One that already sounds only takes its new end.
    pub fn play(&mut self, note: Line) {
        let Line {
            start,
            end,
            pitch,
            level,
            ..
        } = note;
        if !(start.is_finite() && !end.is_nan() && pitch.is_finite() && level.is_finite()) {
            return;
        }
        if let Some(current) = &mut self.current
            && (current.start - start).abs() < 1e-4
        {
            *current = note;
        } else if self.queue.len() < MAX_QUEUE {
            let at = self.queue.partition_point(|other| other.start <= start);
            self.queue.insert(at, note);
        }
    }

    fn strike(&mut self, note: Line) {
        if !(note.slide && self.gate) {
            if self.idle {
                self.ladder.reset();
                self.input.reset();
                self.output.reset();
                self.declick.reset();
                for filter in &mut self.decimators {
                    filter.reset();
                }
            }
            self.pitch = note.pitch;
            self.envelope = 1.0;
            self.amp = 1.0;
        }
        self.current = Some(note);
        self.level = note.level;
        self.gate = true;
        self.released = 0.0;
        self.idle = false;
    }

    /// Voltage at the wiper of the accent sweep. Advances the capacitor by one sample.
    #[inline]
    fn accent_sweep(&mut self, drive: f64, resonance: f64) -> f64 {
        let load = 1.0 / SWEEP_LOAD;
        // 1 kΩ keeps the wiper apart from the capacitor at the end of the travel.
        let lag = 1.0 / (1e3 + SWEEP_POT * (1.0 - resonance));
        let feed = 1.0 / (SWEEP_SOURCE + SWEEP_POT * resonance);
        let mut wiper = (self.charge * lag) / (lag + load);
        // The diode conducts only while the envelope is above the wiper.
        if drive > wiper {
            wiper = (self.charge * lag + drive * feed) / (lag + load + feed);
        }
        self.charge += ((wiper - self.charge) * lag) / (SWEEP_CAPACITOR * self.rate);
        wiper
    }

    fn sample(&mut self, square: bool) -> f32 {
        let (accented, target) = match &self.current {
            Some(note) => (note.accent, note.pitch),
            None => (false, self.pitch),
        };
        let cutoff = self.smoothed[CUTOFF];
        let resonance = self.smoothed[RESONANCE];
        let accent = self.smoothed[ACCENT];
        self.pitch += self.glide * (target - self.pitch);
        let hz = 440.0
            * pow(
                2.0,
                (self.pitch + self.values[TUNING] * TUNING_SEMITONES - 69.0) / 12.0,
            );

        let decay = if accented {
            MIN_DECAY_SECONDS
        } else {
            MIN_DECAY_SECONDS * pow(MAX_DECAY_SECONDS / MIN_DECAY_SECONDS, self.smoothed[DECAY])
        };
        self.envelope *= 1.0 - 1.0 / (decay * self.rate);
        let drive = if accented {
            accent * self.envelope
        } else {
            0.0
        };
        let swept = self.accent_sweep(drive, resonance);
        let (scale, offset) = envelope_modulation(cutoff, self.smoothed[ENV_MOD]);
        let nominal = MIN_CUTOFF * pow(MAX_CUTOFF / MIN_CUTOFF, cutoff);
        self.ladder.tune(
            nominal
                * pow(
                    2.0,
                    scale * (self.envelope - offset) + SWEEP_OCTAVES * swept,
                ),
            resonance,
        );

        // The voice is accented until the next note, so its release is too.
        let mut fade = 1.0;
        if self.gate {
            self.amp *= self.amp_decay;
        } else if accented {
            self.amp *= self.accent_release;
        } else {
            self.released += 1.0 / self.rate;
            fade = clamp01(1.0 - (self.released - RELEASE_HOLD_SECONDS) / RELEASE_FALL_SECONDS);
        }
        let punch = match (accented, self.gate) {
            (true, true) => (0.45 + 3.5 * accent) * self.envelope + swept,
            (true, false) => 0.0,
            (false, _) => 0.45 * self.envelope,
        };
        let gain = self.declick.next((self.amp + punch) * fade * self.level);

        let step = f64::min(0.45, hz / (self.rate * f64::from(self.oversampling)));
        let mut sample = 0.0;
        for _ in 0..self.oversampling {
            self.phase += step;
            if self.phase >= 1.0 {
                self.phase -= 1.0;
            }
            let ramp = 2.0 * self.phase - 1.0;
            let edge = blep(self.phase, step);
            // The square is the saw driven into a transistor, so its edges are not alike.
            sample = if square {
                0.5 * (-tanh(69.98 * ramp + 4.37) + edge)
            } else {
                0.5 * (edge - ramp)
            };
            sample = self.ladder.next(self.input.next(sample));
            for filter in &mut self.decimators {
                sample = filter.next(sample);
            }
        }
        // The ladder loses bass as resonance rises. Even out part of that difference, which is
        // over 10 dB, so that turning the knob does not overload the mixer.
        let trim = 0.35 + 0.65 * (1.0 - exp(-4.0 * resonance));
        let out = (OUTPUT_LEVEL * trim * gain * self.output.next(sample)) as f32;
        if !self.gate && self.amp * fade < 1e-6 && gain.abs() < 1e-6 {
            self.idle = true;
        }
        out
    }
}

impl Instrument for Hiisi {
    const PARAMS: &'static [Param] = &PARAMS;
    const PROGRAMS: &'static [Program] = PROGRAMS;

    fn new(rate: f64, _bpm: f64) -> Self {
        let oversampling = if rate > 64_000.0 { 2 } else { 4 };
        let inner = rate * f64::from(oversampling);
        let values = std::array::from_fn(|index| PARAMS[index].initial);
        Self {
            rate,
            values,
            smoothed: std::array::from_fn(|index| values[index]),
            queue: VecDeque::with_capacity(MAX_QUEUE),
            current: None,
            gate: false,
            idle: true,
            settled: false,
            phase: 0.0,
            pitch: 36.0,
            envelope: 0.0,
            amp: 0.0,
            charge: 0.0,
            released: 0.0,
            level: 1.0,
            oversampling,
            smoothing: 1.0 - pole(0.005, rate),
            glide: 1.0 - pole(SLIDE_SECONDS, rate),
            amp_decay: pole(AMP_DECAY_SECONDS, rate),
            accent_release: pole(0.05, rate),
            ladder: DiodeLadder::new(inner),
            input: HighPass::new(44.486, inner),
            output: HighPass::new(24.167, rate),
            declick: LowPass::new(200.0, FRAC_1_SQRT_2, rate),
            // Fourth-order Butterworth. The ladder has already removed most of the top octave.
            decimators: [0.5412, 1.3066].map(|q| LowPass::new(18_000.0, q, inner)),
        }
    }

    fn set_param(&mut self, index: usize, value: f64) {
        if let Some(param) = PARAMS.get(index)
            && value.is_finite()
        {
            self.values[index] = param.limit(value);
        }
    }

    fn set_bpm(&mut self, _bpm: f64) {}

    fn add(&mut self, note: Note) {
        if !note.is_sound() {
            return;
        }
        self.play(Line {
            id: note.id,
            start: note.start,
            end: note.end,
            pitch: note.pitch,
            accent: js_round(note.velocity * 127.0) >= ACCENT_VELOCITY,
            slide: note.slide_from.is_some(),
            level: 1.0,
        });
    }

    fn release(&mut self, id: u32, at: f64) {
        for note in self.current.iter_mut().chain(&mut self.queue) {
            if note.id == id {
                note.end = note.end.min(at);
            }
        }
    }

    fn clear(&mut self) {
        self.queue.clear();
    }

    /// The release of a note without an accent is as short as a cut.
    fn silence(&mut self) {
        self.queue.clear();
        self.current = None;
        self.gate = false;
    }

    fn render(&mut self, left: &mut [f32], right: &mut [f32], time: f64) {
        if !self.settled {
            self.smoothed.copy_from_slice(&self.values[..KNOBS]);
            self.settled = true;
        }
        let square = self.values[WAVE] > 0.0;
        for (i, out) in left.iter_mut().enumerate() {
            // Half a sample of tolerance keeps rounding from moving an onset.
            let now = time + (i as f64 + 0.5) / self.rate;
            while let Some(note) = self.queue.pop_front_if(|note| note.start <= now) {
                self.strike(note);
            }
            if self.gate && self.current.is_none_or(|note| note.end <= now) {
                self.gate = false;
            }
            for (smoothed, value) in self.smoothed.iter_mut().zip(&self.values) {
                *smoothed += self.smoothing * (value - *smoothed);
            }
            *out = if self.idle {
                self.accent_sweep(0.0, self.smoothed[RESONANCE]);
                0.0
            } else {
                self.sample(square)
            };
        }
        right.copy_from_slice(left);
    }

    fn finished(&self) -> bool {
        self.idle && self.queue.is_empty()
    }

    fn sounding(&self) -> usize {
        usize::from(!self.idle && self.current.is_some())
    }
}
