//! The voices of Otava and what they share

use crate::curves::*;
use crate::effects::{Chorus, Echo, MAX_DELAY_SECONDS};
use crate::spec::*;
use crate::voice::{ATTACK_TARGET, Stage, Steps, Voice};
use crate::waves::{Pace, Synced};
use aeon_dsp::math::{cos, exp, js_round, log, log2, pow, sin, tan, tanh, xorshift};
use aeon_dsp::{Instrument, Note, Param, Program};
use std::collections::VecDeque;
use std::f64::consts::{FRAC_1_SQRT_2, LN_2, PI};

/// Notes that sound at once before the oldest one gives way
pub const MAX_VOICES: usize = 8;
/// A voice that gave way fades in a slot of its own, so the note that took its place can start.
const SLOTS: usize = MAX_VOICES + 4;
/// Samples between updates of pitch, cutoff and the LFO
const CHUNK: usize = 16;
const MAX_QUEUE: usize = 4096;
/// Phase steps above this fold the correction of one edge over the next.
const MAX_STEP: f64 = 0.24;
const SEMITONE: f64 = LN_2 / 12.0;
const CENT: f64 = LN_2 / 1200.0;
/// Where the six side saws sit between the centre and the full detune, low to high
const SIDE_DETUNE: [f64; 6] = [-1.0, -0.57, -0.18, 0.19, 0.59, 0.94];
/// A single note of the first program at full velocity peaks near -12 dBFS with this.
const OUTPUT_LEVEL: f64 = 0.2;
/// Makes up for the treble that the smoothing of the oscillator edges takes away
const TILT: f64 = 0.22;
const SMOOTHING_SECONDS: f64 = 0.008;
const TREMOLO_SECONDS: f64 = 0.002;
const STEAL_SECONDS: f64 = 0.004;
const CUT_SECONDS: f64 = 0.003;
const SWITCH_SECONDS: f64 = 0.002;
/// Output below this for longer than the echoes run counts as silence, about -90 dBFS.
const QUIET: f64 = 3e-5;
const CLIP_KNEE: f64 = 0.7;
/// White noise at full scale is much louder than a saw of the same peak.
const NOISE_LEVEL: f64 = 0.6;

const SUPER: usize = 0;
const SAW: usize = 1;
const PULSE: usize = 2;
const TRIANGLE: usize = 3;
const RING: usize = 1;
const SYNC: usize = 2;
const LP24: usize = 0;
const MONO: usize = 1;
const LEGATO: usize = 2;

// Gains that run in a straight line through a block, so that a turned knob does not buzz
const CENTRE: usize = 0;
const NEAR: usize = 1;
const FAR: usize = 2;
const OSC1: usize = 3;
const OSC2: usize = 4;
const SUB_GAIN: usize = 5;
const WIDTH: usize = 6;
const DAMPING: usize = 7;
const FILTER_GAIN: usize = 8;
const LOW: usize = 9;
const BAND: usize = 10;
const HIGH: usize = 11;
const OUTPUT: usize = 12;
const RAMPS: usize = 13;

/// The controls that move smoothly
const SMOOTHED: [usize; 22] = [
    DETUNE,
    SUPER_MIX,
    SPREAD,
    PULSE_WIDTH,
    OSC2_FINE,
    BALANCE,
    SUB,
    LEVEL,
    CUTOFF,
    RESONANCE,
    KEY_FOLLOW,
    ENV_DEPTH,
    F_SUSTAIN,
    A_SUSTAIN,
    LFO_PITCH,
    LFO_FILTER,
    LFO_AMP,
    LFO_PW,
    CHORUS,
    CHORUS_RATE,
    DELAY_FEEDBACK,
    DELAY_MIX,
];

/// Move a control towards where it was turned.
fn approach(value: f64, target: f64, slew: f64) -> f64 {
    let next = value + slew * (target - value);
    // Arriving keeps the difference from shrinking into numbers that are slow to compute.
    if (target - next).abs() < 1e-9 {
        target
    } else {
        next
    }
}

/// Leaves the level alone up to the knee and bends what is above it under full scale
fn clip(x: f64) -> f64 {
    let a = x.abs();
    if a <= CLIP_KNEE {
        return x;
    }
    let y = CLIP_KNEE + (1.0 - CLIP_KNEE) * tanh((a - CLIP_KNEE) / (1.0 - CLIP_KNEE));
    if x < 0.0 { -y } else { y }
}

fn tempo(bpm: f64) -> f64 {
    if bpm > 0.0 && bpm.is_finite() {
        bpm
    } else {
        120.0
    }
}

/// The switches as they sound. They follow the controls once the voices have dipped.
#[derive(Clone, Copy, Default, PartialEq)]
struct Switches {
    osc1_wave: usize,
    osc2_wave: usize,
    osc2_mod: usize,
    filter_type: usize,
}

impl Switches {
    fn of(values: &[f64; COUNT]) -> Self {
        Self {
            osc1_wave: values[OSC1_WAVE] as usize,
            osc2_wave: values[OSC2_WAVE] as usize,
            osc2_mod: values[OSC2_MOD] as usize,
            filter_type: values[FILTER_TYPE] as usize,
        }
    }
}

/// What a block of every voice shares
struct Shared {
    rate: f64,
    values: [f64; COUNT],
    smooth: [f64; COUNT],
    switches: Switches,
    ratios: [f64; 6],
    /// Where each gain is at the end of the block, where it started and its step a sample
    now: [f64; RAMPS],
    from: [f64; RAMPS],
    stride: [f64; RAMPS],
    osc2_ratio: f64,
    transpose: f64,
    lfo_semitones: f64,
    cutoff_octaves: f64,
    lfo_octaves: f64,
    amp: Steps,
    filter: Steps,
    steal_step: f64,
    velocity_slew: f64,
    bus_left: [f64; CHUNK],
    bus_right: [f64; CHUNK],
}

pub struct Otava {
    shared: Shared,
    bpm: f64,
    queue: VecDeque<Note>,
    voices: [Voice; SLOTS],
    born: u64,
    seed: i32,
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
    dip: f64,
    dipping: f64,
    dip_step: f64,
    lfo_phase: f64,
    lfo_hold: f64,
    tremolo: f64,
    aim: [f64; RAMPS],
    /// The first block after a rest starts where the controls are.
    rested: bool,
    slew: [f64; CHUNK + 1],
    tremolo_slew: [f64; CHUNK + 1],
    tilt_left: [f64; 2],
    tilt_right: [f64; 2],
    chorus: Chorus,
    echo: Echo,
}

impl Shared {
    fn envelopes(&mut self) {
        let Self { values, rate, .. } = self;
        // The attack arrives in its time. Decay and release cover 95% of the way in theirs.
        let rise = |id: usize| {
            1.0 - exp(
                -log(ATTACK_TARGET / (ATTACK_TARGET - 1.0)) / (attack_seconds(values[id]) * *rate)
            )
        };
        let fall = |id: usize| 1.0 - exp(-3.0 / (decay_seconds(values[id]) * *rate));
        self.amp = Steps {
            attack: rise(A_ATTACK),
            decay: fall(A_DECAY),
            release: fall(A_RELEASE),
        };
        self.filter = Steps {
            attack: rise(F_ATTACK),
            decay: fall(F_DECAY),
            release: fall(F_RELEASE),
        };
    }

    /// Add a block of one voice to the bus.
    fn voice(&mut self, v: &mut Voice, length: usize) {
        let Self {
            rate,
            smooth,
            switches,
            ratios,
            now,
            from,
            stride,
            ..
        } = self;
        let rate = *rate;
        let frames = length as f64;
        let (mut a, mut b) = ([0.0; CHUNK], [0.0; CHUNK]);
        let (mut c, mut e, mut m) = ([0.0; CHUNK], [0.0; CHUNK], [0.0; CHUNK]);
        let (a, b) = (&mut a[..length], &mut b[..length]);
        let (c, e, m) = (&mut c[..length], &mut e[..length], &mut m[..length]);

        // Pitch
        if v.glide_left > 0.0 {
            let steps = frames.min(v.glide_left);
            v.pitch += v.glide_step * steps;
            v.glide_left -= steps;
            if v.glide_left <= 0.0 {
                v.pitch = v.key;
            }
        }
        let hz = 440.0 * exp((v.pitch + self.transpose + self.lfo_semitones - 69.0) * SEMITONE);
        let lead = Pace::new((hz / rate).min(MAX_STEP));

        // Oscillator 1 into `a` and `b`, the two sides. `m` keeps its phase for sync.
        match switches.osc1_wave {
            SUPER => {
                let mut centre_gain = from[CENTRE];
                let mut near_gain = from[NEAR];
                let mut far_gain = from[FAR];
                let sides = ratios.map(|ratio| Pace::new((lead.d * ratio).min(MAX_STEP)));
                let [p0, p1, p2, p3, p4, p5, p6] = &mut v.saws;
                for i in 0..length {
                    let wave = |side: Pace, p: &mut f64| {
                        let p = side.advance(p);
                        side.saw(p)
                    };
                    m[i] = lead.advance(p0);
                    let s1 = wave(sides[0], p1);
                    let s2 = wave(sides[1], p2);
                    let s3 = wave(sides[2], p3);
                    let s4 = wave(sides[3], p4);
                    let s5 = wave(sides[4], p5);
                    let s6 = wave(sides[5], p6);
                    centre_gain += stride[CENTRE];
                    near_gain += stride[NEAR];
                    far_gain += stride[FAR];
                    let middle = centre_gain * lead.saw(m[i]);
                    let near = s1 + s3 + s5;
                    let far = s2 + s4 + s6;
                    a[i] = middle + near_gain * near + far_gain * far;
                    b[i] = middle + far_gain * near + near_gain * far;
                }
            }
            wave => {
                let mut moving = from[WIDTH];
                for i in 0..length {
                    let p = lead.advance(&mut v.saws[0]);
                    m[i] = p;
                    a[i] = match wave {
                        SAW => lead.saw(p),
                        PULSE => {
                            moving += stride[WIDTH];
                            lead.pulse(p, moving)
                        }
                        TRIANGLE => lead.triangle(p),
                        _ => {
                            v.noise = xorshift(v.noise);
                            NOISE_LEVEL * (f64::from(v.noise) / 2_147_483_648.0)
                        }
                    };
                }
                b.copy_from_slice(a);
            }
        }

        // Oscillator 2 and the sub oscillator into `c`, which both sides share
        if now[OSC2] > 1e-4 || from[OSC2] > 1e-4 {
            let mut gain = from[OSC2];
            let shape = switches.osc2_wave;
            let pace = Pace::new((lead.d * self.osc2_ratio).min(MAX_STEP));
            if switches.osc2_mod == SYNC {
                let synced = Synced {
                    shape,
                    width: now[WIDTH],
                    pace,
                };
                for (c, &mut master) in c.iter_mut().zip(m) {
                    let (out, p) = synced.next(&mut v.pending, v.osc2, master, lead);
                    v.osc2 = p;
                    gain += stride[OSC2];
                    *c = gain * out;
                }
            } else {
                let mut moving = from[WIDTH];
                for c in &mut *c {
                    let p = pace.advance(&mut v.osc2);
                    gain += stride[OSC2];
                    *c = gain
                        * match shape {
                            0 => pace.saw(p),
                            1 => {
                                moving += stride[WIDTH];
                                pace.pulse(p, moving)
                            }
                            _ => pace.triangle(p),
                        };
                }
            }
            if switches.osc2_mod == RING {
                for i in 0..length {
                    c[i] *= 0.5 * (a[i] + b[i]);
                }
            }
        }
        if now[SUB_GAIN] > 1e-4 || from[SUB_GAIN] > 1e-4 {
            // A square an octave below oscillator 1
            let pace = Pace::new(0.5 * lead.d);
            let mut gain = from[SUB_GAIN];
            for c in &mut *c {
                let p = pace.advance(&mut v.sub);
                gain += stride[SUB_GAIN];
                *c += gain * pace.pulse(p, 0.5);
            }
        }

        // Amp envelope into `e`
        for e in &mut *e {
            v.amp.advance(self.amp, smooth[A_SUSTAIN]);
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
            v.filter.advance(self.filter, smooth[F_SUSTAIN]);
        }

        // Filter: a state variable filter in its trapezoidal form, which stays stable while the
        // cutoff moves. The tangent of the cutoff runs in a straight line through the block.
        let octaves = self.cutoff_octaves
            + (smooth[KEY_FOLLOW] * (v.pitch + self.transpose - 60.0)) / 12.0
            + smooth[ENV_DEPTH] * ENV_OCTAVES * v.filter.value
            + v.cutoff_offset
            + self.lfo_octaves;
        let cutoff = (20.0 * pow(2.0, octaves)).max(16.0).min(0.45 * rate);
        let tangent = tan((PI * cutoff) / rate);
        let mut g = if v.g < 0.0 { tangent } else { v.g };
        let slope = (tangent - g) / frames;
        let mut k = from[DAMPING];
        let mut osc1_gain = from[OSC1];
        let mut filter_gain = from[FILTER_GAIN];
        let mut low_mix = from[LOW];
        let mut band_mix = from[BAND];
        let mut high_mix = from[HIGH];
        let steep = switches.filter_type == LP24;
        for i in 0..length {
            g += slope;
            k += stride[DAMPING];
            osc1_gain += stride[OSC1];
            filter_gain += stride[FILTER_GAIN];
            low_mix += stride[LOW];
            band_mix += stride[BAND];
            high_mix += stride[HIGH];
            let a1 = 1.0 / (1.0 + g * (g + k));
            let a2 = g * a1;
            let a3 = g * a2;
            // One stage: its band and its low
            let stage = |x: f64, s1: &mut f64, s2: &mut f64| {
                let v3 = x - *s2;
                let v1 = a1 * *s1 + a2 * v3;
                let v2 = *s2 + a2 * *s1 + a3 * v3;
                *s1 = v1 + v1 - *s1;
                *s2 = v2 + v2 - *s2;
                (v1, v2)
            };
            let level = e[i] * filter_gain;
            let side = |input: f64, state: &mut [f64; 4]| {
                let x = input * osc1_gain + c[i];
                let [s1, s2, s3, s4] = state;
                let (v1, v2) = stage(x, s1, s2);
                if steep {
                    stage(v2, s3, s4).1
                } else {
                    low_mix * v2 + band_mix * v1 + high_mix * (x - k * v1 - v2)
                }
            };
            self.bus_left[i] += side(a[i], &mut v.left) * level;
            self.bus_right[i] += side(b[i], &mut v.right) * level;
        }
        v.g = g;
    }
}

impl Otava {
    fn random(&mut self) -> f64 {
        self.seed = xorshift(self.seed);
        f64::from(self.seed as u32) / 4_294_967_296.0
    }

    fn apply_switches(&mut self) {
        let before = self.shared.switches.filter_type;
        self.shared.switches = Switches::of(&self.shared.values);
        if before != self.shared.switches.filter_type {
            for voice in &mut self.voices {
                voice.reset_filter();
            }
        }
    }

    fn wake(&mut self) {
        self.asleep = false;
        self.quiet = 0.0;
        // Nothing sounds, so the controls can jump to where they were turned.
        self.shared.smooth = self.shared.values;
        self.apply_switches();
        self.dip = 1.0;
        self.dipping = 0.0;
        self.tremolo = 1.0;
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
        self.chorus.reset();
        self.echo.reset();
        self.tilt_left = [0.0; 2];
        self.tilt_right = [0.0; 2];
    }

    /// The slot for a new note in Poly. When every voice is taken the oldest gives way.
    fn slot(&mut self) -> usize {
        let mut sounding = 0;
        let mut oldest: Option<usize> = None;
        let mut free: Option<usize> = None;
        let mut faintest: Option<usize> = None;
        for (index, voice) in self.voices.iter().enumerate() {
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
        let slot = free.or(faintest).unwrap_or(0);
        if free.is_none() {
            self.voices[slot].active = false;
        }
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

        let sounded = self.voices[slot].active;
        let slide = note.slide_from.filter(|pitch| pitch.is_finite());
        if !sounded {
            // The saws run free, so every note meets them at other phases.
            let free = values[OSC1_WAVE] as usize == SUPER;
            let saws = std::array::from_fn(|saw| if saw > 0 || free { self.random() } else { 0.0 });
            let noise = match xorshift(self.seed) {
                0 => 1,
                noise => noise,
            };
            let voice = &mut self.voices[slot];
            voice.reset_filter();
            voice.amp.value = 0.0;
            voice.filter.value = 0.0;
            voice.saws = saws;
            voice.osc2 = 0.0;
            voice.sub = 0.0;
            voice.pending = [0.0; 4];
            voice.noise = noise;
        }
        self.born += 1;
        let voice = &mut self.voices[slot];
        voice.id = note.id;
        voice.active = true;
        voice.gate = true;
        voice.fading = false;
        voice.fade = 1.0;
        voice.born = self.born;
        voice.start = note.start;
        voice.end = note.end;
        voice.key = note.pitch;
        let glide = js_round(glide_seconds(values[GLIDE]) * self.shared.rate);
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
            // A note that only glides keeps the envelopes and the velocity of the note before it.
            voice.amp.stage = Stage::Attack;
            voice.filter.stage = Stage::Attack;
            let velocity = note.velocity.clamp(0.0, 1.0);
            voice.gain = 1.0 - values[VEL_LEVEL] * (1.0 - velocity * velocity);
            voice.cutoff_offset = -values[VEL_CUTOFF] * VELOCITY_OCTAVES * (1.0 - velocity);
            if !sounded {
                voice.level = voice.gain;
            }
        }
        // A tempo-synced LFO starts with the phrase, which keeps it on the grid.
        if values[LFO_SYNC] > 0.0 && self.voices.iter().filter(|voice| voice.gate).count() == 1 {
            self.lfo_phase = 0.0;
            self.lfo_hold = 2.0 * self.random() - 1.0;
        }
    }

    fn block(&mut self, left: &mut [f32], right: &mut [f32]) {
        let length = left.len();
        let frames = length as f64;
        let slew = self.slew[length];
        if self.turned {
            self.turned = false;
            self.shared.envelopes();
        }
        for id in SMOOTHED {
            let Shared { smooth, values, .. } = &mut self.shared;
            smooth[id] = approach(smooth[id], values[id], slew);
        }
        let Shared {
            values,
            smooth,
            rate,
            switches,
            ..
        } = self.shared;
        // A change of a switch of the sound would click at once.
        if self.dipping == 0.0 && switches != Switches::of(&values) {
            self.dipping = -1.0;
        }

        // The LFO, one for all voices
        let sync = values[LFO_SYNC] as usize;
        let hz = if sync > 0 {
            self.bpm / (60.0 * LFO_BEATS[sync])
        } else {
            lfo_hz(values[LFO_RATE])
        };
        let phase = self.lfo_phase;
        let lfo = match values[LFO_WAVE] as usize {
            0 if phase < 0.25 => 4.0 * phase,
            0 if phase < 0.75 => 2.0 - 4.0 * phase,
            0 => 4.0 * phase - 4.0,
            1 => sin(2.0 * PI * phase),
            2 => 1.0 - 2.0 * phase,
            3 if phase < 0.5 => 1.0,
            3 => -1.0,
            _ => self.lfo_hold,
        };
        self.lfo_phase += (frames * hz) / rate;
        if self.lfo_phase >= 1.0 {
            self.lfo_phase -= self.lfo_phase.floor();
            self.lfo_hold = 2.0 * self.random() - 1.0;
        }
        let shared = &mut self.shared;
        shared.lfo_semitones = lfo * lfo_pitch_semitones(smooth[LFO_PITCH]);
        shared.lfo_octaves = lfo * smooth[LFO_FILTER] * LFO_FILTER_OCTAVES;
        let aim = &mut self.aim;
        aim[WIDTH] =
            (smooth[PULSE_WIDTH] + lfo * smooth[LFO_PW] * LFO_PULSE_WIDTH).clamp(0.05, 0.95);

        // Oscillators
        let cents = detune_cents(smooth[DETUNE]);
        shared.ratios = SIDE_DETUNE.map(|side| exp(side * cents * CENT));
        // The sides rise against the centre, at one loudness whatever the mix and the spread.
        let centre = 1.0 - 0.5 * smooth[SUPER_MIX];
        let side = 0.6 * smooth[SUPER_MIX] * (2.0 - smooth[SUPER_MIX]);
        let power = 1.0 / (centre * centre + 6.0 * side * side).sqrt();
        let spread = smooth[SPREAD];
        let pan = 1.0 / (1.0 + spread * spread).sqrt();
        aim[CENTRE] = centre * power;
        aim[NEAR] = side * power * pan * (1.0 + spread);
        aim[FAR] = side * power * pan * (1.0 - spread);
        aim[OSC1] = cos((smooth[BALANCE] * PI) / 2.0);
        aim[OSC2] = sin((smooth[BALANCE] * PI) / 2.0);
        aim[SUB_GAIN] = smooth[SUB];
        shared.osc2_ratio = exp(js_round(values[OSC2_SEMI]) * SEMITONE + smooth[OSC2_FINE] * CENT);
        shared.transpose = 12.0 * values[OCTAVE];

        // Filter
        shared.cutoff_octaves = log2(cutoff_hz(smooth[CUTOFF]) / 20.0);
        let filter_type = switches.filter_type;
        // Resonance lifts the level around the cutoff. The gain takes part of that back.
        if filter_type == LP24 {
            let q = 0.72 * pow(6.2, smooth[RESONANCE]);
            aim[DAMPING] = 1.0 / q;
            aim[FILTER_GAIN] = (0.72 / q).sqrt();
        } else {
            let q = FRAC_1_SQRT_2 * pow(24.0, smooth[RESONANCE]);
            let share = |of: usize, value: f64| if filter_type == of { value } else { 0.0 };
            aim[DAMPING] = 1.0 / q;
            aim[LOW] = share(1, 1.0);
            // Between the level of the peak and the level of the skirts, which differ by Q
            aim[BAND] = share(2, 1.2 / q.sqrt());
            aim[HIGH] = share(3, 1.0);
            aim[FILTER_GAIN] = if filter_type == 2 {
                1.0
            } else {
                pow(FRAC_1_SQRT_2 / q, 0.25)
            };
        }
        aim[OUTPUT] = OUTPUT_LEVEL * decibel_gain(smooth[LEVEL]);
        for (i, &aim) in aim.iter().enumerate() {
            let start = if self.rested { aim } else { shared.now[i] };
            shared.from[i] = start;
            shared.stride[i] = (aim - start) / frames;
            shared.now[i] = aim;
        }
        self.rested = false;

        shared.bus_left[..length].fill(0.0);
        shared.bus_right[..length].fill(0.0);
        let mut active = false;
        for voice in &mut self.voices {
            if voice.active {
                shared.voice(voice, length);
                active |= voice.active;
            }
        }
        let bus_left = &mut shared.bus_left[..length];
        let bus_right = &mut shared.bus_right[..length];

        // Level, tremolo and the dip of a switch
        let target = 1.0 - smooth[LFO_AMP] * 0.5 * (1.0 - lfo);
        let tremolo_step = (self.tremolo_slew[length] * (target - self.tremolo)) / frames;
        let mut level = shared.from[OUTPUT];
        let dip_step = self.dipping * self.dip_step;
        for (l, r) in bus_left.iter_mut().zip(&mut *bus_right) {
            self.tremolo += tremolo_step;
            level += shared.stride[OUTPUT];
            self.dip = (self.dip + dip_step).clamp(0.0, 1.0);
            let gain = level * self.tremolo * self.dip;
            let tilt = |x: &mut f64, [first, second]: &mut [f64; 2]| {
                let input = *x;
                *x = gain * ((1.0 + 2.0 * TILT) * *first - TILT * (input + *second));
                *second = *first;
                *first = input;
            };
            tilt(l, &mut self.tilt_left);
            tilt(r, &mut self.tilt_right);
        }

        // Effects
        self.chorus.process(
            bus_left,
            bus_right,
            smooth[CHORUS],
            chorus_hz(smooth[CHORUS_RATE]),
        );
        let beats = DELAY_BEATS[values[DELAY_TIME] as usize];
        let delay = ((MAX_DELAY_SECONDS - 0.01) * rate).min(((beats * 60.0) / self.bpm) * rate);
        // The lines fill even while the echoes are turned down, so that turning them up brings
        // them in softly and not from the middle of a note.
        let feedback = smooth[DELAY_FEEDBACK] * MAX_FEEDBACK;
        self.echo
            .process(bus_left, bus_right, smooth[DELAY_MIX], feedback, delay);
        let echoes = smooth[DELAY_MIX] > 0.0 || values[DELAY_MIX] > 0.0;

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
        if self.dipping < 0.0 && self.dip == 0.0 {
            self.apply_switches();
            self.dipping = 1.0;
        } else if self.dipping > 0.0 && self.dip == 1.0 {
            self.dipping = 0.0;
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
        // Both delay lines have passed through the output once it has been quiet for this long.
        let tail = if echoes { 2.0 * delay } else { 0.0 };
        if !active && self.quiet > 0.05 * rate + tail {
            self.sleep();
        }
    }
}

impl Instrument for Otava {
    const PARAMS: &'static [Param] = &PARAMS;
    const PROGRAMS: &'static [Program] = PROGRAMS;

    fn new(rate: f64, bpm: f64) -> Self {
        let initial = std::array::from_fn(|i| PARAMS[i].initial);
        let table =
            |seconds: f64| std::array::from_fn(|n| 1.0 - exp(-(n as f64) / (seconds * rate)));
        let still = Steps {
            attack: 1.0,
            decay: 1.0,
            release: 1.0,
        };
        Self {
            shared: Shared {
                rate,
                values: initial,
                smooth: initial,
                switches: Switches::default(),
                ratios: [1.0; 6],
                now: [0.0; RAMPS],
                from: [0.0; RAMPS],
                stride: [0.0; RAMPS],
                osc2_ratio: 1.0,
                transpose: 0.0,
                lfo_semitones: 0.0,
                cutoff_octaves: 0.0,
                lfo_octaves: 0.0,
                amp: still,
                filter: still,
                steal_step: 1.0 / (STEAL_SECONDS * rate),
                velocity_slew: 1.0 - exp(-1.0 / (TREMOLO_SECONDS * rate)),
                bus_left: [0.0; CHUNK],
                bus_right: [0.0; CHUNK],
            },
            bpm: tempo(bpm),
            queue: VecDeque::with_capacity(MAX_QUEUE),
            voices: std::array::from_fn(|_| Voice::new()),
            born: 0,
            seed: 0x02f6_e2b1,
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
            tremolo: 1.0,
            aim: [0.0; RAMPS],
            rested: true,
            slew: table(SMOOTHING_SECONDS),
            tremolo_slew: table(TREMOLO_SECONDS),
            tilt_left: [0.0; 2],
            tilt_right: [0.0; 2],
            chorus: Chorus::new(rate),
            echo: Echo::new(rate),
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
