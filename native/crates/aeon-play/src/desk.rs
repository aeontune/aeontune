//! A song as the player needs it: the notes that sound, the settings of every channel and the
//! state that they need. An `Arranger` builds it away from the audio thread, and the player takes
//! it over in one step.

use crate::block::Block;
use crate::channel::{Settings, Source, Strip, lane};
use crate::drums::Drums;
use crate::inserts::{Key, Stage, Wait};
use crate::instruments::{Kind, Sound, Stroke, Voice, limit};
use crate::kits::{Hit, Kit, hits};
use crate::lanes::Lane;
use crate::pluck::{NoteFilter, Pluck};
use aeon_project::{
    Arpeggio, Arrangement, DEFAULT_MASTER_GAIN, PlayedNote, PlayedTrack, Point, Project, Switches,
    Track, arpeggiate, automation_value, monophonic, silences, stepped_value,
};
use std::borrow::Cow;
use std::collections::BTreeMap;
use std::sync::Arc;

/// The velocity from which a note is accented
const ACCENT_VELOCITY: u8 = 110;

/// A note that sounds
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Event {
    /// Inside the played range, also for a note that began before it
    pub tick: u32,
    pub end: u32,
    pub pitch: u8,
    /// From 0 to 1
    pub velocity: f64,
    pub stroke: Stroke,
    pub slide_from: Option<u8>,
}

/// The part of the song that plays
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Range {
    pub start: u32,
    pub end: u32,
    /// Whether it starts over at its end
    pub repeat: bool,
}

/// A control of an instrument that a lane moves
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct ControlLane {
    pub index: usize,
    /// A switch keeps the value of a point until the next one.
    shape: Shape,
}

#[derive(Clone, Debug, PartialEq)]
enum Shape {
    Line(Lane),
    Steps(Vec<Point>),
}

impl ControlLane {
    /// The value at a tick. It went through 32 bits in the web version, and so it does here.
    pub fn at(&self, tick: f64, panel: f64) -> f64 {
        let value = match &self.shape {
            Shape::Line(lane) => lane.at(tick, panel),
            Shape::Steps(points) => stepped_value(points, tick, panel),
        };
        f64::from(value as f32)
    }
}

pub(crate) enum Instrument {
    Kind {
        kind: &'static Kind,
        values: Vec<f64>,
        lanes: Vec<ControlLane>,
    },
    Pluck(Option<NoteFilter>),
    Drums {
        hits: BTreeMap<u8, Hit>,
        filter: Option<NoteFilter>,
    },
    Silent,
}

impl Instrument {
    /// What a voice has to have in common to go on with it. Nothing without a voice.
    fn name(&self) -> Option<&'static str> {
        match self {
            Self::Kind { kind, .. } => Some(kind.id),
            Self::Pluck(_) => Some("(pluck)"),
            Self::Drums { .. } => Some("(drums)"),
            Self::Silent => None,
        }
    }
}

pub(crate) struct TrackPart {
    pub instrument: Instrument,
    pub events: Arc<[Event]>,
    /// The place of its group among the channels
    pub group: Option<usize>,
    /// Whether nothing of it is heard, by itself or through its group
    pub unheard: bool,
}

/// What the player computes in a block, in this order
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Step {
    /// From the input to what the inserts hear
    Front(usize),
    /// From there to the mix or to a group
    Back(usize),
}

#[derive(Default)]
pub(crate) enum Player {
    Kind(Box<dyn Voice>),
    Pluck(Pluck),
    Drums(Drums),
    #[default]
    Silent,
}

/// The state of a channel. What goes on from the desk before is empty until the player fills it.
pub(crate) struct Slot {
    /// The place of the channel on the desk before
    pub from: Option<usize>,
    pub strip: Option<Box<Strip>>,
    /// The state of each insert, or the place that it had before
    pub stages: Vec<(Option<usize>, Option<Stage>)>,
    pub voice: Option<Player>,
    pub wait: Option<Wait>,
    /// The next event of a track, and the pass that it plays in
    pub cursor: usize,
    pub cycle: u64,
}

/// See the top of this file. Tracks come first among the channels, and then the groups.
pub struct Desk {
    pub(crate) bpm: f64,
    pub(crate) ppq: u32,
    pub(crate) range: Range,
    pub(crate) master: f64,
    pub(crate) tracks: Vec<TrackPart>,
    pub(crate) channels: Vec<Settings>,
    /// Seconds that each channel hears its input late by, which only groups do
    pub(crate) input_late: Vec<f64>,
    /// Frames that the whole mix is late by behind the inserts
    pub(crate) late: usize,
    pub(crate) steps: Vec<Step>,
    pub(crate) slots: Vec<Slot>,
    /// What plays into each channel, and what its inserts and the sidechains of others hear
    pub(crate) inputs: Vec<Block>,
    pub(crate) toned: Vec<Block>,
    /// The loudest sample of each channel in the last block
    pub(crate) peaks: Vec<f32>,
    /// Whether it can take over from the desk before while sound goes on
    pub(crate) smooth: bool,
}

impl Desk {
    /// The tracks whose instruments the player does not have yet
    pub fn missing(project: &Project) -> impl Iterator<Item = &Track> {
        project.tracks.iter().filter(|track| !plays(track))
    }

    /// Frames that a channel is heard late by, and the whole mix without its limiter
    pub fn late(&self) -> usize {
        self.late
    }

    pub fn range(&self) -> Range {
        self.range
    }
}

/// Whether the player has the instrument of a track
pub fn plays(track: &Track) -> bool {
    let preset = track.preset_id.as_deref();
    if track.kind == aeon_project::TrackKind::Audio {
        // Recordings wait for Milestone 4 of the plan.
        false
    } else if track.is_drums() {
        Kit::of(preset).is_some()
    } else {
        !matches!(Sound::of(preset), Sound::Missing)
    }
}

/// What the desk before held, as far as the next one depends on it
struct Before {
    ids: Vec<String>,
    instruments: Vec<Option<&'static str>>,
    channels: Vec<Settings>,
    waits: Vec<usize>,
    arrangement: Arc<Arrangement>,
    notes: Vec<(NoteKey, Arc<[Event]>)>,
    tempo: (f64, u32),
}

/// What the events of a track depend on beside its notes
#[derive(Clone, Debug, PartialEq)]
struct NoteKey {
    range: (u32, u32),
    arpeggio: Option<Arpeggio>,
    monophonic: bool,
    drums: bool,
    velocity: Vec<Point>,
}

/// Builds one desk after another, for one player. It remembers what the player already has, so
/// every desk that it builds has to reach the player, in the same order.
pub struct Arranger {
    rate: f64,
    before: Option<Before>,
}

impl Arranger {
    pub fn new(rate: f64) -> Self {
        Self { rate, before: None }
    }

    /// @param arrangement What `compile` made of the project. The same one again saves the work of
    /// going through its notes.
    pub fn desk(
        &mut self,
        project: &Project,
        arrangement: &Arc<Arrangement>,
        range: Range,
    ) -> Box<Desk> {
        let rate = self.rate;
        let tracks = project.tracks.len();
        let groups = &project.groups;
        let ids: Vec<String> = project
            .tracks
            .iter()
            .map(|track| &track.id)
            .chain(groups.iter().map(|group| &group.id))
            .cloned()
            .collect();
        let find = |id: &str| ids.iter().position(|other| other == id);
        let group_of = |track: &Track| track.group_id.as_deref().and_then(find);
        let switches: Vec<Switches> = project
            .tracks
            .iter()
            .map(|track| Switches {
                muted: track.muted,
                solo: track.solo,
                group: group_of(track).map(|group| group - tracks),
            })
            .collect();
        let group_switches: Vec<Switches> = groups
            .iter()
            .map(|group| Switches {
                muted: group.muted,
                solo: group.solo,
                group: None,
            })
            .collect();
        let silent = silences(&switches, &group_switches);
        let sources = project.tracks.iter().map(Source::track);
        let sources = sources.chain(groups.iter().map(Source::group));
        let mut channels: Vec<Settings> = sources
            .zip(silent.tracks.iter().chain(&silent.groups))
            .map(|(source, silent)| Settings::new(&source, *silent, rate, find))
            .collect();

        // The tracks of a group wait for each other in front of it, and the group waits with the
        // tracks that have none.
        let mut input_late = vec![0; channels.len()];
        for (index, track) in project.tracks.iter().enumerate() {
            if let Some(group) = group_of(track) {
                input_late[group] = channels[index].late.max(input_late[group]);
            }
        }
        for group in tracks..channels.len() {
            for index in 0..channels[group].inserts.len() {
                if let Key::Channel(source) = channels[group].inserts[index].key {
                    let wait = input_late[group].saturating_sub(input_late[source]);
                    channels[group].inserts[index].key_wait = wait;
                }
            }
        }
        let ungrouped = project.tracks.iter().zip(&channels);
        let ungrouped = ungrouped
            .filter(|(track, _)| group_of(track).is_none())
            .map(|(_, channel)| channel.late);
        let grouped =
            (tracks..channels.len()).map(|group| input_late[group] + channels[group].late);
        let late = ungrouped.chain(grouped).max().unwrap_or(0);

        let mut notes = Vec::with_capacity(tracks);
        let mut parts = Vec::with_capacity(tracks);
        for (index, track) in project.tracks.iter().enumerate() {
            let played = arrangement.tracks.get(index);
            let instrument = instrument(track, played, rate);
            let key = NoteKey::new(track, &instrument, range);
            let known = self.before.as_ref().and_then(|before| {
                let (old, events) = before.notes.get(index)?;
                let same = Arc::ptr_eq(&before.arrangement, arrangement) && *old == key;
                same.then(|| events.clone())
            });
            let events = known.unwrap_or_else(|| {
                played.map_or_else(|| Arc::from([]), |x| events(x, arrangement.ppq, &key))
            });
            notes.push((key, events.clone()));
            parts.push(TrackPart {
                instrument,
                events,
                group: group_of(track),
                unheard: silent.unheard[index],
            });
        }

        let waits: Vec<usize> = (0..channels.len())
            .map(|index| match parts.get(index).and_then(|part| part.group) {
                Some(group) => input_late[group] - channels[index].late,
                None => late - input_late[index] - channels[index].late,
            })
            .collect();
        let tempo = (project.bpm(), project.ppq);
        let (slots, smooth) = self.slots(&ids, &parts, &channels, &waits, tempo);
        let steps = steps(&parts, &channels);
        self.before = Some(Before {
            ids,
            instruments: parts.iter().map(|part| part.instrument.name()).collect(),
            channels: channels.clone(),
            waits,
            arrangement: arrangement.clone(),
            notes,
            tempo,
        });
        Box::new(Desk {
            bpm: tempo.0,
            ppq: tempo.1,
            range,
            master: project.master_gain.unwrap_or(DEFAULT_MASTER_GAIN),
            tracks: parts,
            inputs: vec![Block::default(); channels.len()],
            toned: vec![Block::default(); channels.len()],
            peaks: vec![0.0; channels.len()],
            input_late: input_late.iter().map(|x| *x as f64 / rate).collect(),
            channels,
            late,
            steps,
            slots,
            smooth,
        })
    }

    /// Make the state that the player does not have yet, and name the place of the rest.
    fn slots(
        &self,
        ids: &[String],
        parts: &[TrackPart],
        channels: &[Settings],
        waits: &[usize],
        tempo: (f64, u32),
    ) -> (Vec<Slot>, bool) {
        let before = self.before.as_ref();
        let mut smooth = before.is_none_or(|before| {
            before.tempo.1 == tempo.1 && before.ids.iter().all(|id| ids.contains(id))
        });
        let slots = ids.iter().enumerate().map(|(index, id)| {
            let settings = &channels[index];
            let old = before.and_then(|before| {
                let place = before.ids.iter().position(|other| other == id)?;
                Some((before, place))
            });
            let old_settings = old.map(|(before, place)| &before.channels[place]);
            smooth &= old_settings.is_none_or(|old| settings.follows(old));
            let stages = settings.inserts.iter().map(|insert| {
                let known = old_settings
                    .and_then(|old| old.inserts.iter().position(|old| insert.follows(old)));
                let new = known.is_none().then(|| Stage::new(insert, self.rate));
                (known, new)
            });
            let keeps_wait = old.is_some_and(|(before, place)| before.waits[place] == waits[index]);
            smooth &= old.is_none() || keeps_wait;
            let plays = parts.get(index).map(|part| &part.instrument);
            let sounded = old.and_then(|(before, place)| *before.instruments.get(place)?);
            let keeps_voice = sounded.is_some() && sounded == plays.and_then(Instrument::name);
            smooth &= keeps_voice || sounded.is_none();
            Slot {
                from: old.map(|(_, place)| place),
                strip: old.is_none().then(|| Box::new(Strip::new(self.rate))),
                stages: stages.collect(),
                voice: (!keeps_voice).then(|| match plays {
                    Some(Instrument::Kind { kind, values, .. }) => {
                        Player::Kind(kind.voice(self.rate, tempo.0, values))
                    }
                    Some(Instrument::Pluck(_)) => Player::Pluck(Pluck::new(self.rate)),
                    Some(Instrument::Drums { .. }) => Player::Drums(Drums::new(self.rate)),
                    Some(Instrument::Silent) | None => Player::Silent,
                }),
                wait: (!keeps_wait).then(|| Wait::new(waits[index], self.rate)),
                cursor: 0,
                cycle: 0,
            }
        });
        let slots = slots.collect();
        (slots, smooth)
    }
}

/// The filter that lanes move for each note, on a track without a filter of its channel
fn note_filter(track: &Track) -> Option<NoteFilter> {
    let automation = &track.automation;
    let (cutoff, resonance) = (lane(automation, "cutoff"), lane(automation, "resonance"));
    let moved = !cutoff.is_empty() || !resonance.is_empty();
    (moved && track.played_filter().is_none()).then_some(NoteFilter { cutoff, resonance })
}

fn instrument(track: &Track, played: Option<&PlayedTrack>, rate: f64) -> Instrument {
    if track.kind == aeon_project::TrackKind::Audio {
        return Instrument::Silent;
    }
    if track.is_drums() {
        let pitches = played.into_iter().flat_map(|x| &x.notes).map(|x| x.pitch);
        return match Kit::of(track.preset_id.as_deref()) {
            Some(kit) => Instrument::Drums {
                hits: hits(kit, track, pitches, rate),
                filter: note_filter(track),
            },
            None => Instrument::Silent,
        };
    }
    let automation = &track.automation;
    match Sound::of(track.preset_id.as_deref()) {
        Sound::Kind(kind) => Instrument::Kind {
            values: kind.track_values(track),
            lanes: kind
                .automated
                .iter()
                .filter_map(|id| {
                    let points = automation.get(&kind.lane(id))?;
                    let index = kind.index(id)?;
                    let param = &kind.params[index];
                    let limited: Vec<Point> = points
                        .iter()
                        .map(|point| Point {
                            value: limit(param, point.value),
                            ..*point
                        })
                        .collect();
                    let shape = if param.options.is_empty() {
                        Shape::Line(Lane::new(&limited))
                    } else {
                        Shape::Steps(limited)
                    };
                    (!points.is_empty()).then_some(ControlLane { index, shape })
                })
                .collect(),
            kind,
        },
        Sound::Pluck => Instrument::Pluck(note_filter(track)),
        Sound::Missing => Instrument::Silent,
    }
}

impl NoteKey {
    fn new(track: &Track, instrument: &Instrument, range: Range) -> Self {
        let (arpeggio, monophonic) = match instrument {
            Instrument::Kind { kind, values, .. } => {
                (kind.arpeggio(values), kind.monophonic(values))
            }
            _ => (None, false),
        };
        Self {
            range: (range.start, range.end),
            arpeggio,
            monophonic,
            drums: matches!(instrument, Instrument::Drums { .. }),
            velocity: track
                .automation
                .get("velocity")
                .cloned()
                .unwrap_or_default(),
        }
    }
}

/// The notes of a track that sound in the range, as `playbackEvents` in `client/preview.ts`
fn events(track: &PlayedTrack, ppq: u32, key: &NoteKey) -> Arc<[Event]> {
    let (start, end) = key.range;
    let played: Cow<[PlayedNote]> = if let Some(arpeggio) = key.arpeggio {
        arpeggiate(&track.notes, ppq, start, end, arpeggio).into()
    } else if key.monophonic {
        monophonic(track.notes.clone(), end).into()
    } else {
        Cow::Borrowed(&track.notes)
    };
    let mut events: Vec<Event> = played
        .iter()
        .take_while(|note| note.tick < end)
        // A hit that began before the range is not struck again.
        .filter(|note| {
            let since = if key.drums {
                note.tick + 1
            } else {
                note.tick + note.duration
            };
            since > start
        })
        .map(|note| {
            let tick = note.tick.max(start);
            let level = automation_value(&key.velocity, f64::from(tick), 0.5);
            Event {
                tick,
                end: note.tick + note.duration,
                pitch: note.pitch,
                velocity: (f64::from(note.velocity) * 2.0 * level).clamp(1.0, 127.0) / 127.0,
                stroke: Stroke {
                    accent: note.velocity >= ACCENT_VELOCITY,
                    level: 2.0 * level,
                },
                slide_from: note.slide_from.filter(|_| tick == note.tick),
            }
        })
        .collect();
    events.sort_by_key(|event| event.tick);
    events.into()
}

/// The order in which the channels are computed: what a channel hears always comes first. A
/// project has no circles, so there always is one.
fn steps(parts: &[TrackPart], channels: &[Settings]) -> Vec<Step> {
    let tracks = parts.len();
    let mut steps: Vec<Step> = (0..tracks).map(Step::Front).collect();
    let mut left: Vec<usize> = (0..channels.len()).collect();
    while !left.is_empty() {
        let before = steps.len();
        for index in std::mem::take(&mut left) {
            let heard = |place: usize| steps.contains(&Step::Front(place));
            let mut keys = channels[index].inserts.iter().map(|insert| insert.key);
            let hears = keys.all(|key| match key {
                Key::Channel(place) => heard(place),
                Key::Own | Key::Silence => true,
            });
            let fed = (0..tracks)
                .filter(|track| parts[*track].group == Some(index))
                .all(|track| steps.contains(&Step::Back(track)));
            if index >= tracks && fed && !heard(index) {
                steps.push(Step::Front(index));
            }
            let fronted = steps.contains(&Step::Front(index));
            if fronted && hears {
                steps.push(Step::Back(index));
            } else {
                left.push(index);
            }
        }
        // A circle that slipped in would never end.
        if steps.len() == before {
            break;
        }
    }
    steps
}
