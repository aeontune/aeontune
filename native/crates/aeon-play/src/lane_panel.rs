//! The lanes of a track or a group as the screens show them, as in `client/lane-values.ts` and
//! `client/playback.tsx`. A lane that turns a control of an instrument holds the values of the
//! control, and its curve and its knob have positions from 0 to 1.

use crate::channel_panel::{LOW_CUT, decibels, pan};
use crate::instruments::{Kind, Sound};
use crate::panel::{knob_position, knob_value};
use aeon_project::{
    Automation, Filter, FilterLanes, Group, Point, Track, automation_value, lane_of_pan,
    pan_of_lane, stepped_value,
};
use std::borrow::Cow;

/// What a channel belongs to
#[derive(Clone, Copy)]
pub enum LaneOwner<'a> {
    Track(&'a Track),
    Group(&'a Group),
}

/// A lane in the menu of lanes
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LaneChoice {
    pub lane: String,
    pub name: String,
    /// The instrument, or the channel, where the instrument has lanes of its own
    pub group: Option<&'static str>,
    /// Whether it has points
    pub drawn: bool,
}

/// Lanes of every track: the name in a menu, below a knob and in a sentence
const NAMES: [(&str, [&str; 3]); 9] = [
    ("cutoff", ["Filter cutoff", "Cutoff", "cutoff"]),
    ("resonance", ["Filter resonance", "Resonance", "resonance"]),
    ("velocity", ["Velocity scale", "Velocity", "velocity"]),
    ("envMod", ["Env mod", "Env mod", "env mod"]),
    ("decay", ["Decay", "Decay", "decay"]),
    ("accent", ["Accent", "Accent", "accent"]),
    ("volume", ["Volume", "Volume", "volume"]),
    ("pan", ["Pan", "Pan", "pan"]),
    ("lowCut", ["Low cut", "Low cut", "low cut"]),
];
const MENU: usize = 0;
const KNOB: usize = 1;
const SENTENCE: usize = 2;

/// The lanes of the filter of a sound itself
const OWN: [&str; 5] = ["cutoff", "resonance", "envMod", "decay", "accent"];
const GROUP_LANES: &[&str] = &["volume", "pan", "lowCut", "cutoff", "resonance"];

/// The name of an instrument, as the lanes of its controls stand under it
fn label(kind: &Kind) -> &'static str {
    match kind.id {
        "otava" => "Otava",
        "ukko" => "Ukko",
        "louhi" => "Louhi",
        "kullervo" => "Kullervo",
        "ilmarinen" => "Ilmarinen",
        "c64" => "Ahjo Kantele",
        _ => "Hiisi",
    }
}

impl<'a> LaneOwner<'a> {
    pub fn automation(&self) -> &'a Automation {
        match self {
            Self::Track(track) => &track.automation,
            Self::Group(group) => &group.automation,
        }
    }

    pub fn points(&self, lane: &str) -> &'a [Point] {
        self.automation().get(lane).map_or(&[], Vec::as_slice)
    }

    /// The instrument whose controls have lanes named after it. Hiisi has lanes of every bass.
    fn engine(&self) -> Option<&'static Kind> {
        let Self::Track(track) = self else {
            return None;
        };
        match Sound::of(track.preset_id.as_deref()) {
            Sound::Kind(kind) if kind.ahead() && !track.is_drums() => Some(kind),
            _ => None,
        }
    }

    fn has_own_filter(&self) -> bool {
        matches!(self, Self::Track(track) if track.has_own_filter())
    }

    fn filter_lanes(&self) -> FilterLanes {
        match self {
            Self::Track(track) => track.filter_lanes(),
            Self::Group(_) => FilterLanes::PLAIN,
        }
    }

    /// Whether a lane moves the filter of the channel
    pub fn is_filter(&self, lane: &str) -> bool {
        let lanes = self.filter_lanes();
        lane == lanes.cutoff || lane == lanes.resonance
    }

    /// Every lane that the sound plays
    pub fn lanes(&self) -> Vec<Cow<'static, str>> {
        let plain = match self {
            Self::Track(track) => track.lanes(),
            Self::Group(_) => GROUP_LANES,
        };
        let engine = self.engine();
        let controls = engine.into_iter().flat_map(|kind| {
            let lanes = kind.automated.iter();
            lanes.map(|control| kind.lane(control).into())
        });
        plain
            .iter()
            .map(|lane| (*lane).into())
            .chain(controls)
            .collect()
    }

    /// How many lanes that are played have points
    pub fn drawn(&self) -> usize {
        let lanes = self.lanes().into_iter();
        lanes.filter(|lane| !self.points(lane).is_empty()).count()
    }

    /// The control of its instrument that a lane turns. The other lanes have positions as values.
    pub fn control(&self, lane: &str) -> Option<(&'static Kind, usize)> {
        let kind = self.engine()?;
        let control = kind.automated.iter().find(|x| kind.lane(x) == lane)?;
        Some((kind, kind.index(control)?))
    }

    /// Steps between the first and the last position of a switch
    pub fn steps(&self, lane: &str) -> Option<u32> {
        let (kind, control) = self.control(lane)?;
        let param = &kind.params[control];
        (!param.options.is_empty()).then_some((param.max - param.min) as u32)
    }

    /// The position of a value that the project holds
    pub fn position(&self, lane: &str, value: f64) -> f64 {
        self.control(lane).map_or(value, |(kind, control)| {
            knob_position(&kind.params[control], value)
        })
    }

    /// The value of a position, as the project holds it
    pub fn value(&self, lane: &str, position: f64) -> f64 {
        self.control(lane).map_or(position, |(kind, control)| {
            knob_value(&kind.params[control], position)
        })
    }

    /// The points of a lane as positions
    pub fn positions(&self, lane: &str) -> Vec<Point> {
        self.each(lane, self.points(lane), Self::position)
    }

    /// Positions as the project holds them
    pub fn values(&self, lane: &str, positions: &[Point]) -> Vec<Point> {
        self.each(lane, positions, Self::value)
    }

    fn each(&self, lane: &str, points: &[Point], turn: fn(&Self, &str, f64) -> f64) -> Vec<Point> {
        let turned = |point: &Point| Point {
            value: turn(self, lane, point.value),
            ..*point
        };
        points.iter().map(turned).collect()
    }

    /// The position of the control of a lane, which applies before the first point
    pub fn base(&self, lane: &str) -> f64 {
        let (gain, pan, tone, filter) = match self {
            Self::Track(track) => (track.gain, track.pan, track.tone, track.filter),
            Self::Group(group) => (group.gain, group.pan, group.tone, group.filter),
        };
        let filter = filter.unwrap_or(Filter::OPEN);
        let lanes = self.filter_lanes();
        match lane {
            "velocity" => 0.5,
            "volume" => gain,
            "pan" => lane_of_pan(pan),
            "lowCut" => tone.and_then(|tone| tone.low_cut).map_or(0.0, |x| x.cutoff),
            _ if lane == lanes.cutoff => filter.cutoff,
            _ if lane == lanes.resonance => filter.resonance,
            _ => self.sound_base(lane),
        }
    }

    fn sound_base(&self, lane: &str) -> f64 {
        let Self::Track(track) = self else {
            return 0.0;
        };
        if let Some((kind, control)) = self.control(lane) {
            return knob_position(&kind.params[control], kind.track_values(track)[control]);
        }
        let panel = track.hiisi.unwrap_or_default();
        match lane {
            "cutoff" => panel.cutoff,
            "resonance" => panel.resonance,
            "envMod" => panel.env_mod,
            "decay" => panel.decay,
            "accent" => panel.accent,
            _ => 0.0,
        }
    }

    /// The position where a lane stands at a tick: on the way between two points, or for a switch
    /// on the last
    pub fn at(&self, lane: &str, tick: f64) -> f64 {
        let (points, base) = (self.points(lane), self.base(lane));
        let base = self.value(lane, base);
        let value = match self.steps(lane) {
            Some(_) => stepped_value(points, tick, base),
            None => automation_value(points, tick, base),
        };
        self.position(lane, value)
    }

    /// A position in words, as its control shows it
    pub fn text(&self, lane: &str, position: f64) -> String {
        if let Some((kind, control)) = self.control(lane) {
            let param = &kind.params[control];
            return kind.text(param, knob_value(param, position));
        }
        match lane {
            "volume" => decibels(position),
            "pan" => pan(pan_of_lane(position)),
            "lowCut" => LOW_CUT.text(position),
            _ => format!("{}%", (position * 100.0).round()),
        }
    }

    /// The name of the control of a lane outside its panel, such as Wobble depth. Filter alone is
    /// the filter of the channel, so that of an instrument has the name of the instrument.
    pub fn control_name(&self, lane: &str) -> Option<String> {
        if self.has_own_filter() {
            let lanes = self.filter_lanes();
            if lane == lanes.cutoff {
                return Some("Filter cutoff".into());
            } else if lane == lanes.resonance {
                return Some("Filter resonance".into());
            } else if lane == "cutoff" || lane == "resonance" {
                return Some(format!("{} {lane}", self.sound_label()));
            }
        }
        let (kind, control) = self.control(lane)?;
        let param = &kind.params[control];
        let name = param.label.to_lowercase();
        let group = param.group.to_lowercase();
        if group.split('/').any(|part| part == name) {
            return Some(param.label.into());
        }
        let group = if param.group == "Filter" {
            label(kind)
        } else {
            param.group
        };
        Some(format!("{group} {name}"))
    }

    fn sound_label(&self) -> &'static str {
        match self {
            Self::Track(track) if track.preset_id.as_deref() == Some("turso") => "Turso",
            _ => self.engine().map_or("Hiisi", label),
        }
    }

    fn name(&self, lane: &str, place: usize) -> String {
        self.control_name(lane).unwrap_or_else(|| {
            let known = NAMES.iter().find(|(known, _)| *known == lane);
            known.map_or(lane, |(_, names)| names[place]).into()
        })
    }

    /// Its name in the menu of lanes
    pub fn menu_name(&self, lane: &str) -> String {
        self.name(lane, MENU)
    }

    /// Its name below a knob
    pub fn knob_name(&self, lane: &str) -> String {
        self.name(lane, KNOB)
    }

    /// Its name in "Back to cutoff automation"
    pub fn plain_name(&self, lane: &str) -> String {
        if self.is_filter(lane) {
            let cutoff = lane == self.filter_lanes().cutoff;
            return if cutoff { "cutoff" } else { "resonance" }.into();
        }
        self.name(lane, SENTENCE)
    }

    /// The lanes for a menu. Those of an instrument with lanes of its own stand apart at the end.
    pub fn choices(&self) -> Vec<LaneChoice> {
        let (own_filter, engine) = (self.has_own_filter(), self.engine());
        let is_own = |lane: &str| {
            (own_filter && OWN.contains(&lane)) || lane.contains('.') && !self.is_filter(lane)
        };
        let grouped = own_filter || engine.is_some_and(|kind| !kind.automated.is_empty());
        let lanes = self.lanes();
        let (own, channel): (Vec<_>, Vec<_>) = lanes.into_iter().partition(|lane| is_own(lane));
        let choice = |lane: Cow<'static, str>, group: &'static str| LaneChoice {
            name: self.menu_name(&lane),
            drawn: !self.points(&lane).is_empty(),
            group: grouped.then_some(group),
            lane: lane.into_owned(),
        };
        let channel = channel.into_iter().map(|lane| choice(lane, "Channel"));
        let own = own.into_iter().map(|lane| choice(lane, self.sound_label()));
        channel.chain(own).collect()
    }
}
