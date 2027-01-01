//! New notes and chords for whole bars of the song. A port of `shared/range-edits.ts`.

use crate::edits::{Checked, refuse};
use crate::model::*;
use crate::patterns::pattern_bank;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// Whole bars of the song
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BarRange {
    pub start: u32,
    pub duration: u32,
}

impl BarRange {
    pub fn end(self) -> u32 {
        self.start.saturating_add(self.duration)
    }
}

/// A new note, from the start of the range
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewNote {
    pub pitch: u8,
    pub velocity: u8,
    pub start_tick: u32,
    pub duration_ticks: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slide: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accent: Option<bool>,
}

/// A new chord, from the start of the range
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewChord {
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub root: u8,
    pub quality: String,
}

fn overlap(a: (u32, u32), b: (u32, u32)) -> bool {
    a.0 < b.0.saturating_add(b.1) && b.0 < a.0.saturating_add(a.1)
}

/// A track without an editor plays the way of its patterns.
pub fn plays_mono(project: &Project, track: &Track) -> bool {
    track.editor.map_or_else(
        || {
            let bank = pattern_bank(project, &track.id);
            bank.iter().any(|x| x.kind == Some(PatternType::Mono))
        },
        |editor| editor == Editor::Mono,
    )
}

fn check_bars(project: &Project, range: BarRange) -> Checked<()> {
    let bar = project.ppq * 4;
    let BarRange { start, duration } = range;
    if duration == 0
        || !start.is_multiple_of(bar)
        || !duration.is_multiple_of(bar)
        || range.end() > project.duration_ticks
    {
        return refuse("Choose whole bars inside the song");
    }
    Ok(())
}

fn track_in<'a>(project: &'a Project, track_id: &str, range: BarRange) -> Checked<&'a Track> {
    let Some(track) = project.tracks.iter().find(|x| x.id == track_id) else {
        return refuse("Unknown track");
    };
    if track.kind == TrackKind::Audio {
        return refuse("An audio track has no notes");
    }
    check_bars(project, range)?;
    Ok(track)
}

/// The notes of a clip between two ticks, one for each time that they play
fn placed_notes(clip: &Clip, pattern: &Pattern, from: u32, to: u32) -> Vec<Note> {
    let clip_end = clip.start_tick + clip.duration_ticks;
    let end = to.min(clip_end);
    let length = pattern.length_ticks;
    let first = if clip.repeat {
        from.saturating_sub(clip.start_tick) / length
    } else {
        0
    };
    let mut notes = Vec::new();
    let mut start = clip.start_tick + first * length;
    while start < end {
        for note in &pattern.notes {
            let at = start + note.start_tick;
            if at >= from && at < end {
                notes.push(Note {
                    start_tick: at,
                    duration_ticks: note.duration_ticks.min(clip_end - at),
                    pitch: (i16::from(note.pitch) + clip.transpose) as u8,
                    ..note.clone()
                });
            }
        }
        if !clip.repeat {
            break;
        }
        start += length;
    }
    notes
}

fn touches(clip: &Clip, track_id: &str, range: BarRange) -> bool {
    clip.track_id == track_id
        && clip.start_tick < range.end()
        && clip.start_tick + clip.duration_ticks > range.start
}

fn pattern_of<'a>(project: &'a Project, clip: &Clip) -> &'a Arc<Pattern> {
    let pattern = project.patterns.iter().find(|x| x.id == clip.pattern_id);
    pattern.expect("a checked project has the patterns of its clips")
}

/// What a track has in a range as the track plays it, with times from the start of the range. The
/// notes of a repeated pattern have the same ID.
pub fn range_notes(project: &Project, track_id: &str, range: BarRange) -> Checked<Vec<Note>> {
    track_in(project, track_id, range)?;
    let mut notes: Vec<Note> = project
        .clips
        .iter()
        .filter(|clip| touches(clip, track_id, range))
        .flat_map(|clip| placed_notes(clip, pattern_of(project, clip), range.start, range.end()))
        .collect();
    for note in &mut notes {
        note.start_tick -= range.start;
    }
    notes.sort_by_key(|note| (note.start_tick, note.pitch));
    Ok(notes)
}

/// The bars that patterns can start and end at without cutting a note
fn segments(notes: &[Note], length: u32, bar: u32) -> Vec<(u32, u32)> {
    let mut segments = Vec::new();
    let mut start = 0;
    for end in (bar..=length).step_by(bar as usize) {
        if notes.iter().any(|note| crosses(span(note), end)) {
            continue;
        }
        segments.push((start, end));
        start = end;
    }
    segments
}

fn span(note: &Note) -> (u32, u32) {
    (note.start_tick, note.duration_ticks)
}

fn crosses((start, duration): (u32, u32), tick: u32) -> bool {
    start < tick && start.saturating_add(duration) > tick
}

/// Makers of IDs for what a new range needs
pub(crate) struct RangeIds<'a> {
    pub pattern: &'a mut dyn FnMut() -> String,
    pub clip: &'a mut dyn FnMut() -> String,
    pub note: &'a mut dyn FnMut() -> String,
}

/// Replace the generated notes of one track in whole bars. Notes that the user wrote or locked stay
/// where they are, and so does everything outside the range, even if its pattern is shared.
pub(crate) fn replace_range(
    project: &mut Project,
    track_id: &str,
    range: BarRange,
    added: &[NewNote],
    ids: &mut RangeIds,
) -> Checked<()> {
    let track = track_in(project, track_id, range)?.clone();
    if track.locked {
        return refuse("Edit would affect a locked track");
    }
    let mono = plays_mono(project, &track);
    let (from, to) = (range.start, range.end());
    let bar = project.ppq * 4;
    for clip in project.clips.iter().filter(|x| touches(x, track_id, range)) {
        // A held note cannot be cut without changing what plays outside the range.
        let near = placed_notes(clip, pattern_of(project, clip), 0, to);
        if near
            .iter()
            .any(|note| crosses(span(note), from) || crosses(span(note), to))
        {
            return refuse(format!(
                "A held note of {} crosses the edge of these bars. Choose more bars.",
                track.name
            ));
        }
    }

    let mut notes = range_notes(project, track_id, range)?;
    notes.retain(|note| note.locked || note.origin == Origin::User);
    for note in added {
        if note.start_tick.saturating_add(note.duration_ticks) > range.duration {
            return refuse("A new note is outside the chosen bars");
        }
        let new = (note.start_tick, note.duration_ticks);
        if notes
            .iter()
            .any(|other| (mono || note.pitch == other.pitch) && overlap(new, span(other)))
        {
            return refuse("Edit would affect a protected note");
        }
    }

    let mut new_patterns: Vec<Arc<Pattern>> = Vec::new();
    let mut clips = Vec::new();
    for clip in &project.clips {
        if !touches(clip, track_id, range) {
            clips.push(clip.clone());
            continue;
        }
        let pattern = pattern_of(project, clip);
        let end = clip.start_tick + clip.duration_ticks;
        if clip.start_tick < from {
            clips.push(Clip {
                duration_ticks: from - clip.start_tick,
                ..clip.clone()
            });
        }
        if end <= to {
            continue;
        }
        // The rest of a pattern that is cut in the middle becomes a pattern of its own.
        let length = pattern.length_ticks;
        let phase = (to - clip.start_tick) % length;
        let next = if clip.repeat && phase > 0 {
            end.min(to + length - phase)
        } else {
            to
        };
        let tail_end = if clip.repeat { next } else { end };
        if tail_end > to {
            let plain = Clip {
                transpose: 0,
                ..clip.clone()
            };
            let mut rest = placed_notes(&plain, pattern, to, tail_end);
            for note in &mut rest {
                note.id = (ids.note)();
                note.start_tick -= to;
            }
            let id = (ids.pattern)();
            clips.push(Clip {
                id: (ids.clip)(),
                pattern_id: id.clone(),
                start_tick: to,
                duration_ticks: tail_end - to,
                repeat: false,
                ..clip.clone()
            });
            new_patterns.push(Arc::new(Pattern {
                id,
                number: None,
                length_ticks: tail_end - to,
                notes: rest,
                ..Pattern::clone(pattern)
            }));
        }
        if clip.repeat && next < end {
            clips.push(Clip {
                id: (ids.clip)(),
                start_tick: next,
                duration_ticks: end - next,
                ..clip.clone()
            });
        }
    }

    notes.extend(added.iter().map(|note| Note {
        id: String::new(),
        pitch: note.pitch,
        velocity: note.velocity,
        slide: note.slide,
        accent: note.accent,
        lyric: None,
        start_tick: note.start_tick,
        duration_ticks: note.duration_ticks,
        origin: Origin::Generated,
        locked: false,
    }));
    for note in &mut notes {
        // Equal bars are found by what they hold.
        note.id.clear();
    }
    notes.sort_by_key(|note| (note.start_tick, note.pitch));
    let banked = track.workflow == Some(Workflow::Pattern);
    let mut known: Vec<(u32, Vec<Note>, String)> = Vec::new();
    // Whether the last clip is one of these bars, which the next one can extend
    let mut extends = false;
    // The timeline gets one clip. The pattern workflow gets short patterns and repeats equal ones.
    let parts = if banked {
        segments(&notes, range.duration, bar)
    } else {
        vec![(0, range.duration)]
    };
    for (start, end) in parts {
        let content: Vec<Note> = notes
            .iter()
            .filter(|note| (start..end).contains(&note.start_tick))
            .map(|note| Note {
                start_tick: note.start_tick - start,
                ..note.clone()
            })
            .collect();
        if content.is_empty() {
            extends = false;
            continue;
        }
        let length = end - start;
        let same = known
            .iter()
            .find(|(other, notes, _)| *other == length && *notes == content);
        let id = if let Some((_, _, id)) = same {
            id.clone()
        } else {
            let id = (ids.pattern)();
            let mut named = content.clone();
            for note in &mut named {
                note.id = (ids.note)();
            }
            new_patterns.push(Arc::new(Pattern {
                id: id.clone(),
                length_ticks: length,
                number: None,
                kind: Some(match (track.is_drums(), mono) {
                    (true, _) => PatternType::Drums,
                    (false, true) => PatternType::Mono,
                    (false, false) => PatternType::Piano,
                }),
                track_id: banked.then(|| track.id.clone()),
                loop_id: None,
                notes: named,
            }));
            known.push((length, content, id.clone()));
            id
        };
        match clips.last_mut() {
            Some(last) if extends && last.pattern_id == id => {
                last.duration_ticks += length;
                last.repeat = true;
            }
            _ => clips.push(Clip {
                id: (ids.clip)(),
                track_id: track.id.clone(),
                pattern_id: id,
                start_tick: from + start,
                duration_ticks: length,
                repeat: false,
                transpose: 0,
            }),
        }
        extends = true;
    }

    // Replaced patterns stay in the bank of a pattern track. On a timeline nothing could reach
    // them, so a new pattern takes the place of each and the numbers of the others stay.
    let bank: HashSet<String> = pattern_bank(project, track_id)
        .iter()
        .map(|pattern| pattern.id.clone())
        .collect();
    let used: HashSet<&str> = clips.iter().map(|clip| clip.pattern_id.as_str()).collect();
    let mut new_patterns = new_patterns.into_iter();
    let mut patterns = Vec::new();
    for mut pattern in std::mem::take(&mut project.patterns) {
        if used.contains(pattern.id.as_str()) || !bank.contains(&pattern.id) {
            patterns.push(pattern);
        } else if banked {
            if pattern.track_id.is_none() {
                Arc::make_mut(&mut pattern).track_id = Some(track.id.clone());
            }
            patterns.push(pattern);
        } else if pattern.track_id.is_none() {
            patterns.extend(new_patterns.next());
        } else {
            patterns.push(pattern);
        }
    }
    patterns.extend(new_patterns);
    (project.patterns, project.clips) = (patterns, clips);
    Ok(())
}

/// The chords of a range, with times from the start of the range. Chords at the edges are cut.
pub fn range_chords(project: &Project, range: BarRange) -> Checked<Vec<NewChord>> {
    check_bars(project, range)?;
    let mut chords: Vec<NewChord> = project
        .harmony
        .iter()
        .filter(|x| {
            overlap(
                (x.start_tick, x.duration_ticks),
                (range.start, range.duration),
            )
        })
        .map(|x| {
            let start = x.start_tick.max(range.start);
            let end = (x.start_tick + x.duration_ticks).min(range.end());
            NewChord {
                start_tick: start - range.start,
                duration_ticks: end - start,
                root: x.root,
                quality: x.quality.clone(),
            }
        })
        .collect();
    chords.sort_by_key(|chord| chord.start_tick);
    Ok(chords)
}

/// Replace the chords of whole bars. A chord that stays the same keeps its other settings.
pub(crate) fn replace_chords(
    project: &mut Project,
    range: BarRange,
    chords: &[NewChord],
    new_id: &mut impl FnMut() -> String,
) -> Checked<()> {
    check_bars(project, range)?;
    let place = |x: &Chord| (x.start_tick, x.duration_ticks);
    if project
        .harmony
        .iter()
        .any(|x| crosses(place(x), range.start) || crosses(place(x), range.end()))
    {
        return refuse("A chord crosses the edge of these bars. Choose more bars.");
    }
    let (replaced, kept): (Vec<Chord>, Vec<Chord>) = std::mem::take(&mut project.harmony)
        .into_iter()
        .partition(|x| overlap(place(x), (range.start, range.duration)));
    let mut sorted = chords.to_vec();
    sorted.sort_by_key(|chord| chord.start_tick);
    let mut harmony = kept;
    let mut stays = HashSet::new();
    let mut added: Vec<Chord> = Vec::new();
    let mut before = 0;
    for chord in sorted {
        let end = chord.start_tick.saturating_add(chord.duration_ticks);
        if end > range.duration || chord.start_tick < before {
            return refuse("The new chords do not fit the chosen bars");
        }
        before = end;
        let start_tick = range.start + chord.start_tick;
        let same = replaced.iter().find(|old| {
            old.start_tick == start_tick
                && old.duration_ticks == chord.duration_ticks
                && old.root == chord.root
                && old.quality == chord.quality
        });
        if let Some(old) = same {
            stays.insert(old.id.clone());
            harmony.push(old.clone());
            continue;
        }
        let new = Chord {
            id: new_id(),
            start_tick,
            duration_ticks: chord.duration_ticks,
            root: chord.root,
            quality: chord.quality,
            extensions: Vec::new(),
            inversion: 0,
        };
        added.push(new.clone());
        harmony.push(new);
    }
    harmony.sort_by_key(|chord| chord.start_tick);
    let gone: HashSet<&str> = replaced
        .iter()
        .map(|chord| chord.id.as_str())
        .filter(|id| !stays.contains(*id))
        .collect();
    // Each new chord belongs to the first section around it.
    let mut own: HashMap<usize, Vec<&str>> = HashMap::new();
    for chord in &added {
        let section = project.sections.iter().position(|x| {
            chord.start_tick >= x.start_tick
                && chord.start_tick + chord.duration_ticks <= x.start_tick + x.duration_ticks
        });
        if let Some(section) = section {
            own.entry(section).or_default().push(&chord.id);
        }
    }
    for (at, section) in project.sections.iter_mut().enumerate() {
        let own = own.remove(&at).unwrap_or_default();
        if own.is_empty()
            && !section
                .chord_ids
                .iter()
                .any(|id| gone.contains(id.as_str()))
        {
            continue;
        }
        let before = section.chord_ids.iter().map(String::as_str);
        let ids: HashSet<&str> = before.filter(|id| !gone.contains(id)).chain(own).collect();
        section.chord_ids = harmony
            .iter()
            .filter(|chord| ids.contains(chord.id.as_str()))
            .map(|chord| chord.id.clone())
            .collect();
    }
    project.harmony = harmony;
    Ok(())
}
