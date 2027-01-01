//! A port of `client/effects/vocal/shift.ts`

use super::pitch::{PitchDetector, ring_frames};
use crate::block::{BLOCK, Block};
use aeon_dsp::math::{cos, exp, js_round, log2, pow, sin};
use aeon_project::VocalScale;
use std::f64::consts::{FRAC_1_SQRT_2, PI};
use std::sync::OnceLock;

/// Seconds between the grains of a sound without a pitch, which plays as it came in
const UNVOICED: f64 = 0.005;
/// A note is left when another one is nearer by this many semitones.
const HOLD: f64 = 0.2;
/// The choice of the note looks past a vibrato for at most so many seconds.
const STEADY: f64 = 0.06;
/// A voice that pauses for longer than this starts a new note. In seconds.
const PAUSE: f64 = 0.04;
/// Semitones that a pitch is ever moved by: half of the widest gap in a scale, and some room
const FARTHEST: f64 = 3.0;
/// The doubles: cents away from the voice, seconds behind it and the side that each leans to
const DOUBLES: [(f64, f64, f64); 2] = [(9.0, 0.011, 1.0), (-8.0, 0.017, -1.0)];

const TAPS: usize = 16;
const PHASES: usize = 256;

/// Windowed sinc filters that read a sound between its samples
fn between() -> &'static [f32] {
    static TABLE: OnceLock<Vec<f32>> = OnceLock::new();
    TABLE.get_or_init(|| {
        let half = TAPS as f64 / 2.0;
        (0..(PHASES + 1) * TAPS)
            .map(|index| {
                let phase = (index / TAPS) as f64 / PHASES as f64;
                let x = (index % TAPS) as f64 - (half - 1.0) - phase;
                if x == 0.0 {
                    1.0
                } else if x.abs() >= half {
                    0.0
                } else {
                    let window = cos(PI * x / TAPS as f64);
                    (sin(PI * x) / (PI * x) * window * window) as f32
                }
            })
            .collect()
    })
}

const MARKS: usize = 256;

#[derive(Clone, Copy, Default)]
struct Mark {
    at: f64,
    period: f64,
    /// Semitones that the pitch is moved by there
    shift: f64,
    voiced: bool,
}

/// Places in the incoming sound, one period apart in a voice
struct Marks {
    count: usize,
    list: [Mark; MARKS],
}

impl Marks {
    fn add(&mut self, mark: Mark) {
        self.list[self.count % MARKS] = mark;
        self.count += 1;
    }

    /// The mark that is nearest to a moment and after another one
    fn nearest(&self, moment: f64, after: f64) -> Option<Mark> {
        let mut best: Option<Mark> = None;
        for index in (self.count.saturating_sub(MARKS)..self.count).rev() {
            let mark = self.list[index % MARKS];
            if mark.at <= after
                || best.is_some_and(|best| (mark.at - moment).abs() >= (best.at - moment).abs())
            {
                break;
            }
            best = Some(mark);
        }
        best
    }
}

/// Puts the periods of a voice together again at another distance: one copy of the sound
struct Copy {
    sums: Vec<[f64; 2]>,
    weights: Vec<f64>,
    cents: f64,
    /// The middle of the last grain, and where the next one is due
    at: f64,
    next: f64,
    due: i64,
    was_voiced: bool,
}

impl Copy {
    fn new(frames: usize, cents: f64) -> Self {
        Self {
            sums: vec![[0.0; 2]; frames],
            weights: vec![0.0; frames],
            cents,
            at: f64::NEG_INFINITY,
            next: 0.0,
            due: 0,
            was_voiced: false,
        }
    }

    fn reset(&mut self) {
        self.sums.fill([0.0; 2]);
        self.weights.fill(0.0);
        (self.at, self.next, self.due) = (f64::NEG_INFINITY, 0.0, 0);
        self.was_voiced = false;
    }

    /// Lay down the grains that reach the frame that is played next.
    fn advance(&mut self, sound: &[[f32; 2]], marks: &Marks, frame: i64) {
        // A double that was off joins in where the sound is now.
        if frame as f64 - self.next > (sound.len() - 1) as f64 {
            (self.next, self.due) = (frame as f64, frame);
            self.was_voiced = false;
        }
        while frame >= self.due {
            self.place(sound, marks, frame);
        }
    }

    fn place(&mut self, sound: &[[f32; 2]], marks: &Marks, frame: i64) {
        let Some(mut mark) = marks.nearest(self.next, f64::NEG_INFINITY) else {
            self.due = frame + 1;
            return;
        };
        let mut middle = self.next;
        if !mark.voiced || !self.was_voiced {
            // Outside a voice, and where one begins, the sound stays exactly where it was.
            if let Some(later) = marks.nearest(self.next, self.at + 1.0) {
                mark = later;
                middle = mark.at;
            }
        }
        let period = mark.period;
        self.add(sound, frame, middle, mark.at, period);
        self.was_voiced = mark.voiced;
        self.at = middle;
        self.next = middle
            + if mark.voiced {
                period * pow(2.0, -(mark.shift + self.cents / 100.0) / 12.0)
            } else {
                period
            };
        self.due = (frame + 1).max((self.next - 1.1 * period).ceil() as i64);
    }

    fn add(&mut self, sound: &[[f32; 2]], frame: i64, middle: f64, source: f64, half: f64) {
        let mask = sound.len() as i64 - 1;
        let before = half.min(middle - frame as f64 + 1.0);
        let moved = source - middle;
        let whole = moved.floor();
        let row = js_round((moved - whole) * PHASES as f64) as usize * TAPS;
        let taps = &between()[row..row + TAPS];
        let whole = whole as i64;
        let first = frame.max((middle - before).ceil() as i64);
        let last = (middle + half).floor() as i64;
        for index in first..=last {
            let distance = index as f64 - middle;
            let reach = if distance < 0.0 { before } else { half };
            let weight = 0.5 + 0.5 * cos(PI * distance / reach);
            let place = (index & mask) as usize;
            self.weights[place] += weight;
            let mut value = [0.0; 2];
            if row == 0 {
                value = sound[((index + whole) & mask) as usize].map(f64::from);
            } else {
                let start = index + whole - (TAPS as i64 / 2 - 1);
                for (tap, share) in taps.iter().enumerate() {
                    let samples = sound[((start + tap as i64) & mask) as usize];
                    for (value, sample) in value.iter_mut().zip(samples) {
                        *value += f64::from(sample) * f64::from(*share);
                    }
                }
            }
            for (sum, value) in self.sums[place].iter_mut().zip(value) {
                *sum += weight * value;
            }
        }
    }

    /// The mean of the grains at a frame. It is read once, and its place is made free.
    fn read(&mut self, frame: i64) -> [f64; 2] {
        let place = (frame & (self.sums.len() as i64 - 1)) as usize;
        let weight = std::mem::take(&mut self.weights[place]);
        let sum = std::mem::take(&mut self.sums[place]);
        if weight > 1e-9 {
            sum.map(|x| x / weight)
        } else {
            [0.0; 2]
        }
    }
}

pub struct ShiftSettings {
    pub root: u8,
    pub scale: VocalScale,
    /// From 0 to 1
    pub tune: f64,
    /// Seconds
    pub speed: f64,
    /// Whether the doubles are needed
    pub double: bool,
}

fn degrees(scale: VocalScale) -> &'static [i64] {
    match scale {
        VocalScale::Chromatic => &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        VocalScale::Major => &[0, 2, 4, 5, 7, 9, 11],
        VocalScale::Minor => &[0, 2, 3, 5, 7, 8, 10],
        VocalScale::HarmonicMinor => &[0, 2, 3, 5, 7, 8, 11],
        VocalScale::MajorPentatonic => &[0, 2, 4, 7, 9],
        VocalScale::MinorPentatonic => &[0, 3, 5, 7, 10],
    }
}

/// The nearest note of a scale, for a pitch in semitones that may lie between two notes
fn nearest_note(pitch: f64, root: u8, scale: VocalScale) -> f64 {
    let degrees = degrees(scale);
    let low = pitch.floor() as i64 - 2;
    let mut best = f64::NAN;
    for note in (low..=low + 6).filter(|note| *note as f64 <= pitch + 3.0) {
        if !degrees.contains(&(note - i64::from(root)).rem_euclid(12)) {
            continue;
        }
        if best.is_nan() || (note as f64 - pitch).abs() < (best - pitch).abs() {
            best = note as f64;
        }
    }
    best
}

fn semitones(hz: f64) -> f64 {
    69.0 + 12.0 * log2(hz / 440.0)
}

/// Moves one voice to the notes of a scale and keeps its vowels. Two periods around each place in
/// the sound are laid down again at the distance of the wanted pitch: K. Lent, CMJ 13 (4), 1989.
/// Sounds without a pitch pass unchanged.
pub struct Shifter {
    rate: f64,
    latency: i64,
    detector: PitchDetector,
    sound: Vec<[f32; 2]>,
    /// The mean of both sides, twice
    middle: Vec<[f32; 2]>,
    marks: Box<Marks>,
    lead: Copy,
    doubles: [Copy; 2],
    frame: i64,
    /// Readings of the detector and the correction at each
    periods: [f64; MARKS],
    shifts: [f64; MARKS],
    readings: usize,
    next_mark: f64,
    mark_period: f64,
    mark_voiced: bool,
    unvoiced: f64,
    shift: f64,
    steady: f64,
    note: f64,
    silent: f64,
    /// Frames of digital silence so far. With more than fit in the memory it rests.
    quiet: usize,
    key: Option<(VocalScale, u8)>,
}

impl Shifter {
    pub fn new(rate: f64, latency: usize) -> Self {
        between();
        let frames = ring_frames(rate, 0.12);
        let unvoiced = js_round(UNVOICED * rate);
        Self {
            rate,
            latency: latency as i64,
            detector: PitchDetector::new(rate),
            sound: vec![[0.0; 2]; frames],
            middle: vec![[0.0; 2]; frames],
            marks: Box::new(Marks {
                count: 0,
                list: [Mark::default(); MARKS],
            }),
            lead: Copy::new(frames, 0.0),
            doubles: DOUBLES.map(|(cents, ..)| Copy::new(frames, cents)),
            frame: 0,
            periods: [0.0; MARKS],
            shifts: [0.0; MARKS],
            readings: 0,
            next_mark: 0.0,
            mark_period: unvoiced,
            mark_voiced: false,
            unvoiced,
            shift: 0.0,
            steady: f64::NAN,
            note: f64::NAN,
            silent: f64::INFINITY,
            quiet: frames,
            key: None,
        }
    }

    /// Start over after a silence. The readings and the grains then begin with the next sound, so
    /// it comes out the same wherever on the clock it begins.
    pub fn reset(&mut self) {
        self.detector.reset();
        self.lead.reset();
        for copy in &mut self.doubles {
            copy.reset();
        }
        self.sound.fill([0.0; 2]);
        self.middle.fill([0.0; 2]);
        self.marks.count = 0;
        (self.frame, self.readings, self.next_mark) = (0, 0, 0.0);
        self.periods = [0.0; MARKS];
        self.mark_period = self.unvoiced;
        self.mark_voiced = false;
        self.silent = f64::INFINITY;
        self.shift = 0.0;
        (self.note, self.steady) = (f64::NAN, f64::NAN);
        self.quiet = self.sound.len();
    }

    /// The pitch that is heard now, in semitones as MIDI counts them
    pub fn pitch(&self) -> Option<f64> {
        let period = self.periods[self.readings.checked_sub(1)? % MARKS];
        (period > 0.0).then(|| semitones(self.rate / period))
    }

    /// `side` is what the doubles add to the left and take from the right.
    pub fn process(
        &mut self,
        block: &mut Block,
        side: &mut [f32; BLOCK],
        voiced: &mut [bool; BLOCK],
        settings: &ShiftSettings,
    ) {
        let key = Some((settings.scale, settings.root));
        if key != self.key {
            self.note = f64::NAN;
            self.key = key;
        }
        let mask = self.sound.len() - 1;
        for index in 0..BLOCK {
            let input = [block.left[index], block.right[index]];
            if input != [0.0; 2] {
                self.quiet = 0;
            } else {
                self.quiet += 1;
                if self.quiet > mask {
                    // The first silent frame after that ends what was played, and the rest cost
                    // nothing.
                    if self.frame > 0 {
                        self.reset();
                    }
                    (block.left[index], block.right[index]) = (0.0, 0.0);
                    (side[index], voiced[index]) = (0.0, false);
                    continue;
                }
            }
            let frame = self.frame;
            let place = frame as usize & mask;
            let mono = (f64::from(input[0]) + f64::from(input[1])) / 2.0;
            self.sound[place] = input;
            self.middle[place] = [mono as f32; 2];
            if self.detector.hear(mono) {
                self.listen(settings);
            }
            self.mark();

            let played = frame - self.latency;
            self.lead.advance(&self.sound, &self.marks, played);
            let heard = self.lead.read(played);
            (block.left[index], block.right[index]) = (heard[0] as f32, heard[1] as f32);
            let mut wide = 0.0;
            if settings.double {
                for (copy, (_, behind, lean)) in self.doubles.iter_mut().zip(DOUBLES) {
                    let at = played - js_round(behind * self.rate) as i64;
                    copy.advance(&self.middle, &self.marks, at);
                    wide += lean * copy.read(at)[0];
                }
            }
            side[index] = (wide * FRAC_1_SQRT_2) as f32;
            voiced[index] = self.periods[self.reading_at(played as f64)] > 0.0;
            self.frame += 1;
        }
    }

    /// The place of the newest reading for a moment that is not after it
    fn reading_at(&self, moment: f64) -> usize {
        let (hop, delay) = (self.detector.hop as f64, self.detector.delay as f64);
        let index = js_round((moment + 1.0 + delay) / hop) - 1.0;
        index.min(self.readings as f64 - 1.0).max(0.0) as usize % MARKS
    }

    /// Take a reading of the pitch and decide how far it is moved.
    fn listen(&mut self, settings: &ShiftSettings) {
        let period = self.detector.read();
        let seconds = self.detector.hop as f64 / self.rate;
        if period > 0.0 {
            let pitch = semitones(self.rate / period);
            if self.silent > PAUSE {
                self.shift = 0.0;
                (self.note, self.steady) = (f64::NAN, f64::NAN);
            }
            self.silent = 0.0;
            let follow = |time: f64| {
                if time > 0.0 {
                    1.0 - exp(-seconds / time)
                } else {
                    1.0
                }
            };
            // An octave that is misread, or a leap, is no vibrato to look past.
            if self.steady.is_nan() || (pitch - self.steady).abs() > 1.5 {
                self.steady = pitch;
            } else {
                self.steady += (pitch - self.steady) * follow(settings.speed.min(STEADY));
            }
            let nearest = nearest_note(self.steady, settings.root, settings.scale);
            let away = |note: f64| (note - self.steady).abs();
            let stays = away(self.note) - away(nearest) <= HOLD;
            if !stays {
                self.note = nearest;
                // The error of the last note says nothing about this one, so a slow correction
                // starts anew.
                self.shift = 0.0;
            }
            let wanted = (self.note - pitch).clamp(-FARTHEST, FARTHEST) * settings.tune;
            self.shift += (wanted - self.shift) * follow(settings.speed);
        } else {
            self.silent += seconds;
        }
        let place = self.readings % MARKS;
        self.readings += 1;
        self.periods[place] = period;
        self.shifts[place] = self.shift;
    }

    /// Set the marks that the sound has reached. A mark needs its whole grain and a reading.
    fn mark(&mut self) {
        let reads = (self.detector.delay + self.detector.hop) as f64;
        let wait = (self.mark_period * 1.1 + TAPS as f64).max(reads);
        while self.readings > 0 && self.next_mark + wait <= self.frame as f64 {
            let reading = self.reading_at(self.next_mark);
            let period = self.periods[reading];
            let voiced = period > 0.0;
            if voiced {
                if !self.mark_voiced {
                    self.next_mark = self.pulse(self.next_mark, period);
                }
            } else {
                self.next_mark = js_round(self.next_mark);
            }
            let mark = Mark {
                at: self.next_mark,
                period: if voiced { period } else { self.unvoiced },
                shift: if voiced { self.shifts[reading] } else { 0.0 },
                voiced,
            };
            self.marks.add(mark);
            self.next_mark += mark.period;
            self.mark_voiced = voiced;
            self.mark_period = mark.period;
        }
    }

    /// The strongest sample within a period, where the grains of a new voice are centered
    fn pulse(&self, around: f64, period: f64) -> f64 {
        let mask = self.middle.len() as i64 - 1;
        let from = js_round(around - self.unvoiced / 2.0);
        let to = (from + period).min(self.frame as f64 - period - TAPS as f64);
        let (mut best, mut peak) = (js_round(around), 0.0);
        let mut index = from;
        while index < to {
            let value = self.middle[(index as i64 & mask) as usize][0].abs();
            if value > peak {
                (peak, best) = (value, index);
            }
            index += 1.0;
        }
        best
    }
}
