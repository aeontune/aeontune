//! The curve of a lane. Click an empty place to add a point, drag a point to move it and click it
//! twice to remove it. The selected point can hold its value until the next one. The rules are
//! those of `client/automation-curve.tsx`.

use super::lane::key;
use super::rows::{LANE, Row};
use super::{ROW, STILL, Timeline, lanes_left};
use crate::controls::lit_button;
use crate::session::{Channel, Session};
use crate::view::View;
use aeon_project::{Point as Dot, holds_at, move_point, put_point};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::cell::Cell;
use std::rc::Rc;

/// Space above and below the curve, where a handle at either limit still fits
const EDGE: f32 = 14.0;
/// A drag starts after this distance. A sideways move below it keeps the position.
const SLOP: f32 = 4.0;
/// Of a handle, which is larger than what is drawn of it
const HANDLE: f32 = 24.0;
/// The least space between two lines of the grid
const LEAST: f32 = 12.0;
const HIGH: f32 = LANE - 1.0 - 2.0 * EDGE;

/// On the black plates of the curve, which are the same in both modes
const PAPER: u32 = 0xf2f2ec;

/// A point that is dragged
#[derive(Clone)]
pub struct Draft {
    channel: Channel,
    lane: String,
    index: usize,
    from: Point<Pixels>,
    /// The lane when the drag began. Another change of it cancels the drag.
    before: Rc<[Dot]>,
    next: Option<Vec<Dot>>,
}

/// The point of a lane that the keys and Hold are for
#[derive(Clone, PartialEq)]
pub struct Selected {
    channel: Channel,
    lane: String,
    tick: u32,
    /// Whether it was clicked, so that the second click removes it
    clicked: bool,
}

/// The nearest value that a point can have, on a scale of so many steps from 0 to 1
fn nearest(value: f64, steps: u32) -> f64 {
    let steps = f64::from(steps);
    (value.clamp(0.0, 1.0) * steps).round() / steps
}

/// A place in the song: bar, beat and the ticks behind it
fn place_name(tick: u32, ppq: u32) -> String {
    let (bar, beat, rest) = (tick / (ppq * 4) + 1, tick / ppq % 4 + 1, tick % ppq);
    match rest {
        0 => format!("{bar}.{beat}"),
        _ => format!("{bar}.{beat}+{rest}"),
    }
}

/// What a lane is made of while it is drawn and changed
#[derive(Clone)]
struct Lane {
    channel: Channel,
    name: String,
    points: Rc<[Dot]>,
    steps: Option<u32>,
    /// Ticks of a sixteenth note and of the song
    grid: u32,
    duration: u32,
}

impl Lane {
    fn round(&self, value: f64) -> f64 {
        nearest(value, self.steps.unwrap_or(100))
    }

    /// The points after a place of the curve was clicked, and the tick of the new one
    fn added(&self, tick: f32, value: f64) -> Option<(Vec<Dot>, u32)> {
        if tick < 0.0 || tick >= self.duration as f32 {
            return None;
        }
        let steps = (tick / self.grid as f32).round() as u32;
        let tick = (steps * self.grid).min(self.duration - 1);
        let point = Dot {
            tick,
            value: self.round(value),
            // A point among held values holds too, so that a step is added to steps.
            hold: holds_at(&self.points, f64::from(tick)),
        };
        Some((put_point(&self.points, point), tick))
    }

    /// The points while one is dragged by so many pixels
    fn dragged(&self, index: usize, by: (f32, f32), ticks_per_pixel: f32) -> Vec<Dot> {
        let point = self.points[index];
        let tick = if by.0.abs() < SLOP {
            i64::from(point.tick)
        } else {
            let grid = self.grid as f32;
            let to = point.tick as f32 + by.0 * ticks_per_pixel;
            (to / grid).round() as i64 * i64::from(self.grid)
        };
        let value = self.round(point.value - f64::from(by.1 / HIGH));
        move_point(&self.points, index, (tick, value), self.duration)
    }

    /// The points after a key, and the tick of the point that the key was for
    fn keyed(&self, index: usize, key: &str) -> Option<(Vec<Dot>, u32)> {
        let Dot { tick, value, .. } = self.points[index];
        let (step, grid) = (1.0 / f64::from(self.steps.unwrap_or(100)), self.grid);
        let to = match key {
            "left" => (i64::from(tick.div_ceil(grid)) - 1) * i64::from(grid),
            "right" => i64::from((tick / grid + 1) * grid),
            _ => i64::from(tick),
        };
        let value = match key {
            "up" => self.round(value + step),
            "down" => self.round(value - step),
            _ => value,
        };
        match key {
            "delete" | "backspace" => Some((self.without(index), tick)),
            "h" if self.steps.is_none() => Some((self.held(index), tick)),
            "left" | "right" | "up" | "down" => {
                let moved = move_point(&self.points, index, (to, value), self.duration);
                let tick = moved[index].tick;
                Some((moved, tick))
            }
            _ => None,
        }
    }

    fn without(&self, index: usize) -> Vec<Dot> {
        let mut points = self.points.to_vec();
        points.remove(index);
        points
    }

    /// Let a point keep its value until the next one, or lead there in a line again.
    fn held(&self, index: usize) -> Vec<Dot> {
        let mut points = self.points.to_vec();
        points[index].hold = !points[index].hold;
        points
    }
}

/// How the curve is drawn
struct Look {
    line: u32,
    quiet: u32,
    grid: u32,
    bypassed: bool,
}

fn draw(
    bounds: Bounds<Pixels>,
    (lane, points, base): (&Lane, &[Dot], f64),
    (view, bar): (View, u32),
    look: &Look,
    window: &mut Window,
) {
    let wide = view.bar_width / bar as f32;
    let x = |tick: u32| tick as f32 * wide - view.left;
    let at =
        |x: f32, value: f64| bounds.origin + point(px(x), px(EDGE + (1.0 - value as f32) * HIGH));
    let end = x(lane.duration).min(view.width);
    // Lines for sixteenth notes or beats, when they have room
    let every = [lane.grid, lane.grid * 4];
    if let Some(every) = every
        .into_iter()
        .find(|ticks| *ticks as f32 * wide >= LEAST)
    {
        let first = (view.left / wide) as u32 / every;
        let last = ((view.left + end.max(0.0)) / wide) as u32 / every;
        for line in first..=last {
            let corner = bounds.origin + point(px(x(line * every) - 1.0), px(0.0));
            let place = Bounds::new(corner, size(px(1.0), bounds.size.height));
            window.paint_quad(fill(place, rgb(look.grid)));
        }
    }
    let stroke = |dashed: bool| {
        let stroke = PathBuilder::stroke(px(2.0));
        if dashed {
            stroke.dash_array(&[px(4.0), px(4.0)])
        } else {
            stroke
        }
    };
    let mut paint = |path: PathBuilder, color: u32| {
        if let Ok(path) = path.build() {
            window.paint_path(path, rgb(color));
        }
    };
    let start = points.first().map_or(end, |point| x(point.tick).min(end));
    if start > 0.0 {
        let mut path = stroke(true);
        path.move_to(at(0.0, base));
        path.line_to(at(start, base));
        paint(path, look.quiet);
    }
    // One point outside each side keeps the line whole at the edges of the view.
    let first = points.partition_point(|point| x(point.tick) < 0.0);
    let last = points.partition_point(|point| x(point.tick) <= view.width);
    let seen = &points[first.saturating_sub(1)..(last + 1).min(points.len())];
    let Some(begin) = seen.first() else { return };
    let mut path = stroke(look.bypassed);
    let mut before = *begin;
    path.move_to(at(x(before.tick), before.value));
    for &next in &seen[1..] {
        // A switch holds its position until the next point, and so does a point that is told to.
        if before.hold || lane.steps.is_some() {
            path.line_to(at(x(next.tick), before.value));
        }
        path.line_to(at(x(next.tick), next.value));
        before = next;
    }
    if last >= points.len() {
        path.line_to(at(end.max(x(before.tick)), before.value));
    }
    paint(path, if look.bypassed { look.quiet } else { look.line });
}

impl Timeline {
    fn lane(&self, channel: Channel, session: &Session) -> Option<Lane> {
        let song = session.song()?;
        let (owner, name) = (session.lane_owner(channel)?, session.lane_shown(channel));
        Some(Lane {
            channel,
            points: owner.positions(&name).into(),
            steps: owner.steps(&name),
            grid: song.project.ppq / 4,
            duration: song.picture.duration,
            name,
        })
    }

    /// Keep other points, and select the one at a tick.
    fn set_points(
        &mut self,
        lane: &Lane,
        (points, tick): (Vec<Dot>, u32),
        clicked: bool,
        cx: &mut Context<Self>,
    ) {
        self.selected = Some(Selected {
            channel: lane.channel,
            lane: lane.name.clone(),
            tick,
            clicked,
        });
        if points[..] != lane.points[..] {
            self.session.update(cx, |session, cx| {
                session.set_lane(lane.channel, &lane.name, &points);
                cx.notify();
            });
        }
        cx.notify();
    }

    /// Hold the point that is nearest to the pointer. Handles overlap where points are dense.
    fn grab(
        &mut self,
        lane: &Lane,
        seen: std::ops::Range<usize>,
        (corner, event): (Point<Pixels>, &MouseDownEvent),
        cx: &mut Context<Self>,
    ) {
        let bar = lane.grid * 16;
        let wide = self.view.bar_width / bar as f32;
        let at = event.position - corner;
        let far = |index: usize| {
            let point = lane.points[index];
            let x = point.tick as f32 * wide - self.view.left - f32::from(at.x);
            let y = EDGE + (1.0 - point.value as f32) * HIGH - f32::from(at.y);
            x.hypot(y)
        };
        let Some(index) = seen.min_by(|a, b| far(*a).total_cmp(&far(*b))) else {
            return;
        };
        let tick = lane.points[index].tick;
        let now = Selected {
            channel: lane.channel,
            lane: lane.name.clone(),
            tick,
            clicked: true,
        };
        if event.click_count == 2 && self.selected.as_ref() == Some(&now) {
            self.set_points(lane, (lane.without(index), tick), false, cx);
            return;
        }
        self.selected = Some(now);
        self.draft = Some(Draft {
            channel: lane.channel,
            lane: lane.name.clone(),
            index,
            from: event.position,
            before: lane.points.clone(),
            next: None,
        });
        let (moved, dropped) = (cx.entity().downgrade(), cx.entity().downgrade());
        let held = lane.clone();
        let released = lane.clone();
        self.drags.carry(
            move |at, _, cx| {
                let _ = moved.update(cx, |this, cx| {
                    let ticks = bar as f32 / this.view.bar_width;
                    let Some(draft) = &mut this.draft else { return };
                    let way = at - draft.from;
                    let by = (f32::from(way.x), f32::from(way.y));
                    if draft.next.is_some() || by.0.hypot(by.1) >= SLOP {
                        draft.next = Some(held.dragged(index, by, ticks));
                        cx.notify();
                    }
                });
            },
            move |cx| {
                let _ = dropped.update(cx, |this, cx| {
                    let Some(draft) = this.draft.take() else {
                        return;
                    };
                    cx.notify();
                    let now = this.lane(released.channel, this.session.read(cx));
                    let same = now.is_some_and(|now| {
                        now.name == draft.lane && now.points[..] == draft.before[..]
                    });
                    if let Some(next) = draft.next.filter(|_| same) {
                        let tick = next[draft.index].tick;
                        this.set_points(&released, (next, tick), false, cx);
                    }
                });
            },
        );
        cx.notify();
    }

    pub(super) fn curve(&self, row: &Row, cx: &Context<Self>) -> Option<impl IntoElement + use<>> {
        let (view, colors, session) = (self.view, self.colors, self.session.read(cx));
        let (owner, lanes) = (
            session.owner(row.channel)?,
            session.lane_owner(row.channel)?,
        );
        let song = session.song()?;
        let key = key(row.channel, song);
        let (bar, ppq) = (song.picture.bar, song.project.ppq);
        let lane = self.lane(row.channel, session)?;
        let label = format!("{} {}", owner.name, lanes.menu_name(&lane.name));
        let bypassed = session.is_bypassed(row.channel, &lane.name);
        let base = lanes.base(&lane.name);
        let draft = self
            .draft
            .as_ref()
            .filter(|draft| draft.channel == row.channel && draft.lane == lane.name)
            .filter(|draft| draft.before[..] == lane.points[..]);
        let drawn: Rc<[Dot]> = draft
            .and_then(|draft| draft.next.clone())
            .map_or_else(|| lane.points.clone(), Into::into);

        let x = |tick: u32| tick as f32 / bar as f32 * view.bar_width - view.left;
        let y = |value: f64| EDGE + (1.0 - value as f32) * HIGH;
        let words = |point: &Dot| {
            let value = lanes.text(&lane.name, point.value);
            format!("{}, {value}", place_name(point.tick, ppq))
        };
        let selected = self.selected.as_ref().filter(|selected| {
            selected.channel == row.channel && selected.lane == lane.name && draft.is_none()
        });
        let corner: Rc<Cell<Point<Pixels>>> = Rc::default();
        let line = rgb(if bypassed { colors.quiet } else { colors.focus });
        let first = drawn.partition_point(|point| x(point.tick) < -HANDLE);
        let last = drawn.partition_point(|point| x(point.tick) <= view.width + HANDLE);
        let mut handles = Vec::new();
        for index in first..last.max(first) {
            if owner.locked {
                break;
            }
            let dot = drawn[index];
            let holds = dot.hold && lane.steps.is_none();
            let about = if holds { ", holds" } else { "" };
            let chosen = selected.is_some_and(|selected| selected.tick == dot.tick);
            let (grabbed, keyed, corner) = (lane.clone(), lane.clone(), corner.clone());
            let focus = rgb(colors.focus);
            // The handle takes the keyboard when it is pressed, and the press ends around it.
            handles.push(
                div()
                    .absolute()
                    .left(px(x(dot.tick) - HANDLE / 2.0))
                    .top(px(y(dot.value) - HANDLE / 2.0))
                    .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .child(
                        div()
                            .id(("point", key * POINTS + index))
                            .role(Role::Button)
                            .aria_label(format!("{label} point at {}{about}", words(&dot)))
                            .test_support()
                            .tab_index(0)
                            .size(px(HANDLE))
                            .flex()
                            .items_center()
                            .justify_center()
                            .rounded_full()
                            .border_2()
                            .border_color(if chosen {
                                focus.into()
                            } else {
                                transparent_black()
                            })
                            .focus_visible(move |style| style.border_color(focus))
                            .cursor(CursorStyle::ResizeUpDown)
                            .on_mouse_down(
                                MouseButton::Left,
                                cx.listener(move |this, event: &MouseDownEvent, _, cx| {
                                    this.grab(&grabbed, first..last, (corner.get(), event), cx);
                                }),
                            )
                            .on_key_down(cx.listener(move |this, event: &KeyDownEvent, _, cx| {
                                let stroke = &event.keystroke;
                                if stroke.modifiers.modified() {
                                    return;
                                }
                                if let Some(next) = keyed.keyed(index, &stroke.key) {
                                    cx.stop_propagation();
                                    this.set_points(&keyed, next, false, cx);
                                }
                            }))
                            .child(
                                div()
                                    .size(px(11.0))
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .when(!holds, Styled::rounded_full)
                                    .bg(line)
                                    .child(
                                        div()
                                            .size(px(if holds { 5.0 } else { 6.0 }))
                                            .when(!holds, Styled::rounded_full)
                                            .bg(rgb(0xffffff)),
                                    ),
                            ),
                    ),
            );
        }

        let plate = || {
            div()
                .absolute()
                .flex()
                .items_center()
                .gap(px(8.0))
                .px(px(6.0))
                .bg(rgb(0x000000))
                .text_color(rgb(PAPER))
                .text_size(px(13.0))
                .whitespace_nowrap()
        };
        let moved = draft.filter(|draft| draft.next.is_some());
        let readout = moved.map(|draft| {
            let dot = drawn[draft.index];
            let below = if dot.value > 0.75 { 18.0 } else { -40.0 };
            plate()
                .left(px((x(dot.tick) - 40.0).max(0.0)))
                .top(px(y(dot.value) + below))
                .h(px(22.0))
                .child(words(&dot))
        });
        let chosen = selected.and_then(|selected| {
            let points = lane.points.iter();
            let index = points
                .clone()
                .position(|point| point.tick == selected.tick)?;
            (!owner.locked && lane.steps.is_none()).then_some(index)
        });
        let tools = chosen.map(|index| {
            let (dot, held) = (lane.points[index], lane.clone());
            let hold = lit_button(
                ("hold", key),
                "Hold",
                "Keep the value until the next point (H)",
                dot.hold.then_some(PAPER),
                colors,
            )
            .aria_toggled(if dot.hold {
                accesskit::Toggled::True
            } else {
                accesskit::Toggled::False
            })
            .bg(rgb(if dot.hold { PAPER } else { 0x000000 }))
            .text_color(rgb(if dot.hold { 0x000000 } else { PAPER }))
            .on_click(cx.listener(move |this, _, _, cx| {
                this.set_points(&held, (held.held(index), dot.tick), false, cx);
            }))
            .child("Hold");
            plate()
                .left(px(8.0))
                .top(px(4.0))
                .h(px(36.0))
                .pr(px(2.0))
                // A press here neither moves the view nor adds a point.
                .occlude()
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .child(words(&dot))
                .child(hold)
        });
        let empty = lane.points.is_empty() && !owner.locked;
        let look = Look {
            line: colors.focus,
            quiet: colors.quiet,
            grid: colors.grid,
            bypassed,
        };
        let (added, painted, seen) = (lane.clone(), lane, corner.clone());
        let curve = div()
            .id(("curve", key))
            .role(Role::Group)
            .aria_label(format!("{label} curve"))
            .test_support()
            .absolute()
            .left_0()
            .right_0()
            .top(px(row.top + ROW - view.top))
            .h(px(LANE - 1.0))
            .overflow_hidden()
            .when(!owner.locked, |this| {
                this.cursor(CursorStyle::DragCopy).on_click(cx.listener(
                    move |this, event: &ClickEvent, _, cx| {
                        let ClickEvent::Mouse(click) = event else {
                            return;
                        };
                        let way = click.up.position - click.down.position;
                        if f32::from(way.x).hypot(f32::from(way.y)) > STILL {
                            return;
                        }
                        let left = f32::from(click.up.position.x) - lanes_left();
                        let tick = (left + this.view.left) / this.view.bar_width * bar as f32;
                        let down = f32::from(click.up.position.y - corner.get().y);
                        let value = 1.0 - f64::from((down - EDGE) / HIGH);
                        if let Some(next) = added.added(tick, value) {
                            this.set_points(&added, next, false, cx);
                        }
                    },
                ))
            })
            .child(
                canvas(
                    move |bounds, _, _| seen.set(bounds.origin),
                    move |bounds, (), window, _| {
                        draw(bounds, (&painted, &drawn, base), (view, bar), &look, window);
                    },
                )
                .absolute()
                .size_full(),
            )
            .children(handles)
            .children(tools)
            .children(readout)
            .when(empty, |this| {
                this.child(
                    div()
                        .absolute()
                        .left(px(8.0))
                        // Away from the line of the value
                        .top(px(if base > 0.7 { LANE - 30.0 } else { 8.0 }))
                        .text_size(px(12.0))
                        .text_color(rgb(colors.quiet))
                        .child("Click to add a point"),
                )
            });
        Some(curve)
    }
}

/// More than the points of a lane, whose names count them over all lanes
const POINTS: usize = 1_000_000;

#[cfg(test)]
mod tests {
    // Not everything of GPUI, because its `test` would take the place of the one of Rust.
    use super::{Channel, Dot, HIGH, Lane, place_name};

    fn lane(steps: Option<u32>) -> Lane {
        let dot = |tick, value, hold| Dot { tick, value, hold };
        Lane {
            channel: Channel::Track(0),
            name: "cutoff".into(),
            points: [
                dot(0, 0.5, false),
                dot(480, 0.8, true),
                dot(960, 0.2, false),
            ]
            .into(),
            steps,
            grid: 120,
            duration: 1920,
        }
    }

    #[test]
    fn a_click_adds_a_point_on_the_grid() {
        let (points, tick) = lane(None).added(130.0, 0.333).unwrap();
        assert_eq!((tick, points[1].value, points[1].hold), (120, 0.33, false));
        // A point among held values holds too.
        assert!(lane(None).added(700.0, 0.5).unwrap().0[2].hold);
        assert_eq!(lane(None).added(1919.0, 2.0).unwrap().1, 1919);
        assert!(lane(None).added(1920.0, 0.5).is_none());
        // A switch has as many values as positions.
        let (points, _) = lane(Some(2)).added(130.0, 0.6).unwrap();
        assert_eq!(points[1].value, 0.5);
    }

    #[test]
    fn a_drag_keeps_the_place_until_it_goes_sideways() {
        let lane = lane(None);
        let point = |by| lane.dragged(1, by, 4.0)[1];
        assert_eq!(
            (point((3.0, -HIGH)).tick, point((3.0, -HIGH)).value),
            (480, 1.0)
        );
        assert_eq!(point((40.0, 0.0)).tick, 600);
        // Not past its neighbours
        assert_eq!(
            (point((999.0, 0.0)).tick, point((-999.0, 0.0)).tick),
            (959, 1)
        );
    }

    #[test]
    fn keys_move_hold_and_remove_a_point() {
        let lane = lane(None);
        let keyed = |key| lane.keyed(1, key).unwrap();
        assert_eq!((keyed("left").1, keyed("right").1), (360, 600));
        assert_eq!(
            (keyed("up").0[1].value, keyed("down").0[1].value),
            (0.81, 0.79)
        );
        assert!(!keyed("h").0[1].hold);
        assert_eq!(keyed("delete").0.len(), 2);
        assert!(lane.keyed(1, "x").is_none());
        assert_eq!(place_name(1920 + 480 + 5, 480), "2.2+5");
    }
}
