//! The plain sound of a track without an instrument, as `synthVoice` in `client/instruments.ts`

use crate::block::{BLOCK, Block};
use crate::lanes::Lane;
use crate::nodes::{Biquad, EARLY, Oscillator, Shape, Triangle};
use aeon_dsp::math::pow;

const CUTOFF: f64 = 5500.0;
const ATTACK: f64 = 0.003;
const LEVEL: f64 = 0.2;
/// Seconds in which the filter closes, and in which a note slides
const CLOSES: f64 = 0.25;
const SLIDES: f64 = 0.065;
/// The level that a note ends at
const END: f64 = 0.0001;
/// The resonance of a filter of the browser that nobody has set, in decibels
const PLAIN: f64 = 1.0;
/// Notes that sound at once. Further ones are not heard.
pub const VOICES: usize = 256;

fn frequency(pitch: f64) -> f64 {
    440.0 * pow(2.0, (pitch - 69.0) / 12.0)
}

/// A filter that lanes of the track move for each note, on a track without a channel filter
#[derive(Clone, Debug, PartialEq)]
pub struct NoteFilter {
    pub cutoff: Lane,
    pub resonance: Lane,
}

pub struct PluckNote {
    pub start: f64,
    pub end: f64,
    pub pitch: f64,
    pub slide_from: Option<f64>,
    /// From 0 to 1
    pub velocity: f64,
    /// Where the lanes are read
    pub tick: u32,
    pub seconds_per_tick: f64,
}

struct Sounding {
    note: PluckNote,
    oscillator: Oscillator,
    filter: Biquad,
    lanes: Biquad,
}

/// The notes of one track
pub struct Pluck {
    rate: f64,
    sounding: Vec<Sounding>,
}

impl Pluck {
    pub fn new(rate: f64) -> Self {
        // The tables are made here and not with the first note.
        Triangle::shared();
        Self {
            rate,
            sounding: Vec::with_capacity(VOICES),
        }
    }

    pub fn add(&mut self, note: PluckNote) {
        if self.sounding.len() == VOICES || note.end <= note.start {
            return;
        }
        self.sounding.push(Sounding {
            note,
            oscillator: Oscillator::default(),
            filter: Biquad::new(Shape::LowPass, self.rate),
            lanes: Biquad::new(Shape::LowPass, self.rate),
        });
    }

    /// Forget every note. The player has faded them out.
    pub fn silence(&mut self) {
        self.sounding.clear();
    }

    /// Replace the block, whose first frame is at `time` seconds.
    pub fn render(&mut self, block: &mut Block, time: f64, filter: Option<&NoteFilter>) {
        block.clear();
        let rate = self.rate;
        for voice in &mut self.sounding {
            voice.add_to(&mut block.left, time, rate, filter);
        }
        block.right = block.left;
        let until = time + BLOCK as f64 / rate;
        self.sounding.retain(|voice| voice.note.end > until);
    }
}

impl Sounding {
    fn add_to(
        &mut self,
        output: &mut [f32; BLOCK],
        time: f64,
        rate: f64,
        filter: Option<&NoteFilter>,
    ) {
        let note = &self.note;
        let duration = note.end - note.start;
        let attack = ATTACK.min(duration / 4.0);
        let peak = LEVEL * note.velocity;
        let target = frequency(note.pitch);
        let mut wave = [0.0; BLOCK];
        let slides = duration.min(SLIDES);
        self.oscillator
            .render(&mut wave, time, note.start, rate, |since| {
                match note.slide_from {
                    Some(pitch) if since < slides => {
                        let from = frequency(pitch);
                        from * pow(target / from, since / slides)
                    }
                    _ => target,
                }
            });
        for (frame, (output, sample)) in output.iter_mut().zip(wave).enumerate() {
            let since = time + frame as f64 / rate - note.start;
            if since * rate < -EARLY {
                continue;
            }
            let since = since.max(0.0);
            if since >= duration {
                break;
            }
            let closed = (since / duration.min(CLOSES)).min(1.0);
            self.filter.tune(CUTOFF * pow(3.0, -closed), PLAIN, 0.0);
            let mut sample = self.filter.next(0, sample);
            if let Some(filter) = filter {
                let first = f64::from(note.tick);
                let tick = first + since / note.seconds_per_tick;
                let span = (first, first + duration / note.seconds_per_tick);
                let hz = |value: f64| (80.0 * pow(250.0, value)).min(rate * 0.45);
                let cutoff = filter.cutoff.in_note(tick, span, 1.0, hz);
                let resonance = filter.resonance.in_note(tick, span, 0.0, |x| x * 18.0);
                self.lanes.tune(cutoff, resonance, 0.0);
                sample = self.lanes.next(0, sample);
            }
            let level = if since < attack {
                peak * since / attack
            } else {
                peak * pow(END / peak, (since - attack) / (duration - attack))
            };
            *output += sample * level as f32;
        }
    }
}
