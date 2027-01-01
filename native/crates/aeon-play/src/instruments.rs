//! The instruments that the player has, and one way to hold them all

use crate::block::Block;
use aeon_dsp::math::js_round;
use aeon_dsp::{Instrument, Note, Param, Program};
use aeon_project::{Arpeggio, Direction, Patch};

/// An instrument of any kind
pub trait Voice: Send {
    fn set(&mut self, index: usize, value: f64);
    fn set_bpm(&mut self, bpm: f64);
    fn add(&mut self, note: Note);
    /// Forget every note and fade all sound out within a few milliseconds.
    fn silence(&mut self);
    /// Replace the block, whose first frame is at `time` seconds.
    fn render(&mut self, block: &mut Block, time: f64);
}

impl<T: Instrument + Send> Voice for T {
    fn set(&mut self, index: usize, value: f64) {
        self.set_param(index, value);
    }
    fn set_bpm(&mut self, bpm: f64) {
        Instrument::set_bpm(self, bpm);
    }
    fn add(&mut self, note: Note) {
        Instrument::add(self, note);
    }
    fn silence(&mut self) {
        Instrument::silence(self);
    }
    fn render(&mut self, block: &mut Block, time: f64) {
        Instrument::render(self, &mut block.left, &mut block.right, time);
        block.mono = false;
    }
}

/// Says whether an instrument plays one note at a time, from the values of its controls by ID
type IsMono = fn(&dyn Fn(&str) -> f64) -> bool;

/// An instrument as the player finds it
pub struct Kind {
    /// The preset of the tracks that play it
    pub id: &'static str,
    pub params: &'static [Param],
    pub programs: &'static [Program],
    /// Controls that have a lane of their own, named `<instrument>.<control>`
    pub automated: &'static [&'static str],
    mono: IsMono,
    /// Picks the order of its random arpeggios, for an instrument that has an arpeggiator
    arpeggio_seed: Option<u32>,
    prepare: fn(),
    create: fn(rate: f64, bpm: f64) -> Box<dyn Voice>,
}

const fn kind<T: Instrument + Send + 'static>(
    id: &'static str,
    automated: &'static [&'static str],
    mono: IsMono,
    arpeggio_seed: Option<u32>,
) -> Kind {
    Kind {
        id,
        params: T::PARAMS,
        programs: T::PROGRAMS,
        automated,
        mono,
        arpeggio_seed,
        prepare: T::prepare,
        create: |rate, bpm| Box::new(T::new(rate, bpm)),
    }
}

/// `tests/instruments.rs` compares what is said here with the engines of the web version.
pub static KINDS: &[Kind] = &[kind::<ukko::Ukko>(
    "ukko",
    &[
        "subLevel", "cutoff", "reso", "l1Sync", "l1Rate", "l1Motion", "l1Cut",
    ],
    |value| value("mode") != 2.0,
    Some(5),
)];

/// Presets of sounds that the web version has and the player does not have yet
const MISSING: &[&str] = &[
    "acid",
    "c64",
    "general-midi",
    "ilmarinen",
    "ilmatar",
    "kullervo",
    "louhi",
    "midi",
    "otava",
    "sampo",
    "turso",
    "vipunen",
];

/// Steps of a whole note, by the position of the rate of an arpeggiator
const DIVISIONS: [u32; 6] = [4, 8, 12, 16, 24, 32];

impl Kind {
    pub fn index(&self, id: &str) -> Option<usize> {
        self.params.iter().position(|param| param.id == id)
    }

    /// A value for every control: the initial values, then the program, then the turned controls
    pub fn values(&self, patch: Option<&Patch>) -> Vec<f64> {
        let named = |patch: &Patch| self.programs.iter().find(|x| x.id == patch.program);
        let program = patch.and_then(named).or(self.programs.first());
        let mut values: Vec<f64> = self.params.iter().map(|param| param.initial).collect();
        for (index, value) in program.iter().flat_map(|program| program.values) {
            values[*index] = *value;
        }
        for (id, value) in patch.iter().flat_map(|patch| &patch.values) {
            if let Some(index) = self.index(id) {
                values[index] = *value;
            }
        }
        let limited = self.params.iter().zip(&values);
        limited.map(|(param, value)| limit(param, *value)).collect()
    }

    fn reader<'a>(&'a self, values: &'a [f64]) -> impl Fn(&str) -> f64 + 'a {
        |id| self.index(id).map_or(0.0, |index| js_round(values[index]))
    }

    /// Whether overlapping notes end the note before them and glide
    pub fn monophonic(&self, values: &[f64]) -> bool {
        (self.mono)(&self.reader(values))
    }

    /// The arpeggiator, if it is switched on
    pub fn arpeggio(&self, values: &[f64]) -> Option<Arpeggio> {
        let seed = self.arpeggio_seed?;
        let value = self.reader(values);
        let direction = match value("arpMode") as u32 {
            1 => Direction::Up,
            2 => Direction::Down,
            3 => Direction::UpDown,
            4 => Direction::Random,
            _ => return None,
        };
        Some(Arpeggio {
            direction,
            division: DIVISIONS
                .get(value("arpRate") as usize)
                .copied()
                .unwrap_or(16),
            octaves: value("arpOctaves").clamp(1.0, 4.0) as u32,
            gate: value("arpGate").clamp(5.0, 100.0),
            seed,
        })
    }

    /// A voice with its controls in place. It allocates, so never on the audio thread.
    pub fn voice(&self, rate: f64, bpm: f64, values: &[f64]) -> Box<dyn Voice> {
        (self.prepare)();
        let mut voice = (self.create)(rate, bpm);
        for (index, value) in values.iter().enumerate() {
            voice.set(index, *value);
        }
        voice
    }
}

/// A value inside the range of its control, and a whole number for a switch
pub fn limit(param: &Param, value: f64) -> f64 {
    let limited = value.clamp(param.min, param.max);
    if param.options.is_empty() {
        limited
    } else {
        js_round(limited)
    }
}

/// What a preset plays
#[derive(Clone, Copy)]
pub enum Sound {
    Kind(&'static Kind),
    /// The plain sound of a track without an instrument
    Pluck,
    /// The player does not have it yet, so the track is silent.
    Missing,
}

impl Sound {
    pub fn of(preset: Option<&str>) -> Self {
        let Some(preset) = preset else {
            return Self::Pluck;
        };
        if let Some(kind) = KINDS.iter().find(|kind| kind.id == preset) {
            Self::Kind(kind)
        } else if MISSING.contains(&preset) {
            Self::Missing
        } else {
            Self::Pluck
        }
    }
}
