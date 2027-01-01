//! The project model of AeonTune. It is a port of `shared/` in the repository, and a change of
//! either goes into both. `tests/cases.json` comes from the TypeScript and holds them together.
//!
//! Nothing here knows files, threads, a platform or an interface.

mod articulation;
mod automation;
mod compile;
mod edits;
mod groups;
mod history;
mod lyrics;
mod midi;
mod model;
mod patterns;
mod ranges;
mod sampler;
mod text;
mod validate;

pub use articulation::{Arpeggio, Direction, arpeggiate, monophonic};
pub use automation::{
    LoopPlace, Take, automation_value, holds_at, lane_of_pan, line_points, move_point, pan_of_lane,
    put_point, record_lane, record_steps, simplify_lane, stepped_value,
};
pub use compile::{Arrangement, PlayedClip, PlayedNote, PlayedSection, PlayedTrack, compile};
pub use edits::*;
pub use groups::{
    Landing, Silences, Switches, can_join, can_listen, group_filter, landing, sidechain_sources,
    silences,
};
pub use history::History;
pub use lyrics::{LineFields, LyricsChange, SungLyric, sung_lyrics};
pub use midi::midi_file;
pub use model::*;
pub use patterns::{
    PatternCell, clip_repeats, pattern_bank, pattern_cells, pattern_numbers, pattern_song,
    repeat_ticks,
};
pub use ranges::{BarRange, NewChord, NewNote, plays_mono, range_chords, range_notes};
pub use sampler::{
    FIRST_LOOP, FIRST_SLICE_PITCH, LOOP_PPQ, loop_notes, loop_pattern, pattern_loop, plays_loop,
    track_loop,
};
pub use validate::{parse, validate};

/// Why something is not a project, in the words of the web version
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Invalid(pub String);

impl std::fmt::Display for Invalid {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Invalid project {}", self.0)
    }
}

impl std::error::Error for Invalid {}
