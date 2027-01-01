//! The names of the tracks and groups, and the controls of a lane below them

use super::rows::{LANE, Row};
use super::{NAMES, ROW, Timeline};
use crate::colors::track_color;
use crate::controls::{RECORD, Value, icon, knob, lit_button, settled_press};
use crate::mixer::settle;
use crate::rack::{Choice, Paint};
use crate::session::{Channel, Mode, Session};
use crate::songs::{Song, instrument};
use gpui_kit::component::menu::{DropdownMenu, PopupMenuItem};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::rc::Rc;

/// Around the controls of a lane
const INSET: f32 = 9.0;
const PLATE: f32 = 9.0;

/// Two lines between three points, which are filled where there is automation
fn curve_icon(color: Hsla, filled: bool) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, (), window, _| {
            // In the units of the icon of the web version, 24 by 18
            let unit = f32::from(bounds.size.width) / 24.0;
            let at = |x: f32, y: f32| bounds.origin + point(px(x * unit), px(y * unit));
            let mut lines = PathBuilder::stroke(px(2.0 * unit));
            for (from, to) in [((5.0, 12.8), (10.0, 6.2)), ((13.8, 5.6), (18.4, 10.4))] {
                lines.move_to(at(from.0, from.1));
                lines.line_to(at(to.0, to.1));
            }
            if let Ok(path) = lines.build() {
                window.paint_path(path, color);
            }
            for (x, y) in [(3.5, 14.5), (12.0, 4.0), (20.0, 12.0)] {
                let radius = px(3.2 * unit);
                let corner = at(x, y) - point(radius, radius);
                let place = Bounds::new(corner, size(radius * 2.0, radius * 2.0));
                let dot = if filled { color } else { transparent_black() };
                window.paint_quad(quad(
                    place,
                    radius,
                    dot,
                    px(2.0 * unit),
                    color,
                    BorderStyle::Solid,
                ));
            }
        },
    )
    .w(px(22.0))
    .h(px(17.0))
}

fn act(session: &Entity<Session>, cx: &mut App, act: impl FnOnce(&mut Session)) {
    session.update(cx, |session, cx| {
        act(session);
        cx.notify();
    });
}

/// Tracks by their index, and groups behind them, as in the mixer
pub(super) fn key(channel: Channel, song: &Song) -> usize {
    match channel {
        Channel::Track(index) => index,
        Channel::Group(index) => song.project.tracks.len() + index,
        Channel::Master => usize::MAX,
    }
}

impl Timeline {
    /// The buttons that let a track record and show its lane
    fn actions(&self, row: &Row, cx: &Context<Self>) -> Option<impl IntoElement + use<>> {
        let (colors, session) = (self.colors, self.session.read(cx));
        let owner = session.owner(row.channel)?;
        let key = key(row.channel, session.song()?);
        let (name, id, locked) = (owner.name, owner.id.to_owned(), owner.locked);
        let (armed, count) = (
            session.is_armed(row.channel),
            session.lane_owner(row.channel)?.drawn(),
        );
        let channel = row.channel;
        let lane = row.lane;
        let arm_id = id.clone();
        let arm = lit_button(
            ("arm", key),
            format!("Arm automation recording for {name}"),
            "Arm recording",
            armed.then_some(RECORD),
            colors,
        )
        .aria_toggled(if armed {
            accesskit::Toggled::True
        } else {
            accesskit::Toggled::False
        })
        .when(locked, |this| this.opacity(0.45))
        .when(!locked, |this| {
            this.on_click(cx.listener(move |this, _, _, cx| {
                if !this.expanded.contains(&arm_id) {
                    this.toggle(&arm_id, false, cx);
                }
                act(&this.session, cx, |session| session.arm(channel));
            }))
        })
        .child(
            div()
                .size(px(12.0))
                .rounded_full()
                .border_2()
                .border_color(rgb(if armed { 0xffffff } else { colors.ink })),
        );
        let lanes = match count {
            1 => "1 lane".into(),
            _ => format!("{count} lanes"),
        };
        let (about, tip) = match count {
            0 => (
                format!("Add automation for {name}"),
                "Show track automation".into(),
            ),
            _ => (
                format!("Automation for {name}, {lanes}"),
                format!("Show track automation · {lanes}"),
            ),
        };
        let color = match (lane, armed) {
            (true, true) => 0xff8a80,
            (true, false) => colors.surface,
            (false, true) => RECORD,
            (false, false) if count > 0 => colors.focus,
            (false, false) => colors.ink,
        };
        let show = lit_button(
            ("automation", key),
            about,
            tip,
            lane.then_some(colors.ink),
            colors,
        )
        .aria_expanded(lane)
        .ml(px(-1.0))
        .px(px(4.0))
        .on_click(cx.listener(move |this, _, _, cx| this.toggle(&id, false, cx)))
        .child(curve_icon(rgb(color).into(), count > 0));
        Some(div().flex_none().flex().child(arm).child(show))
    }

    /// The name of a track or a group with its buttons
    pub(super) fn name(&self, row: &Row, cx: &Context<Self>) -> Option<AnyElement> {
        let (colors, session) = (self.colors, self.session.read(cx));
        let song = session.song()?;
        let armed = session.is_armed(row.channel);
        let words = |text: String| {
            div()
                .overflow_hidden()
                .whitespace_nowrap()
                .text_ellipsis()
                .child(text)
        };
        let (color, id, label, body) = match row.channel {
            Channel::Track(index) => {
                let track = &song.project.tracks[index];
                let missing = song.picture.missing.contains(&index);
                let sound = instrument(track);
                let about = if missing {
                    format!("{sound} · Not available yet")
                } else {
                    sound.into()
                };
                let label = format!("{}, {about}", track.name);
                let name = words(track.name.clone())
                    .text_size(px(14.0))
                    .font_weight(FontWeight::BOLD)
                    .when(missing, |this| this.text_color(rgb(colors.quiet)));
                let about = words(about)
                    .text_size(px(12.0))
                    .text_color(rgb(colors.quiet));
                let body = div().child(name).child(about).into_any_element();
                let color = track_color(track.color, index, 1);
                (color, ("track", index), label, body)
            }
            Channel::Group(index) => {
                let group = &song.project.groups[index];
                let members = song.project.tracks.iter();
                let members = members.filter(|x| x.group_id.as_ref() == Some(&group.id));
                let count = match members.count() {
                    1 => "1 track".into(),
                    count => format!("{count} tracks"),
                };
                let (open, id) = (!self.folded.contains(&group.id), group.id.clone());
                let turn = if open {
                    std::f32::consts::FRAC_PI_2
                } else {
                    0.0
                };
                let fold = settled_press(
                    ("fold-tracks", index),
                    format!("Tracks of {}", group.name),
                    colors,
                )
                .aria_expanded(open)
                .h(px(ROW - 1.0))
                .gap(px(6.0))
                .on_click(cx.listener(move |this, _, _, cx| this.toggle(&id, true, cx)))
                .child(
                    icon("chevron", rgb(colors.ink))
                        .with_transformation(Transformation::rotate(radians(turn))),
                )
                .child(
                    words(group.name.clone())
                        .text_size(px(14.0))
                        .font_weight(FontWeight::BOLD),
                )
                .child(
                    div()
                        .flex_none()
                        .text_size(px(12.0))
                        .text_color(rgb(colors.quiet))
                        .child(count.clone()),
                );
                let label = format!("{}, group of {count}", group.name);
                let ink = rgb(colors.ink).into();
                (ink, ("group", index), label, fold.into_any_element())
            }
            Channel::Master => return None,
        };
        let plate = if armed { rgb(RECORD).into() } else { color };
        let name = div()
            .id(id)
            .role(Role::RowHeader)
            .aria_label(label)
            .test_support()
            .absolute()
            .top(px(row.top - self.view.top))
            .w_full()
            .h(px(ROW))
            .pl(px(16.0))
            .pr(px(6.0))
            .flex()
            .items_center()
            .gap(px(6.0))
            .border_b_1()
            .border_color(rgb(colors.line))
            .child(
                div()
                    .absolute()
                    .left_0()
                    .top_0()
                    .h(px(ROW - 1.0))
                    .w(px(PLATE))
                    .border_r_1()
                    .border_color(rgba(0x14141459))
                    .bg(plate),
            )
            .child(div().flex_1().min_w_0().child(body))
            .children(self.actions(row, cx));
        Some(name.into_any_element())
    }

    /// What the lane below a track shows, its knob and its buttons
    pub(super) fn lane_controls(&self, row: &Row, cx: &Context<Self>) -> Option<AnyElement> {
        let (colors, session, channel) = (self.colors, self.session.read(cx), row.channel);
        let owner = session.owner(channel)?;
        let lanes = session.lane_owner(channel)?;
        let key = key(channel, session.song()?);
        let lane = session.lane_shown(channel);
        let (name, locked) = (owner.name, owner.locked);
        let points = lanes.points(&lane).len();
        let (armed, playing) = (session.is_armed(channel), session.mode() == Mode::Playing);
        let bypassed = points > 0 && session.is_bypassed(channel, &lane);

        let choice = Choice::new(
            ("lane", key),
            format!("Parameter of {name} automation"),
            lanes.menu_name(&lane),
            NAMES - 2.0 * INSET - 1.0,
            Paint::plain(colors),
        );
        let choice = if locked {
            choice.opacity(0.45).into_any_element()
        } else {
            let (choices, current, held) = (lanes.choices(), lane.clone(), self.session.clone());
            choice
                .dropdown_menu(move |menu, _, _| {
                    let mut group = None;
                    choices.iter().fold(menu.scrollable(true), |menu, choice| {
                        let (session, lane) = (held.clone(), choice.lane.clone());
                        let menu = if choice.group == group {
                            menu
                        } else {
                            group = choice.group;
                            menu.label(choice.group.unwrap_or_default())
                        };
                        let mark = if choice.drawn { " •" } else { "" };
                        menu.item(
                            PopupMenuItem::new(format!("{}{mark}", choice.name))
                                .checked(choice.lane == current)
                                .on_click(move |_, _, cx| {
                                    act(&session, cx, |session| {
                                        session.settle();
                                        session.show_lane(channel, &lane);
                                    });
                                }),
                        )
                    })
                })
                .into_any_element()
        };

        let steps = lanes.steps(&lane);
        let value = session.shown(channel, &lane);
        let initial = match lane.as_str() {
            "pan" => 0.5,
            "lowCut" => 0.0,
            // Two clicks leave the others where they are.
            _ => value,
        };
        let (turned, turning, settled) = (self.session.clone(), lane.clone(), self.session.clone());
        let turner = Value {
            id: ("lane-knob", key).into(),
            name: format!("{name} {}", lanes.menu_name(&lane)),
            text: lanes.text(&lane, value),
            value,
            min: 0.0,
            step: steps.map_or(0.01, |steps| 1.0 / f64::from(steps)),
            initial,
            pull: None,
            disabled: locked || (lane == "velocity" && !(armed && playing)),
            follows: session.follows(channel, &lane),
            change: Rc::new(move |position, _, cx| {
                act(&turned, cx, |session| {
                    session.turn_lane(channel, &turning, position, |session| {
                        session.turn_control(channel, &turning, position);
                    });
                });
            }),
            done: Rc::new(move |cx| settle(&settled, cx)),
        };

        let press = |id: &'static str, about: String, on: bool, idle: bool| {
            lit_button(
                (id, key),
                about.clone(),
                about,
                on.then_some(colors.ink),
                colors,
            )
            .text_size(px(13.0))
            .when(on, |this| this.text_color(rgb(colors.surface)))
            .when(idle, |this| this.opacity(0.45))
        };
        let change = |act_on: fn(&mut Session, Channel, &str)| {
            let (session, lane) = (self.session.clone(), lane.clone());
            move |_: &ClickEvent, _: &mut Window, cx: &mut App| {
                act(&session, cx, |session| act_on(session, channel, &lane));
            }
        };
        let bypass = press(
            "lane-bypass",
            format!("Bypass the lane of {name}"),
            bypassed,
            points == 0,
        )
        .aria_toggled(if bypassed {
            accesskit::Toggled::True
        } else {
            accesskit::Toggled::False
        })
        .when(points > 0, |this| {
            this.on_click(change(|session, channel, lane| {
                let on = session.is_bypassed(channel, lane);
                session.bypass(channel, lane, !on);
            }))
        })
        .child("Bypass");
        let idle = locked || points == 0;
        let clear = press(
            "lane-clear",
            format!("Clear the lane of {name}"),
            false,
            idle,
        )
        .when(!idle, |this| {
            this.on_click(change(|session, channel, lane| {
                session.set_lane(channel, lane, &[]);
            }))
        })
        .child("Clear lane");

        let mut status = match (armed, playing) {
            (true, true) => "Hold and turn the knob to record.".into(),
            (true, false) => "Start playback to record.".into(),
            (false, _) => {
                let word = if points == 1 { "point" } else { "points" };
                format!("{points} {word} · Turn on Rec to record")
            }
        };
        if lanes.is_filter(&lane) && owner.filter.is_some_and(|filter| !filter.enabled) {
            status += " · Filter bypassed";
        }
        if lane == "lowCut" && owner.tone.is_some_and(|tone| tone.bypass) {
            status += " · Tone bypassed";
        }
        let controls = div()
            .id(("lane-controls", key))
            .role(Role::Group)
            .aria_label(format!("{name} automation"))
            .test_support()
            .absolute()
            .top(px(row.top + ROW - self.view.top))
            .w_full()
            .h(px(LANE))
            .px(px(INSET))
            .pt(px(5.0))
            .flex()
            .flex_col()
            .border_b_1()
            .border_color(rgb(colors.line))
            .text_size(px(13.0))
            .line_height(px(18.0))
            .child("Parameter")
            .child(div().mt(px(2.0)).child(choice))
            .child(
                div()
                    .h(px(104.0))
                    .pt(px(13.0))
                    .flex()
                    .gap(px(8.0))
                    .child(div().w(px(60.0)).flex_none().child(knob(
                        turner,
                        lanes.knob_name(&lane),
                        &self.drags,
                        colors,
                    )))
                    .child(
                        div()
                            .pt(px(18.0))
                            .flex()
                            .gap(px(8.0))
                            .child(bypass)
                            .child(clear),
                    ),
            )
            .child(
                div()
                    .text_size(px(12.0))
                    .text_color(rgb(colors.quiet))
                    .overflow_hidden()
                    .whitespace_nowrap()
                    .text_ellipsis()
                    .child(status),
            );
        Some(controls.into_any_element())
    }

    /// Where the tracks of a group play, each in a stripe of its own
    pub(super) fn members(&self, index: usize, top: f32, song: &Song) -> impl IntoElement + use<> {
        let (view, picture) = (self.view, song.picture.clone());
        let id = &song.project.groups[index].id;
        let tracks = song.project.tracks.iter().enumerate();
        let tracks: Vec<_> = tracks
            .filter(|(_, track)| track.group_id.as_ref() == Some(id))
            .map(|(at, track)| (at, track_color(track.color, at, 1)))
            .collect();
        canvas(
            |_, _, _| (),
            move |bounds, (), window, _| {
                let high = bounds.size.height / tracks.len().max(1) as f32;
                let place = |tick: u32| {
                    px(tick as f32 / picture.bar as f32 * view.bar_width - view.left)
                        .clamp(px(0.0), bounds.size.width)
                };
                for clip in &picture.clips {
                    let Some(at) = tracks.iter().position(|(track, _)| *track == clip.track) else {
                        continue;
                    };
                    let (left, right) = (place(clip.start), place(clip.end));
                    let corner = bounds.origin + point(left, high * at as f32);
                    let stripe = Bounds::new(corner, size(right - left, high));
                    window.paint_quad(fill(stripe, tracks[at].1));
                }
            },
        )
        .absolute()
        .left_0()
        .right_0()
        .top(px(top - view.top))
        .h(px(ROW - 1.0))
    }
}
