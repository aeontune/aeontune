//! The rack on the screen. Only the modules that can be seen are drawn.

use super::drag::drop_place;
use super::layout::{
    self, CONTROL, Cell, EDGE, GAP, Group, Item, KNOB, LABEL, Layout, Module, NAME, PLATE, Panel,
    Room, Shape, arrange,
};
use super::parts::{Choice, DRAWBAR, Paint, badge, name, option, press, rotary, switch};
use super::{Look, MIDI, available, choices, is_hiisi, kind_of, look_of};
use super::{look, marks};
use crate::TogglePlay;
use crate::colors::{AMBER, Colors, track_color};
use crate::controls::{Drags, MUTE, Plate, SOLO, Value, decibels, icon};
use crate::mixer::settle;
use crate::session::{Channel, Follows, Session};
use aeon_play::drum_panel::{Drum, MAX_LEVEL, volume_columns};
use aeon_play::instruments::{Kind, limit};
use aeon_play::kits::Kit;
use aeon_play::panel::{knob_position, knob_value};
use aeon_project::{
    Change, Landing, Patch, Plays, Project, Switches, Track, empty_track, landing, silences,
};
use gpui_kit::component::menu::{DropdownMenu, PopupMenuItem};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::cell::{Cell as Slot, RefCell};
use std::collections::HashMap;
use std::rc::Rc;
use std::time::Duration;

/// How long the value of a knob stays after a turn
const BRIEF: Duration = Duration::from_millis(900);
/// Pixels that the pointer moves before a press on the grip becomes a drag
const DRAG_START: f32 = 5.0;
/// Of the title strip without the name: the grip, the badge, three buttons and the spaces
const TITLE: f32 = CONTROL * 4.0 + 16.0 + 30.0;
const NAME_ROOM: f32 = 180.0;
const MENU: f32 = 180.0;
/// What a strip needs to say that its instrument is not available
const MISSING: f32 = 140.0;

pub struct Rack {
    session: Entity<Session>,
    drags: Drags,
    pub colors: &'static Colors,
    /// Set by the window before it draws
    pub room: Room,
    /// What the rack is scrolled in, and how far below its top it starts
    page: ScrollHandle,
    pub top: f32,
    /// The track whose programs are listed in place of its panel
    listed: Option<String>,
    list: FocusHandle,
    /// The control whose value is shown, by its track
    turned: Option<(usize, usize)>,
    hiding: Option<Task<()>>,
    /// The focus of the grips by track, so that it goes along with a module that the keys move
    grips: HashMap<String, FocusHandle>,
    /// The module that is dragged and the place where it would land
    dragged: Option<(usize, usize)>,
    /// Where the rack is in the window
    corner: Rc<Slot<Point<Pixels>>>,
    /// The widths of the names of the controls
    widths: RefCell<HashMap<SharedString, f32>>,
}

/// More than the controls of a track, whose names count them over all tracks
pub const CONTROLS: usize = 2000;
/// A control of a panel of drums: the volume of a pitch, or after these one of its knobs
const SHAPES: usize = 128;
const KNOBS: usize = 8;

/// Names a control of a track
fn control_id(track: usize, control: usize) -> ElementId {
    ("control", track * CONTROLS + control).into()
}

/// The drums that a track plays, if the player has its kit
fn drums_of(project: &Project, track: &Track) -> Option<Vec<Drum>> {
    if Plays::of(track) != Plays::Drums || !available(look_of(track)) {
        return None;
    }
    Kit::of(track.preset_id.as_deref()).map(|kit| kit.drums(project, &track.id))
}

fn drum_name(drum: &Drum) -> SharedString {
    let other = || {
        look::DRUM_NAMES
            .iter()
            .find(|(pitch, _)| *pitch == drum.pitch)
    };
    let name = drum.name.or_else(|| other().map(|(_, name)| *name));
    name.map_or_else(|| format!("Note {}", drum.pitch).into(), Into::into)
}

/// The volume of each sound, and the controls of those that have some
fn drum_panel(drums: &[Drum]) -> Panel {
    let volumes = Group {
        name: "Drum volumes".into(),
        columns: volume_columns(drums.len()),
        drawbars: false,
        items: drums
            .iter()
            .map(|drum| Item {
                control: drum.pitch.into(),
                label: drum_name(drum),
                columns: 1,
                height: KNOB,
            })
            .collect(),
    };
    let shaped = drums.iter().filter(|drum| !drum.knobs.is_empty());
    let shapes = shaped.map(|drum| Group {
        name: drum_name(drum),
        columns: drum.columns,
        drawbars: false,
        items: drum
            .knobs
            .iter()
            .enumerate()
            .map(|(place, knob)| Item {
                control: SHAPES + usize::from(drum.pitch) * KNOBS + place,
                label: knob.label.into(),
                columns: 1,
                height: KNOB,
            })
            .collect(),
    });
    let groups: Vec<_> = [volumes].into_iter().chain(shapes).collect();
    Panel {
        groups: if drums.is_empty() { Vec::new() } else { groups },
        note: drums
            .is_empty()
            .then_some("Add drum notes to set their volumes."),
        programs: false,
        lanes: None,
    }
}

fn text_width(window: &Window, text: SharedString, size: f32, weight: FontWeight) -> f32 {
    let run = TextRun {
        len: text.len(),
        font: Font {
            weight,
            ..font("IBM Plex Sans")
        },
        color: black(),
        background_color: None,
        underline: None,
        strikethrough: None,
    };
    let line = window
        .text_system()
        .shape_line(text, px(size), &[run], None);
    f32::from(line.width)
}

/// The lanes of the controls of an instrument that took over, with their names. Nothing where no
/// control has anything to do with a lane.
fn taken_over(session: &Session, track: usize, kind: &Kind) -> Option<Vec<(String, String)>> {
    let channel = Channel::Track(track);
    let owner = session.lane_owner(channel)?;
    let mut any = false;
    let mut taken = Vec::new();
    for control in kind.automated {
        let lane = kind.lane(control);
        let follows = session.follows(channel, &lane);
        any |= follows != Follows::Nothing;
        if session.is_bypassed(channel, &lane) && !owner.points(&lane).is_empty() {
            let name = owner.plain_name(&lane);
            taken.push((lane, name));
        }
    }
    any.then_some(taken)
}

/// The tracks that nothing is heard of
fn unheard(project: &Project) -> Vec<bool> {
    let group = |track: &Track| {
        let id = track.group_id.as_ref()?;
        project.groups.iter().position(|group| group.id == *id)
    };
    let tracks = project.tracks.iter().map(|track| Switches {
        muted: track.muted,
        solo: track.solo,
        group: group(track),
    });
    let groups = project.groups.iter().map(|group| Switches {
        muted: group.muted,
        solo: group.solo,
        group: None,
    });
    silences(&tracks.collect::<Vec<_>>(), &groups.collect::<Vec<_>>()).unheard
}

impl Rack {
    pub fn new(
        session: Entity<Session>,
        drags: Drags,
        page: ScrollHandle,
        colors: &'static Colors,
        cx: &mut Context<Self>,
    ) -> Self {
        cx.observe(&session, |_, _, cx| cx.notify()).detach();
        Self {
            session,
            drags,
            colors,
            room: Room {
                width: 0.0,
                row: 0.0,
                stacked: false,
            },
            page,
            top: 0.0,
            listed: None,
            list: cx.focus_handle(),
            turned: None,
            hiding: None,
            grips: HashMap::new(),
            dragged: None,
            corner: Rc::default(),
            widths: RefCell::default(),
        }
    }

    fn shape(&self, session: &Session, project: &Project, index: usize) -> Shape {
        let track = &project.tracks[index];
        match kind_of(track) {
            _ if session
                .panels
                .is_module_folded(&project.project_id, &track.id) =>
            {
                Shape::Folded
            }
            Some(kind) if !is_hiisi(kind) && self.listed.as_ref() == Some(&track.id) => {
                Shape::Programs(kind)
            }
            Some(kind) => Shape::Panel(Panel {
                lanes: taken_over(session, index, kind).map(|taken| taken.len()),
                ..layout::panel(kind)
            }),
            None => match drums_of(project, track) {
                Some(drums) => Shape::Panel(drum_panel(&drums)),
                None if available(look_of(track)) => Shape::Plain(0.0),
                None => Shape::Plain(MENU + MISSING),
            },
        }
    }

    fn arranged(&self, session: &Session, project: &Project, window: &Window) -> Layout {
        let shapes: Vec<_> = project
            .tracks
            .iter()
            .enumerate()
            .map(|(index, track)| {
                let name = text_width(window, title(track).into(), 12.0, FontWeight::BOLD);
                (
                    self.shape(session, project, index),
                    TITLE + name.min(NAME_ROOM),
                )
            })
            .collect();
        arrange(&shapes, self.room, &|label| {
            let mut widths = self.widths.borrow_mut();
            *widths
                .entry(label.clone())
                .or_insert_with(|| text_width(window, label.clone(), NAME, FontWeight::NORMAL))
        })
    }

    /// The height that the rack takes at a width
    pub fn height(&self, window: &Window, cx: &App) -> f32 {
        let session = self.session.read(cx);
        let song = session.song();
        song.map_or(0.0, |song| {
            self.arranged(session, &song.project, window).height
        })
    }

    fn act(&self, cx: &mut App, act: impl FnOnce(&mut Session)) {
        self.session.update(cx, |session, cx| {
            act(session);
            cx.notify();
        });
    }

    /// Show the value of a control for a moment.
    fn show_value(&mut self, track: usize, control: usize, cx: &mut Context<Self>) {
        self.turned = Some((track, control));
        self.hiding = Some(cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(BRIEF).await;
                let held = this.update(cx, |this, cx| {
                    let held = this.drags.holding();
                    if !held {
                        this.turned = None;
                        cx.notify();
                    }
                    held
                });
                if !matches!(held, Ok(true)) {
                    break;
                }
            }
        }));
        cx.notify();
    }

    fn fold(&mut self, track: usize, cx: &mut Context<Self>) {
        let Some(key) = self.session.read(cx).song().map(|song| {
            let project = &song.project;
            (project.project_id.clone(), project.tracks[track].id.clone())
        }) else {
            return;
        };
        self.session.update(cx, |session, _| {
            let folded = session.panels.is_module_folded(&key.0, &key.1);
            session.panels.fold_module(&key.0, &key.1, !folded);
        });
        cx.notify();
    }

    fn move_track(&mut self, from: usize, to: usize, cx: &mut Context<Self>) {
        let id = self.session.read(cx).song().and_then(|song| {
            let tracks = &song.project.tracks;
            (from != to && to < tracks.len()).then(|| tracks[from].id.clone())
        });
        if let Some(track_id) = id {
            self.act(cx, |session| {
                session.edit(Change::MoveTrack {
                    track_id,
                    index: to,
                });
            });
        }
    }

    fn set_patch(&self, track: &Track, patch: Patch, cx: &mut App) {
        let track_id = track.id.clone();
        self.act(cx, |session| {
            session.edit(Change::SetTrackPatch { track_id, patch });
        });
    }

    fn browse(&mut self, track: Option<String>, window: &mut Window, cx: &mut Context<Self>) {
        let opens = track.is_some();
        self.listed = track;
        if opens {
            self.list.focus(window, cx);
        }
        cx.notify();
    }

    /// What holds a module to move it
    fn grip(
        &mut self,
        (index, count): (usize, usize),
        track: &Track,
        places: Rc<[layout::Place]>,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let (this, drags, corner) = (
            cx.entity().downgrade(),
            self.drags.clone(),
            self.corner.clone(),
        );
        let name = format!("Move {}, place {} of {count}", track.name, index + 1);
        let focus = self.grips.entry(track.id.clone());
        let focus = focus.or_insert_with(|| cx.focus_handle()).clone();
        strip_button(("grip", index), name)
            .track_focus(&focus)
            .aria_keyshortcuts("ArrowLeft ArrowRight Home End")
            .cursor(CursorStyle::OpenHand)
            .when(count < 2, |this| this.opacity(0.4))
            .on_key_down(cx.listener(move |this, event: &KeyDownEvent, window, cx| {
                let to = match event.keystroke.key.as_str() {
                    "left" | "up" => index.checked_sub(1),
                    "right" | "down" => Some(index + 1),
                    "home" => Some(0),
                    "end" => Some(count - 1),
                    "space" if !event.is_held => {
                        // As on a slider, it stays with the transport.
                        window.dispatch_action(Box::new(TogglePlay), cx);
                        None
                    }
                    _ => return,
                };
                cx.stop_propagation();
                if let Some(to) = to {
                    this.move_track(index, to, cx);
                }
            }))
            .on_mouse_down(MouseButton::Left, move |event, window, cx| {
                focus.focus(window, cx);
                let (from, places) = (event.position, places.clone());
                let (moved, dropped, corner) = (this.clone(), this.clone(), corner.clone());
                drags.carry(
                    move |at, _, cx| {
                        let way = at - from;
                        let far = f32::from(way.x).hypot(f32::from(way.y));
                        let _ = moved.update(cx, |this, cx| {
                            if this.dragged.is_none() && far < DRAG_START {
                                return;
                            }
                            let place = drop_place(&places, index, at - corner.get());
                            if this.dragged != Some((index, place)) {
                                this.dragged = Some((index, place));
                                cx.notify();
                            }
                        });
                    },
                    move |cx| {
                        let _ = dropped.update(cx, |this, cx| {
                            if let Some((from, to)) = this.dragged.take() {
                                this.move_track(from, to, cx);
                                cx.notify();
                            }
                        });
                    },
                );
            })
            .child(icon("grip", rgb(0x000000)))
    }

    fn header(
        &self,
        index: usize,
        track: &Track,
        look: &Look,
        grip: AnyElement,
        folded: bool,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let color = track_color(track.color, index, 1);
        let mix = |letter: &'static str, on: bool, light: u32, solo: bool| {
            let what = if solo { "Solo" } else { "Mute" };
            let id = if solo { "rack-solo" } else { "rack-mute" };
            strip_button((id, index), format!("{what} {}", track.name))
                .aria_toggled(if on {
                    accesskit::Toggled::True
                } else {
                    accesskit::Toggled::False
                })
                .when(on, |this| this.bg(rgb(light)).border_color(rgb(0x000000)))
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.act(cx, |session| {
                        session.mix(Channel::Track(index), |strip| {
                            if solo {
                                strip.solo = !strip.solo;
                            } else {
                                strip.muted = !strip.muted;
                            }
                        });
                        session.settle();
                    });
                }))
                .child(letter)
        };
        let fold = if folded { "Unfold" } else { "Fold" };
        let light = Hsla {
            l: color.l + (1.0 - color.l) * 0.32,
            ..color
        };
        div()
            .flex_none()
            .h(px(CONTROL))
            .flex()
            .items_center()
            .bg(linear_gradient(
                180.0,
                linear_color_stop(light, 0.0),
                linear_color_stop(color, 0.55),
            ))
            .text_color(rgb(0x000000))
            .child(grip)
            .child(div().mx(px(4.0)).child(badge(look.badge, 0x000000)))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .ml(px(2.0))
                    .overflow_hidden()
                    .whitespace_nowrap()
                    .text_ellipsis()
                    .text_size(px(12.0))
                    .font_weight(FontWeight::BOLD)
                    .child(title(track)),
            )
            .child(mix("M", track.muted, MUTE, false))
            .child(mix("S", track.solo, SOLO, true))
            .child(
                strip_button(("fold", index), format!("{fold} {}", track.name))
                    .aria_expanded(!folded)
                    .on_click(cx.listener(move |this, _, _, cx| this.fold(index, cx)))
                    .child(icon(if folded { "plus" } else { "minus" }, rgb(0x000000))),
            )
    }

    /// The menu of instruments
    fn sounds(
        &self,
        index: usize,
        track: &Track,
        look: &'static Look,
        empty: bool,
        paint: Paint,
    ) -> AnyElement {
        let name = format!("Instrument of {}", track.name);
        let choice = Choice::new(("sound", index), name, look.name, MENU, paint);
        if track.locked {
            return choice.opacity(0.45).into_any_element();
        }
        let (session, track_id) = (self.session.clone(), track.id.clone());
        let (offered, plays) = (choices(track, empty), Plays::of(track));
        choice
            .dropdown_menu(move |menu, _, _| {
                offered.iter().fold(menu.scrollable(true), |menu, &other| {
                    let (session, track_id) = (session.clone(), track_id.clone());
                    let missing = !available(other);
                    let name = match other.plays {
                        Plays::Drums if empty => format!("{} drums", other.name),
                        _ => other.name.into(),
                    };
                    let about = if missing { " · Not available yet" } else { "" };
                    menu.item(
                        PopupMenuItem::new(format!("{name}{about}"))
                            .checked(other.id == look.id)
                            .disabled(missing)
                            .on_click(move |_, _, cx| {
                                let change = Change::SetTrackSound {
                                    track_id: track_id.clone(),
                                    preset_id: other.id.into(),
                                    // External gear stays on the kind that the track has.
                                    kind: empty.then_some(if other.id == MIDI {
                                        plays
                                    } else {
                                        other.plays
                                    }),
                                };
                                session.update(cx, |session, cx| {
                                    session.settle();
                                    session.edit(change);
                                    cx.notify();
                                });
                            }),
                    )
                })
            })
            .into_any_element()
    }

    /// The program with the ones before and after it, and the button of the list
    fn programs(
        &self,
        index: usize,
        track: &Track,
        kind: &'static Kind,
        paint: Paint,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let program = kind.program(track.patch.as_ref());
        let edited = kind.is_edited(track.patch.as_ref());
        let open = self.listed.as_ref() == Some(&track.id);
        let idle = track.locked || kind.programs.len() < 2;
        let step = |id: &'static str, about: &str, shape: &str, by: isize| {
            let track = track.clone();
            press(
                (id, index),
                format!("{about} of {}", track.name),
                idle,
                &paint,
            )
            .when(!idle, |this| {
                this.on_click(cx.listener(move |this, _, _, cx| {
                    if let Some(patch) = kind.stepped(track.patch.as_ref(), by) {
                        this.set_patch(&track, patch, cx);
                    }
                }))
            })
            .child(icon(shape, rgb(paint.ink)))
        };
        let focus = rgb(paint.focus);
        let id = track.id.clone();
        let current = div()
            .id(("program", index))
            .role(Role::Button)
            .aria_label(format!("Program of {}", track.name))
            .aria_value(program.map_or("No program", |program| program.name))
            .aria_expanded(open)
            .test_support()
            .tab_index(0)
            .ml(px(-1.0))
            .mr(px(-1.0))
            .flex_1()
            .min_w_0()
            .h(px(CONTROL))
            .px(px(10.0))
            .flex()
            .items_center()
            .gap(px(8.0))
            .border_1()
            .border_color(rgb(0x0b0b0b))
            .bg(rgb(paint.display))
            .text_color(rgb(paint.display_ink))
            .overflow_hidden()
            .whitespace_nowrap()
            .focus_visible(move |style| style.border_2().border_color(focus))
            .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
            .on_click(cx.listener(move |this, _, window, cx| {
                let next = (this.listed.as_ref() != Some(&id)).then(|| id.clone());
                this.browse(next, window, cx);
            }))
            .children(program.map(|program| {
                div()
                    .text_size(px(11.0))
                    .text_color(rgb(paint.display_quiet))
                    .child(program.category.to_uppercase())
            }))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .overflow_hidden()
                    .text_ellipsis()
                    .text_size(px(14.0))
                    .font_weight(FontWeight::BOLD)
                    .child(program.map_or("No program", |program| program.name)),
            )
            .when(edited, |this| {
                this.child(
                    div()
                        .px(px(5.0))
                        .py(px(1.0))
                        .bg(rgb(AMBER))
                        .text_color(rgb(0x000000))
                        .text_size(px(11.0))
                        .line_height(px(14.0))
                        .child("Edited"),
                )
            });
        div()
            .id(("programs", index))
            .role(Role::Group)
            .aria_label(format!("Programs of {}", track.name))
            .flex_1()
            .min_w_0()
            .flex()
            .child(step("previous", "Previous program", "left", -1))
            .child(current)
            .child(step("next", "Next program", "right", 1))
            .when(edited, |this| {
                let track = track.clone();
                this.child(
                    press(
                        ("reset", index),
                        format!("Return every control of {} to the program", track.name),
                        track.locked,
                        &paint,
                    )
                    .ml(px(-1.0))
                    .px(px(8.0))
                    .text_size(px(13.0))
                    .when(!track.locked, |this| {
                        this.on_click(cx.listener(move |this, _, _, cx| {
                            if let Some(patch) = kind.stepped(track.patch.as_ref(), 0) {
                                this.set_patch(&track, patch, cx);
                            }
                        }))
                    })
                    .child("Reset"),
                )
            })
    }

    fn control(
        &self,
        (index, track): (usize, &Track),
        kind: &'static Kind,
        (cell, place): (&Cell, usize),
        values: &[f64],
        paint: &Paint,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let control = cell.control;
        let param = &kind.params[control];
        let channel = Channel::Track(index);
        let lane = kind.automated.contains(&param.id);
        let lane = lane.then(|| kind.lane(param.id));
        let (mut value, mut follows) = (values[control], Follows::Nothing);
        if let Some(lane) = &lane {
            let session = self.session.read(cx);
            follows = session.follows(channel, lane);
            // A value that stands still is not rounded on its way through a position.
            if let Some(owner) = session.lane_owner(channel) {
                let shown = session.shown(channel, lane);
                if shown != owner.base(lane) {
                    value = owner.value(lane, shown);
                }
            }
        }
        // Through the lane of the control, if it has one
        let turn = move |session: &mut Session, value: f64| match &lane {
            Some(lane) => {
                let position = if is_hiisi(kind) {
                    value
                } else {
                    knob_position(param, value)
                };
                session.turn_lane(channel, lane, position, |session| {
                    session.turn(index, control, value);
                });
            }
            None => session.turn(index, control, value),
        };
        let turn = Rc::new(turn);
        let width = f32::from(cell.place.size.width);
        let id = control_id(index, control);
        let session = self.session.clone();
        // A press is a whole turn.
        let pick = turn.clone();
        let choose = move |at: usize, _: &mut Window, cx: &mut App| {
            session.update(cx, |session, cx| {
                pick(session, param.min + at as f64);
                session.settle();
                cx.notify();
            });
        };
        let at = (limit(param, value) - param.min) as usize;
        let mut shown = None;
        let drawn = match param.options.len() {
            0 => {
                // The tuning of Hiisi has its middle at nothing.
                let own = is_hiisi(kind) && param.min < 0.0;
                let position = move |value: f64| {
                    if own {
                        value
                    } else {
                        knob_position(param, value)
                    }
                };
                let text = kind.text(param, value);
                if self.turned == Some((index, control)) {
                    shown = Some(text.clone());
                }
                let base = if is_hiisi(kind) {
                    param.initial
                } else {
                    kind.program_values(track.patch.as_ref())[control]
                };
                let (session, settled) = (self.session.clone(), self.session.clone());
                let this = cx.entity().downgrade();
                let initial = position(base);
                let knob = Value {
                    id,
                    name: format!("{} {} of {}", param.group, param.label, track.name),
                    text,
                    value: position(value),
                    min: if own { -1.0 } else { 0.0 },
                    step: 0.01,
                    initial,
                    pull: kind.is_drawbar(param).then_some(DRAWBAR),
                    disabled: track.locked,
                    follows,
                    change: Rc::new(move |position, _, cx| {
                        let value = if own {
                            position
                        } else if position == initial {
                            // Exactly the program, which a position may miss by a rounding
                            base
                        } else {
                            knob_value(param, position)
                        };
                        session.update(cx, |session, cx| {
                            turn(session, value);
                            cx.notify();
                        });
                        let _ = this.update(cx, |this, cx| this.show_value(index, control, cx));
                    }),
                    done: Rc::new(move |cx| settle(&settled, cx)),
                };
                let cap = kind.is_drawbar(param).then_some(match place {
                    // The two lowest tones, the octaves and the tones between them
                    0 | 1 => 0xc9843a,
                    4 | 6 | 7 => 0x4b5560,
                    _ => paint.dial.cap,
                });
                rotary(&knob, cap, &self.drags, paint)
            }
            2 => option(
                follows,
                switch(
                    id,
                    (param.label, param.options),
                    at,
                    track.locked,
                    paint,
                    Rc::new(choose),
                ),
                paint,
            ),
            _ => {
                let label = format!("{} {} of {}", param.group, param.label, track.name);
                let current = param.options.get(at).copied().unwrap_or("");
                let choice = Choice::new(id, label, current, width - 6.0, *paint);
                let menu = if track.locked {
                    choice.opacity(0.45).into_any_element()
                } else {
                    let choose = Rc::new(choose);
                    choice
                        .dropdown_menu(move |menu, _, _| {
                            param.options.iter().enumerate().fold(
                                menu.scrollable(param.options.len() > 12),
                                |menu, (place, name)| {
                                    let choose = choose.clone();
                                    menu.item(
                                        PopupMenuItem::new(*name).checked(place == at).on_click(
                                            move |_, window, cx| {
                                                choose(place, window, cx);
                                            },
                                        ),
                                    )
                                },
                            )
                        })
                        .into_any_element()
                };
                option(follows, menu, paint)
            }
        };
        stand(cell, drawn, param.label.into(), shown, paint)
    }

    /// The volume or another knob of a drum
    fn drum_control(
        &self,
        (index, track): (usize, &Track),
        drums: &[Drum],
        (cell, place): (&Cell, usize),
        paint: &Paint,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let control = cell.control;
        let pitch = if control < SHAPES {
            control
        } else {
            (control - SHAPES) / KNOBS
        };
        let drum = drums.iter().find(|drum| usize::from(drum.pitch) == pitch);
        let drum = drum.expect("a control of the panel has its drum");
        let (pitch, name) = (drum.pitch, drum_name(drum));
        let knob = (control >= SHAPES).then(|| drum.knobs[(control - SHAPES) % KNOBS]);
        let (label, about, text, value, step, initial) = match knob {
            None => {
                let levels = track.drum_levels.as_ref();
                let level = levels.and_then(|x| x.get(&pitch)).copied().unwrap_or(1.0);
                let about = format!("Volume of {name} of {}", track.name);
                let share = level / MAX_LEVEL;
                (name, about, decibels(level), share, 0.01, 1.0 / MAX_LEVEL)
            }
            Some(knob) => {
                let shape = track.drum_shapes.get(&pitch);
                let amount = shape.and_then(|x| x.get(knob.id)).copied();
                let amount = amount.unwrap_or(knob.initial);
                let about = format!("{name} {} of {}", knob.label, track.name);
                let (place, initial) = (knob.place(amount), knob.place(knob.initial));
                let text = knob.text(amount);
                (knob.label.into(), about, text, place, knob.step(), initial)
            }
        };
        let shown = (self.turned == Some((index, control))).then(|| text.clone());
        let (session, settled) = (self.session.clone(), self.session.clone());
        let this = cx.entity().downgrade();
        let turned = Value {
            id: control_id(index, control),
            name: about,
            text,
            value,
            min: 0.0,
            step,
            initial,
            pull: None,
            disabled: track.locked,
            follows: Follows::Nothing,
            change: Rc::new(move |place, _, cx| {
                let amount = knob.map_or(place * MAX_LEVEL, |knob| knob.amount(place));
                session.update(cx, |session, cx| {
                    session.turn_drum(index, pitch, knob.map(|knob| knob.id), amount);
                    cx.notify();
                });
                let _ = this.update(cx, |this, cx| this.show_value(index, control, cx));
            }),
            done: Rc::new(move |cx| settle(&settled, cx)),
        };
        let cap = marks::cap(look_of(track).skin, place);
        let drawn = rotary(&turned, cap, &self.drags, paint);
        stand(cell, drawn, label, shown, paint)
    }

    /// Buttons that return controls to their lanes, and what turning one does
    fn returns(
        &self,
        index: usize,
        source: &Source,
        paint: &Paint,
        cx: &App,
    ) -> impl IntoElement + use<> {
        let taken = match source {
            Source::Kind(kind, _) => taken_over(self.session.read(cx), index, kind),
            Source::Drums(_) => None,
        };
        let buttons = taken.into_iter().flatten().enumerate();
        let buttons = buttons.map(|(place, (lane, name))| {
            let words = format!("Back to {name} automation");
            let session = self.session.clone();
            press(
                ("return", index * CONTROLS + place),
                words.clone(),
                false,
                paint,
            )
            .w_full()
            .px(px(6.0))
            .text_size(px(12.0))
            .on_click(move |_, _, cx| {
                session.update(cx, |session, cx| {
                    session.bypass(Channel::Track(index), &lane, false);
                    cx.notify();
                });
            })
            .child(words)
        });
        div()
            .flex()
            .flex_col()
            .gap(px(layout::RETURN_GAP))
            .children(buttons)
            .child(
                div()
                    .text_size(px(12.0))
                    .line_height(px(17.0))
                    .text_color(rgb(paint.quiet))
                    .child(layout::TAKE_OVER),
            )
    }

    fn section(
        &self,
        (index, track): (usize, &Track),
        source: &Source,
        section: &layout::Box,
        paint: &Paint,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let frame = div()
            .absolute()
            .left(section.place.origin.x + px(GAP))
            .top(section.place.origin.y + px(GAP))
            .w(section.place.size.width);
        if section.lanes {
            return frame
                .child(self.returns(index, source, paint, cx))
                .into_any_element();
        }
        if section.cells.is_empty() {
            return frame
                .text_size(px(12.0))
                .line_height(px(17.0))
                .text_color(rgb(paint.quiet))
                .child(section.name.clone())
                .into_any_element();
        }
        let cells = section.cells.iter().enumerate();
        let cells: Vec<_> = cells
            .map(|cell| match source {
                Source::Kind(kind, values) => {
                    let cell = (cell.1, cell.0);
                    let control = self.control((index, track), kind, cell, values, paint, cx);
                    control.into_any_element()
                }
                Source::Drums(drums) => {
                    let cell = (cell.1, cell.0);
                    let control = self.drum_control((index, track), drums, cell, paint, cx);
                    control.into_any_element()
                }
            })
            .collect();
        let id = SharedString::from(format!("section-{index}-{}", section.name));
        let underline = paint.underline.map(|color| {
            div()
                .absolute()
                .top(px(LABEL))
                .left_0()
                .w_full()
                .h(px(2.0))
                .bg(rgb(color))
        });
        frame
            .id(id)
            .role(Role::Group)
            .aria_label(section.name.clone())
            .h(section.place.size.height)
            .border_1()
            .border_color(rgb(paint.line))
            .child(
                div()
                    .h(px(LABEL))
                    .px(px(6.0))
                    .border_b_1()
                    .border_color(rgb(crate::controls::mix(paint.label, 0x000000, 0.45)))
                    .bg(glossy(paint.label))
                    .text_color(rgb(paint.label_ink))
                    .text_size(px(10.0))
                    .line_height(px(18.0))
                    .font_weight(FontWeight::MEDIUM)
                    .whitespace_nowrap()
                    .child(section.name.to_uppercase()),
            )
            .children(underline)
            .children(cells)
            .into_any_element()
    }

    fn list(
        &self,
        index: usize,
        track: &Track,
        kind: &'static Kind,
        width: f32,
        paint: &Paint,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let columns = layout::program_columns(width) as f32;
        let wide = (width - (columns - 1.0) * 4.0) / columns;
        let current = kind.program(track.patch.as_ref()).map(|program| program.id);
        let mut number = index * 1000;
        let mut groups = Vec::new();
        for (category, programs) in kind.categories() {
            let mut buttons = Vec::new();
            for program in programs {
                let on = current == Some(program.id);
                let chosen = track.clone();
                number += 1;
                buttons.push(
                    press(("choose", number), program.name, track.locked, paint)
                        .aria_toggled(if on {
                            accesskit::Toggled::True
                        } else {
                            accesskit::Toggled::False
                        })
                        .w(px(wide))
                        .justify_start()
                        .px(px(8.0))
                        .text_size(px(13.0))
                        .overflow_hidden()
                        .whitespace_nowrap()
                        .bg(rgb(if on { paint.ink } else { paint.field }))
                        .when(on, |this| this.text_color(rgb(paint.plate)))
                        .when(!track.locked, |this| {
                            this.on_click(cx.listener(move |this, _, window, cx| {
                                let patch = Patch {
                                    program: program.id.into(),
                                    values: Default::default(),
                                };
                                this.set_patch(&chosen, patch, cx);
                                this.browse(None, window, cx);
                            }))
                        })
                        .child(program.name),
                );
            }
            groups.push(
                div()
                    .flex()
                    .flex_col()
                    .child(
                        div()
                            .h(px(LABEL))
                            .mb(px(4.0))
                            .px(px(6.0))
                            .bg(rgb(paint.ruler))
                            .text_size(px(10.0))
                            .line_height(px(LABEL))
                            .font_weight(FontWeight::MEDIUM)
                            .child(category.to_uppercase()),
                    )
                    .child(div().flex().flex_wrap().gap(px(4.0)).children(buttons)),
            );
        }
        div()
            .id(("program-list", index))
            .role(Role::Group)
            .aria_label(format!("Choose a program of {}", track.name))
            .test_support()
            .track_focus(&self.list)
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, window, cx| {
                if event.keystroke.key == "escape" {
                    cx.stop_propagation();
                    this.browse(None, window, cx);
                }
            }))
            .size_full()
            .overflow_y_scroll()
            .p(px(GAP))
            .flex()
            .flex_col()
            .gap(px(GAP))
            .bg(rgb(paint.plate))
            .children(groups)
    }

    fn module(
        &mut self,
        (index, count): (usize, usize),
        track: &Track,
        module: &Module,
        (places, audible, empty): (Rc<[layout::Place]>, bool, bool),
        drums: Option<Vec<Drum>>,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let colors = self.colors;
        let look = look_of(track);
        let paint = Paint::of(look, colors);
        let folded = module.folded;
        let grip = self
            .grip((index, count), track, places, cx)
            .into_any_element();
        let source = match kind_of(track) {
            _ if folded => None,
            Some(kind) => Some(Source::Kind(kind, kind.track_values(track))),
            None => drums.map(Source::Drums),
        };
        let header = self.header(index, track, look, grip, folded, cx);
        let kind = kind_of(track).filter(|_| !folded);
        let listing = kind.is_some() && module.boxes.is_empty();
        let width = f32::from(module.place.size.width) - 2.0 * EDGE;
        let room = look.skin.map_or(0.0, marks::strip_room);
        let strip = (!folded).then(|| {
            div()
                .flex_none()
                .h(px(module.strip))
                .px(px(GAP))
                .flex()
                .map(|this| {
                    if module.strip > layout::STRIP {
                        this.flex_col().justify_center()
                    } else {
                        this.items_center()
                    }
                })
                .gap(px(GAP))
                .border_t_1()
                .when(source.is_some(), |this| this.border_b_1())
                .border_color(rgb(0x0b0b0b))
                .relative()
                .bg(rgb(paint.strip))
                .children(
                    // The marks have their place beside the program.
                    look.skin
                        .filter(|_| available(look))
                        .map(|skin| marks::strip(skin, audible)),
                )
                .when(module.wide, |this| this.pr(px(GAP + room)))
                .child(self.sounds(index, track, look, empty, paint))
                .children(
                    kind.filter(|kind| !is_hiisi(kind))
                        .map(|kind| self.programs(index, track, kind, paint, cx))
                        .map(|programs| {
                            let row = div().flex().min_w_0().child(programs);
                            if module.strip > layout::STRIP {
                                row.flex_none().w_full()
                            } else {
                                row.flex_1()
                            }
                        }),
                )
                .when(!available(look), |this| {
                    this.child(
                        div()
                            .px(px(6.0))
                            .text_size(px(12.0))
                            .bg(rgb(paint.plate))
                            .text_color(rgb(paint.ink))
                            .child("Not available yet"),
                    )
                })
        });
        let stage = source.map(|source| {
            let body = div()
                .relative()
                .flex_1()
                .min_w_0()
                .min_h_0()
                .overflow_hidden();
            let body = if let Some(kind) = kind.filter(|_| listing) {
                body.child(self.list(index, track, kind, width - 2.0 * GAP, &paint, cx))
            } else {
                let sections: Vec<_> = module
                    .boxes
                    .iter()
                    .map(|section| self.section((index, track), &source, section, &paint, cx))
                    .collect();
                body.children(sections)
            };
            div()
                .flex_1()
                .min_h_0()
                .flex()
                .relative()
                .when(module.wide, Styled::flex_col)
                .bg(rgb(paint.plate))
                .children(look.skin.map(marks::faceplate))
                .text_color(rgb(paint.ink))
                .child(body)
                .when(!listing, |this| {
                    this.child(model_plate(look, module.wide, audible, &paint))
                })
        });
        let dragged = self.dragged.is_some_and(|(from, _)| from == index);
        div()
            .id(("module", index))
            .role(Role::ListItem)
            .aria_label(track.name.clone())
            .aria_position_in_set(index + 1)
            .aria_size_of_set(count)
            .test_support()
            .absolute()
            .left(module.place.origin.x)
            .top(module.place.origin.y)
            .w(module.place.size.width)
            .h(module.place.size.height)
            .border(px(EDGE))
            .border_color(rgb(colors.edge))
            .bg(rgb(paint.plate))
            .flex()
            .flex_col()
            .overflow_hidden()
            .when(dragged, |this| this.opacity(0.55))
            .child(header)
            .children(strip)
            .children(stage)
    }

    /// Where the dragged module would land
    fn mark(&self, project: &Project, modules: &[Module]) -> Option<impl IntoElement + use<>> {
        let (from, to) = self.dragged?;
        let (at, after) = match landing(&project.tracks, from, to)? {
            Landing::Before(at) => (at, false),
            Landing::After(at) => (at, true),
        };
        let place = modules[at].place;
        let thick = px(4.0);
        let line = |start: Pixels, end: Pixels| {
            let gap = px(GAP / 2.0);
            (if after { end + gap } else { start - gap }) - thick / 2.0
        };
        let line = if self.room.stacked {
            let corner = point(place.left(), line(place.top(), place.bottom()));
            Bounds::new(corner, size(place.size.width, thick))
        } else {
            let corner = point(line(place.left(), place.right()), place.top());
            Bounds::new(corner, size(thick, place.size.height))
        };
        Some(
            div()
                .absolute()
                .left(line.left())
                .top(line.top())
                .w(line.size.width)
                .h(line.size.height)
                .bg(rgb(self.colors.focus)),
        )
    }
}

/// What a panel turns
enum Source {
    Kind(&'static Kind, Vec<f64>),
    Drums(Vec<Drum>),
}

/// A control at its place with its name below it. The value takes its place while it is turned.
fn stand(
    cell: &Cell,
    drawn: Div,
    label: SharedString,
    shown: Option<String>,
    paint: &Paint,
) -> impl IntoElement + use<> {
    div()
        .absolute()
        .left(cell.place.origin.x)
        .top(cell.place.origin.y)
        .w(cell.place.size.width)
        .flex()
        .flex_col()
        .items_center()
        .child(drawn)
        .child(name(label, f32::from(cell.place.size.width), shown, paint))
}

/// What the title strip says
fn title(track: &Track) -> String {
    let name = track.name.to_uppercase();
    if track.locked {
        format!("{name} · LOCKED")
    } else {
        name
    }
}

/// A button of a title strip, without a plate of its own
fn strip_button(id: impl Into<ElementId>, name: impl Into<SharedString>) -> impl Plate + 'static {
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
        .size(px(CONTROL))
        .border_1()
        .border_color(transparent_black())
        .text_size(px(14.0))
        .font_weight(FontWeight::BOLD)
        .hover(|style| style.bg(hsla(0.0, 0.0, 0.0, 0.1)))
        .focus_visible(|style| style.border_2().border_color(rgb(0x000000)))
        .on_mouse_down(MouseButton::Left, |_, window, _| window.prevent_default())
}

/// A strip whose upper half catches the light
fn glossy(color: u32) -> Background {
    linear_gradient(
        180.0,
        linear_color_stop(rgb(crate::controls::mix(color, 0xffffff, 0.14)), 0.49),
        linear_color_stop(rgb(color), 0.51),
    )
}

/// The end of the faceplate: a lamp, the badge, the name of the instrument and the vents
fn model_plate(look: &'static Look, wide: bool, audible: bool, paint: &Paint) -> impl IntoElement {
    let rivet = || {
        div()
            .flex_none()
            .size(px(7.0))
            .border_1()
            .border_color(rgb(paint.control))
            .bg(rgb(0xbbbbb4))
    };
    let lamp = div()
        .flex_none()
        .size(px(8.0))
        .border_1()
        .border_color(rgb(0x0b0b0b))
        .bg(rgb(if audible {
            marks::lamp(look.skin)
        } else {
            0x6f7a71
        }));
    let letters = look.name.to_uppercase();
    let name = div()
        .text_size(px(11.0))
        .line_height(px(12.0))
        .font_weight(FontWeight::BOLD);
    // The letters stand below each other where the plate stands.
    let name = if wide {
        name.child(letters)
    } else {
        name.flex().flex_col().items_center().children(
            letters
                .chars()
                .map(|letter| div().h(px(12.0)).child(letter.to_string())),
        )
    };
    let vents = marks::vents(look.skin, wide).flex_1();
    let vents = if wide {
        vents.h(px(marks::VENTS))
    } else {
        vents.w(px(marks::VENTS)).min_h_0()
    };
    let cheek = look.skin.and_then(marks::cheek);
    let ink = cheek.unwrap_or(paint.ink);
    div()
        .flex_none()
        .flex()
        .items_center()
        .gap(px(7.0))
        .border_color(rgb(0x0b0b0b))
        .relative()
        .bg(rgb(paint.ruler))
        .text_color(rgb(ink))
        .children(cheek.map(|_| marks::wood(wide)))
        .overflow_hidden()
        .map(|this| {
            if wide {
                this.h(px(PLATE)).w_full().px(px(6.0)).border_t_1()
            } else {
                this.w(px(PLATE))
                    .h_full()
                    .py(px(6.0))
                    .flex_col()
                    .border_l_1()
            }
        })
        .child(rivet())
        .child(lamp)
        .child(badge(look.badge, ink))
        .child(name)
        .child(vents)
        .child(rivet())
}

impl Render for Rack {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let song = self
            .session
            .read(cx)
            .song()
            .map(|song| song.project.clone());
        let Some(project) = song else {
            return div().into_any_element();
        };
        let layout = self.arranged(self.session.read(cx), &project, window);
        let places: Rc<[_]> = layout.modules.iter().map(|module| module.place).collect();
        let quiet = unheard(&project);
        // The part of the page that can be seen, from the top of the rack
        let from = -self.page.offset().y - px(self.top);
        let seen = self.page.bounds().size.height;
        let seen = if seen > px(0.0) {
            seen
        } else {
            window.viewport_size().height
        };
        let count = project.tracks.len();
        let modules: Vec<_> = project
            .tracks
            .iter()
            .zip(&layout.modules)
            .enumerate()
            .filter(|(_, (_, module))| {
                module.place.bottom() >= from && module.place.top() <= from + seen
            })
            .map(|(index, (track, module))| {
                let empty = empty_track(&project, &track.id);
                self.module(
                    (index, count),
                    track,
                    module,
                    (places.clone(), !quiet[index], empty),
                    drums_of(&project, track),
                    cx,
                )
                .into_any_element()
            })
            .collect();
        let corner = self.corner.clone();
        div()
            .id("rack")
            .role(Role::List)
            .aria_label("Instruments")
            .test_support()
            .relative()
            .w_full()
            .h(px(layout.height))
            .text_color(rgb(self.colors.ink))
            .child(
                canvas(
                    move |bounds, _, _| corner.set(bounds.origin),
                    |_, (), _, _| (),
                )
                .absolute()
                .size_0(),
            )
            .children(modules)
            .children(self.mark(&project, &layout.modules))
            .into_any_element()
    }
}
