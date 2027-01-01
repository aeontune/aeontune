//! What a module is made of: its colours, its badge, its menus and its controls

use super::layout::{CONTROL, NAME};
use super::{Look, Skin};
use crate::colors::Colors;
use crate::controls::{Dial, Plate, Value, dial, mix};
use gpui_kit::component::Selectable;
use gpui_kit::component::menu::DropdownMenu;
use gpui_kit::component::tooltip::Tooltip;
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::rc::Rc;

const WHITE: u32 = 0xffffff;
const BLACK: u32 = 0x000000;
/// How far a drawbar comes out
pub const DRAWBAR: f32 = 56.0;

/// The colours that a module is drawn in
#[derive(Clone, Copy)]
pub struct Paint {
    pub plate: u32,
    pub ink: u32,
    pub quiet: u32,
    pub field: u32,
    pub ruler: u32,
    pub strip: u32,
    pub line: u32,
    pub control: u32,
    pub focus: u32,
    pub label: u32,
    pub label_ink: u32,
    pub display: u32,
    pub display_ink: u32,
    pub display_quiet: u32,
    pub accent: u32,
    /// A line under the name of a section
    pub underline: Option<u32>,
    pub dial: Dial,
}

impl Paint {
    /// The skin of a look, or the plain studio
    pub fn of(look: &Look, colors: &Colors) -> Self {
        match look.skin {
            Some(skin) => Self::skin(skin),
            None => Self::plain(colors),
        }
    }

    /// The studio without a skin
    pub fn plain(colors: &Colors) -> Self {
        Self {
            plate: colors.surface,
            ink: colors.ink,
            quiet: colors.quiet,
            field: colors.surface,
            ruler: colors.ruler,
            strip: colors.ruler,
            line: colors.line,
            control: colors.control,
            focus: colors.focus,
            label: colors.ruler,
            label_ink: colors.ink,
            display: colors.surface,
            display_ink: colors.ink,
            display_quiet: colors.quiet,
            accent: colors.focus,
            underline: None,
            dial: Dial {
                ticks: colors.quiet,
                ..Dial::PLAIN
            },
        }
    }

    fn skin(skin: &Skin) -> Self {
        Self {
            plate: skin.plate,
            ink: skin.ink,
            quiet: skin.quiet,
            field: skin.field,
            ruler: skin.ruler,
            strip: skin.strip,
            line: skin.line,
            control: skin.control,
            focus: skin.focus,
            label: skin.label,
            label_ink: skin.label_ink,
            display: skin.display,
            display_ink: skin.display_ink,
            display_quiet: skin.display_quiet,
            accent: skin.accent,
            underline: (skin.name == "kullervo").then_some(skin.accent),
            dial: Dial {
                ticks: skin.quiet,
                cap: skin.cap,
                ring: skin.ring,
                light: mix(skin.skirt, WHITE, 0.45),
                shade: mix(skin.skirt, BLACK, 0.45),
                rim: mix(skin.skirt, BLACK, 0.7),
                pointer: skin.pointer,
            },
        }
    }
}

/// A glyph of eight by eight pixels
pub fn badge(rows: [u8; 8], color: u32) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, (), window, _| {
            for (row, pixels) in rows.into_iter().enumerate() {
                for column in (0..8).filter(|column| pixels & (0x80 >> column) != 0) {
                    let at = point(px(column as f32 * 2.0), px(row as f32 * 2.0));
                    let pixel = Bounds::new(bounds.origin + at, size(px(2.0), px(2.0)));
                    window.paint_quad(fill(pixel, rgb(color)));
                }
            }
        },
    )
    .flex_none()
    .size(px(16.0))
}

/// A plate of a module that can be pressed
pub fn press(
    id: impl Into<ElementId>,
    name: impl Into<SharedString>,
    disabled: bool,
    paint: &Paint,
) -> impl Plate + 'static {
    let (focus, light) = (rgb(paint.focus), rgb(mix(paint.ruler, WHITE, 0.15)));
    let name = name.into();
    let tip = name.clone();
    div()
        .id(id)
        .role(Role::Button)
        .aria_label(name)
        .test_support()
        .tab_index(0)
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .h(px(CONTROL))
        .min_w(px(CONTROL))
        .border_1()
        .border_color(rgb(paint.control))
        .bg(rgb(paint.ruler))
        .text_color(rgb(paint.ink))
        .focus_visible(move |style| style.border_2().border_color(focus))
        .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
        .tooltip(move |window, cx| Tooltip::new(tip.clone()).build(window, cx))
        .map(|this| {
            if disabled {
                this.opacity(0.45)
            } else {
                this.hover(move |style| style.bg(light))
            }
        })
}

/// The button of a menu with its current choice and a small triangle
#[derive(IntoElement)]
pub struct Choice {
    base: Stateful<Div>,
    paint: Paint,
    open: bool,
}

impl Choice {
    /// Its size has to be given, as the menu opens at its corner.
    pub fn new(
        id: impl Into<ElementId>,
        name: impl Into<SharedString>,
        current: impl Into<SharedString>,
        width: f32,
        paint: Paint,
    ) -> Self {
        let (focus, current) = (rgb(paint.focus), current.into());
        let base = div()
            .id(id)
            .role(Role::ComboBox)
            .aria_label(name)
            .aria_value(current.clone())
            .tab_index(0)
            .flex()
            .items_center()
            .gap(px(6.0))
            .w(px(width))
            .h(px(CONTROL))
            .px(px(8.0))
            .border_1()
            .bg(rgb(paint.field))
            .text_color(rgb(paint.ink))
            .text_size(px(13.0))
            .line_height(px(16.0))
            .focus_visible(move |style| style.border_2().border_color(focus))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .overflow_hidden()
                    .whitespace_nowrap()
                    .text_ellipsis()
                    .child(current),
            )
            .child(triangle(paint.quiet));
        Self {
            base,
            paint,
            open: false,
        }
    }
}

fn triangle(color: u32) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, (), window, _| {
            let mut path = PathBuilder::fill();
            path.move_to(bounds.origin);
            path.line_to(bounds.top_right());
            path.line_to(bounds.bottom_left() + point(bounds.size.width / 2.0, px(0.0)));
            path.close();
            if let Ok(path) = path.build() {
                window.paint_path(path, rgb(color));
            }
        },
    )
    .flex_none()
    .w(px(10.0))
    .h(px(5.0))
}

impl Selectable for Choice {
    fn selected(mut self, selected: bool) -> Self {
        self.open = selected;
        self
    }
    fn is_selected(&self) -> bool {
        self.open
    }
}
impl Styled for Choice {
    fn style(&mut self) -> &mut StyleRefinement {
        self.base.style()
    }
}
impl InteractiveElement for Choice {
    fn interactivity(&mut self) -> &mut Interactivity {
        self.base.interactivity()
    }
}
impl DropdownMenu for Choice {}
impl RenderOnce for Choice {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let edge = if self.open {
            self.paint.ink
        } else {
            self.paint.control
        };
        self.base
            .border_color(rgb(edge))
            .aria_expanded(self.open)
            .test_support()
    }
}

/// How a control relates to the automation of its track
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Follows {
    Nothing,
    Lane,
}

/// The dot above a control that follows a lane
fn dot(follows: Follows, paint: &Paint) -> Div {
    div()
        .size(px(7.0))
        .mb(px(4.0))
        .flex_none()
        .rounded_full()
        .when(follows == Follows::Lane, |this| this.bg(rgb(paint.focus)))
}

/// The name below a control. The value takes its place while it is turned.
pub fn name(label: SharedString, width: f32, value: Option<String>, paint: &Paint) -> Div {
    let text = div()
        .w(px(width))
        .text_size(px(NAME))
        .line_height(px(13.0))
        .text_center();
    match value {
        None => text.child(label),
        Some(value) => text.flex().justify_center().child(
            div()
                .flex_none()
                .px(px(3.0))
                .whitespace_nowrap()
                .font_weight(FontWeight::BOLD)
                .bg(rgb(paint.plate))
                .child(value),
        ),
    }
}

/// A knob or a drawbar, without its name
pub fn rotary(
    value: &Value,
    cap: Option<u32>,
    follows: Follows,
    drags: &crate::controls::Drags,
    paint: &Paint,
) -> Div {
    let share = ((value.value - value.min) / (1.0 - value.min)) as f32;
    let mut look = paint.dial;
    look.cap = cap.unwrap_or(look.cap);
    let turner = crate::controls::turner(value, drags, paint.focus);
    let drawn = if value.pull.is_some() {
        turner.child(
            canvas(
                |_, _, _| (),
                move |bounds, (), window, _| drawbar(bounds, share, &look, window),
            )
            .w(px(24.0))
            .h(px(82.0)),
        )
    } else {
        turner.child(
            canvas(
                |_, _, _| (),
                move |bounds, (), window, _| dial(bounds, share, &look, window),
            )
            .size(px(50.0)),
        )
    };
    div()
        .flex()
        .flex_col()
        .items_center()
        .child(dot(follows, paint))
        .child(drawn)
}

/// A ruled bar that comes out of the edge above it, with a cap at its end
fn drawbar(bounds: Bounds<Pixels>, share: f32, look: &Dial, window: &mut Window) {
    let out = share * DRAWBAR;
    let mut bar = |x: f32, y: f32, width: f32, height: f32, color: Hsla| {
        let at = bounds.origin + point(px(x), px(y));
        window.paint_quad(fill(Bounds::new(at, size(px(width), px(height))), color));
    };
    let solid = |color: u32| Hsla::from(rgb(color));
    bar(6.0, 0.0, 12.0, 80.0, hsla(0.0, 0.0, 0.0, 0.32));
    bar(7.0, 0.0, 10.0, out, solid(look.light));
    let mut mark = out - 7.0;
    while mark > 0.0 {
        bar(7.0, mark, 10.0, 1.0, hsla(0.0, 0.0, 0.0, 0.55));
        mark -= 7.0;
    }
    bar(0.0, 0.0, 24.0, 3.0, solid(look.rim));
    bar(0.0, out + 2.0, 24.0, 22.0, hsla(0.0, 0.0, 0.0, 0.4));
    bar(0.0, out, 24.0, 22.0, solid(look.rim));
    bar(1.0, out + 1.0, 22.0, 20.0, solid(look.cap));
    bar(1.0, out + 1.0, 22.0, 6.0, hsla(0.0, 0.0, 1.0, 0.35));
    bar(1.0, out + 16.0, 22.0, 5.0, hsla(0.0, 0.0, 0.0, 0.18));
}

pub type Chosen = Rc<dyn Fn(usize, &mut Window, &mut App)>;

/// A switch between two positions, with its lamp
pub fn switch(
    id: impl Into<ElementId>,
    (label, options): (&'static str, &'static [&'static str]),
    at: usize,
    disabled: bool,
    paint: &Paint,
    choose: Chosen,
) -> impl IntoElement {
    let on = at == 1;
    let focus = rgb(paint.focus);
    div()
        .id(id)
        .role(Role::Switch)
        .aria_label(label)
        .aria_value(options[at])
        .aria_toggled(if on {
            accesskit::Toggled::True
        } else {
            accesskit::Toggled::False
        })
        .test_support()
        .tab_index(0)
        .w(px(52.0))
        .h(px(44.0))
        .flex()
        .flex_col()
        .items_center()
        .justify_center()
        .gap(px(3.0))
        .border_1()
        .border_color(rgb(paint.control))
        .bg(rgb(paint.field))
        .text_size(px(NAME))
        .line_height(px(14.0))
        .font_weight(FontWeight::BOLD)
        .focus_visible(move |style| style.border_2().border_color(focus))
        .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
        .map(|this| {
            if disabled {
                this.opacity(0.45)
            } else {
                this.on_click(move |_, window, cx| choose(1 - at, window, cx))
            }
        })
        .child(
            div()
                .w(px(16.0))
                .h(px(6.0))
                .border_1()
                .border_color(rgb(BLACK))
                .bg(rgb(if on { paint.accent } else { paint.line })),
        )
        .child(options[at])
}

/// A control with positions, with the space above its name
pub fn option(follows: Follows, control: impl IntoElement, paint: &Paint) -> Div {
    let dot = div().absolute().top(px(-10.0)).child(dot(follows, paint));
    div()
        .relative()
        .flex()
        .flex_col()
        .items_center()
        .pb(px(6.0))
        .child(dot)
        .child(control)
}
