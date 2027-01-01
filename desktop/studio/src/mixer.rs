//! The channels of the mixer beside each other, the master, which stays at the right edge, and a
//! panel below them with the tone or the effects of one channel

mod effects;
mod filter;
mod opened;
mod panel;
mod tone;

pub use opened::Opened;

use crate::colors::{Colors, track_color};
use crate::controls::{
    self, Drags, MUTE, SOLO, Value, button, decibels, fader, icon, knob, settled_press, switch,
};
use crate::session::{Channel, Follows, Owner, Session, Strip};
use crate::songs::instrument;
use aeon_play::channel_panel::is_turned;
use aeon_project::{lane_of_pan, pan_of_lane};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use opened::Panel;
use std::rc::Rc;

/// A trim turns from -24 dB to 24 dB, as `aeon-project` allows.
const MAX_TRIM_DB: f64 = 24.0;
/// The lanes of the fader and the pan
const MIX_LANES: [&str; 2] = ["volume", "pan"];
const NARROW: f32 = 140.0;
const WIDE: f32 = 200.0;

pub struct Mixer<'a> {
    pub session: &'a Entity<Session>,
    pub opened: &'a Entity<Opened>,
    pub drags: &'a Drags,
    pub colors: &'static Colors,
    pub scroll: &'a ScrollHandle,
    /// The width of the whole mixer
    pub width: f32,
}

/// What a control of a strip turns
#[derive(Clone, Copy)]
enum Part {
    Trim,
    Pan,
    Gain,
}

/// Keep what was turned as one step for Undo.
pub fn settle(session: &Entity<Session>, cx: &mut App) {
    session.update(cx, |session, cx| {
        session.settle();
        cx.notify();
    });
}

impl Mixer<'_> {
    fn value(&self, channel: Channel, key: usize, strip: &Strip, part: Part, cx: &App) -> Value {
        let lane = match part {
            Part::Gain if channel != Channel::Master => Some("volume"),
            Part::Pan => Some("pan"),
            _ => None,
        };
        let session = self.session.read(cx);
        let follows = lane.map_or(Follows::Nothing, |lane| session.follows(channel, lane));
        let shown = |lane| session.shown(channel, lane);
        let gain = lane.map_or(strip.gain, |_| shown("volume"));
        let pan = pan_of_lane(shown("pan"));
        let (id, what, text, value, min, step) = match part {
            Part::Trim => (
                "trim",
                "trim",
                controls::trim(strip.trim),
                strip.trim / MAX_TRIM_DB,
                -1.0,
                0.5 / MAX_TRIM_DB,
            ),
            Part::Pan => ("pan", "pan", controls::pan(pan), pan, -1.0, 0.01),
            Part::Gain => ("gain", "volume", decibels(gain), gain, 0.0, 0.01),
        };
        let (session, settled) = (self.session.clone(), self.session.clone());
        Value {
            id: (id, key).into(),
            name: format!("{} {what}", strip.name),
            text,
            value,
            min,
            step,
            initial: 0.0,
            pull: None,
            disabled: strip.locked,
            follows,
            change: Rc::new(move |value, _, cx| {
                session.update(cx, |session, cx| {
                    let position = match part {
                        Part::Pan => lane_of_pan(value),
                        _ => value,
                    };
                    let mix = |session: &mut Session| {
                        session.mix(channel, |strip| match part {
                            // In halves of a decibel
                            Part::Trim => strip.trim = (value * MAX_TRIM_DB * 2.0).round() / 2.0,
                            Part::Pan => strip.pan = value,
                            Part::Gain => strip.gain = value,
                        });
                    };
                    match lane {
                        Some(lane) => session.turn_lane(channel, lane, position, mix),
                        None => mix(session),
                    }
                    cx.notify();
                });
            }),
            done: Rc::new(move |cx| settle(&settled, cx)),
        }
    }

    /// A channel. `key` tells its controls apart: tracks by their index, and groups behind them.
    fn strip(&self, channel: Channel, width: f32, cx: &App) -> Option<impl IntoElement + use<>> {
        let (colors, session) = (self.colors, self.session.read(cx));
        let (strip, owner) = (session.strip(channel)?, session.owner(channel));
        let song = session.song()?;
        let (key, color, about) = match channel {
            Channel::Track(index) => {
                let track = &song.project.tracks[index];
                let missing = song.picture.missing.contains(&index);
                let about = if missing {
                    "Not available yet"
                } else {
                    instrument(track)
                };
                (index, track_color(track.color, index, 1), about)
            }
            Channel::Group(index) => (
                song.project.tracks.len() + index,
                rgb(colors.ink).into(),
                "Group",
            ),
            Channel::Master => (usize::MAX, rgb(colors.ink).into(), ""),
        };
        let press = |turn: fn(&mut Strip)| {
            let session = self.session.clone();
            move |_: &ClickEvent, _: &mut Window, cx: &mut App| {
                session.update(cx, |session, cx| {
                    session.mix(channel, turn);
                    session.settle();
                    cx.notify();
                });
            }
        };
        let level = session.level(channel);
        let member = matches!(channel, Channel::Track(index)
            if song.project.tracks[index].group_id.is_some());
        let plate = div().border_t_4().border_color(color);
        let plate = if let Channel::Group(index) = channel {
            plate.child(self.group_name(index, key, cx))
        } else {
            plate.child(
                div()
                    .relative()
                    .h(px(28.0))
                    .px(px(8.0))
                    .border_b_1()
                    .border_color(rgb(colors.line))
                    .bg(rgb(colors.ruler))
                    .text_size(px(12.0))
                    .line_height(px(28.0))
                    .font_weight(FontWeight::MEDIUM)
                    .text_center()
                    .overflow_hidden()
                    .whitespace_nowrap()
                    .text_ellipsis()
                    .child(strip.name.clone())
                    // A line joins the tracks of a group to its channel.
                    .when(member, |this| {
                        let line = div().absolute().left_0().bottom_0().w_full().h(px(3.0));
                        this.child(line.bg(rgb(colors.ink)))
                    }),
            )
        };
        let volume = fader(
            self.value(channel, key, &strip, Part::Gain, cx),
            level,
            self.drags,
            colors,
        );
        let column = div()
            .id(("strip", key))
            .role(Role::Group)
            .aria_label(strip.name.clone())
            .test_support()
            .flex_none()
            .w(px(width))
            .h_full()
            .border_r_1()
            .border_color(rgb(colors.line))
            .bg(rgb(colors.surface))
            .child(plate)
            .child(
                div()
                    .h(px(18.0))
                    .text_size(px(11.0))
                    .line_height(px(20.0))
                    .text_center()
                    .text_color(rgb(colors.quiet))
                    .child(about),
            );
        let body = div().px(px(8.0)).flex().flex_col().gap(px(8.0));
        if channel == Channel::Master {
            return Some(column.child(body.child(self.readings(cx)).child(volume)));
        }
        let turn = |part, label| {
            knob(
                self.value(channel, key, &strip, part, cx),
                label,
                self.drags,
                colors,
            )
        };
        let name = &strip.name;
        Some(
            column.child(
                body.child(
                    div()
                        .h(px(92.0))
                        .flex()
                        .justify_around()
                        .child(turn(Part::Trim, "Trim"))
                        .child(turn(Part::Pan, "Pan")),
                )
                .child(volume)
                .child(
                    div()
                        .flex()
                        .child(
                            switch(
                                ("mute", key),
                                format!("Mute {name}"),
                                "M",
                                strip.muted.then_some(MUTE),
                                colors,
                            )
                            .on_click(press(|strip| strip.muted = !strip.muted)),
                        )
                        .child(
                            switch(
                                ("solo", key),
                                format!("Solo {name}"),
                                "S",
                                strip.solo.then_some(SOLO),
                                colors,
                            )
                            .on_click(press(|strip| strip.solo = !strip.solo)),
                        ),
                )
                .children(self.returns(key, channel, &MIX_LANES, cx))
                .children(owner.map(|owner| self.filter(channel, key, &owner, cx)))
                .children(owner.map(|owner| self.opener(Panel::Tone, key, &owner, cx)))
                .children(owner.map(|owner| self.opener(Panel::Effects, key, &owner, cx))),
            ),
        )
    }

    /// The name of a group, which folds its tracks
    fn group_name(&self, index: usize, key: usize, cx: &App) -> impl IntoElement + use<> {
        let colors = self.colors;
        let song = self.session.read(cx).song();
        let group = song.map(|song| &song.project.groups[index]);
        let (id, name) = group.map_or_else(Default::default, |x| (x.id.clone(), x.name.clone()));
        let tracks = song.map_or(0, |song| {
            let tracks = song.project.tracks.iter();
            tracks.filter(|x| x.group_id.as_ref() == Some(&id)).count()
        });
        let open = !self.opened.read(cx).folded(&id);
        let opened = self.opened.clone();
        let turn = if open {
            std::f32::consts::FRAC_PI_2
        } else {
            0.0
        };
        settled_press(("fold-group", key), format!("Tracks of {name}"), colors)
            .aria_expanded(open)
            .h(px(28.0))
            .px(px(8.0))
            .gap(px(6.0))
            .border_b_1()
            .border_color(rgb(colors.line))
            .bg(rgb(colors.ruler))
            .text_size(px(12.0))
            .on_click(move |_, _, cx| {
                opened.update(cx, |opened, cx| {
                    opened.toggle_group(&id);
                    cx.notify();
                });
            })
            .child(
                icon("chevron", rgb(colors.ink))
                    .with_transformation(Transformation::rotate(radians(turn))),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .overflow_hidden()
                    .whitespace_nowrap()
                    .text_ellipsis()
                    .font_weight(FontWeight::MEDIUM)
                    .child(name),
            )
            .child(
                div()
                    .text_size(px(11.0))
                    .text_color(rgb(colors.quiet))
                    .child(tracks.to_string()),
            )
    }

    /// The button that opens the tone or the effects of a channel below the channels
    fn opener(
        &self,
        panel: Panel,
        key: usize,
        owner: &Owner,
        cx: &App,
    ) -> impl IntoElement + use<> {
        let (colors, opened) = (self.colors, self.opened.clone());
        let (id, name) = match panel {
            Panel::Tone => ("open-tone", "Tone"),
            Panel::Effects => ("open-effects", "Effects"),
        };
        let state = match panel {
            Panel::Tone => {
                let tone = owner.tone.unwrap_or_default();
                match is_turned(&tone) || owner.is_moved("lowCut") {
                    true if tone.bypass => " (off)".into(),
                    true => " (on)".into(),
                    false => String::new(),
                }
            }
            Panel::Effects if owner.effects.is_empty() => String::new(),
            Panel::Effects => format!(" ({})", owner.effects.len()),
        };
        let open = opened.read(cx).is_open(owner.id, panel);
        let track = owner.id.to_owned();
        button(
            (id, key),
            format!("{name} of {}{state}", owner.name),
            colors,
        )
        .aria_expanded(open)
        .justify_start()
        .text_size(px(13.0))
        .when(open, |this| this.border_color(rgb(colors.ink)))
        .on_click(move |_, _, cx| {
            opened.update(cx, |opened, cx| {
                opened.toggle_panel(&track, panel);
                cx.notify();
            });
        })
        .child(format!("{name}{state}"))
    }

    pub fn draw(&self, cx: &App) -> impl IntoElement + use<> {
        let colors = self.colors;
        let (session, opened) = (self.session.read(cx), self.opened.read(cx));
        let channels = opened.channels(session);
        let room = (self.width - NARROW).max(NARROW);
        let width = (room / channels.len().max(1) as f32).clamp(NARROW, WIDE);
        // Only the channels that can be seen are made, and the others keep their room.
        let first = (-f32::from(self.scroll.offset().x) / width).max(0.0) as usize;
        let last = (first + (room / width) as usize + 2).min(channels.len());
        let first = first.min(last);
        let strips: Vec<_> = channels[first..last]
            .iter()
            .filter_map(|channel| self.strip(*channel, width, cx))
            .collect();
        let panel = opened.panel(session).and_then(|(channel, panel)| {
            let owner = session.owner(channel)?;
            Some(match panel {
                Panel::Tone => self.tone(channel, &owner, cx).into_any_element(),
                Panel::Effects => self.effects(channel, &owner, cx).into_any_element(),
            })
        });
        let strips_row = div()
            .flex()
            .h(px(opened.strips(session)))
            .child(
                div()
                    .id("channels")
                    .role(Role::Group)
                    .aria_label("Mixer channels")
                    .test_support()
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .bg(rgb(colors.inset))
                    .overflow_x_scroll()
                    // A wheel that turns up or down moves the page.
                    .restrict_scroll_to_axis()
                    .track_scroll(self.scroll)
                    .child(
                        div()
                            .h_full()
                            .w(px(channels.len() as f32 * width))
                            .pl(px(first as f32 * width))
                            .flex()
                            .children(strips),
                    ),
            )
            .child(
                div()
                    .border_l_1()
                    .border_color(rgb(colors.edge))
                    .children(self.strip(Channel::Master, NARROW, cx)),
            );
        div().child(strips_row).children(panel)
    }
}
