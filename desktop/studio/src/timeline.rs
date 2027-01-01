//! The song in lanes, with its ruler, the pins of the loop and the names of the tracks. It is drawn
//! again only when the song or the view changes, not while the play marker moves.

mod curve;
mod lane;
mod rows;

use crate::colors::{AMBER, Colors, track_color};
use crate::controls::Drags;
use crate::session::{Boundary, Channel, Session};
use crate::songs::Picture;
use crate::view::{View, last};
use curve::{Draft, Selected};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use rows::Row;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// The width of the names
pub const NAMES: f32 = 260.0;
pub const ROW: f32 = 49.0;
/// The sections above, and the bars with the pins below
pub const BAND: f32 = 24.0;
pub const RULER: f32 = BAND * 2.0;
const PIN: f32 = 18.0;
/// A press that moves less than this is a click.
const STILL: f32 = 5.0;

pub struct Timeline {
    session: Entity<Session>,
    drags: Drags,
    focus: FocusHandle,
    pub colors: &'static Colors,
    pub view: View,
    /// The song that the view belongs to
    song: Option<u64>,
    rows: Vec<Row>,
    /// Tracks and groups whose lane is shown
    expanded: HashSet<String>,
    /// Groups whose tracks are out of the way
    folded: HashSet<String>,
    /// A point of a lane that is dragged
    draft: Option<Draft>,
    /// The point that was added, tapped or moved last
    selected: Option<Selected>,
}

/// A line of text on a canvas
fn write(
    text: String,
    at: Point<Pixels>,
    (size, weight): (f32, FontWeight),
    color: u32,
    window: &mut Window,
    cx: &mut App,
) -> Pixels {
    let mut font = window.text_style().font();
    font.weight = weight;
    let run = TextRun {
        len: text.len(),
        font,
        color: rgb(color).into(),
        background_color: None,
        underline: None,
        strikethrough: None,
    };
    let line = window
        .text_system()
        .shape_line(text.into(), px(size), &[run], None);
    // A letter that cannot be drawn is no reason to stop.
    let _ = line.paint(at, px(size * 1.3), TextAlign::Left, None, window, cx);
    line.width
}

impl Timeline {
    pub fn new(
        session: Entity<Session>,
        drags: Drags,
        colors: &'static Colors,
        cx: &mut Context<Self>,
    ) -> Self {
        cx.observe(&session, |this: &mut Self, session, cx| {
            this.follow(session.read(cx));
            cx.notify();
        })
        .detach();
        let mut this = Self {
            drags,
            focus: cx.focus_handle(),
            colors,
            view: View::of(0, 0.0),
            song: None,
            rows: Vec::new(),
            expanded: HashSet::new(),
            folded: HashSet::new(),
            draft: None,
            selected: None,
            session: session.clone(),
        };
        this.follow(session.read(cx));
        this
    }

    /// Show the start of a song that was opened, and find the places of its rows. The window calls
    /// this before it draws too, because it can draw a new song before the session's observers run.
    pub fn follow(&mut self, session: &Session) {
        if self.song != session.open() {
            self.song = session.open();
            self.expanded.clear();
            self.folded.clear();
            (self.draft, self.selected) = (None, None);
            if let Some(song) = session.song() {
                let (width, height) = (self.view.width, self.view.height);
                self.view = View::of(song.picture.bars, 0.0);
                self.view.resize(width, height);
            }
        }
        self.arrange(session);
    }

    /// Find the places of the rows.
    fn arrange(&mut self, session: &Session) {
        self.rows = rows::rows(session, &self.expanded, &self.folded);
        self.view.content = self.rows.last().map_or(0.0, Row::bottom);
        self.view.resize(self.view.width, self.view.height);
    }

    /// Fold or unfold something of a track or a group by its ID.
    fn toggle(&mut self, id: &str, folds: bool, cx: &mut Context<Self>) {
        let set = if folds {
            &mut self.folded
        } else {
            &mut self.expanded
        };
        if !set.remove(id) {
            set.insert(id.into());
        }
        self.arrange(self.session.clone().read(cx));
        cx.notify();
    }

    /// The lanes whose knobs are shown
    pub fn lanes_shown(&self, session: &Session) -> Vec<(Channel, String)> {
        let rows = self.rows.iter().filter(|row| row.lane);
        rows.map(|row| (row.channel, session.lane_shown(row.channel)))
            .collect()
    }

    /// The rows that can be seen
    fn in_view(&self) -> impl Iterator<Item = &Row> {
        let (top, bottom) = (self.view.top, self.view.top + self.view.height);
        self.rows
            .iter()
            .filter(move |row| row.bottom() >= top && row.top <= bottom)
    }

    pub fn change(&mut self, change: impl FnOnce(&mut View), cx: &mut Context<Self>) {
        let before = self.view;
        change(&mut self.view);
        if self.view != before {
            cx.notify();
        }
    }

    /// Scroll by dragging the lanes or the ruler.
    fn pan(&self, from: Point<Pixels>, cx: &mut Context<Self>) {
        let (this, View { left, top, .. }) = (cx.entity().downgrade(), self.view);
        self.drags.start(move |at, _, cx| {
            let (x, y) = (f32::from(from.x - at.x), f32::from(from.y - at.y));
            let _ = this.update(cx, |this, cx| {
                this.change(
                    |view| view.scroll(left + x - view.left, top + y - view.top),
                    cx,
                );
            });
        });
    }

    fn pin(
        &self,
        (edge, name, letter): (Boundary, &'static str, &'static str),
        bar: u32,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let (colors, view) = (self.colors, self.view);
        let (session, drags) = (self.session.clone(), self.drags.clone());
        let keys = session.clone();
        let line = match edge {
            Boundary::Start => (bar - 1) as f32 * view.bar_width,
            Boundary::End => bar as f32 * view.bar_width - PIN,
        };
        let this = cx.entity().downgrade();
        let focus = rgb(colors.focus);
        div()
            .id(name)
            .role(Role::Slider)
            .aria_label(name)
            .aria_value(format!("Bar {bar}"))
            .aria_numeric_value(f64::from(bar))
            .test_support()
            .tab_index(0)
            .absolute()
            .left(px(line - view.left))
            .top(px(BAND))
            .w(px(PIN))
            .h(px(BAND))
            .flex()
            .items_center()
            .justify_center()
            .bg(rgb(AMBER))
            .text_color(rgb(0x000000))
            .text_size(px(13.0))
            .font_weight(FontWeight::BOLD)
            .cursor(CursorStyle::ResizeLeftRight)
            .focus_visible(move |style| style.border_2().border_color(focus))
            .on_mouse_down(MouseButton::Left, move |_, _, cx| {
                cx.stop_propagation();
                let (this, session) = (this.clone(), session.clone());
                drags.start(move |at, _, cx| {
                    let Ok(view) = this.read_with(cx, |this, _| this.view) else {
                        return;
                    };
                    let column = (f32::from(at.x) - lanes_left() + view.left) / view.bar_width;
                    // The pin of the end stands in front of its bar line.
                    let bar = match edge {
                        Boundary::Start => column.floor() + 1.0,
                        Boundary::End => column.ceil(),
                    };
                    session.update(cx, |session, cx| {
                        session.set_loop(edge, bar.max(0.0) as u32);
                        cx.notify();
                    });
                });
            })
            .on_key_down(move |event, _, cx| {
                let next = match event.keystroke.key.as_str() {
                    "left" => bar.saturating_sub(1),
                    "right" => bar + 1,
                    _ => return,
                };
                cx.stop_propagation();
                keys.update(cx, |session, cx| {
                    session.set_loop(edge, next);
                    cx.notify();
                });
            })
            .child(letter)
    }

    fn ruler(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let session = self.session.read(cx);
        let song = session.song()?;
        let (view, colors) = (self.view, self.colors);
        let (picture, loop_bars) = (song.picture.clone(), song.loop_bars);
        let sections: Vec<(String, f32, f32)> = song
            .project
            .sections
            .iter()
            .map(|section| {
                let place = |tick: u32| tick as f32 / picture.bar as f32 * view.bar_width;
                (
                    section.label.clone(),
                    place(section.start_tick) - view.left,
                    place(section.duration_ticks),
                )
            })
            .filter(|(_, left, width)| *left < view.width && left + width > 0.0)
            .collect();
        let end = picture.end;
        let (bar, duration) = (picture.bar, picture.duration);
        let pins = [
            self.pin((Boundary::Start, "Loop start", "L"), loop_bars.0, cx)
                .into_any_element(),
            self.pin((Boundary::End, "Loop end", "R"), loop_bars.1, cx)
                .into_any_element(),
        ];
        Some(
            div()
                .id("ruler")
                .test_support()
                .absolute()
                .top_0()
                .left(px(NAMES))
                .right_0()
                .h(px(RULER))
                .overflow_hidden()
                .bg(rgb(colors.ruler))
                .border_b_1()
                .border_color(rgb(colors.line))
                .cursor(CursorStyle::PointingHand)
                .on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, event: &MouseDownEvent, _, cx| {
                        this.pan(event.position, cx);
                    }),
                )
                .on_click(cx.listener(move |this, event: &ClickEvent, _, cx| {
                    let ClickEvent::Mouse(click) = event else {
                        return;
                    };
                    let way = click.up.position - click.down.position;
                    if way.x.abs() > px(STILL) {
                        return;
                    }
                    let x = f32::from(click.up.position.x) - lanes_left();
                    let tick = this.view.tick(x, bar, duration);
                    this.session.update(cx, |session, cx| {
                        session.seek(tick);
                        cx.notify();
                    });
                }))
                .child(
                    canvas(
                        |_, _, _| (),
                        move |bounds, (), window, cx| {
                            bars(bounds, (view, loop_bars, end), colors, window, cx);
                        },
                    )
                    .absolute()
                    .size_full(),
                )
                .children(sections.into_iter().map(|(label, left, width)| {
                    div()
                        .absolute()
                        .left(px(left))
                        .w(px(width))
                        .h(px(BAND))
                        .flex()
                        .border_b_2()
                        .border_color(rgb(colors.ink))
                        .child(
                            div()
                                .max_w_full()
                                .overflow_hidden()
                                .whitespace_nowrap()
                                .text_ellipsis()
                                .px(px(8.0))
                                .bg(rgb(colors.ink))
                                .text_color(rgb(colors.surface))
                                .text_size(px(12.0))
                                .line_height(px(BAND - 2.0))
                                .font_weight(FontWeight::BOLD)
                                .child(label),
                        )
                }))
                .children(pins)
                .child(
                    // The end cannot be moved until songs can be edited.
                    div()
                        .absolute()
                        .left(px(end as f32 * view.bar_width - view.left))
                        .top(px(BAND))
                        .w(px(PIN))
                        .h(px(BAND))
                        .flex()
                        .items_center()
                        .justify_center()
                        .bg(rgb(colors.ink))
                        .text_color(rgb(colors.surface))
                        .text_size(px(13.0))
                        .font_weight(FontWeight::BOLD)
                        .child("E"),
                ),
        )
    }

    fn lanes(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let curves: Vec<_> = self
            .in_view()
            .filter(|row| row.lane)
            .filter_map(|row| Some(self.curve(row, cx)?.into_any_element()))
            .collect();
        let song = self.session.read(cx).song()?;
        let (view, colors) = (self.view, self.colors);
        let picture: Arc<Picture> = song.picture.clone();
        let tops: HashMap<usize, f32> = self
            .in_view()
            .filter_map(|row| match row.channel {
                Channel::Track(index) => Some((index, row.top)),
                _ => None,
            })
            .collect();
        let place = |tick: u32| tick as f32 / picture.bar as f32 * view.bar_width - view.left;
        let mut clips = Vec::new();
        for (index, clip) in picture.clips.iter().enumerate() {
            let (left, right) = (place(clip.start), place(clip.end));
            let Some(top) = tops.get(&clip.track) else {
                continue;
            };
            if right < 0.0 || left > view.width {
                continue;
            }
            let track = &song.project.tracks[clip.track];
            let color = track_color(track.color, clip.track, clip.shade);
            let bars = (clip.start / picture.bar + 1, clip.end.div_ceil(picture.bar));
            let notes = picture.clone();
            clips.push(
                div()
                    .id(("clip", index))
                    .role(Role::Cell)
                    .aria_label(format!(
                        "{} of {}, bars {} to {}",
                        clip.about, track.name, bars.0, bars.1
                    ))
                    .test_support()
                    .absolute()
                    .left(px(left))
                    .top(px(top - view.top + 2.0))
                    .w(px((right - left).max(2.0)))
                    .h(px(ROW - 5.0))
                    .border_1()
                    .border_color(rgb(0x6e6e69))
                    .bg(color)
                    .child(
                        canvas(
                            |_, _, _| (),
                            move |bounds, (), window, cx| {
                                art(bounds, &notes, index, color, window, cx);
                            },
                        )
                        .size_full(),
                    ),
            );
        }
        let groups = self.in_view().filter_map(|row| match row.channel {
            Channel::Group(index) => Some(self.members(index, row.top, song)),
            _ => None,
        });
        let groups: Vec<_> = groups.collect();
        let edges: Vec<f32> = self.in_view().flat_map(Row::edges).collect();
        let grid = canvas(
            |_, _, _| (),
            move |bounds, (), window, _| {
                let (first, last) = view.shown();
                for bar in first as u32..=last.ceil() as u32 {
                    let x = bounds.left() + px(bar as f32 * view.bar_width - view.left - 1.0);
                    window.paint_quad(fill(
                        Bounds::new(point(x, bounds.top()), size(px(1.0), bounds.size.height)),
                        rgb(colors.grid),
                    ));
                }
                for edge in &edges {
                    let y = bounds.top() + px(edge - view.top - 1.0);
                    window.paint_quad(fill(
                        Bounds::new(point(bounds.left(), y), size(bounds.size.width, px(1.0))),
                        rgb(colors.line),
                    ));
                }
            },
        );
        Some(
            div()
                .id("lanes")
                .test_support()
                .absolute()
                .top(px(RULER))
                .left(px(NAMES))
                .right_0()
                .bottom_0()
                .overflow_hidden()
                .bg(rgb(colors.inset))
                .cursor(CursorStyle::OpenHand)
                .on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, event: &MouseDownEvent, _, cx| {
                        this.pan(event.position, cx);
                    }),
                )
                .child(grid.absolute().size_full())
                .children(groups)
                .children(clips)
                .children(curves),
        )
    }

    fn names(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        self.session.read(cx).song()?;
        let colors = self.colors;
        let mut rows = Vec::new();
        for row in self.in_view() {
            rows.extend(self.name(row, cx));
            if row.lane {
                rows.extend(self.lane_controls(row, cx));
            }
        }
        Some(
            div()
                .absolute()
                .top(px(RULER))
                .left_0()
                .bottom_0()
                .w(px(NAMES))
                .overflow_hidden()
                .border_r_1()
                .border_color(rgb(colors.control))
                .bg(rgb(colors.surface))
                .children(rows),
        )
    }

    /// Keys of the timeline itself, which has the focus after Tab
    fn key(&mut self, event: &KeyDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        let bar = self.view.bar_width;
        match event.keystroke.key.as_str() {
            _ if event.keystroke.modifiers.platform || event.keystroke.modifiers.control => return,
            "left" => self.change(|view| view.scroll(-bar, 0.0), cx),
            "right" => self.change(|view| view.scroll(bar, 0.0), cx),
            "up" => self.change(|view| view.scroll(0.0, -ROW), cx),
            "down" => self.change(|view| view.scroll(0.0, ROW), cx),
            "home" => self.change(|view| view.scroll(f32::MIN, 0.0), cx),
            "end" => self.change(|view| view.scroll(f32::MAX, 0.0), cx),
            "+" | "=" => self.change(|view| view.zoom(2.0), cx),
            "-" => self.change(|view| view.zoom(0.5), cx),
            _ => return,
        }
        cx.stop_propagation();
    }
}

/// Where the lanes begin in the window, behind its margin and the edge of the box
pub fn lanes_left() -> f32 {
    crate::workspace::MARGIN + crate::workspace::EDGE + NAMES
}

/// The bars of the ruler with their numbers
fn bars(
    bounds: Bounds<Pixels>,
    (view, loop_bars, end): (View, (u32, u32), u32),
    colors: &Colors,
    window: &mut Window,
    cx: &mut App,
) {
    // Narrow bars leave out numbers so that the others have room.
    let every = [1, 2, 4, 8]
        .into_iter()
        .find(|every| *every as f32 * view.bar_width >= 32.0)
        .unwrap_or(8);
    let (first, last) = view.shown();
    let wide = px(view.bar_width);
    // First the plates, because a number may be wider than its bar
    for bar in first as u32..=last.ceil() as u32 {
        let x = bounds.left() + px(bar as f32 * view.bar_width - view.left);
        let mut paint = |y: f32, left: Pixels, width: Pixels, height: f32, color: u32| {
            window.paint_quad(fill(
                Bounds::new(point(left, bounds.top() + px(y)), size(width, px(height))),
                rgb(color),
            ));
        };
        if bar >= end {
            paint(0.0, x, wide, RULER, colors.page);
        } else if (loop_bars.0..=loop_bars.1).contains(&(bar + 1)) {
            paint(BAND, x, wide, BAND, colors.band);
        }
        paint(BAND, x + wide - px(1.0), px(1.0), BAND, colors.line);
    }
    for bar in (first as u32 / every * every..=last.ceil() as u32).step_by(every as usize) {
        let inside = (loop_bars.0..=loop_bars.1).contains(&(bar + 1));
        let pin = bar + 1 == loop_bars.0 || bar == end;
        let x = bar as f32 * view.bar_width - view.left + if pin { PIN + 4.0 } else { 5.0 };
        write(
            (bar + 1).to_string(),
            bounds.origin + point(px(x), px(BAND + 3.0)),
            (13.0, FontWeight::NORMAL),
            if inside { colors.ink } else { colors.quiet },
            window,
            cx,
        );
    }
}

/// The number of a pattern and its notes, or the name of a recording
fn art(
    bounds: Bounds<Pixels>,
    picture: &Picture,
    clip: usize,
    color: Hsla,
    window: &mut Window,
    cx: &mut App,
) {
    let clip = &picture.clips[clip];
    let inner = Bounds::new(
        bounds.origin + point(px(4.0), px(4.0)),
        size(bounds.size.width - px(8.0), bounds.size.height - px(8.0)),
    );
    if inner.size.width <= px(2.0) {
        return;
    }
    let mask = Some(ContentMask { bounds: inner });
    window.with_content_mask(mask, |window| {
        for dash in &clip.notes {
            let origin = point(
                inner.left() + inner.size.width * dash.left,
                inner.top() + inner.size.height * dash.top,
            );
            let width = (inner.size.width * dash.width).max(px(2.0));
            window.paint_quad(fill(
                Bounds::new(origin, size(width, px(3.0))),
                rgb(0x000000),
            ));
        }
        let name = clip.name.clone();
        // The plate keeps the number apart from the notes.
        let plate = size(px(name.chars().count() as f32 * 7.0 + 6.0), px(13.0));
        let at = inner.origin + point(px(1.0), px(0.0));
        window.paint_quad(fill(Bounds::new(at, plate), color));
        write(
            name,
            at + point(px(3.0), px(-1.0)),
            (11.0, FontWeight::BOLD),
            0x000000,
            window,
            cx,
        );
    });
}

/// Where the play marker goes with a key, from `client/play-marker.tsx`
pub fn marker_key(
    key: &str,
    shift: bool,
    from: f64,
    step: u32,
    bar: u32,
    duration: u32,
) -> Option<u32> {
    let from = i64::from(from as u32 / step * step);
    let (step, bar) = (i64::from(step), i64::from(bar));
    let jump = if shift { bar } else { step };
    let to = match key {
        "left" => from - jump,
        "right" => from + jump,
        "pageup" => from - bar,
        "pagedown" => from + bar,
        "home" => 0,
        "end" => i64::from(duration),
        _ => return None,
    };
    Some((to.max(0) as u32).min(last(step as u32, duration)))
}

impl Focusable for Timeline {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for Timeline {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = self.colors;
        let focus = rgb(colors.focus);
        let shown = self.focus.is_focused(window) && window.last_input_was_keyboard();
        div()
            .id("timeline")
            .role(Role::Group)
            .aria_label("Arrangement timeline")
            .test_support()
            .track_focus(&self.focus)
            .tab_index(0)
            .relative()
            .size_full()
            .overflow_hidden()
            .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
            .on_key_down(cx.listener(Self::key))
            .on_scroll(cx.listener(|this, event: &ScrollEvent, _, cx| {
                let by = event.delta.pixel_delta(px(16.0));
                let (x, y) = (f32::from(by.x), f32::from(by.y));
                if event.modifiers.control || event.modifiers.platform {
                    let at = f32::from(event.position.x) - lanes_left();
                    let factor = (y.clamp(-50.0, 50.0) / 100.0).exp();
                    this.change(|view| view.zoom_at(factor, at), cx);
                } else {
                    let before = this.view;
                    this.change(|view| view.scroll(-x, -y), cx);
                    if this.view == before {
                        // Nothing more to see here, so the page scrolls.
                        return;
                    }
                }
                cx.stop_propagation();
            }))
            .on_pinch(cx.listener(|this, event: &PinchEvent, _, cx| {
                let at = f32::from(event.position.x) - lanes_left();
                this.change(|view| view.zoom_at(1.0 + event.delta, at), cx);
            }))
            .children(self.lanes(cx))
            .children(self.ruler(cx))
            .children(self.names(cx))
            .child(
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .w(px(NAMES))
                    .h(px(RULER))
                    .px(px(10.0))
                    .flex()
                    .items_center()
                    .border_r_1()
                    .border_b_1()
                    .border_color(rgb(colors.control))
                    .bg(rgb(colors.ruler))
                    .text_size(px(11.0))
                    .font_weight(FontWeight::MEDIUM)
                    .child("TRACK"),
            )
            .when(shown, |this| {
                this.child(div().absolute().size_full().border_2().border_color(focus))
            })
    }
}
