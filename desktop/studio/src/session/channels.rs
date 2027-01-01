//! What a channel does to its sound: its filter, its tone and its effects, of a track or a group

use super::{Channel, Session, Turning};
use aeon_project::{Automation, Change, Effect, Filter, FilterLanes, GroupChanges, Project, Tone};
use std::sync::Arc;

/// A track or a group that a channel belongs to
#[derive(Clone, Copy)]
pub struct Owner<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub locked: bool,
    pub automation: &'a Automation,
    /// The lanes that move the filter of the channel
    pub filter_lanes: FilterLanes,
    pub filter: Option<Filter>,
    pub tone: Option<Tone>,
    pub effects: &'a [Effect],
}

impl Owner<'_> {
    pub fn is_moved(&self, lane: &str) -> bool {
        self.automation
            .get(lane)
            .is_some_and(|points| !points.is_empty())
    }

    /// The filter as it is heard. One that has only lanes plays in them without being saved.
    pub fn heard_filter(&self) -> Filter {
        let lanes = [self.filter_lanes.cutoff, self.filter_lanes.resonance];
        self.filter.unwrap_or(Filter {
            enabled: lanes.iter().any(|lane| self.is_moved(lane)),
            ..Filter::OPEN
        })
    }
}

/// The track or the group of a channel. The master has neither.
pub fn owner(project: &Project, channel: Channel) -> Option<Owner<'_>> {
    match channel {
        Channel::Track(index) => project.tracks.get(index).map(|track| Owner {
            id: &track.id,
            name: &track.name,
            locked: track.locked,
            automation: &track.automation,
            filter_lanes: track.filter_lanes(),
            filter: track.filter,
            tone: track.tone,
            effects: &track.effects,
        }),
        Channel::Group(index) => project.groups.get(index).map(|group| Owner {
            id: &group.id,
            name: &group.name,
            locked: false,
            automation: &group.automation,
            filter_lanes: FilterLanes::PLAIN,
            filter: group.filter,
            tone: group.tone,
            effects: &group.effects,
        }),
        Channel::Master => None,
    }
}

/// Where a channel keeps what shapes its sound
struct Places<'a> {
    filter: &'a mut Option<Filter>,
    tone: &'a mut Option<Tone>,
    effects: &'a mut Vec<Effect>,
}

fn places(project: &mut Project, channel: Channel) -> Option<Places<'_>> {
    match channel {
        Channel::Track(index) => project.tracks.get_mut(index).map(|track| Places {
            filter: &mut track.filter,
            tone: &mut track.tone,
            effects: &mut track.effects,
        }),
        Channel::Group(index) => project.groups.get_mut(index).map(|group| Places {
            filter: &mut group.filter,
            tone: &mut group.tone,
            effects: &mut group.effects,
        }),
        Channel::Master => None,
    }
}

impl Session {
    /// The channel of the track or the group with an ID
    pub fn channel_of(&self, id: &str) -> Option<Channel> {
        let project = &self.song()?.project;
        let track = project.tracks.iter().position(|track| track.id == id);
        let group = || project.groups.iter().position(|group| group.id == id);
        let group = || group().map(Channel::Group);
        track.map(Channel::Track).or_else(group)
    }

    pub fn owner(&self, channel: Channel) -> Option<Owner<'_>> {
        owner(&self.song()?.project, channel)
    }

    /// Turn the filter of a channel. As everything here it is heard at once, and `settle` makes it a
    /// step of the song.
    pub fn turn_filter(&mut self, channel: Channel, change: impl FnOnce(&mut Filter)) {
        let Some(mut filter) = self.owner(channel).map(|owner| owner.heard_filter()) else {
            return;
        };
        change(&mut filter);
        self.shape(Turning::Filter(channel), channel, |places| {
            *places.filter = Some(filter);
        });
    }

    pub fn turn_tone(&mut self, channel: Channel, change: impl FnOnce(&mut Tone)) {
        self.shape(Turning::Tone(channel), channel, |places| {
            change(places.tone.get_or_insert_default());
        });
    }

    pub fn turn_effects(&mut self, channel: Channel, change: impl FnOnce(&mut Vec<Effect>)) {
        self.shape(Turning::Effects(channel), channel, |places| {
            change(places.effects);
        });
    }

    fn shape(&mut self, turning: Turning, channel: Channel, change: impl FnOnce(Places)) {
        self.take_hold(turning);
        if self.owner(channel).is_none_or(|owner| owner.locked) {
            return;
        }
        let Some(song) = self.song_mut() else { return };
        song.turning = Some(turning);
        if let Some(places) = places(Arc::make_mut(&mut song.project), channel) {
            change(places);
        }
        self.give();
    }

    /// An ID for a new effect that nothing in the song has
    pub fn effect_id(&self) -> String {
        let project = self.song().map(|song| &song.project);
        let taken = |id: &str| {
            project.is_some_and(|project| {
                let tracks = project.tracks.iter().flat_map(|track| &track.effects);
                let groups = project.groups.iter().flat_map(|group| &group.effects);
                tracks.chain(groups).any(|effect| effect.id == id)
            })
        };
        let mut number = 1;
        loop {
            let id = format!("effect-{number}");
            if !taken(&id) {
                return id;
            }
            number += 1;
        }
    }

    pub(super) fn settle_filter(&mut self, channel: Channel) {
        self.settle_shape(channel, |saved, now| {
            let filter = now.filter.filter(|_| saved.filter != now.filter)?;
            let track_id = now.id.to_owned();
            let changes = GroupChanges {
                filter: Some(filter),
                ..Default::default()
            };
            Some((Change::SetTrackFilter { track_id, filter }, changes))
        });
    }

    pub(super) fn settle_tone(&mut self, channel: Channel) {
        self.settle_shape(channel, |saved, now| {
            let tone = now.tone.filter(|_| saved.tone != now.tone)?;
            let track_id = now.id.to_owned();
            let changes = GroupChanges {
                tone: Some(tone),
                ..Default::default()
            };
            Some((Change::SetTrackTone { track_id, tone }, changes))
        });
    }

    pub(super) fn settle_effects(&mut self, channel: Channel) {
        self.settle_shape(channel, |saved, now| {
            if saved.effects == now.effects {
                return None;
            }
            let effects = now.effects.to_vec();
            let changes = GroupChanges {
                effects: Some(effects.clone()),
                ..Default::default()
            };
            let track_id = now.id.to_owned();
            Some((Change::SetTrackEffects { track_id, effects }, changes))
        });
    }

    /// @param change Finds what differs from the last step: the change of a track, and that of a group
    fn settle_shape(
        &mut self,
        channel: Channel,
        change: impl FnOnce(Owner, Owner) -> Option<(Change, GroupChanges)>,
    ) {
        let Some(song) = self.song_mut() else { return };
        let saved = owner(song.history.current(), channel);
        let now = owner(&song.project, channel);
        let found = saved.zip(now).and_then(|(saved, now)| {
            let group_id = now.id.to_owned();
            let (track, changes) = change(saved, now)?;
            Some(match channel {
                Channel::Track(_) => track,
                _ => Change::SetGroup {
                    group_id,
                    changes: Box::new(changes),
                },
            })
        });
        match found {
            Some(change) => {
                self.edit(change);
            }
            // Back at what it was
            None => song.refresh(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::songs::{Origin, Song};
    use aeon_devices::Sound;
    use aeon_play::channel_panel::{BANDS, EffectType, bands, set_band, setting_of};
    use aeon_project::{EqBand, FilterMode};

    fn session() -> Session {
        let json = include_str!("../../../../native/crates/aeon-play/tests/mixer-song.json");
        let mut session = Session::new(Sound::unheard());
        let project = aeon_project::parse(json).unwrap();
        session.show(Song::new(project, Origin::New));
        session
    }

    fn saved(session: &Session) -> Project {
        Project::clone(session.song().unwrap().history.current())
    }

    #[test]
    fn a_turn_is_one_step_for_a_track_and_a_group() {
        let mut session = session();
        for channel in [Channel::Track(0), Channel::Group(0)] {
            let before = saved(&session);
            for cutoff in [0.9, 0.7, 0.5] {
                session.turn_filter(channel, |filter| {
                    (filter.enabled, filter.mode) = (true, FilterMode::HighPass);
                    filter.cutoff = cutoff;
                });
            }
            for gain_db in [3.0, 6.0] {
                let band = EqBand {
                    gain_db,
                    ..BANDS[0].1
                };
                session.turn_tone(channel, |tone| set_band(tone, 0, band));
            }
            let (id, count) = (session.effect_id(), before_effects(&before, channel));
            let delay = EffectType::Delay.new_effect(id, 0);
            session.turn_effects(channel, |effects| effects.push(delay));
            session.settle();
            session.turn_effects(channel, |effects| {
                *setting_of(&mut effects[count], "timeMs").unwrap() = 500.0;
            });
            session.settle();
            // What is let go where it was is no step.
            session.turn_tone(channel, |_| ());
            session.settle();
            let now = session.owner(channel).unwrap();
            assert_eq!(now.filter.unwrap().cutoff, 0.5);
            assert_eq!(bands(&now.tone.unwrap())[0].unwrap().gain_db, 6.0);
            assert_eq!(now.effects.len(), count + 1);
            for _ in 0..4 {
                assert!(session.undo());
            }
            let mut after = saved(&session);
            after.revision_id.clone_from(&before.revision_id);
            assert_eq!(after, before);
        }
    }

    fn before_effects(project: &Project, channel: Channel) -> usize {
        owner(project, channel).unwrap().effects.len()
    }

    #[test]
    fn a_locked_track_keeps_its_sound() {
        let mut session = session();
        let track_id = session.owner(Channel::Track(0)).unwrap().id.to_owned();
        let locked = true;
        assert!(session.edit(Change::SetTrackLock { track_id, locked }));
        let before = saved(&session);
        session.turn_filter(Channel::Track(0), |filter| filter.cutoff = 0.1);
        session.turn_tone(Channel::Track(0), |tone| tone.bypass = true);
        session.turn_effects(Channel::Track(0), Vec::clear);
        session.settle();
        assert_eq!(saved(&session), before);
        assert_eq!(*session.song().unwrap().project, before);
    }
}
