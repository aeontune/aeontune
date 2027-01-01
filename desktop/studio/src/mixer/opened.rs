//! What is open in the mixer: the filters, the tracks of each group, and a panel below the channels

use super::filter::{filter_lanes_height, taken_over};
use super::panel::{GAP, RETURN};
use super::{MIX_LANES, effects, tone};
use crate::session::{Channel, Session};
use std::collections::HashSet;

/// The height of the channels with the scroll bar of the system below them
const STRIPS: f32 = 504.0;
/// What an open filter adds to its channel
pub const FILTER: f32 = 190.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Panel {
    Tone,
    Effects,
}

#[derive(Default)]
pub struct Opened {
    /// The song that the names below are from
    song: Option<u64>,
    filters: HashSet<String>,
    /// Groups whose tracks are out of the way
    folded: HashSet<String>,
    /// The channel whose panel is open
    panel: Option<(String, Panel)>,
    /// Set when a panel opens, until the page has moved to it
    pub reveal: bool,
}

fn toggle(set: &mut HashSet<String>, id: &str) {
    if !set.remove(id) {
        set.insert(id.into());
    }
}

impl Opened {
    /// Another song starts with everything closed.
    pub fn follow(&mut self, song: Option<u64>) {
        if self.song != song {
            *self = Self {
                song,
                ..Default::default()
            };
        }
    }

    pub fn filter(&self, id: &str) -> bool {
        self.filters.contains(id)
    }

    pub fn toggle_filter(&mut self, id: &str) {
        toggle(&mut self.filters, id);
    }

    pub fn folded(&self, group: &str) -> bool {
        self.folded.contains(group)
    }

    pub fn toggle_group(&mut self, id: &str) {
        toggle(&mut self.folded, id);
    }

    pub fn is_open(&self, id: &str, panel: Panel) -> bool {
        let open = self.panel.as_ref();
        open.is_some_and(|(owner, kind)| owner == id && *kind == panel)
    }

    /// Open a panel in place of the one that is open, or close it.
    pub fn toggle_panel(&mut self, id: &str, panel: Panel) {
        self.reveal = !self.is_open(id, panel);
        self.panel = self.reveal.then(|| (id.into(), panel));
    }

    /// The panel below the channels, as long as its track or group is there
    pub fn panel(&self, session: &Session) -> Option<(Channel, Panel)> {
        let (id, panel) = self.panel.as_ref()?;
        Some((session.channel_of(id)?, *panel))
    }

    /// The channels that are shown, in their order
    pub fn channels(&self, session: &Session) -> Vec<Channel> {
        let mut channels = session.channels();
        if let Some(song) = session.song()
            && !self.folded.is_empty()
        {
            channels.retain(|channel| match channel {
                Channel::Track(index) => {
                    let group = song.project.tracks[*index].group_id.as_ref();
                    !group.is_some_and(|group| self.folded(group))
                }
                _ => true,
            });
        }
        channels
    }

    /// The height of the channels alone
    pub fn strips(&self, session: &Session) -> f32 {
        // The tallest channel gives the height.
        let more = self.channels(session).into_iter().filter_map(|channel| {
            let owner = session.owner(channel)?;
            let returns = taken_over(session, channel, &MIX_LANES) as f32 * (RETURN + GAP);
            let filter = if self.filter(owner.id) {
                let lanes = [owner.filter_lanes.cutoff, owner.filter_lanes.resonance];
                FILTER + filter_lanes_height(session, channel, &lanes)
            } else {
                0.0
            };
            Some(returns + filter)
        });
        STRIPS + more.fold(0.0, f32::max)
    }

    /// The height of the whole mixer
    pub fn height(&self, session: &Session, width: f32) -> f32 {
        let panel = self.panel(session).map_or(0.0, |(channel, panel)| {
            let owner = session.owner(channel);
            match panel {
                Panel::Tone => tone::height(width),
                Panel::Effects => effects::height(owner.map_or(&[], |owner| owner.effects), width),
            }
        });
        self.strips(session) + panel
    }
}
