//! The hardest parts of the interface in one window: a long timeline, a piano roll, an instrument
//! module with knobs and a text field. It is a trial of GPUI and plays nothing.

mod colors;
mod demo;
mod knob;
#[cfg(feature = "perf")]
mod perf;
#[cfg(test)]
mod tests;

use self::colors::{Colors, DARK, LIGHT};
use self::demo::{BARS, Clip, TRACKS};
use self::knob::Knob;
use gpui_kit::component::input::{Input, InputState};
use gpui_kit::component::{Theme, ThemeMode};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::rc::Rc;

const HEADER: f32 = 180.0;
pub const ROW: f32 = 44.0;
const PALETTE: [u32; 6] = [0x7c5cff, 0x12a594, 0xe5a000, 0xd6409f, 0x3e8bff, 0x5da83a];
const KNOBS: [&str; 12] = [
    "Cutoff",
    "Resonance",
    "Env mod",
    "Decay",
    "Sub",
    "Drive",
    "Rate",
    "Depth",
    "Attack",
    "Release",
    "Spread",
    "Mix",
];
const PROGRAMS: [&str; 6] = [
    "Sub Bass",
    "Reese",
    "Wobble",
    "Dark Pad",
    "Rave Stab",
    "Riser",
];

enum Hold {
    Clip {
        clip: usize,
        from: Point<Pixels>,
        bar: f32,
        track: usize,
    },
    Knob {
        knob: usize,
        from: Point<Pixels>,
        value: f32,
    },
}

pub struct Studio {
    pub clips: Vec<Rc<Clip>>,
    pub selected: usize,
    /// Left and top of the view in pixels
    pub scroll: Point<f32>,
    /// Pixels of a bar
    pub zoom: f32,
    pub knobs: [f32; KNOBS.len()],
    focus: Vec<FocusHandle>,
    pub program: usize,
    pub name: Entity<InputState>,
    pub dark: bool,
    hold: Option<Hold>,
    /// Clips that the last frame had as elements
    pub drawn: usize,
    #[cfg(feature = "perf")]
    pub perf: Option<self::perf::Perf>,
    #[cfg(feature = "perf")]
    pub held: Option<usize>,
}

fn is_dark(window: &Window) -> bool {
    matches!(
        window.appearance(),
        WindowAppearance::Dark | WindowAppearance::VibrantDark
    )
}

fn mode(dark: bool) -> ThemeMode {
    if dark {
        ThemeMode::Dark
    } else {
        ThemeMode::Light
    }
}

impl Studio {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe_window_appearance(window, |this, window, cx| {
            this.show(is_dark(window), cx);
        })
        .detach();
        Theme::change(mode(is_dark(window)), None, cx);
        Self {
            dark: is_dark(window),
            clips: demo::clips().into_iter().map(Rc::new).collect(),
            selected: 0,
            scroll: point(0.0, 0.0),
            zoom: 60.0,
            knobs: std::array::from_fn(|at| 0.2 + at as f32 * 0.06),
            focus: KNOBS.iter().map(|_| cx.focus_handle()).collect(),
            program: 1,
            name: cx.new(|cx| InputState::new(window, cx).default_value("Reese bass")),
            hold: None,
            drawn: 0,
            #[cfg(feature = "perf")]
            perf: self::perf::Perf::asked(),
            #[cfg(feature = "perf")]
            held: None,
        }
    }

    /// Light or dark, for the studio and the fields of the kit
    pub fn show(&mut self, dark: bool, cx: &mut Context<Self>) {
        if self.dark != dark {
            self.dark = dark;
            Theme::change(mode(dark), None, cx);
            cx.notify();
        }
    }

    pub fn colors(&self) -> &'static Colors {
        if self.dark { &DARK } else { &LIGHT }
    }

    pub fn scroll_by(&mut self, x: f32, y: f32) {
        self.scroll.x = (self.scroll.x - x).clamp(0.0, BARS as f32 * self.zoom);
        self.scroll.y = (self.scroll.y - y).clamp(0.0, TRACKS as f32 * ROW);
    }

    /// Zoom around a place of the view, which stays where it is.
    pub fn zoom_by(&mut self, factor: f32, at: f32) {
        let bar = (self.scroll.x + at) / self.zoom;
        self.zoom = (self.zoom * factor).clamp(8.0, 600.0);
        self.scroll.x = (bar * self.zoom - at).clamp(0.0, BARS as f32 * self.zoom);
    }

    pub fn move_clip(&mut self, id: usize, bar: f32, track: usize) {
        let old = &self.clips[id];
        let notes = old.notes.iter().map(|note| demo::Note { ..*note });
        self.clips[id] = Rc::new(Clip {
            id,
            bar: bar.clamp(0.0, BARS as f32 - old.bars),
            track: track.min(TRACKS - 1),
            bars: old.bars,
            notes: notes.collect(),
        });
    }

    fn pointer(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) {
        match self.hold {
            Some(Hold::Clip {
                clip,
                from,
                bar,
                track,
            }) => {
                let bars = f32::from(at.x - from.x) / self.zoom;
                let rows = (f32::from(at.y - from.y) / ROW).round() as isize;
                let bar = (bar + bars).round();
                let track = track.saturating_add_signed(rows);
                self.move_clip(clip, bar, track);
            }
            Some(Hold::Knob { knob, from, value }) => {
                let moved = f32::from(at.x - from.x) + f32::from(from.y - at.y);
                self.knobs[knob] = (value + moved / 160.0).clamp(0.0, 1.0);
            }
            None => return,
        }
        cx.notify();
    }

    fn timeline(&mut self, width: f32, height: f32, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = self.colors();
        let (scroll, zoom) = (self.scroll, self.zoom);
        let first = (scroll.y / ROW) as usize;
        let rows = first..(first + (height / ROW) as usize + 2).min(TRACKS);
        let bars = scroll.x / zoom..(scroll.x + width) / zoom;
        let shown: Vec<_> = self
            .clips
            .iter()
            .filter(|clip| {
                rows.contains(&clip.track)
                    && clip.bar < bars.end
                    && clip.bar + clip.bars > bars.start
            })
            .cloned()
            .collect();
        self.drawn = shown.len();
        let selected = self.selected;
        let grid = canvas(
            |_, _, _| (),
            move |bounds, (), window, _| {
                let mut bar = bars.start.floor();
                // A line for every bar, or for every fourth where they are narrow
                let step = if zoom < 20.0 { 4.0 } else { 1.0 };
                bar -= bar % step;
                while bar < bars.end {
                    let x = bounds.left() + px(bar * zoom - scroll.x);
                    let strong = bar % 4.0 == 0.0;
                    let line =
                        Bounds::new(point(x, bounds.top()), size(px(1.0), bounds.size.height));
                    window.paint_quad(fill(
                        line,
                        rgb(if strong { colors.bar } else { colors.line }),
                    ));
                    bar += step;
                }
            },
        )
        .absolute()
        .size_full();
        div()
            .id("timeline")
            .role(Role::Grid)
            .aria_label("Timeline")
            .aria_row_count(TRACKS)
            .relative()
            .h(px(height))
            .w_full()
            .overflow_hidden()
            .bg(rgb(colors.timeline))
            .on_scroll(cx.listener(|this, event: &ScrollEvent, _, cx| {
                let by = event.delta.pixel_delta(px(20.0));
                if event.modifiers.control {
                    let at = f32::from(event.position.x) - HEADER;
                    this.zoom_by((f32::from(by.y) * 0.01).exp(), at);
                } else {
                    this.scroll_by(f32::from(by.x), f32::from(by.y));
                }
                cx.notify();
            }))
            .on_pinch(cx.listener(|this, event: &PinchEvent, _, cx| {
                this.zoom_by(1.0 + event.delta, f32::from(event.position.x) - HEADER);
                cx.notify();
            }))
            .child(
                div()
                    .absolute()
                    .left(px(HEADER))
                    .right_0()
                    .h_full()
                    .overflow_hidden()
                    .child(grid)
                    .children(shown.into_iter().map(|clip| {
                        let color = PALETTE[clip.track % PALETTE.len()];
                        let id = clip.id;
                        let notes = clip.clone();
                        div()
                            .id(("clip", id))
                            .role(Role::GridCell)
                            .aria_label(format!(
                                "Pattern of track {} at bar {}",
                                clip.track + 1,
                                clip.bar as usize + 1
                            ))
                            .aria_selected(id == selected)
                            .test_support()
                            .absolute()
                            .left(px(clip.bar * zoom - scroll.x))
                            .top(px(clip.track as f32 * ROW - scroll.y + 2.0))
                            .w(px(clip.bars * zoom - 1.0))
                            .h(px(ROW - 4.0))
                            .overflow_hidden()
                            .border_1()
                            .border_color(rgb(if id == selected {
                                colors.selected
                            } else {
                                color
                            }))
                            .bg(rgb(color).opacity(colors.clip))
                            .on_mouse_down(
                                MouseButton::Left,
                                cx.listener(move |this, event: &MouseDownEvent, _, cx| {
                                    let clip = &this.clips[id];
                                    this.hold = Some(Hold::Clip {
                                        clip: id,
                                        from: event.position,
                                        bar: clip.bar,
                                        track: clip.track,
                                    });
                                    this.selected = id;
                                    cx.notify();
                                }),
                            )
                            .child(
                                canvas(
                                    |_, _, _| (),
                                    move |bounds, (), window, _| {
                                        let step = bounds.size.width / (notes.bars * 16.0);
                                        for note in &notes.notes {
                                            let y = bounds.size.height * (0.9 - note.pitch * 0.8);
                                            let origin = bounds.origin + point(step * note.step, y);
                                            let size =
                                                size((step * note.length).max(px(1.0)), px(2.0));
                                            window.paint_quad(fill(
                                                Bounds::new(origin, size),
                                                rgb(color),
                                            ));
                                        }
                                    },
                                )
                                .size_full(),
                            )
                    })),
            )
            .children(rows.map(|track| {
                div()
                    .id(("track", track))
                    .role(Role::RowHeader)
                    .aria_label(format!("Track {}", track + 1))
                    .absolute()
                    .left_0()
                    .top(px(track as f32 * ROW - scroll.y))
                    .w(px(HEADER))
                    .h(px(ROW))
                    .border_1()
                    .border_color(rgb(colors.edge))
                    .border_l_8()
                    .bg(rgb(colors.header))
                    .px_2()
                    .text_size(px(12.0))
                    .child(format!("{:02}  Track {}", track + 1, track + 1))
            }))
    }

    #[cfg(feature = "perf")]
    fn overlay(&self) -> Option<impl IntoElement + use<>> {
        self::perf::display(self)
    }

    #[cfg(not(feature = "perf"))]
    fn overlay(&self) -> Option<Div> {
        None
    }

    fn piano_roll(&self) -> impl IntoElement {
        let colors = self.colors();
        let clip = self.clips[self.selected].clone();
        let color = PALETTE[clip.track % PALETTE.len()];
        div()
            .id("piano-roll")
            .role(Role::Grid)
            .aria_label("Piano roll")
            .flex_1()
            .h_full()
            .overflow_hidden()
            .child(
                canvas(
                    |_, _, _| (),
                    move |bounds, (), window, _| {
                        let row = bounds.size.height / 24.0;
                        for key in 0..24 {
                            let black = [1, 3, 6, 8, 10].contains(&(key % 12));
                            let top = bounds.top() + row * (23 - key) as f32;
                            let line = Bounds::new(
                                point(bounds.left(), top),
                                size(bounds.size.width, row - px(1.0)),
                            );
                            window.paint_quad(fill(
                                line,
                                rgb(if black {
                                    colors.black_key
                                } else {
                                    colors.white_key
                                }),
                            ));
                        }
                        let step = bounds.size.width / (clip.bars * 16.0);
                        for at in 0..=(clip.bars as usize * 16) {
                            let x = bounds.left() + step * at as f32;
                            let line = Bounds::new(
                                point(x, bounds.top()),
                                size(px(1.0), bounds.size.height),
                            );
                            window.paint_quad(fill(
                                line,
                                rgb(if at % 4 == 0 { colors.bar } else { colors.line }),
                            ));
                        }
                        for note in &clip.notes {
                            let key = (note.pitch * 23.0).round();
                            let place = Bounds::new(
                                point(
                                    bounds.left() + step * note.step,
                                    bounds.top() + row * (23.0 - key),
                                ),
                                size(step * note.length, row - px(1.0)),
                            );
                            window.paint_quad(quad(
                                place,
                                px(0.0),
                                rgb(color),
                                px(1.0),
                                rgb(colors.edge),
                                BorderStyle::default(),
                            ));
                        }
                    },
                )
                .size_full(),
            )
    }

    fn module(&mut self, cx: &mut Context<Self>) -> impl IntoElement {
        let knobs = KNOBS.iter().enumerate().map(|(at, name)| {
            let (changed, grabbed) = (cx.entity().downgrade(), cx.entity().downgrade());
            let value = self.knobs[at];
            Knob {
                name,
                value,
                focus: self.focus[at].clone(),
                change: Rc::new(move |value, _, cx| {
                    let _ = changed.update(cx, |this, cx| {
                        this.knobs[at] = value;
                        cx.notify();
                    });
                }),
                grab: Rc::new(move |from, _, cx| {
                    let _ = grabbed.update(cx, |this, _| {
                        this.hold = Some(Hold::Knob {
                            knob: at,
                            from,
                            value,
                        });
                    });
                }),
            }
        });
        let (program, colors) = (self.program, self.colors());
        div()
            .id("module")
            .role(Role::Group)
            .aria_label("Ukko")
            .w(px(420.0))
            .h_full()
            .border_1()
            .border_color(rgb(0x08090b))
            .bg(linear_gradient(
                180.0,
                linear_color_stop(rgb(0x4a505c), 0.0),
                linear_color_stop(rgb(0x2a2e36), 1.0),
            ))
            .text_color(rgb(0xf1f2f6))
            .child(
                div()
                    .h(px(22.0))
                    .px_2()
                    .bg(rgb(0xffd23e))
                    .text_color(rgb(0x14161a))
                    .text_size(px(12.0))
                    .child("UKKO"),
            )
            .child(
                div().p_2().text_color(rgb(colors.text)).child(
                    div()
                        .bg(rgb(colors.page))
                        .child(Input::new(&self.name).aria_label("Name of the track")),
                ),
            )
            .child(div().flex().flex_wrap().gap_2().p_2().children(knobs))
            .child(
                div()
                    .id("programs")
                    .role(Role::ListBox)
                    .aria_label("Program")
                    .mx_2()
                    .flex()
                    .flex_wrap()
                    .bg(rgb(0x10140d))
                    .text_color(rgb(0xffd23e))
                    .text_size(px(12.0))
                    .children(PROGRAMS.iter().enumerate().map(|(at, name)| {
                        div()
                            .id(("program", at))
                            .role(Role::ListBoxOption)
                            .aria_label(*name)
                            .aria_selected(at == program)
                            .test_support()
                            .w(px(128.0))
                            .px_2()
                            .when(at == program, |row| {
                                row.bg(rgb(0xffd23e)).text_color(rgb(0x10140d))
                            })
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.program = at;
                                cx.notify();
                            }))
                            .child(*name)
                    })),
            )
    }
}

impl Render for Studio {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        #[cfg(feature = "perf")]
        self::perf::frame(self, window, cx);
        let colors = self.colors();
        let view = window.viewport_size();
        let (width, height) = (f32::from(view.width), f32::from(view.height));
        let editors = 300.0;
        div()
            .id("studio")
            .role(Role::Application)
            .aria_label("AeonTune")
            .size_full()
            .flex()
            .flex_col()
            .bg(rgb(colors.page))
            .text_color(rgb(colors.text))
            .on_mouse_move(
                cx.listener(|this, event: &MouseMoveEvent, _, cx| this.pointer(event.position, cx)),
            )
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _, _, _| this.hold = None),
            )
            .child(self.timeline(width, (height - editors).max(ROW), cx))
            .child(
                div()
                    .h(px(editors))
                    .flex()
                    .child(self.module(cx))
                    .child(self.piano_roll()),
            )
            .children(self.overlay())
    }
}
