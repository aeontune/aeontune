//! A song as a MIDI file, the same bytes that `shared/midi.ts` writes

use crate::compile::{PlayedTrack, compile};
use crate::model::{DRUM_CHANNEL, Project, Track};
use aeon_dsp::math::js_round;

const GENERAL_MIDI: &str = "general-midi";

struct Event {
    tick: u32,
    /// What comes first at the same tick: a note ends before the next one starts.
    order: u8,
    bytes: Vec<u8>,
}

impl Event {
    /// Something about the whole file or track, at its start
    fn start(order: u8, bytes: Vec<u8>) -> Self {
        Self {
            tick: 0,
            order,
            bytes,
        }
    }
}

/// A number in groups of seven bits
fn length(value: u32, data: &mut Vec<u8>) {
    for shift in [21, 14, 7] {
        if value >> shift > 0 {
            data.push((value >> shift) as u8 & 127 | 128);
        }
    }
    data.push(value as u8 & 127);
}

fn meta(kind: u8, data: &[u8]) -> Vec<u8> {
    let mut bytes = vec![255, kind];
    length(data.len() as u32, &mut bytes);
    bytes.extend(data);
    bytes
}

fn chunk(mut events: Vec<Event>, end: u32, file: &mut Vec<u8>) {
    events.sort_by_key(|event| (event.tick, event.order));
    let mut data = Vec::new();
    let mut previous = 0;
    for event in events {
        length(event.tick - previous, &mut data);
        data.extend(event.bytes);
        previous = event.tick;
    }
    length(end - previous, &mut data);
    data.extend([255, 47, 0]);
    file.extend(b"MTrk");
    file.extend((data.len() as u32).to_be_bytes());
    file.extend(data);
}

/// The number of a General MIDI program, which its ID starts with
fn program_number(id: &str) -> Option<u8> {
    let rest = id.strip_prefix("gm-")?;
    let (digits, name) = rest.split_at_checked(3)?;
    let plain = |x: u8| x.is_ascii_lowercase() || x.is_ascii_digit() || x == b'-';
    let named = name.is_empty() || name.starts_with('-') && name.bytes().all(plain);
    if !named || !digits.bytes().all(|x| x.is_ascii_digit()) {
        return None;
    }
    let number: u8 = digits.parse().ok()?;
    (1..=128).contains(&number).then(|| number - 1)
}

/// The program that a track names. Only the General MIDI instrument has one.
fn program(track: &Track) -> Option<u8> {
    let named = track.preset_id.as_deref() == Some(GENERAL_MIDI) && track.channel != DRUM_CHANNEL;
    let patch = track.patch.as_ref();
    named.then(|| {
        patch
            .and_then(|patch| program_number(&patch.program))
            .unwrap_or(0)
    })
}

fn notes(track: &PlayedTrack, program: Option<u8>) -> Vec<Event> {
    let mut events = vec![Event::start(0, meta(3, track.name.as_bytes()))];
    events.extend(program.map(|program| Event::start(1, vec![0xc0 | track.channel, program])));
    for note in &track.notes {
        events.push(Event {
            tick: note.tick,
            order: 2,
            bytes: vec![0x90 | track.channel, note.pitch, note.velocity],
        });
        events.push(Event {
            tick: note.tick + note.duration,
            order: 1,
            bytes: vec![0x80 | track.channel, note.pitch, 0],
        });
    }
    events
}

/// A file with a track for the tempo and the sections, and one for each track with notes
pub fn midi_file(project: &Project) -> Vec<u8> {
    let song = compile(project);
    let tempo = js_round(60_000_000.0 / song.bpm) as u32;
    let mut conductor = vec![
        Event::start(0, meta(3, song.title.as_bytes())),
        Event::start(1, meta(81, &tempo.to_be_bytes()[1..])),
        Event::start(2, meta(88, &[4, 2, 24, 8])),
    ];
    conductor.extend(song.sections.iter().map(|section| Event {
        tick: section.tick,
        order: 3,
        bytes: meta(6, section.name.as_bytes()),
    }));
    // An audio track has no notes, so a MIDI file has no track for it.
    let tracks = project.tracks.iter().zip(&song.tracks);
    let tracks: Vec<_> = tracks
        .filter(|(_, played)| played.audio.is_none())
        .collect();
    let mut file = b"MThd\0\0\0\x06\0\x01".to_vec();
    file.extend((tracks.len() as u16 + 1).to_be_bytes());
    file.extend((song.ppq as u16).to_be_bytes());
    chunk(conductor, song.duration, &mut file);
    for (track, played) in tracks {
        chunk(notes(played, program(track)), song.duration, &mut file);
    }
    file
}
