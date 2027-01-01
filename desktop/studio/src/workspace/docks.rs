//! The studio: the timeline with the panels below and beside it, which are moved by their names and
//! resized by their edges

use super::*;
use crate::controls::settled_press;

/// The most of the window that the panels beside the timeline take
const SIDE: f32 = 0.6;
/// In a window that is narrower, all panels stand below the timeline.
const NARROW: f32 = 900.0;
/// The most of the height of the window that a row of instruments takes
const TALLEST: f32 = 0.75;
/// The part of the studio at its right and lower edge where a panel can be dropped
const DROP: f32 = 0.32;
/// Pixels that the pointer moves before a press on a name becomes a drag
const DRAG_START: f32 = 5.0;
/// Pixels for each press of an arrow key
const KEY_STEP: f32 = 16.0;
/// How wide an edge is that can be dragged. It covers the space between two panels.
const HOLD: f32 = 10.0;

/// A panel that is dragged, and where it would land
pub struct Moving {
    panel: Panel,
    dock: Dock,
    before: Option<Panel>,
    zone: Bounds<Pixels>,
}

/// The side of a panel whose edge is dragged. Away from the panel makes it larger.
#[derive(Clone, Copy, PartialEq)]
enum Side {
    Top,
    Bottom,
    Left,
}

impl Side {
    fn grown(self, by: Point<Pixels>) -> f32 {
        match self {
            Self::Top => -f32::from(by.y),
            Self::Bottom => f32::from(by.y),
            Self::Left => -f32::from(by.x),
        }
    }

    /// The keys that make the panel larger and smaller
    fn keys(self) -> [&'static str; 2] {
        match self {
            Self::Top => ["up", "down"],
            Self::Bottom => ["down", "up"],
            Self::Left => ["left", "right"],
        }
    }
}

impl Workspace {
    /// Measure the window: the lanes take what the panels below leave. Where that is too little, the
    /// page scrolls and the lanes take a share of it.
    pub(super) fn measure(&self, window: &Window, cx: &mut Context<Self>) -> Places {
        let size_of = window.viewport_size();
        let (wide, high) = (f32::from(size_of.width), f32::from(size_of.height));
        let full = (wide - 2.0 * MARGIN).max(1.0);
        let session = self.session.clone();
        let (places, side, rack_height) = {
            let panels = &session.read(cx).panels;
            let mut places = panels.places().to_vec();
            if wide <= NARROW {
                places
                    .iter_mut()
                    .for_each(|place| place.dock = Dock::Bottom);
            }
            let beside = places.iter().any(|place| place.dock == Dock::Side);
            let side = beside.then(|| panels.size(Extent::SideWidth).min(full * SIDE).round());
            (places, side, panels.size(Extent::RackHeight))
        };
        let main = full - side.map_or(0.0, |side| side + GAP);
        let room = |place: &Placement| match (place.dock, side) {
            (Dock::Side, Some(side)) => side - 2.0 * EDGE,
            _ => main - 2.0 * EDGE,
        };

        let open = session.read(cx).open();
        self.opened.update(cx, |opened, _| opened.follow(open));
        self.timeline
            .update(cx, |timeline, cx| timeline.follow(session.read(cx)));
        let mut spots = Vec::new();
        for place in places {
            let inside = match place.panel {
                Panel::Rack => self.rack.update(cx, |rack, cx| {
                    rack.room = Room {
                        width: room(&place) - 2.0 * GAP_IN_RACK,
                        row: rack_height.min(high * TALLEST) - 2.0 * GAP_IN_RACK,
                        stacked: place.dock == Dock::Side,
                    };
                    rack.height(window, cx) + 2.0 * GAP_IN_RACK
                }),
                Panel::Mixer => {
                    let opened = self.opened.read(cx);
                    opened.height(session.read(cx), room(&place))
                }
            };
            let body = if place.folded { 0.0 } else { inside };
            spots.push(Spot {
                place,
                top: 0.0,
                height: EDGE * 2.0 + PANEL_BAR + body,
                inside,
            });
        }

        let chrome = EDGE * 2.0 + PANEL_BAR + RULER + OVERVIEW;
        let page = high - (MARGIN + TRANSPORT + GAP);
        let below = spots.iter().filter(|spot| spot.place.dock == Dock::Bottom);
        let below: f32 = below.map(|spot| GAP + spot.height).sum();
        let left = page - chrome - below - MARGIN;
        let fits = left >= LOWEST;
        let height = if fits {
            left
        } else {
            let rows = self.timeline.read(cx).view.content;
            rows.min(page * LANES).max(LOWEST)
        };
        let (mut bottom, mut beside) = (chrome + height + GAP, 0.0);
        for spot in &mut spots {
            let next = match spot.place.dock {
                Dock::Bottom => &mut bottom,
                Dock::Side => &mut beside,
            };
            spot.top = *next;
            *next += spot.height + GAP;
        }
        let places = Places {
            lanes: size((main - 2.0 * EDGE - NAMES).max(1.0), height),
            fits,
            main,
            side,
            panels: spots,
            below: EDGE + PANEL_BAR + self.opened.read(cx).strips(session.read(cx)),
        };
        let rack_top = places.of(Panel::Rack).top;
        self.rack.update(cx, |this, _| {
            this.top = rack_top + EDGE + PANEL_BAR + GAP_IN_RACK
        });
        places
    }

    /// Show the panel that has opened below the channels.
    pub(super) fn reveal_mixer(&mut self, window: &Window, cx: &mut Context<Self>) {
        let places = self.measure(window, cx);
        let mixer = places.of(Panel::Mixer);
        let end = mixer.top + mixer.height + MARGIN;
        let seen = f32::from(window.viewport_size().height) - (MARGIN + TRANSPORT + GAP);
        let from = -f32::from(self.page.offset().y);
        if end > from + seen {
            let to = (end - seen).min(mixer.top + places.below);
            self.page.set_offset(point(px(0.0), px(-to)));
        }
    }

    /// Open a panel and go to it, or fold the one that is in view.
    pub(super) fn show_panel(&mut self, panel: Panel, window: &Window, cx: &mut Context<Self>) {
        let places = self.measure(window, cx);
        let Spot { place, top, .. } = *places.of(panel);
        let from = -f32::from(self.page.offset().y);
        let seen = f32::from(self.page.bounds().size.height);
        let folds = !place.folded && top >= from - PANEL_BAR && top < from + seen / 2.0;
        self.fold(panel, folds, cx);
        if !folds {
            // Measured again, as the lanes give room to a panel that opens.
            let top = self.measure(window, cx).of(panel).top;
            self.page.set_offset(point(px(0.0), px(-top)));
        }
    }

    fn fold(&mut self, panel: Panel, folded: bool, cx: &mut Context<Self>) {
        self.session
            .update(cx, |session, _| session.panels.fold(panel, folded));
        cx.notify();
    }

    fn dock(&mut self, panel: Panel, dock: Dock, before: Option<Panel>, cx: &mut Context<Self>) {
        self.session.update(cx, |session, _| {
            session.panels.move_to(panel, dock, before);
        });
        cx.notify();
    }

    /// Where a panel lands that is let go at a point of the window
    fn target(
        &self,
        panel: Panel,
        at: Point<Pixels>,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Moving {
        let places = self.measure(window, cx);
        let page = self.page.bounds();
        let (wide, high) = (page.size.width, page.size.height);
        let narrow = f32::from(window.viewport_size().width) <= NARROW;
        let dock = if !narrow && at.x > page.right() - wide * DROP {
            Dock::Side
        } else {
            Dock::Bottom
        };
        let start = page.top() + self.page.offset().y;
        let others = places.panels.iter().filter(|spot| {
            let place = spot.place;
            place.panel != panel && place.dock == dock
        });
        let before = others
            .filter(|spot| at.y < start + px(spot.top + spot.height / 2.0))
            .map(|spot| spot.place.panel)
            .next();
        let zone = match dock {
            Dock::Side => Bounds::new(
                point(page.right() - wide * DROP, page.top()),
                size(wide * DROP, high),
            ),
            Dock::Bottom => Bounds::new(
                point(page.left(), page.bottom() - high * DROP),
                size(wide, high * DROP),
            ),
        };
        Moving {
            panel,
            dock,
            before,
            zone,
        }
    }

    /// Where the dragged panel would land
    pub(super) fn zone(&self) -> Option<impl IntoElement + use<>> {
        let zone = self.moving.as_ref()?.zone;
        let focus = self.colors().focus;
        Some(
            div()
                .absolute()
                .left(zone.left())
                .top(zone.top())
                .w(zone.size.width)
                .h(zone.size.height)
                .border_2()
                .border_dashed()
                .border_color(rgb(focus))
                .bg(rgba(focus << 8 | 0x38)),
        )
    }

    /// The name of a panel, which moves it
    fn grip(&self, panel: Panel, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let (this, drags, colors) = (cx.entity().downgrade(), self.drags.clone(), self.colors());
        div()
            .id(("panel-grip", panel as usize))
            .test_support()
            .flex_1()
            .h_full()
            .flex()
            .items_center()
            .gap(px(6.0))
            .cursor(CursorStyle::OpenHand)
            .text_size(px(11.0))
            .font_weight(FontWeight::MEDIUM)
            .on_mouse_down(MouseButton::Left, move |event, window, _| {
                window.prevent_default();
                let from = event.position;
                let (moved, dropped) = (this.clone(), this.clone());
                drags.carry(
                    move |at, window, cx| {
                        let way = at - from;
                        let far = f32::from(way.x).hypot(f32::from(way.y));
                        let _ = moved.update(cx, |this, cx| {
                            if this.moving.is_some() || far >= DRAG_START {
                                this.moving = Some(this.target(panel, at, window, cx));
                                cx.notify();
                            }
                        });
                    },
                    move |cx| {
                        let _ = dropped.update(cx, |this, cx| {
                            if let Some(moving) = this.moving.take() {
                                this.dock(moving.panel, moving.dock, moving.before, cx);
                            }
                        });
                    },
                );
            })
            .child(icon("grip", rgb(colors.quiet)).size(px(12.0)))
            .child(panel.name().to_uppercase())
    }

    /// An edge that sets a size: drag it, or use the arrow keys, Home and End.
    fn edge(
        &self,
        id: (&'static str, usize),
        extent: Extent,
        side: Side,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let colors = self.colors();
        let size = self.session.read(cx).panels.size(extent);
        let name = match extent {
            Extent::RackHeight => "Height of Instruments",
            Extent::SideWidth => "Width of the panels beside the timeline",
        };
        let focus = rgb(colors.focus);
        let lit = rgba(colors.focus << 8 | 0x60);
        let (this, drags) = (cx.entity().downgrade(), self.drags.clone());
        let upright = side == Side::Left;
        let (long, thin) = (px(36.0), px(2.0));
        settled_press(id, name, colors)
            .role(Role::Splitter)
            .aria_value(format!("{size} pixels"))
            .absolute()
            .justify_center()
            .map(|edge| match side {
                Side::Top => edge.left_0().right_0().h(px(HOLD)).top(px(-HOLD + 1.0)),
                Side::Bottom => edge.left_0().right_0().h(px(HOLD)).bottom(px(-HOLD + 1.0)),
                Side::Left => edge.top_0().bottom_0().w(px(HOLD)).left(px(-HOLD + 1.0)),
            })
            .cursor(if upright {
                CursorStyle::ResizeLeftRight
            } else {
                CursorStyle::ResizeUpDown
            })
            .hover(move |style| style.bg(lit))
            .focus_visible(move |style| style.border_2().border_color(focus).bg(lit))
            .on_key_down(cx.listener(move |this, event: &KeyDownEvent, _, cx| {
                let (least, most, _) = extent.limits();
                let [larger, smaller] = side.keys();
                let next = match event.keystroke.key.as_str() {
                    key if key == larger => size + KEY_STEP,
                    key if key == smaller => size - KEY_STEP,
                    "home" => least,
                    "end" => most,
                    _ => return,
                };
                cx.stop_propagation();
                this.resize(extent, next, cx);
                this.session.read(cx).panels.keep();
            }))
            .on_mouse_down(MouseButton::Left, move |event, _, _| {
                let from = event.position;
                let (moved, dropped) = (this.clone(), this.clone());
                drags.carry(
                    move |at, _, cx| {
                        let next = size + side.grown(at - from);
                        let _ = moved.update(cx, |this, cx| this.resize(extent, next, cx));
                    },
                    move |cx| {
                        let _ = dropped.update(cx, |this, cx| {
                            this.session.read(cx).panels.keep();
                        });
                    },
                );
            })
            .child(
                div()
                    .bg(rgb(colors.control))
                    .w(if upright { thin } else { long })
                    .h(if upright { long } else { thin }),
            )
    }

    fn resize(&mut self, extent: Extent, size: f32, cx: &mut Context<Self>) {
        self.session
            .update(cx, |session, _| session.panels.resize(extent, size));
        self.rack.update(cx, |_, cx| cx.notify());
        cx.notify();
    }

    /// A button in the bar of a panel
    fn tool<Id: Into<ElementId>>(&self, id: Id, name: String, shape: &str) -> impl Plate + use<Id> {
        let colors = self.colors();
        button(id.into(), name, colors)
            .size(px(PANEL_BAR - 1.0))
            .border_color(transparent_black())
            .bg(transparent_black())
            .child(icon(shape, rgb(colors.ink)))
    }

    fn panel(
        &self,
        spot: &Spot,
        places: &Places,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let colors = self.colors();
        let Placement {
            panel,
            dock,
            folded,
        } = spot.place;
        let name = panel.name();
        let other = dock.other();
        let (where_to, docks) = match other {
            Dock::Side => ("beside", f32::from(window.viewport_size().width) > NARROW),
            Dock::Bottom => ("below", true),
        };
        let fold = format!("{} {name}", if folded { "Expand" } else { "Collapse" });
        let fold = self
            .tool(
                match panel {
                    Panel::Rack => "fold-rack",
                    Panel::Mixer => "fold-mixer",
                },
                fold,
                if folded { "plus" } else { "minus" },
            )
            .aria_expanded(!folded)
            .on_click(cx.listener(move |this, _, _, cx| this.fold(panel, !folded, cx)));
        let body = (!folded).then(|| match panel {
            Panel::Rack => {
                // It is drawn again only when it changes or moves, as it has hundreds of knobs.
                let height = spot.inside - 2.0 * GAP_IN_RACK;
                let modules = AnyView::from(self.rack.clone())
                    .cached(StyleRefinement::default().w_full().h(px(height)));
                div()
                    .p(px(GAP_IN_RACK))
                    .bg(rgb(colors.inset))
                    .child(modules)
            }
            Panel::Mixer => {
                let mixer = Mixer {
                    session: &self.session,
                    opened: &self.opened,
                    drags: &self.drags,
                    colors,
                    scroll: &self.channels,
                    width: match (dock, places.side) {
                        (Dock::Side, Some(side)) => side - 2.0 * EDGE,
                        _ => places.main - 2.0 * EDGE,
                    },
                };
                // Its meters move with every frame, so it is made only where it can be seen.
                let seen = self.page.bounds().size.height - self.page.offset().y;
                let shown = self.page.bounds().size.height == px(0.0) || px(spot.top) < seen;
                div()
                    .h(px(spot.inside))
                    .children(shown.then(|| mixer.draw(cx)))
            }
        });
        let plate = self
            .plate()
            .child(
                self.bar()
                    .child(self.grip(panel, cx))
                    .children(docks.then(|| {
                        self.tool(
                            ("dock", panel as usize),
                            format!("Dock {name} {where_to} the timeline"),
                            other.id(),
                        )
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.dock(panel, other, None, cx);
                        }))
                    }))
                    .child(fold),
            )
            .children(body);
        let edge = match (dock, panel) {
            (Dock::Side, _) => Some((Extent::SideWidth, Side::Left)),
            // The edge that follows the pointer: where the page has room, the instruments grow up.
            (Dock::Bottom, Panel::Rack) if !folded => Some((
                Extent::RackHeight,
                if places.fits { Side::Top } else { Side::Bottom },
            )),
            _ => None,
        };
        let moving = self.moving.as_ref().is_some_and(|x| x.panel == panel);
        div()
            .id(("panel", panel as usize))
            .role(Role::Region)
            .aria_label(format!("{name} panel"))
            .test_support()
            .flex_none()
            .relative()
            .h(px(spot.height))
            .when(moving, |this| this.opacity(0.55))
            .child(plate)
            .children(
                edge.map(|(extent, side)| self.edge(("edge", panel as usize), extent, side, cx)),
            )
    }

    /// The strip with the name of a panel
    fn bar(&self) -> Div {
        div()
            .h(px(PANEL_BAR))
            .flex_none()
            .pl(px(10.0))
            .flex()
            .items_center()
            .border_b_1()
            .border_color(rgb(self.colors().line))
    }

    pub(super) fn studio(
        &self,
        places: &Places,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Option<impl IntoElement + use<>> {
        self.session.read(cx).song()?;
        let lanes = places.lanes;
        let arrangement = self
            .plate()
            .flex_none()
            .child(
                self.bar()
                    .child(
                        div()
                            .flex_1()
                            .text_size(px(11.0))
                            .font_weight(FontWeight::MEDIUM)
                            .child("ARRANGEMENT"),
                    )
                    .child(
                        self.tool("zoom-out", "Zoom out".into(), "minus")
                            .on_click(cx.listener(|this, _, _, cx| this.zoom(0.5, cx))),
                    )
                    .child(
                        self.tool("zoom-in", "Zoom in".into(), "plus")
                            .on_click(cx.listener(|this, _, _, cx| this.zoom(2.0, cx))),
                    ),
            )
            .child(
                div()
                    .relative()
                    .h(px(RULER + lanes.height))
                    .child(
                        // It is drawn again only when it changes, not with every move of the marker.
                        AnyView::from(self.timeline.clone())
                            .cached(StyleRefinement::default().size_full()),
                    )
                    .children(self.marker(lanes, cx)),
            )
            .children(self.overview(cx));
        let mut column = |dock: Dock| -> Vec<AnyElement> {
            let spots = places.panels.iter().filter(|spot| spot.place.dock == dock);
            spots
                .map(|spot| self.panel(spot, places, window, cx).into_any_element())
                .collect()
        };
        let (bottom, beside) = (column(Dock::Bottom), column(Dock::Side));
        let stack = |width: f32| {
            div()
                .flex_none()
                .w(px(width))
                .flex()
                .flex_col()
                .gap(px(GAP))
        };
        let roomy = f32::from(window.viewport_size().width) >= ROOMY;
        Some(
            div()
                .size_full()
                .px(px(MARGIN))
                .pt(px(MARGIN))
                .flex()
                .flex_col()
                .gap(px(GAP))
                .children(self.transport(roomy, cx))
                .child(
                    div()
                        .id("page")
                        .test_support()
                        .flex_1()
                        .min_h_0()
                        .overflow_y_scroll()
                        .track_scroll(&self.page)
                        .child(
                            div()
                                .flex()
                                .items_start()
                                .gap(px(GAP))
                                .pb(px(MARGIN))
                                .child(stack(places.main).child(arrangement).children(bottom))
                                .children(places.side.map(|side| stack(side).children(beside))),
                        ),
                ),
        )
    }
}
