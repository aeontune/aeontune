//! The window without a screen and without a device: real hit tests, focus and the names for a
//! screen reader

use crate::panels::{Dock, Extent, Panel};
use crate::session::{Channel, Mode, Session};
use crate::songs::{Origin, Song};
use crate::view::MIN_BAR;
use crate::workspace::Workspace;
use aeon_devices::Sound;
use aeon_play::channel_panel::EffectType;
use gpui_kit::base::Root;
use gpui_kit::test::{TestQueryExt, TestWindowExt};
// Not everything of it, because its `test` would take the place of the one of Rust.
use gpui_kit::{
    AnyWindowHandle, App, AppContext, Entity, ExternalPaths, FileDropEvent, PlatformInput, Role,
    ScrollDelta, TestAppContext, Window, point, px, size,
};
use std::path::PathBuf;

const BAR: u32 = 1920;

pub struct Studio {
    window: AnyWindowHandle,
    pub session: Entity<Session>,
    pub workspace: Entity<Workspace>,
}

/// The window with Warehouse Sunrise, and the instruments folded to see the mixer
pub fn open(cx: &mut TestAppContext) -> Studio {
    open_song(cx, 0)
}

/// Its first three tracks are drum machines that are not in Rust yet.
const POCKET_QUEST: usize = 1;

pub fn open_song(cx: &mut TestAppContext, song: usize) -> Studio {
    cx.update(|cx| {
        gpui_kit::init(cx);
        crate::bind(cx);
    });
    let session = cx.new(|_| Session::new(Sound::unheard()));
    let mut workspace = None;
    let window = cx.open_window(size(px(1440.0), px(1020.0)), |window, cx| {
        let view = cx.new(|cx| Workspace::new(session.clone(), window, cx));
        workspace = Some(view.clone());
        Root::new(view, window, cx)
    });
    let studio = Studio {
        window: window.into(),
        session,
        workspace: workspace.unwrap(),
    };
    studio.run(cx, |window, cx, studio| {
        assert_eq!(studio.mode(cx), Mode::Stopped);
        window.click(("song", song), cx);
        assert!(studio.session.read(cx).song().is_some());
        window.click("fold-rack", cx);
    });
    studio
}

impl Studio {
    /// Not through the handle of the root, which a frame has to draw
    pub fn run(&self, cx: &mut TestAppContext, act: impl FnOnce(&mut Window, &mut App, &Self)) {
        cx.update_window(self.window, |_, window, cx| {
            window.render_frame(cx);
            act(window, cx, self);
        })
        .unwrap();
    }

    fn mode(&self, cx: &App) -> Mode {
        self.session.read(cx).mode()
    }

    fn bar(&self, cx: &App) -> f64 {
        self.session.read(cx).position() / f64::from(BAR)
    }

    fn bar_width(&self, cx: &App) -> f32 {
        self.workspace.read(cx).timeline.read(cx).view.bar_width
    }
}

#[gpui_kit::test]
fn the_space_bar_plays_and_pauses(cx: &mut TestAppContext) {
    let studio = open(cx);
    studio.run(cx, |window, cx, studio| {
        window.press("space", cx);
        assert_eq!(studio.mode(cx), Mode::Playing);
        window.press("space", cx);
        assert_eq!(studio.mode(cx), Mode::Paused);
        // A click on a button leaves the space bar with the transport.
        window.click("loop", cx);
        assert_eq!(studio.mode(cx), Mode::Playing);
        window.press("space", cx);
        assert_eq!(studio.mode(cx), Mode::Paused);
        window.click("stop", cx);
        assert_eq!(studio.mode(cx), Mode::Stopped);
        // So does a fader that was clicked.
        window.click(("gain", 3usize), cx);
        window.press("space", cx);
    });
    // The fader passes it on, which takes until after the key press.
    studio.run(cx, |_, cx, studio| {
        assert_eq!(studio.mode(cx), Mode::Playing);
        assert!(studio.session.read(cx).looping);
    });
}

#[gpui_kit::test]
fn the_space_bar_presses_a_button_that_the_keyboard_moved_to(cx: &mut TestAppContext) {
    open(cx).run(cx, |window, cx, studio| {
        // The fourth button of the transport
        window.press("tab", cx);
        window.press("space", cx);
        assert_eq!(studio.mode(cx), Mode::Playing);
        window.press("tab", cx);
        window.press("tab", cx);
        window.press("tab", cx);
        window.press("space", cx);
        assert_eq!(studio.mode(cx), Mode::Stopped);
    });
}

#[gpui_kit::test]
fn a_click_on_the_ruler_moves_the_marker_and_a_drag_scrolls(cx: &mut TestAppContext) {
    open(cx).run(cx, |window, cx, studio| {
        // Bars are 64 pixels wide.
        window.click_at("ruler", point(px(640.0), px(40.0)), cx);
        assert_eq!(studio.bar(cx), 10.0);
        let marker = window.find("position");
        assert_eq!(marker.role(), Some(Role::Slider));
        assert_eq!(marker.value(), Some("Bar 11, beat 1"));
        let from = window.find("ruler").bounds().origin + point(px(700.0), px(40.0));
        window.drag(from, from - point(px(320.0), px(0.0)), cx);
        assert_eq!(studio.bar(cx), 10.0);
        let view = studio.workspace.read(cx).timeline.read(cx).view;
        assert_eq!(view.left, 320.0);
    });
}

#[gpui_kit::test]
fn the_marker_follows_the_pointer_and_the_keys(cx: &mut TestAppContext) {
    open(cx).run(cx, |window, cx, studio| {
        let from = window.find("position").bounds().center();
        window.drag(from, from + point(px(64.0 * 3.0 + 16.0), px(200.0)), cx);
        assert_eq!(studio.bar(cx), 3.25);
    });
}

#[gpui_kit::test]
fn the_pins_of_the_loop_follow_the_pointer(cx: &mut TestAppContext) {
    open(cx).run(cx, |window, cx, studio| {
        let pin = window.find("Loop end");
        assert_eq!(pin.value(), Some("Bar 4"));
        let from = pin.bounds().center();
        window.drag(from, from + point(px(64.0 * 4.0), px(0.0)), cx);
        assert_eq!(window.find("Loop end").value(), Some("Bar 8"));
        let from = window.find("Loop start").bounds().center();
        window.drag(from, from + point(px(64.0 * 40.0), px(0.0)), cx);
        // It stops at the other pin, also where the pointer leaves the window.
        assert_eq!(studio.session.read(cx).song().unwrap().loop_bars, (8, 8));
    });
}

#[gpui_kit::test]
fn the_overview_scrolls_and_zooms(cx: &mut TestAppContext) {
    open(cx).run(cx, |window, cx, studio| {
        assert_eq!(studio.bar_width(cx), 64.0);
        let from = window.find("Last visible bar").bounds().center();
        let end = window.find("overview").bounds().right() - px(7.0);
        window.drag(from, point(end, from.y), cx);
        // The whole song with its spare bars
        assert_eq!(studio.bar_width(cx), 19.0);
        window.click("zoom-in", cx);
        assert_eq!(studio.bar_width(cx), 38.0);
        for _ in 0..4 {
            window.press("cmd--", cx);
        }
        assert_eq!(studio.bar_width(cx), MIN_BAR);
    });
}

#[gpui_kit::test]
fn the_mixer_turns_what_is_heard(cx: &mut TestAppContext) {
    open(cx).run(cx, |window, cx, studio| {
        let strip = |cx: &App| {
            let session = studio.session.read(cx);
            session.strip(Channel::Track(3)).unwrap()
        };
        assert_eq!(
            window.find(("gain", 3usize)).label(),
            Some("Reese bass volume")
        );
        let before = strip(cx);
        // From the cap of the fader, which stays under the pointer
        let well = window.find(("gain", 3usize)).bounds();
        let cap = well.bottom() - px(2.0 + 11.0 + before.gain as f32 * 118.0);
        let from = point(well.center().x, cap + px(4.0));
        window.drag(from, from + point(px(0.0), px(59.0)), cx);
        assert!((strip(cx).gain - (before.gain - 0.5)).abs() < 0.011);
        let pan = window.find(("pan", 3usize)).bounds().center();
        window.drag(pan, pan + point(px(20.0), px(0.0)), cx);
        assert_eq!(strip(cx).pan, 0.28);
        window.press("end", cx);
        assert_eq!(strip(cx).pan, 1.0);
        window.double_click(("pan", 3usize), cx);
        assert_eq!(strip(cx).pan, 0.0);
        window.click(("trim", 3usize), cx);
        window.press("up", cx);
        assert_eq!(strip(cx).trim, 0.5);
        window.click(("mute", 3usize), cx);
        window.click(("solo", 3usize), cx);
        assert!(strip(cx).muted && strip(cx).solo);
        assert_eq!(
            window.find(("mute", 3usize)).label(),
            Some("Mute Reese bass")
        );
    });
}

#[gpui_kit::test]
fn undo_takes_back_a_whole_turn(cx: &mut TestAppContext) {
    let studio = open(cx);
    let strip = |cx: &App, studio: &Studio| {
        let session = studio.session.read(cx);
        session.strip(Channel::Track(3)).unwrap()
    };
    let mut before = None;
    studio.run(cx, |window, cx, studio| {
        before = Some(strip(cx, studio));
        let pan = window.find(("pan", 3usize)).bounds().center();
        window.drag(pan, pan + point(px(20.0), px(0.0)), cx);
        window.click(("mute", 3usize), cx);
        window.press("cmd-z", cx);
    });
    studio.run(cx, |window, cx, studio| {
        let now = strip(cx, studio);
        assert!(!now.muted && now.pan != 0.0);
        window.click("undo", cx);
        assert_eq!(Some(strip(cx, studio)), before);
        // There is nothing more to undo, which is no mistake.
        window.click("undo", cx);
        assert!(window.try_find("message").is_none());
        window.press("cmd-shift-z", cx);
    });
    studio.run(cx, |window, cx, studio| {
        assert_eq!(strip(cx, studio).pan, 0.28);
        window.click("redo", cx);
        assert!(strip(cx, studio).muted);
    });
}

#[gpui_kit::test]
fn what_cannot_be_heard_yet_says_so(cx: &mut TestAppContext) {
    open_song(cx, POCKET_QUEST).run(cx, |window, _, _| {
        let name = |track: usize| window.find(("track", track)).label().map(String::from);
        assert_eq!(
            name(0).as_deref(),
            Some("Ahjo Vasara drums, Ahjo Vasara · Not available yet")
        );
        assert_eq!(name(3).as_deref(), Some("Bass, Ukko"));
    });
}

#[gpui_kit::test]
fn a_clip_has_a_name_for_screen_readers(cx: &mut TestAppContext) {
    open(cx).run(cx, |window, _, _| {
        let track = window.find(("track", 0usize));
        assert_eq!(track.label(), Some("Kaleva break, Kaleva"));
        let clip = window.find_by_label("Pattern 1 of Kaleva break, bars 5 to 8");
        assert_eq!(clip.role(), Some(Role::Cell));
    });
}

#[gpui_kit::test]
fn the_mixer_folds_and_the_songs_come_back(cx: &mut TestAppContext) {
    open(cx).run(cx, |window, cx, studio| {
        let height = window.find("lanes").bounds().size.height;
        window.click("fold-mixer", cx);
        assert!(window.try_find("channels").is_none());
        assert!(window.find("lanes").bounds().size.height > height + px(300.0));
        window.press("space", cx);
        window.click("close", cx);
        assert_eq!(studio.mode(cx), Mode::Stopped);
        assert!(window.try_find("timeline").is_none());
        // Without a song the space bar has nothing to play.
        window.press("space", cx);
        assert_eq!(studio.mode(cx), Mode::Stopped);
        window.click(("song", 1usize), cx);
        let song = studio.session.read(cx).song().unwrap();
        assert_eq!(song.project.title, "Pocket Quest");
    });
}

#[gpui_kit::test]
fn light_and_dark_change_the_studio_and_the_menus(cx: &mut TestAppContext) {
    use gpui_kit::component::ActiveTheme;
    open(cx).run(cx, |window, cx, studio| {
        for _ in 0..2 {
            let before = studio.workspace.read(cx).colors().page;
            window.click("appearance", cx);
            let page = studio.workspace.read(cx).colors().page;
            assert_ne!(page, before);
            assert_eq!(cx.theme().is_dark(), page == crate::colors::DARK.page);
            // All of it on and off in both colours
            for button in ["play", "loop", "pause", "stop"] {
                window.click(button, cx);
            }
        }
    });
}

/// Pick a place in the dialog of the system.
fn choose(cx: &mut TestAppContext, name: &str) -> PathBuf {
    let folder = format!("aeontune-window-{}", std::process::id());
    let folder = std::env::temp_dir().join(folder);
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join(name);
    let chosen = path.clone();
    cx.simulate_new_path_selection(|_| Some(chosen));
    path
}

#[gpui_kit::test]
fn a_song_is_saved_as_a_mix_and_as_tracks(cx: &mut TestAppContext) {
    let studio = open(cx);
    studio.run(cx, |window, cx, studio| {
        // One track alone takes less time.
        window.click(("solo", 3usize), cx);
        window.click("save-wav", cx);
        window.render_frame(cx);
        assert_eq!(window.find("mix").role(), Some(Role::RadioButton));
        assert!(window.try_find("Raw").is_none());
        // Keys stay in the dialog.
        window.press("space", cx);
        assert_eq!(studio.mode(cx), Mode::Stopped);
        window.click("save", cx);
    });
    let path = choose(cx, "mix.wav");
    cx.run_until_parked();
    studio.run(cx, |window, cx, _| {
        assert_eq!(window.find("saved").label(), Some("Saved mix.wav."));
        assert!(std::fs::read(&path).unwrap().starts_with(b"RIFF"));
        window.click("tracks", cx);
        // The result of the mix is gone, and the ways to save a track are there.
        assert!(window.try_find("saved").is_none());
        window.click("Raw", cx);
        window.click("save", cx);
    });
    let path = choose(cx, "tracks.zip");
    cx.run_until_parked();
    studio.run(cx, |window, cx, _| {
        assert!(window.try_find("saved").is_some());
        assert!(std::fs::read(&path).unwrap().starts_with(b"PK"));
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
        window.press("escape", cx);
    });
    studio.run(cx, |window, cx, studio| {
        assert!(window.try_find("save").is_none());
        // The space bar is back with the transport.
        window.press("space", cx);
        assert_eq!(studio.mode(cx), Mode::Playing);
    });
}

#[gpui_kit::test]
fn a_save_without_a_place_or_a_sound_does_nothing(cx: &mut TestAppContext) {
    let studio = open_song(cx, POCKET_QUEST);
    studio.run(cx, |window, cx, _| {
        window.press("cmd-e", cx);
    });
    studio.run(cx, |window, cx, _| {
        window.click("save", cx);
    });
    cx.simulate_new_path_selection(|_| None);
    cx.run_until_parked();
    studio.run(cx, |window, cx, _| {
        assert!(window.try_find("saved").is_none() && window.try_find("error").is_none());
        window.click("leave", cx);
    });
    studio.run(cx, |window, cx, _| {
        assert!(window.try_find("save").is_none());
        // The drum machine is not in Rust yet, so alone it is silent.
        window.click(("solo", 0usize), cx);
        window.click("save-wav", cx);
        window.render_frame(cx);
        window.click("save", cx);
    });
    assert!(!cx.did_prompt_for_new_path());
}

#[gpui_kit::test]
fn a_save_that_runs_can_be_cancelled(cx: &mut TestAppContext) {
    let studio = open(cx);
    studio.run(cx, |window, cx, _| {
        window.click("save-wav", cx);
        window.render_frame(cx);
        window.click("save", cx);
    });
    let path = choose(cx, "never.wav");
    let mut cancelled = false;
    while !cancelled && cx.executor().tick() {
        studio.run(cx, |window, cx, _| {
            if window.try_find("progress").is_some() {
                assert_eq!(window.find("leave").label(), Some("Cancel"));
                window.press("escape", cx);
                assert!(window.try_find("progress").is_none());
                // It ends the save and leaves the dialog open.
                assert_eq!(window.find("leave").label(), Some("Close"));
                cancelled = true;
            }
        });
    }
    assert!(cancelled);
    cx.run_until_parked();
    assert!(!path.exists());
    studio.run(cx, |window, _, _| {
        assert!(window.try_find("saved").is_none() && window.try_find("error").is_none());
    });
}

/// A folder of a test with a copy of Pocket Quest
struct Files(PathBuf);

impl Files {
    fn new(name: &str) -> Self {
        let folder = std::env::temp_dir().join(format!("aeontune-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let this = Self(folder.canonicalize().unwrap());
        this.write(1);
        this
    }

    fn song(&self) -> PathBuf {
        self.0.join("Min låt.aeon")
    }

    /// Put an example song into the file.
    fn write(&self, example: usize) {
        std::fs::write(self.song(), crate::songs::BUILT_IN[example].1).unwrap();
    }
}

impl Drop for Files {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

impl Studio {
    /// Turn a fader, which is a change of the song.
    fn turn(&self, cx: &mut TestAppContext, gain: f64) {
        self.run(cx, |_, cx, studio| {
            studio.session.update(cx, |session, cx| {
                session.mix(Channel::Track(3), |strip| strip.gain = gain);
                session.settle();
                cx.notify();
            });
        });
    }

    fn about(&self, cx: &mut TestAppContext) -> String {
        let mut about = String::new();
        self.run(cx, |window, _, _| {
            about = window.find("about").label().unwrap().into();
        });
        about
    }

    fn message(&self, cx: &App) -> Option<String> {
        self.session.read(cx).message.clone()
    }

    fn title(&self, cx: &App) -> Option<String> {
        let session = self.session.read(cx);
        session.song().map(|song| song.project.title.clone())
    }

    fn open_path(&self, cx: &mut TestAppContext, path: &std::path::Path) {
        let paths = [path.to_path_buf()];
        self.run(cx, |window, cx, studio| {
            studio.workspace.update(cx, |workspace, cx| {
                workspace.open_files(&paths, window, cx);
            });
        });
        cx.run_until_parked();
    }
}

#[gpui_kit::test]
fn a_file_opens_from_the_dialog_and_is_remembered(cx: &mut TestAppContext) {
    let files = Files::new("dialog");
    let studio = open(cx);
    studio.run(cx, |window, cx, _| window.press("cmd-o", cx));
    cx.run_until_parked();
    let song = files.song();
    cx.simulate_path_prompt_response(|options| {
        assert!(options.files && !options.directories && !options.multiple);
        Some(vec![song])
    });
    cx.run_until_parked();
    studio.run(cx, |window, cx, studio| {
        assert_eq!(studio.title(cx).as_deref(), Some("Pocket Quest"));
        assert!(window.try_find("timeline").is_some());
        window.press("cmd-w", cx);
    });
    studio.run(cx, |window, cx, studio| {
        assert_eq!(studio.title(cx), None);
        let card = window.find(("recent", 0usize));
        assert_eq!(card.label(), Some("Open Pocket Quest"));
        window.click(("recent", 0usize), cx);
    });
    cx.run_until_parked();
    studio.run(cx, |_, cx, studio| {
        assert_eq!(studio.title(cx).as_deref(), Some("Pocket Quest"));
    });
}

#[gpui_kit::test]
fn a_file_is_read_again_only_after_it_changed(cx: &mut TestAppContext) {
    let files = Files::new("again");
    let studio = open(cx);
    studio.open_path(cx, &files.song());
    studio.turn(cx, 0.125);
    let gain = |cx: &App, studio: &Studio| {
        let session = studio.session.read(cx);
        session.strip(Channel::Track(3)).unwrap().gain
    };
    studio.open_path(cx, &files.song());
    assert!(!cx.has_pending_prompt());
    studio.run(cx, |_, cx, studio| {
        assert_eq!(gain(cx, studio), 0.125);
        studio.session.update(cx, |session, _| session.play(false));
    });
    files.write(2);
    studio.open_path(cx, &files.song());
    cx.simulate_prompt_answer("Don’t Save");
    cx.run_until_parked();
    studio.run(cx, |_, cx, studio| {
        assert_eq!(studio.title(cx).as_deref(), Some("Clockwork Picnic"));
        assert_eq!(studio.mode(cx), Mode::Stopped);
        assert_ne!(gain(cx, studio), 0.125);
    });
}

#[gpui_kit::test]
fn a_file_that_does_not_open_leaves_the_song_and_says_why(cx: &mut TestAppContext) {
    let files = Files::new("damaged");
    let studio = open(cx);
    std::fs::write(files.song(), b"something else").unwrap();
    studio.open_path(cx, &files.song());
    studio.run(cx, |window, cx, studio| {
        assert_eq!(studio.title(cx).as_deref(), Some("Warehouse Sunrise"));
        assert_eq!(
            window.find("message").label(),
            Some("This file is damaged or is not an AeonTune project.")
        );
        assert!(studio.session.read(cx).recent.entries().is_empty());
    });
    studio.open_path(cx, &files.0.join("Gone.aeon"));
    studio.run(cx, |window, _, _| {
        assert_eq!(
            window.find("message").label(),
            Some("Gone.aeon cannot be found. It may have been moved or deleted.")
        );
    });
}

#[gpui_kit::test]
fn a_file_opens_when_it_is_dropped(cx: &mut TestAppContext) {
    let files = Files::new("drop");
    let studio = open(cx);
    let position = point(px(700.0), px(300.0));
    let paths = ExternalPaths([files.song()].into_iter().collect());
    studio.run(cx, |window, cx, _| {
        window.dispatch_event(
            PlatformInput::FileDrop(FileDropEvent::Entered { position, paths }),
            cx,
        );
    });
    studio.run(cx, |window, cx, _| {
        let drop = FileDropEvent::Submit { position };
        window.dispatch_event(PlatformInput::FileDrop(drop), cx);
    });
    cx.run_until_parked();
    studio.run(cx, |_, cx, studio| {
        assert_eq!(studio.title(cx).as_deref(), Some("Pocket Quest"));
    });
}

#[test]
fn a_double_click_gives_the_path_of_the_file() {
    let urls = [
        "file:///Songs/Min%20l%C3%A5t.aeon",
        "https://example.com/a.aeon",
    ];
    let paths = crate::paths(urls.map(String::from).into());
    assert_eq!(paths, [PathBuf::from("/Songs/Min låt.aeon")]);
}

/// The fader that `turn` turns, as a file has it
fn gain_in(path: &std::path::Path) -> f64 {
    aeon_files::open(path).ok().unwrap().0.project.tracks[3].gain
}

#[gpui_kit::test]
fn a_song_is_saved_in_its_file_and_under_another_name(cx: &mut TestAppContext) {
    let files = Files::new("save");
    let studio = open(cx);
    studio.turn(cx, 0.25);
    assert_eq!(studio.about(cx), "Example song · Edited");
    // An example has no file of its own, so the system asks for one.
    studio.run(cx, |window, cx, _| window.click("save-song", cx));
    let path = files.0.join("My song.aeon");
    let typed = files.0.join("My song");
    cx.simulate_new_path_selection(|_| Some(typed));
    cx.run_until_parked();
    assert_eq!(studio.about(cx), "My song.aeon");
    assert_eq!(gain_in(&path), 0.25);
    studio.turn(cx, 0.5);
    assert_eq!(studio.about(cx), "My song.aeon · Edited");
    studio.run(cx, |window, cx, _| window.press("cmd-s", cx));
    cx.run_until_parked();
    assert!(!cx.did_prompt_for_new_path());
    assert_eq!(gain_in(&path), 0.5);
    studio.run(cx, |window, cx, studio| {
        // Undo goes back behind the file, and forward to it.
        window.press("cmd-z", cx);
        assert_eq!(studio.session.read(cx).recent.entries()[0].path, path);
    });
    assert_eq!(studio.about(cx), "My song.aeon · Edited");
    studio.run(cx, |window, cx, _| window.press("cmd-shift-z", cx));
    assert_eq!(studio.about(cx), "My song.aeon");
    studio.turn(cx, 0.75);
    studio.run(cx, |window, cx, _| window.press("cmd-shift-s", cx));
    cx.run_until_parked();
    let other = files.0.join("Other.aeon");
    let chosen = other.clone();
    cx.simulate_new_path_selection(|_| Some(chosen));
    cx.run_until_parked();
    assert_eq!(studio.about(cx), "Other.aeon");
    assert_eq!((gain_in(&path), gain_in(&other)), (0.5, 0.75));
}

#[gpui_kit::test]
fn a_song_with_changes_is_left_only_after_a_question(cx: &mut TestAppContext) {
    let files = Files::new("leave");
    let studio = open(cx);
    studio.open_path(cx, &files.song());
    studio.turn(cx, 0.25);
    let close = |cx: &mut TestAppContext, answer: &str| {
        studio.run(cx, |window, cx, _| window.press("cmd-w", cx));
        cx.run_until_parked();
        let (question, _) = cx.pending_prompt().unwrap();
        assert!(question.contains("Pocket Quest"));
        cx.simulate_prompt_answer(answer);
        cx.run_until_parked();
        cx.update(|cx| studio.title(cx))
    };
    assert!(close(cx, "Cancel").is_some());
    assert_eq!(close(cx, "Save"), None);
    assert_eq!(gain_in(&files.song()), 0.25);
    studio.open_path(cx, &files.song());
    studio.turn(cx, 0.5);
    assert_eq!(close(cx, "Don’t Save"), None);
    assert_eq!(gain_in(&files.song()), 0.25);
    // A song without changes goes at once, and so does the window.
    studio.open_path(cx, &files.song());
    let may_close = |cx: &mut TestAppContext| {
        let mut may = false;
        studio.run(cx, |window, cx, studio| {
            may = studio
                .workspace
                .update(cx, |workspace, cx| workspace.may_close(window, cx));
        });
        cx.run_until_parked();
        may
    };
    assert!(may_close(cx));
    studio.turn(cx, 0.75);
    assert!(!may_close(cx));
    assert!(cx.has_pending_prompt());
}

#[gpui_kit::test]
fn a_file_that_changed_elsewhere_is_not_written_over(cx: &mut TestAppContext) {
    let files = Files::new("conflict");
    let studio = open(cx);
    studio.open_path(cx, &files.song());
    studio.turn(cx, 0.25);
    files.write(2);
    let save = |cx: &mut TestAppContext, answer: &str| {
        studio.run(cx, |window, cx, _| window.press("cmd-s", cx));
        cx.run_until_parked();
        let (message, _) = cx.pending_prompt().unwrap();
        cx.simulate_prompt_answer(answer);
        cx.run_until_parked();
        message
    };
    let message = save(cx, "Cancel");
    assert_eq!(message, "Min låt.aeon was changed outside AeonTune.");
    assert_eq!(studio.about(cx), "Min låt.aeon · Edited");
    save(cx, "Save As…");
    let other = files.0.join("Mine.aeon");
    let chosen = other.clone();
    cx.simulate_new_path_selection(|_| Some(chosen));
    cx.run_until_parked();
    assert_eq!(gain_in(&other), 0.25);
    assert_eq!(studio.about(cx), "Mine.aeon");
    std::fs::copy(files.song(), &other).unwrap();
    studio.turn(cx, 0.5);
    save(cx, "Read Again");
    cx.update(|cx| {
        assert_eq!(studio.title(cx).as_deref(), Some("Clockwork Picnic"));
    });
    studio.turn(cx, 0.5);
    std::fs::remove_file(&other).unwrap();
    let message = save(cx, "Cancel");
    assert_eq!(message, "Mine.aeon was moved or deleted.");
}

#[gpui_kit::test]
fn a_song_comes_back_after_a_crash(cx: &mut TestAppContext) {
    let files = Files::new("crash");
    let app = files.0.join("app");
    let crashed = || {
        let recovery = aeon_files::Recovery::start(&app).unwrap();
        let (mut file, stamp) = aeon_files::open(&files.song()).ok().unwrap();
        file.project.tracks[3].gain = 0.125;
        let path = files.song();
        let home = aeon_files::Home { path, stamp };
        recovery.write(&file.project, Some(&home)).unwrap();
    };
    crashed();
    let studio = open(cx);
    cx.update(|cx| {
        studio.session.update(cx, |session, cx| {
            session.close_song();
            session.keep_in(&app);
            cx.notify();
        });
    });
    studio.run(cx, |window, cx, _| {
        window.click(("forget", 0usize), cx);
    });
    cx.simulate_prompt_answer("Cancel");
    cx.run_until_parked();
    studio.run(cx, |window, cx, _| window.click(("left", 0usize), cx));
    assert_eq!(studio.about(cx), "Min låt.aeon · Edited");
    // The copy is now that of this run, which is alive.
    assert!(aeon_files::left(&app).is_empty());
    studio.run(cx, |window, cx, _| window.press("cmd-s", cx));
    cx.run_until_parked();
    assert_eq!(gain_in(&files.song()), 0.125);

    // While a song has changes, its copy follows them every few seconds.
    studio.turn(cx, 0.75);
    cx.executor()
        .advance_clock(std::time::Duration::from_secs(3));
    cx.run_until_parked();
    cx.update(|cx| studio.session.update(cx, |session, _| session.end()));
    let left = aeon_files::left(&app);
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].project.tracks[3].gain, 0.75);
}

#[gpui_kit::test]
fn a_missing_sound_is_named_and_found(cx: &mut TestAppContext) {
    let files = Files::new("sounds");
    let sound = b"the bytes of a kick";
    let hash = aeon_files::sha256(sound);
    let song = serde_json::json!({
        "schemaVersion": 2, "projectId": "song", "title": "Take", "revisionId": 0, "ppq": 480,
        "durationTicks": 7680, "tempoMap": [{ "startTick": 0, "bpm": 120 }],
        "meterMap": [{ "startTick": 0, "numerator": 4, "denominator": 4 }],
        "key": { "root": 0, "mode": "minor" }, "tracks": [], "patterns": [], "clips": [],
        "sections": [], "harmony": [], "audio": [{
            "id": "kick", "name": "Kick", "frames": 4, "sampleRate": 48000, "channels": 1,
            "peaks": [1], "file": { "sha256": hash, "bytes": sound.len(), "format": "wav" },
        }],
    });
    let project = aeon_project::validate(&song).unwrap();
    aeon_files::save(&project, &files.song(), None, None, None).unwrap();
    let studio = open(cx);
    cx.update(|cx| {
        let app = files.0.join("app");
        studio
            .session
            .update(cx, |session, _| session.keep_in(&app));
    });
    studio.open_path(cx, &files.song());
    cx.update(|cx| {
        assert!(studio.message(cx).unwrap().contains("no sound for: Kick"));
    });
    let wav = files.0.join("another name.wav");
    std::fs::write(&wav, sound).unwrap();
    studio.run(cx, |window, cx, _| {
        window.dispatch_action(Box::new(crate::FindSounds), cx);
    });
    cx.run_until_parked();
    cx.simulate_path_prompt_response(|_| Some(vec![wav]));
    cx.run_until_parked();
    cx.update(|cx| assert!(studio.message(cx).is_none()));
    studio.run(cx, |window, cx, _| window.press("cmd-s", cx));
    cx.run_until_parked();
    let mut file = aeon_files::open(&files.song()).ok().unwrap().0;
    let mut found = Vec::new();
    let take = |_: &str, bytes| {
        found = bytes;
        Ok(())
    };
    file.sounds(|_| true, take).unwrap();
    assert_eq!(found, sound);
}

#[gpui_kit::test]
fn the_notes_are_saved_as_a_midi_file(cx: &mut TestAppContext) {
    let files = Files::new("midi");
    let studio = open(cx);
    studio.run(cx, |window, cx, _| {
        window.dispatch_action(Box::new(crate::ExportMidi), cx);
    });
    cx.run_until_parked();
    let path = files.0.join("Song.mid");
    let chosen = path.clone();
    cx.simulate_new_path_selection(|_| Some(chosen));
    cx.run_until_parked();
    assert!(std::fs::read(path).unwrap().starts_with(b"MThd"));
    assert_eq!(studio.about(cx), "Saved Song.mid.");
}

#[gpui_kit::test]
fn the_page_scrolls_where_the_panels_need_more_room(cx: &mut TestAppContext) {
    let studio = open(cx);
    let down = ScrollDelta::Pixels(point(px(0.0), px(-9000.0)));
    studio.run(cx, |window, cx, _| {
        window.click("fold-rack", cx);
        window.render_frame(cx);
        // The instruments push the mixer out of sight.
        assert!(window.try_find(("gain", 0usize)).is_none());
        window.scroll("lanes", down, cx);
        assert!(window.try_find(("gain", 0usize)).is_none());
        // The lanes are at their end now, so the page goes on.
        window.scroll("lanes", down, cx);
        window.render_frame(cx);
    });
    studio.run(cx, |window, cx, _| {
        assert!(window.find(("gain", 0usize)).visible());
        window.dispatch_action(Box::new(crate::ShowRack), cx);
    });
    studio.run(cx, |window, cx, _| {
        assert!(window.find(("module", 0usize)).visible());
        // A panel at the top of the window folds.
        window.dispatch_action(Box::new(crate::ShowRack), cx);
    });
    studio.run(cx, |window, _, _| {
        assert!(window.try_find(("module", 0usize)).is_none());
        assert!(window.find(("gain", 0usize)).visible());
    });
}

/// The window with a song that has groups, tones and effects, and the instruments folded
fn open_mixer_song(cx: &mut TestAppContext) -> Studio {
    let studio = open(cx);
    studio.run(cx, |_, cx, studio| {
        let json = include_str!("../../../native/crates/aeon-play/tests/mixer-song.json");
        let project = aeon_project::parse(json).unwrap();
        studio.session.update(cx, |session, cx| {
            session.show(Song::new(project, Origin::New));
            cx.notify();
        });
    });
    studio
}

#[gpui_kit::test]
fn a_filter_opens_in_its_channel_and_turns(cx: &mut TestAppContext) {
    let studio = open_mixer_song(cx);
    let filter = |studio: &Studio, cx: &App| {
        let session = studio.session.read(cx);
        session.owner(Channel::Track(0)).unwrap().filter
    };
    studio.run(cx, |window, cx, _| {
        assert!(window.try_find(("cutoff", 0usize)).is_none());
        window.click(("filter", 0usize), cx);
    });
    studio.run(cx, |window, cx, _| {
        window.scroll(
            "channels",
            ScrollDelta::Pixels(point(px(0.0), px(-300.0))),
            cx,
        );
        window.render_frame(cx);
        window.click(("cutoff", 0usize), cx);
        window.press("pagedown", cx);
    });
    studio.run(cx, |window, cx, studio| {
        // Turning a knob switches the filter on.
        let now = filter(studio, cx).unwrap();
        assert!(now.enabled && now.cutoff == 0.9);
        assert_eq!(window.find(("cutoff", 0usize)).value(), Some("11.5 kHz"));
        window.click(("high-pass", 0usize), cx);
        window.click(("filter-on", 0usize), cx);
        let now = filter(studio, cx).unwrap();
        assert_eq!(now.mode, aeon_project::FilterMode::HighPass);
        assert!(!now.enabled);
    });
}

#[gpui_kit::test]
fn the_tone_opens_below_the_channels(cx: &mut TestAppContext) {
    let studio = open_mixer_song(cx);
    let tone = |studio: &Studio, cx: &App| {
        let session = studio.session.read(cx);
        session.owner(Channel::Track(0)).unwrap().tone
    };
    studio.run(cx, |window, cx, _| window.click(("open-tone", 0usize), cx));
    studio.run(cx, |window, cx, studio| {
        window.render_frame(cx);
        let gain = window.find(("band", 0usize));
        assert!(gain.visible());
        assert_eq!(gain.label(), Some("Kick low shelf gain"));
        window.click(("band", 0usize), cx);
        window.press("up", cx);
        window.press("up", cx);
        assert_eq!(window.find(("band", 0usize)).value(), Some("+1.0 dB"));
        let open = window.find(("open-tone", 0usize));
        assert_eq!(open.label(), Some("Tone of Kick (on)"));
        window.click("tone-bypass", cx);
        assert!(tone(studio, cx).unwrap().bypass);
        window.click("tone-reset", cx);
        assert_eq!(tone(studio, cx), None);
    });
}

#[gpui_kit::test]
fn effects_are_added_turned_moved_and_removed(cx: &mut TestAppContext) {
    let studio = open_mixer_song(cx);
    let names = |studio: &Studio, cx: &App| {
        let session = studio.session.read(cx);
        let effects = session.owner(Channel::Track(0)).unwrap().effects.to_vec();
        let names = effects.iter().map(|effect| EffectType::of(effect).name());
        names.collect::<Vec<_>>()
    };
    studio.run(cx, |window, cx, _| {
        window.click(("open-effects", 0usize), cx)
    });
    studio.run(cx, |window, cx, studio| {
        window.render_frame(cx);
        window.click(("add-effect", 0usize), cx);
        window.click(("add-effect", 2usize), cx);
        assert_eq!(names(studio, cx), ["Delay", "Reverb"]);
    });
    // The page goes along to what was added.
    studio.run(cx, |window, cx, studio| {
        window.render_frame(cx);
        window.click(("setting", 0usize), cx);
        window.press("up", cx);
        let time = window.find(("setting", 0usize));
        assert_eq!(time.label(), Some("Delay 1 of Kick: Time"));
        assert_eq!(time.value(), Some("255 ms"));
        window.click(("later", 0usize), cx);
        assert_eq!(names(studio, cx), ["Reverb", "Delay"]);
        window.click(("remove", 0usize), cx);
        assert_eq!(names(studio, cx), ["Delay"]);
        window.click("undo", cx);
        assert_eq!(names(studio, cx), ["Reverb", "Delay"]);
    });
}

#[gpui_kit::test]
fn a_group_folds_its_tracks_in_the_mixer(cx: &mut TestAppContext) {
    let studio = open_mixer_song(cx);
    // Groups count on after the ten tracks. Two of those play through the first group.
    studio.run(cx, |window, cx, _| {
        assert!(window.try_find(("gain", 5usize)).is_some());
        let fold = window.find(("fold-group", 10usize));
        assert_eq!(fold.label(), Some("Tracks of Ducks"));
        window.click(("fold-group", 10usize), cx);
    });
    studio.run(cx, |window, _, _| {
        assert!(window.try_find(("gain", 5usize)).is_none());
        assert!(window.try_find(("gain", 10usize)).is_some());
    });
}

/// The points of a lane of a track, as the song keeps them
fn points(studio: &Studio, cx: &App, track: usize, lane: &str) -> Vec<(u32, f64, bool)> {
    let song = studio.session.read(cx).song().unwrap();
    let lanes = &song.history.current().tracks[track].automation;
    let points = lanes.get(lane).into_iter().flatten();
    points.map(|x| (x.tick, x.value, x.hold)).collect()
}

#[gpui_kit::test]
fn a_lane_is_drawn_with_the_mouse_and_the_keys(cx: &mut TestAppContext) {
    let studio = open_mixer_song(cx);
    studio.run(cx, |window, cx, _| {
        window.click(("automation", 0usize), cx);
        window.render_frame(cx);
        assert!(window.find(("curve", 0usize)).visible());
        // Two bars from the start, in the middle
        window.click_at(("curve", 0usize), point(px(128.0), px(94.0)), cx);
    });
    studio.run(cx, |window, cx, studio| {
        let drawn = points(studio, cx, 0, "cutoff");
        assert_eq!(drawn, [(2 * BAR, 0.5, false)]);
        window.render_frame(cx);
        let handle = window.find(("point", 0usize));
        assert_eq!(handle.label(), Some("Kick Filter cutoff point at 3.1, 50%"));
        // The second click removes only a point that was there before the first one.
        window.click(("point", 0usize), cx);
        window.press("up", cx);
        window.press("right", cx);
        window.press("h", cx);
        assert_eq!(
            points(studio, cx, 0, "cutoff"),
            [(2 * BAR + 120, 0.51, true)]
        );
        window.render_frame(cx);
        window.click(("hold", 0usize), cx);
        assert!(!points(studio, cx, 0, "cutoff")[0].2);
        window.render_frame(cx);
        window.double_click(("point", 0usize), cx);
        assert!(points(studio, cx, 0, "cutoff").is_empty());
        window.click("undo", cx);
        assert_eq!(points(studio, cx, 0, "cutoff").len(), 1);
        window.click(("lane-clear", 0usize), cx);
        assert!(points(studio, cx, 0, "cutoff").is_empty());
    });
}

#[gpui_kit::test]
fn a_knob_takes_over_from_its_lane_and_gives_it_back(cx: &mut TestAppContext) {
    let studio = open_mixer_song(cx);
    let pan = ("pan", 3usize);
    studio.run(cx, |window, cx, studio| {
        let words = window.find(pan).value().unwrap().to_owned();
        assert!(words.ends_with(", automated"), "{words}");
        let lane = points(studio, cx, 3, "pan");
        window.click(pan, cx);
        window.press("home", cx);
        assert_eq!(window.find(pan).value(), Some("L100, bypassed"));
        assert_eq!(points(studio, cx, 3, "pan"), lane);
        window.render_frame(cx);
        let back = window.find(("return-mix", 7usize));
        assert_eq!(back.label(), Some("Back to pan automation"));
        window.click(("return-mix", 7usize), cx);
        let words = window.find(pan).value().unwrap().to_owned();
        assert!(words.ends_with(", automated"), "{words}");
    });
}

#[gpui_kit::test]
fn an_armed_track_writes_what_is_turned_while_it_plays(cx: &mut TestAppContext) {
    use gpui_kit::{MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent, PlatformInput};
    let studio = open_mixer_song(cx);
    studio.run(cx, |window, cx, studio| {
        window.click(("arm", 0usize), cx);
        studio.session.update(cx, |session, _| session.play(false));
        window.render_frame(cx);
        window.find(("lane-controls", 0usize));
        // Hold the fader while the song moves on by a bar.
        let position = window.find(("gain", 0usize)).bounds().center();
        let button = MouseButton::Left;
        let down = MouseDownEvent {
            button,
            position,
            click_count: 1,
            ..Default::default()
        };
        window.dispatch_event(PlatformInput::MouseDown(down), cx);
        for (bar, lower) in [(0, 20.0), (1, 400.0)] {
            studio
                .session
                .update(cx, |session, _| session.seek(bar * BAR));
            let to = MouseMoveEvent {
                position: position + point(px(0.0), px(lower)),
                pressed_button: Some(button),
                ..Default::default()
            };
            window.dispatch_event(PlatformInput::MouseMove(to), cx);
        }
        let up = MouseUpEvent {
            button,
            position,
            click_count: 1,
            ..Default::default()
        };
        window.dispatch_event(PlatformInput::MouseUp(up), cx);
        let written = points(studio, cx, 0, "volume");
        assert!(
            written.iter().any(|x| x.0 == BAR && x.1 == 0.0),
            "{written:?}"
        );
        // The fader itself stays where it was.
        let song = studio.session.read(cx).song().unwrap();
        assert!(song.project.tracks[0].gain > 0.5);
    });
}

#[gpui_kit::test]
fn a_group_folds_its_tracks_in_the_timeline(cx: &mut TestAppContext) {
    let studio = open_mixer_song(cx);
    studio.run(cx, |window, cx, studio| {
        let height = |cx: &App| studio.workspace.read(cx).timeline.read(cx).view.content;
        // Ten tracks and two groups
        assert_eq!(height(cx), 12.0 * 49.0);
        let down = ScrollDelta::Pixels(point(px(0.0), px(-150.0)));
        window.scroll("lanes", down, cx);
        window.render_frame(cx);
        let group = window.find(("group", 0usize));
        assert_eq!(group.label(), Some("Ducks, group of 2 tracks"));
        window.click(("fold-tracks", 0usize), cx);
        assert_eq!(height(cx), 10.0 * 49.0);
        assert!(window.try_find(("track", 5usize)).is_none());
    });
}

#[gpui_kit::test]
fn a_panel_goes_beside_the_timeline_and_comes_back(cx: &mut TestAppContext) {
    let studio = open(cx);
    studio.run(cx, |window, cx, studio| {
        let lanes = window.find("lanes").bounds().size.width;
        assert_eq!(
            window.find(("dock", 1usize)).label(),
            Some("Dock Mixer beside the timeline")
        );
        window.click(("dock", 1usize), cx);
        window.render_frame(cx);
        let mixer = window.find(("panel", 1usize)).bounds();
        assert_eq!(mixer.size.width, px(440.0));
        assert!(mixer.left() > window.find(("panel", 0usize)).bounds().right());
        let narrower = window.find("lanes").bounds().size.width;
        assert_eq!(narrower, lanes - px(448.0));
        // The edge is dragged to the left, or moved by keys.
        let edge = window.find(("edge", 1usize)).bounds().center();
        window.drag(edge, edge - point(px(60.0), px(0.0)), cx);
        window.render_frame(cx);
        assert_eq!(window.find(("edge", 1usize)).value(), Some("500 pixels"));
        assert_eq!(
            window.find(("panel", 1usize)).bounds().size.width,
            px(500.0)
        );
        window.click(("dock", 1usize), cx);
        window.render_frame(cx);
        assert_eq!(window.find("lanes").bounds().size.width, lanes);
        assert!(window.try_find(("edge", 1usize)).is_none());
        let places = studio.session.read(cx).panels.places().to_vec();
        assert!(places.iter().all(|place| place.dock == Dock::Bottom));
    });
}

#[gpui_kit::test]
fn panels_are_dragged_by_their_names(cx: &mut TestAppContext) {
    let studio = open(cx);
    let order = |studio: &Studio, cx: &App| {
        let places = studio.session.read(cx).panels.places();
        places
            .iter()
            .map(|place| (place.panel, place.dock))
            .collect::<Vec<_>>()
    };
    studio.run(cx, |window, cx, studio| {
        let before = order(studio, cx);
        let grip = window.find(("panel-grip", 1usize)).bounds().center();
        // A click moves nothing.
        window.drag(grip, grip + point(px(2.0), px(0.0)), cx);
        assert_eq!(order(studio, cx), before);
        // Above the instruments
        let rack = window.find(("panel", 0usize)).bounds();
        window.drag(grip, rack.origin + point(px(40.0), px(2.0)), cx);
        let swapped = [(Panel::Mixer, Dock::Bottom), (Panel::Rack, Dock::Bottom)];
        assert_eq!(order(studio, cx), swapped);
        window.render_frame(cx);
        let grip = window.find(("panel-grip", 0usize)).bounds().center();
        window.drag(grip, point(px(1400.0), px(300.0)), cx);
        let beside = [(Panel::Mixer, Dock::Bottom), (Panel::Rack, Dock::Side)];
        assert_eq!(order(studio, cx), beside);
    });
}

#[gpui_kit::test]
fn the_instruments_have_a_height_that_is_set(cx: &mut TestAppContext) {
    let studio = open(cx);
    studio.run(cx, |window, cx, studio| {
        window.click("fold-mixer", cx);
        window.click("fold-rack", cx);
        window.render_frame(cx);
        let height = |window: &Window| window.find(("module", 0usize)).bounds().size.height;
        assert_eq!(height(window), px(328.0));
        studio.session.update(cx, |session, cx| {
            session.panels.resize(Extent::RackHeight, 420.0);
            cx.notify();
        });
        window.render_frame(cx);
        assert_eq!(height(window), px(408.0));
    });
}

#[gpui_kit::test]
fn a_narrow_window_has_all_panels_below_the_timeline(cx: &mut TestAppContext) {
    let studio = open(cx);
    studio.run(cx, |window, cx, _| {
        window.click(("dock", 0usize), cx);
    });
    cx.simulate_window_resize(studio.window, size(px(900.0), px(1020.0)));
    studio.run(cx, |window, _, _| {
        let (rack, mixer) = (("panel", 0usize), ("panel", 1usize));
        assert_eq!(
            window.find(rack).bounds().size.width,
            window.find(mixer).bounds().size.width
        );
        assert!(window.try_find(("dock", 1usize)).is_none());
    });
}
