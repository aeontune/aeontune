//! A knob as the studio has it: a pointer and a drag, the arrow keys, Home and End, and its name
//! and value for a screen reader.

use gpui_kit::*;

pub type Grab = std::rc::Rc<dyn Fn(Point<Pixels>, &mut Window, &mut App)>;
pub type Change = std::rc::Rc<dyn Fn(f32, &mut Window, &mut App)>;

const SWEEP: f32 = 270.0;

#[derive(IntoElement)]
pub struct Knob {
    pub name: &'static str,
    /// From 0 to 1
    pub value: f32,
    pub focus: FocusHandle,
    pub change: Change,
    pub grab: Grab,
}

impl RenderOnce for Knob {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Knob {
            name,
            value,
            focus,
            change,
            grab,
        } = self;
        let step = |by: f32| {
            let change = change.clone();
            move |_: Option<&accesskit::ActionData>, window: &mut Window, cx: &mut App| {
                change((value + by).clamp(0.0, 1.0), window, cx)
            }
        };
        let keys = change.clone();
        div()
            .id(name)
            .role(Role::Slider)
            .aria_label(name)
            .aria_numeric_value(f64::from(value * 100.0).round())
            .aria_min_numeric_value(0.0)
            .aria_max_numeric_value(100.0)
            .on_a11y_action(AccessibleAction::Increment, step(0.05))
            .on_a11y_action(AccessibleAction::Decrement, step(-0.05))
            .test_support()
            .track_focus(&focus)
            .tab_stop(true)
            .focus_visible(|style| style.border_color(rgb(0x6d4aff)))
            .border_2()
            .border_color(transparent_black())
            .w(px(56.0))
            .flex()
            .flex_col()
            .items_center()
            .on_mouse_down(MouseButton::Left, move |event, window, cx| {
                grab(event.position, window, cx)
            })
            .on_key_down(move |event, window, cx| {
                let next = match event.keystroke.key.as_str() {
                    "up" | "right" => value + 0.05,
                    "down" | "left" => value - 0.05,
                    "home" => 0.0,
                    "end" => 1.0,
                    _ => return,
                };
                cx.stop_propagation();
                keys(next.clamp(0.0, 1.0), window, cx);
            })
            .child(
                canvas(
                    |_, _, _| (),
                    move |bounds, (), window, _| cap(bounds, value, window),
                )
                .size(px(36.0)),
            )
            .child(div().text_size(px(10.0)).whitespace_nowrap().child(name))
    }
}

/// The skirt, the lit cap and the pointer
fn cap(bounds: Bounds<Pixels>, value: f32, window: &mut Window) {
    let radius = bounds.size.width / 2.0;
    let center = bounds.center();
    window.paint_quad(quad(
        bounds,
        radius,
        linear_gradient(
            160.0,
            linear_color_stop(rgb(0x565b66), 0.0),
            linear_color_stop(rgb(0x14161a), 1.0),
        ),
        px(1.0),
        rgb(0x08090b),
        BorderStyle::default(),
    ));
    let inner = Bounds::centered_at(center, size(radius * 1.35, radius * 1.35));
    window.paint_quad(quad(
        inner,
        radius,
        linear_gradient(
            160.0,
            linear_color_stop(rgb(0x3b3f48), 0.0),
            linear_color_stop(rgb(0x1d2025), 1.0),
        ),
        px(0.0),
        transparent_black(),
        BorderStyle::default(),
    ));
    let angle = (-SWEEP / 2.0 + value * SWEEP - 90.0).to_radians();
    let at = |share: f32| {
        point(
            center.x + radius * (angle.cos() * share),
            center.y + radius * (angle.sin() * share),
        )
    };
    let mut pointer = PathBuilder::stroke(px(2.5));
    pointer.move_to(at(0.25));
    pointer.line_to(at(0.9));
    if let Ok(path) = pointer.build() {
        window.paint_path(path, rgb(0xffd23e));
    }
}
