//! AeonTune in Rust with an interface drawn by the GPU. It opens songs and plays them.

// The measurement opens the trial in place of the studio.
#![cfg_attr(feature = "perf", allow(dead_code, unused))]

mod colors;
mod controls;
mod mixer;
mod panels;
mod rack;
mod save;
mod save_dialog;
mod session;
mod songs;
#[cfg(test)]
mod tests;
mod timeline;
/// The first trial of GPUI, kept to measure frames with up to 128 tracks
#[cfg(any(test, feature = "perf"))]
#[cfg_attr(not(feature = "perf"), allow(dead_code))]
mod trial;
mod view;
mod workspace;

use aeon_files::{Entry, app_folder, shown};
use futures::StreamExt;
use futures::channel::mpsc;
use gpui_kit::*;
use std::path::PathBuf;

actions!(
    aeontune,
    [
        Quit,
        Minimize,
        OpenFile,
        ClearRecent,
        CloseSong,
        Save,
        SaveAs,
        FindSounds,
        ExportMidi,
        TogglePlay,
        PlaySong,
        PlayLoop,
        Stop,
        GoToStart,
        SaveWav,
        Undo,
        Redo,
        ZoomIn,
        ZoomOut,
        ShowRack,
        ShowMixer,
        SystemMode,
        LightMode,
        DarkMode
    ]
);

/// Open one of the built-in songs.
#[derive(Clone, PartialEq, Debug, Action)]
#[action(namespace = aeontune, no_json)]
pub struct OpenSong {
    pub index: usize,
}

/// Open a file that was open before.
#[derive(Clone, PartialEq, Debug, Action)]
#[action(namespace = aeontune, no_json)]
pub struct OpenRecent {
    pub path: PathBuf,
}

/// The original files of the fonts of the web version
fn add_fonts(cx: &App) -> Result<()> {
    let fonts: [&[u8]; 4] = [
        include_bytes!("../fonts/IBMPlexSans-Regular.ttf"),
        include_bytes!("../fonts/IBMPlexSans-Medium.ttf"),
        include_bytes!("../fonts/IBMPlexSans-Bold.ttf"),
        include_bytes!("../fonts/SpaceGrotesk-Bold.ttf"),
    ];
    cx.text_system()
        .add_fonts(fonts.into_iter().map(Into::into).collect())
}

fn menus(recent: &[Entry]) -> Vec<Menu> {
    let menu = |name: &'static str, items: Vec<MenuItem>| {
        let mut menu = Menu::new(name);
        menu.items = items;
        menu
    };
    // Files of one title are told apart by their names.
    let mut files: Vec<_> = recent
        .iter()
        .map(|Entry { path, .. }| MenuItem::action(shown(path), OpenRecent { path: path.clone() }))
        .collect();
    if !files.is_empty() {
        files.extend([
            MenuItem::separator(),
            MenuItem::action("Clear Menu", ClearRecent),
        ]);
    }
    let examples = songs::BUILT_IN
        .iter()
        .enumerate()
        .map(|(index, (name, _))| MenuItem::action(*name, OpenSong { index }));
    vec![
        menu("AeonTune", vec![MenuItem::action("Quit AeonTune", Quit)]),
        menu(
            "File",
            vec![
                MenuItem::action("Open…", OpenFile),
                MenuItem::submenu(menu("Open Recent", files)),
                MenuItem::submenu(menu("Open Example", examples.collect())),
                MenuItem::separator(),
                MenuItem::action("Close Song", CloseSong),
                MenuItem::action("Save", Save),
                MenuItem::action("Save As…", SaveAs),
                MenuItem::separator(),
                MenuItem::action("Find Missing Sounds…", FindSounds),
                MenuItem::separator(),
                MenuItem::action("Save WAV…", SaveWav),
                MenuItem::action("Export MIDI…", ExportMidi),
            ],
        ),
        menu(
            "Edit",
            vec![
                MenuItem::action("Undo", Undo),
                MenuItem::action("Redo", Redo),
            ],
        ),
        menu(
            "Playback",
            vec![
                MenuItem::action("Play or Pause", TogglePlay),
                MenuItem::action("Play Song", PlaySong),
                MenuItem::action("Play Loop", PlayLoop),
                MenuItem::action("Stop", Stop),
                MenuItem::separator(),
                MenuItem::action("Go to Start", GoToStart),
            ],
        ),
        menu(
            "View",
            vec![
                MenuItem::action("Zoom In", ZoomIn),
                MenuItem::action("Zoom Out", ZoomOut),
                MenuItem::separator(),
                MenuItem::action("Instruments", ShowRack),
                MenuItem::action("Mixer", ShowMixer),
                MenuItem::separator(),
                MenuItem::action("Same as the System", SystemMode),
                MenuItem::action("Light", LightMode),
                MenuItem::action("Dark", DarkMode),
            ],
        ),
        menu("Window", vec![MenuItem::action("Minimize", Minimize)]),
    ]
}

/// Command on macOS and Control elsewhere
macro_rules! main_key {
    ($key:literal) => {
        if cfg!(target_os = "macos") {
            concat!("cmd-", $key)
        } else {
            concat!("ctrl-", $key)
        }
    };
}

fn bind(cx: &mut App) {
    cx.bind_keys([
        KeyBinding::new(main_key!("q"), Quit, None),
        KeyBinding::new(main_key!("m"), Minimize, None),
        KeyBinding::new(main_key!("o"), OpenFile, None),
        KeyBinding::new(main_key!("w"), CloseSong, None),
        KeyBinding::new(main_key!("s"), Save, None),
        KeyBinding::new(main_key!("shift-s"), SaveAs, None),
        KeyBinding::new(main_key!("e"), SaveWav, None),
        KeyBinding::new(main_key!("z"), Undo, None),
        KeyBinding::new(main_key!("shift-z"), Redo, None),
        KeyBinding::new(main_key!("enter"), PlayLoop, None),
        KeyBinding::new(main_key!("="), ZoomIn, None),
        KeyBinding::new(main_key!("+"), ZoomIn, None),
        KeyBinding::new(main_key!("-"), ZoomOut, None),
        KeyBinding::new(main_key!("1"), ShowRack, None),
        KeyBinding::new(main_key!("2"), ShowMixer, None),
    ]);
    cx.on_action(|_: &Minimize, cx| {
        if let Some(window) = cx.active_window() {
            // A window that is just closing has nothing to hide.
            let _ = window.update(cx, |_, window, _| window.minimize_window());
        }
    });
}

/// The files that the system asks the app to open, such as by a double click
fn paths(urls: Vec<String>) -> Vec<PathBuf> {
    let urls = urls.iter().filter_map(|url| url::Url::parse(url).ok());
    urls.filter_map(|url| url.to_file_path().ok()).collect()
}

/// Keep the menu of recent files up to date.
fn watch_recent(session: &Entity<session::Session>, cx: &mut App) {
    let mut shown = session.read(cx).recent.entries().to_vec();
    cx.set_menus(menus(&shown));
    cx.observe(session, move |session, cx| {
        let recent = session.read(cx).recent.entries();
        if recent != shown {
            shown = recent.to_vec();
            cx.set_menus(menus(&shown));
        }
    })
    .detach();
}

/// Quit and the close button of the window ask about changes first.
fn ask_before_quit(studio: &Entity<workspace::Workspace>, window: &mut Window, cx: &mut App) {
    let (closing, handle) = (studio.downgrade(), window.window_handle());
    window.on_window_should_close(cx, move |window, cx| {
        let may = closing.update(cx, |studio, cx| studio.may_close(window, cx));
        may.unwrap_or(true)
    });
    let studio = studio.downgrade();
    cx.on_action(move |_: &Quit, cx| {
        let studio = studio.clone();
        // The window is busy with the key that was pressed until after this.
        cx.defer(move |cx| {
            let asked = handle.update(cx, |_, window, cx| {
                studio.update(cx, |studio, cx| studio.quit(window, cx))
            });
            if !matches!(asked, Ok(Ok(()))) {
                cx.quit();
            }
        });
    });
}

fn main() {
    let (send, mut asked) = mpsc::unbounded();
    let app = gpui_kit::application().with_assets(controls::Icons);
    let given: Vec<_> = std::env::args_os().skip(1).map(PathBuf::from).collect();
    // The other end lives as long as the app.
    let _ = send.unbounded_send(given);
    app.on_open_urls(move |urls| {
        let _ = send.unbounded_send(paths(urls));
    });
    app.run(|cx| {
        gpui_kit::init(cx);
        if let Err(error) = add_fonts(cx) {
            eprintln!("The fonts cannot be used: {error}");
        }
        bind(cx);
        cx.on_window_closed(|cx, _| cx.quit()).detach();
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::centered(
                None,
                size(px(1440.0), px(900.0)),
                cx,
            )),
            window_min_size: Some(size(px(960.0), px(700.0))),
            titlebar: Some(TitlebarOptions {
                title: Some("AeonTune".into()),
                ..Default::default()
            }),
            // An app in the background draws 30 frames a second otherwise.
            #[cfg(feature = "perf")]
            inactive_frame_interval: None,
            ..Default::default()
        };
        #[cfg(feature = "perf")]
        gpui_kit::open_window(options, cx, |window, cx| {
            cx.new(|cx| trial::Studio::new(window, cx))
        })
        .detach_and_log_err(cx);
        #[cfg(not(feature = "perf"))]
        gpui_kit::open_window(options, cx, |window, cx| {
            let session = cx.new(|_| {
                let mut session = session::Session::new(aeon_devices::Sound::new());
                if let Some(folder) = app_folder() {
                    session.keep_in(&folder);
                }
                session
            });
            watch_recent(&session, cx);
            let ending = session.clone();
            cx.on_app_quit(move |cx| {
                ending.update(cx, |session, _| session.end());
                async {}
            })
            .detach();
            let workspace = cx.new(|cx| workspace::Workspace::new(session, window, cx));
            ask_before_quit(&workspace, window, cx);
            let studio = workspace.downgrade();
            window
                .spawn(cx, async move |cx| {
                    while let Some(files) = asked.next().await {
                        let open = studio.update_in(cx, |studio, window, cx| {
                            studio.open_files(&files, window, cx);
                        });
                        if open.is_err() {
                            break;
                        }
                    }
                })
                .detach();
            workspace
        })
        .detach_and_log_err(cx);
    });
}
