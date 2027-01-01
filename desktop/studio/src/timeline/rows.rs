//! Where the tracks, the groups and their lanes stand in the timeline

use super::ROW;
use crate::session::{Channel, Session};
use std::collections::HashSet;

/// The height of a lane below its track
pub const LANE: f32 = 190.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Row {
    pub channel: Channel,
    pub top: f32,
    /// Whether its lane is shown below it
    pub lane: bool,
}

impl Row {
    pub fn bottom(&self) -> f32 {
        self.top + ROW + if self.lane { LANE } else { 0.0 }
    }

    /// The lines below the row and below its lane
    pub fn edges(&self) -> impl Iterator<Item = f32> + use<> {
        [self.top + ROW, self.bottom()].into_iter()
    }
}

/// The rows in the order of the song: a group stands above its tracks.
pub fn rows(session: &Session, expanded: &HashSet<String>, folded: &HashSet<String>) -> Vec<Row> {
    let Some(song) = session.song() else {
        return Vec::new();
    };
    let mut top = 0.0;
    let mut rows = Vec::new();
    for channel in session.channels() {
        if let Channel::Track(index) = channel
            && let Some(group) = &song.project.tracks[index].group_id
            && folded.contains(group)
        {
            continue;
        }
        let owner = session.owner(channel);
        let lane = owner.is_some_and(|owner| expanded.contains(owner.id));
        let row = Row { channel, top, lane };
        top = row.bottom();
        rows.push(row);
    }
    rows
}
