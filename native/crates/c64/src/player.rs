//! The player stands where the music routine of a C-64 program stands: it takes notes and the
//! positions of the panel and writes the registers of the chip, most of them on a frame clock of
//! 50 Hz or a multiple of it. Wave tables, pulse-width sweeps, vibrato, filter sweeps and fast
//! chord arpeggios are all made of such writes, which is why they sound in steps.

use crate::chip::*;
use crate::curves::*;
use crate::spec::*;
use aeon_dsp::math::{exp, js_round, pow, xorshift};
use aeon_dsp::shape::{clip, tempo};
use aeon_dsp::{Instrument, Note, Param, Program};
use std::collections::VecDeque;

/// The chip has three voices, so three notes sound at once in Poly.
const VOICES: usize = 3;
const MAX_QUEUE: usize = 4096;
/// Notes of a chord that an arpeggio runs through
const MAX_HELD: usize = 128;
/// How long before a note its voice is cut for a hard restart: two frames, as music routines do.
/// The envelope reaches zero and its rate counter a known place, so the attack starts on time.
const HARD_RESTART_SECONDS: f64 = (2.0 * PAL_FRAME) / PAL_CLOCK;
const CUT_SECONDS: f64 = 0.003;
/// Silence of the chip for this long ends the tail: the filter and the resampler have run out.
const QUIET_SECONDS: f64 = 0.25;
const GAIN_SECONDS: f64 = 0.003;
/// A note of the first program at full velocity peaks near -12 dBFS with this.
const OUTPUT_LEVEL: f64 = 0.82;
const SPEEDS: [f64; 4] = [1.0, 2.0, 4.0, 8.0];
/// Controls of an oscillator. Those of the next one follow in the same order.
const CONTROLS: usize = O2_WAVE - O1_WAVE;

// Positions of the Mode switch
const LEGATO: usize = 1;
const POLY: usize = 2;
const ARP_UP: usize = 3;
const ARP_DOWN: usize = 4;
const ARP_UP_DOWN: usize = 5;

/// How the parts share the voices of the chip
#[derive(Clone, Copy, PartialEq)]
enum Layout {
    /// One part drives all three voices, one for each oscillator of the panel.
    Stacked,
    /// The same, with an arpeggio of a chord
    Arpeggio,
    /// Three parts drive a voice each.
    Poly,
}

fn nibble(value: f64) -> u8 {
    js_round(value).clamp(0.0, 15.0) as u8
}
/// Frames of a control, at least one
fn frames(value: f64) -> usize {
    js_round(value).max(1.0) as usize
}
/// A triangle from -1 to 1 that starts at zero and rises
fn triangle(phase: f64) -> f64 {
    let p = phase - phase.floor();
    if p < 0.25 {
        4.0 * p
    } else if p < 0.75 {
        2.0 - 4.0 * p
    } else {
        4.0 * p - 4.0
    }
}

#[derive(Clone, Copy)]
struct HeldNote {
    id: u32,
    pitch: f64,
    start: f64,
    end: f64,
}

#[derive(Clone, Copy)]
struct Pending {
    note: Note,
    part: usize,
    /// The first note of its chord, which starts the envelopes again
    first: bool,
}

/// What plays one line of notes
struct Part {
    id: u32,
    gate: bool,
    /// Silenced for a hard restart until its note starts
    cutting: bool,
    /// Chosen for a note that has not started
    reserved: bool,
    key: f64,
    start: f64,
    end: f64,
    /// Where the glide is, and where it goes, in semitones
    pitch: f64,
    target: f64,
    /// Semitones a second
    glide_rate: f64,
    /// Frames and seconds since the note started
    frame: usize,
    seconds: f64,
    /// The sample of the next frame
    next_tick: f64,
    vibrato_phase: f64,
    filter_env: f64,
    filter_rising: bool,
    /// The notes of the chord that an arpeggio runs through, from the lowest up
    held: Vec<HeldNote>,
    /// When the newest chord of an arpeggio starts, in seconds
    onset: f64,
    born: u64,
}

impl Part {
    fn new() -> Self {
        Self {
            id: 0,
            gate: false,
            cutting: false,
            reserved: false,
            key: 60.0,
            start: -1.0,
            end: 0.0,
            pitch: 60.0,
            target: 60.0,
            glide_rate: 0.0,
            frame: 0,
            seconds: 0.0,
            next_tick: 0.0,
            vibrato_phase: 0.0,
            filter_env: 0.0,
            filter_rising: false,
            held: Vec::with_capacity(MAX_HELD),
            onset: -1.0,
            born: 0,
        }
    }

    fn reset(&mut self) {
        self.gate = false;
        self.cutting = false;
        self.reserved = false;
        self.held.clear();
        self.onset = -1.0;
        self.start = -1.0;
    }

    fn hold(&mut self, note: &Note) {
        let held = HeldNote {
            id: note.id,
            pitch: note.pitch,
            start: note.start,
            end: note.end,
        };
        let at = self.held.partition_point(|other| other.pitch < note.pitch);
        if self
            .held
            .get(at)
            .is_some_and(|same| same.pitch == note.pitch)
        {
            self.held[at] = held;
        } else if self.held.len() < MAX_HELD {
            self.held.insert(at, held);
        }
    }
}

pub struct C64 {
    rate: f64,
    bpm: f64,
    values: [f64; COUNT],
    chip: SidChip,
    queue: VecDeque<Note>,
    pending: VecDeque<Pending>,
    parts: [Part; VOICES],
    /// The part whose note the filter follows: the newest one
    owner: usize,
    born: u64,
    /// Samples rendered
    clock: f64,
    asleep: bool,
    /// Whether the chip had run out on the last frame. The tail then fades and ends.
    silent: bool,
    quiet: usize,
    quiet_samples: usize,
    /// Samples left of the fade that `silence` started
    cut: usize,
    cut_samples: usize,
    lfo_phase: f64,
    lfo_hold: f64,
    pwm_phase: f64,
    seed: i32,
    gain: f64,
    velocity: f64,
    gain_slew: f64,
}

impl C64 {
    fn mode(&self) -> usize {
        self.values[MODE] as usize
    }

    fn layout(&self) -> Layout {
        match self.mode() {
            POLY => Layout::Poly,
            mode if mode >= ARP_UP => Layout::Arpeggio,
            _ => Layout::Stacked,
        }
    }

    /// The voices of the chip that a part drives
    fn voices_of(&self, part: usize) -> std::ops::Range<usize> {
        if self.layout() == Layout::Poly {
            part..part + 1
        } else {
            0..VOICES
        }
    }

    fn tick_samples(&self) -> f64 {
        (self.rate * PAL_FRAME) / PAL_CLOCK / SPEEDS[self.values[SPEED] as usize]
    }

    fn gain_target(&self) -> f64 {
        let amount = self.values[VELOCITY].clamp(0.0, 1.0);
        OUTPUT_LEVEL
            * decibel_gain(self.values[LEVEL])
            * (1.0 - amount + amount * self.velocity * self.velocity)
    }

    fn random(&mut self) -> f64 {
        self.seed = xorshift(self.seed);
        f64::from(self.seed as u32) / 4_294_967_296.0
    }

    fn lfo(&self) -> f64 {
        let phase = self.lfo_phase;
        match self.values[LFO_WAVE] as usize {
            0 => triangle(phase),
            1 => 1.0 - 2.0 * phase,
            2 if phase < 0.5 => 1.0,
            2 => -1.0,
            _ => self.lfo_hold,
        }
    }

    /// Close the gate of a voice and take its waveform away.
    fn mute(&mut self, voice: usize) {
        self.chip.write(voice * 7 + CONTROL, 0);
    }

    /// Silence the voices of a part ahead of its next note, so that the note starts cleanly.
    fn hard_cut(&mut self, part: usize) {
        for voice in self.voices_of(part) {
            let base = voice * 7;
            self.chip.write(base + ATTACK_DECAY, 0);
            self.chip.write(base + SUSTAIN_RELEASE, 0);
            // The test bit holds the oscillator at its start, so every note begins at the same
            // phase.
            self.chip.write(base + CONTROL, TEST);
        }
        let part = &mut self.parts[part];
        part.gate = false;
        part.cutting = true;
        part.held.clear();
    }

    /// Close the gates of a part whose note is struck again, so that its envelopes start anew. A
    /// voice at the top of its envelope keeps its gate: there is nothing to rise to, and the chip
    /// would wrap such an attack around to silence.
    fn regate(&mut self, part: usize) {
        for voice in self.voices_of(part) {
            if self.chip.gated(voice) && self.chip.envelope_of(voice) != 0xff {
                self.mute(voice);
            }
        }
    }

    /// The part of a new note in Poly: a free one, or else the one that has played longest
    fn choose(&self) -> usize {
        let oldest = |allowed: fn(&Part) -> bool| {
            (0..VOICES)
                .filter(|&part| allowed(&self.parts[part]))
                .min_by_key(|&part| self.parts[part].born)
        };
        oldest(|part| !part.gate && !part.reserved)
            .or_else(|| oldest(|part| !part.reserved))
            .or_else(|| oldest(|_| true))
            .unwrap_or(0)
    }

    /// Give a note its part, and cut the part ahead of the note where a hard restart is on.
    fn prepare_note(&mut self, note: Note, later: bool) {
        if self.pending.len() >= MAX_QUEUE {
            return;
        }
        let mode = self.mode();
        let part = if mode == POLY { self.choose() } else { 0 };
        let arpeggio = mode >= ARP_UP;
        let Part { gate, onset, .. } = self.parts[part];
        let slides = mode == LEGATO && note.slide_from.is_some() && gate;
        let first = !arpeggio || (onset - note.start).abs() >= 1e-4;
        if self.values[HARD_RESTART] > 0.0 && later && !slides && first {
            self.hard_cut(part);
        }
        if arpeggio {
            self.parts[part].onset = note.start;
        }
        self.parts[part].reserved = true;
        let at = self
            .pending
            .partition_point(|waiting| waiting.note.start <= note.start);
        self.pending.insert(at, Pending { note, part, first });
    }

    fn strike(&mut self, pending: Pending) {
        let Pending {
            note,
            part: chosen,
            first,
        } = pending;
        let values = self.values;
        let mode = self.mode();
        let index = if mode == POLY { chosen } else { 0 };
        self.parts[chosen].reserved = false;
        self.silent = false;
        self.quiet = 0;
        let next_tick = self.clock + self.tick_samples();
        if self.asleep {
            self.asleep = false;
            for part in &mut self.parts {
                part.next_tick = next_tick;
            }
        }
        self.velocity = note.velocity.clamp(0.0, 1.0);
        let part = &mut self.parts[index];
        if mode >= ARP_UP {
            part.hold(&note);
            // The other notes of a chord join the arpeggio that its first note started.
            if !first && part.gate {
                self.apply(index);
                return;
            }
        } else {
            let glide = glide_seconds(values[GLIDE]);
            part.target = note.pitch;
            match note.slide_from {
                Some(from) if glide > 0.0 => {
                    part.glide_rate = (note.pitch - from).abs() / glide;
                    if !(mode == LEGATO && part.gate) {
                        part.pitch = from;
                    }
                }
                _ => part.pitch = note.pitch,
            }
            part.id = note.id;
            part.key = note.pitch;
            part.start = note.start;
            part.end = note.end;
            if mode == LEGATO && note.slide_from.is_some() && part.gate && !part.cutting {
                // A legato note only moves the pitch: envelopes, tables and sweeps run on.
                self.apply(index);
                return;
            }
        }
        if self.parts[index].gate {
            self.regate(index);
        }
        self.born += 1;
        let part = &mut self.parts[index];
        part.gate = true;
        part.cutting = false;
        part.frame = 0;
        part.seconds = 0.0;
        part.vibrato_phase = 0.0;
        part.filter_rising = filter_attack_seconds(values[F_ATTACK]) > 0.0;
        part.filter_env = if part.filter_rising { 0.0 } else { 1.0 };
        part.born = self.born;
        part.next_tick = next_tick;
        // A tempo-synced LFO starts again with a phrase, which keeps it on the grid.
        if values[LFO_SYNC] > 0.0 && self.gates() == 1 {
            self.lfo_phase = 0.0;
        }
        self.owner = index;
        self.apply(index);
    }

    /// Parts that hold a note
    fn gates(&self) -> usize {
        self.parts.iter().filter(|part| part.gate).count()
    }

    /// One frame of what the parts share: the LFO, the pulse-width sweep and the end of the tail
    fn frame(&mut self) {
        let seconds = self.tick_samples() / self.rate;
        let sync = self.values[LFO_SYNC] as usize;
        let hz = if sync > 0 {
            self.bpm / (60.0 * LFO_BEATS[sync])
        } else {
            lfo_hz(self.values[LFO_RATE])
        };
        self.lfo_phase += hz * seconds;
        if self.lfo_phase >= 1.0 {
            self.lfo_phase -= self.lfo_phase.floor();
            self.lfo_hold = 2.0 * self.random() - 1.0;
        }
        self.pwm_phase += lfo_hz(self.values[PWM_RATE]) * seconds;
        self.pwm_phase -= self.pwm_phase.floor();
        self.silent = self.chip.quiet() && self.gates() == 0 && self.pending.is_empty();
    }

    /// One frame of a part: move what moves between frames, then write the registers.
    fn tick(&mut self, index: usize) {
        let seconds = self.tick_samples() / self.rate;
        let values = &self.values;
        let part = &mut self.parts[index];
        part.frame += 1;
        part.seconds += seconds;
        if part.pitch != part.target {
            let step = part.glide_rate * seconds;
            let distance = part.target - part.pitch;
            part.pitch = if distance.abs() <= step {
                part.target
            } else {
                part.pitch + distance.signum() * step
            };
        }
        if part.seconds >= vibrato_delay_seconds(values[VIB_DELAY]) {
            part.vibrato_phase += vibrato_hz(values[VIB_RATE]) * seconds;
        }
        if part.filter_rising {
            // With an attack of zero this is infinite, and the envelope is at its top.
            part.filter_env += seconds / filter_attack_seconds(values[F_ATTACK]);
            if part.filter_env >= 1.0 {
                part.filter_env = 1.0;
                part.filter_rising = false;
            }
        } else {
            let goal = if part.gate {
                values[F_SUSTAIN].clamp(0.0, 1.0)
            } else {
                0.0
            };
            let keep = exp((-3.0 * seconds) / filter_decay_seconds(values[F_DECAY]));
            part.filter_env = goal + (part.filter_env - goal) * keep;
        }
        self.apply(index);
    }

    /// The note of a part on this frame: its own, or the note of its chord whose turn it is
    fn note_of(&mut self, index: usize) -> f64 {
        let mode = self.mode();
        let octaves = self.values[ARP_OCTAVES] as usize;
        let speed = frames(self.values[ARP_SPEED]);
        let part = &mut self.parts[index];
        if mode < ARP_UP || part.held.is_empty() {
            return part.pitch;
        }
        let notes = part.held.len();
        let count = notes * octaves;
        let step = part.frame / speed;
        let at = match mode {
            ARP_DOWN => count - 1 - step % count,
            ARP_UP_DOWN if count > 1 => {
                let phase = step % (2 * count - 2);
                phase.min(2 * count - 2 - phase)
            }
            _ => step % count,
        };
        part.pitch = part.held[at % notes].pitch + 12.0 * (at / notes) as f64;
        part.pitch
    }

    /// Write the registers of the voices of a part, and those of the filter if it follows the
    /// part.
    fn apply(&mut self, index: usize) {
        let note = self.note_of(index) + 12.0 * self.values[OCTAVE];
        let values = &self.values;
        let part = &self.parts[index];
        let table = &WAVE_TABLES[values[TABLE] as usize];
        let step = table.step(part.frame / frames(values[TABLE_SPEED]));
        let lfo = self.lfo();
        let vibrato = if part.seconds >= vibrato_delay_seconds(values[VIB_DELAY]) {
            (triangle(part.vibrato_phase) * vibrato_cents(values[VIB_DEPTH])) / 100.0
        } else {
            0.0
        };
        let bend = values[PITCH_ENV]
            * exp((-4.6 * part.seconds) / pitch_seconds(values[PITCH_TIME]))
            + lfo * lfo_pitch_semitones(values[LFO_PITCH]);
        let target = values[PITCH_TARGET] as usize;
        let pwm = values[PWM_DEPTH] * PWM_WIDTH;

        let voices = if part.cutting {
            0..0
        } else {
            self.voices_of(index)
        };
        let chip = &mut self.chip;
        for (i, voice) in voices.enumerate() {
            let of = |control: usize| values[control + i * CONTROLS];
            let base = voice * 7;
            let selected = of(O1_WAVE) as usize;
            let pitch = match step.fixed {
                Some(fixed) if selected > 0 => fixed,
                _ => {
                    note + js_round(of(O1_TUNE))
                        + of(O1_FINE) / 100.0
                        + step.semi
                        + vibrato
                        + if target == 0 || target == i + 1 {
                            bend
                        } else {
                            0.0
                        }
                }
            };
            let frequency = frequency_register(440.0 * pow(2.0, (pitch - 69.0) / 12.0));
            let sweep = triangle(self.pwm_phase + i as f64 / 3.0);
            let width = js_round((of(O1_PW) + pwm * sweep) * 4095.0).clamp(0.0, 4095.0) as u32;
            chip.write(base + FREQ_LO, frequency as u8);
            chip.write(base + FREQ_HI, (frequency >> 8) as u8);
            if selected == 0 {
                // An oscillator that is off gives no sound but runs on at its pitch, so that it
                // can still sync or ring modulate its neighbour.
                chip.write(base + CONTROL, 0);
                continue;
            }
            // A voice that was released at the top of its envelope waits for the first step down:
            // an attack from the top would wrap around to silence.
            let stuck = !chip.gated(voice) && chip.envelope_of(voice) == 0xff;
            let open = part.gate && !stuck && part.frame as f64 >= js_round(of(O1_DELAY));
            chip.write(base + PW_LO, width as u8);
            chip.write(base + PW_HI, (width >> 8) as u8);
            chip.write(
                base + ATTACK_DECAY,
                (nibble(of(O1_ATTACK)) << 4) | nibble(of(O1_DECAY)),
            );
            chip.write(
                base + SUSTAIN_RELEASE,
                (nibble(of(O1_SUSTAIN)) << 4) | nibble(of(O1_RELEASE)),
            );
            let bit = |on: bool, bit: u8| if on { bit } else { 0 };
            chip.write(
                base + CONTROL,
                step.wave.unwrap_or(WAVE_BITS[selected])
                    | bit(of(O1_RING) > 0.0, RING)
                    | bit(of(O1_SYNC) > 0.0, SYNC)
                    | bit(open, GATE),
            );
        }

        if index != self.owner {
            return;
        }
        let mode = values[FILTER_MODE] as usize;
        let cutoff = js_round(
            values[CUTOFF]
                + values[F_ENV] * MAX_CUTOFF * part.filter_env
                + values[KEY_TRACK] * KEY_TRACK_STEPS * (note - 60.0)
                + lfo * values[LFO_CUTOFF] * LFO_CUTOFF_STEPS,
        )
        .clamp(0.0, MAX_CUTOFF) as u32;
        let poly = values[MODE] as usize == POLY;
        let mut routed = 0;
        if mode > 0 {
            for voice in 0..VOICES {
                let oscillator = if poly { 0 } else { voice };
                if values[O1_FILTER + oscillator * CONTROLS] > 0.0 {
                    routed |= 1 << voice;
                }
            }
        }
        chip.write(CUTOFF_LO, (cutoff & 7) as u8);
        chip.write(CUTOFF_HI, (cutoff >> 3) as u8);
        chip.write(RES_FILT, (nibble(values[RESONANCE]) << 4) | routed);
        chip.write(MODE_VOL, FILTER_BITS[mode] | 15);
    }

    /// Start and end the notes that are due, run the frames, and count the samples to the next.
    fn events(&mut self, origin: f64, position: f64) -> f64 {
        let rate = self.rate;
        let at = |seconds: f64| (seconds * rate - origin).ceil();
        let lead = if self.values[HARD_RESTART] > 0.0 {
            HARD_RESTART_SECONDS
        } else {
            0.0
        };
        while let Some(&note) = self.queue.front()
            && at(note.start - lead) <= position
        {
            self.queue.pop_front();
            self.prepare_note(note, at(note.start) > position);
        }
        let mut next = self
            .queue
            .front()
            .map_or(f64::INFINITY, |note| at(note.start - lead));
        while let Some(&pending) = self.pending.front()
            && at(pending.note.start) <= position
        {
            self.pending.pop_front();
            self.strike(pending);
        }
        if let Some(pending) = self.pending.front() {
            next = next.min(at(pending.note.start));
        }
        if self.asleep {
            return next - position;
        }

        let layout = self.layout();
        let parts = if layout == Layout::Poly { VOICES } else { 1 };
        for index in 0..parts {
            let part = &mut self.parts[index];
            let mut ended = false;
            if !part.held.is_empty() {
                // An arpeggio holds its gate while a note of its chord is held.
                part.held.retain(|held| at(held.end) > position);
                for held in &part.held {
                    next = next.min(at(held.end));
                }
                ended = part.held.is_empty() && part.gate;
            } else if part.gate && layout != Layout::Arpeggio {
                let end = at(part.end);
                if end <= position {
                    ended = true;
                } else {
                    next = next.min(end);
                }
            }
            if ended {
                part.gate = false;
                self.apply(index);
            }
            while self.parts[index].next_tick <= self.clock {
                // The first part keeps the time of what all parts share. Its frames fall on the
                // same samples whatever blocks the caller asks for, so a render repeats exactly.
                if index == 0 {
                    self.frame();
                }
                self.tick(index);
                self.parts[index].next_tick += self.tick_samples();
            }
            next = next.min(position + (self.parts[index].next_tick - self.clock).ceil());
        }
        (next - position).max(1.0)
    }

    fn block(&mut self, out: &mut [f32]) {
        self.chip.render(out);
        let cutting = self.cut > 0;
        let target = self.gain_target();
        for out in out {
            self.gain += (target - self.gain) * self.gain_slew;
            let mut fade = 1.0;
            if self.cut > 0 {
                self.cut -= 1;
                fade = self.cut as f64 / self.cut_samples as f64;
            } else if self.silent {
                self.quiet += 1;
                fade = (1.0 - self.quiet as f64 / self.quiet_samples as f64).max(0.0);
            }
            *out = clip(f64::from(*out) * self.gain * fade) as f32;
        }
        if !self.silent {
            self.quiet = 0;
        }
        let over = if cutting {
            self.cut == 0
        } else {
            self.silent && self.quiet >= self.quiet_samples
        };
        if over {
            self.sleep();
        }
    }

    fn sleep(&mut self) {
        self.asleep = true;
        self.silent = false;
        self.quiet = 0;
        self.cut = 0;
        self.chip.reset();
        for part in &mut self.parts {
            part.reset();
        }
    }
}

impl Instrument for C64 {
    const PARAMS: &'static [Param] = &PARAMS;
    const PROGRAMS: &'static [Program] = PROGRAMS;

    fn prepare() {
        SidChip::prepare();
    }

    fn new(rate: f64, bpm: f64) -> Self {
        let mut synth = Self {
            rate,
            bpm: tempo(bpm),
            values: std::array::from_fn(|i| PARAMS[i].initial),
            chip: SidChip::new(rate),
            queue: VecDeque::with_capacity(MAX_QUEUE),
            pending: VecDeque::with_capacity(MAX_QUEUE),
            parts: std::array::from_fn(|_| Part::new()),
            owner: 0,
            born: 0,
            clock: 0.0,
            asleep: true,
            silent: false,
            quiet: 0,
            quiet_samples: js_round(QUIET_SECONDS * rate) as usize,
            cut: 0,
            cut_samples: js_round(CUT_SECONDS * rate).max(1.0) as usize,
            lfo_phase: 0.0,
            lfo_hold: 0.0,
            pwm_phase: 0.0,
            seed: 0x1d87_2b41,
            gain: 0.0,
            velocity: 1.0,
            gain_slew: 1.0 - exp(-1.0 / (GAIN_SECONDS * rate)),
        };
        synth.gain = synth.gain_target();
        synth
    }

    /// The chip hears a control on the next frame, as it would from a program.
    fn set_param(&mut self, index: usize, value: f64) {
        let Some(param) = PARAMS.get(index) else {
            return;
        };
        if !value.is_finite() {
            return;
        }
        let before = self.layout();
        self.values[index] = param.limit(value);
        if index == MODEL {
            self.chip.set_model(if self.values[MODEL] > 0.0 {
                Model::Mos8580
            } else {
                Model::Mos6581
            });
        }
        // Nothing sounds, so the level can jump to where it was turned.
        if self.asleep {
            self.gain = self.gain_target();
        }
        if self.layout() == before {
            return;
        }
        // Another way of sharing the three voices: let what sounds fade and start from clean
        // parts.
        for part in &mut self.parts {
            part.reset();
        }
        if !self.asleep {
            for voice in 0..VOICES {
                self.mute(voice);
            }
        }
        self.pending.clear();
    }

    fn set_bpm(&mut self, bpm: f64) {
        self.bpm = tempo(bpm);
    }

    /// A note that already sounds only takes its new end.
    fn add(&mut self, note: Note) {
        if !note.is_sound() {
            return;
        }
        let same =
            |pitch: f64, start: f64| pitch == note.pitch && (start - note.start).abs() < 1e-4;
        for part in &mut self.parts {
            if part.gate && same(part.key, part.start) {
                part.end = note.end;
                return;
            }
            if let Some(held) = part
                .held
                .iter_mut()
                .find(|held| same(held.pitch, held.start))
            {
                held.end = note.end;
                return;
            }
        }
        let waiting = |waiting: &&mut Pending| same(waiting.note.pitch, waiting.note.start);
        if let Some(waiting) = self.pending.iter_mut().find(waiting) {
            waiting.note.end = note.end;
            return;
        }
        if self.queue.len() < MAX_QUEUE {
            let at = self.queue.partition_point(|next| next.start <= note.start);
            self.queue.insert(at, note);
        }
    }

    fn release(&mut self, id: u32, at: f64) {
        for part in &mut self.parts {
            if part.gate && part.id == id {
                part.end = part.end.min(at);
            }
            for held in &mut part.held {
                if held.id == id {
                    held.end = held.end.min(at);
                }
            }
        }
        let waiting = self.pending.iter_mut().map(|pending| &mut pending.note);
        for note in waiting.chain(&mut self.queue) {
            if note.id == id {
                note.end = note.end.min(at);
            }
        }
    }

    fn clear(&mut self) {
        self.queue.clear();
        self.pending.clear();
        for part in &mut self.parts {
            part.cutting = false;
            part.reserved = false;
        }
    }

    fn silence(&mut self) {
        self.clear();
        if !self.asleep && self.cut == 0 {
            self.cut = self.cut_samples;
        }
    }

    fn render(&mut self, left: &mut [f32], right: &mut [f32], time: f64) {
        let frames = left.len();
        // An event is due at the first sample whose middle is at or after it. Half a sample of
        // tolerance keeps rounding from moving an onset.
        let origin = time * self.rate + 0.5;
        let mut position = 0;
        while position < frames {
            let mut length = frames - position;
            // Notes that came after a cut wait the few milliseconds until it is over.
            if self.cut > 0 {
                length = length.min(self.cut);
            } else {
                let next = self.events(origin, position as f64);
                if next < length as f64 {
                    length = next as usize;
                }
            }
            let out = &mut left[position..position + length];
            if self.asleep {
                out.fill(0.0);
            } else {
                self.block(out);
            }
            position += length;
            self.clock += length as f64;
        }
        right.copy_from_slice(left);
    }

    fn finished(&self) -> bool {
        self.asleep && self.queue.is_empty() && self.pending.is_empty()
    }

    fn sounding(&self) -> usize {
        if self.cut > 0 { 0 } else { self.gates() }
    }
}
