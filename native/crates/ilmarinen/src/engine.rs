//! The notes, the two takes that play them and the mix of both

use crate::curves::*;
use crate::spec::*;
use crate::string::Pluck;
use crate::take::{CHUNK, STRING_LEVEL, Settings, Take};
use aeon_dsp::math::{cos, exp, js_round, log10, pow, sin, tanh};
use aeon_dsp::shape::tempo;
use aeon_dsp::{Instrument, Note, Param, Program};
use std::collections::VecDeque;
use std::f64::consts::{FRAC_1_SQRT_2, PI, SQRT_2, TAU};

const MAX_QUEUE: usize = 4096;
/// Notes to keep count of. Only scrapes can be more than the strings, and they share one pick.
const MAX_SOUNDING: usize = 64;
/// Seconds between the strings of a chord, as a pick crosses them
const STRUM_SECONDS: f64 = 0.002;
/// Seconds in which a note that ends falls by 10 dB behind the drive
const RELEASE_SECONDS: f64 = 0.02;
/// Seconds of the fade that `silence` starts
const CUT_SECONDS: f64 = 0.004;
const SMOOTHING_SECONDS: f64 = 0.01;
/// Decibels that a string sits over the knee of the drive at no drive at all. The decay of a
/// muted note and of a note that ends is worked out with it, so that both last as long behind the
/// drive as their controls say. Measured on renders.
const HEADROOM_DECIBELS: f64 = -20.0;
/// Seconds after its end that a note can still be slid from. The end of a note and the start of
/// the next are the same moment, and rounding may put either one a sample before the other.
const SLIDE_GRACE_SECONDS: f64 = 0.002;
/// Where the output starts to bend, so that a peak of an effect stays under full scale
const KNEE: f64 = 0.7;

/// The output as it is up to the knee, and rounded off towards full scale above it
fn ceiling(x: f64) -> f64 {
    if x > KNEE {
        KNEE + (1.0 - KNEE) * tanh((x - KNEE) / (1.0 - KNEE))
    } else if x < -KNEE {
        -KNEE - (1.0 - KNEE) * tanh((-x - KNEE) / (1.0 - KNEE))
    } else {
        x
    }
}

/// A note that sounds: its strings carry its tag
struct Sounding {
    tag: u64,
    id: u32,
    /// Seconds at which the note ends, and whether it is still held until then
    end: f64,
    held: bool,
    /// The sample at which the note was let go
    ended: u64,
    pitch: f64,
    /// Frequency of the note
    root: f64,
    scrape: bool,
    /// Played with the hand on the strings
    muted: bool,
}

/// Ilmarinen for one track, played by one or two takes
pub struct Ilmarinen {
    rate: f64,
    bpm: f64,
    values: [f64; COUNT],
    smooth: [f64; COUNT],
    queue: VecDeque<Note>,
    takes: [Take; 2],
    /// The second take is late by a line of this many samples.
    late: Box<[f64]>,
    late_at: usize,
    settings: Settings,
    /// The positions that the filters and the pick noise were last worked out for
    seen: [f64; COUNT],
    pick_seen: f64,
    /// Samples rendered. Blocks end on a grid of it, whatever sizes the caller asks for.
    clock: u64,
    sounding: Vec<Sounding>,
    serial: u64,
    /// The sample of the last pick, and how many strings were picked at that moment
    struck: Option<u64>,
    strummed: usize,
    cut: usize,
    cut_samples: usize,
    slew: f64,
    rested: bool,
}

impl Ilmarinen {
    fn asleep(&self) -> bool {
        self.takes.iter().all(|take| take.resting)
    }

    /// Decibels a second that the strings must fall to lose 10 dB behind the drive in `seconds`.
    /// The drive holds the level for as long as the string is over its knee, and a low note is
    /// over it by less, because the high-pass before the drive takes its fundamental.
    fn fall(&self, seconds: f64, hz: f64) -> f64 {
        let thin = tight_hz(self.values[TIGHT]) / hz;
        let thinned = 10.0 * log10(1.0 + thin * thin);
        let over = drive_decibels(self.values[DRIVE]) + HEADROOM_DECIBELS - thinned;
        (over.max(0.0) + 10.0) / seconds
    }

    fn sounds(&mut self, sounding: Sounding) {
        if self.sounding.len() == MAX_SOUNDING {
            self.sounding.remove(0);
        }
        self.sounding.push(sounding);
    }

    fn strike(&mut self, note: Note) {
        let values = self.values;
        let rate = self.rate;
        let mono = values[VOICES] == 0.0;
        let wide = values[WIDTH] > 0.0;
        let playing = if wide { 2 } else { 1 };
        let velocity = note.velocity.clamp(0.0, 1.0);
        let accented = velocity >= ACCENT_VELOCITY;
        let soft = velocity.min(ACCENT_VELOCITY) / ACCENT_VELOCITY;
        let accent = if accented {
            ACCENT_DECIBELS * values[ACCENT]
        } else {
            0.0
        };
        let level = gain(accent + VELOCITY_DECIBELS * values[VELOCITY] * (soft - 1.0));
        // A harder pick also drives the amplifier harder.
        let amp = STRING_LEVEL * (0.5 + 0.5 * velocity) * if accented { 1.4 } else { 1.0 };
        // Notes that have ended and whose strings have stopped are forgotten.
        let first = &self.takes[0];
        self.sounding
            .retain(|sounding| sounding.held || first.has(sounding.tag));
        self.serial += 1;
        let tag = self.serial;
        let mut sounding = Sounding {
            tag,
            id: note.id,
            end: note.end,
            held: true,
            ended: 0,
            pitch: note.pitch,
            root: 0.0,
            scrape: true,
            muted: false,
        };

        if note.pitch < LOWEST_PITCH {
            // A scrape: even keys run towards the bridge and rise, odd keys fall.
            if mono {
                for take in &mut self.takes {
                    take.choke(None);
                }
                self.sounding.clear();
            }
            let samples = (note.end - note.start).max(0.03) * rate;
            let rising = js_round(note.pitch) % 2.0 == 0.0;
            let strength = 5.0 * amp * (0.3 + 0.7 * values[PICK]);
            for take in &mut self.takes[..playing] {
                take.scrape(tag, samples, rising, strength, level);
            }
            self.sounds(sounding);
            return;
        }

        let pitch = note.pitch.clamp(LOWEST_PITCH, HIGHEST_PITCH);
        let root = 440.0 * pow(2.0, (pitch - 69.0) / 12.0);
        let clock = self.clock;
        let open = |last: &&mut Sounding| {
            !last.scrape
                && !last.muted
                && (last.held || (clock - last.ended) as f64 <= SLIDE_GRACE_SECONDS * rate)
        };
        if mono
            && note.slide_from.is_some()
            && let Some(last) = self.sounding.last_mut().filter(open)
        {
            // A slide or a bend: the strings that sound move to the new pitch, and no pick
            // strikes.
            let ratio = pow(2.0, (pitch - last.pitch) / 12.0);
            let slew = 1.0 - exp(-3.0 / (glide_seconds(values[GLIDE]) * rate));
            for take in &mut self.takes {
                take.glide(last.tag, ratio, slew);
                if !last.held {
                    take.decay(last.tag, sustain_decibels(values[SUSTAIN]));
                }
            }
            last.id = note.id;
            last.pitch = pitch;
            last.root = root;
            last.end = note.end;
            last.held = true;
            return;
        }

        let sixteenth = 15.0 / self.bpm;
        let limit = MUTE_STEPS[values[MUTE_MODE] as usize];
        // A note that is shorter than the Mute switch says is played with the hand on the
        // strings. In All that is every note, also a key that is held without an end.
        let muted = limit == f64::INFINITY || note.end - note.start < limit * sixteenth * 0.97;
        let tone = if muted {
            0.12 + 0.5 * values[MUTE_TONE]
        } else {
            1.0
        };
        let pick_hz = (pick_hz(values[PICK_TONE]) * tone).min(0.4 * rate);
        let slew = 1.0 - exp((-TAU * pick_hz) / rate);
        let (decay, treble) = if muted {
            (
                self.fall(mute_seconds(values[MUTE_TIME]), root),
                400.0 + 4000.0 * (1.0 - values[MUTE_TONE]),
            )
        } else {
            (
                sustain_decibels(values[SUSTAIN]),
                damp_decibels(values[DAMP]),
            )
        };
        let cents = if wide {
            DETUNE_CENTS * values[DETUNE]
        } else {
            0.0
        };
        let strum = js_round(STRUM_SECONDS * rate) as usize;
        let mut semitones = CHORD_SEMITONES[0];
        let mut wait = 0;
        let mut share = FRAC_1_SQRT_2;
        if mono {
            for take in &mut self.takes {
                take.choke(None);
            }
            self.sounding.clear();
            semitones = CHORD_SEMITONES[values[CHORD] as usize];
            // The strings of a chord share the level of one string.
            share = 1.0 / (semitones.len() as f64).sqrt();
        } else {
            // A string that is picked again starts anew, and a seventh note takes the oldest
            // string.
            if let Some(same) = self.sounding.iter().position(|other| other.pitch == pitch) {
                let same = self.sounding.remove(same);
                for take in &mut self.takes {
                    take.choke(Some(same.tag));
                }
            }
            if self.sounding.len() >= MAX_NOTES {
                let oldest = self.sounding.remove(0);
                for take in &mut self.takes {
                    take.choke(Some(oldest.tag));
                }
            }
            // Notes that start together are strummed: each string a moment after the one below.
            self.strummed = if self.struck == Some(clock) {
                self.strummed + 1
            } else {
                0
            };
            wait = self.strummed * strum;
        }
        self.struck = Some(clock);
        let pick = values[PICK];
        let click = 4.0 * (pick * pick) * amp * if muted { 0.7 } else { 1.0 };
        for (t, take) in self.takes[..playing].iter_mut().enumerate() {
            let offset = match (wide, t) {
                (false, _) => 0.0,
                (true, 0) => -cents / 2.0,
                (true, _) => cents / 2.0,
            };
            for (index, added) in semitones.iter().enumerate() {
                take.strike(Pluck {
                    tag,
                    hz: root * pow(2.0, (added + offset / 100.0) / 12.0),
                    amp: amp * share,
                    decay,
                    treble,
                    slew,
                    // The second take picks a little nearer to the neck.
                    position: 0.06 + 0.24 * values[PICK_POSITION] + 0.02 * t as f64,
                    wait: wait + index * strum,
                });
            }
            // The pick is heard once for a strum.
            if wait == 0 {
                take.pick(click, level);
            }
        }
        sounding.held = !muted;
        sounding.pitch = pitch;
        sounding.root = root;
        sounding.scrape = false;
        sounding.muted = muted;
        self.sounds(sounding);
    }

    /// Let go of a note by its place in the list.
    fn let_go(&mut self, index: usize) {
        let sounding = &mut self.sounding[index];
        sounding.held = false;
        sounding.ended = self.clock;
        let Sounding {
            tag, root, scrape, ..
        } = *sounding;
        if scrape {
            for take in &mut self.takes {
                take.end_scrape();
            }
            return;
        }
        let decay = self.fall(RELEASE_SECONDS, root);
        for take in &mut self.takes {
            take.decay(tag, decay);
        }
    }

    fn block(&mut self, left: &mut [f32], right: &mut [f32]) {
        let length = left.len();
        let Self {
            values,
            smooth,
            settings,
            takes,
            rate,
            ..
        } = self;
        let rate = *rate;
        if self.rested {
            *smooth = *values;
        } else {
            for (smooth, value) in smooth.iter_mut().zip(&*values) {
                *smooth += self.slew * (value - *smooth);
            }
        }
        self.rested = false;
        let moved = [TIGHT, LOW_CUT, VOICE, PRESENCE, TONE, CABINET]
            .iter()
            .any(|&id| (smooth[id] - self.seen[id]).abs() > 1e-4);
        if moved {
            self.seen = *smooth;
            settings.tight_hz = tight_hz(smooth[TIGHT]);
            settings.low_cut_hz = low_cut_hz(smooth[LOW_CUT]);
            settings.voice_hz = voice_hz(smooth[VOICE]);
            settings.presence = PRESENCE_DECIBELS * smooth[PRESENCE];
            settings.tone_hz = tone_hz(smooth[TONE]);
            settings.cabinet_hz = cabinet_hz(smooth[CABINET]);
            for take in &mut *takes {
                take.tune(settings);
            }
        }
        if (values[PICK_TONE] - self.pick_seen).abs() > 1e-4 {
            self.pick_seen = values[PICK_TONE];
            for take in &mut *takes {
                take.shape_click(1500.0 + 3500.0 * self.pick_seen);
            }
        }
        let drive = drive_decibels(smooth[DRIVE]);
        settings.first = gain(0.6 * drive);
        settings.second = gain(0.4 * drive);
        settings.flanger_place = values[FLANGER] as usize;
        settings.flanger.hz = flanger_hz(smooth[FLANGER_RATE]);
        settings.flanger.depth = smooth[FLANGER_DEPTH];
        settings.flanger.feedback = MAX_FLANGER_FEEDBACK * smooth[FLANGER_FEEDBACK];
        settings.flanger.mix = smooth[FLANGER_MIX];
        settings.wah_place = values[WAH] as usize;
        settings.wah.pedal = smooth[WAH_PEDAL];
        settings.wah.envelope = smooth[WAH_ENVELOPE];
        settings.wah.hz = wah_rate_hz(smooth[WAH_RATE]);
        settings.wah.sweep = smooth[WAH_SWEEP];
        settings.wah.q = 1.5 + 8.0 * smooth[WAH_PEAK];
        let width = smooth[WIDTH].clamp(0.0, 1.0);
        let volume = 0.1 * (smooth[VOLUME] * smooth[VOLUME]);
        let mut buffers = [[0.0; CHUNK]; 2];
        for (take, buffer) in takes.iter_mut().zip(&mut buffers) {
            if !take.resting {
                take.run(&mut buffer[..length], settings);
            }
        }
        let [a, b] = &buffers;
        // One take in the middle with no width. With width the two takes move apart, and the
        // second one fades in over the first third of the travel.
        let angle = ((1.0 - width) * PI) / 4.0;
        let near = cos(angle);
        let far = sin(angle);
        let share = (width / 0.3).min(1.0);
        let doubled = share * share * (3.0 - 2.0 * share);
        // The two sides together are as loud with two takes as with one.
        let scale = (volume * SQRT_2) / (1.0 + doubled * doubled).sqrt();
        let late = &mut self.late;
        let wait = js_round(LOOSE_SECONDS * smooth[LOOSE] * rate) as usize;
        let wait = wait.min(late.len() - 1);
        let cutting = self.cut > 0;
        for i in 0..length {
            late[self.late_at] = b[i];
            let from = if self.late_at < wait {
                self.late_at + late.len() - wait
            } else {
                self.late_at - wait
            };
            let other = late[from] * doubled;
            self.late_at = if self.late_at + 1 == late.len() {
                0
            } else {
                self.late_at + 1
            };
            let mut fade = 1.0;
            if self.cut > 0 {
                self.cut -= 1;
                fade = self.cut as f64 / self.cut_samples as f64;
            }
            left[i] = ceiling(scale * fade * (near * a[i] + far * other)) as f32;
            right[i] = ceiling(scale * fade * (far * a[i] + near * other)) as f32;
        }
        if cutting && self.cut == 0 {
            for take in takes {
                take.reset();
            }
            late.fill(0.0);
            self.sounding.clear();
        }
    }
}

impl Instrument for Ilmarinen {
    const PARAMS: &'static [Param] = &PARAMS;
    const PROGRAMS: &'static [Program] = PROGRAMS;

    fn new(rate: f64, bpm: f64) -> Self {
        let values = std::array::from_fn(|i| PARAMS[i].initial);
        Self {
            rate,
            bpm: tempo(bpm),
            values,
            smooth: values,
            queue: VecDeque::with_capacity(MAX_QUEUE),
            takes: [Take::new(rate, 0), Take::new(rate, 1)],
            late: vec![0.0; (LOOSE_SECONDS * rate).ceil() as usize + 2].into_boxed_slice(),
            late_at: 0,
            settings: Settings::default(),
            seen: [f64::INFINITY; COUNT],
            pick_seen: f64::INFINITY,
            clock: 0,
            sounding: Vec::with_capacity(MAX_SOUNDING),
            serial: 0,
            struck: None,
            strummed: 0,
            cut: 0,
            cut_samples: js_round(CUT_SECONDS * rate).max(1.0) as usize,
            slew: 1.0 - exp(-(CHUNK as f64) / (SMOOTHING_SECONDS * rate)),
            rested: true,
        }
    }

    fn set_param(&mut self, index: usize, value: f64) {
        if let Some(param) = PARAMS.get(index)
            && value.is_finite()
        {
            self.values[index] = param.limit(value);
        }
    }

    fn set_bpm(&mut self, bpm: f64) {
        self.bpm = tempo(bpm);
    }

    /// Notes that start together are picked from the lowest up, as a strum.
    fn add(&mut self, note: Note) {
        if self.queue.len() >= MAX_QUEUE || !note.is_sound() {
            return;
        }
        let at = self.queue.partition_point(|next| {
            next.start < note.start || (next.start == note.start && next.pitch <= note.pitch)
        });
        self.queue.insert(at, note);
    }

    fn release(&mut self, id: u32, at: f64) {
        for sounding in &mut self.sounding {
            if sounding.held && sounding.id == id {
                sounding.end = sounding.end.min(at);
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
        if !self.asleep() && self.cut == 0 {
            self.cut = self.cut_samples;
        }
    }

    fn render(&mut self, left: &mut [f32], right: &mut [f32], time: f64) {
        let rate = self.rate;
        let frames = left.len();
        // An event is due at the first sample whose middle is at or after it. Half a sample of
        // tolerance keeps rounding from moving an onset.
        let origin = time * rate + 0.5;
        let mut position = 0;
        while position < frames {
            let mut length = (CHUNK - (self.clock % CHUNK as u64) as usize).min(frames - position);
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
                for index in 0..self.sounding.len() {
                    if !self.sounding[index].held {
                        continue;
                    }
                    let end = due(self.sounding[index].end);
                    if end <= now {
                        self.let_go(index);
                    } else if end < next {
                        next = end;
                    }
                }
                if next - now < length as f64 {
                    length = (next - now) as usize;
                }
            }
            let span = position..position + length;
            if self.asleep() {
                left[span.clone()].fill(0.0);
                right[span].fill(0.0);
                self.rested = true;
                // The takes can come to rest during a cut. Notes would wait for its end for ever.
                self.cut = 0;
            } else {
                self.block(&mut left[span.clone()], &mut right[span]);
            }
            position += length;
            self.clock += length as u64;
        }
    }

    fn finished(&self) -> bool {
        self.asleep() && self.queue.is_empty()
    }

    fn sounding(&self) -> usize {
        if self.cut > 0 {
            return 0;
        }
        let sounds = |note: &&Sounding| self.takes[0].has(note.tag);
        self.sounding.iter().filter(sounds).count()
    }
}
