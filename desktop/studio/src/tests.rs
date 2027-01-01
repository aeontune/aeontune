//! The window without a screen: real hit tests, focus and the names for a screen reader

use crate::studio::Studio;
use gpui_kit::base::Root;
use gpui_kit::test::{TestInput, TestQueryExt, TestWindowExt};
// Not everything of it, because its `test` would take the place of the one of Rust.
use gpui_kit::{
    AppContext, ElementInputHandler, Entity, Role, TestAppContext, WindowHandle, point, px, size,
};

fn open(cx: &mut TestAppContext) -> (WindowHandle<Root>, Entity<Studio>) {
    cx.update(gpui_kit::init);
    let mut studio = None;
    let window = cx.open_window(size(px(1440.0), px(900.0)), |window, cx| {
        let view = cx.new(|cx| Studio::new(window, cx));
        studio = Some(view.clone());
        Root::new(view, window, cx)
    });
    (window, studio.unwrap())
}

#[gpui_kit::test]
fn a_click_selects_a_clip_and_a_program(cx: &mut TestAppContext) {
    let (window, studio) = open(cx);
    // Not through the handle, which would hold the root that a frame has to draw.
    cx.update_window(window.into(), |_, window, cx| {
        window.render_frame(cx);
        window.click(("clip", 1usize), cx);
        assert_eq!(window.find(("clip", 1usize)).selected(), Some(true));
        assert_eq!(window.find(("clip", 0usize)).selected(), Some(false));
        let option = window.find_by_label("Dark Pad");
        assert_eq!(option.role(), Some(Role::ListBoxOption));
        window.click(("program", 3usize), cx);
        assert_eq!(studio.read(cx).program, 3);
    })
    .unwrap();
}

#[gpui_kit::test]
fn a_drag_moves_a_clip_by_bars_and_tracks(cx: &mut TestAppContext) {
    let (window, studio) = open(cx);
    // Not through the handle, which would hold the root that a frame has to draw.
    cx.update_window(window.into(), |_, window, cx| {
        window.render_frame(cx);
        let (bar, track) = {
            let clip = &studio.read(cx).clips[1];
            (clip.bar, clip.track)
        };
        let from = window.find(("clip", 1usize)).bounds().center();
        // Two bars of 60 pixels and three rows of 44
        window.drag(from, from + point(px(121.0), px(130.0)), cx);
        let clip = &studio.read(cx).clips[1];
        assert_eq!((clip.bar, clip.track), (bar + 2.0, track + 3));
    })
    .unwrap();
}

#[gpui_kit::test]
fn a_knob_has_a_name_a_value_and_keys(cx: &mut TestAppContext) {
    let (window, _) = open(cx);
    // Not through the handle, which would hold the root that a frame has to draw.
    cx.update_window(window.into(), |_, window, cx| {
        window.render_frame(cx);
        let knob = window.find("Cutoff");
        assert_eq!(knob.role(), Some(Role::Slider));
        assert_eq!(knob.label(), Some("Cutoff"));
        assert_eq!(knob.numeric_value(), Some(20.0));
        window.click("Cutoff", cx);
        window.press("up", cx);
        assert_eq!(window.find("Cutoff").numeric_value(), Some(25.0));
        window.press("end", cx);
        assert_eq!(window.find("Cutoff").numeric_value(), Some(100.0));
    })
    .unwrap();
}

#[gpui_kit::test]
fn a_dead_key_composes_a_letter(cx: &mut TestAppContext) {
    let (window, studio) = open(cx);
    // Not through the handle, which would hold the root that a frame has to draw.
    cx.update_window(window.into(), |_, window, cx| {
        window.render_frame(cx);
        let name = studio.read(cx).name.clone();
        let bounds = window.find_by_label("Name of the track").bounds();
        let handler = ElementInputHandler::new(bounds, name.clone());
        let mut input = TestInput::new(handler, window);
        // The accent waits as marked text until the letter comes.
        input.compose_text(Some(0..10), "¨", Some(1..1), cx);
        assert_eq!(input.marked_text_range(cx), Some(0..1));
        input.commit_text("ä", cx);
        assert_eq!(input.marked_text_range(cx), None);
        assert_eq!(name.read(cx).value().as_ref(), "ä");
    })
    .unwrap();
}

#[gpui_kit::test]
fn dark_mode_changes_the_studio_and_the_fields_of_the_kit(cx: &mut TestAppContext) {
    use gpui_kit::component::ActiveTheme;
    let (window, studio) = open(cx);
    cx.update_window(window.into(), |_, window, cx| {
        for dark in [true, false] {
            studio.update(cx, |studio, cx| studio.show(dark, cx));
            window.render_frame(cx);
            assert_eq!(cx.theme().is_dark(), dark);
            assert_eq!(studio.read(cx).colors().page == 0x14161a, dark);
        }
    })
    .unwrap();
}
