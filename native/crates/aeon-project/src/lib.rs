//! The project model of AeonTune. It is a port of `shared/` in the repository, and a change of
//! either goes into both. `tests/cases.json` comes from the TypeScript and holds them together.
//!
//! Nothing here knows files, threads, a platform or an interface.

mod articulation;
mod automation;
mod compile;
mod groups;
mod lyrics;
mod model;
mod text;
mod validate;

pub use articulation::{Arpeggio, Direction, arpeggiate, monophonic};
pub use automation::{automation_value, holds_at, lane_of_pan, line_points, stepped_value};
pub use compile::{Arrangement, PlayedClip, PlayedNote, PlayedSection, PlayedTrack, compile};
pub use groups::{Silences, Switches, group_filter, sidechain_sources, silences};
pub use lyrics::{SungLyric, sung_lyrics};
pub use model::*;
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
