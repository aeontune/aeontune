//! The panel of a drum machine: which sounds and controls it shows, how a knob turns them, and
//! the words for their values. The rules are those of `client/drum-levels.tsx` and
//! `client/drum-knobs.ts`, and `tests/instruments.rs` compares them.

use crate::kits::{Kit, drum_sound, is_hat};
use crate::texts::fixed;
use aeon_dsp::math::js_round;
use aeon_project::{Project, pattern_bank};
use std::collections::BTreeSet;

/// The loudest that a sound can be set, as a gain
pub const MAX_LEVEL: f64 = 2.0;

enum Scale {
    /// An amount that adds, in parts of a unit. Every step of the knob is as large as the next.
    Even(&'static str, f64),
    /// A factor. Halving and doubling take the same turn, so 1 stands in the middle.
    Factor,
}

/// A control of a drum
pub struct Knob {
    /// Its name in a project
    pub id: &'static str,
    pub label: &'static str,
    min: f64,
    max: f64,
    /// Where it changes nothing
    pub initial: f64,
    scale: Scale,
}

const fn even(id: &'static str, label: &'static str, unit: &'static str, parts: f64) -> Knob {
    Knob {
        id,
        label,
        min: -12.0,
        max: 12.0,
        initial: 0.0,
        scale: Scale::Even(unit, parts),
    }
}

const fn factor(id: &'static str, label: &'static str) -> Knob {
    Knob {
        id,
        label,
        min: 0.25,
        max: 4.0,
        initial: 1.0,
        scale: Scale::Factor,
    }
}

static TUNE: Knob = even("tune", "Tune", "st", 10.0);
static LENGTH: Knob = factor("length", "Length");
static BODY: Knob = even("body", "Body", "dB", 2.0);
static FALL: Knob = factor("fall", "Fall");
static TONE: Knob = even("tone", "Tone", "dB", 2.0);

impl Knob {
    /// The least turn, as a share of the whole range
    pub fn step(&self) -> f64 {
        match self.scale {
            Scale::Even(_, parts) => 1.0 / ((self.max - self.min) * parts),
            Scale::Factor => 0.01,
        }
    }

    /// Where the knob stands for an amount, from 0 to 1
    pub fn place(&self, amount: f64) -> f64 {
        match self.scale {
            Scale::Even(..) => (amount - self.min) / (self.max - self.min),
            Scale::Factor => (amount / self.min).ln() / (self.max / self.min).ln(),
        }
    }

    /// The amount at a place, rounded as a project stores it
    pub fn amount(&self, place: f64) -> f64 {
        let place = place.clamp(0.0, 1.0);
        let (amount, parts) = match self.scale {
            Scale::Even(_, parts) => (self.min + place * (self.max - self.min), parts),
            Scale::Factor => (self.min * (self.max / self.min).powf(place), 1000.0),
        };
        js_round(amount * parts) / parts
    }

    pub fn text(&self, amount: f64) -> String {
        match self.scale {
            Scale::Even(unit, _) => {
                let sign = match amount {
                    0.0 => "",
                    ..0.0 => "−",
                    _ => "+",
                };
                format!("{sign}{} {unit}", fixed(amount.abs(), 1))
            }
            Scale::Factor => format!("{} %", fixed(js_round(amount * 100.0), 0)),
        }
    }
}

/// A sound that the patterns of a track play
pub struct Drum {
    /// The pitch that names it in a project
    pub pitch: u8,
    /// A pitch that the kit has no sound for has no name here.
    pub name: Option<&'static str>,
    pub knobs: Vec<&'static Knob>,
    /// Knobs beside each other
    pub columns: usize,
}

impl Kit {
    /// The controls of a sound: of the kick, the snare and the two hi-hats
    pub fn knobs(&self, pitch: u8) -> Vec<&'static Knob> {
        match drum_sound(pitch) {
            // The kick of Mielikki has one pitch, so nothing falls in it.
            36 if self.id == "cr-78" => vec![&TUNE, &LENGTH, &BODY],
            36 => vec![&TUNE, &LENGTH, &BODY, &FALL],
            38 => vec![&TUNE, &LENGTH],
            42 | 46 => vec![&TUNE, &LENGTH, &TONE],
            _ => Vec::new(),
        }
    }

    /// The sounds that a track plays: those of the kit in their order, then the other pitches
    pub fn drums(&self, project: &Project, track_id: &str) -> Vec<Drum> {
        let bank = pattern_bank(project, track_id);
        let notes = bank.iter().flat_map(|pattern| &pattern.notes);
        let mut used: BTreeSet<u8> = notes.map(|note| drum_sound(note.pitch)).collect();
        let sounds = self
            .sounds
            .iter()
            .map(|sound| (sound.pitches[0], sound.name));
        let mut found: Vec<_> = sounds
            .filter(|(pitch, _)| used.remove(pitch))
            .map(|(pitch, name)| (pitch, Some(name)))
            .collect();
        found.extend(used.into_iter().map(|pitch| (pitch, None)));
        let drum = |(pitch, name)| {
            let knobs = self.knobs(pitch);
            let columns = if is_hat(pitch) { knobs.len() } else { 2 };
            Drum {
                pitch,
                name,
                knobs,
                columns,
            }
        };
        found.into_iter().map(drum).collect()
    }
}

/// Columns of the volumes: one row, or two rows for more than five sounds
pub fn volume_columns(drums: usize) -> usize {
    if drums <= 5 { drums } else { drums.div_ceil(2) }
}
