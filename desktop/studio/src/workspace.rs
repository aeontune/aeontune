//! The window: the list of songs, and the studio with its transport, timeline and mixer

use crate::colors::{AMBER, Colors, DARK, GREEN, LIGHT, WELL};
use crate::controls::{Drags, Plate, button, icon, lit_button};
use crate::mixer::{self, Mixer, Opened};
use crate::rack::Rack;
use crate::save_dialog::SaveDialog;
use crate::session::{Mode, Session};
use crate::songs::{self, BUILT_IN, Picture, key_name};
use crate::timeline::{BAND, NAMES, RULER, Timeline, lanes_left, marker_key};
use crate::view::{Edge, View, bar_and_beat};
use crate::{
    ClearRecent, CloseSong, DarkMode, ExportMidi, FindSounds, GoToStart, LightMode, OpenFile,
    OpenRecent, OpenSong, PlayLoop, PlaySong, Redo, Save, SaveAs, SaveWav, ShowMixer, ShowRack,
    Stop, SystemMode, TogglePlay, Undo, ZoomIn, ZoomOut,
};
use gpui_kit::component::button::{Button, ButtonVariants};
use gpui_kit::component::menu::{DropdownMenu, PopupMenuItem};
use gpui_kit::component::{Theme, ThemeMode};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::time::{Duration, Instant};

mod files;

pub const MARGIN: f32 = 8.0;
pub const EDGE: f32 = 2.0;
const GAP: f32 = 8.0;
const TRANSPORT: f32 = 58.0;
/// In a window that is narrower, the transport leaves out what the menu or the songs show too, so
/// that the name of the song and messages have room.
const ROOMY: f32 = 1200.0;
const PANEL_BAR: f32 = 28.0;
/// Around the modules of the rack
const GAP_IN_RACK: f32 = 6.0;
/// The most of the page that the lanes take while it scrolls, and their least height
const LANES: f32 = 0.42;
const LOWEST: f32 = 150.0;
const OVERVIEW: f32 = 34.0;
/// Room for the edges of the window in the overview
const GRIP: f32 = 14.0;
/// How often the sound is asked for news, and after how many times for new devices
const NEWS: Duration = Duration::from_millis(250);
const LOOK: u32 = 8;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Appearance {
    System,
    Light,
    Dark,
}

pub struct Workspace {
    session: Entity<Session>,
    pub timeline: Entity<Timeline>,
    drags: Drags,
    focus: FocusHandle,
    appearance: Appearance,
    dark: bool,
    /// Everything below the transport scrolls.
    page: ScrollHandle,
    rack: Entity<Rack>,
    /// Which panels are open
    instruments: bool,
    mixer: bool,
    channels: ScrollHandle,
    opened: Entity<Opened>,
    saving: Option<Entity<SaveDialog>>,
    examples: Vec<Card>,
    /// Reads a file. Another one that is opened meanwhile takes its place.
    reading: Option<Task<()>>,
    /// While the system asks the user something
    asking: Option<Task<()>>,
    writing: Option<files::Writing>,
    /// What the window says about the song: its name and whether it has changes
    named: (String, bool),
    /// When the meters were read last, while the screen is drawn again and again
    frame: Option<Instant>,
    /// Where the controls of the rack and the timeline stand that follow lanes
    followed: (u64, u64),
}

/// The size of the lanes, and where the panels start on the page
struct Places {
    lanes: Size<f32>,
    rack: f32,
    mixer: f32,
    /// The height of the mixer without its bar
    inside: f32,
    /// Where the panel below the channels begins in the mixer
    below: f32,
}

/// What can be seen of the built-in songs before one is opened
struct Card {
    title: String,
    about: String,
    tracks: usize,
    missing: usize,
}

/// A button of the transport
fn square(button: impl Plate) -> impl Plate {
    button.size(px(40.0)).ml(px(-1.0))
}

fn cards() -> Vec<Card> {
    let card = |(name, file): &(&str, &[u8])| match songs::unpack(file) {
        Ok(project) => {
            let picture = Picture::new(&project);
            Card {
                title: project.title.clone(),
                about: format!(
                    "{} BPM · {} · {} bars · {} tracks",
                    project.bpm(),
                    key_name(&project),
                    picture.end,
                    project.tracks.len()
                ),
                tracks: project.tracks.len(),
                missing: picture.missing.len(),
            }
        }
        Err(error) => Card {
            title: (*name).into(),
            about: error,
            tracks: 0,
            missing: 0,
        },
    };
    BUILT_IN.iter().map(card).collect()
}

fn is_dark(window: &Window) -> bool {
    matches!(
        window.appearance(),
        WindowAppearance::Dark | WindowAppearance::VibrantDark
    )
}

impl Workspace {
    pub fn new(session: Entity<Session>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let dark = is_dark(window);
        let settled = session.clone();
        let drags = Drags::new(move |cx| mixer::settle(&settled, cx));
        let timeline = cx.new(|cx| {
            let colors = if dark { &DARK } else { &LIGHT };
            Timeline::new(session.clone(), drags.clone(), colors, cx)
        });
        cx.observe(&timeline, |_, _, cx| cx.notify()).detach();
        let page = ScrollHandle::new();
        let rack = cx.new(|cx| {
            let colors = if dark { &DARK } else { &LIGHT };
            Rack::new(session.clone(), drags.clone(), page.clone(), colors, cx)
        });
        // A module that folds changes the height of its panel.
        cx.observe(&rack, |_, _, cx| cx.notify()).detach();
        let opened = cx.new(|_| Opened::default());
        cx.observe_in(&opened, window, |this, opened, window, cx| {
            if opened.update(cx, |opened, _| std::mem::take(&mut opened.reveal)) {
                this.reveal_mixer(window, cx);
            }
            cx.notify();
        })
        .detach();
        cx.observe_in(&session, window, |this, _, window, cx| {
            this.animate(window, cx);
            this.name_window(window, cx);
            cx.notify();
        })
        .detach();
        cx.observe_window_appearance(window, |this, window, cx| {
            this.show_colors(window, cx);
        })
        .detach();
        let news = session.downgrade();
        cx.spawn(async move |_, cx| {
            let mut round = 0;
            loop {
                let open = news.update(cx, |session, cx| {
                    if round % LOOK == 0 {
                        session.sound().look();
                    }
                    if session.check() {
                        cx.notify();
                    }
                    // For long runs of a script: buffers that were late, and the highest load
                    #[cfg(feature = "driver")]
                    if round % (LOOK * 5) == 0 {
                        eprintln!(
                            "{:?} {:?}",
                            session.sound().status(),
                            session.sound().load()
                        );
                    }
                });
                if open.is_err() {
                    break;
                }
                round += 1;
                cx.background_executor().timer(NEWS).await;
            }
        })
        .detach();
        Self::keep_copies(&session, cx);
        let focus = cx.focus_handle();
        focus.focus(window, cx);
        let mut this = Self {
            session,
            timeline,
            drags,
            focus,
            appearance: Appearance::System,
            dark: !dark,
            page,
            rack,
            instruments: true,
            mixer: true,
            channels: ScrollHandle::new(),
            opened,
            saving: None,
            examples: cards(),
            reading: None,
            asking: None,
            writing: None,
            named: (String::new(), false),
            frame: None,
            followed: (0, 0),
        };
        this.show_colors(window, cx);
        this
    }

    pub fn colors(&self) -> &'static Colors {
        if self.dark { &DARK } else { &LIGHT }
    }

    /// Light or dark, for the studio and the menus of the kit
    fn show_colors(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let dark = match self.appearance {
            Appearance::System => is_dark(window),
            Appearance::Light => false,
            Appearance::Dark => true,
        };
        if dark == self.dark {
            return;
        }
        self.dark = dark;
        let mode = if dark {
            ThemeMode::Dark
        } else {
            ThemeMode::Light
        };
        Theme::change(mode, None, cx);
        let colors = self.colors();
        self.timeline.update(cx, |timeline, cx| {
            timeline.colors = colors;
            cx.notify();
        });
        self.rack.update(cx, |rack, cx| {
            rack.colors = colors;
            cx.notify();
        });
        if let Some(dialog) = &self.saving {
            dialog.update(cx, |dialog, cx| {
                dialog.colors = colors;
                cx.notify();
            });
        }
        cx.notify();
    }

    fn appear(&mut self, appearance: Appearance, window: &mut Window, cx: &mut Context<Self>) {
        self.appearance = appearance;
        self.show_colors(window, cx);
    }

    /// Draw again with every frame for as long as something moves.
    fn animate(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.frame.is_none() && self.session.read(cx).moving() {
            self.frame = Some(Instant::now());
            cx.on_next_frame(window, Self::next_frame);
        }
    }

    fn next_frame(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(before) = self.frame.replace(Instant::now()) else {
            return;
        };
        let seconds = before.elapsed().as_secs_f32();
        // Without a word to those who watch the session: only the meters and the marker move.
        let moving = self.session.update(cx, |session, _| {
            session.read_levels(seconds);
            session.moving()
        });
        self.follow_lanes(cx);
        if moving {
            cx.on_next_frame(window, Self::next_frame);
        } else {
            self.frame = None;
        }
        cx.notify();
    }

    /// Draw the rack and the timeline again where a control follows its lane to another place.
    fn follow_lanes(&mut self, cx: &mut Context<Self>) {
        let session = self.session.read(cx);
        let places = (
            session.shown_places(session.rack_lanes()),
            session.shown_places(self.timeline.read(cx).lanes_shown(session)),
        );
        let before = std::mem::replace(&mut self.followed, places);
        if before.0 != places.0 {
            self.rack.update(cx, |_, cx| cx.notify());
        }
        if before.1 != places.1 {
            self.timeline.update(cx, |_, cx| cx.notify());
        }
    }

    fn act(&self, cx: &mut Context<Self>, act: impl FnOnce(&mut Session)) {
        self.session.update(cx, |session, cx| {
            act(session);
            cx.notify();
        });
    }

    /// Undo and Redo do nothing where there is no step.
    fn undo(&self, cx: &mut Context<Self>) {
        self.act(cx, |session| {
            session.settle();
            if session.song().is_some_and(|song| song.history.can_undo()) {
                session.undo();
            }
        });
    }

    fn redo(&self, cx: &mut Context<Self>) {
        self.act(cx, |session| {
            session.settle();
            if session.song().is_some_and(|song| song.history.can_redo()) {
                session.redo();
            }
        });
    }

    fn save_wav(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(song) = self.session.read(cx).song() else {
            return;
        };
        if self.saving.is_some() {
            return;
        }
        // The song as it is now. What the mixer does later is not in the file.
        let (project, colors) = (song.project.clone(), self.colors());
        let dialog = cx.new(|cx| SaveDialog::new(project, colors, window, cx));
        cx.subscribe_in(&dialog, window, |this, _, _: &DismissEvent, window, cx| {
            this.saving = None;
            this.focus.focus(window, cx);
            cx.notify();
        })
        .detach();
        self.saving = Some(dialog);
        cx.notify();
    }

    fn zoom(&self, factor: f32, cx: &mut Context<Self>) {
        self.timeline.update(cx, |timeline, cx| {
            timeline.change(|view| view.zoom(factor), cx)
        });
    }

    /// The space bar, where nothing else has the keyboard
    fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let stroke = &event.keystroke;
        if stroke.key != "space" || stroke.modifiers.modified() || event.is_held {
            return;
        }
        if self.focus.is_focused(window) || self.timeline.focus_handle(cx).is_focused(window) {
            self.act(cx, Session::toggle);
        }
    }

    /// Measure the window: the lanes take what the panels leave. Where that is too little, the page
    /// scrolls and the lanes take a share of it.
    fn measure(&self, window: &Window, cx: &mut Context<Self>) -> Places {
        let size_of = window.viewport_size();
        let width = (f32::from(size_of.width) - lanes_left() - EDGE - MARGIN).max(1.0);
        let rack = self.rack.update(cx, |rack, cx| {
            rack.width = width + NAMES - 2.0 * GAP_IN_RACK;
            rack.height(window, cx) + 2.0 * GAP_IN_RACK
        });
        let panel =
            |open: bool, height: f32| EDGE * 2.0 + PANEL_BAR + if open { height } else { 0.0 };
        let rack = panel(self.instruments, rack);
        let open = self.session.read(cx).open();
        self.opened.update(cx, |opened, _| opened.follow(open));
        let session = self.session.clone();
        self.timeline
            .update(cx, |timeline, cx| timeline.follow(session.read(cx)));
        let (opened, session) = (self.opened.read(cx), self.session.read(cx));
        let inside = opened.height(session, width + NAMES);
        let below = EDGE + PANEL_BAR + opened.strips(session);
        let mixer = panel(self.mixer, inside);
        let chrome = EDGE * 2.0 + PANEL_BAR + RULER + OVERVIEW;
        let page = f32::from(size_of.height) - (MARGIN + TRANSPORT + GAP);
        let rows = self.timeline.read(cx).view.content;
        let left = page - chrome - GAP * 2.0 - rack - mixer - MARGIN;
        let height = if left < LOWEST {
            rows.min(page * LANES).max(LOWEST)
        } else {
            left
        };
        let lanes = size(width, height);
        let rack_top = chrome + lanes.height + GAP;
        self.rack.update(cx, |this, _| {
            this.top = rack_top + EDGE + PANEL_BAR + GAP_IN_RACK
        });
        Places {
            lanes,
            rack: rack_top,
            mixer: rack_top + rack + GAP,
            inside,
            below,
        }
    }

    /// Show the panel that has opened below the channels.
    fn reveal_mixer(&mut self, window: &Window, cx: &mut Context<Self>) {
        let places = self.measure(window, cx);
        let end = places.mixer + 2.0 * EDGE + PANEL_BAR + places.inside + MARGIN;
        let seen = f32::from(window.viewport_size().height) - (MARGIN + TRANSPORT + GAP);
        let from = -f32::from(self.page.offset().y);
        if end > from + seen {
            let to = (end - seen).min(places.mixer + places.below);
            self.page.set_offset(point(px(0.0), px(-to)));
        }
    }

    /// Open a panel and go to it, or fold the one that is in view.
    fn show_panel(&mut self, rack: bool, window: &Window, cx: &mut Context<Self>) {
        let open = if rack { self.instruments } else { self.mixer };
        let places = self.measure(window, cx);
        let top = if rack { places.rack } else { places.mixer };
        let from = -f32::from(self.page.offset().y);
        let seen = f32::from(self.page.bounds().size.height);
        let open = !(open && top >= from - PANEL_BAR && top < from + seen / 2.0);
        if rack {
            self.instruments = open;
        } else {
            self.mixer = open;
        }
        if open {
            // Measured again, as the lanes give room to a panel that opens.
            let places = self.measure(window, cx);
            let top = if rack { places.rack } else { places.mixer };
            self.page.set_offset(point(px(0.0), px(-top)));
        }
        cx.notify();
    }

    /// A song that can be opened
    fn card<Id: Into<ElementId>, About: IntoIterator<Item = String>>(
        &self,
        id: Id,
        title: String,
        about: About,
    ) -> impl Plate + use<Id, About> {
        let colors = self.colors();
        let about = about.into_iter().map(|about| {
            div()
                .text_color(rgb(colors.quiet))
                .text_size(px(14.0))
                .overflow_hidden()
                .whitespace_nowrap()
                .text_ellipsis()
                .child(about)
        });
        button(id, format!("Open {title}"), colors)
            .h_auto()
            .w_full()
            .justify_start()
            .gap(px(16.0))
            .p(px(16.0))
            .bg(rgb(colors.surface))
            .cursor_pointer()
            .child(icon("play", rgb(colors.play)))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .gap(px(2.0))
                    .child(
                        div()
                            .font_family("Space Grotesk")
                            .font_weight(FontWeight::BOLD)
                            .text_size(px(18.0))
                            .child(title),
                    )
                    .children(about),
            )
    }

    /// What can be opened: a file, one that was open before or an example
    fn list(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let colors = self.colors();
        let session = self.session.read(cx);
        let message = session.message.clone();
        let recent = session.recent.entries().to_vec();
        let heading = |id: &'static str, level: usize, name: &'static str| {
            div()
                .id(id)
                .role(Role::Heading)
                .aria_level(level)
                .aria_label(name)
                .font_family("Space Grotesk")
                .font_weight(FontWeight::BOLD)
                .text_size(px(if level == 1 { 28.0 } else { 18.0 }))
                .child(name)
        };
        let group = |id: &'static str, name: &'static str| {
            div()
                .id(id)
                .role(Role::Group)
                .aria_label(name)
                .test_support()
                .flex()
                .flex_col()
                .gap(px(12.0))
        };
        let files = recent.into_iter().enumerate().map(|(index, entry)| {
            let path = entry.path.clone();
            self.card(
                ("recent", index),
                entry.title,
                [entry.path.display().to_string()],
            )
            .on_click(cx.listener(move |this, _, window, cx| {
                this.open_files(std::slice::from_ref(&path), window, cx);
            }))
        });
        let files: Vec<_> = files.collect();
        let left = session.left.iter().enumerate().map(|(index, song)| {
            let place = song.home.as_ref().map_or_else(
                || "Not in a file yet".into(),
                |home| home.path.display().to_string(),
            );
            let title = song.project.title.clone();
            let forget = button(
                ("forget", index),
                format!("Delete the copy of {title}"),
                colors,
            )
            .text_size(px(14.0))
            .on_click(cx.listener(move |this, _, window, cx| this.forget(index, window, cx)))
            .child("Delete");
            let card = self
                .card(("left", index), title, [place])
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.act(cx, |session| session.restore(index));
                }));
            div()
                .flex()
                .items_center()
                .gap(px(8.0))
                .child(div().flex_1().min_w_0().child(card))
                .child(forget)
        });
        let left: Vec<_> = left.collect();
        let examples = self.examples.iter().enumerate().map(|(index, card)| {
            let silent = match card.missing {
                0 => None,
                all if all == card.tracks => {
                    Some("Silent until its instruments are available".into())
                }
                some => Some(format!(
                    "{some} tracks are silent until their instruments are available"
                )),
            };
            let about = [card.about.clone()].into_iter().chain(silent);
            self.card(("song", index), card.title.clone(), about)
                .on_click(cx.listener(move |this, _, window, cx| this.open_song(index, window, cx)))
        });
        let examples: Vec<_> = examples.collect();
        div()
            .id("songs")
            .role(Role::Group)
            .aria_label("Songs")
            .test_support()
            .size_full()
            .overflow_y_scroll()
            .flex()
            .flex_col()
            .items_center()
            .p(px(48.0))
            .child(
                div()
                    .w_full()
                    .max_w(px(640.0))
                    .flex()
                    .flex_col()
                    .gap(px(24.0))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .child(heading("heading", 1, "Songs"))
                            .child(
                                button("open-file", "Open a file", colors)
                                    .text_size(px(14.0))
                                    .on_click(cx.listener(|this, _, window, cx| {
                                        this.choose_file(window, cx);
                                    }))
                                    .child(if self.reading.is_some() {
                                        "Opening…"
                                    } else {
                                        "Open…"
                                    }),
                            ),
                    )
                    .children(message.map(|message| self.alert(message)))
                    .when(!left.is_empty(), |this| {
                        this.child(
                            group("left-songs", "Not saved")
                                .child(heading("left-heading", 2, "Not saved"))
                                .child(
                                    div()
                                        .text_size(px(14.0))
                                        .child("These songs had changes when AeonTune ended."),
                                )
                                .children(left),
                        )
                    })
                    .when(!files.is_empty(), |this| {
                        this.child(
                            group("recent-files", "Recent files")
                                .child(heading("recent-heading", 2, "Recent files"))
                                .children(files),
                        )
                    })
                    .child(
                        group("examples", "Example songs")
                            .child(heading("examples-heading", 2, "Example songs"))
                            .children(examples),
                    ),
            )
    }

    fn alert(&self, message: String) -> impl IntoElement + use<> {
        div()
            .id("message")
            .role(Role::Alert)
            .aria_label(message.clone())
            .test_support()
            .overflow_hidden()
            .whitespace_nowrap()
            .text_ellipsis()
            .text_size(px(13.0))
            .text_color(rgb(self.colors().alert))
            .child(message)
    }

    /// Dark wells with a name and a value
    fn display(&self, roomy: bool, cx: &App) -> Option<impl IntoElement + use<>> {
        let session = self.session.read(cx);
        let song = session.song()?;
        let (bar, beat) = bar_and_beat(session.position(), song.picture.bar);
        let on = session.mode() != Mode::Stopped;
        let place = if on && session.looping { "Loop" } else { "Bar" };
        let lamp = session.mode() == Mode::Playing;
        let cells = [
            (place, format!("{bar}.{beat}"), 74.0),
            ("BPM", song.project.bpm().to_string(), 58.0),
            ("Key", key_name(&song.project), 64.0),
            ("Bars", song.picture.end.to_string(), 58.0),
        ];
        Some(
            div()
                .id("display")
                .role(Role::Group)
                .aria_label(format!("Bar {bar}, beat {beat}"))
                .test_support()
                .relative()
                .flex()
                .h(px(40.0))
                .bg(rgb(WELL))
                .border_1()
                .border_color(rgb(0x000000))
                .children(
                    cells
                        .into_iter()
                        .take(if roomy { 4 } else { 2 })
                        .enumerate()
                        .map(|(at, (name, value, width))| {
                            div()
                                .w(px(width))
                                .px(px(10.0))
                                .when(at > 0, |this| this.border_l_1().border_color(rgb(0x3a3a37)))
                                .child(
                                    div()
                                        .text_size(px(11.0))
                                        .line_height(px(16.0))
                                        .text_color(rgb(0xc9c9c2))
                                        .child(name),
                                )
                                .child(
                                    div()
                                        .text_size(px(16.0))
                                        .line_height(px(20.0))
                                        .font_weight(FontWeight::BOLD)
                                        .whitespace_nowrap()
                                        .text_color(rgb(GREEN))
                                        .child(value),
                                )
                        }),
                )
                .child(
                    div()
                        .absolute()
                        .top(px(5.0))
                        .left(px(65.0))
                        .size(px(4.0))
                        .bg(rgb(if lamp { GREEN } else { 0x24402c })),
                ),
        )
    }

    /// The device that plays, and a menu of those that could
    fn output(&self, cx: &App) -> impl IntoElement + use<> {
        let session = self.session.clone();
        let sound = self.session.read(cx).sound();
        let current = sound.device();
        let label = current.as_ref().map_or_else(
            || "Output".into(),
            |(device, _)| SharedString::from(device.name.clone()),
        );
        Button::new("output")
            .ghost()
            .label(label)
            .accessibility_label("Audio output")
            .dropdown_caret(true)
            .dropdown_menu(move |menu, _, cx| {
                let sound = session.read(cx).sound();
                let chosen = session.read(cx).output().map(String::from);
                let item = |name: String, id: Option<String>| {
                    let (session, checked) = (session.clone(), id == chosen);
                    PopupMenuItem::new(name)
                        .checked(checked)
                        .on_click(move |_, _, cx| {
                            session.update(cx, |session, cx| {
                                session.set_output(id.clone());
                                cx.notify();
                            });
                        })
                };
                let menu = menu.item(item("Same as the system".into(), None));
                sound
                    .outputs()
                    .into_iter()
                    .fold(menu.separator(), |menu, device| {
                        menu.item(item(device.name, Some(device.id)))
                    })
            })
    }

    fn transport(&self, roomy: bool, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let colors = self.colors();
        let session = self.session.read(cx);
        let song = session.song()?;
        let (mode, looping) = (session.mode(), session.looping);
        let (stopped, at_start) = (mode == Mode::Stopped, song.cursor == 0);
        let title = song.project.title.clone();
        let edited = song.is_edited();
        let message = session.message.clone();
        let about = session.news.clone().unwrap_or_else(|| {
            let edited = if edited { " · Edited" } else { "" };
            format!("{}{edited}", song.origin.about())
        });
        let (playing, paused) = (mode == Mode::Playing, mode == Mode::Paused);
        // The tip tells what the space bar would press.
        let key = |id: &'static str, name: &'static str, space: bool, on: Option<u32>| {
            let tip = format!("{name}{}", if space { " (Space)" } else { "" });
            square(lit_button(id, name, tip, on, colors))
        };
        let shape = |name, on: bool, color: u32| icon(name, rgb(if on { 0x141414 } else { color }));
        let amber = if self.dark { AMBER } else { 0x8a5a00 };
        let (song_on, loop_on) = (playing && !looping, playing && looping);
        let play = key(
            "play",
            "Play song",
            stopped && !looping,
            song_on.then_some(GREEN),
        )
        .on_click(cx.listener(|this, _, _, cx| this.act(cx, |session| session.play(false))))
        .child(shape("play", song_on, colors.play));
        let repeat = key(
            "loop",
            "Play loop",
            stopped && looping,
            loop_on.then_some(AMBER),
        )
        .on_click(cx.listener(|this, _, _, cx| this.act(cx, |session| session.play(true))))
        .child(shape("loop", loop_on, amber));
        let pause = key(
            "pause",
            if paused { "Resume" } else { "Pause" },
            !stopped,
            paused.then_some(AMBER),
        )
        .when(stopped, |this| this.opacity(0.45))
        .on_click(cx.listener(|this, _, _, cx| this.act(cx, Session::pause_or_resume)))
        .child(shape("pause", paused, colors.ink));
        let (name, idle) = if stopped && !at_start {
            ("Back to the start", false)
        } else {
            ("Stop", stopped)
        };
        let stop = key("stop", name, false, None)
            .when(idle, |this| this.opacity(0.45))
            .on_click(cx.listener(|this, _, _, cx| this.act(cx, Session::stop_or_return)))
            .child(shape("stop", false, colors.ink));
        let (can_undo, can_redo) = (
            song.history.can_undo() || song.turning.is_some(),
            song.history.can_redo(),
        );
        let undo = square(button("undo", "Undo", colors))
            .when(!can_undo, |this| this.opacity(0.45))
            .on_click(cx.listener(|this, _, _, cx| this.undo(cx)))
            .child(icon("undo", rgb(colors.ink)));
        let redo = square(button("redo", "Redo", colors))
            .when(!can_redo, |this| this.opacity(0.45))
            .on_click(cx.listener(|this, _, _, cx| this.redo(cx)))
            .child(icon("redo", rgb(colors.ink)));
        let about = match message {
            Some(message) => self.alert(message).into_any_element(),
            None => div()
                .id("about")
                .role(Role::Status)
                .aria_label(about.clone())
                .test_support()
                .text_size(px(12.0))
                .text_color(rgb(colors.quiet))
                .overflow_hidden()
                .whitespace_nowrap()
                .text_ellipsis()
                .child(about)
                .into_any_element(),
        };
        Some(
            self.plate()
                .flex_none()
                .h(px(TRANSPORT))
                .px(px(8.0))
                .flex()
                .items_center()
                .gap(px(12.0))
                .child(
                    div()
                        .id("transport")
                        .role(Role::Group)
                        .aria_label("Transport")
                        .flex()
                        .pl(px(1.0))
                        .child(play)
                        .child(repeat)
                        .child(pause)
                        .child(stop),
                )
                .children(self.display(roomy, cx))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .child(
                            div()
                                .font_family("Space Grotesk")
                                .font_weight(FontWeight::BOLD)
                                .text_size(px(16.0))
                                .line_height(px(20.0))
                                .overflow_hidden()
                                .whitespace_nowrap()
                                .text_ellipsis()
                                .child(title),
                        )
                        .child(about),
                )
                .child(
                    div()
                        .id("history")
                        .role(Role::Group)
                        .aria_label("Project history")
                        .flex()
                        .pl(px(1.0))
                        .child(undo)
                        .child(redo),
                )
                .child(self.output(cx))
                .child(
                    button("save-song", "Save", colors)
                        .text_size(px(14.0))
                        .when(!edited, |this| this.opacity(0.45))
                        .on_click(cx.listener(|this, _, window, cx| {
                            this.save(false, None, window, cx);
                        }))
                        .child("Save"),
                )
                .children(roomy.then(|| {
                    button("save-wav", "Save WAV", colors)
                        .text_size(px(14.0))
                        .on_click(cx.listener(|this, _, window, cx| this.save_wav(window, cx)))
                        .child("Save WAV")
                }))
                .child(
                    button("appearance", "Light or dark", colors)
                        .on_click(cx.listener(|this, _, window, cx| {
                            let next = if this.dark {
                                Appearance::Light
                            } else {
                                Appearance::Dark
                            };
                            this.appear(next, window, cx);
                        }))
                        .child(icon("contrast", rgb(colors.ink))),
                )
                .child(
                    button("close", "All songs", colors)
                        .gap(px(6.0))
                        .text_size(px(14.0))
                        .on_click(cx.listener(|this, _, window, cx| this.close(window, cx)))
                        .child(icon("left", rgb(colors.ink)))
                        .child("Songs"),
                ),
        )
    }

    /// A box with a black edge
    fn plate(&self) -> Div {
        let colors = self.colors();
        div()
            .border(px(EDGE))
            .border_color(rgb(colors.edge))
            .bg(rgb(colors.surface))
            .overflow_hidden()
    }

    /// The strip with the name of a panel
    fn bar(&self, name: &'static str) -> Div {
        let colors = self.colors();
        div()
            .h(px(PANEL_BAR))
            .flex_none()
            .pl(px(10.0))
            .flex()
            .items_center()
            .border_b_1()
            .border_color(rgb(colors.line))
            .child(
                div()
                    .flex_1()
                    .text_size(px(11.0))
                    .font_weight(FontWeight::MEDIUM)
                    .child(name),
            )
    }

    fn marker(&self, size: Size<f32>, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let colors = self.colors();
        let session = self.session.read(cx);
        let song = session.song()?;
        let view = self.timeline.read(cx).view;
        let tick = session.position();
        let (bar, duration) = (song.picture.bar, song.picture.duration);
        let x = (tick / f64::from(bar)) as f32 * view.bar_width - view.left;
        let (now, beat) = bar_and_beat(tick, bar);
        let (timeline, drags) = (self.timeline.downgrade(), self.drags.clone());
        let held = self.session.clone();
        let (play, focus) = (rgb(colors.play), rgb(colors.focus));
        let grip = div()
            .id("position")
            .role(Role::Slider)
            .aria_label("Play position")
            .aria_value(format!("Bar {now}, beat {beat}"))
            .aria_numeric_value(tick.floor())
            .aria_min_numeric_value(0.0)
            .aria_max_numeric_value(f64::from(duration.saturating_sub(1)))
            .test_support()
            .tab_index(0)
            .absolute()
            .left(px(x - 9.0))
            .top(px(BAND))
            .w(px(18.0))
            .h(px(17.0))
            .border_2()
            .border_color(transparent_black())
            .focus_visible(move |style| style.border_color(focus))
            .cursor(CursorStyle::ResizeLeftRight)
            .on_mouse_down(MouseButton::Left, move |_, _, cx| {
                cx.stop_propagation();
                let (timeline, session) = (timeline.clone(), held.clone());
                drags.start(move |at, _, cx| {
                    let Ok(view) = timeline.read_with(cx, |timeline, _| timeline.view) else {
                        return;
                    };
                    let tick = view.tick(f32::from(at.x) - lanes_left(), bar, duration);
                    session.update(cx, |session, cx| {
                        if session.position() as u32 != tick {
                            session.seek(tick);
                            cx.notify();
                        }
                    });
                });
            })
            .on_key_down(cx.listener(move |this, event: &KeyDownEvent, window, cx| {
                let stroke = &event.keystroke;
                if stroke.key == "space" && !event.is_held {
                    cx.stop_propagation();
                    window.dispatch_action(Box::new(TogglePlay), cx);
                    return;
                }
                let step = this.timeline.read(cx).view.step(bar);
                let from = this.session.read(cx).position();
                let shift = stroke.modifiers.shift;
                if let Some(to) = marker_key(&stroke.key, shift, from, step, bar, duration) {
                    cx.stop_propagation();
                    this.act(cx, |session| session.seek(to));
                }
            }))
            .child(
                canvas(
                    |_, _, _| (),
                    move |bounds, (), window, _| {
                        let (left, top) = (bounds.left(), bounds.top());
                        let at = |x: f32, y: f32| point(left + px(x), top + px(y));
                        let mut plate = PathBuilder::fill();
                        plate.add_polygon(
                            &[
                                at(0.0, 0.0),
                                at(14.0, 0.0),
                                at(14.0, 7.0),
                                at(7.0, 13.0),
                                at(0.0, 7.0),
                            ],
                            true,
                        );
                        if let Ok(path) = plate.build() {
                            window.paint_path(path, play);
                        }
                    },
                )
                .size_full(),
            );
        Some(
            div()
                .absolute()
                .top_0()
                .left(px(NAMES))
                .w(px(size.width))
                .h(px(size.height + RULER))
                .overflow_hidden()
                .child(
                    div()
                        .absolute()
                        .left(px(x - 1.0))
                        .top(px(BAND))
                        .bottom_0()
                        .w(px(2.0))
                        .bg(play),
                )
                .child(grip),
        )
    }

    /// The whole song in small. Drag the window to scroll and its edges to zoom.
    fn overview(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let colors = self.colors();
        let session = self.session.read(cx);
        let song = session.song()?;
        let view = self.timeline.read(cx).view;
        let wide = view.width + NAMES - GRIP * 2.0;
        let scale = wide / view.bars as f32;
        let (start, end) = view.shown();
        let position = (session.position() / f64::from(song.picture.bar)) as f32;
        let (picture, project) = (song.picture.clone(), song.project.clone());
        let left = MARGIN + EDGE + GRIP;
        let bar_at = move |x: Pixels| (f32::from(x) - left) / scale;
        let edge = |side: Edge, name: &'static str, bar: f32, x: f32| {
            let (timeline, drags) = (self.timeline.downgrade(), self.drags.clone());
            let keys = self.timeline.downgrade();
            let (ink, focus) = (rgb(colors.ink), rgb(colors.focus));
            let jump = ((end - start) / 8.0).max(1.0);
            div()
                .id(name)
                .role(Role::Slider)
                .aria_label(name)
                .aria_value(format!("Bar {}", bar.ceil()))
                .aria_numeric_value(f64::from(bar.ceil()))
                .test_support()
                .tab_index(0)
                .absolute()
                .left(px(x))
                .top_0()
                .w(px(GRIP))
                .h_full()
                .flex()
                .items_center()
                .justify_center()
                .bg(ink)
                .hover(move |style| style.bg(focus))
                .focus_visible(move |style| style.bg(focus))
                .cursor(CursorStyle::ResizeLeftRight)
                .on_mouse_down(MouseButton::Left, move |event, _, cx| {
                    cx.stop_propagation();
                    let (timeline, grab) = (timeline.clone(), bar_at(event.position.x) - bar);
                    drags.start(move |at, _, cx| {
                        let _ = timeline.update(cx, |timeline, cx| {
                            let to = bar_at(at.x) - grab;
                            timeline.change(|view| view.stretch(side, to), cx);
                        });
                    });
                })
                .on_key_down(move |event, _, cx| {
                    let by = match event.keystroke.key.as_str() {
                        "left" => -jump,
                        "right" => jump,
                        _ => return,
                    };
                    cx.stop_propagation();
                    let _ = keys.update(cx, |timeline, cx| {
                        timeline.change(|view| view.stretch(side, bar + by), cx);
                    });
                })
                .child(div().w(px(2.0)).h(px(13.0)).bg(rgb(colors.surface)))
        };
        let (timeline, drags) = (self.timeline.downgrade(), self.drags.clone());
        let keys = self.timeline.downgrade();
        let jump = ((end - start) / 8.0).max(1.0);
        let scroll = move |view: &mut View, bar: f32| {
            view.scroll(bar * view.bar_width - view.left, 0.0);
        };
        let focus = rgb(colors.focus);
        Some(
            div()
                .id("overview")
                .role(Role::ScrollBar)
                .aria_label("Song overview")
                .aria_value(format!(
                    "Visible bars {} to {}",
                    start.floor() as u32 + 1,
                    end.ceil() as u32
                ))
                .test_support()
                .tab_index(0)
                .relative()
                .h(px(OVERVIEW))
                .border_t_2()
                .border_color(rgb(colors.edge))
                .focus_visible(move |style| style.border_color(focus))
                .bg(rgb(colors.ruler))
                .cursor(CursorStyle::PointingHand)
                .on_mouse_down(MouseButton::Left, move |event, window, cx| {
                    window.prevent_default();
                    let bar = bar_at(event.position.x);
                    // Outside of the window, the view comes under the pointer first.
                    let inside = (start..=end).contains(&bar);
                    let grab = if inside {
                        bar - start
                    } else {
                        (end - start) / 2.0
                    };
                    if !inside {
                        let _ = timeline.update(cx, |timeline, cx| {
                            timeline.change(|view| view.center(bar), cx);
                        });
                    }
                    let timeline = timeline.clone();
                    drags.start(move |at, _, cx| {
                        let _ = timeline.update(cx, |timeline, cx| {
                            timeline.change(|view| scroll(view, bar_at(at.x) - grab), cx);
                        });
                    });
                })
                .on_key_down(move |event, _, cx| {
                    let by = match event.keystroke.key.as_str() {
                        "left" => -jump,
                        "right" => jump,
                        _ => return,
                    };
                    cx.stop_propagation();
                    let _ = keys.update(cx, |timeline, cx| {
                        timeline.change(|view| view.scroll(by * view.bar_width, 0.0), cx);
                    });
                })
                .child(
                    canvas(
                        |_, _, _| (),
                        move |bounds, (), window, _| {
                            let mut paint =
                                |x: f32, y: f32, width: f32, height: f32, color: Hsla| {
                                    let origin = bounds.origin + point(px(GRIP + x), px(y));
                                    window.paint_quad(fill(
                                        Bounds::new(origin, size(px(width), px(height))),
                                        color,
                                    ));
                                };
                            let height = f32::from(bounds.size.height);
                            paint(0.0, 0.0, wide, height, rgb(colors.page).into());
                            let row = (height - 6.0) / project.tracks.len().max(1) as f32;
                            let bars = |tick: u32| tick as f32 / picture.bar as f32 * scale;
                            for clip in &picture.clips {
                                let track = &project.tracks[clip.track];
                                paint(
                                    bars(clip.start),
                                    3.0 + (clip.track as f32 + 0.12) * row,
                                    bars(clip.end - clip.start),
                                    row * 0.76,
                                    crate::colors::track_color(track.color, clip.track, 1),
                                );
                            }
                            let ink: Hsla = rgb(colors.ink).into();
                            paint(picture.end as f32 * scale, 0.0, 2.0, height, ink);
                            let (left, width) = (start * scale, (end - start) * scale);
                            paint(left, 0.0, width, height, rgba(colors.veil).into());
                            paint(left, 0.0, width, 3.0, ink);
                            paint(left, height - 3.0, width, 3.0, ink);
                            paint(position * scale, 0.0, 2.0, height, rgb(colors.play).into());
                        },
                    )
                    .size_full(),
                )
                .child(edge(Edge::Left, "First visible bar", start, start * scale))
                .child(edge(
                    Edge::Right,
                    "Last visible bar",
                    end,
                    GRIP + end * scale,
                )),
        )
    }

    fn studio(
        &self,
        places: &Places,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Option<impl IntoElement + use<>> {
        let colors = self.colors();
        self.session.read(cx).song()?;
        let lanes = places.lanes;
        let tool = |id: &'static str, name: &'static str, shape: &'static str| {
            button(id, name, colors)
                .size(px(PANEL_BAR - 1.0))
                .border_color(transparent_black())
                .bg(transparent_black())
                .child(icon(shape, rgb(colors.ink)))
        };
        let arrangement = self
            .plate()
            .flex_none()
            .child(
                self.bar("ARRANGEMENT")
                    .child(
                        tool("zoom-out", "Zoom out", "minus")
                            .on_click(cx.listener(|this, _, _, cx| this.zoom(0.5, cx))),
                    )
                    .child(
                        tool("zoom-in", "Zoom in", "plus")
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
        let mixer = Mixer {
            session: &self.session,
            opened: &self.opened,
            drags: &self.drags,
            colors,
            scroll: &self.channels,
            width: lanes.width + NAMES,
        };
        let fold = |id: &'static str, name: &'static str, open: bool| {
            let what = if open { "Fold" } else { "Open" };
            button(id, format!("{what} the {name}"), colors)
                .size(px(PANEL_BAR - 1.0))
                .border_color(transparent_black())
                .bg(transparent_black())
                .aria_expanded(open)
                .child(icon(if open { "minus" } else { "plus" }, rgb(colors.ink)))
        };
        // It is drawn again only when it changes or moves, as it has hundreds of knobs.
        let height = self.rack.read(cx).height(window, cx);
        let modules = AnyView::from(self.rack.clone())
            .cached(StyleRefinement::default().w_full().h(px(height)));
        let rack = self
            .plate()
            .flex_none()
            .child(self.bar("INSTRUMENTS").child(
                fold("fold-rack", "instruments", self.instruments).on_click(cx.listener(
                    |this, _, _, cx| {
                        this.instruments = !this.instruments;
                        cx.notify();
                    },
                )),
            ))
            .when(self.instruments, |this| {
                this.child(
                    div()
                        .p(px(GAP_IN_RACK))
                        .bg(rgb(colors.inset))
                        .child(modules),
                )
            });
        let mixer = self
            .plate()
            .flex_none()
            .child(
                self.bar("MIXER")
                    .child(
                        fold("fold-mixer", "mixer", self.mixer).on_click(cx.listener(
                            |this, _, _, cx| {
                                this.mixer = !this.mixer;
                                cx.notify();
                            },
                        )),
                    ),
            )
            .when(self.mixer, |this| {
                // Its meters move with every frame, so it is made only where it can be seen.
                let seen = self.page.bounds().size.height - self.page.offset().y;
                let shown = self.page.bounds().size.height == px(0.0) || px(places.mixer) < seen;
                this.child(
                    div()
                        .h(px(places.inside))
                        .children(shown.then(|| mixer.draw(cx))),
                )
            });
        Some(
            div()
                .size_full()
                .px(px(MARGIN))
                .pt(px(MARGIN))
                .flex()
                .flex_col()
                .gap(px(GAP))
                .children(self.transport(f32::from(window.viewport_size().width) >= ROOMY, cx))
                .child(
                    div()
                        .id("page")
                        .test_support()
                        .flex_1()
                        .min_h_0()
                        .overflow_y_scroll()
                        .track_scroll(&self.page)
                        .flex()
                        .flex_col()
                        .gap(px(GAP))
                        .pb(px(MARGIN))
                        .child(arrangement)
                        .child(rack)
                        .child(mixer),
                ),
        )
    }
}

impl Render for Workspace {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // Keys reach the studio also after what had the focus is gone.
        if window.focused(cx).is_none() {
            self.focus.focus(window, cx);
        }
        let places = self.measure(window, cx);
        let lanes = places.lanes;
        self.timeline.update(cx, |timeline, _| {
            timeline.view.resize(lanes.width, lanes.height)
        });
        let colors = self.colors();
        let song = self.session.read(cx).song();
        let missing = song.is_some_and(|song| !song.missing.is_empty());
        let open = song.is_some();
        div()
            .id("aeontune")
            .role(Role::Application)
            .aria_label("AeonTune")
            .track_focus(&self.focus)
            .size_full()
            .font_family("IBM Plex Sans")
            .text_color(rgb(colors.ink))
            .bg(rgb(colors.page))
            .on_key_down(cx.listener(Self::key))
            .on_action(cx.listener(|this, _: &ClearRecent, _, cx| {
                this.act(cx, |session| session.recent.clear());
            }))
            .on_action(cx.listener(|this, _: &ZoomIn, _, cx| this.zoom(2.0, cx)))
            .on_action(cx.listener(|this, _: &ZoomOut, _, cx| this.zoom(0.5, cx)))
            .on_action(cx.listener(|this, _: &ShowRack, window, cx| {
                this.show_panel(true, window, cx);
            }))
            .on_action(cx.listener(|this, _: &ShowMixer, window, cx| {
                this.show_panel(false, window, cx);
            }))
            .on_action(cx.listener(|this, _: &SystemMode, window, cx| {
                this.appear(Appearance::System, window, cx);
            }))
            .on_action(cx.listener(|this, _: &LightMode, window, cx| {
                this.appear(Appearance::Light, window, cx);
            }))
            .on_action(cx.listener(|this, _: &DarkMode, window, cx| {
                this.appear(Appearance::Dark, window, cx);
            }))
            // The menu shows what has to wait for the dialog as not available.
            .when(self.saving.is_none(), |this| {
                this.on_action(cx.listener(|this, open: &OpenSong, window, cx| {
                    this.open_song(open.index, window, cx);
                }))
                .on_action(cx.listener(|this, _: &OpenFile, window, cx| {
                    this.choose_file(window, cx);
                }))
                .on_action(cx.listener(|this, open: &OpenRecent, window, cx| {
                    this.open_files(std::slice::from_ref(&open.path), window, cx);
                }))
                .on_drop(cx.listener(
                    |this, files: &ExternalPaths, window, cx| {
                        this.open_files(files.paths(), window, cx);
                    },
                ))
            })
            .when(open && self.saving.is_none(), |this| {
                this.on_action(cx.listener(|this, _: &CloseSong, window, cx| {
                    this.close(window, cx);
                }))
                .on_action(cx.listener(|this, _: &Save, window, cx| {
                    this.save(false, None, window, cx);
                }))
                .on_action(cx.listener(|this, _: &SaveAs, window, cx| {
                    this.save(true, None, window, cx);
                }))
                .on_action(
                    cx.listener(|this, _: &ExportMidi, window, cx| this.export_midi(window, cx)),
                )
                .on_action(cx.listener(|this, _: &Undo, _, cx| this.undo(cx)))
                .on_action(cx.listener(|this, _: &Redo, _, cx| this.redo(cx)))
                .on_action(cx.listener(|this, _: &SaveWav, window, cx| {
                    this.save_wav(window, cx);
                }))
            })
            .when(missing && self.saving.is_none(), |this| {
                this.on_action(
                    cx.listener(|this, _: &FindSounds, window, cx| this.find_sounds(window, cx)),
                )
            })
            .when(open, |this| {
                // Without a song the menu shows these as not available.
                this.on_action(cx.listener(|this, _: &TogglePlay, _, cx| {
                    this.act(cx, Session::toggle);
                }))
                .on_action(cx.listener(|this, _: &PlaySong, _, cx| {
                    this.act(cx, |session| session.play(false));
                }))
                .on_action(cx.listener(|this, _: &PlayLoop, _, cx| {
                    this.act(cx, |session| session.play(true));
                }))
                .on_action(cx.listener(|this, _: &Stop, _, cx| this.act(cx, Session::stop)))
                .on_action(cx.listener(|this, _: &GoToStart, _, cx| {
                    this.act(cx, |session| session.seek(0));
                }))
            })
            .child(self.drags.watch())
            .map(|this| match self.studio(&places, window, cx) {
                Some(studio) => this.child(studio),
                None => this.child(self.list(cx)),
            })
            .children(self.saving.clone())
    }
}
