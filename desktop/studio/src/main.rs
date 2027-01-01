//! AeonTune in Rust with an interface drawn by the GPU. It plays the example songs.

// The measurement opens the trial in place of the studio.
#![cfg_attr(feature = "perf", allow(dead_code))]

mod colors;
mod controls;
mod mixer;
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

use gpui_kit::*;

actions!(
    aeontune,
    [
        Quit, Minimize, CloseSong, TogglePlay, PlaySong, PlayLoop, Stop, GoToStart, SaveWav,
        ZoomIn, ZoomOut, ShowMixer, SystemMode, LightMode, DarkMode
    ]
);

/// Open one of the built-in songs.
#[derive(Clone, PartialEq, Debug, Action)]
#[action(namespace = aeontune, no_json)]
pub struct OpenSong {
    pub index: usize,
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

fn menus() -> Vec<Menu> {
    let menu = |name: &'static str, items: Vec<MenuItem>| {
        let mut menu = Menu::new(name);
        menu.items = items;
        menu
    };
    let songs = songs::BUILT_IN
        .iter()
        .enumerate()
        .map(|(index, (name, _))| MenuItem::action(*name, OpenSong { index }));
    vec![
        menu("AeonTune", vec![MenuItem::action("Quit AeonTune", Quit)]),
        menu(
            "Songs",
            songs
                .chain([
                    MenuItem::separator(),
                    MenuItem::action("All Songs", CloseSong),
                    MenuItem::separator(),
                    MenuItem::action("Save WAV…", SaveWav),
                ])
                .collect(),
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
        KeyBinding::new(main_key!("e"), SaveWav, None),
        KeyBinding::new(main_key!("enter"), PlayLoop, None),
        KeyBinding::new(main_key!("="), ZoomIn, None),
        KeyBinding::new(main_key!("+"), ZoomIn, None),
        KeyBinding::new(main_key!("-"), ZoomOut, None),
    ]);
    cx.on_action(|_: &Quit, cx| cx.quit());
    cx.on_action(|_: &Minimize, cx| {
        if let Some(window) = cx.active_window() {
            // A window that is just closing has nothing to hide.
            let _ = window.update(cx, |_, window, _| window.minimize_window());
        }
    });
}

fn main() {
    gpui_kit::application()
        .with_assets(controls::Icons)
        .run(|cx| {
            gpui_kit::init(cx);
            if let Err(error) = add_fonts(cx) {
                eprintln!("The fonts cannot be used: {error}");
            }
            bind(cx);
            cx.set_menus(menus());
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
                let session = cx.new(|_| session::Session::new(aeon_devices::Sound::new()));
                cx.new(|cx| workspace::Workspace::new(session, window, cx))
            })
            .detach_and_log_err(cx);
        });
}
