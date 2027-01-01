//! Words on notes

use crate::compile::PlayedNote;
use crate::edits::{Checked, refuse};
use crate::model::{LyricLine, Project};
use crate::text::trim;
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::Arc;

/// A piece of a word for an instrument: the word with its hyphens, and which piece of it sounds
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SungLyric {
    pub word: Arc<str>,
    pub part: usize,
}

/// What every onset says, with the word it belongs to, by the tick of the onset. An instrument
/// needs the whole word to pronounce a piece of it.
pub fn sung_lyrics(notes: &[PlayedNote]) -> BTreeMap<u32, SungLyric> {
    let mut onsets: BTreeMap<u32, &str> = BTreeMap::new();
    for note in notes {
        let piece = onsets.entry(note.tick).or_default();
        if piece.is_empty() {
            *piece = note.lyric.as_deref().map_or("", trim);
        }
    }
    let mut sung = BTreeMap::new();
    let mut word: Vec<(u32, &str)> = Vec::new();
    let mut close = |word: &mut Vec<(u32, &str)>| {
        let pieces: Vec<&str> = word.iter().map(|(_, piece)| *piece).collect();
        let whole: Arc<str> = pieces.join("-").into();
        for (part, (tick, _)) in word.drain(..).enumerate() {
            let word = whole.clone();
            sung.insert(tick, SungLyric { word, part });
        }
    };
    for (tick, lyric) in onsets {
        // An onset without a piece holds a vowel inside a word without ending the word.
        if lyric.is_empty() {
            continue;
        }
        let piece = lyric.trim_end_matches('-');
        if !piece.is_empty() {
            word.push((tick, piece));
        }
        if !lyric.ends_with('-') {
            close(&mut word);
        }
    }
    close(&mut word);
    sung
}

/// A change of the lines of the song
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum LyricsChange {
    Add {
        line: LyricLine,
    },
    Update {
        line_id: String,
        fields: LineFields,
    },
    /// Move a line and every line after it by the same time
    Shift {
        line_id: String,
        ticks: i64,
    },
    /// Give the words from character `at` on to a new line that starts at `tick`. Characters are
    /// counted as JavaScript does.
    Split {
        line_id: String,
        new_id: String,
        at: usize,
        tick: u32,
    },
    Delete {
        line_id: String,
    },
    Replace {
        lines: Vec<LyricLine>,
    },
}

/// What changes on a line. The rest stays.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineFields {
    pub text: Option<String>,
    pub start_tick: Option<u32>,
    pub duration_ticks: Option<u32>,
}

fn end_of(line: &LyricLine) -> u32 {
    line.start_tick.saturating_add(line.duration_ticks)
}

/// Put lines in order, where each ends at the latest when the next one starts.
fn settle(lines: &mut [LyricLine]) -> Checked<()> {
    lines.sort_by_key(|line| line.start_tick);
    for at in 1..lines.len() {
        let next = lines[at].start_tick;
        let line = &mut lines[at - 1];
        if end_of(line) <= next {
            continue;
        }
        if next == line.start_tick {
            return refuse("Another line of the lyrics starts at the same place.");
        }
        line.duration_ticks = next - line.start_tick;
    }
    Ok(())
}

/// A port of `changeLyrics` in `shared/song-lyrics.ts`. The caller checks the project.
pub(crate) fn change_lyrics(project: &mut Project, change: LyricsChange) -> Checked<()> {
    let duration = project.duration_ticks;
    let lines = &mut project.lyrics;
    let place = |lines: &[LyricLine], id: &str| {
        let at = lines.iter().position(|line| line.id == id);
        at.map_or_else(|| refuse("Unknown line of the lyrics"), Ok)
    };
    match change {
        LyricsChange::Replace { lines: next } => *lines = next,
        LyricsChange::Add { line } => lines.push(line),
        LyricsChange::Delete { line_id } => {
            let at = place(lines, &line_id)?;
            lines.remove(at);
            return Ok(());
        }
        LyricsChange::Update { line_id, fields } => {
            let at = place(lines, &line_id)?;
            let line = &mut lines[at];
            line.text = fields.text.unwrap_or_else(|| line.text.clone());
            line.start_tick = fields.start_tick.unwrap_or(line.start_tick);
            line.duration_ticks = fields.duration_ticks.unwrap_or(line.duration_ticks);
        }
        LyricsChange::Shift { line_id, ticks } => {
            let at = place(lines, &line_id)?;
            let moved = |line: &LyricLine| i64::from(line.start_tick).saturating_add(ticks);
            let first = moved(&lines[at]);
            let last = lines.last().map_or(0, moved);
            if first < 0
                || (at > 0 && first <= i64::from(lines[at - 1].start_tick))
                || last >= i64::from(duration)
            {
                return refuse("The lines of the lyrics have no room there.");
            }
            for line in &mut lines[at..] {
                line.start_tick = moved(line) as u32;
                line.duration_ticks = line.duration_ticks.min(duration - line.start_tick);
            }
        }
        LyricsChange::Split {
            line_id,
            new_id,
            at: character,
            tick,
        } => {
            let at = place(lines, &line_id)?;
            let line = &mut lines[at];
            let units: Vec<u16> = line.text.encode_utf16().collect();
            let (before, after) = units.split_at(character.min(units.len()));
            let [before, after] =
                [before, after].map(|part| trim(&String::from_utf16_lossy(part)).to_owned());
            if before.is_empty() || after.is_empty() {
                return refuse("A split needs words on both sides.");
            }
            let end = end_of(line);
            if tick <= line.start_tick || tick >= end {
                return refuse("A line of the lyrics can only be split inside it.");
            }
            line.text = before;
            line.duration_ticks = tick - line.start_tick;
            lines.insert(
                at + 1,
                LyricLine {
                    id: new_id,
                    text: after,
                    start_tick: tick,
                    duration_ticks: end - tick,
                },
            );
            return Ok(());
        }
    }
    settle(lines)
}
