//! What one voice and an arpeggiator make of the notes of a clip

use crate::compile::PlayedNote;
use aeon_dsp::math::js_round;
use std::collections::BTreeMap;

/// Notes in the order of their onsets for an instrument with one voice. The highest note of a
/// chord plays, a note ends where the next one starts, and a note that overlaps slides.
pub fn monophonic(notes: Vec<PlayedNote>, end: u32) -> Vec<PlayedNote> {
    let mut line: Vec<PlayedNote> = Vec::with_capacity(notes.len());
    for note in notes {
        if note.tick >= end {
            break;
        }
        let Some(previous) = line.last_mut() else {
            line.push(note);
            continue;
        };
        if previous.tick == note.tick {
            if note.pitch > previous.pitch {
                let slide_from = previous.slide_from.or(note.slide_from);
                *previous = PlayedNote { slide_from, ..note };
            }
            continue;
        }
        let mut current = note;
        let release = previous.tick + previous.duration;
        if release > current.tick {
            previous.duration = current.tick - previous.tick;
        }
        if release > current.tick || (previous.slide && release == current.tick) {
            current.slide_from = Some(previous.pitch);
        }
        line.push(current);
    }
    line
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    Up,
    Down,
    UpDown,
    Random,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Arpeggio {
    pub direction: Direction,
    /// Steps in a whole note: 4, 8, 12, 16, 24 or 32
    pub division: u32,
    pub octaves: u32,
    /// Percent of a step that a note sounds
    pub gate: f64,
    /// Picks the order of a random arpeggio
    pub seed: u32,
}

/// A number that depends only on the step and the seed, so a seek lands on the same notes
fn scramble(index: u32, seed: u32) -> u32 {
    let mut x = index.wrapping_add(1).wrapping_mul(0x9e37_79b1)
        ^ seed.wrapping_add(1).wrapping_mul(0x85eb_ca6b);
    x = (x ^ (x >> 16)).wrapping_mul(0x7feb_352d);
    x = (x ^ (x >> 15)).wrapping_mul(0x846c_a68b);
    x ^ (x >> 16)
}

fn pitch_index(index: u32, count: u32, arpeggio: Arpeggio) -> u32 {
    if count == 1 {
        return 0;
    }
    match arpeggio.direction {
        Direction::Random => {
            let seed = arpeggio.seed;
            let pick = scramble(index, seed) % count;
            // Step aside where the step before drew the same note, so that few notes repeat.
            if index == 0 || pick != scramble(index - 1, seed) % count {
                return pick;
            }
            let aside = scramble(index, seed.wrapping_add(1)) % (count - 1);
            (pick + 1 + aside) % count
        }
        Direction::Down => count - 1 - index % count,
        Direction::Up => index % count,
        Direction::UpDown => {
            let turn = 2 * count - 2;
            let phase = index % turn;
            phase.min(turn - phase)
        }
    }
}

/// The notes of an arpeggiator from `start` up to `end`. Steps lie on the time of the project, and
/// a phrase begins where its first note does, also when `start` is inside it.
pub fn arpeggiate(
    notes: &[PlayedNote],
    ppq: u32,
    start: u32,
    end: u32,
    arpeggio: Arpeggio,
) -> Vec<PlayedNote> {
    let step = ppq * 4 / arpeggio.division;
    let grid = |tick: u32| tick.div_ceil(step) * step;
    let gate = js_round(f64::from(step) * arpeggio.gate / 100.0).max(1.0) as u32;
    let mut steps = Vec::new();
    let mut held: BTreeMap<u8, &PlayedNote> = BTreeMap::new();
    let (mut next, mut phrase, mut release) = (0, 0, 0);
    let mut tick = grid(start);
    while tick < end {
        while next < notes.len() && notes[next].tick <= tick {
            let note = &notes[next];
            next += 1;
            let off = note.tick + note.duration;
            if note.tick >= release {
                phrase = grid(note.tick);
            }
            release = release.max(off);
            if off <= tick {
                continue;
            }
            let prior = held.get(&note.pitch);
            if prior.is_none_or(|prior| prior.tick + prior.duration <= off) {
                held.insert(note.pitch, note);
            }
        }
        held.retain(|_, note| note.tick + note.duration > tick);
        if held.is_empty() {
            let Some(note) = notes.get(next) else { break };
            tick = grid(note.tick);
            continue;
        }
        let mut voices = held.clone();
        for octave in 1..arpeggio.octaves {
            for (&pitch, &note) in &held {
                let raised = u32::from(pitch) + 12 * octave;
                if raised <= 127 {
                    voices.entry(raised as u8).or_insert(note);
                }
            }
        }
        let place = pitch_index((tick - phrase) / step, voices.len() as u32, arpeggio);
        if let Some((&pitch, source)) = voices.iter().nth(place as usize) {
            let left = source.tick + source.duration - tick;
            steps.push(PlayedNote {
                tick,
                pitch,
                velocity: source.velocity,
                duration: gate.min(left).min(end - tick),
                ..Default::default()
            });
        }
        tick += step;
    }
    steps
}
