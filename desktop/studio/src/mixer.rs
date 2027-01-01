//! The channels of the mixer beside each other, and the master, which stays at the right edge

use crate::colors::{Colors, track_color};
use crate::controls::{self, Drags, MUTE, SOLO, Value, decibels, fader, knob, switch};
use crate::session::{Channel, Session, Strip};
use crate::songs::instrument;
use gpui_kit::*;
use std::rc::Rc;

/// The height of the channels with the scroll bar of the system below them
pub const HEIGHT: f32 = 384.0;
/// A trim turns from -24 dB to 24 dB, as `aeon-project` allows.
const MAX_TRIM_DB: f64 = 24.0;
const NARROW: f32 = 140.0;
const WIDE: f32 = 200.0;

pub struct Mixer<'a> {
    pub session: &'a Entity<Session>,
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
    fn value(&self, channel: Channel, key: usize, strip: &Strip, part: Part) -> Value {
        let (id, what, text, value, min, step) = match part {
            Part::Trim => (
                "trim",
                "trim",
                controls::trim(strip.trim),
                strip.trim / MAX_TRIM_DB,
                -1.0,
                0.5 / MAX_TRIM_DB,
            ),
            Part::Pan => (
                "pan",
                "pan",
                controls::pan(strip.pan),
                strip.pan,
                -1.0,
                0.01,
            ),
            Part::Gain => (
                "gain",
                "volume",
                decibels(strip.gain),
                strip.gain,
                0.0,
                0.01,
            ),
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
            change: Rc::new(move |value, _, cx| {
                session.update(cx, |session, cx| {
                    session.mix(channel, |strip| match part {
                        // In halves of a decibel
                        Part::Trim => strip.trim = (value * MAX_TRIM_DB * 2.0).round() / 2.0,
                        Part::Pan => strip.pan = value,
                        Part::Gain => strip.gain = value,
                    });
                    cx.notify();
                });
            }),
            done: Rc::new(move |cx| settle(&settled, cx)),
        }
    }

    /// A channel. `key` tells its controls apart: tracks by their index, and groups behind them.
    fn strip(&self, channel: Channel, width: f32, cx: &App) -> Option<impl IntoElement + use<>> {
        let (colors, session) = (self.colors, self.session.read(cx));
        let strip = session.strip(channel)?;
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
        let plate = div().border_t_4().border_color(color).child(
            div()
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
                .child(strip.name.clone()),
        );
        let volume = fader(
            self.value(channel, key, &strip, Part::Gain),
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
            return Some(column.child(body.child(div().h(px(92.0))).child(volume)));
        }
        let turn = |part, label| {
            knob(
                self.value(channel, key, &strip, part),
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
                ),
            ),
        )
    }

    pub fn draw(&self, cx: &App) -> impl IntoElement + use<> {
        let colors = self.colors;
        let channels = self.session.read(cx).channels();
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
        div()
            .flex()
            .h(px(HEIGHT))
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
            )
    }
}
