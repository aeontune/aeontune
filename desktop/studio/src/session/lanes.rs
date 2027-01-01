//! Automation while the song is open: the lanes that a knob took over, the tracks that record, and
//! the knobs that are held. The rules are those of `client/playback.tsx`.

use super::{Channel, Instrument, Mode, Session};
use aeon_devices::Status;
use aeon_play::lane_panel::LaneOwner;
use aeon_play::panel::knob_value;
use aeon_play::{Range, channel_panel::NO_LOW_CUT};
use aeon_project::{
    Change, Filter, GroupChanges, LoopPlace, Point, Project, Take, pan_of_lane, record_lane,
    record_steps,
};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// How a control relates to the automation of its track
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Follows {
    #[default]
    Nothing,
    Lane,
    /// A lane that the control took over
    Bypassed,
    /// Turning it while the song plays writes its lane.
    Armed,
}

impl Follows {
    /// What a screen reader says after the value
    pub fn words(self) -> &'static str {
        match self {
            Self::Nothing => "",
            Self::Lane => ", automated",
            Self::Bypassed => ", bypassed",
            Self::Armed => ", armed",
        }
    }
}

/// A control that is held while its track records
struct Gesture {
    owner: String,
    lane: String,
    samples: Vec<(LoopPlace, f64)>,
    range: Range,
    /// Set when the song stops before the control is let go
    end: Option<LoopPlace>,
}

#[derive(Default)]
pub(super) struct Lanes {
    /// Tracks and groups that record
    armed: HashSet<String>,
    /// Lanes that a control has taken over
    bypassed: HashSet<(String, String)>,
    /// The lane that the row of a track shows
    shown: HashMap<String, String>,
    gestures: Vec<Gesture>,
}

impl Lanes {
    fn is_bypassed(&self, owner: &str, lane: &str) -> bool {
        // Nearly always empty, so nothing is made to look.
        !self.bypassed.is_empty() && self.bypassed.contains(&(owner.into(), lane.into()))
    }

    fn held(&self, owner: &str, lane: &str) -> Option<&Gesture> {
        let mut gestures = self.gestures.iter();
        gestures.find(|gesture| gesture.owner == owner && gesture.lane == lane)
    }
}

pub fn lane_owner(project: &Project, channel: Channel) -> Option<LaneOwner<'_>> {
    match channel {
        Channel::Track(index) => project.tracks.get(index).map(LaneOwner::Track),
        Channel::Group(index) => project.groups.get(index).map(LaneOwner::Group),
        Channel::Master => None,
    }
}

/// The filter that a lane is heard through: recording one switches it on.
fn recording_filter(owner: LaneOwner, lane: &str) -> Option<Filter> {
    let filter = match owner {
        LaneOwner::Track(track) => track.filter,
        LaneOwner::Group(group) => group.filter,
    };
    let filter = filter.unwrap_or(Filter {
        enabled: false,
        ..Filter::OPEN
    });
    let on = Filter {
        enabled: true,
        ..filter
    };
    (owner.is_filter(lane) && !filter.enabled).then_some(on)
}

impl Session {
    pub fn lane_owner(&self, channel: Channel) -> Option<LaneOwner<'_>> {
        lane_owner(&self.song()?.project, channel)
    }

    pub fn is_armed(&self, channel: Channel) -> bool {
        self.owner(channel)
            .is_some_and(|owner| !owner.locked && self.lanes.armed.contains(owner.id))
    }

    /// Let the controls of a track or a group write their lanes, or stop that.
    pub fn arm(&mut self, channel: Channel) {
        self.settle();
        let Some(owner) = self.owner(channel).filter(|owner| !owner.locked) else {
            return;
        };
        let id = owner.id.to_owned();
        if !self.lanes.armed.remove(&id) {
            self.lanes.armed.insert(id);
        }
    }

    pub fn follows(&self, channel: Channel, lane: &str) -> Follows {
        let (Some(owner), Some(lanes)) = (self.owner(channel), self.lane_owner(channel)) else {
            return Follows::Nothing;
        };
        if self.is_armed(channel) {
            Follows::Armed
        } else if lanes.points(lane).is_empty() {
            Follows::Nothing
        } else if self.lanes.is_bypassed(owner.id, lane) {
            Follows::Bypassed
        } else {
            Follows::Lane
        }
    }

    /// Whether a lane is heard in place of its control
    fn is_followed(&self, channel: Channel, lane: &str) -> bool {
        let (Some(owner), Some(lanes)) = (self.owner(channel), self.lane_owner(channel)) else {
            return false;
        };
        !lanes.points(lane).is_empty() && !self.lanes.is_bypassed(owner.id, lane)
    }

    pub fn is_bypassed(&self, channel: Channel, lane: &str) -> bool {
        self.owner(channel)
            .is_some_and(|owner| self.lanes.is_bypassed(owner.id, lane))
    }

    /// Let the control of a lane play in its place, or return to the lane.
    pub fn bypass(&mut self, channel: Channel, lane: &str, on: bool) {
        self.settle();
        self.set_bypass(channel, lane, on);
        self.give();
    }

    fn set_bypass(&mut self, channel: Channel, lane: &str, on: bool) {
        let Some(owner) = self.owner(channel) else {
            return;
        };
        let key = (owner.id.to_owned(), lane.to_owned());
        if on {
            self.lanes.bypassed.insert(key);
        } else {
            self.lanes.bypassed.remove(&key);
        }
    }

    /// The position that the control of a lane shows: where it is held, where the lane stands, or
    /// its own
    pub fn shown(&self, channel: Channel, lane: &str) -> f64 {
        let (Some(owner), Some(lanes)) = (self.owner(channel), self.lane_owner(channel)) else {
            return 0.0;
        };
        if let Some(&(_, held)) = self
            .lanes
            .held(owner.id, lane)
            .and_then(|gesture| gesture.samples.last())
        {
            return held;
        }
        if !self.is_followed(channel, lane) {
            return lanes.base(lane);
        }
        let at = lanes.at(lane, self.position());
        if self.active {
            (at * 100.0).round() / 100.0
        } else {
            at
        }
    }

    /// A number that changes when one of these controls does
    pub fn shown_places(&self, lanes: impl IntoIterator<Item = (Channel, String)>) -> u64 {
        lanes
            .into_iter()
            .filter(|(channel, lane)| self.is_followed(*channel, lane))
            .fold(0, |sum: u64, (channel, lane)| {
                let at = (self.shown(channel, &lane) * 100.0).round() as u64;
                sum.wrapping_mul(1_000_003).wrapping_add(at + 1)
            })
    }

    /// The lanes of all controls in the rack
    pub fn rack_lanes(&self) -> Vec<(Channel, String)> {
        let tracks = self.song().map_or(0, |song| song.project.tracks.len());
        let tracks = (0..tracks).map(Channel::Track);
        let lanes = tracks.filter_map(|channel| {
            let Channel::Track(index) = channel else {
                return None;
            };
            let track = &self.song()?.project.tracks[index];
            let Instrument::Kind(kind) = Instrument::of(track.preset_id.as_deref()) else {
                return None;
            };
            let lanes = kind.automated.iter();
            Some(lanes.map(move |control| (channel, kind.lane(control))))
        });
        lanes.flatten().collect()
    }

    /// The lane that the row of a track or a group shows
    pub fn lane_shown(&self, channel: Channel) -> String {
        let (Some(owner), Some(lanes)) = (self.owner(channel), self.lane_owner(channel)) else {
            return String::new();
        };
        let chosen = self.lanes.shown.get(owner.id);
        let chosen = chosen.filter(|lane| lanes.lanes().iter().any(|known| known == *lane));
        let is_audio = matches!(lanes, LaneOwner::Track(track)
            if track.kind == aeon_project::TrackKind::Audio);
        let first = if is_audio { "volume" } else { "cutoff" };
        chosen.cloned().unwrap_or_else(|| first.into())
    }

    pub fn show_lane(&mut self, channel: Channel, lane: &str) {
        if let Some(owner) = self.owner(channel) {
            let id = owner.id.to_owned();
            self.lanes.shown.insert(id, lane.into());
        }
    }

    /// Where the song is in its loop
    fn loop_place(&self) -> LoopPlace {
        let Status { cycle, tick, .. } = self.sound.status();
        let last = f64::from(self.range.end.max(1) - 1);
        LoopPlace {
            cycle,
            tick: tick.clamp(f64::from(self.range.start), last) as u32,
        }
    }

    /// Turn a control that has a lane to a position. On a track that records it writes the lane,
    /// and otherwise it takes over and `act` turns what the track has.
    pub fn turn_lane(
        &mut self,
        channel: Channel,
        lane: &str,
        position: f64,
        act: impl FnOnce(&mut Self),
    ) {
        let Some(owner) = self.owner(channel).filter(|owner| !owner.locked) else {
            return;
        };
        let id = owner.id.to_owned();
        let held = self.lanes.held(&id, lane).is_some();
        if !held && self.is_armed(channel) && self.mode() == Mode::Playing {
            self.settle();
            // The row of the track shows what is recorded, also from the mixer or the rack.
            self.show_lane(channel, lane);
            self.lanes.gestures.push(Gesture {
                owner: id.clone(),
                lane: lane.into(),
                samples: Vec::new(),
                range: self.range,
                end: None,
            });
        } else if !held {
            if self.is_followed(channel, lane) {
                self.set_bypass(channel, lane, true);
            }
            act(self);
            return;
        }
        let place = self.loop_place();
        let mut gestures = self.lanes.gestures.iter_mut();
        let gesture = gestures.find(|gesture| gesture.owner == id && gesture.lane == lane);
        if let Some(gesture) = gesture.filter(|gesture| gesture.end.is_none()) {
            gesture.samples.push((place, position));
            self.give();
        }
    }

    /// Turn what the control of a lane stands for.
    pub fn turn_control(&mut self, channel: Channel, lane: &str, position: f64) {
        let Some(owner) = self.lane_owner(channel) else {
            return;
        };
        let lanes = match owner {
            LaneOwner::Track(track) => track.filter_lanes(),
            LaneOwner::Group(_) => aeon_project::FilterLanes::PLAIN,
        };
        let control = owner.control(lane);
        match lane {
            "velocity" => {}
            "volume" => self.mix(channel, |strip| strip.gain = position),
            "pan" => self.mix(channel, |strip| strip.pan = pan_of_lane(position)),
            "lowCut" => self.turn_tone(channel, |tone| {
                tone.low_cut.get_or_insert(NO_LOW_CUT).cutoff = position;
            }),
            _ if lane == lanes.cutoff => self.turn_filter(channel, |filter| {
                (filter.enabled, filter.cutoff) = (true, position);
            }),
            _ if lane == lanes.resonance => self.turn_filter(channel, |filter| {
                (filter.enabled, filter.resonance) = (true, position);
            }),
            _ => {
                let Channel::Track(index) = channel else {
                    return;
                };
                if let Some((kind, control)) = control {
                    self.turn(index, control, knob_value(&kind.params[control], position));
                } else if let Some(control) = super::HIISI.index(lane) {
                    self.turn(index, control, position);
                }
            }
        }
    }

    /// The song stops, and with it what is recorded.
    pub(super) fn end_gestures(&mut self) {
        if !self.lanes.gestures.is_empty() {
            let place = self.loop_place();
            for gesture in &mut self.lanes.gestures {
                gesture.end.get_or_insert(place);
            }
        }
    }

    /// Write what was recorded, each control as one step of the song.
    pub(super) fn settle_gestures(&mut self) {
        let here = self.loop_place();
        for gesture in std::mem::take(&mut self.lanes.gestures) {
            self.write(&gesture, gesture.end.unwrap_or(here));
            // Also where nothing was written, what was held is let go.
            self.give();
        }
    }

    fn write(&mut self, gesture: &Gesture, end: LoopPlace) {
        let Some(channel) = self.channel_of(&gesture.owner) else {
            return;
        };
        let Some((song, owner)) = self.song().zip(self.lane_owner(channel)) else {
            return;
        };
        let (lane, samples) = (gesture.lane.as_str(), gesture.samples.as_slice());
        let (Some((first, _)), ppq) = (samples.first(), song.project.ppq) else {
            return;
        };
        let positions = owner.positions(lane);
        let points = if owner.steps(lane).is_some() {
            record_steps(&positions, samples, ppq / 4, gesture.range.end)
        } else {
            if *first == end {
                // Two clicks take no time, so they are no take.
                return;
            }
            let take = Take {
                start: gesture.range.start,
                end: gesture.range.end,
                duration: song.picture.duration,
                base: owner.base(lane),
                ramp: ppq / 8,
            };
            record_lane(&positions, samples, end, &take)
        };
        let filter = recording_filter(owner, lane);
        if self.commit_lane(channel, lane, &points, filter) {
            self.set_bypass(channel, lane, false);
        }
    }

    /// Give a lane other points, which have positions as their values. None clear it.
    pub fn set_lane(&mut self, channel: Channel, lane: &str, points: &[Point]) -> bool {
        self.settle();
        self.commit_lane(channel, lane, points, None)
    }

    fn commit_lane(
        &mut self,
        channel: Channel,
        lane: &str,
        points: &[Point],
        filter: Option<Filter>,
    ) -> bool {
        let Some((owner, id)) = self.lane_owner(channel).zip(self.owner(channel)) else {
            return false;
        };
        let (mut automation, id) = (owner.automation().clone(), id.id.to_owned());
        if points.is_empty() {
            automation.remove(lane);
        } else {
            automation.insert(lane.into(), owner.values(lane, points));
        }
        self.edit(match channel {
            Channel::Track(_) => Change::SetTrackAutomation {
                track_id: id,
                automation,
                filter,
            },
            _ => Change::SetGroup {
                group_id: id,
                changes: Box::new(GroupChanges {
                    automation: Some(automation),
                    filter,
                    ..Default::default()
                }),
            },
        })
    }

    /// The song as it is heard: without the lanes that a control took over, and with the controls
    /// that record in place of theirs
    pub(super) fn heard(&self, project: &Arc<Project>) -> Arc<Project> {
        let Lanes {
            bypassed, gestures, ..
        } = &self.lanes;
        if bypassed.is_empty() && gestures.is_empty() {
            return project.clone();
        }
        let mut heard = Project::clone(project);
        for (owner, lane) in bypassed {
            if let Some((automation, _)) = self.channel_lanes(&mut heard, owner) {
                automation.remove(lane);
            }
        }
        for gesture in gestures {
            let Some(channel) = self.channel_of(&gesture.owner) else {
                continue;
            };
            let Some((&(_, position), owner)) =
                gesture.samples.last().zip(lane_owner(project, channel))
            else {
                continue;
            };
            let point = Point {
                tick: 0,
                value: owner.value(&gesture.lane, position),
                hold: false,
            };
            let on = recording_filter(owner, &gesture.lane);
            if let Some((automation, filter)) = self.channel_lanes(&mut heard, &gesture.owner) {
                automation.insert(gesture.lane.clone(), vec![point]);
                *filter = on.or(*filter);
            }
        }
        Arc::new(heard)
    }

    fn channel_lanes<'a>(
        &self,
        project: &'a mut Project,
        owner: &str,
    ) -> Option<(&'a mut aeon_project::Automation, &'a mut Option<Filter>)> {
        match self.channel_of(owner)? {
            Channel::Track(index) => {
                let track = project.tracks.get_mut(index)?;
                Some((&mut track.automation, &mut track.filter))
            }
            Channel::Group(index) => {
                let group = project.groups.get_mut(index)?;
                Some((&mut group.automation, &mut group.filter))
            }
            Channel::Master => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::songs::{Origin, Song};
    use aeon_devices::Sound;

    const ECHO: Channel = Channel::Track(1);
    const FILTERED: Channel = Channel::Track(2);
    const KNOBS: Channel = Channel::Track(7);

    fn session() -> Session {
        let json = include_str!("../../../../native/crates/aeon-play/tests/mixer-song.json");
        let mut session = Session::new(Sound::unheard());
        session.show(Song::new(aeon_project::parse(json).unwrap(), Origin::New));
        session
    }

    fn heard(session: &Session) -> Arc<Project> {
        session.heard(&session.song().unwrap().project)
    }

    fn steps(session: &mut Session) -> usize {
        std::iter::from_fn(|| session.undo().then_some(())).count()
    }

    #[test]
    fn a_control_shows_its_lane_until_it_takes_over() {
        let mut session = session();
        assert_eq!(session.follows(FILTERED, "cutoff"), Follows::Lane);
        assert_eq!(
            session.follows(Channel::Track(0), "cutoff"),
            Follows::Nothing
        );
        let lane = session.shown(FILTERED, "cutoff");
        session.seek(2 * 1920);
        assert_ne!(session.shown(FILTERED, "cutoff"), lane);

        session.turn_lane(FILTERED, "cutoff", 0.11, |session| {
            session.turn_control(FILTERED, "cutoff", 0.11);
        });
        assert_eq!(session.follows(FILTERED, "cutoff"), Follows::Bypassed);
        assert_eq!(session.shown(FILTERED, "cutoff"), 0.11);
        // The lane is not heard, and the song keeps it.
        assert!(!heard(&session).tracks[2].automation.contains_key("cutoff"));
        assert!(
            heard(&session).tracks[2]
                .automation
                .contains_key("resonance")
        );
        assert!(
            session.song().unwrap().project.tracks[2]
                .automation
                .contains_key("cutoff")
        );
        session.settle();
        session.bypass(FILTERED, "cutoff", false);
        assert_eq!(session.follows(FILTERED, "cutoff"), Follows::Lane);
        assert!(heard(&session).tracks[2].automation.contains_key("cutoff"));
        assert_eq!(steps(&mut session), 1);
    }

    #[test]
    fn a_control_of_an_armed_track_writes_its_lane() {
        let mut session = session();
        session.arm(ECHO);
        assert_eq!(session.follows(ECHO, "cutoff"), Follows::Armed);
        session.play(false);
        for (tick, position) in [(1920, 0.5), (2160, 0.25), (2880, 0.75)] {
            session.seek(tick);
            session.turn_lane(ECHO, "cutoff", position, |_| panic!("it records"));
            let heard = heard(&session);
            assert_eq!(heard.tracks[1].automation["cutoff"][0].value, position);
            assert!(heard.tracks[1].filter.unwrap().enabled);
            assert_eq!(session.shown(ECHO, "cutoff"), position);
        }
        assert_eq!(session.lane_shown(ECHO), "cutoff");
        session.seek(3840);
        session.stop();
        // What is turned after the end counts no more.
        session.turn_lane(ECHO, "cutoff", 1.0, |_| panic!("it is held"));
        session.settle();
        let track = &session.song().unwrap().history.current().tracks[1];
        let points = &track.automation["cutoff"];
        let value = |tick| aeon_project::automation_value(points, tick, 1.0);
        assert_eq!(
            [1920.0, 2160.0, 2880.0, 3840.0].map(value),
            [0.5, 0.25, 0.75, 0.75]
        );
        assert!(track.filter.unwrap().enabled);
        assert_eq!(steps(&mut session), 1);
    }

    #[test]
    fn two_clicks_record_nothing_and_a_switch_one_point() {
        let mut session = session();
        session.arm(KNOBS);
        session.play(false);
        session.seek(1930);
        let before = session.song().unwrap().project.clone();
        session.turn_lane(KNOBS, "volume", 0.1, |_| panic!("it records"));
        session.settle();
        assert_eq!(session.song().unwrap().project, before);
        session.turn_lane(KNOBS, "ukko.l1Sync", 1.0, |_| panic!("it records"));
        session.settle();
        let last = session.lane_owner(KNOBS).unwrap().value("ukko.l1Sync", 1.0);
        let points = &session.song().unwrap().project.tracks[7].automation["ukko.l1Sync"];
        assert!(
            points
                .iter()
                .any(|point| point.tick == 1920 && point.value == last)
        );
    }

    #[test]
    fn every_control_of_a_lane_turns_what_it_stands_for() {
        let mut session = session();
        for channel in [Channel::Track(7), Channel::Group(0)] {
            let lanes = session.lane_owner(channel).unwrap().lanes();
            for lane in lanes.iter().filter(|lane| *lane != "velocity") {
                session.turn_control(channel, lane, 1.0);
                let owner = session.lane_owner(channel).unwrap();
                assert_eq!(owner.base(lane), 1.0, "{lane}");
            }
        }
        session.turn_control(Channel::Track(0), "velocity", 1.0);
        session.settle();
    }

    #[test]
    fn a_locked_track_neither_records_nor_gives_up_its_lanes() {
        let mut session = session();
        session.arm(FILTERED);
        let track_id = session.owner(FILTERED).unwrap().id.to_owned();
        assert!(session.edit(Change::SetTrackLock {
            track_id,
            locked: true
        }));
        assert_eq!(session.follows(FILTERED, "cutoff"), Follows::Lane);
        session.turn_lane(FILTERED, "cutoff", 0.3, |_| panic!("it is locked"));
        assert_eq!(session.follows(FILTERED, "cutoff"), Follows::Lane);
        assert!(!session.set_lane(FILTERED, "cutoff", &[]));
    }
}
