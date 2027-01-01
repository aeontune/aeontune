//! What the screens share: the open song, where it plays and what the mixer does to it. The rules
//! of the transport are those of `client/playback.tsx`.

use crate::songs::{BUILT_IN, Origin, Song, unpack};
use aeon_devices::{Notice, Sound, Status};
use aeon_files::{Recent, Stamp};
use aeon_play::Range;
use aeon_project::{Change, DEFAULT_MASTER_GAIN, GroupChanges, History, Mix, Project, Refused};
use std::path::Path;
use std::sync::Arc;

/// Meters go from -60 dB to 0 dB.
const FLOOR_DB: f64 = -60.0;
/// The share of a meter that it falls by in a second
const FALL: f32 = 0.9;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Stopped,
    Playing,
    Paused,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Channel {
    Track(usize),
    Group(usize),
    Master,
}

/// What a channel of the mixer shows
#[derive(Clone, Debug, PartialEq)]
pub struct Strip {
    pub name: String,
    pub gain: f64,
    pub trim: f64,
    pub pan: f64,
    pub muted: bool,
    pub solo: bool,
    pub locked: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Boundary {
    Start,
    End,
}

pub struct Session {
    sound: Sound,
    output: Option<String>,
    /// Every song that was open, with its number
    songs: Vec<(u64, Song)>,
    last: u64,
    open: Option<u64>,
    pub recent: Recent,
    /// Whether a song is on, also while it is paused
    active: bool,
    /// Whether the loop played last, or plays
    pub looping: bool,
    range: Range,
    /// Something that the user has to know
    pub message: Option<String>,
    /// Shares of the meters: tracks, groups and the master
    levels: Vec<f32>,
}

impl Session {
    pub fn new(sound: Sound) -> Self {
        Self {
            sound,
            output: None,
            songs: Vec::new(),
            last: 0,
            open: None,
            recent: Recent::default(),
            active: false,
            looping: false,
            range: Range {
                start: 0,
                end: 1,
                repeat: false,
            },
            message: None,
            levels: Vec::new(),
        }
    }

    pub fn sound(&self) -> &Sound {
        &self.sound
    }

    pub fn song(&self) -> Option<&Song> {
        self.find(self.open?)
    }

    fn song_mut(&mut self) -> Option<&mut Song> {
        let open = self.open?;
        let mut songs = self.songs.iter_mut();
        songs.find(|(id, _)| *id == open).map(|(_, song)| song)
    }

    fn find(&self, id: u64) -> Option<&Song> {
        let mut songs = self.songs.iter();
        songs.find(|(other, _)| *other == id).map(|(_, song)| song)
    }

    /// The number of the song that is open. A file that was read again has another one.
    pub fn open(&self) -> Option<u64> {
        self.open
    }

    /// Open one of the built-in songs. One that was open before is as it was left.
    pub fn open_song(&mut self, index: usize) {
        let origin = Origin::BuiltIn(index);
        let known = self.songs.iter().find(|(_, song)| song.origin == origin);
        if let Some(&(id, _)) = known {
            self.show(id);
            return;
        }
        match unpack(BUILT_IN[index].1) {
            Ok(project) => self.add(Song::new(project, origin)),
            Err(error) => self.message = Some(error),
        }
    }

    /// What is known of a file that was open before
    pub fn stamp(&self, file: &Path) -> Option<Stamp> {
        self.songs.iter().find_map(|(_, song)| match &song.origin {
            Origin::File { path, stamp } if path == file => Some(*stamp),
            _ => None,
        })
    }

    /// Show a file that was open before as it was left, or the song that was read from it.
    pub fn open_file(&mut self, path: &Path, song: Option<Song>) {
        if let Some(song) = song {
            self.recent.add(path.into(), song.project.title.clone());
            let open = self.song().is_some_and(|song| song.origin.is_file(path));
            if open {
                self.stop();
            }
            self.songs.retain(|(_, song)| !song.origin.is_file(path));
            self.add(song);
            return;
        }
        let known = self
            .songs
            .iter()
            .find(|(_, song)| song.origin.is_file(path));
        if let Some((id, song)) = known {
            let (id, title) = (*id, song.project.title.clone());
            self.recent.add(path.into(), title);
            self.show(id);
        }
    }

    fn add(&mut self, song: Song) {
        self.last += 1;
        self.songs.push((self.last, song));
        self.show(self.last);
    }

    fn show(&mut self, id: u64) {
        if self.open != Some(id) {
            self.close_song();
            self.open = Some(id);
            self.show_song();
        }
        self.message = None;
    }

    fn show_song(&mut self) {
        let channels = self.song().map_or(0, |song| {
            song.project.tracks.len() + song.project.groups.len() + 1
        });
        self.levels = vec![0.0; channels];
    }

    /// Back to the list of songs
    pub fn close_song(&mut self) {
        self.stop();
        self.open = None;
        self.message = None;
        self.levels.clear();
    }

    pub fn mode(&self) -> Mode {
        match (self.active, self.sound.status().paused) {
            (false, _) => Mode::Stopped,
            (true, true) => Mode::Paused,
            (true, false) => Mode::Playing,
        }
    }

    /// The tick that is heard, or where the song starts to play
    pub fn position(&self) -> f64 {
        if self.active {
            self.sound.status().tick
        } else {
            self.song().map_or(0.0, |song| f64::from(song.cursor))
        }
    }

    fn whole(&self) -> Range {
        Range {
            start: 0,
            end: self.song().map_or(1, |song| song.picture.duration),
            repeat: false,
        }
    }

    fn loop_range(&self) -> Range {
        let whole = self.whole();
        let Some(song) = self.song() else {
            return whole;
        };
        let bar = song.picture.bar;
        Range {
            start: (song.loop_bars.0 - 1) * bar,
            end: (song.loop_bars.1 * bar).min(whole.end),
            repeat: true,
        }
    }

    fn give(&self) {
        if let Some(song) = self.song() {
            self.sound.set_song(song.project.clone(), self.range);
        }
    }

    /// Play the song, or its loop. A loop that the marker is outside of plays from its start.
    pub fn play(&mut self, repeat: bool) {
        let Some(song) = self.song() else { return };
        let marker = song.cursor;
        let range = if repeat {
            self.loop_range()
        } else {
            self.whole()
        };
        let inside = marker > range.start && marker < range.end;
        self.looping = repeat;
        self.range = range;
        self.message = None;
        self.active = true;
        self.give();
        self.sound.play(if inside { marker } else { range.start });
    }

    pub fn pause_or_resume(&mut self) {
        match self.mode() {
            Mode::Stopped => {}
            Mode::Playing => self.sound.pause(),
            Mode::Paused => self.sound.resume(),
        }
    }

    /// The space bar: start the song or the loop, whichever played last, or pause and resume it
    pub fn toggle(&mut self) {
        if self.active {
            self.pause_or_resume();
        } else {
            self.play(self.looping);
        }
    }

    /// The marker returns to where the song started.
    pub fn stop(&mut self) {
        if self.active {
            self.active = false;
            self.sound.stop();
        }
    }

    /// Stop, or go back to the start of the song where nothing plays.
    pub fn stop_or_return(&mut self) {
        if self.active {
            self.stop();
        } else {
            self.seek(0);
        }
    }

    pub fn seek(&mut self, tick: u32) {
        let last = self.whole().end.max(1) - 1;
        let tick = tick.min(last);
        let Some(song) = self.song_mut() else { return };
        song.cursor = tick;
        if !self.active {
            return;
        }
        if tick < self.range.start || tick >= self.range.end {
            // The marker left the loop, so the song plays on from there.
            self.looping = false;
            self.range = self.whole();
            self.give();
        }
        self.sound.seek(tick);
    }

    /// Move a pin of the loop to a bar. The pins do not pass each other or the end of the song.
    pub fn set_loop(&mut self, edge: Boundary, bar: u32) {
        let Some(song) = self.song_mut() else { return };
        let (start, end) = song.loop_bars;
        let next = match edge {
            Boundary::Start => (bar.clamp(1, end), end),
            Boundary::End => (start, bar.clamp(start, song.picture.end.max(start))),
        };
        if next == song.loop_bars {
            return;
        }
        song.loop_bars = next;
        if self.active && self.looping {
            self.range = self.loop_range();
            self.give();
        }
    }

    pub fn strip(&self, channel: Channel) -> Option<Strip> {
        strip(&self.song()?.project, channel)
    }

    /// The channels in the order of the mixer: a group stands in front of its tracks.
    pub fn channels(&self) -> Vec<Channel> {
        let Some(song) = self.song() else {
            return Vec::new();
        };
        let Project { tracks, groups, .. } = &*song.project;
        let mut channels = Vec::new();
        let mut before = None;
        for (index, track) in tracks.iter().enumerate() {
            let group = track.group_id.as_ref();
            if group != before
                && let Some(at) = groups.iter().position(|x| Some(&x.id) == group)
            {
                channels.push(Channel::Group(at));
            }
            before = group;
            channels.push(Channel::Track(index));
        }
        channels
    }

    /// Turn something in the mixer. It is heard at once, and `settle` makes it a step of the song.
    pub fn mix(&mut self, channel: Channel, change: impl FnOnce(&mut Strip)) {
        if self
            .song()
            .is_some_and(|song| song.turning != Some(channel))
        {
            self.settle();
        }
        let Some(before) = self.strip(channel) else {
            return;
        };
        let mut next = before.clone();
        change(&mut next);
        if before.locked {
            // Mute and solo are no part of what a lock keeps.
            next = Strip {
                muted: next.muted,
                solo: next.solo,
                ..before.clone()
            };
        }
        if next == before {
            return;
        }
        let trim = (next.trim != 0.0).then_some(next.trim);
        let Some(song) = self.song_mut() else { return };
        song.turning = Some(channel);
        let project = Arc::make_mut(&mut song.project);
        match channel {
            Channel::Track(index) => {
                let track = &mut project.tracks[index];
                (track.gain, track.trim_db, track.pan) = (next.gain, trim, next.pan);
                (track.muted, track.solo) = (next.muted, next.solo);
            }
            Channel::Group(index) => {
                let group = &mut project.groups[index];
                (group.gain, group.trim_db, group.pan) = (next.gain, trim, next.pan);
                (group.muted, group.solo) = (next.muted, next.solo);
            }
            Channel::Master => project.master_gain = Some(next.gain),
        }
        self.give();
    }

    /// Keep what the mixer turned as one step for Undo. What came back to where it was is none.
    pub fn settle(&mut self) {
        let Some(song) = self.song_mut() else { return };
        let Some(channel) = song.turning.take() else {
            return;
        };
        let saved = song.history.current();
        let (Some(before), Some(now)) = (strip(saved, channel), strip(&song.project, channel))
        else {
            return;
        };
        let mix = Mix {
            gain: (now.gain != before.gain).then_some(now.gain),
            trim_db: (now.trim != before.trim).then_some(now.trim),
            pan: (now.pan != before.pan).then_some(now.pan),
            muted: (now.muted != before.muted).then_some(now.muted),
            solo: (now.solo != before.solo).then_some(now.solo),
        };
        if mix == Mix::default() {
            return;
        }
        let change = match channel {
            Channel::Track(index) => Change::SetTrackMix {
                track_id: saved.tracks[index].id.clone(),
                mix,
            },
            Channel::Group(index) => Change::SetGroup {
                group_id: saved.groups[index].id.clone(),
                changes: Box::new(GroupChanges {
                    gain: mix.gain,
                    trim_db: mix.trim_db,
                    pan: mix.pan,
                    muted: mix.muted,
                    solo: mix.solo,
                    ..Default::default()
                }),
            },
            Channel::Master => Change::SetMasterGain { gain: now.gain },
        };
        self.edit(change);
    }

    /// Change the song as one step for Undo. What is refused changes nothing and says why.
    pub fn edit(&mut self, change: Change) -> bool {
        self.step(|history| history.commit(change))
    }

    pub fn undo(&mut self) -> bool {
        self.settle();
        self.step(History::undo)
    }

    pub fn redo(&mut self) -> bool {
        self.settle();
        self.step(History::redo)
    }

    fn step(&mut self, step: impl FnOnce(&mut History) -> Result<(), Refused>) -> bool {
        let Some(song) = self.song_mut() else {
            return false;
        };
        let result = step(&mut song.history);
        song.refresh();
        let channels = song.project.tracks.len() + song.project.groups.len() + 1;
        self.levels.resize(channels, 0.0);
        self.message = result.err().map(|refused| refused.to_string());
        if self.active {
            // The song may have another length now, or the loop another place.
            self.range = if self.looping {
                self.loop_range()
            } else {
                self.whole()
            };
        }
        self.give();
        self.message.is_none()
    }

    /// The share of its meter that a channel fills
    pub fn level(&self, channel: Channel) -> f32 {
        let tracks = self.song().map_or(0, |song| song.project.tracks.len());
        let at = match channel {
            Channel::Track(index) => index,
            Channel::Group(index) => tracks + index,
            Channel::Master => self.levels.len().wrapping_sub(1),
        };
        self.levels.get(at).copied().unwrap_or(0.0)
    }

    /// Whether the screen has to be drawn again and again
    pub fn moving(&self) -> bool {
        self.mode() == Mode::Playing || self.levels.iter().any(|level| *level > 0.0)
    }

    /// Read the meters, once for each frame. They rise at once and fall gradually.
    pub fn read_levels(&mut self, seconds: f32) {
        let master = self.levels.len().wrapping_sub(1);
        for at in 0..self.levels.len() {
            let peak = if at == master {
                self.sound.master()
            } else {
                self.sound.meter(at)
            };
            self.levels[at] = meter_position(peak).max(self.levels[at] - FALL * seconds);
        }
    }

    /// Play through a device with this ID, or through the one that the system uses.
    pub fn set_output(&mut self, id: Option<String>) {
        self.output.clone_from(&id);
        self.sound.set_output(id);
    }

    /// The device that the user chose
    pub fn output(&self) -> Option<&str> {
        self.output.as_deref()
    }

    /// Notice what happened to the sound. Returns whether anything changed.
    pub fn check(&mut self) -> bool {
        let notices = self.sound.notices();
        let mut changed = !notices.is_empty();
        for notice in notices {
            self.message = Some(describe(&notice));
        }
        let Status { playing, .. } = self.sound.status();
        if self.active && !playing {
            self.active = false;
            changed = true;
        }
        changed
    }
}

fn strip(project: &Project, channel: Channel) -> Option<Strip> {
    Some(match channel {
        Channel::Track(index) => {
            let track = project.tracks.get(index)?;
            Strip {
                name: track.name.clone(),
                gain: track.gain,
                trim: track.trim_db.unwrap_or(0.0),
                pan: track.pan,
                muted: track.muted,
                solo: track.solo,
                locked: track.locked,
            }
        }
        Channel::Group(index) => {
            let group = project.groups.get(index)?;
            Strip {
                name: group.name.clone(),
                gain: group.gain,
                trim: group.trim_db.unwrap_or(0.0),
                pan: group.pan,
                muted: group.muted,
                solo: group.solo,
                locked: false,
            }
        }
        Channel::Master => Strip {
            name: "Master".into(),
            gain: project.master_gain.unwrap_or(DEFAULT_MASTER_GAIN),
            trim: 0.0,
            pan: 0.0,
            muted: false,
            solo: false,
            locked: false,
        },
    })
}

fn describe(notice: &Notice) -> String {
    match notice {
        Notice::Silent { why } => format!("Nothing can be heard: {why}"),
        Notice::Unplugged {
            device,
            played: true,
        } => format!("{device} was unplugged, so the song stopped."),
        Notice::Unplugged { device, .. } => format!("{device} was unplugged."),
    }
}

fn meter_position(peak: f32) -> f32 {
    let decibels = 20.0 * f64::from(peak).log10();
    (1.0 - decibels / FLOOR_DB).clamp(0.0, 1.0) as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session() -> Session {
        let mut session = Session::new(Sound::unheard());
        session.open_song(0);
        session
    }

    const BAR: u32 = 1920;

    #[test]
    fn the_song_plays_from_its_marker_and_stop_returns_to_it() {
        let mut session = session();
        assert_eq!(session.mode(), Mode::Stopped);
        session.seek(6 * BAR);
        session.toggle();
        assert_eq!(session.mode(), Mode::Playing);
        assert_eq!(session.position(), f64::from(6 * BAR));
        session.toggle();
        assert_eq!(session.mode(), Mode::Paused);
        session.toggle();
        assert_eq!(session.mode(), Mode::Playing);
        session.seek(9 * BAR);
        session.stop_or_return();
        assert_eq!(session.mode(), Mode::Stopped);
        assert_eq!(session.position(), f64::from(9 * BAR));
        session.stop_or_return();
        assert_eq!(session.position(), 0.0);
        // The last place that still plays
        session.seek(u32::MAX);
        assert_eq!(session.position(), f64::from(52 * BAR - 1));
    }

    #[test]
    fn the_loop_plays_from_the_marker_inside_it_and_ends_when_the_marker_leaves() {
        let mut session = session();
        session.seek(20 * BAR);
        session.play(true);
        // The marker is outside, so the loop starts at its start, and the marker stays.
        assert_eq!(session.position(), 0.0);
        session.stop();
        assert_eq!(session.position(), f64::from(20 * BAR));
        session.seek(2 * BAR);
        // The space bar starts what played last.
        session.toggle();
        assert!(session.looping && session.position() == f64::from(2 * BAR));
        assert!(session.range.repeat && session.range.end == 4 * BAR);
        session.set_loop(Boundary::End, 8);
        assert_eq!(session.range.end, 8 * BAR);
        session.seek(30 * BAR);
        assert!(!session.looping && !session.range.repeat);
        assert_eq!(session.range.end, 52 * BAR);
        assert_eq!(session.mode(), Mode::Playing);
    }

    #[test]
    fn the_pins_do_not_pass_each_other_or_the_end() {
        let mut session = session();
        session.set_loop(Boundary::Start, 9);
        assert_eq!(session.song().unwrap().loop_bars, (4, 4));
        session.set_loop(Boundary::End, 99);
        assert_eq!(session.song().unwrap().loop_bars, (4, 52));
        session.set_loop(Boundary::End, 1);
        assert_eq!(session.song().unwrap().loop_bars, (4, 4));
        session.set_loop(Boundary::Start, 0);
        assert_eq!(session.song().unwrap().loop_bars, (1, 4));
    }

    #[test]
    fn the_mixer_keeps_what_it_did_to_a_song() {
        let mut session = session();
        session.mix(Channel::Track(3), |strip| {
            strip.gain = 0.25;
            strip.solo = true;
        });
        session.mix(Channel::Master, |strip| strip.gain = 0.5);
        session.open_song(1);
        assert_eq!(session.strip(Channel::Track(3)).unwrap().gain, 0.8);
        session.open_song(0);
        let strip = session.strip(Channel::Track(3)).unwrap();
        assert!(strip.gain == 0.25 && strip.solo);
        assert_eq!(session.strip(Channel::Master).unwrap().gain, 0.5);
    }

    #[test]
    fn a_lock_keeps_the_fader_but_not_the_mute() {
        let mut session = session();
        let track_id = session.song().unwrap().project.tracks[0].id.clone();
        let locked = true;
        assert!(session.edit(Change::SetTrackLock { track_id, locked }));
        let before = session.strip(Channel::Track(0)).unwrap();
        session.mix(Channel::Track(0), |strip| {
            (strip.gain, strip.pan, strip.trim, strip.muted) = (0.1, 1.0, 6.0, true);
        });
        let after = session.strip(Channel::Track(0)).unwrap();
        assert!(after.muted);
        assert_eq!(
            Strip {
                muted: false,
                ..after
            },
            before
        );
    }

    #[test]
    fn a_turn_in_the_mixer_is_one_step_for_undo() {
        let mut session = session();
        let strip = |session: &Session| session.strip(Channel::Track(3)).unwrap();
        let before = strip(&session);
        session.play(false);
        for gain in [0.7, 0.5, 0.3] {
            session.mix(Channel::Track(3), |strip| strip.gain = gain);
        }
        // Another channel lets go of the first one.
        session.mix(Channel::Track(4), |strip| strip.muted = true);
        session.settle();
        // What comes back to where it was is no step.
        session.mix(Channel::Master, |strip| strip.gain = 0.1);
        let gain = session.song().unwrap().history.current().master_gain;
        session.mix(Channel::Master, |strip| strip.gain = gain.unwrap_or(0.7));
        session.settle();
        assert!(session.undo());
        assert!(!session.strip(Channel::Track(4)).unwrap().muted);
        assert_eq!(strip(&session).gain, 0.3);
        assert!(session.undo());
        assert_eq!(strip(&session), before);
        assert!(!session.undo());
        assert_eq!(session.message.as_deref(), Some("No project edit to undo"));
        assert!(session.redo());
        assert_eq!(strip(&session).gain, 0.3);
        // Undo takes back what is still in the hand.
        session.mix(Channel::Track(3), |strip| strip.pan = 1.0);
        assert!(session.undo());
        assert_eq!(
            (strip(&session).pan, strip(&session).gain),
            (before.pan, 0.3)
        );
        assert_eq!(session.mode(), Mode::Playing);
    }

    #[test]
    fn an_edit_moves_the_marker_and_the_pins_into_a_shorter_song() {
        let mut session = session();
        session.set_loop(Boundary::End, 20);
        session.set_loop(Boundary::Start, 12);
        session.seek(30 * BAR);
        let levels = session.levels.len();
        assert!(session.edit(Change::SetSongEnd { tick: 8 * BAR }));
        let song = session.song().unwrap();
        assert_eq!((song.loop_bars, song.cursor), ((8, 8), 8 * BAR - 1));
        assert!(session.undo());
        assert_eq!(session.song().unwrap().picture.duration, 52 * BAR);
        let track_id = session.song().unwrap().project.tracks[3].id.clone();
        assert!(session.edit(Change::DeleteTrack { track_id }));
        assert_eq!(session.levels.len(), levels - 1);
    }

    #[test]
    fn a_group_stands_in_front_of_its_tracks() {
        let json = include_str!("../../../native/crates/aeon-play/tests/mixer-song.json");
        let mut session = session();
        let project = aeon_project::parse(json).unwrap();
        session.add(Song::new(project, Origin::BuiltIn(9)));
        let channels = session.channels();
        let project = &session.song().unwrap().project;
        assert_eq!(channels.len(), project.tracks.len() + project.groups.len());
        for (at, channel) in channels.iter().enumerate() {
            if let Channel::Group(group) = channel {
                let Channel::Track(first) = channels[at + 1] else {
                    panic!("a group without tracks");
                };
                let id = &project.groups[*group].id;
                assert_eq!(project.tracks[first].group_id.as_ref(), Some(id));
            }
        }
    }

    #[test]
    fn meters_go_from_silence_to_full_scale() {
        assert_eq!(meter_position(0.0), 0.0);
        assert!(meter_position(0.001) < 1e-6);
        assert_eq!(meter_position(0.0005), 0.0);
        assert_eq!(meter_position(1.0), 1.0);
        assert!((meter_position(0.1) - 2.0 / 3.0).abs() < 1e-6);
    }
}
