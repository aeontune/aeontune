//! The keys of Louhi and what they share

use crate::curves::*;
use crate::sine::{Table, add_sine, sine, table};
use crate::speaker::{Speaker, TAIL_SECONDS, Turn};
use crate::spec::*;
use crate::voice::{BARS, DRAWBARS, STRIKE_BARS, Voice};
use aeon_dsp::math::{exp, js_round, pow, sin, xorshift};
use aeon_dsp::{Instrument, Note, Param, Program};
use std::collections::VecDeque;
use std::f64::consts::{LN_10, PI};

/// Keys that sound at once before the oldest one gives way
pub const MAX_VOICES: usize = 16;
/// A voice that gave way fades in a slot of its own.
const SLOTS: usize = MAX_VOICES + 8;
/// Samples between two looks at the controls
const STEP: usize = 8;
const MAX_QUEUE: usize = 4096;
/// A knob passes two of these in a row, so that its start has no corner that a pure tone shows.
pub const SMOOTHING_SECONDS: f64 = 0.01;
/// The fade of a contact, which every start has and a note that gives way
const CONTACT_SECONDS: f64 = 0.001;
const GIVE_SECONDS: f64 = 0.005;
const CUT_SECONDS: f64 = 0.004;
/// The end of a note is the start of the next, give or take a rounding.
const SLIDE_GRACE_SECONDS: f64 = 0.002;
/// Tones outside these pitches, B0 and A#8, sound an octave nearer, as on the old organs. Below is
/// only rumble, which takes the room of the bass that can be heard, and above only whistle.
const LOWEST_TONE: usize = 23;
const HIGHEST_TONE: usize = 118;
const HIGHEST_PITCH: f64 = 127.0;
/// Overtones of the percussion with its own tone as the first
const OVERTONES: usize = 10;
/// The overtones fall faster than the tone, each by this share more
const OVERTONE_HASTE: f64 = 0.1;
const CLICK_SECONDS: f64 = 0.006;
/// One drawbar at its top, which leaves the amplifier room for chords on many of them
const BAR_LEVEL: f64 = 0.12;
const QUIET: f64 = 1e-6;

/// What all keys have in common, worked out again only while a control moves
#[derive(Default)]
struct Pace {
    let_go: f64,
    swell: f64,
    hold: f64,
    fade: f64,
    level_near: f64,
    click_gain: f64,
    click_share: f64,
    click_fall: f64,
    strike_fall: f64,
    corner: f64,
    sweep_fall: f64,
    push: f64,
}

/// Everything but the keys themselves
struct Shared {
    rate: f64,
    sines: &'static Table,
    target: [f64; COUNT],
    /// Halfway to the target, and then the value that sounds
    halfway: [f64; COUNT],
    smooth: [f64; COUNT],
    sounding: usize,
    /// Samples since the last voice ended
    quiet: f64,
    /// Samples since the wheels began to turn, with the first key after silence
    turned: f64,
    /// What is left of the percussion that all keys share when only the first note strikes it
    shared: f64,
    bus: [f64; STEP],
    bars: [f64; BARS],
    bar_steps: [f64; BARS],
    overtones: [f64; OVERTONES],
    /// What all keys together ask of each wheel, at the start and at the end of a block
    wheel_from: [f64; 128],
    wheel_to: [f64; 128],
    wheel_turns: [f64; 128],
    pace: Pace,
    /// A knob is on its way, or everything has to be worked out for the first time
    moving: bool,
    strike_gain: f64,
}

/// Louhi for one track
pub struct Louhi {
    shared: Shared,
    speaker: Speaker,
    queue: VecDeque<Note>,
    voices: [Voice; SLOTS],
    born: u64,
    rested: bool,
    cut_samples: usize,
}

/// The level of each overtone of the percussion, from a pure tone to a strike that is all
/// overtones. At the upper end a fifth that is held can stay even while only its overtones strike.
fn colour(strike: f64) -> [f64; OVERTONES] {
    let mut overtones = [0.0; OVERTONES];
    overtones[0] = (1.0 - strike) * (1.0 - strike);
    let fall = 0.15 + 0.75 * strike;
    let mut next = pow((2.0 * strike).min(1.0), 1.5);
    for (k, overtone) in overtones.iter_mut().enumerate().skip(1) {
        *overtone = if k == OVERTONES - 1 { 0.5 * next } else { next };
        next *= fall;
    }
    overtones
}

impl Shared {
    fn strike_volume(&self) -> f64 {
        1.5 * (self.smooth[PERCUSSION] * self.smooth[PERCUSSION])
    }

    /// Put every control where it was turned, while nothing sounds.
    fn settle(&mut self) {
        self.halfway = self.target;
        self.smooth = self.target;
        self.moving = true;
        self.bars = std::array::from_fn(|bar| bar_gain(self.target[DRAWBARS[bar].param]));
        self.strike_gain = self.strike_volume();
    }

    /// Move the controls for a block. True while one of them is on its way.
    fn smooth(&mut self, length: f64) -> bool {
        let near = 1.0 - exp(-length / (SMOOTHING_SECONDS * self.rate));
        let mut moving = self.moving;
        self.moving = false;
        for (i, param) in PARAMS.iter().enumerate() {
            let aim = self.target[i];
            if self.smooth[i] == aim && self.halfway[i] == aim {
                continue;
            }
            moving = true;
            let middle = self.halfway[i] + near * (aim - self.halfway[i]);
            let next = self.smooth[i] + near * (middle - self.smooth[i]);
            // Arriving ends the work that a turned knob makes.
            let arrived = (aim - middle).abs() < 1e-7 && (aim - next).abs() < 1e-7;
            if !param.options.is_empty() || arrived {
                self.halfway[i] = aim;
                self.smooth[i] = aim;
            } else {
                self.halfway[i] = middle;
                self.smooth[i] = next;
                self.moving = true;
            }
        }
        moving
    }

    fn turn_pace(&mut self) {
        let Self {
            smooth, rate, pace, ..
        } = self;
        let rate = *rate;
        pace.let_go = exp(-LN_10 / (release_seconds(smooth[RELEASE]) * rate));
        pace.swell = 1.0 / (attack_seconds(smooth[ATTACK]) * rate).max(1.0);
        pace.hold = smooth[HOLD];
        pace.fade = exp(-LN_10 / (fade_seconds(smooth[FADE]) * rate));
        pace.level_near = 1.0 - exp(-1.0 / (0.006 * rate));
        pace.click_gain = 0.9 * pow(smooth[CLICK], 1.5);
        pace.click_share = 2.0 * sin((PI * click_hz(smooth[CLICK_TONE]).min(rate / 7.0)) / rate);
        pace.click_fall = LN_10 / (CLICK_SECONDS * rate);
        pace.strike_fall = LN_10 / (strike_seconds(smooth[PERCUSSION_DECAY]) * rate);
        pace.corner = cutoff_hz(smooth[CUTOFF]) / rate;
        pace.sweep_fall = LN_10 / (sweep_seconds(smooth[ENV_DECAY]) * rate);
        pace.push = gain(DRIVE_DECIBELS * smooth[DRIVE]);
        self.overtones = colour(smooth[STRIKE]);
    }

    /// Add a key to the bus.
    fn play(&mut self, voice: &mut Voice, length: usize, strike_from: f64, strike_fall: f64) {
        let Self {
            rate,
            sines,
            smooth,
            bars,
            bar_steps,
            bus,
            turned,
            strike_gain,
            ..
        } = self;
        let (rate, turned, strike_gain) = (*rate, *turned, *strike_gain);
        let frames = length as f64;
        let Pace {
            swell,
            hold,
            fade,
            level_near,
            click_gain,
            click_share,
            click_fall,
            ..
        } = self.pace;
        let contact_step = 1.0 / (CONTACT_SECONDS * rate).max(1.0);
        let give_step = 1.0 / (GIVE_SECONDS * rate);
        let let_go = if voice.giving { 0.0 } else { self.pace.let_go };

        if !voice.held {
            voice.released += frames;
        }

        // The percussion, whose overtones each have a fall of their own
        let (mono, strike_bar) = (voice.mono, voice.strike_bar);
        let strike_to = voice.strike * strike_fall;
        let struck = strike_gain + strike_from > 0.0 && voice.strike > 1e-5;
        let base = if mono {
            voice.harmonics[strike_bar] * (hertz(voice.pitch - 12.0) / rate)
        } else {
            voice.turns[strike_bar]
        };
        // The gain of each overtone at the start of the block, and its step
        let mut from = [0.0; OVERTONES];
        let mut steps = [0.0; OVERTONES];
        let mut partials = 0;
        if struck {
            let overtones = if voice.brighter == 0.0 {
                self.overtones
            } else {
                colour((smooth[STRIKE] + voice.brighter).clamp(0.0, 1.0))
            };
            // Each overtone falls by a share more than the one below it.
            let mut share = voice.strike;
            let mut share_to = strike_to;
            let more = pow(share, OVERTONE_HASTE);
            let more_to = pow(share_to, OVERTONE_HASTE);
            for k in 0..OVERTONES {
                if base * (k + 1) as f64 >= 0.42 {
                    break;
                }
                let start = strike_from * overtones[k] * share;
                // The higher ones fall faster, so none behind one that has faded is left.
                if k > 0 && start < 1e-5 && voice.contact > 0.0 && voice.strike < 0.5 {
                    break;
                }
                from[k] = start;
                steps[k] = (strike_gain * overtones[k] * share_to - start) / frames;
                share *= more;
                share_to *= more_to;
                partials = k + 1;
            }
        }

        let mut bars_now = *bars;
        let contact_from = voice.contact;
        let held_from = contact_from * voice.tone * voice.level;
        let mut turns = hertz(voice.pitch - 12.0) / rate;
        let sliding = voice.glide < 1.0;
        for (i, sample) in bus[..length].iter_mut().enumerate() {
            if voice.held && voice.rising {
                voice.contact += contact_step;
                if voice.contact >= 1.0 {
                    voice.contact = 1.0;
                    voice.rising = false;
                }
            } else if voice.giving {
                voice.contact = (voice.contact - give_step).max(0.0);
            } else if !voice.held {
                voice.contact *= let_go;
            }
            if voice.swelling {
                voice.tone += swell;
                if voice.tone >= 1.0 {
                    voice.tone = 1.0;
                    voice.swelling = false;
                }
            } else {
                voice.tone = hold + (voice.tone - hold) * fade;
            }
            voice.level += level_near * (voice.level_aim - voice.level);

            if sliding {
                voice.pitch += voice.glide * (voice.aim - voice.pitch);
                turns = hertz(voice.pitch - 12.0) / rate;
            }
            let (mut held, mut even, mut hit) = (0.0, 0.0, 0.0);
            if mono {
                voice.phase += turns;
                // A tone that fell an octave or two can turn a whole number of times only in
                // several turns.
                if voice.phase >= 8.0 {
                    voice.phase -= 8.0;
                }
                for (bar, now) in bars_now.iter_mut().enumerate() {
                    *now += bar_steps[bar];
                    if *now <= 0.0 {
                        continue;
                    }
                    let tone = *now * sine(sines, voice.harmonics[bar] * voice.phase);
                    // The two lowest tones follow no velocity: the floor of a bass stays even.
                    if DRAWBARS[bar].harmonic <= 2.0 {
                        even += tone;
                    } else {
                        held += tone;
                    }
                }
                let root = voice.harmonics[strike_bar] * voice.phase;
                for k in 0..partials {
                    hit +=
                        (from[k] + (i + 1) as f64 * steps[k]) * sine(sines, (k + 1) as f64 * root);
                }
            }
            let mut sound = voice.contact
                * ((held * voice.level + even) * voice.tone + hit * voice.strike_level);

            if voice.click_age < f64::INFINITY {
                voice.seed = xorshift(voice.seed);
                let noise = f64::from(voice.seed as u32) / f64::from(0x8000_0000_u32) - 1.0;
                voice.low += click_share * voice.band;
                voice.band += click_share * (noise - voice.low - 0.8 * voice.band);
                let envelope = exp(-click_fall * voice.click_age);
                voice.click_age += 1.0;
                sound += 2.5 * click_gain * voice.click_level * envelope * voice.band;
                if envelope < 1e-4 {
                    voice.click_age = f64::INFINITY;
                }
            }
            *sample += BAR_LEVEL * sound;
        }
        if !mono {
            // The sines of a key in Poly are added for the whole block.
            let held_to = voice.contact * voice.tone * voice.level;
            for (bar, &wheel) in voice.wheels.iter().enumerate() {
                self.wheel_from[wheel] += BAR_LEVEL * bars[bar] * held_from;
                self.wheel_to[wheel] +=
                    BAR_LEVEL * (bars[bar] + frames * bar_steps[bar]).max(0.0) * held_to;
            }
            let loud = BAR_LEVEL * voice.strike_level;
            for k in 0..partials {
                let to = loud * voice.contact * (from[k] + frames * steps[k]);
                add_sine(
                    sines,
                    &mut bus[..length],
                    base * (k + 1) as f64,
                    turned + 2.0,
                    loud * contact_from * from[k],
                    to,
                );
            }
        }
        voice.strike = strike_to;
        if !voice.held && voice.contact < 1e-5 && voice.click_age == f64::INFINITY {
            voice.active = false;
            self.sounding -= 1;
        }
    }
}

impl Louhi {
    fn reset(&mut self) {
        for voice in &mut self.voices {
            voice.active = false;
            voice.held = false;
        }
        self.shared.sounding = 0;
        self.shared.shared = 0.0;
        self.speaker.reset();
        self.rested = true;
    }

    /// A slot for a new note. When every key is taken the oldest gives way.
    fn slot(&mut self) -> usize {
        let mut playing = 0;
        let mut oldest: Option<usize> = None;
        for (index, voice) in self.voices.iter().enumerate() {
            if !voice.active || voice.giving {
                continue;
            }
            playing += 1;
            // A key that is up goes before one that is down.
            if oldest.is_none_or(|oldest| {
                let oldest = &self.voices[oldest];
                (oldest.held && !voice.held)
                    || (oldest.held == voice.held && voice.born < oldest.born)
            }) {
                oldest = Some(index);
            }
        }
        if let Some(oldest) = oldest
            && playing >= MAX_VOICES
        {
            self.voices[oldest].give();
        }
        self.voices
            .iter()
            .position(|voice| !voice.active)
            .unwrap_or_else(|| {
                (0..SLOTS).fold(0, |a, b| {
                    let (one, other) = (&self.voices[a], &self.voices[b]);
                    if other.giving && other.contact < one.contact {
                        b
                    } else {
                        a
                    }
                })
            })
    }

    fn strike(&mut self, note: Note) {
        if self.rested {
            self.rested = false;
            self.shared.settle();
            self.speaker.settle(&self.shared.target);
        }
        let Shared { rate, target, .. } = self.shared;
        let force = note.velocity.clamp(0.0, 1.0) - PLAIN_VELOCITY;
        let level = gain(VELOCITY_DECIBELS * target[VELOCITY_LEVEL] * force);
        let strike_level = gain(VELOCITY_DECIBELS * target[VELOCITY_PERCUSSION] * force);
        let mono = target[MODE] == 1.0;
        // The wheels have the pitches of the keys and none between them.
        let key = note.pitch.clamp(0.0, HIGHEST_PITCH);
        let pitch = if mono { key } else { js_round(key) };
        if mono {
            let grace = SLIDE_GRACE_SECONDS * rate;
            let before = self.voices.iter_mut().find(|voice| {
                voice.active
                    && voice.mono
                    && !voice.giving
                    && (voice.held || voice.released <= grace)
            });
            if let Some(before) = before
                && note.slide_from.is_some()
            {
                before.id = note.id;
                before.aim = pitch;
                before.glide = 1.0 - exp(-3.0 / (slide_seconds(self.shared.smooth[SLIDE]) * rate));
                before.level_aim = level;
                before.end = note.end;
                before.held = true;
                before.rising = before.contact < 1.0;
                before.released = 0.0;
                return;
            }
            for voice in &mut self.voices {
                if voice.active {
                    voice.give();
                }
            }
        }
        // The first note strikes the percussion, and the others get what is left of it.
        let first = target[PERCUSSION_MODE] == 1.0;
        if !first || !self.voices.iter().any(|voice| voice.active && voice.held) {
            self.shared.shared = 1.0;
        }
        if self.shared.sounding == 0 {
            self.shared.turned = 0.0;
        }

        let slot = self.slot();
        let voice = &mut self.voices[slot];
        if !voice.active {
            self.shared.sounding += 1;
        }
        voice.id = note.id;
        voice.active = true;
        voice.held = true;
        voice.giving = false;
        voice.mono = mono;
        voice.born = self.born;
        self.born += 1;
        voice.end = note.end;
        voice.released = 0.0;
        voice.pitch = pitch;
        voice.aim = pitch;
        voice.glide = 1.0;
        voice.phase = 0.0;
        for (bar, drawbar) in DRAWBARS.iter().enumerate() {
            let mut octaves = 0.0;
            while pitch + drawbar.semitones + 12.0 * octaves < LOWEST_TONE as f64 {
                octaves += 1.0;
            }
            while pitch + drawbar.semitones + 12.0 * octaves > HIGHEST_TONE as f64 {
                octaves -= 1.0;
            }
            let tone = pitch + drawbar.semitones + 12.0 * octaves;
            voice.harmonics[bar] = drawbar.harmonic * pow(2.0, octaves);
            voice.wheels[bar] = tone as usize;
            voice.turns[bar] = hertz(tone) / rate;
        }
        voice.contact = 0.0;
        voice.rising = true;
        voice.tone = 0.0;
        voice.swelling = true;
        voice.strike = self.shared.shared;
        voice.strike_bar = STRIKE_BARS[target[HARMONIC] as usize];
        voice.level = level;
        voice.level_aim = level;
        voice.strike_level = strike_level;
        voice.brighter = target[VELOCITY_STRIKE] * force;
        voice.tick(strike_level);
        self.speaker
            .open(VELOCITY_OCTAVES * target[VELOCITY_FILTER] * force);
    }

    /// A few samples with the same controls
    fn block(&mut self, left: &mut [f32], right: &mut [f32]) {
        let length = left.len();
        let frames = length as f64;
        let shared = &mut self.shared;
        let moving = shared.smooth(frames);

        // A pure tone lets every step of its level be heard, so the gains move with each sample.
        for (bar, drawbar) in DRAWBARS.iter().enumerate() {
            shared.bar_steps[bar] = if moving {
                (bar_gain(shared.smooth[drawbar.param]) - shared.bars[bar]) / frames
            } else {
                0.0
            };
        }
        let strike_from = shared.strike_gain;
        shared.strike_gain = shared.strike_volume();

        if moving {
            shared.turn_pace();
        }
        let strike_fall = exp(-shared.pace.strike_fall * frames);
        shared.shared *= strike_fall;

        shared.bus[..length].fill(0.0);
        for voice in &mut self.voices {
            if voice.active {
                shared.play(voice, length, strike_from, strike_fall);
            }
        }
        for wheel in LOWEST_TONE..=HIGHEST_TONE {
            let (from, to) = (shared.wheel_from[wheel], shared.wheel_to[wheel]);
            if from == 0.0 && to == 0.0 {
                continue;
            }
            add_sine(
                shared.sines,
                &mut shared.bus[..length],
                shared.wheel_turns[wheel],
                shared.turned + 2.0,
                from,
                to,
            );
            shared.wheel_from[wheel] = 0.0;
            shared.wheel_to[wheel] = 0.0;
        }
        for (bar, step) in shared.bars.iter_mut().zip(shared.bar_steps) {
            *bar += frames * step;
        }
        shared.turned += frames;
        shared.quiet = if shared.sounding > 0 {
            0.0
        } else {
            shared.quiet + frames
        };

        let turn = Turn {
            smooth: &shared.smooth,
            target: &shared.target,
            corner: shared.pace.corner,
            sweep_fall: shared.pace.sweep_fall,
            push: shared.pace.push,
        };
        let (loudest, faded) =
            self.speaker
                .speak(shared.sines, &turn, &shared.bus[..length], left, right);
        if faded || (shared.quiet > TAIL_SECONDS * shared.rate && loudest < QUIET) {
            self.reset();
        }
    }
}

impl Instrument for Louhi {
    const PARAMS: &'static [Param] = &PARAMS;
    const PROGRAMS: &'static [Program] = PROGRAMS;

    fn prepare() {
        table();
    }

    fn new(rate: f64, _bpm: f64) -> Self {
        let initial = std::array::from_fn(|i| PARAMS[i].initial);
        let cut_samples = js_round(CUT_SECONDS * rate).max(1.0) as usize;
        Self {
            shared: Shared {
                rate,
                sines: table(),
                target: initial,
                halfway: initial,
                smooth: initial,
                sounding: 0,
                quiet: 0.0,
                turned: 0.0,
                shared: 0.0,
                bus: [0.0; STEP],
                bars: [0.0; BARS],
                bar_steps: [0.0; BARS],
                overtones: [0.0; OVERTONES],
                wheel_from: [0.0; 128],
                wheel_to: [0.0; 128],
                wheel_turns: std::array::from_fn(|pitch| hertz(pitch as f64) / rate),
                pace: Pace::default(),
                moving: true,
                strike_gain: 0.0,
            },
            speaker: Speaker::new(rate, cut_samples),
            queue: VecDeque::with_capacity(MAX_QUEUE),
            voices: std::array::from_fn(|_| Voice::new()),
            born: 0,
            rested: true,
            cut_samples,
        }
    }

    fn set_param(&mut self, index: usize, value: f64) {
        if let Some(param) = PARAMS.get(index)
            && value.is_finite()
        {
            self.shared.target[index] = param.limit(value);
        }
    }

    /// Nothing in Louhi follows the tempo.
    fn set_bpm(&mut self, _bpm: f64) {}

    fn add(&mut self, note: Note) {
        let Note {
            start,
            end,
            pitch,
            velocity,
            ..
        } = note;
        let known = start.is_finite() && !end.is_nan() && pitch.is_finite();
        if self.queue.len() >= MAX_QUEUE || !known || !velocity.is_finite() {
            return;
        }
        let at = self.queue.partition_point(|next| next.start <= start);
        self.queue.insert(at, note);
    }

    fn release(&mut self, id: u32, at: f64) {
        for voice in &mut self.voices {
            if voice.active && voice.held && voice.id == id {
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
        if !self.rested && self.speaker.cut == 0 {
            self.speaker.cut = self.cut_samples;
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
            let mut length = (STEP - position % STEP).min(frames - position);
            if self.speaker.cut > 0 {
                length = length.min(self.speaker.cut);
            } else {
                let now = position as f64;
                let due = |seconds: f64| (seconds * rate - origin).ceil();
                // Ends come first, so that a key which is struck again at the same moment strikes
                // anew.
                for voice in &mut self.voices {
                    if voice.active && voice.held && due(voice.end) <= now {
                        voice.held = false;
                        voice.released = 0.0;
                    }
                }
                while let Some(&note) = self.queue.front()
                    && due(note.start) <= now
                {
                    self.queue.pop_front();
                    self.strike(note);
                }
                let mut next = f64::INFINITY;
                if let Some(note) = self.queue.front() {
                    next = due(note.start);
                }
                for voice in &self.voices {
                    if voice.active && voice.held {
                        next = next.min(due(voice.end));
                    }
                }
                if next > now && next - now < length as f64 {
                    length = (next - now) as usize;
                }
            }
            let span = position..position + length;
            if self.rested {
                left[span.clone()].fill(0.0);
                right[span].fill(0.0);
            } else {
                self.block(&mut left[span.clone()], &mut right[span]);
            }
            position += length;
        }
    }

    fn finished(&self) -> bool {
        self.rested && self.queue.is_empty()
    }

    fn sounding(&self) -> usize {
        if self.speaker.cut > 0 {
            return 0;
        }
        let sounds = |voice: &&Voice| voice.active && !voice.giving;
        self.voices.iter().filter(sounds).count()
    }
}
