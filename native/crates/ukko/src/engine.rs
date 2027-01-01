//! The voices of Ukko and what they share

use crate::curves::*;
use crate::filter::{Channel, Shape, Split};
use crate::modulation::{DECAY_CONSTANTS, Envelope, Lfo, Stage, Steps};
use crate::oscillator::{Bank, MAX_STEP, Oscillator, Settings};
use crate::shaper::{Curve, Line, Shaper};
use crate::space::Space;
use crate::spec::*;
use crate::tables::{SINE_SIZE, Tables, tables};
use aeon_dsp::math::{approach, clamp01, exp, log2, pow, tan, tanh, xorshift};
use aeon_dsp::{Instrument, Note, Param, Program};
use std::collections::VecDeque;
use std::f64::consts::{FRAC_1_SQRT_2, PI};

/// Modulation is computed once for this many samples.
const CHUNK: usize = 16;
/// Voices that sound at once in the Poly mode. A further note takes the place of the oldest.
pub const POLYPHONY: usize = 8;
/// Room for the voices that fade out after they were replaced
const POOL: usize = POLYPHONY + 4;
/// A voice that is cut or replaced fades out over this time.
const KILL_SECONDS: f64 = 0.003;
const SMOOTH_SECONDS: f64 = 0.008;
const SWITCH_SECONDS: f64 = 0.005;
const GAIN_SLEW_SECONDS: f64 = 0.0015;
const POSITION_SLEW_SECONDS: f64 = 0.002;
const CUTOFF_SLEW_SECONDS: f64 = 0.001;
// The steady filter. The knob glides over the steps in which a panel sends it, and the cutoff takes
// a jump of an LFO slowly enough not to click.
const STEADY_KNOB_SECONDS: f64 = 0.03;
const STEADY_SLEW_SECONDS: f64 = 0.003;
/// The highest cutoff that modulation reaches, in octaves above 20 Hz: 12.8 kHz, log2(640)
const STEADY_TOP: f64 = 9.321_928_094_887_362;
/// The cutoff knob presses its last octaves together below the top.
const STEADY_KNEE: f64 = 3.0;
/// The movement stays above this many times the frequency of the sub. The sub alone is below it.
const STEADY_SPLIT: f64 = 1.8;
/// What resonance leaves of the damping at least, at full resonance
const STEADY_LEAST_DAMPING: f64 = 0.16;
const STEADY_DAMPING_SECONDS: f64 = 0.004;
/// log2(1000)
const CUTOFF_RANGE_OCTAVES: f64 = 9.965_784_284_662_087;
const NOISE_GAIN: f64 = 0.85;
const SUB_GAIN: f64 = FRAC_1_SQRT_2;
const MAX_QUEUE: usize = 4096;
const LFO1_SEED: i32 = 0x1f12_3bb5;
const LFO2_SEED: i32 = 0x5f35_6495;
/// Above this the output is rounded off, so that it never passes full scale.
const CLIP_KNEE: f64 = 0.8;

/// What the filter types take from the low-pass, band-pass, high-pass and the second stage
const FILTER_MIX: [[f64; 4]; 5] = [
    [1.0, 0.0, 0.0, 0.0],
    [1.0, 0.0, 0.0, 1.0],
    [0.0, 1.0, 0.0, 0.0],
    [0.0, 0.0, 1.0, 0.0],
    [1.0, 0.0, 1.0, 0.0],
];

fn clip(x: f64) -> f64 {
    let over = x.abs() - CLIP_KNEE;
    if over > 0.0 {
        let room = 1.0 - CLIP_KNEE;
        (CLIP_KNEE + room * tanh(over / room)).copysign(x)
    } else {
        x
    }
}

struct Voice {
    number: u32,
    id: u32,
    active: bool,
    /// Set until the first chunk is rendered: nothing to interpolate from yet
    fresh: bool,
    gate: bool,
    /// Fading out after it was cut or replaced
    dying: bool,
    kill: f64,
    order: u64,
    end: f64,
    target: f64,
    pitch: f64,
    velocity: f64,
    /// Velocity as it was played, from 0 to 1, for the cutoff
    touch: f64,
    /// The beat of the song that the voice has reached, for the patterns
    beat: f64,
    /// Seconds since the note was struck, for the ramp
    time: f64,
    amp: Envelope,
    modulation: Envelope,
    lfo1: Lfo,
    lfo2: Lfo,
    a: Oscillator,
    b: Oscillator,
    sub_phase: f64,
    sub_step: f64,
    noise: f64,
    noise_seed: i32,
    /// Slewed cutoff in octaves above 20 Hz, and the filter coefficient at the end of the chunk
    cutoff: f64,
    g: f64,
    /// Slewed level, and the gain at the end of the last chunk
    slew: f64,
    out: f64,
    /// The same for the sub of the steady filter, which no LFO moves
    sub_slew: f64,
    sub_out: f64,
    wide: bool,
    left: Channel,
    right: Channel,
}

impl Voice {
    fn new(number: u32) -> Self {
        Self {
            number,
            id: 0,
            active: false,
            fresh: true,
            gate: false,
            dying: false,
            kill: 1.0,
            order: 0,
            end: 0.0,
            target: 60.0,
            pitch: 60.0,
            velocity: 1.0,
            touch: EVEN_VELOCITY,
            beat: 0.0,
            time: 0.0,
            amp: Envelope::new(),
            modulation: Envelope::new(),
            lfo1: Lfo::new(),
            lfo2: Lfo::new(),
            a: Oscillator::new(0.37),
            b: Oscillator::new(0.71),
            sub_phase: 0.0,
            sub_step: 0.0,
            noise: 0.0,
            noise_seed: 1,
            cutoff: 0.0,
            g: 0.0,
            slew: 0.0,
            out: 0.0,
            sub_slew: 0.0,
            sub_out: 0.0,
            wide: false,
            left: Channel::default(),
            right: Channel::default(),
        }
    }

    fn reset(&mut self) {
        self.fresh = true;
        self.dying = false;
        self.kill = 1.0;
        self.amp.reset();
        self.modulation.reset();
        self.a.reset();
        self.b.reset();
        self.sub_phase = 0.0;
        self.noise_seed = ((0x9e37_79b9 ^ (self.number + 1).wrapping_mul(0x85eb_ca6b)) | 1) as i32;
        self.slew = 0.0;
        self.out = 0.0;
        self.sub_slew = 0.0;
        self.sub_out = 0.0;
        self.wide = false;
        self.left = Channel::default();
        self.right = Channel::default();
    }
}

/// What the voices share and read while they render
struct Shared {
    rate: f64,
    bpm: f64,
    tables: &'static Tables,
    /// Where the controls are turned to, and where they are on their way there
    target: [f64; COUNT],
    value: [f64; COUNT],

    a: Bank,
    b: Bank,
    sub: f64,
    next_sub: f64,
    sub_tune: f64,
    wide: bool,
    spread: f64,
    filter: Shape,
    cutoff_base: f64,
    max_hz: f64,

    amp_steps: Steps,
    mod_steps: Steps,
    free1: Lfo,
    free2: Lfo,
    lfo1_rate: f64,
    lfo2_rate: f64,
    ramp_seconds: f64,
    ramp_power: f64,
    glide: f64,
    gain_slew: f64,
    position_slew: f64,
    cutoff_slew: f64,

    /// The behavior of the filter. It changes where the output is closed.
    steady: bool,
    /// Frequency of the lowest sub, as a part of the sample rate
    lowest: f64,
    /// Swing of the cutoff to each side that the controls allow, in octaves
    swing_up: f64,
    swing_down: f64,

    mix_l: [f64; CHUNK],
    mix_r: [f64; CHUNK],
    bus_l: [f64; CHUNK],
    bus_r: [f64; CHUNK],
    /// The subs of the steady filter, which go around the distortion
    bus_sub: [f64; CHUNK],
}

impl Shared {
    fn lfo_rate(&self, sync: usize, rate: usize) -> f64 {
        let beats = SYNC_BEATS[self.target[sync] as usize];
        if beats > 0.0 {
            self.bpm / 60.0 / beats
        } else {
            lfo_hz(self.value[rate])
        }
    }

    /// The controls of the oscillator whose first control is at `first`
    fn oscillator(&self, first: usize) -> Settings {
        let (v, t) = (&self.value, &self.target);
        let at = first - A_TABLE;
        Settings {
            table: t[at + A_TABLE] as usize,
            octave: v[at + A_OCT],
            semitone: v[at + A_SEMI],
            fine: v[at + A_FINE],
            level: v[at + A_LEVEL],
            unison: t[at + A_UNI] as usize,
            detune: v[at + A_DETUNE],
            spread: v[SPREAD],
        }
    }

    /// What the voices share for a chunk of `count` samples. `snap` takes the controls at once.
    fn prepare(&mut self, count: usize, snap: bool) {
        let rate = self.rate;
        let samples = count as f64;
        let smoothing = 1.0 - exp(-samples / (SMOOTH_SECONDS * rate));
        let knob = self.value[CUTOFF];
        for (i, param) in PARAMS.iter().enumerate() {
            let rest = self.target[i] - self.value[i];
            self.value[i] = if snap || !param.options.is_empty() || rest.abs() < 1e-7 {
                self.target[i]
            } else {
                self.value[i] + smoothing * rest
            };
        }
        let seconds = samples / rate;
        let switching = seconds / SWITCH_SECONDS;
        if self.steady && !snap {
            let follow = 1.0 - exp(-seconds / STEADY_KNOB_SECONDS);
            self.value[CUTOFF] = knob + follow * (self.target[CUTOFF] - knob);
        }

        self.spread = self.value[SPREAD];
        self.wide = self.spread > 0.0 || self.target[SPREAD] > 0.0;
        let (a, b) = (self.oscillator(A_TABLE), self.oscillator(B_TABLE));
        self.a.update(&a, smoothing, switching, snap);
        self.b.update(&b, smoothing, switching, snap);
        let v = &self.value;
        let t = &self.target;
        // A sub under a dull sound hides nothing, so its level is smoothed twice: a fade without a
        // corner.
        let sub = level_gain(v[SUB_LEVEL]) * SUB_GAIN;
        self.sub = if snap { sub } else { self.next_sub };
        let way = sub - self.sub;
        self.next_sub = if way.abs() < 1e-7 {
            sub
        } else {
            self.sub + smoothing * way
        };
        self.sub_tune = pow(2.0, v[SUB_OCT]);

        let filter = &mut self.filter;
        let mix = FILTER_MIX[t[F_TYPE] as usize];
        for (i, &wanted) in mix.iter().enumerate() {
            filter.from[i] = if snap { wanted } else { filter.to[i] };
            filter.to[i] = approach(filter.from[i], wanted, switching);
        }
        // The two stages of the 24 dB low-pass share the resonance.
        let k = 1.0 / filter_q(v[RESO]);
        filter.k1 = k + filter.to[3] * (k.sqrt() - k);
        filter.k2 = k.sqrt();
        filter.band_gain = filter.k1.sqrt();
        // Even out the loudness that drive and resonance add.
        filter.gain = 1.0 / (1.0 + 0.6 * v[RESO]);
        filter.drive_in = 0.5 * pow(10.0, (v[F_DRIVE] * FILTER_DRIVE_DB) / 20.0);
        filter.drive_out = 2.0 * (0.5 / filter.drive_in).sqrt() * filter.gain;
        // Without drive the stage is exactly linear, so that it adds no harmonics to a high note.
        filter.drive_blend = (v[F_DRIVE] * 8.0).min(1.0);
        self.cutoff_base = v[CUTOFF] * CUTOFF_RANGE_OCTAVES;
        if self.steady {
            self.steady_filter();
        }

        let v = &self.value;
        let envelope = |attack: usize, decay: usize, release: usize| Steps {
            attack: seconds / attack_seconds(v[attack]),
            decay: exp((-seconds * DECAY_CONSTANTS) / decay_seconds(v[decay])),
            release: exp((-seconds * DECAY_CONSTANTS) / decay_seconds(v[release])),
        };
        self.amp_steps = envelope(AMP_A, AMP_D, AMP_R);
        self.mod_steps = envelope(MOD_A, MOD_D, MOD_R);

        self.lfo1_rate = self.lfo_rate(L1_SYNC, L1_RATE);
        self.lfo2_rate = self.lfo_rate(L2_SYNC, L2_RATE);
        self.free1.step(self.lfo1_rate * seconds, 0.0, 0.0);
        self.free2.step(self.lfo2_rate * seconds, 0.0, 0.0);
        self.ramp_seconds = (RAMP_BEATS[self.target[R_LENGTH] as usize] * 60.0) / self.bpm;
        self.ramp_power = pow(4.0, self.value[R_CURVE]);
        let glide = glide_seconds(self.value[GLIDE]);
        self.glide = if glide < 0.0005 {
            1.0
        } else {
            1.0 - exp((-3.0 * seconds) / glide)
        };
        self.gain_slew = 1.0 - exp(-seconds / GAIN_SLEW_SECONDS);
        self.position_slew = 1.0 - exp(-seconds / POSITION_SLEW_SECONDS);
        self.cutoff_slew = 1.0
            - exp(-seconds
                / if self.steady {
                    STEADY_SLEW_SECONDS
                } else {
                    CUTOFF_SLEW_SECONDS
                });
    }

    /// What the steady filter needs beyond the classic one
    fn steady_filter(&mut self) {
        let v = &self.value;
        let sway = (v[L1_CUT].abs() + v[L2_CUT].abs()) * LFO_CUTOFF_OCTAVES;
        let env = v[MOD_CUT] * ENV_CUTOFF_OCTAVES;
        let ramp = v[R_CUT] * RAMP_CUTOFF_OCTAVES;
        self.swing_up = sway + env.max(0.0) + ramp.max(0.0);
        self.swing_down = sway + (-env).max(0.0) + (-ramp).max(0.0);
        let filter = &mut self.filter;
        filter.follow = 1.0 - exp(-1.0 / (STEADY_DAMPING_SECONDS * self.rate));
        let k = 1.0 / filter_q(v[RESO]) + STEADY_LEAST_DAMPING * v[RESO];
        filter.k1 = k + filter.to[3] * (k.sqrt() - k);
        filter.k2 = k.sqrt();
        filter.band_gain = filter.k1.sqrt();
        // Drive adds harmonics and no level: the loss is what a saw gains from it.
        let drive = v[F_DRIVE];
        filter.drive_out *= 1.0 / (1.0 + 1.62 * drive * (1.0 - 0.8 * drive));
    }

    /// The cutoff of the steady filter in octaves above 20 Hz. The knob keeps its value until the
    /// swing would pass the top. From there its last octaves are pressed together, so that the
    /// movement is as wide with the knob at its end as in the middle.
    fn steady_cutoff(&self, middle: f64, swing: f64, floor: f64) -> f64 {
        let highest = (STEADY_TOP - self.swing_up).max(1.0);
        let knee = (highest - STEADY_KNEE).max(0.0);
        let mut centre = middle;
        if centre > knee {
            centre = knee + ((centre - knee) * (highest - knee)) / (CUTOFF_RANGE_OCTAVES - knee);
        }
        // Downwards the swing ends where the sub is left alone, in place of staying there.
        if swing < 0.0 && self.swing_down > 0.0 {
            return centre + swing * clamp01((centre - floor) / self.swing_down);
        }
        (centre + swing).min(STEADY_TOP)
    }

    /// Add a voice to the buses for a chunk. It frees itself when it has ended.
    fn render_voice(&mut self, voice: &mut Voice, count: usize) {
        let (rate, wide, steady) = (self.rate, self.wide, self.steady);
        let samples = count as f64;
        let seconds = samples / rate;
        let fresh = voice.fresh;
        voice.fresh = false;
        voice.time += seconds;
        let v = &self.value;
        let t = &self.target;

        let mut ramp = if voice.time >= self.ramp_seconds {
            1.0
        } else {
            pow(voice.time / self.ramp_seconds, self.ramp_power)
        };
        if t[R_DIR] != 0.0 {
            ramp = 1.0 - ramp;
        }
        voice.beat += (seconds * self.bpm) / 60.0;
        let pattern = t[L1_MOTION] as usize;
        // The first LFO starts at the bottom of its shape, the second one in the middle.
        let lfo1 = if pattern > 0 {
            let place = MOTIONS[pattern - 1].at(voice.beat);
            let wave = voice.lfo1.follow(place.phase, t[L1_SHAPE]);
            (place.middle + place.depth * wave).clamp(-1.0, 1.0)
        } else {
            let faster = if v[R_RATE] == 0.0 {
                1.0
            } else {
                pow(2.0, v[R_RATE] * RAMP_RATE_OCTAVES * ramp)
            };
            let cycles = self.lfo1_rate * faster * seconds;
            voice.lfo1.step(cycles, t[L1_SHAPE], 0.0)
        };
        let lfo2 = voice.lfo2.step(self.lfo2_rate * seconds, t[L2_SHAPE], 0.25);
        let amp = voice.amp.step(self.amp_steps, v[AMP_S]);
        let modulation = voice.modulation.step(self.mod_steps, v[MOD_S]);

        let away = voice.target - voice.pitch;
        voice.pitch = if away.abs() < 1e-4 {
            voice.target
        } else {
            voice.pitch + self.glide * away
        };
        let pitch = voice.pitch + lfo_pitch(v[L2_PITCH]) * lfo2 + v[R_PITCH] * ramp;
        let base = (440.0 * pow(2.0, (pitch - 69.0) / 12.0)) / rate;

        let travel = v[MOD_POS] * modulation + v[L1_POS] * lfo1 + v[R_POS] * ramp;
        let position_a = clamp01(v[A_POS] + travel);
        let position_b = clamp01(v[B_POS] + if t[B_MOD] == 0.0 { 0.0 } else { travel });
        for (osc, position) in [(&mut voice.a, position_a), (&mut voice.b, position_b)] {
            osc.position = if fresh {
                position
            } else {
                osc.position + self.position_slew * (position - osc.position)
            };
        }

        // The frequency that the sub has, or would have, as a part of the sample rate
        let sub_step = (base * self.sub_tune).min(MAX_STEP);
        if self.lowest == 0.0 || sub_step < self.lowest {
            self.lowest = sub_step;
        }
        let follow = (v[KEY_FOLLOW] * (voice.pitch - 60.0)) / 12.0;
        let mut octaves = self.cutoff_base
            + follow
            + v[MOD_CUT] * ENV_CUTOFF_OCTAVES * modulation
            + v[L1_CUT] * LFO_CUTOFF_OCTAVES * lfo1
            + v[L2_CUT] * LFO_CUTOFF_OCTAVES * lfo2
            + v[R_CUT] * RAMP_CUTOFF_OCTAVES * ramp;
        // Harder notes open the filter.
        let touch = v[VEL_CUT] * VELOCITY_CUTOFF_OCTAVES * (voice.touch - EVEN_VELOCITY);
        octaves += touch;
        if steady {
            let middle = self.cutoff_base + follow + touch;
            let floor = log2((sub_step * rate) / 20.0);
            octaves = self.steady_cutoff(middle, octaves - middle, floor);
        }
        voice.cutoff = if fresh {
            octaves
        } else {
            voice.cutoff + self.cutoff_slew * (octaves - voice.cutoff)
        };
        let hz = (20.0 * pow(2.0, voice.cutoff)).max(16.0).min(self.max_hz);
        let g = tan((PI * hz) / rate);
        let g_from = if fresh { g } else { voice.g };
        voice.g = g;

        let mut level = amp * voice.velocity;
        // The sub of the steady filter keeps its level: velocity moves it half as far, the LFO not.
        let mut sub_level_to = amp * voice.velocity.sqrt();
        let tremolo = v[L1_LEVEL];
        if tremolo > 0.0 {
            level *= 1.0 - tremolo * (0.5 - 0.5 * lfo1);
        } else if tremolo < 0.0 {
            level *= 1.0 + tremolo * (0.5 + 0.5 * lfo1);
        }
        let swell = v[R_LEVEL];
        if swell != 0.0 {
            let part = if swell > 0.0 {
                1.0 - swell + swell * ramp
            } else {
                1.0 + swell * ramp
            };
            level *= part * part;
            sub_level_to *= part * part;
        }
        voice.sub_slew += self.gain_slew * (sub_level_to - voice.sub_slew);
        voice.slew += self.gain_slew * (level - voice.slew);
        // The envelope has ended: let the last of the slew out and free the voice.
        let ended = voice.amp.stage == Stage::Idle
            && voice.slew < 1e-4
            && (!steady || voice.sub_slew < 1e-4);
        if ended {
            voice.slew = 0.0;
            voice.sub_slew = 0.0;
        }
        if voice.dying {
            voice.kill = (voice.kill - seconds / KILL_SECONDS).max(0.0);
        }

        let mix_l = &mut self.mix_l[..count];
        let mix_r = &mut self.mix_r[..count];
        mix_l.fill(0.0);
        mix_r.fill(0.0);
        if wide && !voice.wide {
            voice.right = voice.left;
        }
        voice.wide = wide;
        for (osc, bank) in [(&mut voice.a, &self.a), (&mut voice.b, &self.b)] {
            let step = (base * bank.tune).min(MAX_STEP);
            osc.render(bank, &self.tables.waves, step, fresh, wide, mix_l, mix_r);
        }

        let noise_end = level_gain(clamp01(v[NOISE_LEVEL] + v[R_NOISE] * ramp)) * NOISE_GAIN;
        let mut noise = if fresh { noise_end } else { voice.noise };
        voice.noise = noise_end;
        if noise > 0.0 || noise_end > 0.0 {
            let d_noise = (noise_end - noise) / samples;
            let mut seed = voice.noise_seed;
            for (l, r) in mix_l.iter_mut().zip(mix_r.iter_mut()) {
                seed = xorshift(seed);
                let first = f64::from(seed) / 2_147_483_648.0;
                *l += first * noise;
                if wide {
                    // The channels get noise of their own as the spread opens.
                    seed = xorshift(seed);
                    let second = f64::from(seed) / 2_147_483_648.0;
                    *r += (first + self.spread * (second - first)) * noise;
                }
                noise += d_noise;
            }
            voice.noise_seed = seed;
        }

        if steady {
            voice.left.steady(&self.filter, mix_l, g_from, g);
            if wide {
                voice.right.steady(&self.filter, mix_r, g_from, g);
            }
        } else {
            voice.left.classic(&self.filter, mix_l, g_from, g);
            if wide {
                voice.right.classic(&self.filter, mix_r, g_from, g);
            }
        }

        // The sub goes around the filter, so that the bass stays whole under any filter type.
        let sub_gain = voice.sub_out;
        let sub_gain_end = voice.sub_slew * voice.kill;
        voice.sub_out = sub_gain_end;
        if self.sub > 0.0 || self.next_sub > 0.0 {
            let mut inc = if fresh { sub_step } else { voice.sub_step };
            let d_inc = (sub_step - inc) / samples;
            let mut sub_level = self.sub;
            let d_level = (self.next_sub - sub_level) / samples;
            let mut p = voice.sub_phase;
            let sine = &self.tables.sine;
            for i in 0..count {
                p += inc;
                if p >= 1.0 {
                    p -= 1.0;
                }
                let x = p * SINE_SIZE as f64;
                let j = x as i32 as usize;
                let from = f64::from(sine[j]);
                let sample = (from + (x - j as f64) * (f64::from(sine[j + 1]) - from)) * sub_level;
                if steady {
                    let gain = sub_gain + ((sub_gain_end - sub_gain) * i as f64) / samples;
                    self.bus_sub[i] += sample * gain;
                } else {
                    mix_l[i] += sample;
                    if wide {
                        mix_r[i] += sample;
                    }
                }
                inc += d_inc;
                sub_level += d_level;
            }
            voice.sub_phase = p;
        }
        voice.sub_step = sub_step;

        let mut gain = voice.out;
        let gain_end = voice.slew * voice.kill;
        voice.out = gain_end;
        let d_gain = (gain_end - gain) / samples;
        let right = if wide { &*mix_r } else { &*mix_l };
        for i in 0..count {
            self.bus_l[i] += mix_l[i] * gain;
            self.bus_r[i] += right[i] * gain;
            gain += d_gain;
        }
        if ended || (voice.dying && voice.kill == 0.0) {
            voice.active = false;
            voice.gate = false;
        }
    }
}

pub struct Ukko {
    shared: Shared,
    queue: VecDeque<Note>,
    voices: [Voice; POOL],
    /// The voice of the Legato and the Mono mode
    mono: Option<usize>,
    order: u64,
    /// Nothing sounds and nothing rings: the output is zero.
    resting: bool,
    /// The controls jump to their values where nothing can be heard of it.
    settle: bool,

    mode_fade: f64,
    split_l: Split,
    split_r: Split,
    corner: f64,

    shaper_l: Shaper,
    shaper_r: Shaper,
    curve: f64,
    drive_mix: f64,
    drive_gain: f64,
    drive_trim: f64,

    space: Space,
    space_mix: f64,
    /// Samples since the tail of the reverb was last above the threshold
    tail: f64,
    /// Falls to zero where the reverb is cut
    space_fade: f64,
    space_cut: bool,

    volume: f64,
    /// Closes the output once nothing sounds, so that what is left in the DC filter ends too
    gate: f64,
    /// Set by a cut until the next note starts
    cut: bool,
    dc: f64,
    /// The last input and output of the DC filter, for both channels
    dc_l: [f64; 2],
    dc_r: [f64; 2],
}

fn tempo(bpm: f64) -> f64 {
    if bpm.is_finite() && bpm > 0.0 {
        bpm
    } else {
        120.0
    }
}

impl Ukko {
    /// A free voice, or the one that is missed least
    fn allocate(&mut self) -> usize {
        if let Some(free) = self.voices.iter().position(|voice| !voice.active) {
            return free;
        }
        // Every voice is in use. Take the one that has faded furthest.
        let mut found: Option<usize> = None;
        for (i, voice) in self.voices.iter().enumerate() {
            if voice.dying && found.is_none_or(|best| voice.out < self.voices[best].out) {
                found = Some(i);
            }
        }
        let found = found.unwrap_or_else(|| {
            let mut oldest = 0;
            for (i, voice) in self.voices.iter().enumerate() {
                if voice.order < self.voices[oldest].order {
                    oldest = i;
                }
            }
            oldest
        });
        self.voices[found].active = false;
        if self.mono == Some(found) {
            self.mono = None;
        }
        found
    }

    fn start(&mut self, at: usize, note: &Note) {
        self.order += 1;
        let voice = &mut self.voices[at];
        let sounding = voice.active;
        if !sounding {
            voice.reset();
        }
        voice.active = true;
        voice.gate = true;
        voice.id = note.id;
        voice.end = note.end;
        voice.target = note.pitch;
        voice.velocity = 0.2 + 0.8 * clamp01(note.velocity);
        voice.touch = clamp01(note.velocity);
        voice.beat = note.beat.unwrap_or(0.0);
        voice.time = 0.0;
        voice.order = self.order;
        // A sounding voice glides from where it is, a new one from the pitch of the note before.
        match note.slide_from {
            None => voice.pitch = note.pitch,
            Some(pitch) if !sounding => voice.pitch = pitch,
            Some(_) => {}
        }
        voice.amp.trigger();
        voice.modulation.trigger();
        if self.shared.target[L1_RETRIG] == 0.0 {
            voice.lfo1 = self.shared.free1;
        } else {
            voice.lfo1.restart(LFO1_SEED);
        }
        if self.shared.target[L2_RETRIG] == 0.0 {
            voice.lfo2 = self.shared.free2;
        } else {
            voice.lfo2.restart(LFO2_SEED);
        }
        self.resting = false;
        self.cut = false;
    }

    fn strike(&mut self, note: &Note) {
        let mode = self.shared.target[MODE];
        if mode != MODE_POLY {
            if let Some(at) = self.mono {
                let voice = &mut self.voices[at];
                if voice.active && !voice.dying {
                    // Legato: the sounding note takes the new pitch without a new attack.
                    if mode == MODE_LEGATO && voice.gate && note.slide_from.is_some() {
                        voice.id = note.id;
                        voice.target = note.pitch;
                        voice.end = note.end;
                        voice.touch = clamp01(note.velocity);
                        if let Some(beat) = note.beat {
                            voice.beat = beat;
                        }
                    } else {
                        self.start(at, note);
                    }
                    return;
                }
            }
            let at = self.allocate();
            self.mono = Some(at);
            self.start(at, note);
            return;
        }
        let playing = |voice: &&mut Voice| voice.active && !voice.dying;
        if self.voices.iter_mut().filter(playing).count() >= POLYPHONY {
            // Released voices go first.
            let oldest = self
                .voices
                .iter_mut()
                .filter(playing)
                .min_by_key(|voice| (voice.gate, voice.order));
            if let Some(voice) = oldest {
                voice.dying = true;
            }
        }
        let at = self.allocate();
        self.start(at, note);
    }

    fn chunk(&mut self, left: &mut [f32], right: &mut [f32]) {
        let count = left.len();
        let samples = count as f64;
        let snap = self.settle;
        self.settle = false;
        let steady_wanted = self.shared.target[F_MODE] == FILTER_STEADY;
        if snap {
            self.shared.steady = steady_wanted;
            self.mode_fade = 1.0;
        }
        let shared = &mut self.shared;
        shared.prepare(count, snap);
        let rate = shared.rate;
        let steady = shared.steady;
        shared.bus_l.fill(0.0);
        shared.bus_r.fill(0.0);
        shared.bus_sub.fill(0.0);
        shared.lowest = 0.0;
        let mut live = false;
        for (i, voice) in self.voices.iter_mut().enumerate() {
            if !voice.active {
                continue;
            }
            shared.render_voice(voice, count);
            if voice.active {
                live = true;
            } else if self.mono == Some(i) {
                self.mono = None;
            }
        }
        let switching = samples / rate / SWITCH_SECONDS;
        let killing = samples / rate / KILL_SECONDS;

        self.distort(count, snap, switching);
        if steady {
            self.join(count);
        }
        let ringing = self.reverberate(count, snap, killing);

        // A change of the behavior of the filter closes the output for a moment.
        let fade = self.mode_fade;
        if steady != steady_wanted {
            self.mode_fade = (fade - switching).max(0.0);
            if self.mode_fade == 0.0 {
                self.change_mode(!steady);
            }
        } else if fade < 1.0 {
            self.mode_fade = (fade + switching).min(1.0);
        }
        let shared = &self.shared;
        let volume_end = pow(10.0, shared.value[VOLUME] / 20.0);
        let open = (live || ringing) && !self.cut;
        let (volume_from, gate_end) = if snap {
            (volume_end, 1.0)
        } else {
            let wanted = if open { 1.0 } else { 0.0 };
            (
                self.volume * self.gate,
                approach(self.gate, wanted, killing),
            )
        };
        let mut volume = volume_from;
        self.volume = volume_end;
        self.gate = gate_end;
        let d_volume = (volume_end * gate_end - volume) / samples;
        let fading = fade < 1.0 || self.mode_fade < 1.0;
        let level = |last: &mut [f64; 2], x: f64, dc: f64| {
            let y = x - last[0] + dc * last[1];
            *last = [x, y];
            y
        };
        for i in 0..count {
            let l = level(&mut self.dc_l, shared.bus_l[i], self.dc);
            let r = level(&mut self.dc_r, shared.bus_r[i], self.dc);
            left[i] = clip(l * volume) as f32;
            right[i] = clip(r * volume) as f32;
            if fading {
                let part = fade + ((self.mode_fade - fade) * i as f64) / samples;
                left[i] = (f64::from(left[i]) * part) as f32;
                right[i] = (f64::from(right[i]) * part) as f32;
            }
            volume += d_volume;
        }
        if !live && gate_end == 0.0 {
            self.rest();
        }
    }

    /// The distortion fades in and out around a bypass and around a change of curve.
    fn distort(&mut self, count: usize, snap: bool, switching: f64) {
        let shared = &mut self.shared;
        let chosen = shared.target[D_CURVE];
        if snap {
            self.curve = chosen;
        }
        let wanted = if shared.target[D_AMOUNT] > 0.0 && self.curve == chosen {
            1.0
        } else {
            0.0
        };
        let mix_from = if snap { wanted } else { self.drive_mix };
        let mix_to = approach(mix_from, wanted, switching);
        let curve = Curve::of(self.curve);
        let (gain, trim) = curve.gains(shared.value[D_AMOUNT]);
        if mix_from > 0.0 || mix_to > 0.0 {
            let (gain_from, trim_from) = if snap || !self.shaper_l.dirty {
                (gain, trim)
            } else {
                (self.drive_gain, self.drive_trim)
            };
            let line = |from, to| Line { from, to };
            let gain = line(gain_from, gain);
            let trim = line(trim_from, trim);
            let mix = line(mix_from, mix_to);
            self.shaper_l
                .process(&mut shared.bus_l[..count], curve, gain, trim, mix);
            self.shaper_r
                .process(&mut shared.bus_r[..count], curve, gain, trim, mix);
        } else {
            if self.shaper_l.dirty {
                self.shaper_l.reset();
                self.shaper_r.reset();
            }
            self.curve = chosen;
        }
        self.drive_mix = mix_to;
        self.drive_gain = gain;
        self.drive_trim = trim;
    }

    /// Add the reverb and say whether its tail can still be heard.
    fn reverberate(&mut self, count: usize, snap: bool, killing: f64) -> bool {
        let shared = &mut self.shared;
        let mut ringing = false;
        let mix = shared.value[SPACE_MIX];
        let from = if snap { mix } else { self.space_mix } * self.space_fade;
        if self.space_cut {
            self.space_fade = (self.space_fade - killing).max(0.0);
        }
        self.space_mix = mix;
        let to = mix * self.space_fade;
        if from > 0.0 || to > 0.0 {
            self.space.decay(space_seconds(shared.value[SPACE_SIZE]));
            let (left, right) = (&mut shared.bus_l[..count], &mut shared.bus_r[..count]);
            let peak = self.space.process(left, right, from, to);
            self.tail = if peak > 1e-5 {
                0.0
            } else {
                self.tail + count as f64
            };
            ringing = self.tail < 0.25 * shared.rate;
        } else {
            self.space.clear();
        }
        if self.space_cut && self.space_fade == 0.0 {
            self.space.clear();
            self.space_cut = false;
            self.space_fade = 1.0;
            ringing = false;
        }
        ringing
    }

    /// Take the lows out of the movement and put the sub in their place.
    fn join(&mut self, count: usize) {
        let shared = &mut self.shared;
        // As the sub is turned down, the lows of the oscillators come back in its place.
        let share = clamp01(shared.next_sub / (0.3 * SUB_GAIN));
        let step = (STEADY_SPLIT * shared.lowest * share).max(10.0 / shared.rate);
        if shared.lowest > 0.0 {
            self.corner = tan(PI * step.min(0.45));
        }
        self.split_l
            .process(&mut shared.bus_l[..count], self.corner);
        self.split_r
            .process(&mut shared.bus_r[..count], self.corner);
        for i in 0..count {
            shared.bus_l[i] += shared.bus_sub[i];
            shared.bus_r[i] += shared.bus_sub[i];
        }
    }

    fn change_mode(&mut self, steady: bool) {
        self.shared.steady = steady;
        self.split_l.reset();
        self.split_r.reset();
        for voice in &mut self.voices {
            voice.left.ring = 0.0;
            voice.right.ring = 0.0;
        }
    }

    fn rest(&mut self) {
        self.resting = true;
        self.settle = true;
        self.shaper_l.reset();
        self.shaper_r.reset();
        self.split_l.reset();
        self.split_r.reset();
        self.space.clear();
        self.space_cut = false;
        self.space_fade = 1.0;
        self.tail = 0.0;
        self.dc_l = [0.0; 2];
        self.dc_r = [0.0; 2];
    }
}

impl Instrument for Ukko {
    const PARAMS: &'static [Param] = &PARAMS;
    const PROGRAMS: &'static [Program] = PROGRAMS;

    fn prepare() {
        tables();
    }

    fn new(rate: f64, bpm: f64) -> Self {
        let initial = std::array::from_fn(|i| PARAMS[i].initial);
        let mut free1 = Lfo::new();
        let mut free2 = Lfo::new();
        free1.restart(LFO1_SEED);
        free2.restart(LFO2_SEED);
        Self {
            shared: Shared {
                rate,
                bpm: tempo(bpm),
                tables: tables(),
                target: initial,
                value: initial,
                a: Bank::new(),
                b: Bank::new(),
                sub: 0.0,
                next_sub: 0.0,
                sub_tune: 0.5,
                wide: false,
                spread: 0.0,
                filter: Shape::default(),
                cutoff_base: 0.0,
                max_hz: (0.45 * rate).min(20_000.0),
                amp_steps: Steps::default(),
                mod_steps: Steps::default(),
                free1,
                free2,
                lfo1_rate: 1.0,
                lfo2_rate: 1.0,
                ramp_seconds: 1.0,
                ramp_power: 1.0,
                glide: 1.0,
                gain_slew: 1.0,
                position_slew: 1.0,
                cutoff_slew: 1.0,
                steady: false,
                lowest: 0.0,
                swing_up: 0.0,
                swing_down: 0.0,
                mix_l: [0.0; CHUNK],
                mix_r: [0.0; CHUNK],
                bus_l: [0.0; CHUNK],
                bus_r: [0.0; CHUNK],
                bus_sub: [0.0; CHUNK],
            },
            queue: VecDeque::with_capacity(MAX_QUEUE),
            voices: std::array::from_fn(|number| Voice::new(number as u32)),
            mono: None,
            order: 0,
            resting: true,
            settle: true,
            mode_fade: 1.0,
            split_l: Split::default(),
            split_r: Split::default(),
            corner: 0.0,
            shaper_l: Shaper::new(),
            shaper_r: Shaper::new(),
            curve: 0.0,
            drive_mix: 0.0,
            drive_gain: 1.0,
            drive_trim: 1.0,
            space: Space::new(rate),
            space_mix: 0.0,
            tail: 0.0,
            space_fade: 1.0,
            space_cut: false,
            volume: 1.0,
            gate: 0.0,
            cut: false,
            dc: 1.0 - (2.0 * PI * 10.0) / rate,
            dc_l: [0.0; 2],
            dc_r: [0.0; 2],
        }
    }

    fn set_param(&mut self, index: usize, value: f64) {
        let Some(param) = PARAMS.get(index) else {
            return;
        };
        if !value.is_finite() {
            return;
        }
        let limited = value.clamp(param.min, param.max);
        self.shared.target[index] = if param.options.is_empty() {
            limited
        } else {
            aeon_dsp::math::js_round(limited)
        };
    }

    fn set_bpm(&mut self, bpm: f64) {
        self.shared.bpm = tempo(bpm);
    }

    fn add(&mut self, note: Note) {
        if self.queue.len() >= MAX_QUEUE || note.start.is_nan() {
            return;
        }
        let at = self.queue.partition_point(|next| next.start <= note.start);
        self.queue.insert(at, note);
    }

    fn release(&mut self, id: u32, at: f64) {
        for voice in &mut self.voices {
            if voice.active && voice.gate && voice.id == id {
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

    fn silence(&mut self) {
        self.queue.clear();
        self.mono = None;
        for voice in &mut self.voices {
            if voice.active {
                voice.dying = true;
            }
        }
        if self.space.dirty {
            self.space_cut = true;
        }
        self.cut = true;
    }

    fn render(&mut self, left: &mut [f32], right: &mut [f32], time: f64) {
        let rate = self.shared.rate;
        let length = left.len().min(right.len());
        let next = |queue: &VecDeque<Note>| queue.front().map(|note| note.start);
        let sounds = next(&self.queue).is_some_and(|at| at <= time + length as f64 / rate);
        if self.resting && !sounds {
            left.fill(0.0);
            right.fill(0.0);
            return;
        }
        let mut i = 0;
        while i < length {
            // Half a sample of tolerance keeps rounding from moving an onset.
            let now = time + (i as f64 + 0.5) / rate;
            while next(&self.queue).is_some_and(|at| at <= now) {
                if let Some(note) = self.queue.pop_front() {
                    self.strike(&note);
                }
            }
            let mut count = CHUNK.min(length - i);
            // A chunk ends where the next note starts or a sounding one ends.
            let mut until = |at: f64| {
                let samples = ((at - time) * rate - 0.5).ceil() - i as f64;
                if samples < count as f64 {
                    count = samples.max(1.0) as usize;
                }
            };
            if let Some(at) = next(&self.queue) {
                until(at);
            }
            for voice in &mut self.voices {
                if !voice.active || !voice.gate {
                    continue;
                }
                if voice.end <= now {
                    voice.gate = false;
                    voice.amp.release();
                    voice.modulation.release();
                } else {
                    until(voice.end);
                }
            }
            self.chunk(&mut left[i..i + count], &mut right[i..i + count]);
            i += count;
        }
    }

    fn finished(&self) -> bool {
        self.resting && self.queue.is_empty()
    }

    fn sounding(&self) -> usize {
        let plays = |voice: &&Voice| voice.active && !voice.dying;
        self.voices.iter().filter(plays).count()
    }
}
