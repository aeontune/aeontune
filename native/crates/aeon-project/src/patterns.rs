//! Patterns as a track uses them: its bank, their numbers, and placements in whole bars. A port of
//! `shared/pattern-workflow.ts`.

use crate::edits::{Checked, refuse};
use crate::model::{Clip, Note, Pattern, Project, Track};
use crate::sampler::pattern_loop;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;

/// The patterns that a track can use, in the order that gives them their numbers
pub fn pattern_bank<'a>(project: &'a Project, track_id: &str) -> Vec<&'a Arc<Pattern>> {
    let placed: HashSet<&str> = project
        .clips
        .iter()
        .filter(|clip| clip.track_id == track_id)
        .map(|clip| clip.pattern_id.as_str())
        .collect();
    let patterns = project.patterns.iter();
    patterns
        .filter(|x| x.track_id.as_deref() == Some(track_id) || placed.contains(x.id.as_str()))
        .collect()
}

/// The patterns with notes that play a loop of a slice sampler
pub(crate) fn loop_patterns(project: &Project, track: &Track, loop_id: &str) -> Vec<Arc<Pattern>> {
    pattern_bank(project, &track.id)
        .into_iter()
        .filter(|x| !x.notes.is_empty() && pattern_loop(track, x) == loop_id)
        .cloned()
        .collect()
}

/// The number of each pattern of a bank, in its order. A new pattern takes the lowest free one.
pub fn pattern_numbers(bank: &[&Arc<Pattern>]) -> Vec<u32> {
    let mut taken = BTreeSet::new();
    let own: Vec<Option<u32>> = bank
        .iter()
        .map(|pattern| pattern.number.filter(|number| taken.insert(*number)))
        .collect();
    let mut free = 1;
    let mut next = || {
        while !taken.insert(free) {
            free += 1;
        }
        free
    };
    own.into_iter()
        .map(|number| number.unwrap_or_else(&mut next))
        .collect()
}

/// Take a pattern and its placements away. The others keep their numbers.
pub(crate) fn remove_pattern(project: &mut Project, id: &str) {
    let mut numbers: HashMap<String, u32> = HashMap::new();
    for track in &project.tracks {
        let bank = pattern_bank(project, &track.id);
        if bank.iter().any(|pattern| pattern.id == id) {
            let named = bank.iter().map(|pattern| pattern.id.clone());
            numbers.extend(named.zip(pattern_numbers(&bank)));
        }
    }
    project.patterns.retain(|pattern| pattern.id != id);
    for pattern in &mut project.patterns {
        if let Some(number) = numbers.get(&pattern.id)
            && pattern.number != Some(*number)
        {
            Arc::make_mut(pattern).number = Some(*number);
        }
    }
    project.clips.retain(|clip| clip.pattern_id != id);
}

/// Whole bars for a pattern. A pattern that ends inside a bar starts again there.
fn bars_of(project: &Project, length: u32) -> u32 {
    let bar = project.ppq * 4;
    length.div_ceil(bar).max(1) * bar
}

fn pattern_bars(project: &Project) -> HashMap<String, u32> {
    let patterns = project.patterns.iter();
    patterns
        .map(|x| (x.id.clone(), bars_of(project, x.length_ticks)))
        .collect()
}

/// What a track plays in a bar
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PatternCell {
    pub pattern_id: String,
    pub clip_id: String,
    /// The bar, from 0, where this repeat of the pattern starts. Longer patterns fill more cells.
    pub start: u32,
    /// How far the clip has played when the bar starts
    pub played: u32,
}

/// The pattern that a track plays in each bar
pub fn pattern_cells(project: &Project, track_id: &str) -> Vec<Option<PatternCell>> {
    let bar = project.ppq * 4;
    let mut cells = vec![None; project.duration_ticks.div_ceil(bar) as usize];
    let lengths = pattern_bars(project);
    for clip in project.clips.iter().filter(|x| x.track_id == track_id) {
        let length = lengths[&clip.pattern_id];
        let end = if clip.repeat {
            clip.duration_ticks
        } else {
            clip.duration_ticks.min(length)
        };
        for played in (0..end).step_by(bar as usize) {
            cells[((clip.start_tick + played) / bar) as usize] = Some(PatternCell {
                pattern_id: clip.pattern_id.clone(),
                clip_id: clip.id.clone(),
                start: (clip.start_tick + played - played % length) / bar,
                played,
            });
        }
    }
    cells
}

/// Put a pattern at a bar, or clear the pattern there with `None`. Repeats around the bar keep
/// their timing. A pattern that is partly covered stops where the new one starts.
pub(crate) fn place_pattern(
    project: &mut Project,
    track_id: &str,
    start: u32,
    pattern_id: Option<&str>,
    new_id: &mut impl FnMut() -> String,
) -> Checked<()> {
    let lengths = pattern_bars(project);
    let bar = project.ppq * 4;
    let (mut from, mut to) = (start, start + bar);
    if let Some(id) = pattern_id {
        let Some(length) = lengths.get(id) else {
            return refuse("Unknown pattern");
        };
        to = start + length;
    } else if let Some(current) = project.clips.iter().find(|clip| {
        clip.track_id == track_id
            && clip.start_tick <= start
            && clip.start_tick + clip.duration_ticks > start
    }) {
        let length = lengths[&current.pattern_id];
        from = current.start_tick + (start - current.start_tick) / length * length;
        to = to.max(from + length);
    }
    let to = to.min(project.duration_ticks);

    let (mut others, mut lane) = (Vec::new(), Vec::new());
    for clip in std::mem::take(&mut project.clips) {
        let end = clip.start_tick + clip.duration_ticks;
        if clip.track_id != track_id {
            others.push(clip);
        } else if end <= from || clip.start_tick >= to {
            lane.push(clip);
        } else {
            let before = clip.start_tick < from;
            let length = lengths[&clip.pattern_id];
            let next = clip.start_tick + (to - clip.start_tick).div_ceil(length) * length;
            if before {
                lane.push(Clip {
                    duration_ticks: from - clip.start_tick,
                    ..clip.clone()
                });
            }
            if clip.repeat && next < end {
                lane.push(Clip {
                    id: if before { new_id() } else { clip.id.clone() },
                    start_tick: next,
                    duration_ticks: end - next,
                    ..clip
                });
            }
        }
    }
    if let Some(id) = pattern_id {
        let pattern = project.patterns.iter().find(|pattern| pattern.id == id);
        lane.push(Clip {
            id: new_id(),
            track_id: track_id.into(),
            pattern_id: id.into(),
            start_tick: start,
            duration_ticks: to - start,
            repeat: pattern.is_some_and(|x| x.length_ticks < to - start),
            transpose: 0,
        });
    }

    // Neighbouring bars of one pattern become one repeating clip, as the timeline shows them.
    lane.sort_by_key(|clip| clip.start_tick);
    let mut merged: Vec<Clip> = Vec::new();
    for clip in lane {
        match merged.last_mut() {
            Some(previous)
                if previous.pattern_id == clip.pattern_id
                    && previous.transpose == clip.transpose
                    && previous.start_tick + previous.duration_ticks == clip.start_tick
                    && previous.duration_ticks % lengths[&clip.pattern_id] == 0 =>
            {
                previous.duration_ticks += clip.duration_ticks;
                previous.repeat = true;
            }
            _ => merged.push(clip),
        }
    }
    others.extend(merged);
    project.clips = others;
    Ok(())
}

/// The whole bars that one repeat of a pattern takes
pub fn repeat_ticks(project: &Project, pattern: &Pattern) -> u32 {
    bars_of(project, pattern.length_ticks)
}

/// How many times in a row a clip plays its pattern
pub fn clip_repeats(project: &Project, clip: &Clip) -> u32 {
    let pattern = project.patterns.iter().find(|x| x.id == clip.pattern_id);
    pattern.map_or(1, |x| {
        clip.duration_ticks.div_ceil(repeat_ticks(project, x))
    })
}

/// Play the pattern of a clip a number of times in a row, over what the added bars had.
pub(crate) fn repeat_pattern(
    project: &mut Project,
    clip: &Clip,
    repeats: u32,
    new_id: &mut impl FnMut() -> String,
) -> Checked<()> {
    let current = clip_repeats(project, clip);
    let pattern = project.patterns.iter().find(|x| x.id == clip.pattern_id);
    let Some(length) = pattern.map(|x| repeat_ticks(project, x)) else {
        return refuse("Unknown pattern");
    };
    let id = (repeats > current).then_some(clip.pattern_id.as_str());
    for index in current.min(repeats)..current.max(repeats) {
        let start = clip.start_tick + index * length;
        if start >= project.duration_ticks {
            break;
        }
        place_pattern(project, &clip.track_id, start, id, new_id)?;
    }
    Ok(())
}

/// Cut or extend a pattern everywhere it plays. Its placements keep their bars and fill them. A
/// pattern that grows over its bars takes the bars after each placement, as far as they are free.
/// Of the `restored` notes, which an earlier cut removed, those that fit come back.
pub(crate) fn resize_pattern(project: &mut Project, id: &str, length: u32, restored: &[Note]) {
    let Some(at) = project.patterns.iter().position(|x| x.id == id) else {
        return;
    };
    let before = repeat_ticks(project, &project.patterns[at]);
    let after = bars_of(project, length);
    let pattern = Arc::make_mut(&mut project.patterns[at]);
    let cut = pattern.length_ticks;
    let back: Vec<Note> = restored
        .iter()
        .filter(|note| note.start_tick >= cut && !pattern.notes.iter().any(|x| x.id == note.id))
        .cloned()
        .collect();
    pattern.notes.extend(back);
    pattern.length_ticks = length;
    shorten(&mut pattern.notes, length);
    let starts: Vec<(String, u32)> = project
        .clips
        .iter()
        .map(|clip| (clip.track_id.clone(), clip.start_tick))
        .collect();
    let bar = project.ppq * 4;
    for clip in project.clips.iter_mut().filter(|x| x.pattern_id == id) {
        let following = starts
            .iter()
            .filter(|(track, start)| *track == clip.track_id && *start > clip.start_tick)
            .map(|(_, start)| *start)
            .min();
        let end = following.map_or(project.duration_ticks, |x| x.min(project.duration_ticks));
        // Every repeat of the placement gets the bars of the longer pattern.
        let wanted = if after > before {
            clip.duration_ticks.div_ceil(before).saturating_mul(after)
        } else {
            clip.duration_ticks.div_ceil(bar).max(1) * bar
        };
        clip.duration_ticks = clip.duration_ticks.max(wanted.min(end - clip.start_tick));
        clip.repeat = length < clip.duration_ticks;
    }
}

/// Keep what starts before an end, and cut what sounds over it.
pub(crate) fn shorten(notes: &mut Vec<Note>, length: u32) {
    notes.retain(|note| note.start_tick < length);
    for note in notes {
        note.duration_ticks = note.duration_ticks.min(length - note.start_tick);
    }
}

/// One pattern from the start of an otherwise empty song, for hearing it alone
pub fn pattern_song(project: &Project, track_id: &str, pattern_id: &str) -> Option<Project> {
    let pattern = project.patterns.iter().find(|x| x.id == pattern_id)?;
    project.tracks.iter().find(|x| x.id == track_id)?;
    let length = pattern.length_ticks;
    Some(Project {
        duration_ticks: project.duration_ticks.max(length),
        song_end_tick: Some(length),
        // A pattern is heard without the recordings of the song.
        audio_clips: Vec::new(),
        clips: vec![Clip {
            id: "pattern-preview".into(),
            track_id: track_id.into(),
            pattern_id: pattern_id.into(),
            start_tick: 0,
            duration_ticks: length,
            repeat: false,
            transpose: 0,
        }],
        ..project.clone()
    })
}
