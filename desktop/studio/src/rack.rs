//! The instruments of the song as modules, one for each track

mod drag;
mod layout;
#[rustfmt::skip]
mod look;
mod marks;
mod parts;
#[cfg(test)]
mod tests;
mod view;

pub use layout::{Room, TAKE_OVER};
pub use parts::{Choice, Paint};
pub use view::Rack;

use aeon_play::instruments::{HIISI, Kind, Sound};
use aeon_play::kits::Kit;
use aeon_project::{Plays, Track};

/// The name of a sound, its badge and the skin that it wears
pub struct Look {
    pub id: &'static str,
    pub name: &'static str,
    pub plays: Plays,
    /// Eight rows of eight pixels
    pub badge: [u8; 8],
    /// A track of recordings and the plain pluck look like the studio.
    pub skin: Option<&'static Skin>,
}

/// The colours of a module. `client/rack/skins.ts` says what each is for.
pub struct Skin {
    /// Names its marks
    pub name: &'static str,
    /// Whether light falls on the plate as a faint edge
    pub dark: bool,
    pub plate: u32,
    pub ink: u32,
    pub quiet: u32,
    pub field: u32,
    pub ruler: u32,
    pub strip: u32,
    pub line: u32,
    pub control: u32,
    pub focus: u32,
    pub label: u32,
    pub label_ink: u32,
    pub display: u32,
    pub display_ink: u32,
    pub display_quiet: u32,
    pub accent: u32,
    pub cap: u32,
    pub ring: u32,
    pub skirt: u32,
    pub pointer: u32,
}

/// External gear, which a melodic track and a drum track can play
const MIDI: &str = "midi";

/// The look of the sound that a track plays. An unknown one plays as the plain sound of its kind.
pub fn look_of(track: &Track) -> &'static Look {
    let (plays, preset) = (Plays::of(track), track.preset_id.as_deref());
    let plain = match plays {
        Plays::Drums => "tr-808",
        Plays::Notes => "pluck",
        Plays::Audio => "audio",
    };
    let find = |id: &str, own: bool| {
        let fits = |look: &&Look| look.plays == plays || (own && look.id == MIDI);
        look::LOOKS.iter().filter(fits).find(|look| look.id == id)
    };
    preset
        .and_then(|preset| find(preset, true))
        .or_else(|| find(plain, false))
        .expect("the plain sounds have a look")
}

/// Whether the player has a sound
fn available(look: &Look) -> bool {
    match look.plays {
        Plays::Drums => Kit::of(Some(look.id)).is_some(),
        Plays::Notes => !matches!(Sound::of(Some(look.id)), Sound::Missing),
        Plays::Audio => false,
    }
}

/// The sounds that the menu of a track offers. A track that is empty can become anything.
fn choices(track: &Track, empty: bool) -> Vec<&'static Look> {
    let plays = Plays::of(track);
    let offered =
        |look: &&Look| empty || look.plays == plays || (plays == Plays::Drums && look.id == MIDI);
    look::LOOKS.iter().filter(offered).collect()
}

/// The instrument whose controls a module shows
fn kind_of(track: &Track) -> Option<&'static Kind> {
    if Plays::of(track) != Plays::Notes {
        return None;
    }
    match Sound::of(track.preset_id.as_deref()) {
        Sound::Kind(kind) => Some(kind),
        _ => None,
    }
}

fn is_hiisi(kind: &Kind) -> bool {
    kind.id == HIISI.id
}
