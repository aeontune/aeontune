//! The loops of a slice sampler and the patterns that play them. A port of parts of
//! `shared/sampler.ts`.

use crate::model::{FurtherLoop, Note, Origin, Pattern, PatternType, SamplerLoop, Track};
use aeon_dsp::math::js_round;

/// What stands for the first loop of a track, which has no ID
pub const FIRST_LOOP: &str = "";
/// The key of the first slice, C1. The next slices follow on the next keys.
pub const FIRST_SLICE_PITCH: u8 = 36;
/// Ticks of a quarter note in a loop. Both resolutions of a project divide it.
pub const LOOP_PPQ: u32 = 15_360;

/// A loop of a track by its ID, or its first one under `FIRST_LOOP`
pub fn track_loop<'a>(track: &'a Track, id: &str) -> Option<&'a SamplerLoop> {
    if id == FIRST_LOOP {
        return track.sampler.as_ref();
    }
    let found = track.more_loops.iter().find(|x| x.id == id);
    found.map(|x| &x.sampler)
}

/// The loops of a track, the first one first
pub(crate) fn track_loops(track: &Track) -> impl Iterator<Item = &SamplerLoop> {
    let more = track.more_loops.iter().map(|x| &x.sampler);
    track.sampler.iter().chain(more)
}

/// The ID of the loop that a pattern plays on a track. A pattern that names none of the track, such
/// as one that came from another track, plays the first one.
pub fn pattern_loop<'a>(track: &'a Track, pattern: &Pattern) -> &'a str {
    let id = pattern.loop_id.as_deref();
    let found = track.more_loops.iter().find(|x| Some(x.id.as_str()) == id);
    found.map_or(FIRST_LOOP, |x| &x.id)
}

/// Replace a loop of a track, or add it where no loop has the ID.
pub(crate) fn set_loop(track: &mut Track, id: &str, sampler: SamplerLoop) {
    if id == FIRST_LOOP {
        track.sampler = Some(sampler);
    } else if let Some(known) = track.more_loops.iter_mut().find(|x| x.id == id) {
        known.sampler = sampler;
    } else {
        let id = id.into();
        track.more_loops.push(FurtherLoop { id, sampler });
    }
}

/// Take a loop away from a track. The next one takes the place of the first.
pub(crate) fn remove_loop(track: &mut Track, id: &str) {
    if id != FIRST_LOOP {
        track.more_loops.retain(|x| x.id != id);
        return;
    }
    track.sampler = if track.more_loops.is_empty() {
        None
    } else {
        Some(track.more_loops.remove(0).sampler)
    };
}

/// How long a loop is in a project, and the notes that play it: one for each slice, until the next
/// slice starts
pub fn loop_notes(
    sampler: &SamplerLoop,
    ppq: u32,
    mut new_id: impl FnMut() -> String,
) -> (u32, Vec<Note>) {
    let ticks = |tick: u32| js_round(f64::from(tick) * f64::from(ppq) / f64::from(LOOP_PPQ)) as u32;
    let length = ticks(sampler.length_ticks).max(1);
    // Slices sound in the order of their time, which a file may give another order than their keys.
    let mut order: Vec<(u32, usize)> = sampler
        .slices
        .iter()
        .enumerate()
        .map(|(index, slice)| (ticks(slice.tick).min(length - 1), index))
        .collect();
    order.sort_unstable();
    let notes = order
        .iter()
        .enumerate()
        .map(|(place, &(at, index))| {
            let next = order[place + 1..].iter().find(|(other, _)| *other > at);
            Note {
                id: new_id(),
                pitch: FIRST_SLICE_PITCH.saturating_add(index as u8),
                velocity: 100,
                slide: None,
                accent: None,
                lyric: None,
                start_tick: at,
                duration_ticks: next.map_or(length, |(next, _)| *next) - at,
                // The loop is the choice of the user, so a generator leaves its notes alone.
                origin: Origin::User,
                locked: false,
            }
        })
        .collect();
    (length, notes)
}

/// A pattern that plays a loop of a track
pub fn loop_pattern(
    sampler: &SamplerLoop,
    ppq: u32,
    track_id: &str,
    loop_id: &str,
    id: String,
    new_id: impl FnMut() -> String,
) -> Pattern {
    let (length_ticks, notes) = loop_notes(sampler, ppq, new_id);
    Pattern {
        id,
        length_ticks,
        number: None,
        kind: Some(PatternType::Piano),
        track_id: Some(track_id.into()),
        loop_id: (loop_id != FIRST_LOOP).then(|| loop_id.into()),
        notes,
    }
}

/// Whether notes still play a loop as it was written, with none moved, added or removed
pub fn plays_loop(length: u32, notes: &[Note], sampler: &SamplerLoop, ppq: u32) -> bool {
    let (written_length, written) = loop_notes(sampler, ppq, String::new);
    let row = |x: &Note| (x.start_tick, x.pitch, x.duration_ticks);
    length == written_length
        && notes.len() == written.len()
        && written
            .iter()
            .all(|note| notes.iter().any(|other| row(other) == row(note)))
}
