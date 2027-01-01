//! Words on notes

use crate::compile::PlayedNote;
use crate::text::trim;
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
