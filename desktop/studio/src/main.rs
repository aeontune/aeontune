//! AeonTune in Rust with an interface drawn by the GPU. So far this is a trial of GPUI.

mod colors;
mod demo;
mod knob;
#[cfg(feature = "perf")]
mod perf;
mod studio;
#[cfg(test)]
mod tests;

use gpui_kit::*;

fn main() {
    gpui_kit::application()
        .with_assets(gpui_kit::assets::Assets)
        .run(|cx| {
            gpui_kit::init(cx);
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::centered(
                    None,
                    size(px(1440.0), px(900.0)),
                    cx,
                )),
                titlebar: Some(TitlebarOptions {
                    title: Some("AeonTune".into()),
                    ..Default::default()
                }),
                // An app in the background draws 30 frames a second otherwise.
                #[cfg(feature = "perf")]
                inactive_frame_interval: None,
                ..Default::default()
            };
            gpui_kit::open_window(options, cx, |window, cx| {
                cx.new(|cx| studio::Studio::new(window, cx))
            })
            .detach_and_log_err(cx);
        });
}
