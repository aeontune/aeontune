//! The song as a player gets it: every clip written out as notes in the order of time

use crate::articulation::monophonic;
use crate::model::{AudioClip, Editor, Pattern, PatternType, Project, Recording, TrackKind};
use aeon_dsp::math::js_round;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayedNote {
    pub tick: u32,
    pub duration: u32,
    pub pitch: u8,
    pub velocity: u8,
    /// The pitch that a legato note glides from
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slide_from: Option<u8>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub slide: bool,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "text")]
    pub lyric: Option<Arc<str>>,
    /// The loop of a slice sampler, unless it is the first one
    #[serde(
        rename = "loop",
        skip_serializing_if = "Option::is_none",
        serialize_with = "text"
    )]
    pub sampler_loop: Option<Arc<str>>,
}

fn text<S: serde::Serializer>(value: &Option<Arc<str>>, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(value.as_deref().unwrap_or_default())
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayedClip {
    pub id: String,
    pub audio_id: String,
    pub tick: u32,
    pub duration: u32,
    /// Seconds into the recording where the clip starts
    pub offset: f64,
    /// As a factor
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gain: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fade_in: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fade_out: Option<u32>,
    /// Ticks from the start of the clip to the end of its fade-out
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fade_end: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PlayedTrack {
    pub id: String,
    pub name: String,
    pub channel: u8,
    /// The clips of an audio track, which has no notes
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio: Option<Vec<PlayedClip>>,
    pub notes: Vec<PlayedNote>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PlayedSection {
    pub id: String,
    pub name: String,
    pub tick: u32,
    pub duration: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Arrangement {
    pub title: String,
    pub bpm: f64,
    pub ppq: u32,
    pub duration: u32,
    pub sections: Vec<PlayedSection>,
    /// In the order of the tracks of the project
    pub tracks: Vec<PlayedTrack>,
}

/// How often a pattern plays in a clip
pub(crate) fn repetitions(duration: u32, repeat: bool, pattern: &Pattern) -> u32 {
    if repeat {
        duration.div_ceil(pattern.length_ticks)
    } else {
        1
    }
}

/// The gain and fades of a clip. A recording that is shorter than its clip ends inside it, and the
/// fade-out then ends with the sound.
fn level(project: &Project, recording: &Recording, clip: &AudioClip, played: &mut PlayedClip) {
    let seconds =
        f64::from(recording.frames - clip.offset_frames) / f64::from(recording.sample_rate);
    let ticks = (seconds / project.seconds_per_tick() - 1e-9)
        .ceil()
        .max(1.0);
    let end = f64::from(clip.duration_ticks).min(ticks) as u32;
    let (mut fade_in, mut fade_out) = (
        clip.fade_in_ticks.unwrap_or(0),
        clip.fade_out_ticks.unwrap_or(0),
    );
    let total = fade_in + fade_out;
    if total > end {
        fade_in = js_round(f64::from(fade_in) * f64::from(end) / f64::from(total)) as u32;
        fade_out = end - fade_in;
    }
    played.gain = clip.gain_db.map(|db| aeon_dsp::math::pow(10.0, db / 20.0));
    played.fade_in = (fade_in > 0).then_some(fade_in);
    if fade_out > 0 {
        (played.fade_out, played.fade_end) = (Some(fade_out), Some(end));
    }
}

pub fn compile(project: &Project) -> Arrangement {
    let end = project.song_end_tick.unwrap_or(project.duration_ticks);
    let mut tracks: Vec<PlayedTrack> = project
        .tracks
        .iter()
        .map(|track| PlayedTrack {
            id: track.id.clone(),
            name: track.name.clone(),
            channel: track.channel,
            audio: (track.kind == TrackKind::Audio).then(Vec::new),
            notes: Vec::new(),
        })
        .collect();
    let places: HashMap<&str, usize> = project
        .tracks
        .iter()
        .enumerate()
        .map(|(place, track)| (track.id.as_str(), place))
        .collect();
    let patterns: HashMap<&str, &Pattern> = project
        .patterns
        .iter()
        .map(|pattern| (pattern.id.as_str(), &**pattern))
        .collect();
    for clip in project.clips.iter().filter(|clip| clip.start_tick < end) {
        let clip_end = end.min(clip.start_tick + clip.duration_ticks);
        let place = places[clip.track_id.as_str()];
        let (source, pattern) = (&project.tracks[place], patterns[clip.pattern_id.as_str()]);
        if pattern.notes.is_empty() {
            continue;
        }
        // A pattern that names no loop of this track plays the first one.
        let sampler_loop: Option<Arc<str>> = pattern
            .loop_id
            .as_deref()
            .filter(|id| source.more_loops.iter().any(|x| x.id == *id))
            .map(Into::into);
        let mut notes = Vec::new();
        for repetition in 0..repetitions(clip_end - clip.start_tick, clip.repeat, pattern) {
            let offset = clip.start_tick + repetition * pattern.length_ticks;
            for note in &pattern.notes {
                let tick = offset + note.start_tick;
                if tick >= clip_end {
                    continue;
                }
                let accent = note.accent == Some(true);
                notes.push(PlayedNote {
                    tick,
                    duration: note.duration_ticks.min(clip_end - tick),
                    pitch: (i16::from(note.pitch) + clip.transpose) as u8,
                    velocity: note.velocity.max(if accent { 115 } else { 0 }),
                    slide_from: None,
                    slide: note.slide == Some(true),
                    lyric: note.lyric.as_deref().map(Into::into),
                    sampler_loop: sampler_loop.clone(),
                });
            }
        }
        let mono = source
            .editor
            .map_or(pattern.kind == Some(PatternType::Mono), |editor| {
                editor == Editor::Mono
            });
        if mono {
            notes.sort_by_key(|note| note.tick);
            notes = monophonic(notes, clip.start_tick + clip.duration_ticks);
        }
        tracks[place].notes.append(&mut notes);
    }
    let recordings: HashMap<&str, &Recording> = project
        .recordings
        .iter()
        .map(|recording| (recording.id.as_str(), recording))
        .collect();
    for clip in project.audio_clips.iter().filter(|x| x.start_tick < end) {
        let recording = recordings[clip.audio_id.as_str()];
        let mut played = PlayedClip {
            id: clip.id.clone(),
            audio_id: clip.audio_id.clone(),
            tick: clip.start_tick,
            duration: clip.duration_ticks.min(end - clip.start_tick),
            offset: f64::from(clip.offset_frames) / f64::from(recording.sample_rate),
            gain: None,
            fade_in: None,
            fade_out: None,
            fade_end: None,
        };
        level(project, recording, clip, &mut played);
        let track = &mut tracks[places[clip.track_id.as_str()]];
        track.audio.get_or_insert_default().push(played);
    }
    for track in &mut tracks {
        track.notes.sort_by_key(|note| note.tick);
        if let Some(audio) = &mut track.audio {
            audio.sort_by_key(|clip| clip.tick);
        }
    }
    let mut sections: Vec<PlayedSection> = project
        .sections
        .iter()
        .filter(|section| section.start_tick < end)
        .map(|section| PlayedSection {
            id: section.id.clone(),
            name: section.label.clone(),
            tick: section.start_tick,
            duration: section.duration_ticks.min(end - section.start_tick),
        })
        .collect();
    sections.sort_by_key(|section| section.tick);
    Arrangement {
        title: project.title.clone(),
        bpm: project.bpm(),
        ppq: project.ppq,
        duration: end,
        sections,
        tracks,
    }
}
