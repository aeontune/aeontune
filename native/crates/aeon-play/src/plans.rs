//! What a saved file is made of, as `client/wav-export.ts` plans it: the song cut down to the
//! tracks that the file needs.

use crate::desk::{Arranger, Desk, Range};
use crate::instruments::Sound as Preset;
use crate::offline::{Sound, Take, render};
use crate::player::Tap;
use aeon_project::{
    Arrangement, Automation, Effect, Project, Switches, sidechain_sources, silences,
};
use std::collections::HashSet;
use std::sync::Arc;

/// How the file of a track is made: as the track sounds in the mix, without its insert effects,
/// or the instrument alone. No file of a track has the channel of its group in it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StemMode {
    Mixed,
    Dry,
    Raw,
}

/// One file: what plays in it, and what is heard of that
pub struct Plan {
    /// The name of the track or the group, or of the song
    pub name: String,
    /// The place of the track, or of the group behind all tracks. Nothing for the mix.
    pub place: Option<usize>,
    /// Whether any of it sounds. An instrument that the player does not have yet is silent.
    pub sounds: bool,
    project: Project,
    arrangement: Arc<Arrangement>,
    tap: Tap,
}

impl Plan {
    /// The file of this plan alone
    pub fn render(&self, rate: f64, progress: impl FnMut(f64) -> bool) -> Option<Sound> {
        let take = self.take(rate, progress)?;
        let sounding = take.sounding();
        Some(take.cut(sounding))
    }

    /// See `offline::render`.
    pub fn take(&self, rate: f64, progress: impl FnMut(f64) -> bool) -> Option<Take> {
        let range = Range {
            start: 0,
            end: self.arrangement.duration,
            repeat: false,
        };
        let desk = Arranger::new(rate).desk(&self.project, &self.arrangement, range);
        render(desk, self.tap, rate, progress)
    }

    /// The tracks that the plan needs and that are silent, because the player does not have their
    /// instruments yet
    pub fn missing(&self) -> Vec<&str> {
        Desk::missing(&self.project)
            .map(|track| track.name.as_str())
            .collect()
    }
}

/// The song and what is heard of it
struct Heard<'a> {
    project: &'a Project,
    arrangement: &'a Arrangement,
    /// The tracks that are heard by themselves, without asking their group
    playing: Vec<bool>,
    tracks: Vec<bool>,
    groups: HashSet<&'a str>,
}

/// Whether a fader, or the lane that moves it, is open at any place of the song
fn ever_open(gain: f64, automation: &Automation) -> bool {
    match automation.get("volume").filter(|lane| !lane.is_empty()) {
        // The volume of the channel counts only before the first point of its lane.
        Some(lane) => lane.iter().any(|x| x.value > 0.0) || (gain > 0.0 && lane[0].tick > 0),
        None => gain > 0.0,
    }
}

impl<'a> Heard<'a> {
    fn new(project: &'a Project, arrangement: &'a Arrangement) -> Self {
        let place = |id: &str| project.groups.iter().position(|group| group.id == id);
        let tracks: Vec<Switches> = project
            .tracks
            .iter()
            .map(|track| Switches {
                muted: track.muted,
                solo: track.solo,
                group: track.group_id.as_deref().and_then(place),
            })
            .collect();
        let groups: Vec<Switches> = project
            .groups
            .iter()
            .map(|group| Switches {
                muted: group.muted,
                solo: group.solo,
                group: None,
            })
            .collect();
        let silent = silences(&tracks, &groups);
        let plays = |index: usize, silent: &[bool]| {
            let (track, played) = (&project.tracks[index], &arrangement.tracks[index]);
            !external(track.preset_id.as_deref())
                && !silent[index]
                && ever_open(track.gain, &track.automation)
                && (!played.notes.is_empty()
                    || played.audio.as_ref().is_some_and(|x| !x.is_empty()))
        };
        let open = |group: Option<usize>| {
            group.is_none_or(|group| {
                let group = &project.groups[group];
                ever_open(group.gain, &group.automation)
            })
        };
        let heard: Vec<bool> = (0..tracks.len())
            .map(|index| plays(index, &silent.unheard) && open(tracks[index].group))
            .collect();
        let through = project.tracks.iter().zip(&heard);
        Self {
            groups: through
                .filter_map(|(track, heard)| track.group_id.as_deref().filter(|_| *heard))
                .collect(),
            playing: (0..tracks.len())
                .map(|index| plays(index, &silent.tracks))
                .collect(),
            tracks: heard,
            project,
            arrangement,
        }
    }
}

/// A track that plays external gear makes no sound here.
fn external(preset: Option<&str>) -> bool {
    preset == Some("midi")
}

/// What else a render has to play, because compressors listen to it. A group needs the tracks that
/// play into it with all of their channels, whose compressors may listen to more.
struct Listened {
    sources: HashSet<String>,
    /// The tracks of a group that something listens to and that is not heard itself
    feeding: HashSet<usize>,
}

fn listened(
    project: &Project,
    playing: &[bool],
    tracks: &[bool],
    groups: &HashSet<&str>,
) -> Listened {
    let mut result = Listened {
        sources: HashSet::new(),
        feeding: HashSet::new(),
    };
    let heard = project.tracks.iter().zip(tracks);
    let mut left: Vec<&[Effect]> = heard
        .filter(|(_, heard)| **heard)
        .map(|(track, _)| track.effects.as_slice())
        .collect();
    let through = project.groups.iter();
    left.extend(
        through
            .filter(|group| groups.contains(group.id.as_str()))
            .map(|group| group.effects.as_slice()),
    );
    while let Some(effects) = left.pop() {
        for source in sidechain_sources(effects) {
            if !result.sources.insert(source.into())
                || groups.contains(source)
                || !project.groups.iter().any(|group| group.id == source)
            {
                continue;
            }
            for (index, track) in project.tracks.iter().enumerate() {
                if track.group_id.as_deref() == Some(source) && playing[index] {
                    result.feeding.insert(index);
                    left.push(&track.effects);
                }
            }
        }
    }
    result
}

/// Take away what a kind of file leaves out.
fn shape(project: &mut Project, mode: StemMode) {
    if mode == StemMode::Mixed {
        return;
    }
    let raw = mode == StemMode::Raw;
    for track in &mut project.tracks {
        track.effects.clear();
        if raw {
            (track.gain, track.pan, track.trim_db) = (1.0, 0.0, None);
            (track.filter, track.tone) = (None, None);
            track.automation.clear();
        }
    }
    for group in &mut project.groups {
        group.effects.clear();
        if raw {
            (group.gain, group.pan, group.trim_db) = (1.0, 0.0, None);
            (group.filter, group.tone) = (None, None);
            group.automation.clear();
        }
    }
}

/// The song with only the tracks that a render needs: the heard ones and the ones that their
/// compressors listen to, which play muted and without inserts, because a sidechain hears none.
/// Returns also the place that each track has now.
fn cut_down(
    song: &Heard,
    tracks: &[bool],
    groups: &HashSet<&str>,
    mode: StemMode,
) -> (Project, Arrangement, Vec<Option<usize>>) {
    let mut project = song.project.clone();
    shape(&mut project, mode);
    let listened = listened(&project, &song.playing, tracks, groups);
    let mut arrangement = song.arrangement.clone();
    let all = std::mem::take(&mut project.tracks);
    let played = std::mem::take(&mut arrangement.tracks);
    let mut places = vec![None; all.len()];
    for (index, (mut track, played)) in all.into_iter().zip(played).enumerate() {
        let feeds = listened.feeding.contains(&index);
        if tracks[index] || feeds {
            places[index] = Some(project.tracks.len());
            (track.muted, track.solo) = (false, false);
            track.group_id = track
                .group_id
                .filter(|group| feeds || groups.contains(group.as_str()));
        } else if listened.sources.contains(&track.id) && !external(track.preset_id.as_deref()) {
            (track.muted, track.solo, track.group_id) = (true, false, None);
            track.effects.clear();
        } else {
            continue;
        }
        project.tracks.push(track);
        arrangement.tracks.push(played);
    }
    project.groups.retain_mut(|group| {
        let heard = groups.contains(group.id.as_str());
        (group.muted, group.solo) = (!heard, false);
        if !heard {
            group.effects.clear();
        }
        heard || listened.sources.contains(&group.id)
    });
    (project, arrangement, places)
}

/// What sounds in the mix
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Counts {
    pub tracks: usize,
    pub groups: usize,
    /// More tracks, which are silent because the player does not have their instruments yet
    pub silent: usize,
}

pub fn counts(project: &Project, arrangement: &Arrangement) -> Counts {
    let song = Heard::new(project, arrangement);
    let heard = project.tracks.iter().zip(&song.tracks).filter(|x| *x.1);
    let (playing, silent): (Vec<_>, Vec<_>) = heard
        .map(|(track, _)| track)
        .partition(|track| plays(track));
    let groups: HashSet<_> = playing.iter().filter_map(|x| x.group_id.as_ref()).collect();
    Counts {
        tracks: playing.len(),
        groups: groups.len(),
        silent: silent.len(),
    }
}

/// The whole song as it plays, behind the master fader and the limiter
pub fn mix_plan(project: &Project, arrangement: &Arrangement) -> Plan {
    let song = Heard::new(project, arrangement);
    let sounds = counts(project, arrangement).tracks > 0;
    let (cut, arrangement, _) = cut_down(&song, &song.tracks, &song.groups, StemMode::Mixed);
    Plan {
        name: project.title.clone(),
        place: None,
        sounds,
        project: cut,
        arrangement: Arc::new(arrangement),
        tap: Tap::Master,
    }
}

/// One file for each track that sounds in the mix, and then one for each group that does. A raw
/// save leaves the groups out.
pub fn stem_plans(project: &Project, arrangement: &Arrangement, mode: StemMode) -> Vec<Plan> {
    let song = Heard::new(project, arrangement);
    let mut plans = Vec::new();
    for (index, track) in project.tracks.iter().enumerate() {
        if !song.tracks[index] {
            continue;
        }
        let alone: Vec<bool> = (0..project.tracks.len()).map(|x| x == index).collect();
        let (cut, arrangement, places) = cut_down(&song, &alone, &HashSet::new(), mode);
        let Some(place) = places[index] else { continue };
        plans.push(Plan {
            name: track.name.clone(),
            place: Some(index),
            sounds: plays(track),
            project: cut,
            arrangement: Arc::new(arrangement),
            tap: if mode == StemMode::Raw {
                Tap::Raw(place)
            } else {
                Tap::Channel(place)
            },
        });
    }
    if mode == StemMode::Raw {
        return plans;
    }
    for (index, group) in project.groups.iter().enumerate() {
        if !song.groups.contains(group.id.as_str()) {
            continue;
        }
        let tracks = project.tracks.iter().zip(&song.tracks);
        let parts: Vec<bool> = tracks
            .map(|(track, heard)| *heard && track.group_id.as_deref() == Some(&group.id))
            .collect();
        let heard = HashSet::from([group.id.as_str()]);
        let (cut, arrangement, _) = cut_down(&song, &parts, &heard, mode);
        let place = cut.groups.iter().position(|x| x.id == group.id);
        plans.push(Plan {
            name: format!("{} (group)", group.name),
            place: Some(project.tracks.len() + index),
            sounds: project
                .tracks
                .iter()
                .zip(&parts)
                .any(|(track, part)| *part && plays(track)),
            tap: Tap::Channel(cut.tracks.len() + place.unwrap_or(0)),
            project: cut,
            arrangement: Arc::new(arrangement),
        });
    }
    plans
}

/// Whether the player can play a track
pub fn plays(track: &aeon_project::Track) -> bool {
    !track.is_drums() && !matches!(Preset::of(track.preset_id.as_deref()), Preset::Missing)
}
