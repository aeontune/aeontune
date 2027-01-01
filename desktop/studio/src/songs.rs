//! The example songs, which are built into the app, and what the screen has to know about a song.

use crate::session::Channel;
use aeon_files::{Home, shown};
use aeon_play::Desk;
use aeon_project::{History, Project, Track, TrackKind, compile};
use std::collections::{HashMap, HashSet};
use std::io::Cursor;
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
    /// The number of its pattern, or the name of its recording
    pub name: String,
    /// What it holds, for screen readers
    pub about: String,
    /// Steps through the shades of the color of the track
    pub shade: u32,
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

/// Read a song that is built in.
pub fn unpack(file: &[u8]) -> Result<Project, String> {
    aeon_files::read(Cursor::new(file), |error| error.to_string()).map(|file| file.project)
}

/// What people read as the instrument of a track
pub fn instrument(track: &Track) -> &'static str {
    if track.kind == TrackKind::Audio {
        return "Recordings";
    }
    let known = INSTRUMENTS
        .iter()
        .find(|(id, _)| Some(*id) == track.preset_id.as_deref());
    match known {
        Some((_, name)) => name,
        None if track.is_drums() => "Tuoni",
        None => "Glass pluck",
    }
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
                let number = number(&clip.pattern_id);
                clips.push(Clip {
                    track: index,
                    start: clip.start_tick,
                    end: clip.start_tick + clip.duration_ticks,
                    name: number.to_string(),
                    about: format!("Pattern {number}"),
                    shade: number,
                    notes: dashes(project, clip),
                });
            }
            for clip in project
                .audio_clips
                .iter()
                .filter(|x| x.track_id == track.id)
            {
                let recording = project.recordings.iter().find(|x| x.id == clip.audio_id);
                let name = recording.map_or("", |x| x.name.as_str());
                clips.push(Clip {
                    track: index,
                    start: clip.start_tick,
                    end: clip.start_tick + clip.duration_ticks,
                    name: name.into(),
                    about: format!("Recording {name}"),
                    shade: 1,
                    notes: Vec::new(),
                });
            }
        }
        Self {
            clips,
            bar,
            duration: compile(project).duration.max(1),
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

/// Whether two steps of a song have the same picture, as after a turn in the mixer
fn same_picture(a: &Project, b: &Project) -> bool {
    let track = |track: &Track| (track.id.clone(), track.preset_id.clone(), track.channel);
    a.patterns.len() == b.patterns.len()
        && a.patterns
            .iter()
            .zip(&b.patterns)
            .all(|(a, b)| Arc::ptr_eq(a, b))
        && a.clips == b.clips
        && a.audio_clips == b.audio_clips
        && a.recordings == b.recordings
        && (a.duration_ticks, a.song_end_tick) == (b.duration_ticks, b.song_end_tick)
        && a.tracks.iter().map(track).eq(b.tracks.iter().map(track))
}

/// Where a song comes from
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Origin {
    BuiltIn(usize),
    /// It has no file yet.
    New,
    File(Home),
}

impl Origin {
    pub fn file(&self) -> Option<&Home> {
        match self {
            Self::File(home) => Some(home),
            _ => None,
        }
    }

    pub fn about(&self) -> String {
        match self {
            Self::BuiltIn(_) => "Example song".into(),
            Self::New => "Not in a file yet".into(),
            Self::File(Home { path, .. }) => shown(path),
        }
    }
}

/// An open song
pub struct Song {
    pub origin: Origin,
    pub history: History,
    /// The step that is in the file, or nothing where the file has none of them
    saved: Option<Arc<Project>>,
    edited: bool,
    /// The names of the recordings without a sound
    pub missing: Vec<String>,
    /// What is heard and shown: the project, also while a knob is still in the hand
    pub project: Arc<Project>,
    /// The channel of the mixer that is being turned. It becomes one step when it is let go.
    pub turning: Option<Channel>,
    pub picture: Arc<Picture>,
    /// The first and the last bar of the loop, counted from 1
    pub loop_bars: (u32, u32),
    /// Where the song starts to play
    pub cursor: u32,
}

impl Song {
    pub fn new(project: Project, origin: Origin) -> Self {
        let picture = Picture::new(&project);
        let history = History::new(project);
        Self {
            origin,
            loop_bars: (1, picture.end.clamp(1, 4)),
            cursor: 0,
            project: Arc::clone(history.current()),
            saved: Some(Arc::clone(history.current())),
            edited: false,
            missing: Vec::new(),
            history,
            turning: None,
            picture: Arc::new(picture),
        }
    }

    /// A song with changes that are in no file
    pub fn unsaved(project: Project, home: Option<Home>) -> Self {
        let mut song = Self::new(project, home.map_or(Origin::New, Origin::File));
        song.forget_saved();
        song
    }

    /// The file does not have everything of the song, whatever Undo does.
    pub fn forget_saved(&mut self) {
        self.saved = None;
        self.edited = true;
    }

    /// Whether the song has something that its file does not have
    pub fn is_edited(&self) -> bool {
        self.edited || self.turning.is_some()
    }

    /// A step of the song was written to a file. It may have gone on since then.
    pub fn was_saved(&mut self, project: Arc<Project>, home: Home) {
        self.origin = Origin::File(home);
        self.saved = Some(project);
        self.compare();
    }

    fn compare(&mut self) {
        let now = self.history.current();
        self.edited = !self.saved.as_ref().is_some_and(|saved| {
            // Undo gives a step that comes back a revision of its own.
            saved.revision_id == now.revision_id || {
                let mut saved = Project::clone(saved);
                saved.revision_id = now.revision_id;
                saved == **now
            }
        });
    }

    /// Show what the history has now, after a step of it. The marker and the pins stay in the song.
    pub fn refresh(&mut self) {
        self.compare();
        let before = std::mem::replace(&mut self.project, Arc::clone(self.history.current()));
        if same_picture(&before, &self.project) {
            return;
        }
        let picture = Picture::new(&self.project);
        let (start, end) = self.loop_bars;
        let end = end.clamp(1, picture.end.max(1));
        self.loop_bars = (start.min(end), end);
        self.cursor = self.cursor.min(picture.duration - 1);
        self.picture = Arc::new(picture);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_song_opens_and_has_its_picture() {
        for ((name, file), (bars, silent)) in BUILT_IN.iter().zip([(52, 0), (40, 3), (40, 2)]) {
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
        assert_eq!(instrument(&project.tracks[0]), "Kaleva");
        let mut track = project.tracks[3].clone();
        track.preset_id = None;
        assert_eq!(instrument(&track), "Glass pluck");
        track.channel = 9;
        assert_eq!(instrument(&track), "Tuoni");
        assert!(unpack(b"no archive").is_err());
    }

    #[test]
    fn recordings_are_in_the_picture_and_say_that_they_are_silent() {
        let project = aeon_project::parse(
            r#"{"schemaVersion":2,"projectId":"song","title":"Take","revisionId":0,"ppq":480,
            "durationTicks":7680,"tempoMap":[{"startTick":0,"bpm":120}],
            "meterMap":[{"startTick":0,"numerator":4,"denominator":4}],
            "key":{"root":0,"mode":"minor"},"patterns":[],"clips":[],"sections":[],"harmony":[],
            "tracks":[{"id":"voice","name":"Voice","kind":"audio","presetId":"audio","role":"fx","channel":0,
            "muted":false,"solo":false,"gain":1,"pan":0,"locked":false}],
            "audio":[{"id":"take","name":"First take","file":{"sha256":
            "4ca9f8d483b5c4daa1ba867cc57f1e4b8e4313901a08e91fdc6169a754a6f296","bytes":99,
            "format":"wav"},"frames":48000,"sampleRate":48000,"channels":1,"peaks":[9]}],
            "audioClips":[{"id":"clip","trackId":"voice","audioId":"take","startTick":1920,
            "durationTicks":960,"offsetFrames":0}]}"#,
        )
        .unwrap();
        let picture = Picture::new(&project);
        assert_eq!(picture.clips[0].about, "Recording First take");
        assert_eq!((picture.clips[0].start, picture.clips[0].end), (1920, 2880));
        assert_eq!(picture.missing, [0].into());
        assert_eq!(instrument(&project.tracks[0]), "Recordings");
    }
}
