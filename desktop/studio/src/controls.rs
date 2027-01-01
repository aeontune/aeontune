//! Buttons, knobs and faders, with the mouse, the keyboard and their names for a screen reader

use crate::TogglePlay;
use crate::colors::{AMBER, Colors, GREEN};
use crate::session::Follows;
use gpui_kit::component::tooltip::Tooltip;
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

/// The share of its range that a knob turns by for each pixel, as in the web version
const TURN: f64 = 0.007;
pub use aeon_play::channel_panel::{decibels, pan};

pub const FADER: f32 = 140.0;
const CAP: f32 = 22.0;

type Move = Rc<dyn Fn(Point<Pixels>, &mut Window, &mut App)>;
type Drop = Option<Rc<dyn Fn(&mut App)>>;
/// Called when a turn is over, which makes it one step for Undo
pub type Done = Rc<dyn Fn(&mut App)>;

/// What the pointer holds. A drag goes on outside of its element and of the window.
#[derive(Clone)]
pub struct Drags {
    held: Rc<RefCell<Option<(Move, Drop)>>>,
    done: Done,
}

impl Drags {
    /// `done` is called after each drag.
    pub fn new(done: impl Fn(&mut App) + 'static) -> Self {
        Self {
            held: Rc::default(),
            done: Rc::new(done),
        }
    }

    pub fn start(&self, step: impl Fn(Point<Pixels>, &mut Window, &mut App) + 'static) {
        *self.held.borrow_mut() = Some((Rc::new(step), None));
    }

    /// Drag something that lands where it is let go.
    pub fn carry(
        &self,
        step: impl Fn(Point<Pixels>, &mut Window, &mut App) + 'static,
        drop: impl Fn(&mut App) + 'static,
    ) {
        *self.held.borrow_mut() = Some((Rc::new(step), Some(Rc::new(drop))));
    }

    /// Whether the pointer holds something
    pub fn holding(&self) -> bool {
        self.held.borrow().is_some()
    }

    /// Let go of what the pointer holds.
    fn end(&self, cx: &mut App) {
        let held = self.held.borrow_mut().take();
        if let Some((_, drop)) = held {
            if let Some(drop) = drop {
                drop(cx);
            }
            (self.done)(cx);
        }
    }

    /// Has to be on the screen for drags to work
    pub fn watch(&self) -> impl IntoElement {
        let drags = self.clone();
        canvas(
            |_, _, _| (),
            move |_, (), window, _| {
                let held = drags.clone();
                window.on_mouse_event(move |event: &MouseMoveEvent, phase, window, cx| {
                    if phase != DispatchPhase::Capture {
                        return;
                    }
                    if event.pressed_button != Some(MouseButton::Left) {
                        held.end(cx);
                    }
                    let step = held.held.borrow().clone();
                    if let Some((step, _)) = step {
                        step(event.position, window, cx);
                    }
                });
                window.on_mouse_event(move |_: &MouseUpEvent, phase, _, cx| {
                    if phase == DispatchPhase::Capture {
                        drags.end(cx);
                    }
                });
            },
        )
        .absolute()
        .size_0()
    }
}

/// The icons of the web version, from `client/icons.tsx`
const ICONS: [(&str, &str); 16] = [
    (
        "undo",
        "M6 2v3h4a4 4 0 0 1 0 9H4v-2h6a2 2 0 0 0 0-5H6v3L1 6z",
    ),
    (
        "redo",
        "M10 2v3H6a4 4 0 0 0 0 9h6v-2H6a2 2 0 0 1 0-5h4v3l5-4z",
    ),
    ("play", "M4 2v12l10-6z"),
    (
        "loop",
        "M3 3h8V1l4 3-4 3V5H4v3H2V3zM13 13H5v2l-4-3 4-3v2h7V8h2v5z",
    ),
    ("pause", "M3 2h4v12H3zM9 2h4v12H9z"),
    ("stop", "M3 3h10v10H3z"),
    ("plus", "M7 2h2v5h5v2H9v5H7V9H2V7h5z"),
    ("minus", "M2 7h12v2H2z"),
    ("left", "M10 2v12L3 8z"),
    ("right", "M6 2v12l7-6z"),
    ("chevron", "M5 2l7 6-7 6V11l3.5-3L5 5z"),
    (
        "remove",
        "M6 1h4v1h4v2H2V2h4zM3 5h10v10H3zm2 2v6h2V7zm4 0v6h2V7z",
    ),
    (
        "grip",
        "M4 2h3v3H4zM9 2h3v3H9zM4 6.5h3v3H4zM9 6.5h3v3H9zM4 11h3v3H4zM9 11h3v3H9z",
    ),
    ("side", "M1 2h14v12H1zm2 2v8h6V4z"),
    ("bottom", "M1 2h14v12H1zm2 2v4h10V4z"),
    // Half of a disc, for light and dark
    (
        "contrast",
        "M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1zm0 2v10A5 5 0 0 0 8 3z",
    ),
];

/// The icons above, and those of the kit
pub struct Icons;

impl AssetSource for Icons {
    fn load(&self, path: &str) -> Result<Option<std::borrow::Cow<'static, [u8]>>> {
        let own = path
            .strip_prefix("aeontune/")
            .and_then(|name| ICONS.iter().find(|(known, _)| *known == name));
        match own {
            Some((_, shape)) => Ok(Some(
                format!(
                    r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill-rule="evenodd" d="{shape}"/></svg>"#
                )
                .into_bytes()
                .into(),
            )),
            None => gpui_kit::assets::Assets.load(path),
        }
    }

    fn list(&self, path: &str) -> Result<Vec<SharedString>> {
        gpui_kit::assets::Assets.list(path)
    }
}

/// A plate that can be pressed. A click leaves the focus where it is, so that the space bar stays
/// with the transport.
pub fn button(
    id: impl Into<ElementId>,
    name: impl Into<SharedString>,
    colors: &Colors,
) -> impl Plate + 'static {
    let name = name.into();
    lit_button(id, name.clone(), name, None, colors)
}

/// A button that shines in a colour while it is on
pub fn lit_button(
    id: impl Into<ElementId>,
    name: impl Into<SharedString>,
    tip: impl Into<SharedString>,
    on: Option<u32>,
    colors: &Colors,
) -> impl Plate + 'static {
    let tip = tip.into();
    let focus = rgb(colors.focus);
    div()
        .id(id)
        .role(Role::Button)
        .aria_label(name)
        .test_support()
        .tab_index(0)
        .flex()
        .items_center()
        .justify_center()
        .h(px(32.0))
        .min_w(px(32.0))
        .px(px(8.0))
        .border_1()
        .border_color(rgb(colors.control))
        .bg(rgb(on.unwrap_or(colors.button)))
        .hover({
            let light = rgb(on.unwrap_or(colors.light));
            move |style| style.bg(light)
        })
        .focus_visible(move |style| style.border_2().border_color(focus))
        .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
        .tooltip(move |window, cx| Tooltip::new(tip.clone()).build(window, cx))
}

/// A line that can be pressed, without a plate of its own
pub fn settled_press(
    id: impl Into<ElementId>,
    name: impl Into<SharedString>,
    colors: &Colors,
) -> impl Plate + 'static {
    let focus = rgb(colors.focus);
    div()
        .id(id)
        .role(Role::Button)
        .aria_label(name)
        .test_support()
        .tab_index(0)
        .flex()
        .items_center()
        .cursor_pointer()
        .focus_visible(move |style| style.border_2().border_color(focus))
        .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
}

/// Something that can be pressed and turned. In tests it is another type than in the app.
pub trait Plate:
    StatefulInteractiveElement + Styled + ParentElement + FluentBuilder + IntoElement
{
}
impl<T: StatefulInteractiveElement + Styled + ParentElement + FluentBuilder + IntoElement> Plate
    for T
{
}

pub fn icon(name: &str, color: impl Into<Hsla>) -> Svg {
    svg()
        .path(format!("aeontune/{name}"))
        .size(px(16.0))
        .flex_none()
        .text_color(color)
}

/// Mute or solo, with its lamp
pub fn switch(
    id: impl Into<ElementId>,
    name: String,
    letter: &'static str,
    on: Option<u32>,
    colors: &Colors,
) -> impl Plate + 'static {
    lit_button(id, name.clone(), name, on, colors)
        .aria_toggled(if on.is_some() {
            accesskit::Toggled::True
        } else {
            accesskit::Toggled::False
        })
        .flex_1()
        .gap(px(8.0))
        .font_weight(FontWeight::BOLD)
        .text_size(px(14.0))
        .when(on.is_some(), |this| {
            this.text_color(rgb(0x000000)).border_color(rgb(colors.ink))
        })
        .child(
            div()
                .size(px(6.0))
                .bg(rgb(if on.is_some() { 0xfff6d6 } else { 0x9a9a93 })),
        )
        .child(letter)
}

pub type Change = Rc<dyn Fn(f64, &mut Window, &mut App)>;

/// What a knob and a fader have in common: a value from `min` to 1
#[derive(Clone)]
pub struct Value {
    pub id: ElementId,
    pub name: String,
    /// The value in words
    pub text: String,
    pub value: f64,
    pub min: f64,
    pub step: f64,
    /// Where two clicks turn it to
    pub initial: f64,
    /// A drawbar is pulled down for more, over so many pixels.
    pub pull: Option<f32>,
    pub disabled: bool,
    pub follows: Follows,
    pub change: Change,
    pub done: Done,
}

impl Value {
    /// The nearest step inside the range
    fn limit(&self, value: f64) -> f64 {
        let steps = ((value.clamp(self.min, 1.0) - self.min) / self.step).round();
        ((self.min + steps * self.step) * 10_000.0).round() / 10_000.0
    }

    /// Where a key moves the value to
    fn key(&self, key: &str) -> Option<f64> {
        let by = match key {
            "up" | "right" => 1.0,
            "down" | "left" => -1.0,
            "pageup" => 10.0,
            "pagedown" => -10.0,
            "home" => return Some(self.min),
            "end" => return Some(1.0),
            _ => return None,
        };
        Some(self.limit(self.value + by * self.step))
    }

    /// The element that has the value, its name and its keys
    pub fn slider(&self, focus: u32) -> impl Plate + use<> {
        let (keys, done) = (self.clone(), self.done.clone());
        let step = |by: f64| {
            let this = self.clone();
            move |_: Option<&accesskit::ActionData>, window: &mut Window, cx: &mut App| {
                if !this.disabled {
                    (this.change)(this.limit(this.value + by * this.step), window, cx);
                    (this.done)(cx);
                }
            }
        };
        let focus = rgb(focus);
        div()
            .id(self.id.clone())
            .role(Role::Slider)
            .aria_label(self.name.clone())
            .aria_value(format!("{}{}", self.text, self.follows.words()))
            .aria_numeric_value(self.value)
            .aria_min_numeric_value(self.min)
            .aria_max_numeric_value(1.0)
            .on_a11y_action(AccessibleAction::Increment, step(1.0))
            .on_a11y_action(AccessibleAction::Decrement, step(-1.0))
            .test_support()
            .tab_index(0)
            .border_2()
            .border_color(transparent_black())
            .focus_visible(move |style| style.border_color(focus))
            .when(self.disabled, |this| this.opacity(0.4))
            // A key that is held turns in one step.
            .on_key_up(move |_, _, cx| done(cx))
            .on_key_down(move |event, window, cx| {
                if event.keystroke.modifiers.modified() {
                    return;
                }
                if event.keystroke.key == "space" && !event.is_held {
                    // A slider has no use for it, so it stays with the transport.
                    window.dispatch_action(Box::new(TogglePlay), cx);
                    cx.stop_propagation();
                } else if let Some(next) = keys.key(&event.keystroke.key) {
                    cx.stop_propagation();
                    if !keys.disabled {
                        (keys.change)(next, window, cx);
                    }
                }
            })
    }
}

/// What turns with the pointer: drag up or right for more, or a drawbar down, and click twice for
/// the first value.
pub fn turner(value: &Value, drags: &Drags, focus: u32) -> impl Plate + use<> {
    let (turn, drags) = (value.clone(), drags.clone());
    value
        .slider(focus)
        .cursor(CursorStyle::ResizeUpDown)
        .on_mouse_down(MouseButton::Left, move |event, window, cx| {
            if turn.disabled {
                return;
            }
            if event.click_count == 2 {
                (turn.change)(turn.initial, window, cx);
                (turn.done)(cx);
                return;
            }
            let (from, turn) = (event.position, turn.clone());
            drags.start(move |at, window, cx| {
                let turned = match turn.pull {
                    Some(way) => f64::from(f32::from(at.y - from.y) / way),
                    None => f64::from(f32::from(at.x - from.x) + f32::from(from.y - at.y)) * TURN,
                };
                let next = turn.value + turned * (1.0 - turn.min);
                (turn.change)(turn.limit(next), window, cx);
            });
        })
}

/// The dot of a control that follows a lane, takes its place or writes it
pub fn lane_dot(follows: Follows, line: u32, quiet: u32) -> Div {
    let dot = div().flex_none().size(px(7.0)).rounded_full();
    match follows {
        Follows::Nothing => dot,
        Follows::Lane => dot.bg(rgb(line)),
        Follows::Bypassed => dot.border_1().border_color(rgb(quiet)),
        Follows::Armed => dot.bg(rgb(RECORD)),
    }
}

/// What records
pub const RECORD: u32 = 0xc2281d;

/// A rotary knob with its value in words below it
pub fn knob(
    value: Value,
    label: impl Into<SharedString>,
    drags: &Drags,
    colors: &'static Colors,
) -> Div {
    let share = ((value.value - value.min) / (1.0 - value.min)) as f32;
    let look = Dial {
        ticks: colors.ink,
        ..Dial::PLAIN
    };
    let dot = lane_dot(value.follows, colors.focus, colors.quiet);
    div()
        .relative()
        .flex()
        .flex_col()
        .items_center()
        .text_size(px(12.0))
        .line_height(px(16.0))
        .child(
            div()
                .absolute()
                .top(px(-5.0))
                .left_0()
                .w_full()
                .flex()
                .justify_center()
                .child(dot),
        )
        .child(
            turner(&value, drags, colors.focus).child(
                canvas(
                    |_, _, _| (),
                    move |bounds, (), window, _| dial(bounds, share, &look, window),
                )
                .size(px(50.0)),
            ),
        )
        .child(label.into())
        .child(div().text_color(rgb(colors.quiet)).child(value.text))
}

/// Rings of the light on the cap of a knob
const SHINE: f32 = 8.0;

/// The colours of a knob
#[derive(Clone, Copy)]
pub struct Dial {
    pub ticks: u32,
    pub cap: u32,
    pub ring: u32,
    /// The skirt where the light falls, and where it does not
    pub light: u32,
    pub shade: u32,
    pub rim: u32,
    pub pointer: u32,
}

impl Dial {
    pub const PLAIN: Self = Self {
        ticks: 0x55554f,
        cap: 0xdcdcd5,
        ring: 0x45453f,
        light: 0xf8f8f2,
        shade: 0x85857e,
        rim: 0x2c2c29,
        pointer: 0x141414,
    };
}

/// A colour with a share of another one
pub fn mix(color: u32, other: u32, share: f32) -> u32 {
    let channel = |shift: u32| {
        let (a, b) = ((color >> shift) & 0xff, (other >> shift) & 0xff);
        let mixed = a as f32 * (1.0 - share) + b as f32 * share;
        (mixed.round() as u32) << shift
    };
    channel(16) | channel(8) | channel(0)
}

/// The scale, the skirt, the cap and the pointer
pub fn dial(bounds: Bounds<Pixels>, share: f32, look: &Dial, window: &mut Window) {
    let center = bounds.center();
    let at = |share: f32, radius: f32| {
        let angle = (share * 270.0 - 225.0).to_radians();
        center + point(px(angle.cos() * radius), px(angle.sin() * radius))
    };
    // All ticks are one shape, as a rack has hundreds of knobs.
    let mut ticks = PathBuilder::stroke(px(1.0));
    for step in 0..=10 {
        let step = step as f32 / 10.0;
        ticks.move_to(at(step, 22.5));
        ticks.line_to(at(step, 26.0));
    }
    if let Ok(path) = ticks.build() {
        window.paint_path(path, rgb(look.ticks));
    }
    let mut disc =
        |middle: Point<Pixels>, radius: f32, color: Background, border: f32, edge: u32| {
            let place = Bounds::centered_at(middle, size(px(radius * 2.0), px(radius * 2.0)));
            window.paint_quad(quad(
                place,
                px(radius),
                color,
                px(border),
                rgb(edge),
                BorderStyle::default(),
            ));
        };
    let shine = |from: u32, to: u32| {
        linear_gradient(
            135.0,
            linear_color_stop(rgb(from), 0.0),
            linear_color_stop(rgb(to), 1.0),
        )
    };
    // The shadow on the plate
    let below = center + point(px(0.0), px(2.0));
    disc(below, 20.0, rgb(0x0b0b0b).into(), 0.0, 0x0b0b0b);
    disc(center, 20.0, shine(look.light, look.shade), 2.0, look.rim);
    disc(center, 16.7, rgb(look.cap).into(), 1.7, look.ring);
    // The light on the cap fades in rings, as a quad has no round gradient.
    let light = center + point(px(-5.2), px(-8.0));
    let strength = |ring: f32| 0.95 * ring / SHINE;
    let mut ring = 1.0;
    while ring <= SHINE {
        let alpha = 1.0 - (1.0 - strength(ring)) / (1.0 - strength(ring - 1.0));
        let radius = 11.3 * (1.0 - (ring - 1.0) / SHINE);
        disc(light, radius, hsla(0.0, 0.0, 1.0, alpha).into(), 0.0, 0);
        ring += 1.0;
    }
    let mut pointer = PathBuilder::stroke(px(4.0));
    pointer.move_to(at(share, 0.0));
    pointer.line_to(at(share, 17.5));
    if let Ok(path) = pointer.build() {
        window.paint_path(path, rgb(look.pointer));
    }
}

/// A fader in its well with its meter beside it, and its level in decibels below
pub fn fader(value: Value, level: f32, drags: &Drags, colors: &'static Colors) -> Div {
    let place = Rc::new(Cell::new(Bounds::default()));
    let (grab, drags, seen) = (value.clone(), drags.clone(), place.clone());
    let share = value.value as f32;
    let dot = lane_dot(value.follows, colors.focus, colors.quiet);
    div()
        .relative()
        .child(div().absolute().top(px(8.0)).left(px(8.0)).child(dot))
        .flex()
        .flex_col()
        .items_center()
        .gap(px(4.0))
        .pt(px(8.0))
        .pb(px(6.0))
        .bg(rgb(colors.ruler))
        .border_1()
        .border_color(rgb(colors.line))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(4.0))
                .child(
                    value
                        .slider(colors.focus)
                        .aria_orientation(accesskit::Orientation::Vertical)
                        .cursor(CursorStyle::ResizeUpDown)
                        .on_mouse_down(MouseButton::Left, move |event, window, cx| {
                            if grab.disabled {
                                return;
                            }
                            let bounds: Bounds<Pixels> = place.get();
                            let way = f32::from(bounds.size.height) - CAP;
                            let bottom = bounds.bottom() - px(CAP / 2.0);
                            let cap = bottom - px(grab.value as f32 * way);
                            // The cap stays under the pointer that took it. Elsewhere it jumps there.
                            let taken = (event.position.y - cap).abs() <= px(CAP / 2.0);
                            let offset = if taken {
                                event.position.y - cap
                            } else {
                                px(0.0)
                            };
                            let grab = grab.clone();
                            let slide =
                                move |at: Point<Pixels>, window: &mut Window, cx: &mut App| {
                                    let share = f32::from(bottom - (at.y - offset)) / way;
                                    (grab.change)(grab.limit(f64::from(share)), window, cx);
                                };
                            slide(event.position, window, cx);
                            drags.start(slide);
                        })
                        .child(
                            canvas(
                                move |bounds, _, _| seen.set(bounds),
                                move |bounds, (), window, _| slot(bounds, share, colors, window),
                            )
                            .w(px(44.0))
                            .h(px(FADER)),
                        ),
                )
                .child(meter(level)),
        )
        .child(div().text_size(px(13.0)).child(value.text))
}

/// The slot of the fader with its scale, and the cap
fn slot(bounds: Bounds<Pixels>, share: f32, colors: &Colors, window: &mut Window) {
    let middle = bounds.center().x;
    let mut bar = |x: Pixels, y: Pixels, width: f32, height: f32, color: u32| {
        window.paint_quad(fill(
            Bounds::new(point(x, y), size(px(width), px(height))),
            rgb(color),
        ));
    };
    let top = bounds.top();
    for mark in 0..9 {
        let y = top + px((FADER - 2.0) / 8.0 * mark as f32);
        bar(middle - px(14.0), y, 28.0, 2.0, colors.control);
    }
    bar(middle - px(2.0), top, 6.0, FADER, colors.light);
    bar(middle - px(3.0), top, 6.0, FADER, 0x000000);
    let y = bounds.bottom() - px(CAP) - px(share * (FADER - CAP));
    let left = middle - px(18.0);
    bar(left + px(2.0), y + px(3.0), 36.0, CAP, colors.line);
    bar(left, y, 36.0, CAP, 0x000000);
    bar(left + px(2.0), y + px(2.0), 32.0, 7.0, 0xd6d6cf);
    bar(left + px(2.0), y + px(2.0), 32.0, 2.0, 0xfafaf6);
    bar(left + px(2.0), y + px(12.0), 32.0, 8.0, 0xc4c4bd);
}

/// A peak meter from -60 dB to 0 dB
fn meter(level: f32) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, (), window, _| {
            window.paint_quad(fill(bounds, rgb(0x0b0b0b)));
            let height = FADER;
            let mut from = 0.0;
            while from < height {
                let (share, size_of) = (from / height, 5.0_f32.min(height - from));
                let color = if share >= level {
                    0x2a2a2a
                } else if share < 0.7 {
                    0x3ecf6a
                } else if share < 0.9 {
                    0xffb000
                } else {
                    0xff4a3d
                };
                let y = bounds.bottom() - px(2.0 + from + size_of);
                let place = Bounds::new(
                    point(bounds.left() + px(2.0), y),
                    size(px(12.0), px(size_of)),
                );
                window.paint_quad(fill(place, rgb(color)));
                from += 7.0;
            }
        },
    )
    .w(px(16.0))
    .h(px(FADER + 4.0))
}

/// The switch colours of the web version: amber for mute and green for solo
pub const MUTE: u32 = AMBER;
pub const SOLO: u32 = GREEN;

/// `-14.2 LUFS`, as `formatLevel` of the web version writes it
pub fn level(value: f64, unit: &str, digits: usize) -> String {
    if !value.is_finite() {
        return "–".into();
    }
    let text = format!("{value:.digits$}");
    let zero = text.trim_start_matches(['-', '0', '.']).is_empty();
    let sign = if value < 0.0 && !zero { "−" } else { "" };
    format!("{sign}{} {unit}", text.trim_start_matches('-'))
}

pub fn trim(decibels: f64) -> String {
    let sign = match decibels {
        0.0 => "",
        ..0.0 => "−",
        _ => "+",
    };
    format!("{sign}{:.1} dB", decibels.abs())
}

#[cfg(test)]
mod tests {
    // Not everything of GPUI, because its `test` would take the place of the one of Rust.
    use super::{Value, decibels, pan, trim};
    use std::rc::Rc;

    #[test]
    fn values_read_as_in_the_web_version() {
        assert_eq!(decibels(0.8), "−1.9 dB");
        assert_eq!(decibels(0.0), "−∞ dB");
        assert_eq!(pan(0.0), "Center");
        assert_eq!((pan(-0.15), pan(0.2)), ("L15".into(), "R20".into()));
        assert_eq!((trim(0.0), trim(-3.5)), ("0.0 dB".into(), "−3.5 dB".into()));
    }

    #[test]
    fn keys_move_by_steps_inside_the_range() {
        let value = Value {
            id: "pan".into(),
            name: String::new(),
            text: String::new(),
            value: 0.995,
            min: -1.0,
            step: 0.01,
            initial: 0.0,
            pull: None,
            disabled: false,
            follows: Default::default(),
            change: Rc::new(|_, _, _| ()),
            done: Rc::new(|_| ()),
        };
        assert_eq!(value.key("up"), Some(1.0));
        assert_eq!(value.key("pagedown"), Some(0.9));
        assert_eq!(value.key("home"), Some(-1.0));
        assert_eq!(value.key("a"), None);
    }
}
