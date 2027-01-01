//! Tracks that play through one channel, and who hears whom

use crate::model::{Effect, EffectKind, Filter, Group, Track};
use std::collections::{HashMap, HashSet};

/// The tracks and groups that the compressors of a channel listen to
pub fn sidechain_sources(effects: &[Effect]) -> impl Iterator<Item = &str> {
    effects.iter().filter_map(|effect| match &effect.kind {
        EffectKind::Compressor {
            sidechain_track_id, ..
        } => sidechain_track_id.as_deref(),
        _ => None,
    })
}

/// Whether every sidechain comes from another track or group of the project
pub(crate) fn sidechains_resolve(tracks: &[Track], groups: &[Group]) -> bool {
    let channels = || {
        let tracks = tracks.iter().map(|x| (x.id.as_str(), &x.effects));
        tracks.chain(groups.iter().map(|x| (x.id.as_str(), &x.effects)))
    };
    let ids: HashSet<&str> = channels().map(|(id, _)| id).collect();
    channels().all(|(id, effects)| sidechain_sources(effects).all(|x| x != id && ids.contains(x)))
}

/// Whether the tracks of every group stand next to each other
pub(crate) fn stand_together(tracks: &[Track]) -> bool {
    let mut ended = HashSet::new();
    let mut before: Option<&str> = None;
    tracks.iter().all(|track| {
        let group = track.group_id.as_deref();
        if let Some(before) = before
            && group != Some(before)
        {
            ended.insert(before);
        }
        before = group;
        group.is_none_or(|id| !ended.contains(id))
    })
}

/// Whether a compressor hears itself through groups: a group hears everything on its tracks, so it
/// depends on each group that a compressor on one of them listens to.
pub(crate) fn sidechain_circle(tracks: &[Track], groups: &[Group]) -> bool {
    let mut heard: HashMap<&str, HashSet<&str>> = groups
        .iter()
        .map(|group| (group.id.as_str(), HashSet::new()))
        .collect();
    for track in tracks {
        let Some(group) = track.group_id.as_deref() else {
            continue;
        };
        for source in sidechain_sources(&track.effects) {
            if heard.contains_key(source)
                && let Some(sources) = heard.get_mut(group)
            {
                sources.insert(source);
            }
        }
    }
    // Take away the groups that hear no other until none is left, or only circles are.
    loop {
        let quiet: Vec<&str> = heard
            .iter()
            .filter(|(_, sources)| sources.is_empty())
            .map(|(id, _)| *id)
            .collect();
        if quiet.is_empty() {
            return !heard.is_empty();
        }
        for id in quiet {
            heard.remove(id);
            for sources in heard.values_mut() {
                sources.remove(id);
            }
        }
    }
}

/// The filter that a group plays through. A lane of the filter is heard also where nobody has
/// switched a filter on.
pub fn group_filter(group: &Group) -> Option<Filter> {
    let moved = ["cutoff", "resonance"]
        .iter()
        .any(|lane| group.automation.get(*lane).is_some_and(|x| !x.is_empty()));
    group.filter.or(moved.then_some(Filter::OPEN))
}

/// What mute and solo are asked of a track or a group
#[derive(Clone, Copy, Debug)]
pub struct Switches {
    pub muted: bool,
    pub solo: bool,
    /// The place of the group of a track
    pub group: Option<usize>,
}

/// Which channels are silent at their own fader
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Silences {
    pub tracks: Vec<bool>,
    pub groups: Vec<bool>,
    /// Whether nothing of a track is heard, by itself or through its group
    pub unheard: Vec<bool>,
}

/// A mute always counts. While something plays solo, a group plays solo with all its tracks, and a
/// track that plays solo is heard through its group. The solo of something outside a group silences
/// the group and leaves its tracks playing into it, for compressors that listen to the group.
pub fn silences(tracks: &[Switches], groups: &[Switches]) -> Silences {
    let solo = tracks.iter().chain(groups).any(|channel| channel.solo);
    // Groups of which only some tracks play solo
    let mut partly = vec![false; groups.len()];
    for track in tracks {
        if let Some(group) = track.group
            && track.solo
            && !groups[group].solo
        {
            partly[group] = true;
        }
    }
    let silent_groups: Vec<bool> = groups
        .iter()
        .zip(&partly)
        .map(|(group, partly)| group.muted || (solo && !group.solo && !partly))
        .collect();
    let silent_tracks: Vec<bool> = tracks
        .iter()
        .map(|track| {
            let others = track.group.map_or(solo, |group| partly[group]);
            track.muted || (others && !track.solo)
        })
        .collect();
    let unheard = tracks
        .iter()
        .zip(&silent_tracks)
        .map(|(track, silent)| *silent || track.group.is_some_and(|group| silent_groups[group]))
        .collect();
    Silences {
        tracks: silent_tracks,
        groups: silent_groups,
        unheard,
    }
}
