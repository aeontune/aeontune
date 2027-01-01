//! Changes of a project. Each one is checked as a whole, and a refused one changes nothing. A port
//! of `shared/project-edits.ts`, whose words it uses for what it refuses.

use crate::groups::{can_join, forget_source, move_track, regroup, sidechain_sources};
use crate::lyrics::{LyricsChange, change_lyrics};
use crate::model::*;
use crate::patterns::*;
use crate::ranges::{BarRange, NewChord, NewNote, RangeIds, replace_chords, replace_range};
use crate::sampler::*;
use crate::{Invalid, validate};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::Arc;

/// Why a change is refused, in the words of the web version
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Refused(pub String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

impl From<Invalid> for Refused {
    fn from(invalid: Invalid) -> Self {
        Self(invalid.to_string())
    }
}

pub type Checked<T> = Result<T, Refused>;

pub(crate) fn refuse<T>(why: impl Into<String>) -> Checked<T> {
    Err(Refused(why.into()))
}

/// What a note is, without its ID, its origin and its lock
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteFields {
    pub pitch: u8,
    pub velocity: u8,
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub slide: Option<bool>,
    pub accent: Option<bool>,
    pub lyric: Option<String>,
}

/// What changes on a note. The rest stays.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NoteUpdate {
    pub pitch: Option<u8>,
    pub velocity: Option<u8>,
    pub start_tick: Option<u32>,
    pub duration_ticks: Option<u32>,
    pub slide: Option<bool>,
    pub accent: Option<bool>,
    /// Empty words take the words of the note away.
    pub lyric: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum NoteChange {
    Add { id: String, fields: NoteFields },
    Update { note_id: String, fields: NoteUpdate },
    Delete { note_id: String },
    SetNoteLock { note_id: String, locked: bool },
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipPlacement {
    pub track_id: String,
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub repeat: bool,
    pub transpose: i16,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioClipPlacement {
    pub track_id: String,
    pub start_tick: u32,
    pub duration_ticks: u32,
    pub offset_frames: u32,
}

/// What changes on the fader of a track. The rest stays.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Mix {
    pub gain: Option<f64>,
    pub trim_db: Option<f64>,
    pub pan: Option<f64>,
    pub muted: Option<bool>,
    pub solo: Option<bool>,
}

/// What changes on a group. The rest stays.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GroupChanges {
    pub name: Option<String>,
    pub muted: Option<bool>,
    pub solo: Option<bool>,
    pub gain: Option<f64>,
    pub trim_db: Option<f64>,
    pub pan: Option<f64>,
    pub automation: Option<Automation>,
    pub filter: Option<Filter>,
    pub tone: Option<Tone>,
    pub effects: Option<Vec<Effect>>,
}

/// What changes on the level of an audio clip. The rest stays.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ClipLevel {
    pub gain_db: Option<f64>,
    pub fade_in_ticks: Option<u32>,
    pub fade_out_ticks: Option<u32>,
}

/// A recording that gets an audio track of its own, with the clip that plays it there
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct AudioTrackImport {
    pub audio: Recording,
    pub clip: AudioClip,
    /// A new track, or an empty audio track of the project, which takes the name
    pub track: Track,
}

/// What a track plays: a drum machine, an instrument with notes, or recordings
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Plays {
    Drums,
    Notes,
    Audio,
}

impl Plays {
    pub fn of(track: &Track) -> Self {
        match track.kind {
            TrackKind::Audio => Self::Audio,
            TrackKind::Midi if track.is_drums() => Self::Drums,
            TrackKind::Midi => Self::Notes,
        }
    }
}

/// Who writes notes. A generator cannot change those of the user.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Writer {
    User,
    Generator,
}

/// Whether an edit of a placed pattern is heard only there or everywhere it plays
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PatternMode {
    #[default]
    Unique,
    Shared,
}

/// New generated notes for one track
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackNotes {
    pub track_id: String,
    pub notes: Vec<NewNote>,
}

/// A section that a text names
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamedSection {
    pub id: String,
    pub label: String,
    pub role: SectionRole,
    pub start_tick: u32,
}

/// A new pattern and the bar where it plays
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewPlacement {
    pub pattern: Pattern,
    pub start_tick: u32,
}

/// A change of a project. The names are those of `ProjectChange` on the web, where the comments
/// say more about each.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "kebab-case", rename_all_fields = "camelCase")]
pub enum Change {
    AddTrack {
        track: Box<Track>,
    },
    /// Give a track a new place. One that moves beyond its group takes the group along.
    MoveTrack {
        track_id: String,
        index: usize,
    },
    /// Take a track away with its clips and the patterns that no other track plays.
    DeleteTrack {
        track_id: String,
    },
    RenameTrack {
        track_id: String,
        name: String,
    },
    AddGroup {
        group: Box<Group>,
        track_ids: Vec<String>,
    },
    SetGroup {
        group_id: String,
        changes: Box<GroupChanges>,
    },
    DeleteGroup {
        group_id: String,
    },
    /// Let a track join a group, or leave its group without one.
    SetTrackGroup {
        track_id: String,
        group_id: Option<String>,
    },
    SetTrackEditor {
        track_id: String,
        editor: Editor,
    },
    SetSongEnd {
        tick: u32,
    },
    SetSectionMarker {
        id: String,
        label: String,
        tick: u32,
        role: Option<SectionRole>,
    },
    RemoveSectionMarker {
        id: String,
    },
    ResizeSection {
        id: String,
        duration_ticks: u32,
    },
    ResizeClip {
        clip_id: String,
        duration_ticks: u32,
    },
    DuplicateClip {
        clip_id: String,
        start_tick: u32,
    },
    /// A track changes between drums, notes and audio only while it is empty.
    SetTrackSound {
        track_id: String,
        preset_id: String,
        kind: Option<Plays>,
    },
    /// With a recording, add it to the project in the same step.
    AddAudioClip {
        clip: AudioClip,
        audio: Option<Box<Recording>>,
    },
    UpdateAudioClip {
        clip_id: String,
        placement: AudioClipPlacement,
    },
    DeleteAudioClip {
        clip_id: String,
    },
    SetAudioClipLevel {
        clip_id: String,
        level: ClipLevel,
    },
    /// Put recordings on audio tracks of their own, as one step.
    ImportAudioTracks {
        imports: Vec<AudioTrackImport>,
    },
    /// Change the lyrics, and add the sections that a text names in the same step.
    EditLyrics {
        change: LyricsChange,
        #[serde(default)]
        sections: Vec<NamedSection>,
    },
    SetTrackAutomation {
        track_id: String,
        automation: Automation,
        filter: Option<Filter>,
    },
    SetTrackFilter {
        track_id: String,
        filter: Filter,
    },
    SetTrackTone {
        track_id: String,
        tone: Tone,
    },
    SetDrumLevels {
        track_id: String,
        levels: BTreeMap<u8, f64>,
    },
    SetDrumShapes {
        track_id: String,
        #[serde(deserialize_with = "crate::validate::read_shapes")]
        shapes: BTreeMap<u8, BTreeMap<&'static str, f64>>,
    },
    SetTrackEffects {
        track_id: String,
        effects: Vec<Effect>,
    },
    SetTrackTb303 {
        track_id: String,
        tb303: HiisiPanel,
    },
    SetTrackPatch {
        track_id: String,
        patch: Patch,
    },
    /// Give a slice sampler a loop, or change one. Patterns that still play the loop as it was
    /// written follow it to its new slices.
    SetTrackSampler {
        track_id: String,
        sampler: SamplerLoop,
        loop_id: Option<String>,
        audio: Option<Box<Recording>>,
        place: Option<Box<NewPlacement>>,
    },
    /// While patterns with notes play the loop, it stays unless they leave with it.
    RemoveTrackLoop {
        track_id: String,
        loop_id: Option<String>,
        #[serde(default)]
        with_patterns: bool,
    },
    /// Choose the loop that a clip, or a pattern everywhere, plays.
    SetPatternLoop {
        clip_id: Option<String>,
        pattern_id: Option<String>,
        loop_id: Option<String>,
    },
    SetTrackMix {
        track_id: String,
        mix: Mix,
    },
    SetTrackWorkflow {
        track_id: String,
        workflow: Workflow,
    },
    SetTrackColor {
        track_id: String,
        color: u8,
    },
    AddPattern {
        pattern: Pattern,
    },
    DeletePattern {
        pattern_id: String,
    },
    SetPatternLength {
        pattern_id: String,
        length_ticks: u32,
        /// Notes that an earlier cut removed. Those that fit come back.
        #[serde(default)]
        restored: Vec<Note>,
    },
    /// Put a pattern at a bar, or clear the bar. With a pattern, add it in the same step.
    PlacePattern {
        track_id: String,
        start_tick: u32,
        pattern_id: Option<String>,
        pattern: Option<Pattern>,
    },
    RepeatPattern {
        clip_id: String,
        repeats: u32,
    },
    /// New generated notes, and chords if given, for the same bars of one or more tracks
    ReplaceRange {
        start_tick: u32,
        duration_ticks: u32,
        tracks: Vec<TrackNotes>,
        chords: Option<Vec<NewChord>>,
    },
    SetMasterGain {
        gain: f64,
    },
    AddClip {
        clip: Clip,
        pattern: Option<Pattern>,
    },
    UpdateClip {
        clip_id: String,
        placement: ClipPlacement,
    },
    DeleteClip {
        clip_id: String,
    },
    AddChord {
        chord: Chord,
        section_id: Option<String>,
    },
    UpdateChord {
        chord: Chord,
    },
    DeleteChord {
        chord_id: String,
    },
    SetTrackLock {
        track_id: String,
        locked: bool,
    },
    /// Change notes of one clip, or of a pattern everywhere it plays.
    EditNotes {
        clip_id: Option<String>,
        pattern_id: Option<String>,
        source: Writer,
        #[serde(default)]
        pattern_mode: PatternMode,
        changes: Vec<NoteChange>,
    },
}

/// Every ID of a project, for finding new ones
fn all_ids(project: &Project) -> HashSet<String> {
    let mut ids: HashSet<String> = HashSet::from([project.project_id.clone()]);
    for track in &project.tracks {
        ids.insert(track.id.clone());
        ids.extend(track.more_loops.iter().map(|x| x.id.clone()));
    }
    for pattern in &project.patterns {
        ids.insert(pattern.id.clone());
        ids.extend(pattern.notes.iter().map(|x| x.id.clone()));
    }
    ids.extend(project.groups.iter().map(|x| x.id.clone()));
    ids.extend(project.clips.iter().map(|x| x.id.clone()));
    ids.extend(project.recordings.iter().map(|x| x.id.clone()));
    ids.extend(project.audio_clips.iter().map(|x| x.id.clone()));
    ids.extend(project.lyrics.iter().map(|x| x.id.clone()));
    ids.extend(project.sections.iter().map(|x| x.id.clone()));
    ids.extend(project.harmony.iter().map(|x| x.id.clone()));
    ids
}

/// Makes new IDs of one kind. Two kinds never give the same.
fn namer<'a>(kind: &str, revision: u64, used: &'a HashSet<String>) -> impl FnMut() -> String + 'a {
    let prefix = format!("{kind}-{revision}");
    let mut sequence = 0;
    move || {
        loop {
            sequence += 1;
            let id = format!("{prefix}-{sequence}");
            if !used.contains(&id) {
                return id;
            }
        }
    }
}

fn found<T>(item: Option<T>, what: &str) -> Checked<T> {
    item.map_or_else(|| refuse(format!("Unknown {what}")), Ok)
}

/// Lengths that no project can have are refused before anything is counted with them.
fn length(ticks: u32, what: &str) -> Checked<()> {
    if ticks == 0 || f64::from(ticks) > MAX_TICK {
        return Err(Invalid(what.into()).into());
    }
    Ok(())
}

fn track_at(project: &Project, id: &str) -> Checked<usize> {
    found(project.tracks.iter().position(|x| x.id == id), "track")
}

/// The place of a track that is not locked
fn editable(project: &Project, id: &str) -> Checked<usize> {
    let at = track_at(project, id)?;
    if project.tracks[at].locked {
        return refuse("Edit would affect a locked track");
    }
    Ok(at)
}

fn group_at(project: &Project, id: &str) -> Checked<usize> {
    found(project.groups.iter().position(|x| x.id == id), "group")
}

fn pattern_at(project: &Project, id: &str) -> Checked<usize> {
    found(project.patterns.iter().position(|x| x.id == id), "pattern")
}

fn clip_at(project: &Project, id: &str) -> Checked<usize> {
    found(project.clips.iter().position(|x| x.id == id), "clip")
}

fn has_locked(pattern: &Pattern) -> bool {
    pattern.notes.iter().any(|note| note.locked)
}

/// The tracks that keep a pattern in their bank or play it
fn pattern_tracks(project: &Project, pattern: &Pattern) -> BTreeSet<String> {
    let clips = project.clips.iter().filter(|x| x.pattern_id == pattern.id);
    let players = clips.map(|clip| clip.track_id.clone());
    players.chain(pattern.track_id.clone()).collect()
}

/// Whether a track has no patterns and no recordings, so that it can still change its kind
pub fn empty_track(project: &Project, id: &str) -> bool {
    let mut patterns = project.patterns.iter();
    !project.clips.iter().any(|x| x.track_id == id)
        && !patterns.any(|x| x.track_id.as_deref() == Some(id))
        && !project.audio_clips.iter().any(|x| x.track_id == id)
}

/// The first melodic channel that no track uses, or the first one when all are taken
pub fn free_channel(project: &Project) -> u8 {
    (0..16)
        .find(|&x| x != DRUM_CHANNEL && !project.tracks.iter().any(|track| track.channel == x))
        .unwrap_or(0)
}

/// Bass lines that are written in steps: an empty track of notes opens the step sequencer.
pub fn plays_in_steps(preset: Option<&str>) -> bool {
    matches!(preset, Some("acid" | "turso"))
}

/// Forget the recordings that no clip and no sampler plays. An undo history still knows them.
fn drop_unplayed_audio(project: &mut Project) {
    let loops = project.tracks.iter().flat_map(track_loops);
    let played: HashSet<&str> = loops
        .map(|x| x.audio_id.as_str())
        .chain(project.audio_clips.iter().map(|x| x.audio_id.as_str()))
        .collect();
    project
        .recordings
        .retain(|x| played.contains(x.id.as_str()));
}

/// Let patterns forget the loops that no track has any more.
fn forget_loops(project: &mut Project) {
    let loops = project.tracks.iter().flat_map(|x| &x.more_loops);
    let known: HashSet<&str> = loops.map(|x| x.id.as_str()).collect();
    for pattern in &mut project.patterns {
        let id = pattern.loop_id.as_deref();
        if id.is_some_and(|id| !known.contains(id)) {
            Arc::make_mut(pattern).loop_id = None;
        }
    }
}

/// Take the sidechain from the compressors that listen to a track or a group which goes away.
fn without_source(project: &mut Project, id: &str, what: &str) -> Checked<()> {
    let listens = |effects: &[Effect]| sidechain_sources(effects).any(|source| source == id);
    let mut tracks = project.tracks.iter();
    if tracks.any(|track| track.locked && track.id != id && listens(&track.effects)) {
        return refuse(format!(
            "A compressor of a locked track listens to this {what}"
        ));
    }
    for track in &mut project.tracks {
        forget_source(&mut track.effects, id);
    }
    for group in &mut project.groups {
        forget_source(&mut group.effects, id);
    }
    Ok(())
}

fn join(project: &mut Project, track_ids: &[String], group_id: Option<&str>) -> Checked<()> {
    for id in track_ids {
        editable(project, id)?;
        if let Some(group) = group_id
            && !can_join(&project.tracks, &project.groups, id, group)
        {
            return refuse("A compressor of this track would listen to its own group");
        }
    }
    regroup(&mut project.tracks, track_ids, group_id);
    Ok(())
}

/// A track leaves with its clips and recordings, and with the patterns that nothing else plays. A
/// pattern of its bank that another track plays stays with that track.
fn delete_track(project: &mut Project, id: &str) -> Checked<()> {
    editable(project, id)?;
    let (gone, clips): (Vec<Clip>, Vec<Clip>) = std::mem::take(&mut project.clips)
        .into_iter()
        .partition(|clip| clip.track_id == id);
    let playing = |clips: &[Clip]| -> HashSet<String> {
        clips.iter().map(|clip| clip.pattern_id.clone()).collect()
    };
    let (played, still_played) = (playing(&gone), playing(&clips));
    let leaves = |pattern: &Pattern| {
        let owned = match pattern.track_id.as_deref() {
            Some(owner) => owner == id,
            None => played.contains(&pattern.id),
        };
        owned && !still_played.contains(&pattern.id)
    };
    if project.patterns.iter().any(|x| leaves(x) && has_locked(x)) {
        return refuse("The track contains locked notes");
    }
    without_source(project, id, "track")?;
    // A track without a color of its own takes one from its place, which the others keep.
    crate::groups::give_colors(&mut project.tracks);
    project.tracks.retain(|track| track.id != id);
    project.clips = clips;
    project.patterns.retain(|pattern| !leaves(pattern));
    for pattern in &mut project.patterns {
        if pattern.track_id.as_deref() == Some(id) {
            Arc::make_mut(pattern).track_id = None;
        }
    }
    project.audio_clips.retain(|clip| clip.track_id != id);
    forget_loops(project);
    drop_unplayed_audio(project);
    Ok(())
}

/// Give a track another sound, and what belongs to another kind of sound: drums, notes or audio.
fn set_sound(project: &mut Project, at: usize, preset: String, kind: Option<Plays>) -> Checked<()> {
    let empty = empty_track(project, &project.tracks[at].id);
    let free = free_channel(project);
    let track = &mut project.tracks[at];
    let before = Plays::of(track);
    let in_steps = plays_in_steps(Some(&preset));
    let kind = kind.unwrap_or(before);
    if kind != before && !empty {
        return refuse("A track with patterns or recordings keeps its kind of instrument");
    }
    // A patch belongs to the sound that it was made on, and a loop to its sampler.
    let old = track.preset_id.replace(preset);
    track.patch = None;
    if old != track.preset_id {
        track.sampler = None;
        track.more_loops.clear();
    }
    let steps = if in_steps {
        Editor::Mono
    } else {
        Editor::Piano
    };
    if kind == before {
        // An empty track of notes takes the step sequencer with a bass that is written in steps
        // and gives it back.
        let gives_back = plays_in_steps(old.as_deref()) && track.editor == Some(Editor::Mono);
        if kind == Plays::Notes && empty && (in_steps || gives_back) {
            track.editor = Some(steps);
        }
        return Ok(());
    }
    if kind == Plays::Drums {
        track.channel = DRUM_CHANNEL;
    } else if track.is_drums() {
        track.channel = free;
    }
    let (model, role, editor) = match kind {
        Plays::Audio => (TrackKind::Audio, "audio", None),
        Plays::Drums => (TrackKind::Midi, "drums", Some(Editor::Drums)),
        Plays::Notes => (TrackKind::Midi, "instrument", Some(steps)),
    };
    (track.kind, track.role, track.editor) = (model, role.into(), editor);
    if kind != Plays::Notes {
        track.hiisi = None;
    }
    if kind != Plays::Drums {
        track.drum_levels = None;
        track.drum_shapes.clear();
    }
    if kind == Plays::Audio {
        track.workflow = None;
    }
    Ok(())
}

fn set_editor(project: &mut Project, at: usize, editor: Editor) -> Checked<()> {
    let drums = editor == Editor::Drums;
    let free = free_channel(project);
    let track = &mut project.tracks[at];
    track.editor = Some(editor);
    if drums == track.is_drums() {
        return Ok(());
    }
    if project.clips.iter().any(|clip| clip.track_id == track.id) {
        return refuse(
            "Move the clips to another track before changing between drums and melodic instruments.",
        );
    }
    track.channel = if drums { DRUM_CHANNEL } else { free };
    track.role = if drums { "drums" } else { "instrument" }.into();
    track.preset_id = None;
    track.sampler = None;
    track.more_loops.clear();
    Ok(())
}

/// Add recordings, each with its clip, to new audio tracks or to an empty one that takes a name.
fn import_tracks(project: &mut Project, imports: Vec<AudioTrackImport>) -> Checked<()> {
    if imports.is_empty() {
        return refuse("No recordings to import");
    }
    let ids: HashSet<&str> = imports.iter().map(|x| x.track.id.as_str()).collect();
    if ids.len() != imports.len() {
        return refuse("Every recording needs a track of its own");
    }
    let (mut recordings, mut clips) = (Vec::new(), Vec::new());
    for AudioTrackImport { audio, clip, track } in imports {
        if clip.track_id != track.id || clip.audio_id != audio.id {
            return refuse("The new clip must play the new recording on its track");
        }
        if project.tracks.iter().any(|x| x.id == track.id) {
            let at = editable(project, &track.id)?;
            let empty = empty_track(project, &track.id);
            if project.tracks[at].kind != TrackKind::Audio || !empty {
                return refuse("Recordings can only be imported to an empty audio track");
            }
            project.tracks[at].name = track.name;
        } else {
            project.tracks.push(track);
        }
        recordings.push(audio);
        clips.push(clip);
    }
    project.recordings.extend(recordings);
    project.audio_clips.extend(clips);
    Ok(())
}

fn add_recording(project: &mut Project, audio: Option<Box<Recording>>) {
    if let Some(audio) = audio
        && !project.recordings.iter().any(|x| x.id == audio.id)
    {
        project.recordings.push(*audio);
    }
}

/// The place of an audio clip on a track that is not locked
fn audio_clip_at(project: &Project, id: &str) -> Checked<usize> {
    let at = project.audio_clips.iter().position(|x| x.id == id);
    let at = found(at, "audio clip")?;
    editable(project, &project.audio_clips[at].track_id)?;
    Ok(at)
}

/// Write a pattern again as one that plays a loop, everywhere it is placed.
fn rewrite(
    project: &mut Project,
    id: &str,
    sampler: &SamplerLoop,
    new_id: &mut impl FnMut() -> String,
) {
    // The web version makes an ID for the whole pattern too, which it does not use.
    new_id();
    let (length, notes) = loop_notes(sampler, project.ppq, new_id);
    resize_pattern(project, id, length, &[]);
    if let Some(pattern) = project.patterns.iter_mut().find(|x| x.id == id) {
        Arc::make_mut(pattern).notes = notes;
    }
}

/// Write the patterns that play a loop as it was again for its new slices. A pattern that the user
/// changed or locked stays, and so does one that another track plays too.
fn follow_loop(
    project: &mut Project,
    at: usize,
    loop_id: &str,
    before: &SamplerLoop,
    after: &SamplerLoop,
) {
    // A new name, or the pitch or level of a slice, leaves every note where it is.
    let ppq = project.ppq;
    let (length, notes) = loop_notes(after, ppq, String::new);
    if plays_loop(length, &notes, before, ppq) {
        return;
    }
    let used = all_ids(project);
    let mut new_id = namer("note", project.revision_id, &used);
    for pattern in loop_patterns(project, &project.tracks[at], loop_id) {
        if !has_locked(&pattern)
            && pattern_tracks(project, &pattern).len() <= 1
            && plays_loop(pattern.length_ticks, &pattern.notes, before, ppq)
        {
            rewrite(project, &pattern.id, after, &mut new_id);
        }
    }
}

/// Take a loop away with the patterns that play it. A pattern that another track plays too stays
/// there and leaves this track alone.
fn delete_loop(
    project: &mut Project,
    track_id: &str,
    loop_id: &str,
    with_patterns: bool,
) -> Checked<()> {
    let at = editable(project, track_id)?;
    found(track_loop(&project.tracks[at], loop_id), "loop")?;
    let playing = loop_patterns(project, &project.tracks[at], loop_id);
    if !playing.is_empty() && !with_patterns {
        return refuse("Patterns still play this loop");
    }
    if playing.iter().any(|pattern| has_locked(pattern)) {
        return refuse("A pattern of this loop contains locked notes");
    }
    for pattern in playing {
        if pattern_tracks(project, &pattern).len() <= 1 {
            remove_pattern(project, &pattern.id);
            continue;
        }
        project
            .clips
            .retain(|clip| clip.track_id != track_id || clip.pattern_id != pattern.id);
        for other in &mut project.patterns {
            if other.id == pattern.id && other.track_id.as_deref() == Some(track_id) {
                Arc::make_mut(other).track_id = None;
            }
        }
    }
    remove_loop(&mut project.tracks[at], loop_id);
    forget_loops(project);
    drop_unplayed_audio(project);
    Ok(())
}

/// Let a clip or a pattern play another loop. A clip whose pattern plays elsewhere gets a copy. A
/// pattern that plays its loop as it was written plays the new one so.
fn choose_loop(
    project: &mut Project,
    clip_id: Option<&str>,
    pattern_id: Option<&str>,
    loop_id: &str,
) -> Checked<()> {
    let clip = clip_id.map(|id| clip_at(project, id)).transpose()?;
    let id = clip.map_or(pattern_id, |at| Some(&project.clips[at].pattern_id));
    let place = pattern_at(project, id.unwrap_or_default())?;
    let mut pattern = Pattern::clone(&project.patterns[place]);
    if has_locked(&pattern) {
        return refuse("The pattern contains locked notes");
    }
    let uses = project.clips.iter().filter(|x| x.pattern_id == pattern.id);
    let copied = clip.filter(|_| uses.count() > 1);
    let tracks = match copied {
        Some(at) => BTreeSet::from([project.clips[at].track_id.clone()]),
        None => pattern_tracks(project, &pattern),
    };
    for id in &tracks {
        editable(project, id)?;
    }
    let track = project
        .tracks
        .iter()
        .find(|x| tracks.contains(&x.id) && track_loop(x, loop_id).is_some());
    let track = found(track, "loop")?;
    let current = pattern_loop(track, &pattern);
    if current == loop_id {
        return refuse("The pattern already plays this loop");
    }
    let (Some(before), Some(after)) = (track_loop(track, current), track_loop(track, loop_id))
    else {
        return refuse("Unknown loop");
    };
    let after = after.clone();
    let written =
        plays_loop(pattern.length_ticks, &pattern.notes, before, project.ppq) && tracks.len() == 1;
    let used = all_ids(project);
    let mut note_id = namer("note", project.revision_id, &used);
    pattern.loop_id = (loop_id != FIRST_LOOP).then(|| loop_id.into());
    if let Some(at) = copied {
        pattern.id = namer("pattern", project.revision_id, &used)();
        pattern.number = None;
        for note in &mut pattern.notes {
            note.id = note_id();
        }
        project.clips[at].pattern_id.clone_from(&pattern.id);
    }
    let id = pattern.id.clone();
    if copied.is_some() {
        project.patterns.push(Arc::new(pattern));
    } else {
        project.patterns[place] = Arc::new(pattern);
    }
    if written {
        rewrite(project, &id, &after, &mut note_id);
    }
    Ok(())
}

/// A clip on a track that is not locked, whose pattern has no locked notes
fn free_clip(project: &Project, id: &str) -> Checked<usize> {
    let at = clip_at(project, id)?;
    let clip = &project.clips[at];
    editable(project, &clip.track_id)?;
    if has_locked(&project.patterns[pattern_at(project, &clip.pattern_id)?]) {
        return refuse("The clip contains locked notes");
    }
    Ok(at)
}

fn duplicate_clip(project: &mut Project, id: &str, start_tick: u32) -> Checked<()> {
    let clip = project.clips[clip_at(project, id)?].clone();
    editable(project, &clip.track_id)?;
    let pattern = &project.patterns[pattern_at(project, &clip.pattern_id)?];
    let mut pattern = Pattern::clone(pattern);
    let used = all_ids(project);
    let mut note_id = namer("note", project.revision_id, &used);
    pattern.id = namer("pattern", project.revision_id, &used)();
    pattern.number = None;
    for note in &mut pattern.notes {
        note.id = note_id();
    }
    project.clips.push(Clip {
        id: namer("clip", project.revision_id, &used)(),
        pattern_id: pattern.id.clone(),
        start_tick,
        ..clip
    });
    project.patterns.push(Arc::new(pattern));
    Ok(())
}

/// Cut or extend a clip with its pattern. A pattern that plays elsewhere too is copied first.
fn resize_clip(project: &mut Project, id: &str, ticks: u32) -> Checked<()> {
    let at = clip_at(project, id)?;
    let clip = &project.clips[at];
    editable(project, &clip.track_id)?;
    let place = pattern_at(project, &clip.pattern_id)?;
    let pattern = &project.patterns[place];
    let cuts = |note: &Note| note.locked && note.start_tick + note.duration_ticks > ticks;
    if pattern.notes.iter().any(cuts) {
        return refuse("Resizing would cut a locked note.");
    }
    if ticks != pattern.length_ticks {
        length(ticks, "pattern length")?;
        let uses = project.clips.iter().filter(|x| x.pattern_id == pattern.id);
        let shared = uses.count() > 1;
        let mut trimmed = Pattern::clone(pattern);
        trimmed.length_ticks = ticks;
        shorten(&mut trimmed.notes, ticks);
        if shared {
            let used = all_ids(project);
            let mut note_id = namer("note", project.revision_id, &used);
            trimmed.id = namer("pattern", project.revision_id, &used)();
            trimmed.number = None;
            for note in &mut trimmed.notes {
                note.id = note_id();
            }
            project.clips[at].pattern_id.clone_from(&trimmed.id);
            project.patterns.push(Arc::new(trimmed));
        } else {
            project.patterns[place] = Arc::new(trimmed);
        }
    }
    let clip = &mut project.clips[at];
    (clip.duration_ticks, clip.repeat) = (ticks, false);
    Ok(())
}

/// Let every section reach to the next one, or as long as the user made it.
fn settle_sections(project: &mut Project) {
    project.sections.sort_by_key(|section| section.start_tick);
    for at in 0..project.sections.len() {
        let following = project.sections.get(at + 1);
        let mut end = following.map_or(project.duration_ticks, |next| next.start_tick);
        let section = &mut project.sections[at];
        let start = section.start_tick;
        if section.manual_duration == Some(true) {
            end = end.min(start.saturating_add(section.duration_ticks));
        }
        section.duration_ticks = end.saturating_sub(start);
        section.chord_ids = project
            .harmony
            .iter()
            .filter(|x| x.start_tick >= start && x.start_tick + x.duration_ticks <= end)
            .map(|chord| chord.id.clone())
            .collect();
    }
}

/// Add the sections that a text names. A section that starts at the same bar is renamed.
fn name_sections(project: &mut Project, named: Vec<NamedSection>) {
    let mut sections: BTreeMap<u32, Section> = std::mem::take(&mut project.sections)
        .into_iter()
        .map(|section| (section.start_tick, section))
        .collect();
    for NamedSection {
        id,
        label,
        role,
        start_tick,
    } in named
    {
        let section = sections.entry(start_tick).or_insert_with(|| Section {
            id,
            label: String::new(),
            manual_duration: None,
            role,
            start_tick,
            duration_ticks: 1,
            energy: 0.5,
            chord_ids: Vec::new(),
        });
        (section.label, section.role) = (label, role);
    }
    project.sections = sections.into_values().collect();
    settle_sections(project);
}

/// Put a changed chord into the section that it is in now.
fn update_chord(project: &mut Project, chord: Chord) -> Checked<()> {
    let at = project.harmony.iter().position(|x| x.id == chord.id);
    let old = &mut project.harmony[found(at, "chord")?];
    let moved = (old.start_tick, old.duration_ticks) != (chord.start_tick, chord.duration_ticks);
    let (id, start) = (chord.id.clone(), chord.start_tick);
    let end = start.saturating_add(chord.duration_ticks);
    *old = chord;
    if !moved {
        return Ok(());
    }
    let around = |x: &Section| start >= x.start_tick && end <= x.start_tick + x.duration_ticks;
    let kept = project
        .sections
        .iter()
        .any(|x| around(x) && x.chord_ids.contains(&id));
    let mut joined = false;
    for section in &mut project.sections {
        let has = section.chord_ids.contains(&id);
        // It stays in the sections around it that have it, or joins the first one around it.
        let stays = around(section) && if kept { has } else { !joined };
        joined |= stays;
        if stays && !has {
            section.chord_ids.push(id.clone());
        } else if !stays {
            section.chord_ids.retain(|x| *x != id);
        }
    }
    Ok(())
}

/// Keep the patterns that only placements tie to a track in its bank, for when those are gone.
fn keep_in_bank(project: &mut Project, track_id: &str) {
    let clips = project.clips.iter().filter(|x| x.track_id == track_id);
    let placed: HashSet<&str> = clips.map(|clip| clip.pattern_id.as_str()).collect();
    for pattern in &mut project.patterns {
        if pattern.track_id.is_none() && placed.contains(pattern.id.as_str()) {
            Arc::make_mut(pattern).track_id = Some(track_id.into());
        }
    }
}

fn place(
    project: &mut Project,
    track_id: &str,
    start: u32,
    id: Option<&str>,
    new: Option<Pattern>,
) -> Checked<()> {
    editable(project, track_id)?;
    if start >= project.duration_ticks || !start.is_multiple_of(project.ppq * 4) {
        return refuse("Patterns start at a bar of the song");
    }
    if new.as_ref().is_some_and(|x| Some(x.id.as_str()) != id) {
        return refuse("The placement must refer to the new pattern");
    }
    let used = all_ids(project);
    keep_in_bank(project, track_id);
    if let Some(pattern) = new {
        length(pattern.length_ticks, "pattern length")?;
        project.patterns.push(Arc::new(pattern));
    }
    let mut new_id = namer("clip", project.revision_id, &used);
    place_pattern(project, track_id, start, id, &mut new_id)
}

fn edit_notes(
    project: &mut Project,
    clip_id: Option<&str>,
    pattern_id: Option<&str>,
    writer: Writer,
    mode: PatternMode,
    changes: Vec<NoteChange>,
) -> Checked<()> {
    if changes.is_empty() {
        return refuse("Invalid project edit");
    }
    let clip = clip_id.and_then(|id| clip_at(project, id).ok());
    let id = clip.map_or(pattern_id, |at| Some(&project.clips[at].pattern_id));
    let place = pattern_at(project, found(id, "clip")?)?;
    let mut pattern = Pattern::clone(&project.patterns[place]);
    // Only an edit of a clip for itself can leave the other placements as they are.
    let alone = clip.filter(|_| mode == PatternMode::Unique);
    let tracks = match alone {
        Some(at) => BTreeSet::from([project.clips[at].track_id.clone()]),
        None => pattern_tracks(project, &pattern),
    };
    if project
        .tracks
        .iter()
        .any(|track| track.locked && tracks.contains(&track.id))
    {
        return refuse("Edit would affect a locked track");
    }

    let generator = writer == Writer::Generator;
    let origin = if generator {
        Origin::Generated
    } else {
        Origin::User
    };
    let mut used = all_ids(project);
    let mut notes: Vec<Option<Note>> = pattern.notes.into_iter().map(Some).collect();
    let originals = notes.len();
    let mut places: HashMap<String, usize> = notes
        .iter()
        .flatten()
        .enumerate()
        .map(|(at, note)| (note.id.clone(), at))
        .collect();
    for change in changes {
        let (note_id, next) = match change {
            NoteChange::Add { id, fields } => {
                if !used.insert(id.clone()) {
                    return refuse("Duplicate note ID");
                }
                places.insert(id.clone(), notes.len());
                notes.push(Some(Note {
                    id,
                    pitch: fields.pitch,
                    velocity: fields.velocity,
                    slide: fields.slide,
                    accent: fields.accent,
                    lyric: fields.lyric,
                    start_tick: fields.start_tick,
                    duration_ticks: fields.duration_ticks,
                    origin,
                    locked: false,
                }));
                continue;
            }
            NoteChange::SetNoteLock { note_id, locked } => {
                let at = places.get(&note_id).copied();
                let Some(note) = at.and_then(|at| notes[at].as_mut()) else {
                    return refuse("Unknown note");
                };
                if generator {
                    return refuse("Only users can change a note lock");
                }
                note.locked = locked;
                continue;
            }
            NoteChange::Delete { note_id } => (note_id, None),
            NoteChange::Update { note_id, fields } => (note_id, Some(fields)),
        };
        let at = found(places.get(&note_id).copied(), "note")?;
        let Some(note) = &mut notes[at] else {
            return refuse("Unknown note");
        };
        if note.locked || (generator && note.origin == Origin::User) {
            return refuse("Edit would affect a protected note");
        }
        let Some(fields) = next else {
            notes[at] = None;
            continue;
        };
        note.pitch = fields.pitch.unwrap_or(note.pitch);
        note.velocity = fields.velocity.unwrap_or(note.velocity);
        note.start_tick = fields.start_tick.unwrap_or(note.start_tick);
        note.duration_ticks = fields.duration_ticks.unwrap_or(note.duration_ticks);
        note.slide = fields.slide.or(note.slide);
        note.accent = fields.accent.or(note.accent);
        if let Some(lyric) = fields.lyric {
            note.lyric = Some(lyric).filter(|x| !x.is_empty());
        }
        note.origin = origin;
    }

    let uses = project.clips.iter().filter(|x| x.pattern_id == pattern.id);
    let copied = alone.filter(|_| uses.count() > 1);
    if let Some(at) = copied {
        let mut note_id = namer("note", project.revision_id, &used);
        for note in notes[..originals].iter_mut().flatten() {
            note.id = note_id();
        }
        pattern.id = namer("pattern", project.revision_id, &used)();
        pattern.number = None;
        project.clips[at].pattern_id.clone_from(&pattern.id);
    }
    pattern.notes = notes.into_iter().flatten().collect();
    if copied.is_some() {
        project.patterns.push(Arc::new(pattern));
    } else {
        project.patterns[place] = Arc::new(pattern);
    }
    Ok(())
}

fn change(next: &mut Project, change: Change) -> Checked<()> {
    match change {
        Change::AddTrack { mut track } => {
            let group = track.group_id.take();
            let id = track.id.clone();
            next.tracks.push(*track);
            if group.is_some() {
                // A new track of a group stands behind the others there.
                join(next, &[id], group.as_deref())?;
            }
        }
        Change::MoveTrack { track_id, index } => {
            let from = track_at(next, &track_id)?;
            if index >= next.tracks.len() {
                return refuse("Unknown place for the track");
            }
            if index == from {
                return refuse("The track is already there");
            }
            // The order is a property of the project, so a locked track can move.
            move_track(&mut next.tracks, from, index);
        }
        Change::DeleteTrack { track_id } => delete_track(next, &track_id)?,
        Change::RenameTrack { track_id, name } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].name = name;
        }
        Change::AddGroup { group, track_ids } => {
            let id = group.id.clone();
            next.groups.push(*group);
            join(next, &track_ids, Some(&id))?;
        }
        Change::SetGroup { group_id, changes } => {
            let at = group_at(next, &group_id)?;
            let group = &mut next.groups[at];
            group.name = changes.name.unwrap_or_else(|| group.name.clone());
            group.muted = changes.muted.unwrap_or(group.muted);
            group.solo = changes.solo.unwrap_or(group.solo);
            group.gain = changes.gain.unwrap_or(group.gain);
            group.trim_db = changes.trim_db.or(group.trim_db);
            group.pan = changes.pan.unwrap_or(group.pan);
            group.filter = changes.filter.or(group.filter);
            group.tone = changes.tone.or(group.tone);
            if let Some(automation) = changes.automation {
                group.automation = automation;
            }
            if let Some(effects) = changes.effects {
                group.effects = effects;
            }
        }
        Change::DeleteGroup { group_id } => {
            group_at(next, &group_id)?;
            let inside = |x: &Track| x.group_id.as_deref() == Some(group_id.as_str());
            if next.tracks.iter().any(|x| x.locked && inside(x)) {
                return refuse("Edit would affect a locked track");
            }
            without_source(next, &group_id, "group")?;
            for track in next.tracks.iter_mut().filter(|x| inside(x)) {
                track.group_id = None;
            }
            next.groups.retain(|group| group.id != group_id);
        }
        Change::SetTrackGroup { track_id, group_id } => {
            if let Some(id) = &group_id {
                group_at(next, id)?;
            }
            let track = next.tracks.iter().find(|x| x.id == track_id);
            if track.is_some_and(|track| track.group_id == group_id) {
                return refuse("The track is already there");
            }
            join(next, &[track_id], group_id.as_deref())?;
        }
        Change::SetTrackEditor { track_id, editor } => {
            let at = editable(next, &track_id)?;
            set_editor(next, at, editor)?;
        }
        Change::SetSongEnd { tick } => {
            next.duration_ticks = next.duration_ticks.max(tick);
            next.song_end_tick = Some(tick);
        }
        Change::SetSectionMarker {
            id,
            label,
            tick,
            role,
        } => {
            let others = |x: &&Section| x.id != id && x.start_tick == tick;
            if next.sections.iter().any(|x| others(&x)) {
                return refuse("A section already starts at that bar.");
            }
            let at = next.sections.iter().position(|x| x.id == id);
            let mut section = match at {
                Some(at) => next.sections.remove(at),
                None => Section {
                    id,
                    label: String::new(),
                    manual_duration: None,
                    role: SectionRole::A,
                    start_tick: tick,
                    duration_ticks: 1,
                    energy: 0.5,
                    chord_ids: Vec::new(),
                },
            };
            section.role = role.unwrap_or(section.role);
            (section.label, section.start_tick) = (label, tick);
            next.sections.push(section);
            settle_sections(next);
        }
        Change::ResizeSection { id, duration_ticks } => {
            let section = next.sections.iter_mut().find(|x| x.id == id);
            let section = found(section, "section")?;
            section.manual_duration = Some(true);
            section.duration_ticks = duration_ticks;
            settle_sections(next);
        }
        Change::RemoveSectionMarker { id } => {
            next.sections.retain(|section| section.id != id);
            settle_sections(next);
        }
        Change::ResizeClip {
            clip_id,
            duration_ticks,
        } => resize_clip(next, &clip_id, duration_ticks)?,
        Change::DuplicateClip {
            clip_id,
            start_tick,
        } => duplicate_clip(next, &clip_id, start_tick)?,
        Change::SetTrackSound {
            track_id,
            preset_id,
            kind,
        } => {
            let at = editable(next, &track_id)?;
            set_sound(next, at, preset_id, kind)?;
            forget_loops(next);
            drop_unplayed_audio(next);
        }
        Change::SetTrackAutomation {
            track_id,
            automation,
            filter,
        } => {
            let at = editable(next, &track_id)?;
            let track = &mut next.tracks[at];
            track.automation = automation;
            track.filter = filter.or(track.filter);
        }
        Change::SetTrackFilter { track_id, filter } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].filter = Some(filter);
        }
        Change::SetTrackTone { track_id, tone } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].tone = Some(tone);
        }
        Change::SetDrumLevels { track_id, levels } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].drum_levels = Some(levels);
        }
        Change::SetDrumShapes { track_id, shapes } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].drum_shapes = shapes;
        }
        Change::SetTrackEffects { track_id, effects } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].effects = effects;
        }
        Change::SetTrackTb303 { track_id, tb303 } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].hiisi = Some(tb303);
        }
        Change::SetTrackPatch { track_id, patch } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].patch = Some(patch);
        }
        Change::SetTrackWorkflow { track_id, workflow } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].workflow = Some(workflow);
        }
        Change::SetTrackColor { track_id, color } => {
            let at = editable(next, &track_id)?;
            next.tracks[at].color = Some(color);
        }
        Change::SetTrackSampler {
            track_id,
            sampler,
            loop_id,
            audio,
            place: placement,
        } => {
            let at = editable(next, &track_id)?;
            if audio.as_ref().is_some_and(|x| x.id != sampler.audio_id) {
                return refuse("The sampler must play the new recording");
            }
            let loop_id = loop_id.as_deref().unwrap_or(FIRST_LOOP);
            let before = track_loop(&next.tracks[at], loop_id).cloned();
            set_loop(&mut next.tracks[at], loop_id, sampler.clone());
            add_recording(next, audio);
            drop_unplayed_audio(next);
            if let Some(before) = before {
                follow_loop(next, at, loop_id, &before, &sampler);
            }
            if let Some(placement) = placement {
                let NewPlacement {
                    pattern,
                    start_tick,
                } = *placement;
                *next = check(next)?;
                let id = pattern.id.clone();
                place(next, &track_id, start_tick, Some(&id), Some(pattern))?;
            }
        }
        Change::RemoveTrackLoop {
            track_id,
            loop_id,
            with_patterns,
        } => {
            let loop_id = loop_id.as_deref().unwrap_or(FIRST_LOOP);
            delete_loop(next, &track_id, loop_id, with_patterns)?;
        }
        Change::SetPatternLoop {
            clip_id,
            pattern_id,
            loop_id,
        } => {
            let loop_id = loop_id.as_deref().unwrap_or(FIRST_LOOP);
            choose_loop(next, clip_id.as_deref(), pattern_id.as_deref(), loop_id)?;
        }
        Change::SetTrackMix { track_id, mix } => {
            let at = track_at(next, &track_id)?;
            let track = &mut next.tracks[at];
            let gain = mix.gain.unwrap_or(track.gain);
            let trim_db = mix.trim_db.or(track.trim_db);
            let pan = mix.pan.unwrap_or(track.pan);
            // Muting and soloing are for listening, so a lock only protects level and pan.
            if track.locked && (gain, trim_db, pan) != (track.gain, track.trim_db, track.pan) {
                return refuse("Edit would affect a locked track");
            }
            (track.gain, track.trim_db, track.pan) = (gain, trim_db, pan);
            track.muted = mix.muted.unwrap_or(track.muted);
            track.solo = mix.solo.unwrap_or(track.solo);
        }
        Change::AddPattern { pattern } => {
            let Some(track) = &pattern.track_id else {
                return refuse("A new pattern needs a track");
            };
            editable(next, track)?;
            next.patterns.push(Arc::new(pattern));
        }
        Change::DeletePattern { pattern_id } => {
            let pattern = next.patterns[pattern_at(next, &pattern_id)?].clone();
            if has_locked(&pattern) {
                return refuse("The pattern contains locked notes");
            }
            for track in pattern_tracks(next, &pattern) {
                editable(next, &track)?;
            }
            remove_pattern(next, &pattern_id);
        }
        Change::SetPatternLength {
            pattern_id,
            length_ticks,
            restored,
        } => {
            let pattern = next.patterns[pattern_at(next, &pattern_id)?].clone();
            for track in pattern_tracks(next, &pattern) {
                editable(next, &track)?;
            }
            let cuts = |x: &Note| x.locked && x.start_tick + x.duration_ticks > length_ticks;
            if pattern.notes.iter().any(cuts) {
                return refuse("A shorter pattern would cut a locked note.");
            }
            length(length_ticks, "pattern length")?;
            resize_pattern(next, &pattern_id, length_ticks, &restored);
        }
        Change::PlacePattern {
            track_id,
            start_tick,
            pattern_id,
            pattern,
        } => place(next, &track_id, start_tick, pattern_id.as_deref(), pattern)?,
        Change::RepeatPattern { clip_id, repeats } => {
            let clip = next.clips[clip_at(next, &clip_id)?].clone();
            editable(next, &clip.track_id)?;
            if repeats < 1 {
                return refuse("A pattern plays at least once");
            }
            let used = all_ids(next);
            keep_in_bank(next, &clip.track_id);
            let mut new_id = namer("clip", next.revision_id, &used);
            repeat_pattern(next, &clip, repeats, &mut new_id)?;
        }
        Change::ReplaceRange {
            start_tick,
            duration_ticks,
            tracks,
            chords,
        } => {
            let used = all_ids(next);
            let revision = next.revision_id;
            let named: HashSet<&str> = tracks.iter().map(|x| x.track_id.as_str()).collect();
            if named.len() != tracks.len() {
                return refuse("A track can be replaced only once");
            }
            if tracks.is_empty() && chords.is_none() {
                return refuse("Invalid project edit");
            }
            let range = BarRange {
                start: start_tick,
                duration: duration_ticks,
            };
            let mut ids = RangeIds {
                pattern: &mut namer("pattern", revision, &used),
                clip: &mut namer("clip", revision, &used),
                note: &mut namer("note", revision, &used),
            };
            for TrackNotes { track_id, notes } in &tracks {
                replace_range(next, track_id, range, notes, &mut ids)?;
            }
            if let Some(chords) = chords {
                let mut new_id = namer("chord", revision, &used);
                replace_chords(next, range, &chords, &mut new_id)?;
            }
        }
        Change::SetMasterGain { gain } => next.master_gain = Some(gain),
        Change::AddClip { clip, pattern } => {
            editable(next, &clip.track_id)?;
            if let Some(pattern) = pattern {
                if clip.pattern_id != pattern.id {
                    return refuse("New clip must refer to the new pattern");
                }
                next.patterns.push(Arc::new(pattern));
            }
            next.clips.push(clip);
        }
        Change::UpdateClip { clip_id, placement } => {
            let at = free_clip(next, &clip_id)?;
            editable(next, &placement.track_id)?;
            let old = &next.clips[at];
            next.clips[at] = Clip {
                id: clip_id,
                pattern_id: old.pattern_id.clone(),
                track_id: placement.track_id,
                start_tick: placement.start_tick,
                duration_ticks: placement.duration_ticks,
                repeat: placement.repeat,
                transpose: placement.transpose,
            };
        }
        Change::DeleteClip { clip_id } => {
            let at = free_clip(next, &clip_id)?;
            next.clips.remove(at);
        }
        Change::AddAudioClip { clip, audio } => {
            editable(next, &clip.track_id)?;
            if audio.as_ref().is_some_and(|x| x.id != clip.audio_id) {
                return refuse("The new clip must play the new recording");
            }
            add_recording(next, audio);
            next.audio_clips.push(clip);
        }
        Change::UpdateAudioClip { clip_id, placement } => {
            let at = audio_clip_at(next, &clip_id)?;
            editable(next, &placement.track_id)?;
            let clip = &mut next.audio_clips[at];
            clip.track_id = placement.track_id;
            clip.start_tick = placement.start_tick;
            clip.duration_ticks = placement.duration_ticks;
            clip.offset_frames = placement.offset_frames;
            // The fades belong to the edges and go with them. A shorter clip may need shorter ones.
            clip.fit_fades();
        }
        Change::DeleteAudioClip { clip_id } => {
            let at = audio_clip_at(next, &clip_id)?;
            next.audio_clips.remove(at);
            drop_unplayed_audio(next);
        }
        Change::SetAudioClipLevel { clip_id, level } => {
            let at = audio_clip_at(next, &clip_id)?;
            let clip = &mut next.audio_clips[at];
            clip.gain_db = level.gain_db.or(clip.gain_db);
            clip.fade_in_ticks = level.fade_in_ticks.or(clip.fade_in_ticks);
            clip.fade_out_ticks = level.fade_out_ticks.or(clip.fade_out_ticks);
        }
        Change::ImportAudioTracks { imports } => import_tracks(next, imports)?,
        Change::EditLyrics { change, sections } => {
            change_lyrics(next, change)?;
            if !sections.is_empty() {
                name_sections(next, sections);
            }
        }
        Change::AddChord { chord, section_id } => {
            if let Some(id) = section_id {
                let section = next.sections.iter_mut().find(|x| x.id == id);
                let section = found(section, "section")?;
                section.chord_ids.push(chord.id.clone());
            }
            next.harmony.push(chord);
        }
        Change::UpdateChord { chord } => update_chord(next, chord)?,
        Change::DeleteChord { chord_id } => {
            let at = next.harmony.iter().position(|x| x.id == chord_id);
            next.harmony.remove(found(at, "chord")?);
            for section in &mut next.sections {
                section.chord_ids.retain(|x| *x != chord_id);
            }
        }
        Change::SetTrackLock { track_id, locked } => {
            let at = track_at(next, &track_id)?;
            next.tracks[at].locked = locked;
        }
        Change::EditNotes {
            clip_id,
            pattern_id,
            source,
            pattern_mode,
            changes,
        } => edit_notes(
            next,
            clip_id.as_deref(),
            pattern_id.as_deref(),
            source,
            pattern_mode,
            changes,
        )?,
    }
    Ok(())
}

/// Check a changed project as one from outside.
fn check(project: &Project) -> Checked<Project> {
    match serde_json::to_value(project) {
        Ok(value) => Ok(validate(&value)?),
        Err(_) => Err(Invalid("JSON".into()).into()),
    }
}

/// Apply a change to the revision that it was made for. What it refuses leaves no trace.
pub fn apply(project: &Project, expected_revision: u64, edit: Change) -> Checked<Project> {
    let mut next = project.clone();
    next.revision_id = next_revision(project, expected_revision)?;
    change(&mut next, edit)?;
    let mut next = check(&next)?;
    // An undo history holds many projects, which share the patterns that are the same.
    let before: HashMap<&str, &Arc<Pattern>> = project
        .patterns
        .iter()
        .map(|pattern| (pattern.id.as_str(), pattern))
        .collect();
    for pattern in &mut next.patterns {
        if let Some(same) = before.get(pattern.id.as_str())
            && *same == pattern
        {
            *pattern = Arc::clone(same);
        }
    }
    Ok(next)
}

pub(crate) fn next_revision(project: &Project, expected: u64) -> Checked<u64> {
    if project.revision_id != expected {
        return refuse("Project revision conflict");
    }
    if expected >= crate::validate::LAST_REVISION {
        return refuse("Project revision exhausted");
    }
    Ok(expected + 1)
}
