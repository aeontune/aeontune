//! What a project holds. The names in JSON are those of the web version, and a part that is left
//! out there is left out here.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Arc;

pub const SCHEMA_VERSION: u32 = 2;
pub const MAX_TICK: f64 = 0x0fff_ffff as f64;
pub const MAX_EVENTS: usize = 200_000;
/// Colors of tracks
pub const COLORS: usize = 12;
pub const MAX_LANE_POINTS: usize = 4096;
pub const DEFAULT_MASTER_GAIN: f64 = 0.7;
/// The sound that an audio track names in place of an instrument
pub const AUDIO_PRESET: &str = "audio";
/// The preset of a track whose instrument is the slice sampler
pub const SAMPLER_PRESET: &str = "sampo";
/// The channel that makes a track a drum track
pub const DRUM_CHANNEL: u8 = 9;

fn no(value: &bool) -> bool {
    !value
}

/// The choices that a project names by a word
macro_rules! words {
    ($(#[$meta:meta])* $name:ident { $($item:ident = $word:literal),+ $(,)? }) => {
        $(#[$meta])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
        pub enum $name { $(#[serde(rename = $word)] $item),+ }

        impl $name {
            pub const ALL: &'static [Self] = &[$(Self::$item),+];

            pub fn word(self) -> &'static str {
                match self { $(Self::$item => $word),+ }
            }

            pub fn from_word(word: &str) -> Option<Self> {
                match word { $($word => Some(Self::$item),)+ _ => None }
            }
        }
    };
}

words!(Origin { User = "user", Generated = "generated" });
words!(PatternType { Drums = "drums", Mono = "mono", Piano = "piano" });
words!(Editor { Drums = "drums", Piano = "piano", Mono = "mono", Chords = "chords" });
words!(Workflow { Pattern = "pattern", Timeline = "timeline" });
words!(
    /// A MIDI track plays notes with an instrument. An audio track plays recordings.
    TrackKind { Midi = "midi", Audio = "audio" }
);
words!(FilterMode { LowPass = "lowpass", HighPass = "highpass" });
words!(Mode { Major = "major", Minor = "minor" });
words!(Wave { Saw = "saw", Square = "square" });
words!(SoundFormat { Wav = "wav", Mp3 = "mp3", Rx2 = "rx2", Rex = "rex", Rcy = "rcy" });
words!(SliceSource {
    File = "file",
    Transients = "transients",
    Quarters = "1/4",
    Eighths = "1/8",
    Sixteenths = "1/16",
});
words!(VocalScale {
    Chromatic = "chromatic",
    Major = "major",
    Minor = "minor",
    HarmonicMinor = "harmonicMinor",
    MajorPentatonic = "majorPentatonic",
    MinorPentatonic = "minorPentatonic",
});
words!(SectionRole {
    Intro = "intro",
    Verse = "verse",
    PreChorus = "pre-chorus",
    Chorus = "chorus",
    Bridge = "bridge",
    A = "a",
    B = "b",
    C = "c",
    Breakdown = "breakdown",
    Build = "build",
    Drop = "drop",
    Outro = "outro",
});

impl SoundFormat {
    /// The most bytes of a sound
    pub fn max_bytes(self) -> f64 {
        let megabytes = if self == Self::Wav { 256.0 } else { 64.0 };
        megabytes * 1024.0 * 1024.0
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub pitch: u8,
    pub velocity: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slide: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accent: Option<bool>,
    /// What a speaking instrument says on the note
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lyric: Option<String>,
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub origin: Origin,
    pub locked: bool,
}

/// A point of a lane. From 0 to 1, or a value of the control in a lane of an engine.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub tick: u32,
    pub value: f64,
    /// The value stays until the next point and jumps there. A line leads there without it.
    #[serde(default, skip_serializing_if = "no")]
    pub hold: bool,
}

/// Lanes by their name
pub type Automation = BTreeMap<String, Vec<Point>>;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Filter {
    pub enabled: bool,
    pub mode: FilterMode,
    pub cutoff: f64,
    pub resonance: f64,
}

impl Filter {
    pub const OPEN: Self = Self {
        enabled: true,
        mode: FilterMode::LowPass,
        cutoff: 1.0,
        resonance: 0.0,
    };
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct LowCut {
    /// From 0, which takes nothing away, to 1
    pub cutoff: f64,
    /// Decibels per octave: 12, 24 or 48
    pub slope: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EqBand {
    pub hz: f64,
    pub gain_db: f64,
    /// Only on a bell
    #[serde(skip_serializing_if = "Option::is_none")]
    pub q: Option<f64>,
}

/// The bands from low to high: a shelf at each end and two bells between them
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Eq {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub low: Option<EqBand>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub low_mid: Option<EqBand>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub high_mid: Option<EqBand>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub high: Option<EqBand>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tone {
    #[serde(default, skip_serializing_if = "no")]
    pub bypass: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub low_cut: Option<LowCut>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub eq: Option<Eq>,
    /// Percent of the difference between the sides that is kept
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    /// Percent of a difference that is made from the middle
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spread: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Effect {
    pub id: String,
    pub bypass: bool,
    /// Percent of the effect against the sound that comes in
    pub mix: f64,
    #[serde(flatten)]
    pub kind: EffectKind,
}

/// Every setting is a whole number in its unit.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum EffectKind {
    Delay {
        time_ms: f64,
        feedback: f64,
    },
    Overdrive {
        drive_db: f64,
    },
    Reverb {
        decay_ms: f64,
        damping: f64,
        pre_delay_ms: f64,
    },
    Compressor {
        threshold_db: f64,
        ratio: f64,
        attack_ms: f64,
        release_ms: f64,
        makeup_db: f64,
        /// The track or the group that it listens to. Without it, its own channel.
        #[serde(skip_serializing_if = "Option::is_none")]
        sidechain_track_id: Option<String>,
    },
    Vocal {
        root: u8,
        scale: VocalScale,
        tune: f64,
        speed_ms: f64,
        de_ess: f64,
        compress: f64,
        double: f64,
    },
}

/// The panel of Hiisi
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HiisiPanel {
    pub wave: Wave,
    pub tuning: f64,
    pub cutoff: f64,
    pub resonance: f64,
    pub env_mod: f64,
    pub decay: f64,
    pub accent: f64,
}

impl Default for HiisiPanel {
    fn default() -> Self {
        Self {
            wave: Wave::Saw,
            tuning: 0.0,
            cutoff: 0.35,
            resonance: 0.75,
            env_mod: 0.5,
            decay: 0.35,
            accent: 0.6,
        }
    }
}

/// The program of an engine and the controls that were turned away from it
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Patch {
    pub program: String,
    pub values: BTreeMap<String, f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Slice {
    pub start: u32,
    pub frames: u32,
    pub tick: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pitch: Option<i8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pan: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SamplerLoop {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub audio_id: String,
    pub start: u32,
    pub frames: u32,
    pub length_ticks: u32,
    pub source: SliceSource,
    pub sensitivity: f64,
    pub slices: Vec<Slice>,
}

/// A loop of a track beside its first one
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FurtherLoop {
    pub id: String,
    #[serde(flatten)]
    pub sampler: SamplerLoop,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub name: String,
    pub kind: TrackKind,
    pub role: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub editor: Option<Editor>,
    /// Tracks without it use the timeline.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workflow: Option<Workflow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<u8>,
    pub preset_id: Option<String>,
    pub channel: u8,
    pub muted: bool,
    pub solo: bool,
    pub gain: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trim_db: Option<f64>,
    pub pan: f64,
    pub locked: bool,
    #[serde(default, skip_serializing_if = "Automation::is_empty")]
    pub automation: Automation,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub effects: Vec<Effect>,
    /// The name of the field is older than the name of the instrument.
    #[serde(rename = "tb303", skip_serializing_if = "Option::is_none")]
    pub hiisi: Option<HiisiPanel>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patch: Option<Patch>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sampler: Option<SamplerLoop>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub more_loops: Vec<FurtherLoop>,
    /// Gain of the sounds of a drum machine by pitch
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drum_levels: Option<BTreeMap<u8, f64>>,
    /// Turned controls of the sounds of a drum machine, by pitch and name
    #[serde(
        default,
        skip_serializing_if = "BTreeMap::is_empty",
        deserialize_with = "crate::validate::read_shapes"
    )]
    pub drum_shapes: BTreeMap<u8, BTreeMap<&'static str, f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tone: Option<Tone>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filter: Option<Filter>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
}

/// Names of the lanes that move the filter of a channel
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FilterLanes {
    pub cutoff: &'static str,
    pub resonance: &'static str,
}

impl FilterLanes {
    pub const PLAIN: Self = Self {
        cutoff: "cutoff",
        resonance: "resonance",
    };
    /// On a track whose `cutoff` and `resonance` belong to its sound
    pub const CHANNEL: Self = Self {
        cutoff: "channel.cutoff",
        resonance: "channel.resonance",
    };
}

impl Track {
    pub fn is_drums(&self) -> bool {
        self.channel == DRUM_CHANNEL
    }

    /// Whether the lanes turn the filter of the sound itself
    pub fn has_own_filter(&self) -> bool {
        matches!(self.preset_id.as_deref(), Some("acid" | "turso"))
    }

    /// The lanes that the sound plays. A track keeps its other lanes without playing them.
    pub fn lanes(&self) -> &'static [&'static str] {
        if self.has_own_filter() {
            &[
                "volume",
                "pan",
                "lowCut",
                "channel.cutoff",
                "channel.resonance",
                "cutoff",
                "resonance",
                "envMod",
                "decay",
                "accent",
                "velocity",
            ]
        } else {
            &["volume", "pan", "lowCut", "cutoff", "resonance", "velocity"]
        }
    }

    pub fn filter_lanes(&self) -> FilterLanes {
        if self.has_own_filter() {
            FilterLanes::CHANNEL
        } else {
            FilterLanes::PLAIN
        }
    }

    /// The filter that the track plays through. The lanes of a channel filter beside the one of
    /// the sound are heard also where nobody has switched that filter on.
    pub fn played_filter(&self) -> Option<Filter> {
        let lanes = FilterLanes::CHANNEL;
        let moved = [lanes.cutoff, lanes.resonance]
            .iter()
            .any(|lane| self.automation.get(*lane).is_some_and(|x| !x.is_empty()));
        self.filter
            .or((moved && self.has_own_filter()).then_some(Filter::OPEN))
    }
}

/// Several tracks behind one channel
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: String,
    pub name: String,
    pub muted: bool,
    pub solo: bool,
    pub gain: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trim_db: Option<f64>,
    pub pan: f64,
    #[serde(default, skip_serializing_if = "Automation::is_empty")]
    pub automation: Automation,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filter: Option<Filter>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tone: Option<Tone>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub effects: Vec<Effect>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pattern {
    pub id: String,
    pub length_ticks: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub number: Option<u32>,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<PatternType>,
    /// The track whose bank keeps the pattern while it is not placed
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track_id: Option<String>,
    /// The loop of a slice sampler that the notes play
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loop_id: Option<String>,
    pub notes: Vec<Note>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub id: String,
    pub track_id: String,
    pub pattern_id: String,
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub repeat: bool,
    pub transpose: i16,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SoundFile {
    pub sha256: String,
    pub bytes: u32,
    pub format: SoundFormat,
}

/// A recording. Its bytes are beside the project.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recording {
    pub id: String,
    pub name: String,
    pub file: SoundFile,
    pub frames: u32,
    pub sample_rate: u32,
    pub channels: u8,
    /// The loudest sample of each slice, 0 to 255
    pub peaks: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioClip {
    pub id: String,
    pub track_id: String,
    pub audio_id: String,
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub offset_frames: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gain_db: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fade_in_ticks: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fade_out_ticks: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Section {
    pub id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manual_duration: Option<bool>,
    pub role: SectionRole,
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub energy: f64,
    pub chord_ids: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chord {
    pub id: String,
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub root: u8,
    pub quality: String,
    pub extensions: Vec<u8>,
    pub inversion: u8,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub id: String,
    pub text: String,
    pub start_tick: u32,
    pub duration_ticks: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tempo {
    pub start_tick: u32,
    pub bpm: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Meter {
    pub start_tick: u32,
    pub numerator: u8,
    pub denominator: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Key {
    pub root: u8,
    pub mode: Mode,
}

/// A song. Only `validate` makes one, so everything in it holds together.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub schema_version: u32,
    pub project_id: String,
    pub title: String,
    pub revision_id: u64,
    /// Ticks of a quarter note: 480 or 960
    pub ppq: u32,
    pub duration_ticks: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub song_end_tick: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub master_gain: Option<f64>,
    pub tempo_map: [Tempo; 1],
    pub meter_map: [Meter; 1],
    pub key: Key,
    pub tracks: Vec<Track>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<Group>,
    /// Songs of an undo history share the patterns that are the same in them.
    pub patterns: Vec<Arc<Pattern>>,
    pub clips: Vec<Clip>,
    pub sections: Vec<Section>,
    pub harmony: Vec<Chord>,
    #[serde(rename = "audio", skip_serializing_if = "Vec::is_empty")]
    pub recordings: Vec<Recording>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub audio_clips: Vec<AudioClip>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub lyrics: Vec<LyricLine>,
}

impl Project {
    pub fn bpm(&self) -> f64 {
        self.tempo_map[0].bpm
    }

    pub fn seconds_per_tick(&self) -> f64 {
        60.0 / self.bpm() / f64::from(self.ppq)
    }
}

impl AudioClip {
    /// Make the fades fit into the clip. Fades that would cross both shrink by the same share, so
    /// that they meet and keep their proportion.
    pub(crate) fn fit_fades(&mut self) {
        let [start, end] = [self.fade_in_ticks, self.fade_out_ticks].map(|x| x.unwrap_or(0));
        let total = u64::from(start) + u64::from(end);
        let length = self.duration_ticks;
        if total <= u64::from(length) {
            return;
        }
        let share = f64::from(start) * f64::from(length) / total as f64;
        let start = aeon_dsp::math::js_round(share) as u32;
        self.fade_in_ticks = Some(start);
        self.fade_out_ticks = Some(length - start);
    }
}
