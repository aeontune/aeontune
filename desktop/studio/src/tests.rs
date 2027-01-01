//! The window without a screen and without a device: real hit tests, focus and the names for a
//! screen reader

use crate::session::{Channel, Mode, Session};
use crate::view::MIN_BAR;
use crate::workspace::Workspace;
use aeon_devices::Sound;
use gpui_kit::base::Root;
use gpui_kit::test::{TestQueryExt, TestWindowExt};
// Not everything of it, because its `test` would take the place of the one of Rust.
use gpui_kit::{
    AnyWindowHandle, App, AppContext, Entity, ExternalPaths, FileDropEvent, PlatformInput, Role,
    TestAppContext, Window, point, px, size,
};
use std::path::PathBuf;

const BAR: u32 = 1920;

struct Studio {
    window: AnyWindowHandle,
    session: Entity<Session>,
    workspace: Entity<Workspace>,
}

/// The window with Warehouse Sunrise
fn open(cx: &mut TestAppContext) -> Studio {
    open_song(cx, 0)
}

/// Its first three tracks are drum machines that are not in Rust yet.
const POCKET_QUEST: usize = 1;

fn open_song(cx: &mut TestAppContext, song: usize) -> Studio {
    cx.update(|cx| {
        gpui_kit::init(cx);
        crate::bind(cx);
    });
    let session = cx.new(|_| Session::new(Sound::unheard()));
    let mut workspace = None;
    let window = cx.open_window(size(px(1440.0), px(900.0)), |window, cx| {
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
    });
    studio
}

impl Studio {
    /// Not through the handle of the root, which a frame has to draw
    fn run(&self, cx: &mut TestAppContext, act: impl FnOnce(&mut Window, &mut App, &Self)) {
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
    fn title(&self, cx: &App) -> Option<String> {
        let session = self.session.read(cx);
        session.song().map(|song| song.project.title.clone())
    }

    fn open_path(&self, cx: &mut TestAppContext, path: &std::path::Path) {
        let paths = [path.to_path_buf()];
        cx.update(|cx| {
            self.workspace
                .update(cx, |workspace, cx| workspace.open_files(&paths, cx));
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
    studio.run(cx, |_, cx, studio| {
        studio.session.update(cx, |session, _| {
            session.mix(Channel::Track(3), |strip| strip.gain = 0.125);
        });
    });
    let gain = |cx: &App, studio: &Studio| {
        let session = studio.session.read(cx);
        session.strip(Channel::Track(3)).unwrap().gain
    };
    studio.run(cx, |window, cx, _| window.press("cmd-w", cx));
    studio.open_path(cx, &files.song());
    studio.run(cx, |_, cx, studio| {
        assert_eq!(gain(cx, studio), 0.125);
        studio.session.update(cx, |session, _| session.play(false));
    });
    files.write(2);
    studio.open_path(cx, &files.song());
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
