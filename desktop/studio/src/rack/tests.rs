use super::drag::drop_place;
use super::layout::Place;
use super::view::CONTROLS;
use super::{available, choices, look, look_of};
use crate::session::Session;
use crate::tests::{Studio, open};
use aeon_play::instruments::{HIISI, KINDS, Sound};
use aeon_project::{Change, Plays, Track, Wave};
use gpui_kit::test::TestWindowExt;
use gpui_kit::{App, Bounds, Role, TestAppContext, point, px, size};

fn places(of: &[[f32; 4]]) -> Vec<Place> {
    of.iter()
        .map(|[left, top, width, height]| {
            Bounds::new(point(px(*left), px(*top)), size(px(*width), px(*height)))
        })
        .collect()
}

/// Checks the places of modules that are dropped at a point.
fn drops(places: &[Place], cases: &[(usize, f32, f32, usize)]) {
    for (dragged, x, y, place) in cases {
        let found = drop_place(places, *dragged, point(px(*x), px(*y)));
        assert_eq!(found, *place, "{dragged} at {x}, {y}");
    }
}

#[test]
fn a_place_in_a_row_is_found_from_the_middles_of_the_others() {
    let row = places(&[0.0, 210.0, 420.0, 630.0].map(|left| [left, 0.0, 200.0, 300.0]));
    let cases = [
        (0, 50.0, 10.0, 0),
        (0, 309.0, 10.0, 0),
        (0, 311.0, 10.0, 1),
        (0, 600.0, 10.0, 2),
        (0, 5000.0, 10.0, 3),
        (3, 700.0, 10.0, 3),
        (3, 400.0, 10.0, 2),
        (3, -50.0, 10.0, 0),
    ];
    drops(&row, &cases);
    drops(&row[..1], &[(0, 900.0, 0.0, 0)]);
}

#[test]
fn a_place_in_a_column_is_found_from_the_height_of_the_pointer() {
    let column = places(&[0.0, 110.0, 220.0].map(|top| [0.0, top, 400.0, 100.0]));
    let cases = [(2, 9999.0, 20.0, 0), (2, 0.0, 100.0, 1), (0, 0.0, 400.0, 2)];
    drops(&column, &cases);
}

#[test]
fn the_row_is_found_first_where_the_modules_wrap() {
    let wrapped = places(&[
        [0.0, 0.0, 200.0, 300.0],
        [210.0, 0.0, 600.0, 300.0],
        // A folded module is shorter than its row.
        [0.0, 310.0, 200.0, 40.0],
        [210.0, 310.0, 600.0, 300.0],
        [0.0, 620.0, 810.0, 200.0],
    ]);
    let cases = [
        (0, 700.0, 100.0, 1),
        (0, 50.0, 400.0, 1),
        (0, 150.0, 400.0, 2),
        (0, 700.0, 400.0, 3),
        // Beside a folded module the pointer is still in its row.
        (4, 50.0, 500.0, 2),
        // The gap below a row belongs to the next one.
        (3, 50.0, 305.0, 2),
        // A module that fills its row is passed at half its height.
        (0, 400.0, 650.0, 3),
        (0, 400.0, 800.0, 4),
        (0, 400.0, 5000.0, 4),
        (4, 700.0, 100.0, 2),
        (4, 10.0, -50.0, 0),
    ];
    drops(&wrapped, &cases);
}

#[test]
fn every_instrument_of_the_player_is_in_the_menu() {
    for kind in KINDS.iter().chain([&HIISI]) {
        let mut looks = look::LOOKS.iter().filter(|look| look.id == kind.id);
        assert!(looks.any(available), "{}", kind.id);
    }
}

const HIISI_TRACK: usize = 2;
const REESE: usize = 3;
/// The knob Position of Osc A of Ukko, which plays the Reese bass
const POSITION: (&str, usize) = ("control", REESE * CONTROLS + 1);

/// Warehouse Sunrise with the rack at the top of the window
fn rack(cx: &mut TestAppContext) -> Studio {
    let studio = open(cx);
    studio.run(cx, |window, cx, _| {
        window.click("fold-rack", cx);
        window.dispatch_action(Box::new(crate::ShowRack), cx);
    });
    studio
}

/// The rack with its drum machines folded, so that the Reese bass is in view
fn synths(cx: &mut TestAppContext) -> Studio {
    let studio = rack(cx);
    studio.run(cx, |window, cx, _| {
        window.click(("fold", 0usize), cx);
        window.click(("fold", 1usize), cx);
    });
    studio.run(cx, |window, _, _| {
        assert!(window.find(POSITION).visible());
    });
    studio
}

fn track(studio: &Studio, index: usize, cx: &App) -> Track {
    studio.session.read(cx).song().unwrap().project.tracks[index].clone()
}

fn names(studio: &Studio, cx: &App) -> Vec<String> {
    let song = studio.session.read(cx).song().unwrap();
    let tracks = song.project.tracks.iter();
    tracks.map(|track| track.name.clone()).collect()
}

fn act<Done>(studio: &Studio, cx: &mut App, act: impl FnOnce(&mut Session) -> Done) {
    studio.session.update(cx, |session, cx| {
        act(session);
        cx.notify();
    });
}

#[gpui_kit::test]
fn a_knob_turns_the_sound_as_one_step(cx: &mut TestAppContext) {
    synths(cx).run(cx, |window, cx, studio| {
        let knob = window.find(POSITION);
        assert_eq!(knob.role(), Some(Role::Slider));
        assert_eq!(knob.label(), Some("Osc A Position of Reese bass"));
        let before = track(studio, REESE, cx);
        let from = knob.bounds().center();
        window.drag(from, from - point(px(0.0), px(30.0)), cx);
        assert_ne!(window.find(POSITION).value(), knob.value());
        let now = track(studio, REESE, cx);
        assert_ne!(now.patch, before.patch);
        let patch = before.patch.clone();
        assert_eq!(Track { patch, ..now }, before);
        act(studio, cx, |session| session.undo());
        assert_eq!(track(studio, REESE, cx), before);
        let song = studio.session.read(cx).song().unwrap();
        assert!(!song.history.can_undo());
    });
}

#[gpui_kit::test]
fn two_clicks_return_a_knob_to_its_program(cx: &mut TestAppContext) {
    synths(cx).run(cx, |window, cx, studio| {
        let Sound::Kind(kind) = Sound::of(Some("ukko")) else {
            panic!("Ukko is an instrument of the player");
        };
        let start = kind.program_values(track(studio, REESE, cx).patch.as_ref())[1];
        let position = |cx: &App| kind.track_values(&track(studio, REESE, cx))[1];
        window.click(POSITION, cx);
        window.press("home", cx);
        assert_eq!(position(cx), kind.params[1].min);
        window.double_click(POSITION, cx);
        assert_eq!(position(cx), start);
    });
}

#[gpui_kit::test]
fn hiisi_keeps_a_panel_of_its_own(cx: &mut TestAppContext) {
    synths(cx).run(cx, |window, cx, studio| {
        let control = |id: &str| {
            let place = HIISI.params.iter().position(|param| param.id == id);
            ("control", HIISI_TRACK * CONTROLS + place.unwrap())
        };
        let panel = |cx: &App| track(studio, HIISI_TRACK, cx).hiisi.unwrap();
        let before = panel(cx);
        window.click(control("accent"), cx);
        window.press("home", cx);
        assert_eq!(window.find(control("wave")).role(), Some(Role::Switch));
        window.click(control("wave"), cx);
        let turned = panel(cx);
        assert_eq!(turned.accent, 0.0);
        assert_ne!(turned.wave == Wave::Square, before.wave == Wave::Square);
        assert!(track(studio, HIISI_TRACK, cx).patch.is_none());
        // The switch and the knob are two steps.
        act(studio, cx, |session| session.undo());
        assert_eq!(panel(cx).accent, 0.0);
        assert!(panel(cx).wave == before.wave);
        act(studio, cx, |session| session.undo());
        assert_eq!(panel(cx).accent, before.accent);
    });
}

#[gpui_kit::test]
fn the_sound_of_a_locked_track_stays(cx: &mut TestAppContext) {
    let studio = synths(cx);
    studio.run(cx, |_, cx, studio| {
        let track_id = track(studio, REESE, cx).id;
        act(studio, cx, |session| {
            session.edit(Change::SetTrackLock {
                track_id,
                locked: true,
            });
        });
    });
    studio.run(cx, |window, cx, studio| {
        let before = track(studio, REESE, cx);
        assert!(before.locked);
        window.click(POSITION, cx);
        window.press("home", cx);
        window.click(("next", REESE), cx);
        act(studio, cx, |session| {
            session.turn(REESE, 1, 0.0);
            session.settle();
        });
        assert_eq!(track(studio, REESE, cx), before);
    });
}

#[gpui_kit::test]
fn programs_are_stepped_through_reset_and_listed(cx: &mut TestAppContext) {
    synths(cx).run(cx, |window, cx, studio| {
        let program = |cx: &App| track(studio, REESE, cx).patch.unwrap().program;
        let first = program(cx);
        window.click(("next", REESE), cx);
        assert_ne!(program(cx), first);
        window.click(("previous", REESE), cx);
        assert_eq!(program(cx), first);

        window.click(POSITION, cx);
        window.press("home", cx);
        window.click(("reset", REESE), cx);
        let patch = track(studio, REESE, cx).patch.unwrap();
        assert_eq!(patch.program, first);
        assert!(patch.values.is_empty());
        assert!(window.try_find(("reset", REESE)).is_none());

        window.click(("program", REESE), cx);
        assert!(window.try_find(("program-list", REESE)).is_some());
        assert!(window.try_find(POSITION).is_none());
        window.press("escape", cx);
        assert!(window.try_find(("program-list", REESE)).is_none());
        window.click(("program", REESE), cx);
        window.click(("choose", REESE * 1000 + 1), cx);
        assert_ne!(program(cx), first);
        assert!(window.try_find(("program-list", REESE)).is_none());
    });
}

#[gpui_kit::test]
fn a_folded_module_gives_its_room(cx: &mut TestAppContext) {
    synths(cx).run(cx, |window, cx, _| {
        let top = window.find(("module", REESE)).bounds().top();
        window.click(("fold", HIISI_TRACK), cx);
        window.render_frame(cx);
        assert!(window.find(("module", REESE)).bounds().top() < top);
        assert_eq!(window.find(("fold", HIISI_TRACK)).expanded(), Some(false));
        window.click(("fold", HIISI_TRACK), cx);
        window.render_frame(cx);
        assert_eq!(window.find(("module", REESE)).bounds().top(), top);
    });
}

#[gpui_kit::test]
fn a_module_moves_with_the_pointer_and_the_keys(cx: &mut TestAppContext) {
    synths(cx).run(cx, |window, cx, studio| {
        let order = names(studio, cx);
        let from = window.find(("grip", 0usize)).bounds().center();
        // A press that hardly moves is not a drag.
        window.drag(from, from + point(px(3.0), px(0.0)), cx);
        assert_eq!(names(studio, cx), order);
        let end = window.find(("module", 1usize)).bounds().right() - px(4.0);
        window.drag(from, point(end, from.y), cx);
        let mut swapped = order.clone();
        swapped.swap(0, 1);
        assert_eq!(names(studio, cx), swapped);
        // The grip keeps the focus, so the keys go on from there.
        window.click(("grip", 1usize), cx);
        window.press("left", cx);
        assert_eq!(names(studio, cx), order);
        window.press("end", cx);
        assert_eq!(names(studio, cx).last(), order.first());
    });
}

#[gpui_kit::test]
fn mute_and_solo_are_those_of_the_mixer(cx: &mut TestAppContext) {
    synths(cx).run(cx, |window, cx, studio| {
        window.click(("rack-mute", 0usize), cx);
        window.click(("rack-solo", 1usize), cx);
        assert!(track(studio, 0, cx).muted);
        assert!(track(studio, 1, cx).solo);
        act(studio, cx, |session| session.undo());
        assert!(!track(studio, 1, cx).solo);
        assert!(track(studio, 0, cx).muted);
    });
}

#[gpui_kit::test]
fn a_track_is_offered_the_sounds_of_its_kind(cx: &mut TestAppContext) {
    open(cx).run(cx, |_, cx, studio| {
        let drums = track(studio, 0, cx);
        assert_eq!(look_of(&drums).name, "Kaleva");
        let offered = choices(&drums, false);
        let fits = |look: &&super::Look| look.plays == Plays::Drums || look.id == "midi";
        assert!(offered.iter().all(fits));
        // An empty track can become anything, and external gear is one choice.
        let all = choices(&drums, true);
        assert!(all.iter().any(|look| look.plays == Plays::Notes));
        assert!(all.iter().any(|look| look.plays == Plays::Audio));
        assert_eq!(all.iter().filter(|look| look.id == "midi").count(), 1);
    });
}

const KALEVA_TRACK: usize = 0;
const TUNE_OF_KICK: (&str, usize) = ("control", 128 + 36 * 8);

#[gpui_kit::test]
fn the_drums_of_a_kit_turn_in_musical_amounts(cx: &mut TestAppContext) {
    rack(cx).run(cx, |window, cx, studio| {
        let before = track(studio, KALEVA_TRACK, cx);
        window.click(("control", 36usize), cx);
        window.press("home", cx);
        assert_eq!(
            track(studio, KALEVA_TRACK, cx).drum_levels.unwrap()[&36],
            0.0
        );
        let knob = window.find(TUNE_OF_KICK);
        assert_eq!(knob.label(), Some("Kick Tune of Kaleva break"));
        assert_eq!(knob.value(), Some("0.0 st"));
        window.click(TUNE_OF_KICK, cx);
        window.press("up", cx);
        assert_eq!(window.find(TUNE_OF_KICK).value(), Some("+0.1 st"));
        let shapes = track(studio, KALEVA_TRACK, cx).drum_shapes;
        assert_eq!(shapes[&36]["tune"], 0.1);
        // Back at its first value the sound has no shape of its own.
        window.double_click(TUNE_OF_KICK, cx);
        assert!(track(studio, KALEVA_TRACK, cx).drum_shapes.is_empty());
        act(studio, cx, |session| session.undo());
        act(studio, cx, |session| session.undo());
        act(studio, cx, |session| session.undo());
        assert_eq!(track(studio, KALEVA_TRACK, cx), before);
    });
}

#[gpui_kit::test]
fn a_drum_machine_shows_the_sounds_that_its_patterns_use(cx: &mut TestAppContext) {
    rack(cx).run(cx, |window, _, _| {
        let volume = |track: usize, pitch: usize| ("control", track * CONTROLS + pitch);
        // Kaleva has no notes for its rim, and Tuoni none for its kick.
        assert!(window.try_find(volume(KALEVA_TRACK, 49)).is_some());
        assert!(window.try_find(volume(KALEVA_TRACK, 37)).is_none());
        assert!(window.try_find(volume(1, 56)).is_some());
        assert!(window.try_find(volume(1, 36)).is_none());
    });
}
