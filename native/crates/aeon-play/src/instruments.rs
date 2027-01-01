//! The instruments that the player has, and one way to hold them all

use crate::block::Block;
use aeon_dsp::math::js_round;
use aeon_dsp::{Instrument, Note, Param, Program};
use aeon_project::{Arpeggio, Direction, Patch, Track, Wave};
use hiisi::{Hiisi, Line};

/// How hard a note is played, for an instrument with accents in place of a velocity
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stroke {
    pub accent: bool,
    /// Of the velocity lane, where 1 changes nothing
    pub level: f64,
}

/// An instrument of any kind
pub trait Voice: Send {
    fn set(&mut self, index: usize, value: f64);
    fn set_bpm(&mut self, bpm: f64);
    fn add(&mut self, note: Note, stroke: Stroke);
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
    fn add(&mut self, note: Note, _stroke: Stroke) {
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

/// Hiisi, whose accents a note of other instruments cannot say
struct Bass(Hiisi);

impl Voice for Bass {
    fn set(&mut self, index: usize, value: f64) {
        self.0.set_param(index, value);
    }
    fn set_bpm(&mut self, _bpm: f64) {}
    fn add(&mut self, note: Note, stroke: Stroke) {
        self.0.play(Line {
            id: note.id,
            start: note.start,
            end: note.end,
            pitch: note.pitch,
            accent: stroke.accent,
            slide: note.slide_from.is_some(),
            level: stroke.level,
        });
    }
    fn silence(&mut self) {
        Instrument::silence(&mut self.0);
    }
    fn render(&mut self, block: &mut Block, time: f64) {
        Instrument::render(&mut self.0, &mut block.left, &mut block.right, time);
        block.mono = true;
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
    /// Controls that have a lane of their own, named `<instrument>.<control>`, or as the control
    /// for Hiisi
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
pub static KINDS: &[Kind] = &[
    kind::<otava::Otava>("otava", &[], |value| value("voiceMode") > 0.0, Some(7)),
    kind::<ukko::Ukko>(
        "ukko",
        &[
            "subLevel", "cutoff", "reso", "l1Sync", "l1Rate", "l1Motion", "l1Cut",
        ],
        |value| value("mode") != 2.0,
        Some(5),
    ),
    kind::<louhi::Louhi>(
        "louhi",
        &[
            "bar16",
            "bar513",
            "bar8",
            "percussion",
            "percussionDecay",
            "strike",
            "cutoff",
            "speed",
        ],
        |value| value("mode") == 1.0,
        Some(7),
    ),
    kind::<kullervo::Kullervo>("kullervo", &[], |value| value("voiceMode") > 0.0, Some(11)),
    kind::<ilmarinen::Ilmarinen>("ilmarinen", &["tone"], |value| value("voices") == 0.0, None),
    kind::<c64::C64>("c64", &[], |value| value("mode") <= 1.0, None),
];

/// Hiisi, which has a panel in place of programs
pub static HIISI: Kind = Kind {
    id: "acid",
    params: Hiisi::PARAMS,
    programs: Hiisi::PROGRAMS,
    automated: &["cutoff", "resonance", "envMod", "decay", "accent"],
    mono: |_| true,
    arpeggio_seed: None,
    prepare: Hiisi::prepare,
    create: |rate, bpm| Box::new(Bass(Hiisi::new(rate, bpm))),
};

/// Presets of sounds that the web version has and the player does not have yet
const MISSING: &[&str] = &[
    "general-midi",
    "ilmatar",
    "midi",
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

    /// The values of a track
    pub fn track_values(&self, track: &Track) -> Vec<f64> {
        if !self.is_hiisi() {
            return self.values(track.patch.as_ref());
        }
        let panel = track.hiisi.unwrap_or_default();
        let wave = f64::from(u8::from(panel.wave == Wave::Square));
        let values = [
            panel.cutoff,
            panel.resonance,
            panel.env_mod,
            panel.decay,
            panel.accent,
            panel.tuning,
            wave,
        ];
        let limited = self.params.iter().zip(values);
        limited.map(|(param, value)| limit(param, value)).collect()
    }

    fn is_hiisi(&self) -> bool {
        self.id == HIISI.id
    }

    /// The name of the lane of a control
    pub fn lane(&self, control: &str) -> String {
        if self.is_hiisi() {
            control.into()
        } else {
            format!("{}.{control}", self.id)
        }
    }

    /// Whether the lanes are read a block ahead, as a note of an engine hears them
    pub fn ahead(&self) -> bool {
        !self.is_hiisi()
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
        let mut kinds = KINDS.iter().chain([&HIISI]);
        if let Some(kind) = kinds.find(|kind| kind.id == preset) {
            Self::Kind(kind)
        } else if MISSING.contains(&preset) {
            Self::Missing
        } else {
            Self::Pluck
        }
    }
}
