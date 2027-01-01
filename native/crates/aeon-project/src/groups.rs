//! Tracks that play through one channel, and who hears whom

use crate::model::{COLORS, Effect, EffectKind, Filter, Group, Project, Track};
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
    circle(tracks, groups, None)
}

/// Whether a compressor of a track or a group can listen to another track or group
pub fn can_listen(project: &Project, listener: &str, source: &str) -> bool {
    listener != source && !circle(&project.tracks, &project.groups, Some((listener, source)))
}

/// @param more A track with a compressor that would listen to a source
fn circle(tracks: &[Track], groups: &[Group], more: Option<(&str, &str)>) -> bool {
    let mut heard: HashMap<&str, HashSet<&str>> = groups
        .iter()
        .map(|group| (group.id.as_str(), HashSet::new()))
        .collect();
    for track in tracks {
        let Some(group) = track.group_id.as_deref() else {
            continue;
        };
        let more = more.filter(|(listener, _)| *listener == track.id);
        for source in sidechain_sources(&track.effects).chain(more.map(|(_, source)| source)) {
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

/// Make the compressors deaf that listen to a channel which goes away. They keep their settings and
/// are bypassed: listening to its own channel, one would press down a sound that nothing ducks.
pub(crate) fn forget_source(effects: &mut [Effect], id: &str) {
    for effect in effects {
        if let EffectKind::Compressor {
            sidechain_track_id, ..
        } = &mut effect.kind
            && sidechain_track_id.as_deref() == Some(id)
        {
            *sidechain_track_id = None;
            effect.bypass = true;
        }
    }
}

/// Whether a track can join a group without a compressor that then hears itself
pub fn can_join(tracks: &[Track], groups: &[Group], track_id: &str, group_id: &str) -> bool {
    let mut tracks = tracks.to_vec();
    for track in tracks.iter_mut().filter(|track| track.id == track_id) {
        track.group_id = Some(group_id.into());
    }
    !sidechain_circle(&tracks, groups)
}

/// A track without a color of its own takes one from its place. It keeps that when it moves.
pub(crate) fn give_colors(tracks: &mut [Track]) {
    for (index, track) in tracks.iter_mut().enumerate() {
        track.color.get_or_insert((index % COLORS) as u8);
    }
}

/// Let tracks join a group, or leave theirs without one. Those that join stand behind the tracks
/// that the group has, or where the first of them stood if it has none. Those that leave stand
/// behind the group that they were in.
pub(crate) fn regroup(tracks: &mut Vec<Track>, track_ids: &[String], group_id: Option<&str>) {
    give_colors(tracks);
    let joins = |track: &Track| track_ids.contains(&track.id);
    let Some(first) = tracks.iter().position(joins) else {
        return;
    };
    let (mut moved, mut others): (Vec<Track>, Vec<Track>) =
        std::mem::take(tracks).into_iter().partition(joins);
    let behind = |id: Option<&str>| {
        let id = id?;
        let last = others
            .iter()
            .rposition(|x| x.group_id.as_deref() == Some(id));
        last.map(|last| last + 1)
    };
    let place = behind(group_id).unwrap_or_else(|| {
        // Where the first of them stood, or behind the group around that place
        let group_at = |at: usize| others.get(at).and_then(|x| x.group_id.as_deref());
        let around = first.checked_sub(1).and_then(group_at);
        let mut place = first;
        if around.is_some() && group_at(first) == around {
            place = behind(around).unwrap_or(first);
        }
        // A track that leaves its group stands behind it, and the first one too.
        if group_id.is_none() {
            place = place.max(behind(moved[0].group_id.as_deref()).unwrap_or(0));
        }
        place.min(others.len())
    });
    for track in &mut moved {
        track.group_id = group_id.map(Into::into);
    }
    others.splice(place..place, moved);
    *tracks = others;
}

/// Move a track to a place. In its group a track moves alone. Beyond the group it takes the whole
/// group along, and a group that it moves into is passed as a whole.
pub(crate) fn move_track(tracks: &mut Vec<Track>, from: usize, to: usize) {
    give_colors(tracks);
    let group = tracks[from].group_id.clone();
    let target = tracks[to].group_id.clone();
    if group.is_some() && target == group {
        let track = tracks.remove(from);
        tracks.insert(to, track);
        return;
    }
    let passed = |(at, track): (usize, &Track)| match &target {
        None => at == to,
        Some(_) => track.group_id == target,
    };
    let mut ends = tracks.iter().enumerate();
    let place = if to < from {
        ends.position(passed)
    } else {
        ends.rposition(passed).map(|last| last + 1)
    }
    .unwrap_or(to);
    let (mut before, mut block, mut after) = (Vec::new(), Vec::new(), Vec::new());
    for (at, track) in std::mem::take(tracks).into_iter().enumerate() {
        let moves = match &group {
            None => at == from,
            Some(_) => track.group_id == group,
        };
        if moves {
            block.push(track);
        } else if at < place {
            before.push(track);
        } else {
            after.push(track);
        }
    }
    before.append(&mut block);
    before.append(&mut after);
    *tracks = before;
}

/// The track that a moved one will stand beside
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Landing {
    Before(usize),
    /// Only at the end
    After(usize),
}

/// Where a track lands when it moves to a place. Beyond its group it takes the group along.
pub fn landing(tracks: &[Track], from: usize, to: usize) -> Option<Landing> {
    if from == to || from >= tracks.len() || to >= tracks.len() {
        return None;
    }
    let group = &tracks[from].group_id;
    let together = group.is_some() && tracks[to].group_id != *group;
    let moves =
        |track: &Track| track.id == tracks[from].id || (together && track.group_id == *group);
    let mut order = tracks.to_vec();
    move_track(&mut order, from, to);
    let place = |track: &Track| tracks.iter().position(|x| x.id == track.id);
    let last = order.iter().rposition(moves)?;
    if let Some(next) = order.get(last + 1) {
        return place(next).map(Landing::Before);
    }
    let first = order.iter().position(moves)?;
    place(order.get(first.checked_sub(1)?)?).map(Landing::After)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tracks() -> Vec<Track> {
        let named = |id: &str, group: Option<&str>| -> Track {
            serde_json::from_value(serde_json::json!({
                "id": id, "name": id, "kind": "midi", "role": "lead", "presetId": "pluck",
                "channel": 1, "muted": false, "solo": false, "gain": 1.0, "pan": 0.0,
                "locked": false, "groupId": group,
            }))
            .unwrap()
        };
        vec![
            named("kick", Some("drums")),
            named("hats", Some("drums")),
            named("bass", None),
            named("lead", None),
        ]
    }

    #[test]
    fn a_track_lands_before_the_next_one_or_after_the_last() {
        assert_eq!(landing(&tracks(), 2, 2), None);
        assert_eq!(landing(&tracks(), 3, 2), Some(Landing::Before(2)));
        assert_eq!(landing(&tracks(), 2, 3), Some(Landing::After(3)));
    }

    #[test]
    fn a_track_lands_beside_a_group_and_takes_its_own_along() {
        assert_eq!(landing(&tracks(), 3, 1), Some(Landing::Before(0)));
        assert_eq!(landing(&tracks(), 1, 0), Some(Landing::Before(0)));
        assert_eq!(landing(&tracks(), 0, 2), Some(Landing::Before(3)));
        assert_eq!(landing(&tracks(), 1, 3), Some(Landing::After(3)));
    }

    #[test]
    fn a_compressor_does_not_hear_itself_through_a_group() {
        let project = |sources: &str| -> Project {
            let mut tracks = tracks();
            tracks[2].group_id = Some("low".into());
            tracks[2].effects = serde_json::from_str(sources).unwrap();
            let mut project =
                crate::parse(include_str!("../../aeon-play/tests/mixer-song.json")).unwrap();
            let group = |id: &str| Group {
                id: id.into(),
                ..serde_json::from_value(serde_json::json!({
                    "id": id, "name": id, "muted": false, "solo": false, "gain": 1.0, "pan": 0.0,
                }))
                .unwrap()
            };
            project.groups = vec![group("drums"), group("low")];
            project.tracks = tracks;
            project
        };
        let free = project("[]");
        assert!(can_listen(&free, "bass", "kick") && can_listen(&free, "bass", "drums"));
        assert!(!can_listen(&free, "bass", "bass"));
        // The bass is heard in its own group.
        assert!(!can_listen(&free, "bass", "low"));
        let ducked = project(
            r#"[{"id":"x","type":"compressor","bypass":false,"mix":100,"thresholdDb":-24,"ratio":4,
                "attackMs":10,"releaseMs":150,"makeupDb":0,"sidechainTrackId":"drums"}]"#,
        );
        assert!(!can_listen(&ducked, "kick", "low"));
        assert!(can_listen(&ducked, "kick", "bass"));
    }
}
