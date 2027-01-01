//! What the screens share: the open song, where it plays and what the mixer does to it. The rules
//! of the transport are those of `client/playback.tsx`.

mod channels;
mod lanes;

pub use channels::Owner;
pub use lanes::Follows;

use crate::panels::Panels;
use crate::songs::{BUILT_IN, Origin, Song, unpack};
use aeon_devices::{Notice, Sound, Status};
use aeon_dsp::Param;
use aeon_files::{Home, Left, Recent, Recovery, Sounds, left};
use aeon_play::Range;
use aeon_play::instruments::{HIISI, Sound as Instrument};
use aeon_play::loudness::Reading;
use aeon_project::{
    Change, DEFAULT_MASTER_GAIN, Group, GroupChanges, HiisiPanel, History, Mix, Project, Refused,
    Wave,
};
use std::path::Path;
use std::sync::Arc;
use std::time::SystemTime;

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

/// What the user turns until it is let go
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Turning {
    Mix(Channel),
    Filter(Channel),
    Tone(Channel),
    Effects(Channel),
    /// The instrument of a track
    Sound(usize),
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
    song: Option<Song>,
    /// Counts the songs that were open.
    last: u64,
    pub recent: Recent,
    /// Where the panels of the window stand
    pub panels: Panels,
    /// The sounds of the songs that were open, where the computer has a folder for them
    pub sounds: Option<Sounds>,
    /// Keeps a copy of the song while it has changes that are not in its file.
    recovery: Option<Arc<Recovery>>,
    /// The step of the song that the copy has
    copied: Option<Arc<Project>>,
    /// The songs that were open when the app crashed
    pub left: Vec<Left>,
    /// Whether a song is on, also while it is paused
    active: bool,
    /// Whether the loop played last, or plays
    pub looping: bool,
    range: Range,
    /// Something that the user has to know
    pub message: Option<String>,
    /// Something that went well
    pub news: Option<String>,
    /// Shares of the meters: tracks, groups and the master
    levels: Vec<f32>,
    /// What is automated, recorded and taken over
    lanes: lanes::Lanes,
}

impl Session {
    pub fn new(sound: Sound) -> Self {
        Self {
            sound,
            output: None,
            song: None,
            last: 0,
            recent: Recent::default(),
            panels: Panels::default(),
            sounds: None,
            recovery: None,
            copied: None,
            left: Vec::new(),
            active: false,
            looping: false,
            range: Range {
                start: 0,
                end: 1,
                repeat: false,
            },
            message: None,
            news: None,
            levels: Vec::new(),
            lanes: lanes::Lanes::default(),
        }
    }

    pub fn sound(&self) -> &Sound {
        &self.sound
    }

    /// Keep what the app has to remember in this folder.
    pub fn keep_in(&mut self, folder: &Path) {
        self.recent = Recent::load(folder);
        self.panels = Panels::load(folder);
        self.left = left(folder);
        let sounds = Sounds::new(folder);
        for song in &self.left {
            // Asking for a sound keeps it from being cleared.
            sounds.missing(&song.project);
        }
        sounds.sweep(SystemTime::now());
        self.sounds = Some(sounds);
        match Recovery::start(folder) {
            Ok(recovery) => self.recovery = Some(Arc::new(recovery)),
            Err(error) => self.message = Some(no_copy(&error)),
        }
    }

    pub fn song(&self) -> Option<&Song> {
        self.song.as_ref()
    }

    pub fn song_mut(&mut self) -> Option<&mut Song> {
        self.song.as_mut()
    }

    /// The number of the song that is open. A file that was read again has another one.
    pub fn open(&self) -> Option<u64> {
        self.song.as_ref().map(|_| self.last)
    }

    /// The file of the song that is open
    pub fn file(&self) -> Option<&Home> {
        self.song()?.origin.file()
    }

    /// Whether the song has changes that are in no file. What is still in the hand is one.
    pub fn is_edited(&self) -> bool {
        self.song().is_some_and(Song::is_edited)
    }

    /// One of the built-in songs
    pub fn example(index: usize) -> Result<Song, String> {
        unpack(BUILT_IN[index].1).map(|project| Song::new(project, Origin::BuiltIn(index)))
    }

    /// Show a song in place of the one that is open, whose changes are lost.
    pub fn show(&mut self, song: Song) {
        self.close_song();
        if let Some(home) = song.origin.file() {
            self.recent
                .add(home.path.clone(), song.project.title.clone());
        }
        if !song.missing.is_empty() {
            self.message = Some(format!(
                "There is no sound for: {}. File > Find Missing Sounds looks for it.",
                song.missing.join(", ")
            ));
        }
        self.last += 1;
        self.song = Some(song);
        self.show_song();
    }

    /// A step of the song is in this file now.
    pub fn was_saved(&mut self, project: Arc<Project>, home: Home, missing: &[String]) {
        let Some(song) = &mut self.song else { return };
        self.recent.add(home.path.clone(), project.title.clone());
        song.was_saved(project, home);
        self.quiet();
        if !missing.is_empty() {
            let names = missing.join(", ");
            self.message = Some(format!("Saved without the sound of: {names}."));
        }
    }

    /// The user has looked for the missing sounds. Those that were found are not in the file yet.
    pub fn found(&mut self, still_missing: std::io::Result<Vec<String>>) {
        let Some(song) = &mut self.song else { return };
        match still_missing {
            Err(error) => self.message = Some(format!("The sounds cannot be read: {error}")),
            Ok(missing) if missing.len() == song.missing.len() => {
                self.message = Some("None of these files has a missing sound.".into());
            }
            Ok(missing) => {
                song.forget_saved();
                let left = missing.join(", ");
                song.missing = missing;
                self.quiet();
                if left.is_empty() {
                    self.news = Some("Found every sound. Save the song to keep them in it.".into());
                } else {
                    self.message = Some(format!("There is still no sound for: {left}."));
                }
            }
        }
    }

    /// The step of the song that has no copy yet, and where to write it. A copy that is not needed
    /// any more goes away.
    pub fn copy_due(&mut self) -> Option<(Arc<Recovery>, Arc<Project>, Option<Home>)> {
        let recovery = self.recovery.clone()?;
        let Some(song) = self.song.as_ref().filter(|song| song.is_edited()) else {
            if self.copied.take().is_some() {
                recovery.clear();
            }
            return None;
        };
        let now = song.history.current();
        let known = self.copied.as_ref();
        if known.is_some_and(|copied| copied.revision_id == now.revision_id) {
            return None;
        }
        self.copied = Some(now.clone());
        Some((recovery, now.clone(), song.origin.file().cloned()))
    }

    /// Write the copy at once.
    /// @returns Whether the song is safe
    fn copy(&mut self) -> bool {
        let Some((recovery, project, home)) = self.copy_due() else {
            return self.copied.is_some();
        };
        let written = recovery.write(&project, home.as_ref());
        self.copy_failed(written.as_ref().err());
        written.is_ok()
    }

    pub fn copy_failed(&mut self, error: Option<&std::io::Error>) {
        if let Some(error) = error {
            self.message = Some(no_copy(error));
        }
    }

    /// Open a song that was left behind by a crash. Its copy goes away when there is a new one.
    pub fn restore(&mut self, index: usize) {
        let left = &self.left[index];
        let mut song = Song::unsaved(left.project.clone(), left.home.clone());
        if let Some(sounds) = &self.sounds {
            song.missing = sounds.missing(&song.project);
        }
        self.show(song);
        if self.copy() {
            self.left.remove(index).discard();
        }
    }

    /// The app ends. Changes that nobody was asked about, as at a shutdown, wait for the next start.
    pub fn end(&mut self) {
        self.settle();
        self.copy();
        if let Some(recovery) = &self.recovery {
            recovery.close();
        }
    }

    /// Nothing has to be said any more.
    fn quiet(&mut self) {
        (self.message, self.news) = (None, None);
    }

    fn show_song(&mut self) {
        let channels = self.song().map_or(0, |song| {
            song.project.tracks.len() + song.project.groups.len() + 1
        });
        self.levels = vec![0.0; channels];
    }

    /// Back to the list of songs. Changes that are not in a file are lost.
    pub fn close_song(&mut self) {
        self.stop();
        self.song = None;
        self.lanes = lanes::Lanes::default();
        self.quiet();
        self.levels.clear();
        if let Some(recovery) = &self.recovery
            && self.copied.take().is_some()
        {
            recovery.clear();
        }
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
            self.sound.set_song(self.heard(&song.project), self.range);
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
        self.quiet();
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
            self.end_gestures();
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

    /// The channels in the order of the mixer: a group stands in front of its tracks, and one
    /// without tracks at the end.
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
        let empty = |group: &Group| {
            !tracks
                .iter()
                .any(|x| x.group_id.as_ref() == Some(&group.id))
        };
        let empty = groups.iter().enumerate().filter(|(_, group)| empty(group));
        channels.extend(empty.map(|(index, _)| Channel::Group(index)));
        channels
    }

    /// Let go of anything else that is still turned.
    fn take_hold(&mut self, of: Turning) {
        if self.song().is_some_and(|song| song.turning != Some(of)) {
            self.settle();
        }
    }

    /// Turn a control of the instrument of a track. It is heard at once, and `settle` makes it a
    /// step of the song.
    pub fn turn(&mut self, index: usize, control: usize, value: f64) {
        self.take_hold(Turning::Sound(index));
        let Some(track) = self.song().and_then(|song| song.project.tracks.get(index)) else {
            return;
        };
        let Instrument::Kind(kind) = Instrument::of(track.preset_id.as_deref()) else {
            return;
        };
        if track.locked {
            return;
        }
        let (mut patch, mut panel) = (track.patch.clone(), track.hiisi);
        if kind.id == HIISI.id {
            panel = Some(turned_panel(
                panel.unwrap_or_default(),
                &kind.params[control],
                value,
            ));
        } else {
            patch = Some(kind.turned(patch.as_ref(), control, value));
        }
        let Some(song) = self.song_mut() else { return };
        song.turning = Some(Turning::Sound(index));
        let track = &mut Arc::make_mut(&mut song.project).tracks[index];
        (track.patch, track.hiisi) = (patch, panel);
        self.give();
    }

    /// Turn the volume of a drum, or with its name one of its controls. It is heard at once, and
    /// `settle` makes it a step of the song.
    pub fn turn_drum(&mut self, index: usize, pitch: u8, control: Option<&'static str>, to: f64) {
        self.take_hold(Turning::Sound(index));
        let Some(song) = self.song_mut() else { return };
        if song.project.tracks.get(index).is_none_or(|x| x.locked) {
            return;
        }
        song.turning = Some(Turning::Sound(index));
        let track = &mut Arc::make_mut(&mut song.project).tracks[index];
        match control {
            None => {
                let levels = track.drum_levels.get_or_insert_default();
                levels.insert(pitch, to);
            }
            Some(control) => {
                let shape = track.drum_shapes.entry(pitch).or_default();
                shape.insert(control, to);
            }
        }
        self.give();
    }

    /// Turn something in the mixer. It is heard at once, and `settle` makes it a step of the song.
    pub fn mix(&mut self, channel: Channel, change: impl FnOnce(&mut Strip)) {
        self.take_hold(Turning::Mix(channel));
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
        song.turning = Some(Turning::Mix(channel));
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

    /// Keep what was turned as one step for Undo. What came back to where it was is none.
    pub fn settle(&mut self) {
        self.settle_gestures();
        let Some(song) = self.song_mut() else { return };
        let channel = match song.turning.take() {
            Some(Turning::Mix(channel)) => channel,
            Some(Turning::Sound(index)) => return self.settle_sound(index),
            Some(Turning::Filter(channel)) => return self.settle_filter(channel),
            Some(Turning::Tone(channel)) => return self.settle_tone(channel),
            Some(Turning::Effects(channel)) => return self.settle_effects(channel),
            None => return,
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

    fn settle_sound(&mut self, index: usize) {
        let Some(song) = self.song() else { return };
        let (saved, now) = (
            &song.history.current().tracks[index],
            &song.project.tracks[index],
        );
        let track_id = now.id.clone();
        let kind = match Instrument::of(now.preset_id.as_deref()) {
            Instrument::Kind(kind) => Some(kind),
            _ => None,
        };
        let values = |track| kind.map(|kind| kind.track_values(track));
        let change = match (&now.patch, now.hiisi) {
            _ if saved.drum_levels != now.drum_levels => Change::SetDrumLevels {
                track_id,
                levels: now.drum_levels.clone().unwrap_or_default(),
            },
            // One that is back at its first value leaves the song here.
            _ if saved.drum_shapes != now.drum_shapes => Change::SetDrumShapes {
                track_id,
                shapes: now.drum_shapes.clone(),
            },
            (_, Some(panel)) if saved.hiisi.unwrap_or_default() != panel => Change::SetTrackTb303 {
                track_id,
                tb303: panel,
            },
            (Some(patch), _) if values(saved) != values(now) => Change::SetTrackPatch {
                track_id,
                patch: patch.clone(),
            },
            _ => {
                if let Some(song) = self.song_mut() {
                    song.refresh();
                }
                return;
            }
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
        self.news = None;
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

    /// What the numbers of the master say while the song plays
    pub fn reading(&self) -> Option<Reading> {
        let playing = self.mode() == Mode::Playing;
        self.sound.reading().filter(|_| playing)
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
            self.end_gestures();
            self.active = false;
            changed = true;
        }
        changed
    }
}

/// The panel of Hiisi after one control is turned
fn turned_panel(mut panel: HiisiPanel, param: &Param, value: f64) -> HiisiPanel {
    let value = param.limit(value);
    let knob = match param.id {
        "cutoff" => &mut panel.cutoff,
        "resonance" => &mut panel.resonance,
        "envMod" => &mut panel.env_mod,
        "decay" => &mut panel.decay,
        "accent" => &mut panel.accent,
        "tuning" => &mut panel.tuning,
        _ => {
            panel.wave = if value > 0.0 { Wave::Square } else { Wave::Saw };
            return panel;
        }
    };
    *knob = value;
    panel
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

fn no_copy(error: &std::io::Error) -> String {
    format!("Save often. AeonTune cannot keep a copy for after a crash: {error}")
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
        session.show(Session::example(0).unwrap());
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
    fn a_song_is_edited_until_its_last_step_is_in_the_file() {
        let mut session = session();
        assert!(!session.is_edited());
        session.mix(Channel::Track(3), |strip| strip.gain = 0.25);
        assert!(session.is_edited());
        session.settle();
        assert!(session.is_edited());
        // Back at what the file has
        assert!(session.undo() && !session.is_edited());
        assert!(session.redo() && session.is_edited());
        let written = session.song().unwrap().history.current().clone();
        session.mix(Channel::Master, |strip| strip.gain = 0.5);
        session.settle();
        let folder = std::env::temp_dir().join(format!("aeontune-edited-{}", std::process::id()));
        let saved = aeon_files::save(&written, &folder, None, None, None).unwrap();
        std::fs::remove_file(&folder).unwrap();
        let home = Home {
            path: folder,
            stamp: saved.stamp,
        };
        session.was_saved(written, home, &[]);
        assert!(session.is_edited());
        assert!(session.undo() && !session.is_edited());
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
        session.show(Song::new(project, Origin::New));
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
