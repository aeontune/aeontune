//! The example songs, which are built into the app, and what the screen has to know about a song.

use aeon_play::Desk;
use aeon_project::{Project, compile, parse};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::sync::Arc;

pub const BUILT_IN: [(&str, &[u8]); 3] = [
    (
        "Warehouse Sunrise",
        include_bytes!("../../../examples/songs/warehouse-sunrise.aeon"),
    ),
    (
        "Pocket Quest",
        include_bytes!("../../../examples/songs/pocket-quest.aeon"),
    ),
    (
        "Clockwork Picnic",
        include_bytes!("../../../examples/songs/clockwork-picnic.aeon"),
    ),
];

const NOTES: [&str; 12] = [
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];
/// The preset of a track and the name that people read, as `client/drum-sounds.ts` and the engines
/// have them. `tools/desktop-names.test.ts` compares them.
const INSTRUMENTS: [(&str, &str); 22] = [
    ("tr-808", "Tuoni"),
    ("tr-909", "Kaleva"),
    ("cr-78", "Mielikki"),
    ("tr-606", "Sampsa"),
    ("chip", "Chip"),
    ("sid", "Ahjo Vasara"),
    ("hex", "Hex"),
    ("kohina", "Kohina"),
    ("gm", "GM"),
    ("acid", "Hiisi"),
    ("c64", "Ahjo Kantele"),
    ("general-midi", "General MIDI"),
    ("ilmarinen", "Ilmarinen"),
    ("ilmatar", "Ilmatar"),
    ("kullervo", "Kullervo"),
    ("louhi", "Louhi"),
    ("midi", "MIDI"),
    ("otava", "Otava"),
    ("sampo", "Sampo"),
    ("turso", "Turso"),
    ("ukko", "Ukko"),
    ("vipunen", "Vipunen"),
];

/// A note as a clip shows it, in shares of the picture
#[derive(Debug, PartialEq)]
pub struct Dash {
    pub left: f32,
    pub top: f32,
    pub width: f32,
}

pub struct Clip {
    /// The index of its track
    pub track: usize,
    pub start: u32,
    pub end: u32,
    pub number: u32,
    pub notes: Vec<Dash>,
}

/// What stays the same while the mixer changes
pub struct Picture {
    pub clips: Vec<Clip>,
    pub bar: u32,
    /// Ticks that play
    pub duration: u32,
    /// Bars that the song has room for, and the bar where it ends
    pub bars: u32,
    pub end: u32,
    /// Tracks whose instrument the player does not have yet
    pub missing: HashSet<usize>,
}

/// Unpack an `.aeon` file without recordings.
pub fn unpack(file: &[u8]) -> Result<Project, String> {
    let mut archive =
        zip::ZipArchive::new(std::io::Cursor::new(file)).map_err(|error| error.to_string())?;
    let mut entry = archive
        .by_name("project.json")
        .map_err(|error| error.to_string())?;
    let mut json = String::new();
    entry
        .read_to_string(&mut json)
        .map_err(|error| error.to_string())?;
    parse(&json).map_err(|error| error.0)
}

pub fn instrument(preset: Option<&str>, drums: bool) -> &'static str {
    let known = INSTRUMENTS.iter().find(|(id, _)| Some(*id) == preset);
    known.map_or(if drums { "Tuoni" } else { "Glass pluck" }, |(_, name)| {
        name
    })
}

pub fn key_name(project: &Project) -> String {
    let mode = match project.key.mode {
        aeon_project::Mode::Major => "maj",
        aeon_project::Mode::Minor => "min",
    };
    format!("{} {mode}", NOTES[usize::from(project.key.root) % 12])
}

/// The notes of a clip in 72 columns and a row for each key of the octave, as `PatternArtwork` of
/// `client/arrangement-editor.tsx` draws them
fn dashes(project: &Project, clip: &aeon_project::Clip) -> Vec<Dash> {
    let Some(pattern) = project.patterns.iter().find(|x| x.id == clip.pattern_id) else {
        return Vec::new();
    };
    let size = clip.duration_ticks;
    let mut shown: HashMap<(u32, i32), usize> = HashMap::new();
    let mut dashes: Vec<Dash> = Vec::new();
    for note in pattern.notes.iter().filter(|note| note.start_tick < size) {
        let column = (u64::from(note.start_tick) * 72 / u64::from(size)) as u32;
        let key = (i32::from(note.pitch) + i32::from(clip.transpose)).rem_euclid(12);
        let share = |ticks: u32| ticks as f32 / size as f32;
        let dash = Dash {
            left: share(note.start_tick),
            top: (11 - key) as f32 * 0.083,
            width: share(note.duration_ticks.min(size - note.start_tick)),
        };
        match shown.get(&(column, key)) {
            Some(&at) if dashes[at].width >= dash.width => {}
            Some(&at) => dashes[at] = dash,
            None => {
                shown.insert((column, key), dashes.len());
                dashes.push(dash);
            }
        }
    }
    dashes
}

impl Picture {
    pub fn new(project: &Project) -> Self {
        let bar = project.ppq * 4;
        let missing: HashSet<&str> = Desk::missing(project).map(|x| x.id.as_str()).collect();
        // The timeline counts the patterns of the whole song.
        let number = |id: &str| {
            let at = project.patterns.iter().position(|x| x.id == id);
            at.map_or(1, |at| at as u32 + 1)
        };
        let mut clips = Vec::new();
        for (index, track) in project.tracks.iter().enumerate() {
            for clip in project.clips.iter().filter(|x| x.track_id == track.id) {
                clips.push(Clip {
                    track: index,
                    start: clip.start_tick,
                    end: clip.start_tick + clip.duration_ticks,
                    number: number(&clip.pattern_id),
                    notes: dashes(project, clip),
                });
            }
        }
        Self {
            clips,
            bar,
            duration: compile(project).duration,
            bars: project.duration_ticks.div_ceil(bar),
            end: project
                .song_end_tick
                .unwrap_or(project.duration_ticks)
                .div_ceil(bar),
            missing: (0..project.tracks.len())
                .filter(|&at| missing.contains(project.tracks[at].id.as_str()))
                .collect(),
        }
    }
}

/// An open song. The project has the changes of the mixer, which last until the app ends.
pub struct Song {
    pub project: Arc<Project>,
    pub picture: Arc<Picture>,
    /// The first and the last bar of the loop, counted from 1
    pub loop_bars: (u32, u32),
    /// Where the song starts to play
    pub cursor: u32,
}

impl Song {
    pub fn new(project: Project) -> Self {
        let picture = Picture::new(&project);
        Self {
            loop_bars: (1, picture.end.clamp(1, 4)),
            cursor: 0,
            project: Arc::new(project),
            picture: Arc::new(picture),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_song_opens_and_has_its_picture() {
        for ((name, file), (bars, silent)) in BUILT_IN.iter().zip([(52, 10), (40, 9), (40, 8)]) {
            let project = unpack(file).unwrap();
            assert_eq!(project.title, *name);
            let picture = Picture::new(&project);
            assert_eq!((picture.bars, picture.end), (bars, bars), "{name}");
            assert_eq!(picture.duration, bars * picture.bar);
            assert_eq!(picture.clips.len(), project.clips.len());
            // Fewer are silent when an instrument of these songs is added.
            assert_eq!(picture.missing.len(), silent, "{name}");
            for dash in picture.clips.iter().flat_map(|clip| &clip.notes) {
                assert!((0.0..1.0).contains(&dash.left) && (0.0..1.0).contains(&dash.top));
                assert!(dash.width > 0.0 && dash.left + dash.width < 1.001);
            }
        }
        let project = unpack(BUILT_IN[0].1).unwrap();
        assert_eq!(key_name(&project), "D min");
        assert_eq!(instrument(Some("tr-909"), true), "Kaleva");
        assert_eq!(instrument(None, false), "Glass pluck");
        assert!(unpack(b"no archive").is_err());
    }
}
