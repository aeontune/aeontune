//! What the panels below the channels are built of. Their heights are known before they are drawn,
//! as the lanes get what the panels leave.

use super::Mixer;
use crate::colors::Colors;
use crate::controls::{self, Plate, Value, knob, lit_button};
use crate::rack::{Choice, Paint, TAKE_OVER};
use crate::session::{Channel, Follows, Session};
use aeon_play::channel_panel::Knob;
use gpui_kit::component::menu::{DropdownMenu, PopupMenuItem};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::rc::Rc;

pub const GAP: f32 = 8.0;
/// Around a panel, and inside a card with its line
const INSET: f32 = 10.0;
pub const EDGE: f32 = 8.0;
/// The name of a panel, with the space around it and below the panel
pub const HEAD: f32 = 1.0 + INSET + 18.0 + GAP + INSET - GAP;
/// A row of buttons
pub const BAR: f32 = 32.0;
pub const TITLE: f32 = 24.0;
pub const KNOBS: f32 = 92.0;
/// A button that returns a control to its lane, in two lines
pub const RETURN: f32 = 36.0;
/// What turning a control with a lane does
pub const HINT: f32 = 78.0;

pub fn hint(colors: &Colors) -> Div {
    div()
        .text_size(px(11.0))
        .line_height(px(13.0))
        .text_color(rgb(colors.quiet))
        .child(TAKE_OVER)
}

/// How many cards of a least width stand beside each other
pub fn columns(width: f32, least: f32, most: usize) -> usize {
    let room = width - 2.0 * INSET + GAP;
    ((room / (least + GAP)) as usize).clamp(1, most)
}

/// Cards in rows. Without sizes they share the width, and with them each has its own.
pub fn grid(cards: Vec<AnyElement>, columns: usize, sizes: Option<(f32, Vec<f32>)>) -> Div {
    let count = cards.len();
    let mut rows = Vec::new();
    let mut cards = cards.into_iter();
    for row in 0..count.div_ceil(columns) {
        let line: Vec<_> = (&mut cards).take(columns).collect();
        let missing = if sizes.is_none() {
            columns - line.len()
        } else {
            0
        };
        let height = sizes.as_ref().map(|(_, heights)| px(heights[row]));
        let line = line.into_iter().map(|card| {
            let place = div().min_w_0();
            match &sizes {
                Some((width, _)) => place.w(px(*width)).flex_none().child(card),
                None => place.flex_1().child(card),
            }
        });
        rows.push(
            div()
                .flex()
                .items_start()
                .gap(px(GAP))
                .when_some(height, |this, height| this.h(height))
                .children(line)
                .children((0..missing).map(|_| div().flex_1())),
        );
    }
    div().flex().flex_col().gap(px(GAP)).children(rows)
}

pub fn words(text: &'static str) -> Div {
    div()
        .text_size(px(13.0))
        .line_height(px(18.0))
        .font_weight(FontWeight::BOLD)
        .child(text)
}

/// A box for a part of the tone or an effect
pub fn card(id: impl Into<ElementId>, name: String, colors: &Colors) -> Stateful<Div> {
    div()
        .id(id)
        .role(Role::Group)
        .aria_label(name)
        .p(px(EDGE - 1.0))
        .border_1()
        .border_color(rgb(colors.line))
}

/// A button with a word, which shines in a colour while it is on
pub fn press(
    id: impl Into<ElementId>,
    name: impl Into<SharedString>,
    tip: impl Into<SharedString>,
    on: Option<u32>,
    idle: bool,
    colors: &Colors,
) -> impl Plate + 'static {
    lit_button(id, name, tip, on, colors)
        .text_size(px(13.0))
        .when(on.is_some(), |this| this.text_color(rgb(0x000000)))
        .when(idle, |this| this.opacity(0.45))
}

impl Mixer<'_> {
    /// The panel of a channel
    pub(super) fn panel(&self, id: &'static str, name: String, height: f32) -> Stateful<Div> {
        let colors = self.colors;
        div()
            .id(id)
            .role(Role::Group)
            .aria_label(name.clone())
            .h(px(height))
            .overflow_hidden()
            .p(px(INSET))
            .border_t_1()
            .border_color(rgb(colors.line))
            .flex()
            .flex_col()
            .gap(px(GAP))
            .child(
                div()
                    .text_size(px(13.0))
                    .line_height(px(18.0))
                    .font_weight(FontWeight::BOLD)
                    .child(name),
            )
    }

    /// Change the song with a press, which is a step of its own.
    pub(super) fn step(
        &self,
        act: impl Fn(&mut Session) + 'static,
    ) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static {
        let session = self.session.clone();
        move |_, _, cx| {
            session.update(cx, |session, cx| {
                act(session);
                session.settle();
                cx.notify();
            });
        }
    }

    /// A knob with its name and its value: what it turns, the value and the first value
    pub(super) fn turner(
        &self,
        id: ElementId,
        name: String,
        (scale, value, initial): (&'static Knob, f64, f64),
        locked: bool,
        turn: impl Fn(&mut Session, f64) + 'static,
    ) -> Div {
        self.turner_that(
            Follows::Nothing,
            id,
            name,
            (scale, value, initial),
            locked,
            turn,
        )
    }

    /// A knob that may follow a lane. Its name and its first value are given.
    pub(super) fn lane_turner(
        &self,
        id: ElementId,
        name: String,
        (scale, initial): (&'static Knob, f64),
        locked: bool,
        (channel, lane): (Channel, &'static str),
        cx: &App,
    ) -> Div {
        let session = self.session.read(cx);
        let value = session.shown(channel, lane);
        let follows = session.follows(channel, lane);
        let scale = (scale, value, initial);
        self.turner_that(follows, id, name, scale, locked, move |session, value| {
            session.turn_lane(channel, lane, value, |session| {
                session.turn_control(channel, lane, value);
            });
        })
    }

    /// The lanes that took over, each with a button to return to it
    pub(super) fn returns(
        &self,
        key: usize,
        channel: Channel,
        lanes: &[&'static str],
        cx: &App,
    ) -> Vec<AnyElement> {
        let session = self.session.read(cx);
        let taken = lanes.iter().enumerate().filter(|(_, lane)| {
            session.follows(channel, lane) != Follows::Nothing && session.is_bypassed(channel, lane)
        });
        taken
            .filter_map(|(place, lane)| {
                let owner = session.lane_owner(channel)?;
                let words = format!("Back to {} automation", owner.plain_name(lane));
                let lane = *lane;
                // Lanes of the filter count on after those of the strip.
                let id = match lane {
                    "volume" | "pan" => ("return-mix", key * 2 + place),
                    "lowCut" => ("return-tone", key),
                    _ => ("return-filter", key * 2 + place),
                };
                let button = press(id, words.clone(), words.clone(), None, false, self.colors)
                    .h(px(RETURN))
                    .px(px(4.0))
                    .text_size(px(11.0))
                    .line_height(px(13.0))
                    .text_center()
                    .on_click(self.step(move |session| session.bypass(channel, lane, false)))
                    .child(words);
                Some(button.into_any_element())
            })
            .collect()
    }

    fn turner_that(
        &self,
        follows: Follows,
        id: ElementId,
        name: String,
        (scale, value, initial): (&'static Knob, f64, f64),
        locked: bool,
        turn: impl Fn(&mut Session, f64) + 'static,
    ) -> Div {
        let (session, settled) = (self.session.clone(), self.session.clone());
        let value = Value {
            id,
            name,
            text: scale.text(value),
            value: scale.place(value),
            min: scale.min(),
            step: scale.step,
            initial: scale.place(initial),
            pull: None,
            disabled: locked,
            follows,
            change: Rc::new(move |place, _, cx| {
                session.update(cx, |session, cx| {
                    turn(session, scale.value(place));
                    cx.notify();
                });
            }),
            done: Rc::new(move |cx| super::settle(&settled, cx)),
        };
        knob(value, scale.label, self.drags, self.colors)
    }

    pub(super) fn menu_button(
        &self,
        id: impl Into<ElementId>,
        name: String,
        current: SharedString,
        width: f32,
    ) -> Choice {
        Choice::new(id, name, current, width, Paint::plain(self.colors))
    }

    /// A menu with words to choose from
    pub(super) fn choice(
        &self,
        id: impl Into<ElementId>,
        name: String,
        (options, at): (Vec<SharedString>, usize),
        width: f32,
        locked: bool,
        choose: impl Fn(&mut Session, usize) + 'static,
    ) -> AnyElement {
        let choice = self.menu_button(id, name, options[at].clone(), width);
        if locked {
            return choice.opacity(0.45).into_any_element();
        }
        let (session, choose) = (self.session.clone(), Rc::new(choose));
        choice
            .dropdown_menu(move |menu, _, _| {
                options
                    .iter()
                    .enumerate()
                    .fold(menu, |menu, (place, name)| {
                        let (session, choose) = (session.clone(), choose.clone());
                        menu.item(
                            PopupMenuItem::new(name.clone())
                                .checked(place == at)
                                .on_click(move |_, _, cx| {
                                    session.update(cx, |session, cx| {
                                        choose(session, place);
                                        session.settle();
                                        cx.notify();
                                    });
                                }),
                        )
                    })
            })
            .into_any_element()
    }

    /// The loudness of the output and the work of its limiter, on the strip of the master
    pub(super) fn readings(&self, cx: &App) -> impl IntoElement + use<> {
        let reading = self.session.read(cx).reading();
        let quiet = rgb(self.colors.quiet);
        let number = |id: &'static str, name: &'static str, tip: &'static str, text: String| {
            div()
                .id(id)
                .role(Role::Label)
                .aria_label(format!("{name}: {text}"))
                .test_support()
                .tooltip(move |window, cx| {
                    gpui_kit::component::tooltip::Tooltip::new(tip).build(window, cx)
                })
                .flex()
                .flex_col()
                .items_center()
                .child(
                    div()
                        .text_size(px(10.0))
                        .line_height(px(13.0))
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(quiet)
                        .child(name.to_uppercase()),
                )
                .child(
                    div()
                        .text_size(px(13.0))
                        .line_height(px(17.0))
                        .font_weight(FontWeight::MEDIUM)
                        .child(text),
                )
        };
        let level =
            |value: Option<f64>, unit: &str| controls::level(value.unwrap_or(f64::NAN), unit, 1);
        div()
            .h(px(92.0))
            .flex()
            .flex_col()
            .justify_center()
            .gap(px(6.0))
            .child(number(
                "loudness",
                "Loudness",
                "Loudness of the last 3 seconds of the output (short-term, ITU-R BS.1770)",
                level(reading.map(|x| x.short_term), "LUFS"),
            ))
            .child(number(
                "limiter",
                "Limiter",
                "The most that the limiter turned the output down in the last second",
                level(reading.map(|x| x.reduction), "dB"),
            ))
    }
}

#[cfg(test)]
mod tests {
    use super::columns;

    #[test]
    fn cards_take_the_room_that_there_is() {
        assert_eq!(columns(1420.0, 200.0, 6), 6);
        assert_eq!(columns(940.0, 200.0, 6), 4);
        assert_eq!(columns(940.0, 360.0, 6), 2);
        assert_eq!(columns(100.0, 360.0, 6), 1);
    }
}
